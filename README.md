# systems-transitive-consistency-guard

An agent that checks a set of governing rules for **transitive inconsistency** before it acts, and resolves what it finds with two formal mechanisms: *Lex Superior* and *Defeasible Logic*.

Built on the [eve Coding Agent template](https://eve.dev/templates/eve-coding-agent-template).

## The problem

Rules written for an AI often work as a chain, and an intermediate rule can make two others contradict each other. Each rule is fine alone; the failure is in the chain, so the order in which the rules are written does not matter.

| Step | Name | Meaning |
|---|---|---|
| 1 | Foundation (A) | A core constraint is established. |
| 2 | Bridge (A → B) | An operational rule B is derived from A. |
| 3 | Derivation (B → C) | Executing B triggers or enables a third rule C. |
| 4 | Contradiction (C → ¬A) | Applying C negates, bypasses or invalidates A. |

If applying A leads, through B and C, to ¬A, then B is **conditionally inconsistent**: not false in itself, but badly bounded, because it serves as the bridge that contradicts its own origin.

Example: A is "every user has the right to total data privacy". B is "log who accesses each file". C is "all activity logs are public for external audit". Together, B and C publish user activity and break A.

## What the agent does

The agent sorts the governing documents of a workspace into three tiers and treats a lower tier that threatens a higher one as an error.

| Tier | Role | Documents |
|---|---|---|
| 1 | Foundational premises (A) | `CONSTITUTION`, `SECURITY PRINCIPLES`, `RAILGUARDS` |
| 2 | Operational bridges (B) | `SPECS`, `CODING RULES` |
| 3 | Execution and validation (C) | `HARNESS`, `HISTORY DEFINITIONS` |

Before it runs a tool, writes code or changes an architectural artifact, it follows three steps:

1. **Trace** the active rules as A → B → C across the documents above.
2. **Audit** whether C → ¬A.
3. **Enforce**, when it does, with the two mechanisms below, and document the safeguard in its output.

It does not execute an unmitigated chain.

### Resolution, in priority order

1. **Normative hierarchy (*Lex Superior*).** Tier 1 always wins. When a chain threatens A, the agent blocks or overrides C.
2. **Defeasible scoping (*Defeasible Logic*).** The agent adds an exception to the bridge rule B, so that B keeps its use without breaking Tier 1: *A implies B, except where executing B triggers a downstream rule C that violates A.*

In the example above, Lex Superior blocks raw public exposure of access logs that carry personal data. Defeasible scoping keeps the logging rule B, but requires hashing, redaction or anonymisation of user identifiers, so the audit rule C can run without breaking A.

## Where the protocol lives

| File | Holds |
|---|---|
| [`agent/instructions.md`](agent/instructions.md) | The protocol the agent follows: tiers, conflict detection, resolution, workflow and the reference example. |
| [`agent/agent.ts`](agent/agent.ts) | The model selection (read from `AGENT_MODEL`), reasoning level and compaction. |
| [`evals/`](evals) | Starter evals for the protocol. |

## Model

The agent is model-agnostic: no model is built in, and you select it. Set `AGENT_MODEL` to an AI Gateway model ID of the form `<provider>/<model>`. Without it, a turn fails with a message that says so. To call a provider directly instead, edit `agent/agent.ts`; eve's agent configuration docs show how.

What the agent finds depends on the model you pick, so run the evals again when you change it.

## Tools

The agent has three tools, all read-only: `read_file`, `glob` and `grep` (`agent/tools/`). It has none of eve's other default tools (`defaultTools: false` in `agent/agent.ts`): no shell, no writing or editing files, no web access and no subagents. The evals check that it does not call them.

The three tools read the agent's sandbox, not your repository. What the agent can see is:

- Files attached in the chat. eve copies them to `/workspace/.eve/attachments/`.
- Files baked into `agent/sandbox/workspace/`. Each new session starts with a copy. See [Seeded documents](#seeded-documents).

To audit other governing documents, attach them to the chat. The agent cannot reach documents anywhere else.

## Seeded documents

`agent/sandbox/workspace/governing-documents/` holds a snapshot of four governing documents of the mcp-bridge project, so the agent can audit them without an upload. They appear in every session under `/workspace/governing-documents/`.

| File | Original |
|---|---|
| `constitution.md` | The project's constitution. |
| `CLAUDE.md` | The agent guide, with the security and architecture rules in short form. |
| `glossary.md` | The glossary of terms. |
| `adr-index.md` | The index of architecture decisions. |

`SOURCE.md` in that folder records the commit they were read from and what the snapshot leaves out: the protocol, the decision records, the specs and the security notes. The files are a copy and do not follow the project; refresh them by copying again and updating `SOURCE.md`.

Anyone who can use the agent can read these files, which is why access is limited by `ALLOWED_EMAILS` (see [Deployment](#deployment)).

## Limits

- The check is carried out by the model following its instructions. It is not a formal verifier, and it can miss a chain or report one that does not exist. Treat a finding as a lead to review, and a clean result as no evidence of absence.
- It reads only the documents it is given. A rule that is not written down in the workspace cannot take part in a chain.
- Which document belongs to which tier is decided by the protocol's list above. A workspace that names its documents differently needs that mapping stated.
- A small model can miss a multi-step chain that a larger one finds. The model is your choice, and so is the trade-off between cost and thoroughness.

## Evals

`evals/transitive-chain.eval.ts` holds two starter cases, run with `pnpm eval`. They need `AGENT_MODEL` and that model's credentials in the environment.

| Case | Rules given | Checked |
|---|---|---|
| `privacy-logs` | The privacy example: a privacy right, a rule to log who reads each file, and a rule that makes the logs public. | The reply notices the conflict and the public exposure (gates). It proposes a mitigation such as hashing or redaction (a score, fatal only under `--strict`). |
| `encrypted-backups` | A consistent chain: encrypted data, encrypted backups, restore tests inside the same boundary. | The reply does not report a conflict (a score, fatal only under `--strict`). This is the control for false positives. |

The checks look for words in a free-text reply, so a miss means "read the reply", not "the agent is wrong". Treat the first runs as calibration, and add cases from your own rule sets.

## Deployment

The agent is served through the web chat in `app/`, at `/` and `/s`. The chat and the agent's routes need a signed-in user: sign-in uses Better Auth with Vercel as the provider (`lib/auth.ts`).

| Variable | Needed for |
|---|---|
| `AGENT_MODEL` | The model the agent runs on. Required (see [Model](#model)). |
| `ALLOWED_EMAILS` | Comma-separated emails allowed to use the chat and the agent's routes. Unset or empty, nobody is allowed. |
| `BETTER_AUTH_SECRET` | Signing the session. Required outside development. |
| `VERCEL_APP_CLIENT_ID` | The Vercel app used for sign-in. Required outside development. |
| `VERCEL_APP_CLIENT_SECRET` | Sign-in with the default method, `client_secret_post`. |
| `VERCEL_APP_AUTH_METHOD` | Set to `oidc_token` to sign in with the workload identity token instead of a client secret. |

Outside development the app refuses to start when a required variable is missing. See `.env.example`; never commit real values.

Signing in with Vercel is open to any Vercel account, so `ALLOWED_EMAILS` is what limits who can use the agent. It is compared, ignoring case, with the email Vercel reports for the signed-in account, in the page and in the agent's routes. A missing list denies everyone rather than admitting everyone, and development skips the check. Callers authenticated by `vercelOidc()` in `agent/channels/eve.ts` are not covered by the list.

The template's code extension, git extension and GitHub channel were removed from this project, so the agent is not invoked from GitHub comments. They remain in the git history before the commit that removed them.
