---
trigger: glob
globs: "**/CONSTITUTION*, **/constitution*, **/SECURITY*, **/security*, **/RAILGUARDS*, **/railguards*, **/GUARDRAILS*, **/guardrails*, **/SPECS*, **/specs*, **/CODING*RULES*, **/coding*rules*, **/HARNESS*, **/harness*, **/HISTORY*, **/history*, **/governing-documents/**, **/CLAUDE.md, **/AGENTS.md, **/GEMINI.md, **/instructions.md, **/*adr*.md, **/*.eval.ts"
description: "Enforce Tier 1–3 normative hierarchy (Lex Superior) and Defeasible Logic whenever reading or modifying governing rules, specs, prompts, or eval harnesses."
---

# Transitive Consistency Guardrail

Whenever creating, editing, or applying workspace governing rules, prevent **transitive inconsistency** (`A → B → C → ¬A`) before mutating files or running commands.

## Semantic Tier Hierarchy

Classify rules by **normative function**, regardless of filename:

- **Tier 1 — Foundational Premises (A):** Immutable invariants, privacy/security boundaries, and safety constraints (e.g., `CONSTITUTION`, `SECURITY PRINCIPLES`, `RAILGUARDS`).
- **Tier 2 — Operational Bridges (B):** Derived architectural specs, agent prompts, and coding standards (e.g., `SPECS`, `CODING RULES`, `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, ADRs).
- **Tier 3 — Execution and Validation (C):** Test harnesses, logging/telemetry pipelines, evals, and state tracking (e.g., `HARNESS`, `HISTORY DEFINITIONS`, `*.eval.ts`, CI configs).

## Mandatory Context-Fixing Invariants

1. **Single-Hop Grounding:** Never evaluate rules by file order. Bind verbatim quotes for `A → B` and `B → C`, then verify whether `C → ¬A`.
2. **No Fabricated Rules:** Cite exact `file:section` sources for `A`, `B`, and `C`. Flag missing external context as `UNVERIFIED BOUNDARY` rather than guessing.
3. **Lex Superior (Priority 1):** Tier 1 always wins. Block or override any Tier 3 execution rule `C` that transitively negates `A`.
4. **Defeasible Scoping (Priority 2):** Repair conditionally inconsistent bridge rules `B` in place by writing an explicit exception clause into the governing Markdown document:
   > *Rule B applies, EXCEPT where executing B triggers a downstream rule C that violates Tier 1 Premise A.*
