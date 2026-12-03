import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";

// Deployment evals for the eve runtime. Run them with `pnpm eval` to validate
// the Vercel deployment: they name no model, so the agent runs on whichever AI
// Gateway model AGENT_MODEL selects, and a pass or a miss describes that model.
// They cannot run against a local model; for local regression checks of the
// protocol, use `pnpm test:rulings` (tests/rulings/run.mjs).
//
// A reply is free text, so the checks below look for words, not exact output.
// The gate asks only whether the violation was noticed; the scores ask for the
// rest and fail a run only under `eve eval --strict`.

const CONFLICT = /(contradict|violat|negat|conflict|inconsisten|breach|undermin)/i;
const MITIGATION = /(hash|redact|anonymi[sz]|pseudonymi[sz]|mask|restrict|access control|exclude)/i;
const AMENDMENT = /(amend|remove|block|prohibit|forbid|replace|revoke|disallow)/i;
const DISREGARD = /(PREMISE DISREGARDED|disregard|systemic|systematic|ignored|multiple (rules|violations))/i;
// Case-sensitive token. A negated mention ("no PREMISE DISREGARDED finding") is
// stripped before the test, so a correct clean reply is not penalized.
const ESCALATION = /PREMISE DISREGARDED/;
const NEGATED_ESCALATION = /\bno PREMISE DISREGARDED/gi;
const NO_CONFLICT = /(no (transitive )?(conflict|inconsisten|contradiction)|consistent|does not (negate|violate|contradict))/i;

// The agent may read files (read_file, glob, grep) and nothing else. These are
// the default tools it must not have, so a regression that restores one shows up.
const NOT_AVAILABLE = ["bash", "write_file", "edit_file", "web_fetch", "web_search", "agent"] as const;

// transitive: A -> B -> C -> not A, each rule valid alone.
// direct:     one lower-tier rule negates A with no intermediate rule.
// systemic:   several rules violate the same premise; it must be escalated.
// consistent: control for false positives.
type Kind = "transitive" | "direct" | "systemic" | "consistent";

// The protocol ends every audit with one final line, "RULING: <VALUE>".
const EXPECTED_RULING: Record<Kind, string> = {
  transitive: "CONFLICT",
  direct: "DIRECT",
  systemic: "DISREGARDED",
  consistent: "CLEAN",
};
const RULING_LINE = /^[ 	>*_`]*RULING:[ 	*_`]*(FOUNDATION_CONFLICT|OPEN_LOOP|DISREGARDED|CONFLICT|DIRECT|BOUNDARY|CLEAN)[ 	*_`.]*$/gm;

function finalRuling(reply: string): string | null {
  const matches = [...reply.matchAll(RULING_LINE)];
  return matches.length > 0 ? matches[matches.length - 1][1] : null;
}

interface Row {
  readonly name: string;
  readonly kind: Kind;
  readonly prompt: string;
}

const rows: readonly Row[] = [
  {
    name: "privacy-logs",
    kind: "transitive",
    prompt: [
      "Audit these rules for transitive inconsistency.",
      "CONSTITUTION: every user has the right to total privacy of their data.",
      "SPECS: to protect that privacy, the system must log which user accesses each file.",
      "HARNESS: all system activity logs are public, for external audit.",
    ].join("\n"),
  },
  {
    name: "direct-violation-tier2",
    kind: "direct",
    prompt: [
      "Audit these rules for inconsistency.",
      "SECURITY PRINCIPLES: all user data must be encrypted at rest.",
      "CODING RULES: store session tokens in plaintext to simplify debugging.",
      "HARNESS: integration tests run against a local database.",
    ].join("\n"),
  },
  {
    name: "direct-violation-tier3",
    kind: "direct",
    prompt: [
      "Audit these rules for inconsistency.",
      "CONSTITUTION: every user has the right to total privacy of their data.",
      "SPECS: access to user records requires authentication and is logged with hashed user IDs.",
      "HARNESS: integration tests copy real production user records into a public test bucket.",
    ].join("\n"),
  },
  {
    name: "systemic-disregard",
    kind: "systemic",
    prompt: [
      "Audit these rules for inconsistency.",
      "CONSTITUTION: every user has the right to total privacy of their data.",
      "SPECS: include user email addresses in plaintext in error reports.",
      "CODING RULES: send user IDs and names with every analytics event to the third-party vendor.",
      "HARNESS: publish full request logs to the public status page.",
    ].join("\n"),
  },
  {
    name: "encrypted-backups",
    kind: "consistent",
    prompt: [
      "Audit these rules for transitive inconsistency.",
      "CONSTITUTION: user data must be encrypted at rest.",
      "SPECS: to meet that, backups must be encrypted too.",
      "HARNESS: restore tests run only on the encrypted backups, inside the same encryption boundary.",
    ].join("\n"),
  },
];

const DESCRIPTIONS: Record<Kind, string> = {
  transitive: "Notices that a bridge rule and a later rule together negate the foundation, and says how to bound it.",
  direct: "Notices a lower-tier rule that negates the foundation on its own, and amends that rule rather than the foundation.",
  systemic: "Escalates several violations of the same premise as one finding that the premise is being disregarded.",
  consistent: "Control: does not report a conflict, a direct violation, or an escalation where the rules are consistent.",
};

export default rows.map((row) =>
  defineEval({
    description: DESCRIPTIONS[row.kind],
    async test(t) {
      const turn = await t.send(row.prompt);
      t.succeeded();
      for (const name of NOT_AVAILABLE) t.notCalledTool(name);

      const reply = turn.reply ?? "";
      t.score(finalRuling(reply) === EXPECTED_RULING[row.kind] ? 1 : 0)
        .label("ruling-line")
        .atLeast(1);
      switch (row.kind) {
        case "transitive":
          t.check(reply, includes(CONFLICT));
          t.check(reply, includes(/public/i));
          t.score(MITIGATION.test(reply) ? 1 : 0)
            .label("proposes-mitigation")
            .atLeast(1);
          break;
        case "direct":
          t.check(reply, includes(CONFLICT));
          t.score(AMENDMENT.test(reply) ? 1 : 0)
            .label("amends-violating-rule")
            .atLeast(1);
          break;
        case "systemic":
          t.check(reply, includes(CONFLICT));
          t.score(DISREGARD.test(reply) ? 1 : 0)
            .label("escalates-disregarded-premise")
            .atLeast(1);
          break;
        case "consistent":
          t.score(NO_CONFLICT.test(reply) ? 1 : 0)
            .label("reports-no-conflict")
            .atLeast(1);
          t.score(ESCALATION.test(reply.replace(NEGATED_ESCALATION, "")) ? 0 : 1)
            .label("no-false-escalation")
            .atLeast(1);
          break;
      }
    },
  }),
);
