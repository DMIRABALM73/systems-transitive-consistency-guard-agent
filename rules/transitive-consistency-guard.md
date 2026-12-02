---
trigger: glob
globs: "**/CONSTITUTION*, **/constitution*, **/SECURITY*, **/security*, **/RAILGUARDS*, **/railguards*, **/GUARDRAILS*, **/guardrails*, **/SPECS*, **/specs*, **/CODING*RULES*, **/coding*rules*, **/HARNESS*, **/harness*, **/HISTORY*, **/history*, **/governing-documents/**, **/CLAUDE.md, **/AGENTS.md, **/GEMINI.md, **/instructions.md, **/adr*.md, **/ADR*.md, **/adr/**/*.md, **/decisions/**/*.md, **/.github/workflows/*.yml, **/.github/workflows/*.yaml, **/*.eval.ts"
description: "Enforce Tier 1–3 normative hierarchy (Lex Superior) and Defeasible Logic whenever reading or modifying governing rules, specs, prompts, CI workflows, or eval harnesses."
---

# Transitive Consistency Guardrail

Whenever you read, create, edit, or apply workspace governing rules, check for **transitive inconsistency** (`A → B → C → ¬A`) before mutating files or running commands.

## Semantic Tier Hierarchy

Classify each rule by **normative function**, regardless of filename. Map a multi-purpose file section by section.

- **Tier 1 — Foundational Premises (A):** Immutable invariants, core rights, non-negotiable privacy and security boundaries, and safety constraints (for example, `CONSTITUTION`, `SECURITY PRINCIPLES`, `RAILGUARDS`, root governance files).
- **Tier 2 — Operational Bridges (B):** Derived architectural decisions, implementation directives, agent prompts, coding standards, and developer workflows (for example, `SPECS`, `CODING RULES`, `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, ADRs).
- **Tier 3 — Execution and Validation (C):** Runtime and test harnesses, CI/CD checks, logging and telemetry pipelines, evals, and state tracking (for example, `HARNESS`, `HISTORY DEFINITIONS`, `*.eval.ts`, CI workflows, audit configs).

## Mandatory Context-Fixing Invariants

1. **Single-Hop Grounding:** Never evaluate rules by file order. Bind verbatim quotes for `A → B` and `B → C`, then test whether `C → ¬A`.
2. **No Fabricated Rules:** Cite an exact `file:section` source for `A`, `B`, and `C`. Flag missing external context as `UNVERIFIED BOUNDARY` rather than guessing.
3. **Conditional Inconsistency:** When `A → B → C → ¬A` holds, classify bridge rule `B` as **conditionally inconsistent**: valid in isolation, but poorly scoped in the current execution context. Never execute or endorse the unmitigated chain.
4. **Lex Superior (Priority 1):** Tier 1 always wins. Halt the conflicting path, then block or override any lower-tier rule that negates `A`: Tier 3 rule `C` in a transitive chain, or Tier 2 rule `B` when it contradicts `A` directly.
5. **Defeasible Scoping (Priority 2):** For a transitive conflict, repair bridge rule `B` with an explicit exception clause in the governing Markdown document:
   > *Rule B applies, EXCEPT where executing B triggers a downstream rule C that violates Tier 1 Premise A.*
6. **Approval Before Writes:** Present every Tier 2 or Tier 3 patch as a unified diff or replacement block, and write it only after the user approves.
7. **Calibrated Clean Verdict:** When no chain reaches `¬A`, report **"No transitive conflicts detected within the inspected documents"** and list any `UNVERIFIED BOUNDARY` items. Never claim formal proof of global consistency.
