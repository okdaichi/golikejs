/**
 * The interfaces that byte streams share, after Go's `io` package.
 *
 * - {@link Reader}, {@link Writer} - basic async read/write interfaces
 * - {@link EOFError} - returned by `read` when there is no more input
 *
 * @module
 */

export * from "./error.ts";
export * from "./reader.ts";
export * from "./writer.ts";
