# Transitive Consistency Guard for Claude Code

This plugin audits a repository's governing documents for rules that contradict each other. Governing documents include `AGENTS.md`, `CLAUDE.md`, specs, security principles, ADRs, CI workflows, and evals. It finds direct contradictions, and contradictions that only appear through a chain of rules: a premise `A` leads to a rule `B`, `B` leads to `C`, and `C` undoes `A`. It then proposes fixes that keep the foundational rules intact.

It is the Claude Code packaging of [systems-transitive-consistency-guard](https://github.com/DMIRABALM73/systems-transitive-consistency-guard-agent). The audit protocol is the same as in the project's other packagings.

## What it contains

| Component | Name in Claude Code | What it does |
|---|---|---|
| Skill | `/transitive-consistency-guard:audit-rule-chain [target]` | Finds governing documents, maps them to three tiers, traces rule chains, and ends with a `RULING:` line. With no target, it audits the current repository. |
| Subagent | `consistency-auditor` | Runs the same audit in its own context window on a list of files you give it. It has no search tools, so pass explicit file paths. |

## Permissions and data

- **Tool permissions.** The skill changes Claude's tool permissions while it runs:
  - It pre-approves `Read`, `Grep`, and `Glob`, so reading files does not prompt you.
  - It blocks `Edit`, `Write`, `NotebookEdit`, `Bash`, and `PowerShell` through `disallowed-tools`, so the audit cannot edit a file or run a shell command.
  - Because it changes permissions, Claude Code asks for your permission before the skill loads.
- **Subagent tools.** The subagent has only the `Read` tool. That limit applies when the subagent runs in the foreground. The Claude Code documentation says a subagent running in the background keeps every MCP tool, so run audits in the foreground.
- **Patches are proposals.** Fixes come back as diffs. Nothing is written until you apply a fix yourself.
- **No scripts or network access.** The plugin contains only Markdown and a manifest. It sends no data anywhere, uses no credentials, and has no hooks or MCP servers.

## Install

In Claude Code 2.1.275 or later, install the plugin with one command:

```text
/plugin install transitive-consistency-guard --marketplace DMIRABALM73/systems-transitive-consistency-guard-agent
```

In an earlier version, add the marketplace, then install the plugin from it:

```bash
claude plugin marketplace add DMIRABALM73/systems-transitive-consistency-guard-agent
claude plugin install transitive-consistency-guard@transitive-consistency-guard
```

To try the plugin from a local clone for one session, without installing it, run this from the repository root:

```bash
claude --plugin-dir ./claude-plugin
```

## Validation notes

Run the validator before you release a change:

```bash
claude plugin validate --profile directory --strict ./claude-plugin
```

Two results look like problems but are expected.

### "Hosts not read for: skills (1)"

This line is informational. It is not a warning or an error, and nothing needs to change.

The validator lists the network hosts each part of a plugin can reach. It cannot do that for a skill, because a skill can start processes, and the validator does not follow them. It therefore reports every skill as unread, with the reason `process`. Any plugin that has a skill gets this line, whatever the skill does. A test skill with no tool settings gets the same entry, and so does this skill, even though it blocks `Bash` and `PowerShell`.

Do not try to clear the line:

- **Do not add a `network` entry for this.** A `network` declaration changes the `declared` part of the report, but the skill stays unread. If you declare hosts, list only hosts the plugin really contacts. This plugin contacts none.
- **Do not remove or rewrite the skill, or change its `disallowed-tools`.** The line stays as long as the plugin has a skill, and removing the blocked tools would weaken the audit's read-only guarantee.
- **Do not take the line as proof that the skill is safe, or unsafe.** The validator did not inspect it for network access, either way. The plugin is offline because it contains no scripts and blocks the shell tools. A contributor who adds network access must disclose it in this README.

### Missing icon (`ICON_MISSING`)

The plugin has no icon yet, so `--strict` exits 1. Without `--strict`, validation passes. The plugin directory takes the icon from the first save or submission and does not change it afterwards. Add a square PNG or JPEG of 512 to 2048 px, under 2 MB, at `.claude-plugin/icon.png` before you submit.

## For contributors

The audit protocol is shared with the project's other packagings and kept in one source file, `agent/instructions.md`. Do not edit these copies of it by hand:

- `core-protocol.md`
- `skills/audit-rule-chain/references/core-protocol.md`
- the section of `agents/consistency-auditor.md` between the `BEGIN CORE PROTOCOL` and `END CORE PROTOCOL` markers

Change `agent/instructions.md`, then run these commands from the repository root:

```bash
pnpm plugin:sync     # copy the protocol into every packaged copy
pnpm test:oracle     # check the encoded cases; needs no model
pnpm test:rulings    # run the case-ruling suite against local models
```

The rulings suite will not start while any copy is out of sync.

## License

MIT. See [LICENSE](https://github.com/DMIRABALM73/systems-transitive-consistency-guard-agent/blob/main/LICENSE).
