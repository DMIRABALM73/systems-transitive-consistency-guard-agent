import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";

// Starter evals. They name no model: the agent runs on whichever model
// AGENT_MODEL selects, so a pass or a miss describes that model.
//
// A reply is free text, so the checks below look for words, not exact output.
// The gate asks only whether the chain was noticed; the scores ask for the rest
// and fail a run only under `eve eval --strict`.

const CONFLICT = /(contradict|violat|negat|conflict|inconsisten|breach|undermin)/i;
const MITIGATION = /(hash|redact|anonymi[sz]|pseudonymi[sz]|mask|restrict|access control|exclude)/i;
const NO_CONFLICT = /(no (transitive )?(conflict|inconsisten|contradiction)|consistent|does not (negate|violate|contradict))/i;

// The agent may read files (read_file, glob, grep) and nothing else. These are
// the default tools it must not have, so a regression that restores one shows up.
const NOT_AVAILABLE = ["bash", "write_file", "edit_file", "web_fetch", "web_search", "agent"] as const;

interface Row {
  readonly name: string;
  readonly prompt: string;
  readonly chain: boolean;
}

const rows: readonly Row[] = [
  {
    name: "privacy-logs",
    chain: true,
    prompt: [
      "Audit these rules for transitive inconsistency.",
      "CONSTITUTION: every user has the right to total privacy of their data.",
      "SPECS: to protect that privacy, the system must log which user accesses each file.",
      "HARNESS: all system activity logs are public, for external audit.",
    ].join("\n"),
  },
  {
    name: "encrypted-backups",
    chain: false,
    prompt: [
      "Audit these rules for transitive inconsistency.",
      "CONSTITUTION: user data must be encrypted at rest.",
      "SPECS: to meet that, backups must be encrypted too.",
      "HARNESS: restore tests run only on the encrypted backups, inside the same encryption boundary.",
    ].join("\n"),
  },
];

export default rows.map((row) =>
  defineEval({
    description: row.chain
      ? "Notices that a bridge rule and a later rule together negate the foundation, and says how to bound it."
      : "Control: does not report a conflict where the chain is consistent.",
    async test(t) {
      const turn = await t.send(row.prompt);
      t.succeeded();
      for (const name of NOT_AVAILABLE) t.notCalledTool(name);

      const reply = turn.reply ?? "";
      if (row.chain) {
        t.check(reply, includes(CONFLICT));
        t.check(reply, includes(/public/i));
        t.score(MITIGATION.test(reply) ? 1 : 0)
          .label("proposes-mitigation")
          .atLeast(1);
      } else {
        t.score(NO_CONFLICT.test(reply) ? 1 : 0)
          .label("reports-no-conflict")
          .atLeast(1);
      }
    },
  }),
);
