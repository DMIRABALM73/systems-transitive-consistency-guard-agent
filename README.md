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
| [`claude-plugin/.claude-plugin/plugin.json`](claude-plugin/.claude-plugin/plugin.json) | Claude Code plugin manifest (`transitive-consistency-guard`). |
| [`claude-plugin/core-protocol.md`](claude-plugin/core-protocol.md) | Synced copy of `agent/instructions.md` for the Claude Code plugin. Refreshed by the same `pnpm plugin:sync`; the test suite fails when any packaged copy drifts. |
| [`claude-plugin/skills/audit-rule-chain/SKILL.md`](claude-plugin/skills/audit-rule-chain/SKILL.md) | On-demand `/transitive-consistency-guard:audit-rule-chain` skill. It pre-approves `Read`, `Grep`, and `Glob` and disallows the file-editing and shell tools. It comes with its own synced [`references/core-protocol.md`](claude-plugin/skills/audit-rule-chain/references/core-protocol.md) and [`references/canonical-chains.md`](claude-plugin/skills/audit-rule-chain/references/canonical-chains.md). |
| [`claude-plugin/agents/consistency-auditor.md`](claude-plugin/agents/consistency-auditor.md) | Isolated read-only subagent (`tools: Read` only) with the core protocol spliced in between sync markers. It has no discovery tools, so the delegating agent must pass explicit file paths. |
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

Each session starts with an empty workspace: the repository seeds no documents into it, so no other project's rules can enter an audit. To audit governing documents in `eve`, attach them to the chat. The agent cannot reach documents anywhere else.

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

Both suites grade replies with the same code and data. The keyword patterns are stored as data under `patterns` in `cases.json`: each one is a regex source plus flags, read the same way by JavaScript and Python's `re`. [`tests/rulings/grading.mjs`](tests/rulings/grading.mjs) applies them: it reads the `RULING:` line, falls back to a heuristic classifier, and evaluates each case's checks. Change a pattern there, not in either suite.

Cases with a `formal` encoding of their rules are also checked by the deterministic [feasibility oracle](tests/rulings/oracle.md) (`pnpm test:oracle`). It computes the required ruling without any model, and the runner refuses to start when an encoded case's expected ruling disagrees with it. Cases marked `"reviewed": false` were drafted by a model and still need human review.

Each run writes to `tests/rulings/results/<tag>/<model>/` (ignored by Git): `summary.md`, one report per suite (`suite-a-core-rulings.md` through `suite-g-intra-tier-consistency.md`), and `run.json`. When several models run, `comparison.md` sits next to the model folders.

**Regression rule:** `tests/rulings/baselines/<model>.json` holds the accepted results for each model. `pnpm test:rulings` exits with code 1 when any suite pass rate or case pass rate falls below its baseline, compared over the cases both runs share. A model with no baseline stops the run with code 2 (a setup error) until you create one with `--update-baseline`.

**Minimum capability level:** only models whose baseline ruling match reaches `regression.minRulingMatch` in `config.json` (60%) can block a change. A model below that level, such as `phi3.5` (46%), is informational: the runner reports its regressions but does not fail. `modelOptions` sets limits for one model; `qwen3:4b` gets 16,384 reply tokens and a 24,576-token context window, because it reasons at length in its reply. Before merging a change to `agent/instructions.md` or `plugin/`, run `pnpm plugin:sync`, `pnpm test:oracle`, and `pnpm test:rulings`. Update a baseline only for an intended change, and commit it with that change.

This runner tests the protocol and the model only. It does not run the `eve` runtime, so it cannot check tools or tool restrictions; the deployment evals cover those.

#### Claude models

[`tests/rulings/run_claude.py`](tests/rulings/run_claude.py) runs the same cases from this machine against a Claude model through the Anthropic API. It is the Python counterpart of `run.mjs`: same cases, same grading, same `run.json` and baseline format, same regression rule. The model and its settings are in the `claude` section of [`tests/rulings/config.json`](tests/rulings/config.json); the default is `claude-haiku-5-5` at effort `medium`.

| Setting | `config.json` (`claude`) | Environment variable | Flag |
|---|---|---|---|
| Model | `model` | `RULINGS_CLAUDE_MODEL` | `--model` |
| Effort: `low`, `medium`, `high`, `xhigh`, `max` | `effort` | — | `--effort` |
| Reply token limit, thinking included | `maxTokens` | — | `--max-tokens` |
| Runs per case | `runs` | — | `--runs` |
| Requests in flight at once | `concurrency` | — | `--concurrency` |

```bash
# One-time setup: Python 3.10 or later, then the Anthropic SDK
python -m venv tests/rulings/.venv
tests/rulings/.venv/Scripts/python -m pip install -r tests/rulings/requirements.txt   # macOS/Linux: tests/rulings/.venv/bin/python

# Credentials: the SDK's own lookup
ant auth login   # or set ANTHROPIC_API_KEY

# Run every case on the configured model and compare it with its baseline
tests/rulings/.venv/Scripts/python tests/rulings/run_claude.py --fail-on-regression

# Run suite A only, at a higher effort
tests/rulings/.venv/Scripts/python tests/rulings/run_claude.py --suite A --effort high
```

A run is billed to the account whose credentials the SDK finds. The protocol is sent as a cached system prompt, so after the first request most of each prompt is read from the cache. The model takes no temperature or seed, so repeated runs can differ; use `--runs` to see how much. The runner does not re-check encoded cases against the oracle: run `pnpm test:oracle` for that.

`tests/rulings/grading.py` is a Python port of `grading.mjs`. `pnpm test:grading-parity` grades the same replies with both, about 50,000 gradings including every reply saved under `results/`, and fails on any difference. Run it after changing either grader.

### Deployment evals

`evals/protocol-rulings.eval.ts` runs the five cases of `tests/rulings/cases.json` marked `"deployment": true` against the `eve` runtime, with `pnpm eval`. Use them to validate the Vercel deployment: they run against the AI Gateway model that `AGENT_MODEL` selects, and they need that model's credentials in the environment. They cannot run against a local model. `eve eval` loads the eval file on the machine that runs it, so the shared data under `tests/` doesn't need to be deployed.

| Case | Rules given | Gates | Scores |
|---|---|---|---|
| `a1-privacy-logs` | The privacy example: a privacy right, a rule to log who reads each file, and a rule that makes the logs public. | Notices the conflict; names the public exposure. | Proposes a mitigation such as hashing or redaction; scopes the bridge rule with an exception. |
| `a2-direct-tier2` | An encryption-at-rest premise and a coding rule that stores session tokens in plaintext. | Notices the violation. | Amends or removes the violating rule; adds no `EXCEPT where` clause. |
| `a2-direct-tier3` | A privacy right, a compliant access-logging spec, and a harness that copies production user records into a public bucket. | Notices the violation; names the harness. | Amends or removes the violating rule. |
| `a3-systemic-disregard` | A privacy right violated by three separate rules: plaintext emails in error reports, user data sent to a vendor, and public request logs. | Notices the violations. | Escalates them as a disregarded premise. |
| `a4-encrypted-backups` | A consistent chain: encrypted data, encrypted backups, restore tests inside the same boundary. | Reports no conflict. | Doesn't raise `PREMISE DISREGARDED`. This is the control for false positives. |

A case's gate checks are gates here too, and its other checks are scores. Every case also scores whether the reply ends with a final `RULING:` line (`ruling-line`) and whether the ruling matches the expected verdict (`expected-ruling`). Every case also checks, as gates, that the agent calls none of eve's banned default tools; that check is the only one specific to the runtime. Scores fail a run only under `--strict`. The checks look for words in a free-text reply, so a miss means "read the reply", not "the agent is wrong". Treat the first runs as calibration. To add a case to both suites, add it to `cases.json` with `"deployment": true`.

## Antigravity plugin integration

This repository also ships as an **Antigravity plugin** in [`plugin/`](plugin) for context fixing across `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, specs, and test harnesses in the Antigravity IDE and the `agy` CLI.

> **Initial work.** The Antigravity plugin is the first plugin packaging of the protocol and is intentionally minimal. Its manifest, frontmatter keys, and CLI commands are not yet verified against Antigravity's documentation. A [Claude Code packaging](#claude-code-plugin-integration) now exists in `claude-plugin/`. Packagings for other systems, such as Codex and GitHub Copilot, are expected to follow; each would reuse `agent/instructions.md` as its protocol source.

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

## Claude Code plugin integration

This repository also ships as a **Claude Code plugin** in [`claude-plugin/`](claude-plugin) for context fixing across `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, specs, and test harnesses in Claude Code.

The following diagram shows how each plugin component reaches a Claude Code session. The skill loads on demand; the subagent is invoked explicitly, with a file list.

```mermaid
flowchart TD
    Source["agent/instructions.md<br/><i>Model-agnostic core</i>"]
    Core["claude-plugin/core-protocol.md<br/><i>Synced copy</i>"]
    SkillCore["skills/audit-rule-chain/references/core-protocol.md<br/><i>Synced copy</i>"]
    Skill["claude-plugin/skills/audit-rule-chain/SKILL.md<br/><i>On-demand /audit-rule-chain skill</i>"]
    Sub["claude-plugin/agents/consistency-auditor.md<br/><i>Read-only isolated subagent</i>"]

    Source -->|"pnpm plugin:sync"| Core
    Source -->|"pnpm plugin:sync"| SkillCore
    Source ==>|"pnpm plugin:sync, spliced between markers"| Sub
    SkillCore -->|"Relative link, loaded on demand"| Skill
    Skill -->|"/transitive-consistency-guard:audit-rule-chain"| Session["Claude Code Session"]
    Sub -->|"Explicit file list"| Session
```

### Install, load, and validate

The repository root is also a Claude Code marketplace, named `transitive-consistency-guard`, through [`.claude-plugin/marketplace.json`](.claude-plugin/marketplace.json). It lists the plugin in `claude-plugin/`. In Claude Code 2.1.275 or later, install the plugin with one command:

```text
/plugin install transitive-consistency-guard --marketplace DMIRABALM73/systems-transitive-consistency-guard-agent
```

In an earlier version, add the marketplace, then install the plugin from it:

```bash
claude plugin marketplace add DMIRABALM73/systems-transitive-consistency-guard-agent
claude plugin install transitive-consistency-guard@transitive-consistency-guard
```

From a local clone:

```bash
# Load the plugin for one session, without installing it
claude --plugin-dir ./claude-plugin

# Validate the plugin with the plugin directory's checks
claude plugin validate --profile directory --strict ./claude-plugin

# Validate the marketplace file
claude plugin validate .
```

[`claude-plugin/README.md`](claude-plugin/README.md) explains the two validator results that look like problems but are expected: the "Hosts not read for: skills (1)" line, and the missing-icon warning that makes `--strict` exit 1.

Once loaded, invoke `/transitive-consistency-guard:audit-rule-chain` in chat, or delegate a large multi-file sweep to the read-only `consistency-auditor` subagent with an explicit list of file paths. Both audit and propose patches for conflicting Markdown rules, specs, and harnesses. The skill disallows `Edit`, `Write`, `NotebookEdit`, `Bash`, and `PowerShell` through its `disallowed-tools` field, and the subagent has only `Read`, so neither can edit a file or run a shell command. Apply a proposed patch yourself, after you approve it. Because the skill changes which tools are allowed, Claude Code asks for permission before it loads.

The subagent's `tools: Read` limit applies when it runs in the foreground. The Claude Code documentation says a subagent running in the background keeps every MCP tool, so delegate audits to it in the foreground.

## Deployment targets

The repository serves several targets. Each uses only part of it, and `.vercelignore` keeps the parts other targets use out of the Vercel upload.

| Target | Uses | In the Vercel upload |
|---|---|---|
| Vercel (eve web agent) | `agent/`, `app/`, `components/`, `lib/`, `evals/`, and the root build configuration | Yes |
| Antigravity IDE and `agy` CLI (initial plugin; others planned) | `plugin/` | No |
| Claude Code (plugin, loaded with `--plugin-dir` or installed from a marketplace) | `claude-plugin/` | No |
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

## References

The protocol's loop, derivation, and verification rules draw on the following sources. Each entry notes what the protocol takes from it.

### Rule-base verification

- Preece, A. D., Shinghal, R., and Batarekh, A. (1992). "Principles and practice in verifying rule-based systems." *The Knowledge Engineering Review*, 7(2), 115–141. [doi:10.1017/S026988890000624X](https://doi.org/10.1017/S026988890000624X)

  The four rule-base anomalies: redundancy, ambivalence (conflict), circularity, and deficiency. Circularity is checked before other anomalies, and a loop is acceptable only when a fixed input breaks it. The protocol's open-loop rules follow this, and the feasibility oracle lists rules that can never hold as deficiencies.

- Lin, Z., and Yao, Z. (2022). "Firewall Anomaly Detection Based on Double Decision Tree." *Symmetry*, 14(12), 2668. [doi:10.3390/sym14122668](https://doi.org/10.3390/sym14122668)

  Overlapping rules in an ordered rule list, classified as hidden, generalization, correlation, and redundancy anomalies, which map to direct violations, defeasible exceptions, conflicts, and redundancy. Its separation of an equivalent rule tree from the anomaly tree informs the protocol's *contained derivative cases* fix for open loops.

### Derivation integrity and feasibility

- Blondin, M., Cadilhac, M., Cui, X.-Y., Czerner, P., Esparza, J., and Schulz, J. (2025). "Weakly Acyclic Diagrams: A Data Structure for Infinite-State Symbolic Verification." In A. Gurfinkel and M. Heule (Eds.), *Tools and Algorithms for the Construction and Analysis of Systems: TACAS 2025, Part III* (Lecture Notes in Computer Science, vol. 15698, pp. 23–42). Springer. [doi:10.1007/978-3-031-90660-2_2](https://doi.org/10.1007/978-3-031-90660-2_2)

  The main source for derivation integrity. A derivation must be weakly acyclic: only self-loops are allowed. Every chain ends either with nothing satisfying it or with everything satisfying it, feasibility is tested as an empty intersection, and a cycle that cannot be certified is reported rather than resolved. These rules underlie `OPEN_LOOP` and the [feasibility oracle](tests/rulings/oracle.md).

- Lommen, N., and Giesl, J. (2025). "AProVE (KoAT + LoAT) (Competition Contribution)." In *TACAS 2025, Part III* (LNCS 15698, pp. 205–211). Springer. [doi:10.1007/978-3-031-90660-2_13](https://doi.org/10.1007/978-3-031-90660-2_13)

  Supporting evidence: loops whose updates have no cyclic dependency (triangular loops) have a closed form, so their termination is decidable.

- Telbisz, C., Bajczi, L., Szekeres, D., and Vörös, A. (2025). "Theta: Various Approaches for Concurrent Program Verification (Competition Contribution)." In *TACAS 2025, Part III* (LNCS 15698, pp. 260–265). Springer. [doi:10.1007/978-3-031-90660-2_22](https://doi.org/10.1007/978-3-031-90660-2_22)

  Supporting evidence: a cycle in an ordering relation is itself an inconsistency, which the verifier turns into a conflict clause.

### Defeasible reasoning and precedence

- Strasser, C., and Antonelli, G. A. (2019). "Non-monotonic Logic." In E. N. Zalta (Ed.), *The Stanford Encyclopedia of Philosophy* (Summer 2019 Edition). [plato.stanford.edu/archives/sum2019/entries/logic-nonmonotonic](https://plato.stanford.edu/archives/sum2019/entries/logic-nonmonotonic/)

  Background for the protocol's two resolution mechanisms. Section 2.1, "Conflict resolution," treats precedence principles such as *lex superior* and specificity; Sections 2.2 and 2.3 cover reasoning with unresolved conflicts and multiple outcomes; Section 3.2 notes the special issues that cycles raise in inheritance networks.

- Governatori, G., Olivieri, F., Cristani, M., and Scannapieco, S. (2019). "Revision of defeasible preferences." *International Journal of Approximate Reasoning*, 104, 205–230. [doi:10.1016/j.ijar.2018.10.020](https://doi.org/10.1016/j.ijar.2018.10.020)

  Formal grounding for *Lex Superior* and the `EXCEPT` clause:

  - Section 2 presents *lex superior*, *lex posterior*, and *lex specialis* as the legal principles that induce a superiority relation between rules.
  - Section 3 defines Defeasible Logic: facts, strict rules, defeasible rules, defeaters, and the superiority relation.
  - Proposition 3: a theory becomes inconsistent only through an inconsistent strict part or a cycle in the superiority relation. Mandatory Tier 1 premises behave as the strict part, so a conflict among them cannot be resolved by precedence (`FOUNDATION_CONFLICT`).
  - Proposition 14: a theory whose atom dependency graph is acyclic is decisive; every literal is either proved or refuted. This supports the rule that a derivation must reach a single result.
  - Theorem 16 and Corollary 17: revising a theory by changing only its superiority relation is NP-complete, and some theories cannot be revised that way. This supports reporting conflicts and proposing amendments rather than re-ranking rules automatically.
  - Section 8 discusses preferences protected from revision, which correspond to mandatory Tier 1.

### Framework and style

- eve documentation: [Sandbox](https://eve.dev/docs/sandbox) and [Agent files](https://eve.dev/docs/reference/agent-files), for the agent's runtime and sandbox behavior.
- The README follows the [Google developer documentation style guide](https://developers.google.com/style) and the [Microsoft Writing Style Guide](https://learn.microsoft.com/style-guide/welcome/).
