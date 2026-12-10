#!/usr/bin/env node
// Keeps every packaged copy of the core protocol identical to agent/instructions.md.
//
// Each plugin packaging must be self-contained, so none of them can link to
// agent/instructions.md outside its own folder. This script copies the core
// protocol into each whole-file copy, and splices it into each file that must
// stay self-contained but also embeds other content (an agent's system prompt).
//
// Usage: node scripts/sync-plugin-protocol.mjs [--check]
//   --check   Exit 1 if any copy is out of sync, without writing (for tests and CI).

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const rel = (p) => relative(ROOT, p).replace(/\\/g, "/");
// Git's core.autocrlf rewrites line endings on checkout, so compare and write LF-normalized text.
const readText = (p) => readFileSync(p, "utf8").replaceAll("\r\n", "\n");
const protocol = readText(join(ROOT, "agent", "instructions.md"));

// Whole-file copies: the target's entire content must equal agent/instructions.md.
const COPIES = [
  join(ROOT, "plugin", "core-protocol.md"),
  join(ROOT, "claude-plugin", "core-protocol.md"),
  join(ROOT, "claude-plugin", "skills", "audit-rule-chain", "references", "core-protocol.md"),
];

// Spliced files: the region between these markers must equal agent/instructions.md.
// The markers themselves are left untouched, so the rest of the file is free-form.
const BEGIN = "<!-- BEGIN CORE PROTOCOL (synced from agent/instructions.md by scripts/sync-plugin-protocol.mjs) -->";
const END = "<!-- END CORE PROTOCOL -->";
const SPLICES = [join(ROOT, "claude-plugin", "agents", "consistency-auditor.md")];

const check = process.argv.includes("--check");
let changed = false;
let outOfSync = false;

for (const target of COPIES) {
  const have = existsSync(target) ? readText(target) : null;
  if (have === protocol) continue;
  if (check) {
    console.error(`${rel(target)} is out of sync with agent/instructions.md. Run: pnpm plugin:sync`);
    outOfSync = true;
    continue;
  }
  writeFileSync(target, protocol);
  console.log(`Updated ${rel(target)} from agent/instructions.md.`);
  changed = true;
}

for (const target of SPLICES) {
  if (!existsSync(target)) {
    console.error(`${rel(target)} does not exist; cannot sync its embedded protocol.`);
    outOfSync = true;
    continue;
  }
  const have = readText(target);
  const start = have.indexOf(BEGIN);
  const end = start === -1 ? -1 : have.indexOf(END, start + BEGIN.length);
  if (start === -1 || end === -1 || end < start) {
    console.error(`${rel(target)} is missing the core-protocol markers; cannot sync its embedded protocol.`);
    outOfSync = true;
    continue;
  }
  const want = `${have.slice(0, start + BEGIN.length)}\n\n${protocol}\n${have.slice(end)}`;
  if (have === want) continue;
  if (check) {
    console.error(`${rel(target)}'s embedded protocol is out of sync with agent/instructions.md. Run: pnpm plugin:sync`);
    outOfSync = true;
    continue;
  }
  writeFileSync(target, want);
  console.log(`Updated the embedded protocol in ${rel(target)} from agent/instructions.md.`);
  changed = true;
}

if (outOfSync) {
  process.exit(1);
}
if (check) {
  console.log("All packaged protocol copies are in sync.");
} else if (!changed) {
  console.log("All packaged protocol copies were already in sync.");
}
