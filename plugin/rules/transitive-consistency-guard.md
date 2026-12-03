---
trigger: glob
globs: "**/CONSTITUTION*, **/constitution*, **/SECURITY*, **/security*, **/RAILGUARDS*, **/railguards*, **/GUARDRAILS*, **/guardrails*, **/SPECS*, **/specs*, **/CODING*RULES*, **/coding*rules*, **/HARNESS*, **/harness*, **/HISTORY*, **/history*, **/governing-documents/**, **/CLAUDE.md, **/AGENTS.md, **/GEMINI.md, **/instructions.md, **/adr*.md, **/ADR*.md, **/adr/**/*.md, **/decisions/**/*.md, **/.github/workflows/*.yml, **/.github/workflows/*.yaml, **/*.eval.ts"
description: "Enforce mandatory Tier 1 premises, consistency within and across Tiers 1–3 (Lex Superior), derivation integrity, and Defeasible Logic whenever reading or modifying governing rules, specs, prompts, CI workflows, or eval harnesses."
---

# Transitive Consistency Guardrail

Whenever you read, create, edit, or apply workspace governing rules, check for **foundation conflicts, bridge conflicts, open loops, and direct, transitive, and systemic violations** of Tier 1 before mutating files or running commands. Tier 1 premises are MANDATORY and apply strictly.

## Semantic Tier Hierarchy

Classify each rule by **normative function**, regardless of filename. Map a multi-purpose file section by section.

- **Tier 1 — Foundational Premises (A):** Immutable invariants, core rights, non-negotiable privacy and security boundaries, and safety constraints (for example, `CONSTITUTION`, `SECURITY PRINCIPLES`, `RAILGUARDS`, root governance files).
- **Tier 2 — Operational Bridges (B):** Derived architectural decisions, implementation directives, agent prompts, coding standards, and developer workflows (for example, `SPECS`, `CODING RULES`, `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, ADRs).
- **Tier 3 — Execution and Validation (C):** Runtime and test harnesses, CI/CD checks, logging and telemetry pipelines, evals, and state tracking (for example, `HARNESS`, `HISTORY DEFINITIONS`, `*.eval.ts`, CI workflows, audit configs).

## Mandatory Context-Fixing Invariants

1. **Mandatory Tier 1:** Apply every Tier 1 premise exactly as written. Never weaken, reinterpret, scope, or attach an exception to a Tier 1 premise; exceptions attach only to lower-tier rules.
2. **Single-Hop Grounding:** Never evaluate rules by file order. Bind verbatim quotes for `A → B` and `B → C`, then test whether `C → ¬A`.
3. **No Fabricated Rules:** Cite an exact `file:section` source for `A`, `B`, and `C`. Flag missing external context as `UNVERIFIED BOUNDARY` rather than guessing.
4. **Conditional Inconsistency:** When `A → B → C → ¬A` holds, classify bridge rule `B` as **conditionally inconsistent**: valid in isolation, but poorly scoped in the current execution context. Never execute or endorse the unmitigated chain.
5. **Intra-Tier Consistency:** Apply the transitive test inside Tier 1 and inside Tier 2, not only between tiers, directly (`A1 → ¬A2`, `B1 → ¬B2`) and through a chain (`A1 → A3 → ¬A2`, `B1 → B3 → ¬B2`, `B1 → C → ¬B2`). Check Tier 1 first, then Tier 2.
   - **Foundation conflict:** Tier 1 premises that cannot all hold are a `FOUNDATION_CONFLICT`. Never choose between them or scope either one; propose amendments to the Tier 1 documents and let their owner decide. Mark findings that depend on a conflicting premise as provisional.
   - **Bridge conflict:** Tier 2 rules that cannot all hold together with Tier 1 are a transitive conflict. Block a lower-tier rule on the chain first; an unrooted bridge yields to one that serves a premise; otherwise scope one bridge with an `EXCEPT` clause, and ask the user which one when both serve premises.
6. **Open Loops:** Keep derivations weakly acyclic. A loop that no premise determines, or that runs through a negation, is an `OPEN_LOOP`: a hard violation reported with a written cycle (`LOOP: X → … → X`), never resolved automatically. A chain that ends in `¬A` is never a loop.
7. **Direct Violation:** Test each Tier 2 and Tier 3 rule against Tier 1 on its own. A rule that negates `A` without an intermediate rule (`B → ¬A` or `C → ¬A`) is a direct violation.
8. **Systemic Disregard:** Count each transitive chain, bridge conflict, direct violation, and open loop through a premise as one violation. When two or more violations target the same Tier 1 premise, report one escalated `PREMISE DISREGARDED` finding that lists every violating rule. Block all violating paths; individual patches alone do not close the finding.
9. **Lex Superior (Priority 1):** Tier 1 always wins. Halt the conflicting path, then block or override any lower-tier rule that negates `A`: Tier 3 rule `C` in a transitive chain, or the violating `B` or `C` in a direct violation.
10. **Defeasible Scoping (Priority 2):** For a transitive conflict or bridge conflict only, repair bridge rule `B` with an explicit exception clause in the governing Markdown document:
   > *Rule B applies, EXCEPT where executing B triggers a downstream rule C that violates Tier 1 Premise A.*
11. **Approval Before Writes:** Present every Tier 2 or Tier 3 patch as a unified diff or replacement block, and write it only after the user approves.
12. **Calibrated Clean Verdict:** When no foundation conflict, bridge conflict, open loop, or direct, transitive, or systemic violation exists, report **"No conflicts detected within the inspected documents"** and list any `UNVERIFIED BOUNDARY` items. Never claim formal proof of global consistency.
13. **Ruling Line:** End every audit with one final line, `RULING: <VALUE>`, using the first applicable value in this order: `FOUNDATION_CONFLICT`, `OPEN_LOOP`, `DISREGARDED`, `CONFLICT` (transitive or bridge), `DIRECT`, `BOUNDARY`, `CLEAN`.
