
# golikejs

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

> Reimplementation of Go's concurrency and utility primitives for JavaScript and TypeScript runtimes.

**golikejs** is a library that brings familiar Go designs to JavaScript and TypeScript.
It aims to provide practical API compatibility with Go’s standard library and offers Go-style implementations such as concurrency primitives and I/O utilities.

## Packages

- **[Channel](./src/channel.ts)** — Buffered and unbuffered channels, `for await` over them, and `select`.
- **[sync](./src/sync/)** — Synchronization primitives for concurrent programs.
- **[context](./src/context/)** — Context utilities for cancellation and timeouts.
- **[bytes](./src/bytes/)** — An in-memory byte buffer.
- **[io](./src/io/)** — The reader and writer interfaces.

## Installation

| Package Manager | Command |
| --- | --- |
| Deno | `deno add jsr:@okdaichi/golikejs` |
| npm | `npx jsr add @okdaichi/golikejs` |
| pnpm | `pnpm i jsr:@okdaichi/golikejs` |
| Bun | `bunx jsr add @okdaichi/golikejs` |
| yarn | `yarn add jsr:@okdaichi/golikejs` |
| vlt | `vlt install jsr:@okdaichi/golikejs` |
| udone | `"github.com/okdaichi/golikejs": "git:^0.11.0"` in `dependencies` of `package.json` |

In an app built with [udone](https://udone.dev), which installs from this repository, the import is `github.com/okdaichi/golikejs`, or `github.com/okdaichi/golikejs/sync`. Elsewhere it is `@okdaichi/golikejs`.

### Quick Start

```ts
import { Channel } from "@okdaichi/golikejs";

const ch = new Channel<number>();
const done = (async () => {
  for await (const n of ch) console.log(n);
})();
await ch.send(1);
ch.close();
await done;
```

```ts
import { Mutex } from "@okdaichi/golikejs/sync";

const m = new Mutex();
await m.lock();
try {
  // critical section
} finally {
  m.unlock();
}
```

For detailed examples and API documentation, see the individual package READMEs.

## Development

This project uses Deno for development and testing.

### Prerequisites

- [Deno](https://deno.land/) 2.x or later

### Commands

| Task | Command |
| --- | --- |
| Test | `deno task test` |
| Test with coverage | `deno task test:coverage` |
| Format code | `deno task fmt` |
| Lint code | `deno task lint` |
| Type check | `deno task check` |

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) for guidelines.

## License

See [LICENSE](./LICENSE) for details.

