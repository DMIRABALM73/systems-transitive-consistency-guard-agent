---
name: audit-rule-chain
description: >-
  Audits workspace Markdown docs, prompts, and configs for transitive rule
  contradictions (A -> B -> C -> !A), contradictions inside Tier 1 and inside
  Tier 2, open loops, direct and systemic violations of mandatory Tier 1 premises, and proposes patches for conditionally
  inconsistent bridge rules using Lex Superior and Defeasible Logic. Use when reviewing or
  fixing context files, governance docs, AGENTS.md, CLAUDE.md, specs, or evals.
argument-hint: "[target]"
allowed-tools: Read, Grep, Glob
disallowed-tools: Edit, Write, NotebookEdit, Bash, PowerShell
license: MIT
---

# Transitive Consistency Audit & Context Fixer

Audit target: $ARGUMENTS

If no target is given, audit the governing documents of the current repository.

The full protocol is in [references/core-protocol.md](./references/core-protocol.md). Read it before Step 3. The steps below summarise it; where they are shorter, the protocol applies. The read tools `Read`, `Grep`, and `Glob` are pre-approved, and the file-editing and shell tools are disallowed while this skill runs. During an audit, never edit a file or run a command that changes anything.

Execute these steps strictly in order so both compact and frontier models maintain full multi-hop accuracy without context bloat.

## Step 1: Discover and Semantically Map Tiers

1. Locate governing Markdown and config files in the workspace, matching the guardrail rule's discovery set case-insensitively: `CONSTITUTION*`, `SECURITY*`, `RAILGUARDS*`, `GUARDRAILS*`, `SPECS*`, `CODING*RULES*`, `HARNESS*`, `HISTORY*`, `governing-documents/**`, `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `instructions.md`, ADRs (`adr*.md`, `adr/**`, `decisions/**`), CI workflows (`.github/workflows/*.yml` and `*.yaml`), and `*.eval.ts`.
2. Output a **Semantic Tier Table** mapping each discovered file (or section within a monolithic prompt) to **Tier 1 (A)**, **Tier 2 (B)**, or **Tier 3 (C)** based on functional role—never skip files because of custom filenames.

```mermaid
flowchart LR
    Discover["1. Map Files<br/>to Tiers 1–3"] --> Bind["2. Bind Quotes<br/>A → B & B → C"]
    Bind --> Test{"3. Test<br/>Tier 1, Tier 2, loops,<br/>direct, transitive, systemic?"}
    Test -->|"No"| Clean["Report clean scope<br/>+ UNVERIFIED BOUNDARY list"]
    Test -->|"Yes"| Fix["4. Propose Patch<br/>Block C + Scope B"]
```

## Step 2: Trace Grounded Single-Hop Chains

Decompose candidate rule interactions one hop at a time with verbatim quotes:

- **Premise `A` (Tier 1 — `file:section`):** `"<exact quote>"`
- **Bridge `B` (Tier 2 — `file:section`):** `"<exact quote>"` — explain how `A` motivates or derives `B`.
- **Execution `C` (Tier 3 — `file:section`):** `"<exact quote>"` — explain how `B` triggers, feeds, or enables `C`.

Also trace links between rules of the same tier (`A1 → A3`, `B1 → B3`) with the same verbatim quotes.

If a hop depends on an undocumented external service, env var, or team convention absent from the workspace, record `UNVERIFIED BOUNDARY` instead of inventing a rule.

## Step 3: Audit Violations

Tier 1 premises are MANDATORY. Apply each one exactly as written; never weaken or scope a premise to make a lower-tier rule fit.

1. **Inside Tier 1:** Test the premises against each other, directly and through chains (`A1 → A3 → ¬A2`). Premises that cannot all hold are a `FOUNDATION_CONFLICT`.
2. **Inside Tier 2:** Test the bridges against each other, directly and through chains (`B1 → B3 → ¬B2`, `B1 → C → ¬B2`). Bridges that cannot all hold together with Tier 1 are a bridge conflict, reported as a transitive conflict.
3. **Loops:** Classify every loop. A loop that no premise determines, or that runs through a negation, is an `OPEN_LOOP`; write its cycle as `LOOP: X → … → X`.
4. **Transitive:** Test whether executing `C` on artifacts produced by `B` negates, bypasses, or leaks protections guaranteed by `A`.
5. **Direct:** Test each Tier 2 and Tier 3 rule against Tier 1 on its own (`B → ¬A`, `C → ¬A`).
6. **Systemic:** Count violations per premise, treating each transitive chain, bridge conflict, direct violation, and open loop through the premise as one. Two or more violations of the same premise form one escalated `PREMISE DISREGARDED` finding.

- **If consistent:** Report `"No conflicts detected within the inspected documents"` alongside any `UNVERIFIED BOUNDARY` notes. Never claim formal mathematical proof.
- **If Tier 1 premises conflict:** Report `FOUNDATION_CONFLICT` with every premise involved, propose amendments to the Tier 1 documents as options, and let their owner decide. Never choose between premises or scope one. Mark findings that depend on a conflicting premise as provisional.
- **If an open loop exists:** Report `OPEN_LOOP` with its written cycle and ask the user to revoke or rewrite the rules, or split the loop into contained cases. Apply no fix automatically.
- **If `B` or `C` contradicts `A` directly:** Report a direct violation and proceed to Step 4, applying *Lex Superior* only.
- **If two or more rules violate the same premise:** Report `PREMISE DISREGARDED`, list every violating rule, and proceed to Step 4 for each.
- **If Tier 2 bridges conflict:** Proceed to Step 4. Block a lower-tier rule on the chain first; an unrooted bridge yields to one that serves a premise; otherwise scope one bridge with an exception, and ask the user which one when both serve premises.
- **If inconsistent:** Classify `B` as **conditionally inconsistent** (valid in isolation, but poorly scoped in the current execution context), halt the conflicting path, and proceed to Step 4. (Consult [references/canonical-chains.md](./references/canonical-chains.md) if calibrating edge cases.)

## Step 4: Context Fixing (Remediation Output)

When fixing context files or proposing edits, apply both mechanisms in priority order:

1. **Normative Hierarchy (*Lex Superior*):** Block or constrain `C` in Tier 3 documentation so raw execution cannot violate `A`. For a direct violation, amend or block the violating `B` or `C` instead. Never amend `A`.
2. **Defeasible Scoping (*Defeasible Logic*):** For a transitive conflict or a bridge conflict, rewrite Bridge Rule `B` in Tier 2 documentation with an explicit exception boundary (for example, requiring cryptographic hashing, redaction, or anonymization before data crosses into `C`).

For each finding, document the grounded conflict, the exposure vector, and the safeguard. A `PREMISE DISREGARDED` finding stays open until every listed rule is patched. Present exact unified diffs or replacement Markdown blocks. This skill cannot edit files or run shell commands; hand the proposed diff to the user, and apply it only after the user approves.

## Step 5: Ruling Line

End the audit with one final line, `RULING: <VALUE>`. Use the first applicable value in this order: `FOUNDATION_CONFLICT` (Tier 1 premises that cannot all hold), `OPEN_LOOP` (an open loop with a written cycle), `DISREGARDED` (two or more violations of one premise), `CONFLICT` (a transitive conflict or a bridge conflict), `DIRECT` (direct violations only), `BOUNDARY` (the verdict depends on an `UNVERIFIED BOUNDARY`), `CLEAN`.
