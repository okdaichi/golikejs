type Received<T> = [T, true] | [undefined, false];

/** Takes the value, or the channel's close, that a waiting receive gets. */
type Receiver<T> = (received: Received<T>) => void;

interface Sender<T> {
	readonly value: T;
	/** Reports that the value was taken, or with an error that it never will be. */
	settle(error?: Error): void;
}

/** Adds waiter to queue, and returns the function that takes it out again. */
function enqueue<W>(queue: W[], waiter: W): () => void {
	queue.push(waiter);
	return () => {
		const at = queue.indexOf(waiter);
		if (at !== -1) queue.splice(at, 1);
	};
}

// What select needs of a channel and its users do not. The class sets them, as
// only it can read its private fields.
let canReceive: (channel: Channel<any>) => boolean;
let canSend: (channel: Channel<any>) => boolean;
let awaitValue: <T>(channel: Channel<T>, receiver: Receiver<T>) => () => void;
let awaitReceiver: <T>(channel: Channel<T>, sender: Sender<T>) => () => void;

/**
 * Channel provides Go-style channels for communication between async operations.
 * It supports both unbuffered and buffered channels.
 *
 * @example
 * ```ts
 * const ch = new Channel<number>(1);
 * await ch.send(42);
 * const [val, ok] = await ch.receive();
 * ```
 */
export class Channel<T> implements AsyncIterable<T> {
	readonly #capacity: number;
	// A ring: the length values from head on, wrapping round. Shifting an array
	// instead takes time in proportion to it once it is long.
	readonly #buffer: (T | undefined)[];
	#head = 0;
	#length = 0;
	// Only operations still waiting are in these: one that is aborted, or whose
	// select chose another case, has left. So whoever is first can be served.
	readonly #receivers: Receiver<T>[] = [];
	readonly #senders: Sender<T>[] = [];
	#closed = false;

	static {
		canReceive = (ch) => ch.#length > 0 || ch.#senders.length > 0 || ch.#closed;
		// A send on a closed channel is ready to fail.
		canSend = (ch) => ch.#receivers.length > 0 || ch.#length < ch.#capacity || ch.#closed;
		awaitValue = (ch, receiver) => enqueue(ch.#receivers, receiver);
		awaitReceiver = (ch, sender) => enqueue(ch.#senders, sender);
	}

	/**
	 * Create a channel with the given capacity.
	 * If capacity is 0, creates an unbuffered channel.
	 */
	constructor(capacity = 0) {
		if (capacity < 0) {
			throw new Error("Channel: capacity must be non-negative");
		}
		this.#capacity = capacity;
		this.#buffer = new Array<T | undefined>(capacity);
	}

	/**
	 * Create a channel from an iterable or async iterable.
	 * The channel is closed once the iterable is exhausted.
	 *
	 * @example
	 * ```ts
	 * const ch = Channel.from([1, 2, 3]);
	 * for await (const val of ch) {
	 *   console.log(val);
	 * }
	 * ```
	 */
	static from<T>(iterable: Iterable<T> | AsyncIterable<T>, capacity = 0): Channel<T> {
		const ch = new Channel<T>(capacity);
		(async () => {
			try {
				for await (const val of iterable) {
					await ch.send(val);
				}
			} catch (_) {
				// Ignore errors in background sender
			} finally {
				ch.close();
			}
		})();
		return ch;
	}

	/**
	 * [Symbol.asyncIterator] allows using the channel in a for await...of loop.
	 * The loop continues until the channel is closed and all buffered values are received.
	 *
	 * @example
	 * ```ts
	 * for await (const val of ch) {
	 *   console.log(val);
	 * }
	 * ```
	 */
	async *[Symbol.asyncIterator](): AsyncIterator<T> {
		while (true) {
			const [value, ok] = await this.receive();
			if (!ok) return;
			yield value;
		}
	}

	/**
	 * Send a value to the channel. For buffered channels, this may block if the buffer is full.
	 * For unbuffered channels, this blocks until a receiver is ready.
	 *
	 * @param value The value to send
	 * @param options signal gives up a send that still waits, which rejects with its reason
	 */
	async send(value: T, options: { signal?: AbortSignal } = {}): Promise<void> {
		const { signal } = options;
		if (this.#closed) {
			throw new Error("Channel: send on closed channel");
		}
		signal?.throwIfAborted();
		if (this.trySend(value)) return;

		return new Promise<void>((resolve, reject) => {
			const leave = enqueue(this.#senders, {
				value,
				settle: (error) => {
					signal?.removeEventListener("abort", onAbort);
					if (error) reject(error);
					else resolve();
				},
			});
			const onAbort = () => {
				leave();
				reject(signal?.reason);
			};
			signal?.addEventListener("abort", onAbort, { once: true });
		});
	}

	/**
	 * Receive a value from the channel. Returns [value, true] if successful, or [undefined, false] if the channel is closed.
	 *
	 * @param options signal gives up a receive that still waits, which rejects with its reason
	 */
	async receive(
		options: { signal?: AbortSignal } = {},
	): Promise<[T, true] | [undefined, false]> {
		const { signal } = options;
		signal?.throwIfAborted();
		if (canReceive(this)) return this.tryReceive();

		return new Promise<Received<T>>((resolve, reject) => {
			const leave = enqueue(this.#receivers, (received) => {
				signal?.removeEventListener("abort", onAbort);
				resolve(received);
			});
			const onAbort = () => {
				leave();
				reject(signal?.reason);
			};
			signal?.addEventListener("abort", onAbort, { once: true });
		});
	}

	/**
	 * Close the channel. After closing, no more values can be sent.
	 */
	close(): void {
		this.#closed = true;

		// One by one, as settling a select's case takes its others out of the queues.
		let sender: Sender<T> | undefined;
		while ((sender = this.#senders.shift())) {
			sender.settle(new Error("Channel: closed while sending"));
		}
		let receiver: Receiver<T> | undefined;
		while ((receiver = this.#receivers.shift())) {
			receiver([undefined, false]);
		}
	}

	/**
	 * Try to receive a value without blocking. Returns [value, true] if successful, [undefined, false] if no value is available or channel is closed.
	 */
	tryReceive(): [T, true] | [undefined, false] {
		if (this.#length === 0) {
			const sender = this.#senders.shift();
			if (!sender) return [undefined, false];
			sender.settle();
			return [sender.value, true];
		}

		// reason: a value is there, but may be undefined itself.
		const value = this.#buffer[this.#head] as T;
		this.#buffer[this.#head] = undefined;
		this.#head = (this.#head + 1) % this.#capacity;
		this.#length--;

		const sender = this.#senders.shift();
		if (sender) {
			this.#push(sender.value);
			sender.settle();
		}
		return [value, true];
	}

	/**
	 * Try to send a value without blocking. Returns true if successful.
	 */
	trySend(value: T): boolean {
		if (this.#closed) return false;

		const receiver = this.#receivers.shift();
		if (receiver) {
			receiver([value, true]);
			return true;
		}
		if (this.#length < this.#capacity) {
			this.#push(value);
			return true;
		}
		return false;
	}

	/** Adds value to the buffer, which has room for it. */
	#push(value: T): void {
		this.#buffer[(this.#head + this.#length) % this.#capacity] = value;
		this.#length++;
	}

	/**
	 * Get current buffer length
	 */
	get length(): number {
		return this.#length;
	}

	/**
	 * Get channel capacity
	 */
	get capacity(): number {
		return this.#capacity;
	}

	/**
	 * Check if channel is closed
	 */
	get closed(): boolean {
		return this.#closed;
	}
}

/**
 * SendChan represents the send-only side of a Channel.
 */
export interface SendChan<T> {
	send(value: T, options?: { signal?: AbortSignal }): Promise<void>;
	trySend(value: T): boolean;
	close(): void;
	readonly capacity: number;
	readonly length: number;
	readonly closed: boolean;
}

/**
 * ReceiveChan represents the receive-only side of a Channel.
 */
export interface ReceiveChan<T> extends AsyncIterable<T> {
	receive(options?: { signal?: AbortSignal }): Promise<[T, true] | [undefined, false]>;
	tryReceive(): [T, true] | [undefined, false];
	readonly capacity: number;
	readonly length: number;
	readonly closed: boolean;
}

/**
 * A case of select() that receives from a channel.
 */
export interface ReceiveCase<T = any> {
	/** Channel to receive from */
	channel: Channel<T>;
	/** Action to execute when this case is selected */
	action: (value: T | undefined, ok: boolean) => void;
}

/**
 * A case of select() that sends a value to a channel.
 */
export interface SendCase<T = any> {
	/** Channel to send to */
	channel: Channel<T>;
	/** Value to send */
	value: T;
	/** Action to execute when this case is selected */
	action: () => void;
}

/**
 * The case of select() that runs when no other is ready.
 */
export interface DefaultCase {
	/** Default action when no other cases are ready */
	default: () => void;
}

/**
 * A case of select().
 */
export type SelectCase<T = any> = ReceiveCase<T> | SendCase<T> | DefaultCase;

/**
 * Select performs a select operation on multiple channel operations.
 * It waits for one of the cases to be ready and executes its action.
 * If multiple cases are ready, one is chosen randomly.
 * If a default case is provided and no other cases are ready, it executes the default action.
 *
 * As in Go, receiving from a closed channel is always ready, and choosing to
 * send on one is an error, with which select rejects.
 *
 * @param cases Array of select cases (receive, send, or default)
 */
export async function select<T = any>(cases: SelectCase<T>[]): Promise<void> {
	if (cases.length === 0) {
		throw new Error("select: no cases provided");
	}

	const operations: (ReceiveCase<T> | SendCase<T>)[] = [];
	let defaultCase: DefaultCase | undefined;
	for (const case_ of cases) {
		if (!("default" in case_)) {
			operations.push(case_);
		} else if (defaultCase) {
			throw new Error("select: multiple default cases not allowed");
		} else {
			defaultCase = case_;
		}
	}

	const ready = operations.filter((op) =>
		"value" in op ? canSend(op.channel) : canReceive(op.channel)
	);
	const chosen = ready[Math.floor(Math.random() * ready.length)];
	if (chosen) {
		if (!("value" in chosen)) {
			const [value, ok] = chosen.channel.tryReceive();
			chosen.action(value, ok);
		} else if (chosen.channel.trySend(chosen.value)) {
			chosen.action();
		} else {
			throw new Error("Channel: send on closed channel");
		}
		return;
	}

	if (defaultCase) {
		defaultCase.default();
		return;
	}

	const act = await new Promise<() => void>((resolve, reject) => {
		// The first operation served takes the others out of their queues at
		// once, so that no value goes to a case that is not chosen.
		const leaves: (() => void)[] = [];
		const leaveAll = () => leaves.forEach((leave) => leave());
		for (const op of operations) {
			if ("value" in op) {
				const settle = (error?: Error) => {
					leaveAll();
					if (error) reject(error);
					else resolve(() => op.action());
				};
				leaves.push(awaitReceiver(op.channel, { value: op.value, settle }));
			} else {
				leaves.push(awaitValue(op.channel, ([value, ok]) => {
					leaveAll();
					resolve(() => op.action(value, ok));
				}));
			}
		}
	});
	act();
}

/**
 * Helper function to create a receive case for select()
 * @example
 * receive(channel).then((value, ok) => console.log('received:', value))
 */
export function receive<T = any>(channel: Channel<T>): {
	then(action: (value: T | undefined, ok: boolean) => void): ReceiveCase<T>;
} {
	return {
		then(action: (value: T | undefined, ok: boolean) => void): ReceiveCase<T> {
			return { channel, action };
		},
	};
}

/**
 * Helper function to create a send case for select()
 * @example
 * send(channel, value).then(() => console.log('sent'))
 */
export function send<T = any>(channel: Channel<T>, value: T): {
	then(action: () => void): SendCase<T>;
} {
	return {
		then(action: () => void): SendCase<T> {
			return { channel, value, action };
		},
	};
}

/**
 * Helper function to create a default case for select()
 * @example
 * default_(() => console.log('no operation ready'))
 */
export function default_(action: () => void): DefaultCase {
	return { default: action };
}
