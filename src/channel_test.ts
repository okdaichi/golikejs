import { Channel, default_, receive, select, send } from "./channel.ts";
import { assertEquals, assertRejects } from "@std/assert";

Deno.test("Channel - basic send and receive", async () => {
	const ch = new Channel<number>();
	const results: number[] = [];

	const p1 = (async () => {
		const [val, ok] = await ch.receive();
		if (ok) results.push(val);
	})();

	await ch.send(100);
	await p1;

	assertEquals(results, [100]);
});

Deno.test("Channel - buffered channel", async () => {
	const ch = new Channel<number>(2);
	await ch.send(1);
	await ch.send(2);

	assertEquals(ch.length, 2);

	const [v1, ok1] = await ch.receive();
	const [v2, ok2] = await ch.receive();

	assertEquals([v1, ok1], [1, true]);
	assertEquals([v2, ok2], [2, true]);
	assertEquals(ch.length, 0);
});

Deno.test("Channel - close", async () => {
	const ch = new Channel<number>(1);
	await ch.send(1);
	ch.close();

	const [v1, ok1] = await ch.receive();
	assertEquals([v1, ok1], [1, true]);

	const [v2, ok2] = await ch.receive();
	assertEquals([v2, ok2], [undefined, false]);
});

Deno.test("Channel - async iterator", async () => {
	const ch = new Channel<number>(3);
	await ch.send(1);
	await ch.send(2);
	await ch.send(3);
	ch.close();

	const results: number[] = [];
	for await (const val of ch) {
		results.push(val);
	}

	assertEquals(results, [1, 2, 3]);
});

Deno.test("Channel - directional types", async () => {
	const ch = new Channel<number>(1);

	const sendOnly = (c: import("./channel.ts").SendChan<number>) => {
		return c.send(42);
	};

	const receiveOnly = async (c: import("./channel.ts").ReceiveChan<number>) => {
		const [val, ok] = await c.receive();
		return val;
	};

	await sendOnly(ch);
	const val = await receiveOnly(ch);
	assertEquals(val, 42);
});

Deno.test("Channel - from array", async () => {
	const ch = Channel.from([1, 2, 3]);
	const results: number[] = [];
	for await (const val of ch) {
		results.push(val);
	}
	assertEquals(results, [1, 2, 3]);
});

Deno.test("Channel - select", async () => {
	const ch1 = new Channel<number>();
	const ch2 = new Channel<number>();
	const results: string[] = [];

	const p1 = ch1.send(1);

	await select([
		receive(ch1).then((val) => results.push(`ch1:${val}`)),
		receive(ch2).then((val) => results.push(`ch2:${val}`)),
	]);

	await p1;
	assertEquals(results, ["ch1:1"]);
});

Deno.test("Channel - select default", async () => {
	const ch1 = new Channel<number>();
	let called = false;

	await select([
		receive(ch1).then(() => {}),
		default_(() => {
			called = true;
		}),
	]);

	assertEquals(called, true);
});

Deno.test("Channel - select no value loss", async () => {
	const ch1 = new Channel<number>();
	const ch2 = new Channel<number>();

	// Start a select that waits on both
	const p = select([
		receive(ch1).then(() => "ch1"),
		receive(ch2).then(() => "ch2"),
	]);

	// Send to ch2, it should be picked
	await ch2.send(2);
	await p;

	// Now send to ch1, it should NOT be consumed by the already finished select
	const pSend = ch1.send(1);

	// Try to receive from ch1, it should get 1
	const [val, ok] = await ch1.receive();
	await pSend;
	assertEquals([val, ok], [1, true]);
});

Deno.test("Channel - buffered send waits for room, and its value keeps its turn", async () => {
	const ch = new Channel<number>(1);
	await ch.send(1);
	let sent = false;
	const waiting = ch.send(2).then(() => (sent = true));
	await Promise.resolve();
	assertEquals([sent, ch.length], [false, 1]);

	const first = await ch.receive();
	await waiting;
	const second = await ch.receive();

	assertEquals([first, second], [[1, true], [2, true]]);
});

Deno.test("Channel - keeps the order of values as its buffer wraps round", async () => {
	const ch = new Channel<number>(3);
	const received: (number | undefined)[] = [];

	for (let i = 0; i < 10; i += 2) {
		await ch.send(i);
		await ch.send(i + 1);
		received.push((await ch.receive())[0], (await ch.receive())[0]);
	}

	assertEquals(received, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

Deno.test("Channel - undefined is a value like any other", async () => {
	const ch = new Channel<undefined>(1);
	await ch.send(undefined);

	assertEquals(ch.tryReceive(), [undefined, true]);
});

Deno.test("Channel - sending on a closed channel rejects", async () => {
	const ch = new Channel<number>(1);
	ch.close();

	await assertRejects(() => ch.send(1), Error, "Channel: send on closed channel");
	assertEquals(ch.trySend(1), false);
});

Deno.test("Channel - close rejects the sends and ends the receives that wait", async () => {
	const full = new Channel<number>();
	const empty = new Channel<number>();
	const send = assertRejects(() => full.send(1), Error, "Channel: closed while sending");
	const receives = [empty.receive(), empty.receive()];

	full.close();
	empty.close();

	await send;
	assertEquals(await Promise.all(receives), [[undefined, false], [undefined, false]]);
});

Deno.test("Channel - an aborted receive leaves the value for others", async () => {
	const ch = new Channel<number>();
	const controller = new AbortController();
	const aborted = assertRejects(
		() => ch.receive({ signal: controller.signal }),
		Error,
		"enough",
	);
	const other = ch.receive();

	controller.abort(new Error("enough"));
	await aborted;
	await ch.send(1);

	assertEquals(await other, [1, true]);
});

Deno.test("Channel - an aborted send takes its value back", async () => {
	const ch = new Channel<number>();
	const controller = new AbortController();
	const aborted = assertRejects(
		() => ch.send(1, { signal: controller.signal }),
		Error,
		"enough",
	);

	controller.abort(new Error("enough"));
	await aborted;

	assertEquals(ch.tryReceive(), [undefined, false]);
});

/** CountingSignal counts the listeners it has. */
class CountingSignal extends EventTarget {
	readonly aborted = false;
	listeners = 0;
	throwIfAborted(): void {}
	override addEventListener(...args: Parameters<EventTarget["addEventListener"]>): void {
		this.listeners++;
		super.addEventListener(...args);
	}
	override removeEventListener(...args: Parameters<EventTarget["removeEventListener"]>): void {
		this.listeners--;
		super.removeEventListener(...args);
	}
}

Deno.test("Channel - an operation that is done leaves no listener on its signal", async () => {
	const ch = new Channel<number>();
	const counting = new CountingSignal();
	// reason: a fake with the part of an AbortSignal that a channel uses.
	const signal = counting as unknown as AbortSignal;

	const received = ch.receive({ signal });
	await ch.send(1);
	await received;
	const sent = ch.send(2, { signal });
	await ch.receive();
	await sent;

	assertEquals(counting.listeners, 0);
});

Deno.test("select - takes one value when two are sent at once", async () => {
	const ch1 = new Channel<number>();
	const ch2 = new Channel<number>();
	const results: string[] = [];
	const selected = select([
		receive(ch1).then((v) => results.push(`ch1:${v}`)),
		receive(ch2).then((v) => results.push(`ch2:${v}`)),
	]);

	const sent = [ch1.trySend(1), ch2.trySend(2)];
	await selected;

	assertEquals([sent, results], [[true, false], ["ch1:1"]]);
});

Deno.test("select - a waiting send goes through once, to the first receiver", async () => {
	const ch1 = new Channel<number>();
	const ch2 = new Channel<number>();
	const results: string[] = [];
	const selected = select([
		send(ch1, 1).then(() => results.push("ch1")),
		send(ch2, 2).then(() => results.push("ch2")),
	]);

	const received = [ch2.tryReceive(), ch1.tryReceive()];
	await selected;

	assertEquals(received, [[2, true], [undefined, false]]);
	assertEquals(results, ["ch2"]);
});

Deno.test("select - a closed channel is ready to receive from, before the default", async () => {
	const ch = new Channel<number>();
	ch.close();
	const results: unknown[] = [];

	await select([
		receive(ch).then((value, ok) => results.push([value, ok])),
		default_(() => results.push("default")),
	]);

	assertEquals(results, [[undefined, false]]);
});

Deno.test("select - rejects with what the action of a case that waited throws", async () => {
	const ch = new Channel<number>();
	const selected = assertRejects(
		() =>
			select([
				receive(ch).then(() => {
					throw new Error("from the action");
				}),
			]),
		Error,
		"from the action",
	);

	await ch.send(1);

	await selected;
});

Deno.test("select - closing a channel ends a waiting receive", async () => {
	const ch = new Channel<number>();
	const results: unknown[] = [];
	const selected = select([
		receive(ch).then((value, ok) => results.push([value, ok])),
		receive(ch).then((value, ok) => results.push([value, ok])),
	]);

	ch.close();
	await selected;

	assertEquals(results, [[undefined, false]]);
});

Deno.test("select - rejects when it sends on a closed channel", async () => {
	const closed = new Channel<number>();
	closed.close();
	const closing = new Channel<number>();
	const waiting = assertRejects(
		() => select([send(closing, 1).then(() => {})]),
		Error,
		"Channel: closed while sending",
	);

	closing.close();

	await waiting;
	await assertRejects(
		() => select([send(closed, 1).then(() => {})]),
		Error,
		"Channel: send on closed channel",
	);
});

Deno.test("select - chooses among the ready cases evenly", async () => {
	const channels = [1, 2, 3].map(() => new Channel<number>(1));
	const counts = [0, 0, 0];

	for (let i = 0; i < 3000; i++) {
		for (const ch of channels) ch.trySend(1);
		await select(channels.map((ch, at) => receive(ch).then(() => (counts[at]! += 1))));
	}

	// Each is 1000 give or take 26, so this fails by chance less than once in 10^9 runs.
	assertEquals(counts.filter((n) => n < 800 || n > 1200), []);
});
