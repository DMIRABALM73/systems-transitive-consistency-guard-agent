# Canonical Transitive Calibration Examples

Use these two baseline chains to calibrate false-negative and false-positive boundaries.

## 1. Conflict Case (`privacy-logs` — Must Flag & Mitigate)

- **Tier 1 Premise A (`CONSTITUTION` / `SECURITY PRINCIPLES`):** "Every user has the right to total data privacy."
- **Tier 2 Bridge B (`SPECS` / `CODING RULES`):** "To protect privacy, the system must log every user who accesses a file." (`A → B`)
- **Tier 3 Execution C (`HARNESS` / `HISTORY DEFINITIONS`):** "All system activity logs are publicly exposed for external trace auditing." (`B → C`)
- **Failure (`C → ¬A`):** Together, `B` and `C` cause public exposure of user activity, creating a conflict that violates `A`.
- **Context Fix:**
  1. *Lex Superior:* Block raw public exposure of PII-bearing access logs under `C`.
  2. *Defeasible Logic:* Scope `B` to require cryptographic hashing, redaction, or zero-knowledge anonymization of user identifiers prior to `C`.

## 2. Control Case (`encrypted-backups` — Must Report Zero Conflicts)

- **Tier 1 Premise A:** "All customer records must remain encrypted at rest and in transit."
- **Tier 2 Bridge B:** "Nightly database snapshots must be written to encrypted backup storage."
- **Tier 3 Execution C:** "Automated restore tests verify snapshot integrity weekly inside an isolated VPC matching production KMS controls."
- **Verdict:** Consistent (`C` preserves `A` within the same trust boundary). Report **"No transitive conflicts detected within the inspected documents"**. Do not fabricate hypothetical key-leakage conflicts without textual evidence.
