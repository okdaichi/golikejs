import { assertEquals } from "@std/assert";

// Runs in a page's place: Deno has the events of globalThis, but no window.
// Each import has a query of its own, so that it is a module of its own.
async function inPage(
	load: () => Promise<typeof import("./context.ts")>,
	run: (context: typeof import("./context.ts")) => void,
): Promise<void> {
	Object.defineProperty(globalThis, "window", { value: globalThis, configurable: true });
	try {
		run(await load());
	} finally {
		Reflect.deleteProperty(globalThis, "window");
		// Takes away a listener that is left.
		globalThis.dispatchEvent(new Event("pagehide"));
	}
}

Deno.test("background - is cancelled when the page goes away", async () => {
	await inPage(() => import("./context.ts?pagehide"), ({ background, withCancel }) => {
		const root = background();
		globalThis.dispatchEvent(new Event("pagehide"));

		assertEquals(root.err()?.message, "Page hidden");
		assertEquals(withCancel(root)[0].err(), root.err());
	});
});

Deno.test("background - outlives a beforeunload, after which the page may stay", async () => {
	await inPage(() => import("./context.ts?beforeunload"), ({ background }) => {
		const root = background();
		globalThis.dispatchEvent(new Event("beforeunload"));

		assertEquals(root.err(), undefined);
	});
});

Deno.test("background - outlives a pagehide after which Back may show the page again", async () => {
	await inPage(() => import("./context.ts?persisted"), ({ background }) => {
		const root = background();
		globalThis.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true }));
		assertEquals(root.err(), undefined);

		globalThis.dispatchEvent(new Event("pagehide"));
		assertEquals(root.err()?.message, "Page hidden");
	});
});

Deno.test("background - listens to the page from the first call, not the import", async () => {
	await inPage(() => import("./context.ts?lazy"), ({ background }) => {
		globalThis.dispatchEvent(new Event("pagehide"));

		assertEquals(background().err(), undefined);
	});
});
