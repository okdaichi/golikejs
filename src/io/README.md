# io

I/O primitives and small helpers.

## Contents

- [Constants](#constants)
- [Types](#types)
- [Functions](#functions)

## Constants

None

## Types

### EOFError

```ts
class EOFError extends Error {
	constructor();
}
```

### Reader

```ts
interface Reader {
	read(p: Uint8Array): Promise<[number, Error | undefined]>;
}
```

### Writer

```ts
interface Writer {
	write(p: Uint8Array): Promise<[number, Error | undefined]>;
}
```

## Functions

None
