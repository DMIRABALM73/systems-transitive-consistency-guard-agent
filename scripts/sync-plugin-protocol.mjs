#!/usr/bin/env node
// Keeps plugin/core-protocol.md identical to agent/instructions.md.
//
// The Antigravity plugin must be self-contained, so its subagent cannot link to
// agent/instructions.md outside the plugin folder. This script copies the eve
// core protocol into the plugin.
//
// Usage: node scripts/sync-plugin-protocol.mjs [--check]
//   --check   Exit 1 if the copy differs, without writing (for tests and CI).

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(ROOT, "agent", "instructions.md");
const target = join(ROOT, "plugin", "core-protocol.md");

const want = readFileSync(source, "utf8");
const have = existsSync(target) ? readFileSync(target, "utf8") : null;

if (process.argv.includes("--check")) {
  if (have !== want) {
    console.error("plugin/core-protocol.md is out of sync with agent/instructions.md. Run: pnpm plugin:sync");
    process.exit(1);
  }
  console.log("plugin/core-protocol.md is in sync.");
} else if (have === want) {
  console.log("plugin/core-protocol.md is already in sync.");
} else {
  writeFileSync(target, want);
  console.log("Updated plugin/core-protocol.md from agent/instructions.md.");
}
