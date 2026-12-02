# Architecture decision records

| ADR | Decision | Source |
|---|---|---|
| [0001](0001-bridge-is-a-role-deployable-in-three-modes.md) | Bridge is a role, deployable in three modes | David, 2026-11-25 |
| [0002](0002-noise-xx-for-hop-and-end-to-end-identity.md) | Noise XX for hop and end-to-end identity (superseded by 0030) | Three-role review, applied in v0.3 |
| [0003](0003-asymmetric-api-keys-no-bearer-keys.md) | Asymmetric API keys, no bearer keys | David, 2026-11-25 |
| [0004](0004-ca-agnostic-certificates-with-trust-warnings.md) | CA-agnostic certificates with trust warnings | David, 2026-11-25 |
| [0005](0005-operator-approval-of-first-seen-ip-prefixes.md) | Operator approval of first-seen IP prefixes | David, 2026-11-25 |
| [0006](0006-grpc-over-http-2-primary-websocket-fallback-stateless-relay.md) | gRPC over HTTP/2 primary, WebSocket fallback; stateless relay | David, 2026-11-25 |
| [0007](0007-protobuf-wire-format-c-main-stack-typescript-for-local-receivers.md) | Protobuf wire format, C# main stack, TypeScript for local receivers | David, 2026-11-25 |
| [0008](0008-logging-all-events-daily-5-mb-files-sqlite-long-term.md) | Logging: all events, daily 5 MB files, SQLite long term | David, 2026-11-25 |
| [0009](0009-management-surfaces-typescript-commands-on-the-site-minimal-local-ui-at-home.md) | Management surfaces: TypeScript commands on the site, minimal local UI at home | David, 2026-11-25 |
| [0010](0010-reference-deployment-shared-host-site-home-llm-engine.md) | Reference deployment: shared-host site + home LLM engine | David, 2026-11-25 |
| [0011](0011-target-net-10-lts-and-visual-studio-2026.md) | Target .NET 10 LTS and Visual Studio 2026 (superseded by 0026) | Repository setup, 2026-11-25 |
| [0012](0012-spec-driven-layout-mirrored-for-claude-code-and-github-copilot.md) | Spec-driven layout mirrored for Claude Code and GitHub Copilot | David, 2026-11-25 |
| [0013](0013-target-node-22-lts.md) | Target Node 22 LTS | Repository setup, 2026-11-25 |
| [0014](0014-engine-host-defaults-to-loopback-configurable-per-engine.md) | Engine host defaults to loopback, configurable per engine (superseded by 0017) | David, 2026-11-25 |
| [0015](0015-vendor-and-retarget-noise-net-to-net10.md) | Vendor and retarget Noise.NET to net10.0 | David, 2026-11-25 |
| [0016](0016-vendor-noise-xx-for-node-over-noble.md) | Vendor a Noise_XX_25519_ChaChaPoly_SHA256 state machine for Node, over @noble | David, 2026-11-26 |
| [0017](0017-engine-addresses-loopback-or-private-network.md) | Engine addresses are loopback or private network by default, checked at connect time; per-connection opt-in | David, 2026-11-26 |
| [0018](0018-engine-plugins-json-specs-and-factory.md) | Engine compatibility is a plugin: built-in drivers, JSON plugin specs, factory resolution | David, 2026-11-26 |
| [0019](0019-modernization-is-allowed-when-traceable.md) | Modernizing code, copied code included, is allowed when each change is traceable | David, 2026-11-30 |
| [0020](0020-local-ui-on-ipv4-and-ipv6-loopback.md) | The local UI listens on IPv4 and IPv6 loopback | David, 2026-11-30 |
| [0021](0021-rekey-with-noise-rekey.md) | Rekey with Noise `Rekey()`, as the protocol says | David, 2026-11-30 |
| [0022](0022-expiry-warnings-follow-certificate-lifetime.md) | Expiry warnings follow the certificate's lifetime; a fixed period is the operator's choice | David, 2026-11-30 |
| [0023](0023-weak-keys-are-held-and-shown-as-a-risk.md) | A certificate with a weak key is held, even when saved, and shown as a risk | David, 2026-11-30 |
| [0024](0024-held-certificate-checks-have-their-own-limits.md) | Held certificate checks have their own limits, set by the verifier alone | David, 2026-11-30 |
| [0025](0025-p384-and-p521-meet-the-minimum-key-policy.md) | ECDSA P-384 and P-521 meet the minimum key policy | David, 2026-11-30 |
| [0026](0026-target-net-11-and-keep-net-10-lts-and-csharp-14.md) | Target .NET 11, keep .NET 10 LTS and C# 14 | David, 2026-12-01 |
| [0027](0027-local-client-channel-authentication-and-user-validation.md) | Local clients authenticate the channel with Noise; OpenID Connect validates users | David, 2026-12-01 |
| [0028](0028-mcp-side-uses-standard-mcp-authorization.md) | The MCP side uses standard MCP authorization, so that any MCP client can connect | David, 2026-12-01 |
| [0029](0029-mcp-binding-follows-revision-2026-07-28.md) | The MCP binding follows MCP revision 2026-07-28, at the minimum its schema allows | David, 2026-12-01 |
| [0030](0030-node-identity-after-the-noise-handshake.md) | Nodes prove identity after the Noise handshake | David, 2026-12-01 |
| [0031](0031-a-weak-key-is-held-only-if-its-proof-is-defined.md) | A weak key is held only if its proof of possession is defined | David, 2026-12-01 |
| [0032](0032-rsa-keys-have-size-and-exponent-limits.md) | RSA certificate keys have size and exponent limits | David, 2026-12-01 |
| [0033](0033-ed25519-verification-without-the-cofactor.md) | Ed25519 is verified without the cofactor, and low-order keys and R are refused | David, 2026-12-01 |
| [0034](0034-ip-pseudonymisation-keeps-the-log-chain-verifiable.md) | IP pseudonymisation keeps the log chain verifiable | Rules audit, accepted by David, 2026-12-02 |
