# eve Agent App

This project uses the eve framework: an agent is a directory of files under `agent/`, and eve compiles and runs it.

For a content-only change to the root agent's identity, purpose, tone, or response guidelines, edit its existing authored instructions. Fresh projects use `agent/instructions.md`; a project may instead use `agent/instructions.ts` or files under `agent/instructions/`. You do not need to read the framework docs for a content-only instructions change. A fresh project already has its selected model in `agent/agent.ts`; preserve that file unless the user asks to change the model.

## Read the docs before writing code

```sh
ls node_modules/eve/docs
```

Start with `docs/README.md`: it maps each task to the page that covers it. Read that page before authoring tools, connections, channels, skills, subagents, schedules, or deployment. In a workspace or local package install, resolve the installed `eve` package location first. If the package docs are missing, use https://eve.dev/docs.

Use a bounded authoring loop:

1. Read the relevant page and inspect only files you will modify or need to imitate.
2. Stop discovery once the file location, imports, and definition shape are clear. Implement the smallest complete behavior the user requested.
3. Run one narrow verification. Expand investigation only when it fails or the request needs project-specific details.

Follow links or inspect public types only when the routed page leaves the task unanswered. Do not recursively glob `node_modules`, enumerate the entire docs tree, or read unrelated scaffold files when the direct path is known. Package-manager links can hide files from recursive glob tools even though direct reads work.

Keep the bundle small: import SDK clients inside the functions that use them, and keep one version of each dependency. See `docs/guides/deployment/index.md#keep-the-bundle-small`.

## Prefer an existing integration

When a task names an external product or service, search the registry before implementing its integration. For a generic capability, author a tool instead.

```sh
eve registry search <query> --json
eve registry view <item>
```

Prefer items whose `implementation` is `native`; use Chat SDK adapters when no native channel fits. `registry view` links the item's documentation.

Install without driving interactive prompts:

```sh
eve add <item> --non-interactive
```

Exit code 0 means setup completed, 1 failed, and 2 needs an answer or a prerequisite. On exit 2, run the `next.command` from the final NDJSON event. For a non-secret question, replace its `<JSON value>` answer placeholder with the answer you collected; string values need JSON quotes. Never pass a secret in `--answer`. See `docs/install-integrations.mdx` for setup prerequisites.

## Use eve for Vercel operations

Use eve to link and deploy Vercel projects:

```sh
eve link --non-interactive --project <name-or-id> [--team <team-id-or-slug>]
eve deploy --non-interactive --yes [--project <name-or-id>]
```

A setup may report `eve link` as a prerequisite; run it, then retry the continuation. When a completed setup event has `deploymentRequired: true`, run the `next` command it reports.

## Validate the change

Run the validation the task requests. When it does not establish the behavior you changed, run the narrowest relevant check.

## Validate protocol changes

`agent/instructions.md` is the core protocol. `plugin/core-protocol.md` is its copy for the Antigravity plugin; `claude-plugin/core-protocol.md`, `claude-plugin/skills/audit-rule-chain/references/core-protocol.md`, and the embedded copy in `claude-plugin/agents/consistency-auditor.md` are its copies for the Claude Code plugin. After changing the protocol, or anything under `plugin/` or `claude-plugin/`:

```sh
pnpm plugin:sync     # copy agent/instructions.md into every packaged plugin
pnpm test:oracle     # deterministic check of encoded cases; no model needed
pnpm test:rulings    # case-ruling suite against local models; exits 1 on regression
```

A regression in a model at or above the minimum capability level (`regression.minRulingMatch` in `tests/rulings/config.json`) blocks the change; models below it are informational. Update a baseline (`node tests/rulings/run.mjs --update-baseline`) only when the change in rulings is intended, and commit it with the change. Run `pnpm eval` against the deployment model before a Vercel release.

Replies are graded by `tests/rulings/grading.mjs` and its Python port `tests/rulings/grading.py`, from the patterns in `tests/rulings/cases.json`. After changing either grader, change the other to match and run `pnpm test:grading-parity`, which fails on any difference. `pnpm test:rulings:claude` runs the same cases against a Claude model (`claude.model` in `tests/rulings/config.json`) through the Anthropic API; it is billed to the account whose credentials the SDK finds, so run it only when asked.
