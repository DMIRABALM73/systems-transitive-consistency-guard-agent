# MCP Cross-Connect Bridge: agent guide

This repository is developed **spec first**. Every change starts from a feature folder under `specs/`, and code follows the plan and tasks written there. The same rules apply to Claude Code (this file and `.claude/`) and GitHub Copilot (`.github/copilot-instructions.md`, `.github/prompts/`, `.github/agents/`, `.github/instructions/`). The two sets are mirrors: change both, and run `node scripts/check-agent-mirror.mjs` before committing.

## Sources of truth, in order

1. `.specify/memory/constitution.md`: principles that win over everything else.
2. `docs/protocol/mcpbridge-protocol-v0.3.md`: the normative protocol (RFC 2119 words).
3. `docs/adr/`: settled decisions. Do not reopen one without a new ADR that supersedes it.
4. `specs/NNN-feature/`: `spec.md` (what and why), `plan.md` (how, where in the code), `tasks.md` (ordered work).
5. `proto/mcpbridge/v1/mcpbridge.proto`: the wire contract. C# and TypeScript are generated from it.

## Spec workflow

| Step | Claude Code | GitHub Copilot | Output |
|---|---|---|---|
| Principles | `/speckit.constitution` | `/speckit.constitution` | `.specify/memory/constitution.md` |
| New feature | `/speckit.specify <description>` | same | `specs/NNN-name/spec.md` |
| Resolve unknowns | `/speckit.clarify` | same | Clarifications section in `spec.md` |
| Technical plan | `/speckit.plan` | same | `plan.md`, `data-model.md`, `contracts/` |
| Task list | `/speckit.tasks` | same | `tasks.md` |
| Consistency check | `/speckit.analyze` | same | Report, no edits |
| Build | `/speckit.implement [task ids]` | same | Code and tests, tasks ticked |
| Three-role review | `/review.three-roles` | same | Review notes in the feature folder |

## Project stage

**Before MVP** (Constitution XV). Any change, a breaking one included, is allowed when it is properly supported and justified: the reason written down, spec first, tests, and a new ADR to reopen a settled one. Earlier behaviour need not be kept working. No other principle or security rule is relaxed. After the owner records that the MVP is reached, every change starts from a bug report or a feature improvement request and names it.

## Architecture rules (short form; full text in `docs/architecture/`)

- **Bounded contexts (DDD):** `Trust`, `Channel`, `Messaging`, `Endpoints`, `Operations`, plus a small `SharedKernel`. A context never reaches into another context's internals; it uses the other context's application interface or a domain event.
- **Layers:** `Domain` <- `Application` <- `Infrastructure` <- `Hosts`. Domain has no dependencies beyond the SharedKernel. Application defines ports; Infrastructure implements them. Hosts only compose.
- **Layered-feature folders:** inside each layer, folders go `<Context>/<Feature>/`. A feature folder holds everything for that feature in that layer (command, handler, validator, DTOs, tests mirror the same path).
- **Two stacks, one wire:** C# (.NET 10 LTS and .NET 11, C# 14; released apps use .NET 10, ADR 0026) is the main implementation. TypeScript on Node 22 is used for the local receivers (LMCPC, LC) and Node-only hosts (EMCPC plus bridge role on managed hosting). Both must pass `testvectors/` before any interop claim.

## Security rules that are never relaxed

- Identity comes only from the Noise XX session (`Noise_XX_25519_ChaChaPoly_SHA256`). Between nodes, each side sends its identity payload encrypted after the handshake, signed over the final handshake hash. TLS is plumbing. User validation is never part of node authentication.
- No bearer keys and no shared-secret API keys. Verifiers store public keys only. No bearer or shared-secret credential authenticates a node, a local client or a connector channel. A bearer token only identifies a user, on the conditions of Constitution II.
- Every incoming connection is managed and denied by default. An open connection, an address, a network or an origin is never a reason to trust it. Without a credential, a listener answers only what performs nothing and is needed to authenticate. One exception: a transport with no listener, which only the process that starts it can use, may serve a caller that proves nothing, only for an endpoint an operator approved by a signed decision, and the user is warned.
- The bridge never decrypts, logs or rewrites payloads. Endpoints log metadata only, unless an operator turns on redacted payload logging locally (Constitution VIII); result content is never logged.
- Never write private keys, API key secrets, tokens or `.env` content to the repository, logs, SQLite or agent memory.
- Engines default to `127.0.0.1`. By default a connection reaches only loopback, RFC 1918 or IPv6 unique-local addresses (edge, DMZ, bridge network or another station). Other unicast addresses, public ones included, need that connection's `allowNonPrivateAddresses: true` (default `false`). Plain `http` reaches only the local network unless the process environment is `development`. Cloud-metadata addresses are never allowed. Every resolved address is checked when connecting, with no redirects and no proxy (`docs/adr/0017-engine-addresses-loopback-or-private-network.md`). Adapters call only the engine URL from their own config, never one from a request or model output. Engine plugin specs are data that select a built-in driver; they never load code or name a host (`docs/adr/0018-engine-plugins-json-specs-and-factory.md`).
- Model output is untrusted input to the site's workflows.
- Every cryptographic library or hand-written cipher component (vendored or not) is tracked in `docs/security/crypto-compliance-register.md` (CVE/OWASP risk, severity, status) and gets its own stakeholder-facing notice under `docs/security/` (Constitution XIII).

## Build and test

| Task | Command |
|---|---|
| .NET build | `dotnet build McpBridge.slnx` (C# + Node), or `McpBridge.DotNet.slnx` (C# only) |
| .NET tests | `dotnet test McpBridge.DotNet.slnx` |
| Node install | `pnpm install` (from `src/node`) |
| Node build and tests | `pnpm -r build` and `pnpm -r test` |
| Proto codegen (TS) | `pnpm --dir src/node gen` |
| E2E (Playwright) | `cd tests/e2e && pnpm install && pnpm test:connector-host` (UI-bearing apps only; see `tests/e2e/README.md`) |
| Mirror check | `node scripts/check-agent-mirror.mjs` |

Visual Studio 2026 opens `McpBridge.slnx` (C# projects and the Node workspace as a JavaScript project). VS Code opens `mcp-bridge.code-workspace` with the C# Dev Kit.

## Writing style for specs and code comments

- Mark guesses with **[ASSUMPTION]** and list them in the spec's Open questions.
- Name capabilities, standards and technology stacks (Node.js, .NET, SQLite), never a vendor's product. A hosting provider, LLM engine or client app appears only as a labelled reference example (Constitution XIV).
- Use the glossary names: EC, EMCPC, EMCPB, EMCH, LMCPC, LC, LCP, LEM, CERT.
- Requirement ids: `FR-<feature>-NN`. Task ids: `T<feature>-NNN`. Reference both in commit messages.
