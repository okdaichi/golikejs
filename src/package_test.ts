import { assertEquals } from "@std/assert";

import deno from "../deno.json" with { type: "json" };
import npm from "../package.json" with { type: "json" };

Deno.test("package.json exports what deno.json does", () => {
	assertEquals(npm.exports, deno.exports);
});
