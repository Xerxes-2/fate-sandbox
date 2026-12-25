import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const DATA_DIR = join(import.meta.dirname, "..", "..", "world-data");

void test("world data has no characters lost to a broken encoding", () => {
  for (const file of readdirSync(DATA_DIR)) {
    if (!/\.(json|ts)$/u.test(file)) continue;
    const text = readFileSync(join(DATA_DIR, file), "utf-8");
    assert.ok(!text.includes("\u{FFFD}"), file);
  }
});
