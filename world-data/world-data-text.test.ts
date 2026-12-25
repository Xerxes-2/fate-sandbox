import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

void test("world data has no characters lost to a broken encoding", () => {
  for (const file of readdirSync(import.meta.dirname)) {
    if (!/\.(json|ts)$/u.test(file)) continue;
    const text = readFileSync(join(import.meta.dirname, file), "utf-8");
    assert.ok(!text.includes("\u{FFFD}"), file);
  }
});
