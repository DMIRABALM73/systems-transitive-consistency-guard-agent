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
| [`agent/agent.ts`](agent/agent.ts) | The model (`google/gemini-2.5-flash-lite`), reasoning level and compaction. |

## Limits

- The check is carried out by the model following its instructions. It is not a formal verifier, and it can miss a chain or report one that does not exist. Treat a finding as a lead to review, and a clean result as no evidence of absence.
- It reads only the documents it is given. A rule that is not written down in the workspace cannot take part in a chain.
- Which document belongs to which tier is decided by the protocol's list above. A workspace that names its documents differently needs that mapping stated.

## Deployment and channels

The selected channels are configured through Vercel Connect. Mention @systems-transitive-consistency-guard in a GitHub issue or pull request comment after deployment. Set GITHUB_BOT_NAME to your GitHub App slug if it differs from the project name. GitHub invocations require repository owner, member, or collaborator standing.

The code extension provides investigation, review, and read-only worker skills. Edits use code__apply_patch.

Authenticated git__gh commands require a signed-in caller and use a user access token from the selected GitHub App through Vercel Connect. GitHub limits that token to the intersection of the caller's access and the App's repository access and permissions; DMIRABALM73 is the selected GitHub App owner. Turns started from a GitHub comment cannot run git__gh: they work from the checked-out repository and reply in the thread, so content under review cannot use the commenter's access elsewhere. Public source may also be readable without authentication. Channel replies and the initial repository checkout use an App installation token, not the caller's token. Keep the reset-github-egress hook to clear the installation token's network access before the model runs; it does not remove source already checked out. GITHUB_CONNECTOR defaults to github/systems-transitive-consistency-guard-github.
