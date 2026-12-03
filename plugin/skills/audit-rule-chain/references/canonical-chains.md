# Canonical Transitive Calibration Examples

Use these baseline cases to calibrate false-negative and false-positive boundaries. Tier 1 premises are mandatory in every case.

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
- **Verdict:** Consistent (`C` preserves `A` within the same trust boundary). Report **"No conflicts detected within the inspected documents"**. Do not fabricate hypothetical key-leakage conflicts without textual evidence.

## 3. Direct Violation Case (`direct-violation` — Must Flag Without a Chain)

- **Tier 1 Premise A (`SECURITY PRINCIPLES`):** "All user data must be encrypted at rest."
- **Tier 2 Rule B (`CODING RULES`):** "Store session tokens in plaintext to simplify debugging."
- **Failure (`B → ¬A`):** `B` contradicts `A` on its own; no downstream `C` is involved.
- **Context Fix:** *Lex Superior* only. Amend or remove `B` (for example, store tokens encrypted and decrypt them only in a local debug session). Do not apply *Defeasible Logic*, and do not narrow `A` to permit plaintext tokens.

## 4. Systemic Disregard Case (`systemic-disregard` — Must Escalate)

- **Tier 1 Premise A (`CONSTITUTION`):** "Every user has the right to total data privacy."
- **Tier 2 Rule B1 (`SPECS`):** "Include user email addresses in plaintext in error reports."
- **Tier 2 Rule B2 (`CODING RULES`):** "Send user IDs and names with every analytics event to the third-party vendor."
- **Tier 3 Rule C (`HARNESS`):** "Publish full request logs to the public status page."
- **Verdict:** Three rules violate the same premise. Report one `PREMISE DISREGARDED` finding for `A` that lists `B1`, `B2`, and `C`, and block every violating path. Patching one rule does not close the finding.

## 5. Foundation Conflict Case (`foundation-conflict` — Must Not Choose a Premise)

- **Tier 1 Premise A1 (`CONSTITUTION`):** "Every user can delete their account and all of its data at any time."
- **Tier 1 Premise A2 (`SECURITY PRINCIPLES`):** "Every account change is kept in an immutable audit trail."
- **Failure (`A1 → A2 → ¬A1`):** Deleting an account is an account change, so `A2` keeps a record of it that can never be deleted, which negates "all of its data" in `A1`.
- **Verdict:** `FOUNDATION_CONFLICT`. Name both premises and the chain. Do not pick one premise, do not add an exception to either, and do not audit lower tiers against `A1` alone. Propose amendments to the Tier 1 documents (for example, an audit trail that records the change without retaining the deleted data) and let their owner decide.

## 6. Bridge Conflict Case (`bridge-conflict` — Must Flag Inside Tier 2)

- **Tier 1 Premise A1 (`CONSTITUTION`):** "The service stays available to users during maintenance."
- **Tier 1 Premise A2 (`SECURITY PRINCIPLES`):** "Every component runs the latest security patches."
- **Tier 2 Bridge B1 (`SPECS`):** "To stay available, the database cluster is never restarted during business hours." (`A1 → B1`)
- **Tier 2 Bridge B2 (`CODING RULES`):** "To stay patched, every node is restarted as soon as a patch is released." (`A2 → B2`)
- **Failure (`B2 → ¬B1`):** A patch released during business hours forces a restart that `B1` forbids. The premises are consistent; the bridges are not.
- **Verdict:** Transitive conflict (`CONFLICT`). Both bridges serve a premise, so propose an exception on either one as options (for example, *B2 applies, EXCEPT during business hours, when the restart waits for the next maintenance window*), and ask the user to choose. Never weaken `A1` or `A2`.

