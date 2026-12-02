# MCP Cross-Connect Bridge constitution

These principles win over every spec, plan, task and code review. Change them only with `/speckit.constitution`, which bumps the version below.

## I. Spec first

Every feature starts as `specs/NNN-name/spec.md` and gets a `plan.md` and `tasks.md` before code. Code that implements nothing in a spec is not merged. The normative protocol is `docs/protocol/mcpbridge-protocol-v0.3.md`; a feature spec MAY narrow it and MUST NOT contradict it.

## II. Trust is cryptographic, never positional

A peer is accepted only when all three factors pass: certificate under the trust policy, proof of its asymmetric API key, and operator approval of its current IP prefix. Between nodes, identity is proven on the `Noise_XX_25519_ChaChaPoly_SHA256` session: after the handshake has ended, each side sends its identity payload encrypted, with signatures over the final handshake hash that name the signer's role and the factor, and until both identities pass the session carries nothing but what authentication needs. TLS and IP addresses are never identity. API keys MUST NOT be bearer or shared-secret keys (ADR 0003).

User validation MUST NOT be part of node authentication: a user token is none of the three factors, MUST NOT travel in an identity payload, and MUST NOT replace, complete or rescue a node check.

Every incoming connection MUST be managed and is denied by default: it is served only for what an operator has allowed, and only after its proof has passed. An open connection, an address, a network or an origin is never a reason to trust it. Nodes and local clients MUST authenticate their channel inside Noise; bearer and shared-secret credentials MUST NOT authenticate a node, a local client or a connector channel. A bearer token MAY identify a user: inside an authenticated channel, or, on the MCP side where standard clients cannot run Noise, as the proof on each request, when it comes from an authorization server in the operator's configuration, is issued for that endpoint, is short-lived and names a user an operator allowed. Without a credential, a listener MUST answer only what performs nothing and is needed in order to authenticate.

A transport with no listener, which only the process that starts it can use, MAY serve a caller that proves nothing, only for an endpoint that an operator has approved for this by a signed decision. The user MUST be warned about this condition.

## III. The bridge cannot read

Payloads are sealed end to end between EMCPC and LMCPC. The bridge role MUST NOT decrypt, log, store or rewrite them, in every deployment mode, including when it runs in the same process as an endpoint.

## IV. Humans decide, and every decision is signed

Approvals, trust warnings, key issue and revoke go through the one Admin interface, with MFA, roles (Auditor, Approver, Admin) and a signed audit entry. The production trust profile requires a typed fingerprint.

## V. Domain-driven, layered and traceable structure

Code is split into bounded contexts `Trust`, `Channel`, `Messaging`, `Endpoints`, `Operations` over a small `SharedKernel`; contexts talk through application interfaces or domain events, never through each other's storage or internals. Each context is layered `Domain` <- `Application` <- `Infrastructure` <- `Hosts`; domain code has no I/O, no clock reads and no framework types (types of the .NET base class library and of a language's built-ins are not framework types); architecture tests enforce this in both stacks. Every file's folder path MUST show which context and which feature it belongs to, at every layer: `<Context>/<Feature>/` inside Domain, Application or Infrastructure, `Features/<Feature>/` inside a Host, which otherwise only composes. Four other forms also satisfy this: `<Context>/Ports/` for a context's interfaces to the outside; in Infrastructure, the technical folders listed in `docs/architecture/layering.md` for adapters that several contexts share; one file at a layer project's root that only registers its services; and a Host's static web files in `wwwroot/`. There is no generic `Common`, `Utils`, `Helpers` or `Misc` folder outside `SharedKernel`; something genuinely shared by two features either earns a `SharedKernel` type or is duplicated, never half-abstracted into an unowned place. Code that does not yet fit an existing feature folder gets its own feature, and a spec for it (Principle I), rather than being dropped into one it does not belong to.

## VI. One wire, two stacks

C# is the main implementation. Every C# project, copied libraries included, MUST target .NET 10 (LTS) and .NET 11 and MUST use C# 14 for both. A machine with only the .NET 10 SDK MUST be able to build and test the `net10.0` target by setting `McpBridgeLtsOnly=true`, and released apps MUST use `net10.0` (ADR 0026). TypeScript on Node 22 is used for local receivers and Node-only hosts. Both stacks are generated from the same `.proto` and MUST pass the shared `testvectors/` before an interop claim. Feature names and folder names match across stacks.

## VII. Test first, fuzz the parsers

Domain rules get unit tests before code. Every wire change ships a vector. From M2, every parser is fuzzed (SharpFuzz, Jazzer.js). A failing architecture test blocks merge. Every edge case in a spec gets tested from both sides of its boundary: the invalid side MUST throw or reject, and the valid side immediately next to it MUST still succeed. A test that only shows the throw does not prove the check is correctly placed — an off-by-one that also rejects valid input would pass it too.

## VIII. Observable without leaking

Every protocol event is logged (daily JSONL, 5 MB cap, HMAC chain) and kept long term in SQLite. Payloads, prompts and secrets are never logged by the bridge; endpoints log metadata unless an operator enables redacted payload logging locally.

## IX. Honest about guesses

Anything not decided by David or the protocol is marked **[ASSUMPTION]** and listed in the spec's Open questions until confirmed.

## X. Comments and documentation earn their place

A comment exists only for a hidden constraint, a subtle invariant, or a workaround that would otherwise surprise a reader. It MUST NOT restate what well-named code already shows, and MUST NOT reference a task id, a ticket or a reviewer. A decision and its reasoning belong in the spec, the plan, an ADR, a change record (Principle XII) or a commit message — never duplicated as a comment that rots once the code changes. Two further kinds of comment are allowed. Origin and change notices on copied code (Principle XIII) MAY say why and how the code changed, quote the original and point to the change record. A temporary `TODO(<id>)` marker MAY flag a pending modernization, security or IPv6 point when the id matches a row in a guide or spec in this repository; such an id is not a task or ticket reference, and the change that resolves the point MUST remove the marker. Public API surfaces (ports, protocol-facing types, CLI commands) carry a doc comment; internal implementation does not need one to repeat its own name.

## XI. Clean by default, never clever

Code MUST do what the current task requires and no more: no speculative abstraction, no unused parameters, no dead code or "removed" markers (the change notices Principle X allows on copied code are not such markers), no backwards-compatibility shim for code that can simply change. Three similar lines beat a premature helper; a fourth earns one. Naming, structure and error handling MUST follow the host language and framework's own idioms rather than inventing new ones, and MUST NOT guard against inputs a type or a caller's contract already rules out. An analyzer warning that applies MUST be fixed, not suppressed, unless the suppression itself says why.

## XII. Formal, named standards; never a guessed one

Each stack follows that language and framework's own established, citable style, not an invented house rule: C# follows Microsoft's C# Coding Conventions and .NET naming guidelines, enforced by `.editorconfig` and the analyzer defaults in `Directory.Build.props`; TypeScript follows the TypeScript Handbook's own conventions and idiomatic Node.js/ESM practice. When a choice is genuinely unsettled by any of these, mark it **[ASSUMPTION]** under Principle IX rather than silently picking an obscure or non-referenceable convention. Between two established options, the plan MUST say which one and why; between clever and clear, clear wins, since the next reader's unaided understanding is the actual measure of quality.

C# code MUST meet at least .NET 10 and C# 14 standards. Modernizing existing code to these standards, copied third-party code included, breaks no other principle when it is traceable: a change record MUST state why each change is needed, where it applies, how it was done, and the original code it replaces (commit, path and old form). The record sits in the feature folder or, for copied code, beside the copy. A change repeated mechanically MAY be recorded once, with one before and after example and the list of files [ASSUMPTION]. Modernization MUST keep behaviour unless the record says it changes, with a test proving the new behaviour.

## XIII. Vendoring is a last resort, and it's never silent

Stable third-party modules, packages and libraries under permissive or free-software licences are used as published: this project does not modify them. Copying, changing or replacing one is an exception that the rest of this principle governs. The Noise handshake and cryptography code was a major exception, because the available library was outdated, and its copied source carries a permissive MIT licence. All code related to such an exception MUST carry comments that state its origin, its licence, whether it was changed and why; data files that cannot hold comments state it in a README beside them. Third-party contributions, direct and indirect, MUST be acknowledged in `README.md`, with their licences listed in `THIRD-PARTY-NOTICES.md`. Using a library unmodified does not remove its licence duties. What becomes part of the project (copied in, linked or imported by shipped code, or distributed with it) is governed by licence family: permissive and public-domain components are allowed, and so is an unmodified MPL-2.0 dependency. LGPL, GPL, AGPL, source-available, proprietary or custom terms, and copying or changing MPL code, MUST be reviewed and the owner's decision recorded before they are added. Code with no stated licence MUST NOT be used. A development tool that is only run, never shipped and never copied into the project's output, needs no approval under any licence that permits that use; one listed in a dependency file is recorded in the notices. The project is not meant to be commercially restricted and forks are not prohibited; what is asked is a fair reference of origin, kept through the Apache-2.0 notice conditions. `docs/licensing/license-scope.md` explains the families and the duties of each way of distributing.

A dependency is vendored (its source copied into this repo, or written fresh inside it, and built as our own) only after research shows no actively-maintained, API-suitable alternative exists for the target framework; the libraries ruled out and why MUST be recorded in an ADR (ADR 0015 and ADR 0016 are the precedents). Vendoring MUST use a permissive, non-copyleft license (MIT, ISC, BSD, Apache-2.0, public domain) kept verbatim next to the code; a copyleft license (GPL, LGPL, AGPL) MUST NOT be vendored without the project owner's explicit, recorded sign-off, since it can force the rest of the codebase under the same terms. Every vendored folder, its upstream, license and reason MUST be listed in that stack's `vendor/README.md`, and every difference from upstream MUST stay traceable to the original, so re-merging stays possible if the project revives: the upstream commit is named, and the changes are recorded as Principle XII requires. Changes SHOULD be limited to fixes, security hardening and that modernization. Modernizing a copy with such a record does not break this principle, whatever the size of the difference (owner's ruling, 2026-11-30). This relaxes no security rule: a modernized security-critical copy MUST pass its tests and published vectors both before and after. Vendored security-critical code (crypto, auth) gets the same scrutiny a new dependency of that kind would: checked against known CVE patterns in sibling implementations, with a regression test proving the result, not a code read alone. Every such build (vendored or not) is also tracked in `docs/security/crypto-compliance-register.md` (CVE/OWASP risk, severity, status) and gets its own plain-language security notice under `docs/security/`, alongside its ADR — written for a stakeholder or collaborator deciding whether to trust it, not for the implementer.

## XIV. Agnostic by design: products are references, never targets

The protocol and its apps depend on capabilities, standards and technology stacks (for example Node.js, .NET, TypeScript, SQLite, gRPC), never on one vendor's product. Requirements, file and folder names, project and package names, code identifiers, enum values and configuration keys MUST be named for the capability, standard or stack: a shared host, an LLM engine, a desktop MCP client. A hosting provider, LLM engine or client application MAY be named only as a clearly labelled reference example, gathered in the reference deployment's "Reference example" section, or where a fact is about that product itself (a CVE, an ADR's record of what was evaluated, a library this project depends on). The name of a widely implemented API format, such as an OpenAI-compatible API, names the format, not the vendor. An engine plugin spec file and its id MAY be named for the client whose API it describes; connections and test data select it by that id, and no code, protocol text or feature requirement may depend on the name. A requirement that holds for only one product belongs in that product's adapter configuration, not in the protocol or a feature spec.

## XV. Change control follows the project stage

The project is **before MVP**. It stays so until the owner records here that the MVP is reached. The MVP is the milestone M1 core path working end to end [ASSUMPTION]. Before MVP, any change, a breaking one included, MAY be made when it is properly supported and justified: the reason is written down, the spec changes first (I), tests prove it (VII), and a settled decision is reopened only by a new ADR. Earlier behaviour of this project need not be kept working. After MVP, every change MUST start from a bug report or a feature improvement request that states its reason, and the change MUST name it. This principle relaxes no other principle and no security rule.

---
Version 2.12.0 · Ratified 2026-11-25 · Last amended 2026-12-01
