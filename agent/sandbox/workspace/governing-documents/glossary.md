# Glossary


The concept note used EMCPC twice (client and channel); the channel is now **EMCH**. Each session's channel also gets a dynamic name, `EMCH-` plus 8 base32 characters of the session's E2E transcript hash, new for every session and every rekey. Logs and the client UI can tell sessions apart without showing node ids or linking one session to the next.

| Code | Name | Role | Runs where |
|---|---|---|---|
| EC | External Client | The app or agent that wants to use a local MCP server or model | Anywhere on the internet |
| EMCPC | External MCP Client | Protocol endpoint on the EC side; verifies keys, validates CERT, receives LEM | Embedded in or beside the EC |
| EMCPB | External MCP Bridge | Public rendezvous and relay with a stable DNS name; authenticates both sides and routes frames | A third host, or the external or local side (see Deployment modes) |
| EMCH | Encrypted MCP Channel | gRPC calls (or one WebSocket) carrying Noise-encrypted Protobuf frames, with sealed end-to-end payloads | Between EMCPC and EMCPB, and between EMCPB and LMCPC |
| LMCPC | Local MCP Bridge Connector | Agent on the private network that dials out to EMCPB and keeps the channel open | Next to the local MCP server or LLM engine |
| LC | Local Client | The local MCP server, LLM engine adapter, or local app that consumes and produces events | Private network |
| LCP | Local Client Event Poll | The interface where LC long-polls or streams LEM from LMCPC | Loopback or LAN, between LC and LMCPC |
| LEM | Local Event Message | The unit of work: a wrapped MCP JSON-RPC message or event, with ids, CRC, and chunk info | Carried end to end |
| CERT | Certificate | X.509 identity per node from any CA; proven inside the Noise handshake and pinned by fingerprint | Every EMCPC, EMCPB, LMCPC |
