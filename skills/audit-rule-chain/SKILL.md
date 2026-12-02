---
name: audit-rule-chain
description: >-
  Audits workspace Markdown docs, prompts, and configs for transitive rule
  contradictions (A -> B -> C -> !A) and patches conditionally inconsistent
  bridge rules using Lex Superior and Defeasible Logic. Use when reviewing or
  fixing context files, governance docs, AGENTS.md, CLAUDE.md, specs, or evals.
---

# Transitive Consistency Audit & Context Fixer

Execute these steps strictly in order so both compact and frontier models maintain full multi-hop accuracy without context bloat.

## Step 1: Discover and Semantically Map Tiers

1. Locate governing Markdown and config files in the workspace (`CONSTITUTION*`, `constitution*`, `SECURITY*`, `security*`, `RAILGUARDS*`, `GUARDRAILS*`, `SPECS*`, `specs*`, `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `instructions.md`, `governing-documents/*`, `*adr*`, `HARNESS*`, `harness*`, `HISTORY*`, CI configs, and `*.eval.ts`).
2. Output a **Semantic Tier Table** mapping each discovered file (or section within a monolithic prompt) to **Tier 1 (A)**, **Tier 2 (B)**, or **Tier 3 (C)** based on functional role—never skip files because of custom filenames.

```mermaid
flowchart LR
    Discover["1. Map Files<br/>to Tiers 1–3"] --> Bind["2. Bind Quotes<br/>A → B & B → C"]
    Bind --> Test{"3. Test<br/>C → ¬A?"}
    Test -->|"No"| Clean["Report clean scope<br/>+ UNVERIFIED BOUNDARY list"]
    Test -->|"Yes"| Fix["4. Patch Docs<br/>Block C + Scope B"]
```

## Step 2: Trace Grounded Single-Hop Chains

Decompose candidate rule interactions one hop at a time with verbatim quotes:

- **Premise `A` (Tier 1 — `path:heading`):** `"<exact quote>"`
- **Bridge `B` (Tier 2 — `path:heading`):** `"<exact quote>"` — explain how `A` motivates or derives `B`.
- **Execution `C` (Tier 3 — `path:heading`):** `"<exact quote>"` — explain how `B` triggers, feeds, or enables `C`.

If a hop depends on an undocumented external service, env var, or team convention absent from the workspace, record `UNVERIFIED BOUNDARY` instead of inventing a rule.

## Step 3: Audit Contradictions (`C → ¬A`)

Test whether executing `C` on artifacts produced by `B` negates, bypasses, or leaks protections guaranteed by `A`.

- **If consistent:** Report `"No transitive conflicts detected within the inspected documents"` alongside any `UNVERIFIED BOUNDARY` notes. Never claim formal mathematical proof.
- **If inconsistent:** Classify `B` as **conditionally inconsistent** and proceed to Step 4. (Consult [references/canonical-chains.md](./references/canonical-chains.md) if calibrating edge cases.)

## Step 4: Context Fixing (Remediation Output)

When fixing context files or proposing edits, apply both mechanisms in priority order:

1. **Normative Hierarchy (*Lex Superior*):** Block or constrain `C` in Tier 3 documentation so raw execution cannot violate `A`.
2. **Defeasible Scoping (*Defeasible Logic*):** Rewrite Bridge Rule `B` in Tier 2 documentation with an explicit exception boundary (e.g., requiring cryptographic hashing, redaction, or anonymization before data crosses into `C`).

Present exact unified diffs or replacement Markdown blocks for user approval before writing file changes.
