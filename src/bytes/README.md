# bytes

An in-memory byte buffer.

## Contents

- [Constants](#constants)
- [Types](#types)
- [Functions](#functions)

## Constants

None

## Types

### Buffer

```ts
class Buffer implements Reader, Writer {
	size: number;
	capacity: number;
	constructor(memory: ArrayBufferLike);
}
```

### function (Buffer).bytes

```ts
bytes(): Uint8Array
```

Returns the readable portion of the buffer as a Uint8Array.

### function (Buffer).cap

```ts
cap(): number
```

Returns the capacity of the buffer.

### function (Buffer).capacity

```ts
capacity: number;
```

Gets the capacity of the buffer.

### function (Buffer).grow

```ts
grow(n: number): void
```

Grows the buffer to guarantee space for n more bytes.

### function (Buffer).len

```ts
len(): number
```

Returns the number of bytes of the unread portion of the buffer.

### function (Buffer).make

```ts
static make(capacity: number): Buffer
```

Creates a new Buffer with the given capacity.

### function (Buffer).next

```ts
next(n: number): Uint8Array
```

Returns the next n bytes from the buffer without advancing the read position.

### function (Buffer).read

```ts
read(buf: Uint8Array): Promise<[number, Error | undefined]>
```

Reads up to buf.length bytes into buf.

### function (Buffer).readByte

```ts
readByte(): [number, Error | undefined]
```

Reads and returns the next byte from the buffer.

### function (Buffer).readBytes

```ts
readBytes(delim: number): [Uint8Array, undefined] | [undefined, Error]
```

Reads until the first occurrence of delim in the input, returning a Uint8Array containing the data up to and including the delimiter.

### function (Buffer).readFrom

```ts
readFrom(r: Reader): Promise<[number, Error | undefined]>
```

Reads from r until EOF and appends to the buffer, returning the number of bytes read.

### function (Buffer).readRune

```ts
readRune(): [number, number, Error | undefined]
```

Reads a single UTF-8 encoded Unicode code point from the buffer, returning the rune and its size in bytes.

### function (Buffer).readString

```ts
readString(delim: number): [string, undefined] | [string, Error]
```

Reads until the first occurrence of delim in the input, returning a string containing the data up to and including the delimiter.

### function (Buffer).reset

```ts
reset(): void
```

Resets the buffer to be empty but retains the underlying storage.

### function (Buffer).size

```ts
size: number;
```

Gets the number of bytes of the unread portion of the buffer.

### function (Buffer).toString

```ts
toString(): string
```

Returns the contents of the buffer as a string.

### function (Buffer).truncate

```ts
truncate(n: number): void
```

Discards all but the first n unread bytes from the buffer.

### function (Buffer).unreadByte

```ts
unreadByte(): Error | undefined
```

Unreads the last byte returned by the most recent successful read operation that read at least one byte.

### function (Buffer).unreadRune

```ts
unreadRune(): Error | undefined
```

Unreads the last rune returned by the most recent successful read operation that read at least one rune.

### function (Buffer).write

```ts
write(data: Uint8Array): Promise<[number, Error | undefined]>
```

Writes data to the buffer, growing the buffer as needed.

### function (Buffer).writeByte

```ts
writeByte(value: number): void
```

Writes a single byte to the buffer.

### function (Buffer).writeRune

```ts
writeRune(r: number): Promise<[number, Error | undefined]>
```

Writes a single UTF-8 encoded Unicode code point to the buffer.

### function (Buffer).writeString

```ts
writeString(s: string): Promise<[number, Error | undefined]>
```

Writes a string to the buffer.

### function (Buffer).writeTo

```ts
writeTo(w: Writer): Promise<[number, Error | undefined]>
```

Writes the contents of the buffer to w.

## Functions

None
