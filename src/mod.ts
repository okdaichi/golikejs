/**
 * Go-style channels for async code.
 *
 * The other packages are entry points of their own:
 * - `./context`: cancellation passed from callers to callees
 * - `./sync`: mutexes, condition variables, wait groups
 * - `./bytes`: an in-memory byte buffer
 * - `./io`: the reader and writer interfaces
 *
 * @example
 * ```ts
 * import { Channel } from "@okdaichi/golikejs";
 *
 * const ch = new Channel<number>(1);
 * await ch.send(42);
 * ch.close();
 * for await (const value of ch) console.log(value);
 * ```
 *
 * @module
 */

export * from "./channel.ts";
