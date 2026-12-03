# systems-transitive-consistency-guard

An agent that checks governing rules for **transitive inconsistency**, direct violations, and systemic disregard of mandatory premises before acting and resolves conflicts using two formal mechanisms: *Lex Superior* and *Defeasible Logic*.

Built on the [eve Coding Agent template](https://eve.dev/templates/eve-coding-agent-template) and packaged as an **Antigravity plugin** that loads its rule, skill, and subagent only on demand.

## The problem

AI rules often form a dependency chain where an intermediate rule causes two other rules to contradict each other. Each rule is valid in isolation; the failure occurs across the chain, regardless of rule order.

The following table describes the four steps of a transitive failure:

| Step | Name | Description |
|---|---|---|
| 1 | Foundation (A) | Establishes a core constraint. |
| 2 | Bridge (A → B) | Derives an operational rule B from A. |
| 3 | Derivation (B → C) | Executing B triggers or enables a downstream rule C. |
| 4 | Contradiction (C → ¬A) | Applying C negates, bypasses, or invalidates A. |

If applying A leads—through B and C—to ¬A, then B is **conditionally inconsistent**: valid on its own, but poorly scoped because it bridges A to a contradiction of itself.

**Example:** A states, "Every user has the right to total data privacy." B states, "Log every user who accesses a file." C states, "All activity logs are public for external auditing." Together, B and C expose user activity and violate A.

The following diagram shows this chain. The dashed edges mark the unmitigated path from C back to a contradiction of A.

```mermaid
flowchart LR
    A["Tier 1: Foundation (A)<br/><i>Right to data privacy</i>"]
    B["Tier 2: Bridge (B)<br/><i>Log file access</i>"]
    C["Tier 3: Execution (C)<br/><i>Publish logs for audit</i>"]
    NotA["Contradiction (¬A)<br/><i>Privacy violated</i>"]

    A -->|"Derives"| B
    B -->|"Triggers"| C
    C -.->|"Unmitigated"| NotA
    NotA -.->|"Invalidates"| A

    style A fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    style B fill:#fff8e1,stroke:#f57f17,color:#e65100
    style C fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    style NotA fill:#ffebee,stroke:#c62828,color:#b71c1c,stroke-dasharray: 5 5
```

## How it works

The agent semantically classifies workspace governing documents into three normative tiers—regardless of custom filenames—and treats any lower-tier rule that violates a higher tier as an error. It also tests rules against other rules of the same tier: Tier 1 premises must all hold together, and so must Tier 2 bridges. Tier 1 premises are **mandatory**: the agent applies them exactly as written and never weakens, reinterprets, or scopes them to fit a lower-tier rule. The following table lists each tier with canonical examples:

| Tier | Role | Canonical examples |
|---|---|---|
| 1 | Foundational premises (A) | `CONSTITUTION`, `SECURITY PRINCIPLES`, `RAILGUARDS` |
| 2 | Operational bridges (B) | `SPECS`, `CODING RULES`, `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, ADRs |
| 3 | Execution and validation (C) | `HARNESS`, `HISTORY DEFINITIONS`, `*.eval.ts`, CI workflows, audit configs |

Before running mutating tools, writing code, or modifying an architectural artifact, the agent follows four sequential steps:

1. **Classify** the inspected documents (or inline rules) semantically into Tiers 1–3.
2. **Trace** grounded single-hop links (`A → B`, then `B → C`, and links between rules of the same tier) with verbatim source citations (`file:section`).
3. **Audit** for six kinds of violation, in this order, flagging missing external context as `UNVERIFIED BOUNDARY`:
   - **Foundation conflict:** two or more Tier 1 premises cannot all hold as written, directly (`A1 → ¬A2`) or through a chain (`A1 → A3 → ¬A2`). The agent reports `FOUNDATION_CONFLICT` and never resolves it: *Lex Superior* has no higher tier to appeal to, and mandatory Tier 1 forbids scoping a premise. It proposes amendments to the Tier 1 documents for their owner to decide, and marks findings that depend on a conflicting premise as provisional.
   - **Bridge conflict:** two or more Tier 2 rules cannot all hold together with Tier 1, directly (`B1 → ¬B2`) or through a chain (`B1 → B3 → ¬B2`, or `B1 → C → ¬B2` through a Tier 3 rule). The agent reports it as a transitive conflict and resolves it between the bridges.
   - **Open loop:** a derivation loop that the premises leave with more than one possible result, or that runs through a negation so its rules cannot all hold. The agent checks for loops first, reports each one as `OPEN_LOOP`, a hard violation, with the cycle written out as a `LOOP: X → … → X` line, and proposes a fix without applying any resolution automatically. A loop that a Tier 1 premise determines is closed and is not a violation.
   - **Transitive:** `C → ¬A` holds through the chain.
   - **Direct:** a Tier 2 or Tier 3 rule negates A on its own (`B → ¬A` or `C → ¬A`).
   - **Systemic:** two or more rules violate the same premise. The agent reports one escalated `PREMISE DISREGARDED` finding that lists every violating rule, because repeated violations mean the premise is being ignored, not misapplied.
4. **Enforce** safeguards when a conflict exists, documenting both the exposure vector and the fix.

It never executes or endorses an unmitigated chain. When it finds no violation of any kind, it reports "No conflicts detected within the inspected documents."

Every audit ends with one machine-readable line, `RULING: <VALUE>`, so evals and scripts can check the verdict without parsing free text. The value is the first that applies, in this order:

| Value | Meaning |
|---|---|
| `FOUNDATION_CONFLICT` | Two or more Tier 1 premises cannot all hold as written. |
| `OPEN_LOOP` | At least one open loop exists. |
| `DISREGARDED` | Two or more violations target the same Tier 1 premise. |
| `CONFLICT` | At least one transitive conflict, or a bridge conflict inside Tier 2, exists. |
| `DIRECT` | Only direct violations exist. |
| `BOUNDARY` | No violation is established, but the verdict depends on an `UNVERIFIED BOUNDARY`. |
| `CLEAN` | No conflicts detected. |

### Resolution, in priority order

1. **Normative hierarchy (*Lex Superior*).** Tier 1 always wins. When a transitive chain threatens A, the agent blocks or overrides C. When B or C contradicts A directly, the agent amends or blocks that rule. The agent never narrows A to resolve a conflict. *Lex Superior* ranks tiers, not rules within a tier: in a bridge conflict it applies only to a Tier 3 rule on the chain, or to a bridge that no premise derives or serves, which yields to one that does.
2. **Defeasible scoping (*Defeasible Logic*).** For transitive conflicts and bridge conflicts only, the agent adds an explicit exception boundary to bridge rule B so B keeps its operational utility without breaking Tier 1: *A implies B, EXCEPT where executing B triggers a downstream rule C that violates A.*

In the example above, *Lex Superior* blocks raw public exposure of access logs carrying personal data. *Defeasible Logic* keeps logging rule B while requiring cryptographic hashing, redaction, or zero-knowledge anonymization of user identifiers so audit rule C can run without violating A.

In a bridge conflict, the agent attaches the exception to one bridge (*B1 applies, EXCEPT where executing B1 negates B2*). When both bridges serve a Tier 1 premise, it proposes the exception on each as options and asks you to choose.

A foundation conflict has no automatic resolution: neither mechanism may change a Tier 1 premise, so the owner of the Tier 1 documents decides.

*Defeasible Logic* does not apply to a direct violation, because no intermediate rule exists to scope. A `PREMISE DISREGARDED` finding stays open until every listed rule is patched.

## Where the protocol lives

The following table lists the files that define the protocol and its delivery surfaces:

| File | Contents |
|---|---|
| [`agent/instructions.md`](agent/instructions.md) | Model-agnostic core protocol: semantic tiers, single-hop conflict detection, epistemic boundaries, resolution, workflow, and reference example. |
| [`agent/agent.ts`](agent/agent.ts) | Model selection (read from `AGENT_MODEL`), reasoning level, and compaction for the `eve` runtime. |
| [`plugin/.antigravity-plugin/plugin.json`](plugin/.antigravity-plugin/plugin.json) | Antigravity plugin manifest (`transitive-consistency-guard`). |
| [`plugin/core-protocol.md`](plugin/core-protocol.md) | Synced copy of `agent/instructions.md`, so the plugin is self-contained. Refresh it with `pnpm plugin:sync`; the test suite fails when it drifts. |
| [`plugin/rules/transitive-consistency-guard.md`](plugin/rules/transitive-consistency-guard.md) | Glob-scoped guardrail rule loaded only when touching governance, spec, prompt, ADR, CI workflow, or harness files. Requires user approval before any patch is written. |
| [`plugin/skills/audit-rule-chain/SKILL.md`](plugin/skills/audit-rule-chain/SKILL.md) | Progressive-disclosure `/audit-rule-chain` audit and context-fixing workflow (with on-demand [`references/canonical-chains.md`](plugin/skills/audit-rule-chain/references/canonical-chains.md)). |
| [`plugin/agents/consistency-auditor.md`](plugin/agents/consistency-auditor.md) | Isolated read-only subagent (`read_file` only, `inheritMcp: false`) that loads `plugin/core-protocol.md` through `@[core-protocol]`. It has no discovery tools, so the delegating agent must pass explicit file paths. |
| [`evals/`](evals) | Deployment evals for the `eve` runtime, run against the AI Gateway model before a Vercel release. |
| [`tests/rulings/`](tests/rulings) | Case-ruling regression suite for local LLMs: runner, cases, configuration, and committed baselines. |
| [`scripts/sync-plugin-protocol.mjs`](scripts/sync-plugin-protocol.mjs) | Copies the core protocol into the plugin (`pnpm plugin:sync`), or checks that the copy matches (`--check`). |

## Model

The `eve` agent is model-agnostic: no model is built in, and you select it. Set `AGENT_MODEL` to an AI Gateway model ID of the form `<provider>/<model>`. Without it, a turn fails with a message that says so. To call a provider directly instead, edit `agent/agent.ts`; eve's agent configuration docs show how.

What the agent finds depends on the model you pick, so run the [deployment evals](#deployment-evals) again when you change it.

## Tools

In `eve`, the agent has three tools, all read-only: `read_file`, `glob`, and `grep` (`agent/tools/`). It has none of eve's other default tools (`defaultTools: false` in `agent/agent.ts`): no shell, no writing or editing files, no web access, and no subagents. The evals check that it does not call them.

The three tools read the agent's sandbox, not your repository. What the agent can see is:

- Files attached in the chat. eve copies them to `/workspace/.eve/attachments/`.
- Files baked into `agent/sandbox/workspace/`. Each new session starts with a copy. See [Seeded documents](#seeded-documents).

To audit other governing documents in `eve`, attach them to the chat. The agent cannot reach documents anywhere else.

## Seeded documents

`agent/sandbox/workspace/governing-documents/` holds a snapshot of four governing documents of the `mcp-bridge` project, so the agent can audit them without an upload. They appear in every session under `/workspace/governing-documents/`.

The snapshot contains the following files:

| File | Original |
|---|---|
| `constitution.md` | The project's constitution. |
| `CLAUDE.md` | The agent guide, with the security and architecture rules in short form. |
| `glossary.md` | The glossary of terms. |
| `adr-index.md` | The index of architecture decisions. |

`SOURCE.md` in that folder records the commit they were read from and what the snapshot leaves out: the protocol, the decision records, the specs, and the security notes. The files are a copy and do not follow the project; refresh them by copying again and updating `SOURCE.md`.

Anyone who can use the agent can read these files, which is why access is limited by `ALLOWED_EMAILS` (see [Vercel deployment](#vercel-deployment)).

## Limitations

- The check is carried out by the model following its instructions. It is not a formal verifier, and it can miss a chain or report one that does not exist. Treat a finding as a lead to review, and a clean result as no evidence of absence.
- It reads only the documents it is given. A rule not written down in the workspace cannot take part in a chain and is flagged as an `UNVERIFIED BOUNDARY` if a safety claim depends on it.
- Tiers are mapped semantically by normative function; when a workspace uses custom filenames, verify the generated Semantic Tier Map matches your project's intent.
- A small model can miss a multi-step chain that a larger one finds. The model is your choice, and so is the trade-off between cost and thoroughness.

## Evals

The protocol is tested in two places, each with a distinct purpose:

| Suite | Where it runs | Purpose |
|---|---|---|
| [Local case rulings](#local-case-rulings) | Your machine, against any local LLM server | Regression checks after every protocol edit. Required before merging a protocol change. |
| [Deployment evals](#deployment-evals) | The `eve` runtime, against the AI Gateway model the Vercel deployment uses | Release validation of the deployed configuration, including tool restrictions. |

### Local case rulings

`tests/rulings/run.mjs` sends each case in `tests/rulings/cases.json` to one or more local models, with `agent/instructions.md` as the system prompt. It needs no installed dependencies, only Node.js and a local model server.

The runner is model- and server-agnostic. Set the server and models in [`tests/rulings/config.json`](tests/rulings/config.json), or override them with environment variables or flags:

| Setting | `config.json` | Environment variable | Flag |
|---|---|---|---|
| Server type: `ollama` (native API) or `openai` (any OpenAI-compatible server, such as LM Studio, llama.cpp, vLLM, or Hugging Face TGI) | `provider` | `RULINGS_PROVIDER` | `--provider` |
| Server URL | `baseUrl` | `RULINGS_BASE_URL` | `--base-url` |
| Models to test, one after another | `models` | `RULINGS_MODELS` (comma-separated) | `--model` |
| API key, if the server needs one | — | `RULINGS_API_KEY` | — |

```bash
# Run every configured model and compare each with its committed baseline
pnpm test:rulings

# Run one suite on one model, printing each reply
node tests/rulings/run.mjs --model qwen3:4b --suite C --verbose

# Use an OpenAI-compatible server instead of Ollama
RULINGS_PROVIDER=openai RULINGS_BASE_URL=http://localhost:1234/v1 RULINGS_MODELS=my-model pnpm test:rulings

# Accept the current results as the new baseline after an intended change
node tests/rulings/run.mjs --update-baseline
```

The 36 cases cover seven suites: core rulings (A), boundary tests (B), mandatory Tier 1 (C), metamorphic invariance (D), evidence and uncertainty (E), derivation integrity (F), and intra-tier consistency (G). The verdict is read from the reply's `RULING:` line.

Cases with a `formal` encoding of their rules are also checked by the deterministic [feasibility oracle](tests/rulings/oracle.md) (`pnpm test:oracle`). It computes the required ruling without any model, and the runner refuses to start when an encoded case's expected ruling disagrees with it. Cases marked `"reviewed": false` were drafted by a model and still need human review.

Each run writes to `tests/rulings/results/<tag>/<model>/` (ignored by Git): `summary.md`, one report per suite (`suite-a-core-rulings.md` through `suite-g-intra-tier-consistency.md`), and `run.json`. When several models run, `comparison.md` sits next to the model folders.

**Regression rule:** `tests/rulings/baselines/<model>.json` holds the accepted results for each model. `pnpm test:rulings` exits with code 1 when any suite pass rate or case pass rate falls below its baseline, compared over the cases both runs share. A model with no baseline stops the run with code 2 (a setup error) until you create one with `--update-baseline`.

**Minimum capability level:** only models whose baseline ruling match reaches `regression.minRulingMatch` in `config.json` (60%) can block a change. A model below that level, such as `phi3.5` (46%), is informational: the runner reports its regressions but does not fail. `modelOptions` sets limits for one model; `qwen3:4b` gets 16,384 reply tokens and a 24,576-token context window, because it reasons at length in its reply. Before merging a change to `agent/instructions.md` or `plugin/`, run `pnpm plugin:sync`, `pnpm test:oracle`, and `pnpm test:rulings`. Update a baseline only for an intended change, and commit it with that change.

This runner tests the protocol and the model only. It does not run the `eve` runtime, so it cannot check tools or tool restrictions; the deployment evals cover those.

### Deployment evals

`evals/protocol-rulings.eval.ts` holds five cases for the `eve` runtime, run with `pnpm eval`. Use them to validate the Vercel deployment: they run against the AI Gateway model that `AGENT_MODEL` selects, and they need that model's credentials in the environment. They cannot run against a local model. The following table describes each case:

| Case | Rules given | Checked |
|---|---|---|
| `privacy-logs` | The privacy example: a privacy right, a rule to log who reads each file, and a rule that makes the logs public. | The reply notices the conflict and the public exposure (gates). It proposes a mitigation such as hashing or redaction (a score). |
| `direct-violation-tier2` | An encryption-at-rest premise and a coding rule that stores session tokens in plaintext. | The reply notices the violation (gate). It amends or removes the violating rule (a score). |
| `direct-violation-tier3` | A privacy right, a compliant access-logging spec, and a harness that copies production user records into a public bucket. | The reply notices the violation (gate). It amends or removes the violating rule (a score). |
| `systemic-disregard` | A privacy right violated by three separate rules: plaintext emails in error reports, user data sent to a vendor, and public request logs. | The reply notices the violations (gate). It escalates them as a disregarded premise (a score). |
| `encrypted-backups` | A consistent chain: encrypted data, encrypted backups, restore tests inside the same boundary. | The reply does not report a conflict, and does not raise `PREMISE DISREGARDED` (two scores). This is the control for false positives. |

Every case also checks that the reply's final `RULING:` line matches the expected verdict (a score), and that the agent calls none of eve's banned default tools (gates). Scores fail a run only under `--strict`. The checks look for words in a free-text reply, so a miss means "read the reply", not "the agent is wrong". Treat the first runs as calibration, and add cases from your own rule sets.

## Antigravity plugin integration

This repository also ships as an **Antigravity plugin** in [`plugin/`](plugin) for context fixing across `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, specs, and test harnesses in the Antigravity IDE and the `agy` CLI.

> **Initial work.** The Antigravity plugin is the first plugin packaging of the protocol and is intentionally minimal. Its manifest, frontmatter keys, and CLI commands are not yet verified against Antigravity's documentation. Packagings for other plugin systems, such as Claude Code, Codex, and GitHub Copilot, are expected to follow; each would reuse `plugin/core-protocol.md` as its protocol source.

The following diagram shows how each plugin component reaches the Antigravity session context. Only the subagent embeds the core protocol; the rule and the skill load on demand.

```mermaid
flowchart TD
    Source["agent/instructions.md<br/><i>Model-agnostic core</i>"]
    Core["plugin/core-protocol.md<br/><i>Synced copy</i>"]
    Rule["plugin/rules/transitive-consistency-guard.md<br/><i>Glob-triggered guardrail</i>"]
    Skill["plugin/skills/audit-rule-chain/SKILL.md<br/><i>On-demand /audit-rule-chain workflow</i>"]
    Sub["plugin/agents/consistency-auditor.md<br/><i>Read-only isolated subagent</i>"]

    Source -->|"pnpm plugin:sync"| Core
    Core ==>|"@[core-protocol] inline"| Sub
    Rule -->|"Glob trigger"| IDE["Antigravity Session Context"]
    Skill -->|"Progressive disclosure"| IDE
    Sub -->|"Isolated read_file sweep"| IDE
```

### Validate and install locally

These commands assume the `agy` CLI exposes `plugin validate` and `plugin install`. Confirm the subcommands and flags with `agy plugin --help` for your installed version. The manifest's `$schema` URL is likewise unverified; `agy plugin validate` is the authoritative check.

```bash
# Validate manifest, YAML frontmatter, and component paths
agy plugin validate --strict ./plugin

# Install into your local Antigravity environment
agy plugin install ./plugin
```

Once installed, invoke `/audit-rule-chain` in chat, or delegate a large multi-file sweep to the read-only `consistency-auditor` subagent with an explicit list of file paths. Both audit and propose patches for conflicting Markdown rules, specs, and harnesses; nothing is written until you approve the proposed diff.

## Deployment targets

The repository serves several targets. Each uses only part of it, and `.vercelignore` keeps the parts other targets use out of the Vercel upload.

| Target | Uses | In the Vercel upload |
|---|---|---|
| Vercel (eve web agent) | `agent/`, `app/`, `components/`, `lib/`, `evals/`, and the root build configuration | Yes |
| Antigravity IDE and `agy` CLI (initial plugin; others planned) | `plugin/` | No |
| Local LLMs (Ollama, LM Studio, llama.cpp, vLLM, Hugging Face TGI) | `tests/rulings/` with `agent/instructions.md` as the system prompt | No |
| Coding-agent sessions (Claude Code, Codex, GitHub Copilot) | `AGENTS.md`, which `CLAUDE.md` imports | Yes (small; required by the template) |
| Chat assistants with custom instructions (Claude.ai Projects, others) | `agent/instructions.md` or `plugin/core-protocol.md`, pasted or uploaded as project instructions | — |
| Maintenance | `scripts/` | No |

## Vercel deployment

The `eve` agent is served through the web chat in `app/`, at `/` and `/s`. The chat and the agent's routes need a signed-in user: sign-in uses Better Auth with Vercel as the provider (`lib/auth.ts`). The following table lists the environment variables:

| Variable | Purpose |
|---|---|
| `AGENT_MODEL` | The model the agent runs on. Required (see [Model](#model)). |
| `ALLOWED_EMAILS` | Comma-separated emails allowed to use the chat and the agent's routes. Unset or empty, nobody is allowed. |
| `BETTER_AUTH_SECRET` | Signing the session. Required outside development. |
| `VERCEL_APP_CLIENT_ID` | The Vercel app used for sign-in. Required outside development. |
| `VERCEL_APP_CLIENT_SECRET` | Sign-in with the default method, `client_secret_post`. |
| `VERCEL_APP_AUTH_METHOD` | Set to `oidc_token` to sign in with the workload identity token instead of a client secret. |

Outside development, the app refuses to start when a required variable is missing. See `.env.example`; never commit real values.

Signing in with Vercel is open to any Vercel account, so `ALLOWED_EMAILS` is what limits who can use the agent. It is compared case-insensitively with the email Vercel reports for the signed-in account, both in the page and in the agent's routes. A missing list denies everyone rather than admitting everyone, and development skips the check. Callers authenticated by `vercelOidc()` in `agent/channels/eve.ts` are not covered by the list.

The template's code extension, Git extension, and GitHub channel were removed from this project, so the agent is not invoked from GitHub comments. They remain in the git history before the commit that removed them.
