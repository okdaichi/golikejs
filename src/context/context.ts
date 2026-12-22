export interface Context {
	/**
	 * Returns a promise that resolves when the context is finished (cancelled, timed out, etc).
	 * Never rejects.
	 */
	done(): Promise<void>;
	/**
	 * The cancellation error if the context is finished. `undefined` means: not cancelled / finished without error.
	 */
	err(): Error | undefined;
}

export type CancelFunc = () => void;
export type CancelCauseFunc = (err: Error | undefined) => void;

export class ContextCancelledError extends Error {
	constructor(message = "Context cancelled") {
		super(message);
		this.name = "ContextCancelledError";
		Object.setPrototypeOf(this, ContextCancelledError.prototype);
	}
}

export class ContextTimeoutError extends Error {
	constructor(message = "context deadline exceeded") {
		super(message);
		this.name = "ContextTimeoutError";
		Object.setPrototypeOf(this, ContextTimeoutError.prototype);
	}
}

class DefaultContext implements Context {
	// Lazily-created done promise and its resolver. If never awaited, we avoid
	// allocating the Promise to reduce memory pressure for short-lived contexts.
	#donePromise?: Promise<void>;
	#resolve?: () => void;
	#err?: Error; // undefined => either not done yet OR completed cleanly

	constructor(parent?: Context) {
		if (parent) {
			// If parent already has an error (cancelled or errored), propagate
			// synchronously to avoid surprising microtask scheduling delays.
			// Note: `parent.err()` being `undefined` is ambiguous (not done OR
			// finished without error), so we only synchronous-propagate when
			// the parent has a concrete error value.
			const parentErr = parent.err();
			if (parentErr !== undefined) {
				this.cancel(parentErr);
				return; // already finished (cancelled/errored) - nothing else to do
			}

			// Propagate parent cancellation asynchronously for later cancellation
			// and for the case where the parent finishes without error.
			parent.done().then(() => {
				this.cancel(parent.err()); // cancel is idempotent
			});
		}
	}

	done(): Promise<void> {
		// If already created, return it.
		if (this.#donePromise) return this.#donePromise;

		// If already finished (cancelled or completed), return resolved promise.
		if (this.#err !== undefined) {
			this.#donePromise = Promise.resolve();
			this.#resolve = () => {};
			return this.#donePromise;
		}

		// Otherwise create the promise and capture the resolver lazily.
		this.#donePromise = new Promise((resolve) => {
			this.#resolve = resolve;
		});
		return this.#donePromise;
	}

	err(): Error | undefined {
		return this.#err;
	}

	// If called with no arguments, treat as cancellation with default error.
	// If called with an explicit `undefined`, treat as finished without error.
	cancel(err?: Error): void {
		if (this.#err !== undefined) return; // idempotent

		if (arguments.length === 0) {
			// No argument passed -> default cancellation error
			this.#err = new ContextCancelledError();
		} else {
			// Explicit argument passed (possibly undefined) -> set as-is
			this.#err = err;
		}

		if (this.#resolve) {
			// If someone is waiting, resolve the promise.
			this.#resolve();
		} else {
			// If nobody has awaited yet, create an already-resolved promise so
			// future calls to done() return a resolved promise.
			this.#donePromise = Promise.resolve();
			this.#resolve = () => {};
		}
	}
}

let root: Context | undefined;

/**
 * Returns the root Context, the same one on every call. In a page it is
 * cancelled when the page goes away, on `pagehide`, and otherwise never: not
 * when the browser keeps the page to show again on Back. The page is listened
 * to from the first call, not from the import.
 */
export function background(): Context {
	return root ??= newRoot();
}

function newRoot(): Context {
	const context = new DefaultContext();
	// A server or a worker has no page to go away.
	if (typeof window !== "undefined" && typeof globalThis.addEventListener === "function") {
		// Not beforeunload, which also fires when the page then stays: for a
		// download, a mailto: link, or a user who chooses not to leave.
		globalThis.addEventListener("pagehide", (event) => {
			// The browser may keep the page, and show it again on Back as it was.
			if ((event as PageTransitionEvent).persisted) return;
			context.cancel(new Error("Page hidden"));
		});
	}
	return context;
}

/**
 * Watch an external AbortSignal and cancel the returned Context when the signal aborts.
 * This mirrors the behavior of the previous `withSignal` but is named to emphasize
 * that the signal is being observed rather than produced. Returns a Context derived
 * from `parent` which will be cancelled when `signal` aborts.
 */
export function watchSignal(parent: Context, signal: AbortSignal): Context {
	const context = new DefaultContext(parent);

	const onAbort = () => {
		context.cancel(
			(signal as any).reason instanceof Error
				? (signal as any).reason as Error
				: new ContextCancelledError(),
		);
	};

	if (signal.aborted) {
		onAbort();
	} else {
		signal.addEventListener("abort", onAbort, { once: true });
		// Ensure listener removal when context ends earlier
		context.done().finally(() => signal.removeEventListener("abort", onAbort));
	}
	return context;
}

export function withCancel(parent: Context): [Context, CancelFunc] {
	const context = new DefaultContext(parent);
	return [context, () => context.cancel(new ContextCancelledError())];
}

export function withCancelCause(parent: Context): [Context, CancelCauseFunc] {
	const context = new DefaultContext(parent);
	return [context, (err: Error | undefined) => context.cancel(err)];
}

export function withTimeout(parent: Context, timeoutMs: number): Context {
	const context = new DefaultContext(parent);
	const id = setTimeout(() => {
		context.cancel(new ContextTimeoutError());
	}, timeoutMs);
	context.done().finally(() => clearTimeout(id));
	return context;
}

export function watchPromise<T>(parent: Context, promise: Promise<T>): Context {
	const context = new DefaultContext(parent);
	promise.then(
		() => context.cancel(undefined), // normal completion: finished without an error
		(reason) => {
			const error = reason instanceof Error ? reason : new Error(String(reason));
			context.cancel(error);
		},
	);
	return context;
}

/**
 * Convert a Context into an AbortSignal for integration with fetch / Web APIs.
 */
export function toAbortSignal(ctx: Context): AbortSignal {
	const ac = new AbortController();
	ctx.done().then(() => {
		const err = ctx.err();
		if (err) {
			// AbortController#abort can take a reason in modern browsers
			try {
				(ac as any).abort(err);
			} catch {
				ac.abort();
			}
		} else {
			ac.abort();
		}
	});
	return ac.signal;
}
