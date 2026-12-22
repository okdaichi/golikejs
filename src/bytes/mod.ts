/**
 * An in-memory byte buffer, after Go's `bytes.Buffer`.
 *
 * @example
 * ```ts
 * import { Buffer } from "@okdaichi/golikejs/bytes";
 *
 * const b = Buffer.make(128);
 * await b.write(new TextEncoder().encode("hello"));
 * console.log(new TextDecoder().decode(b.bytes()));
 * ```
 *
 * @module
 */

export * from "./buffer.ts";
