import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { loadJson } from "eve/evals/loaders";
import { createGrader } from "../tests/rulings/grading.mjs";

// Deployment evals for the eve runtime. Run them with `pnpm eval` to validate
// the Vercel deployment: they name no model, so the agent runs on whichever AI
// Gateway model AGENT_MODEL selects, and a pass or a miss describes that model.
// They cannot run against a local model; for local regression checks of the
// protocol, use `pnpm test:rulings` (tests/rulings/run.mjs).
//
// Cases and patterns are shared with that suite: each case in
// tests/rulings/cases.json marked "deployment": true runs here, and
// tests/rulings/grading.mjs grades the reply exactly as the local runner does.
// eve eval loads this file on the machine that runs it, so the data under
// tests/ need not be part of the deployment.
//
// A case's gate checks are gates here; its other checks, the RULING line, and
// the expected ruling are scores, which fail a run only under
// `eve eval --strict`. Only the tool checks below are specific to the runtime.

// The agent may read files (read_file, glob, grep) and nothing else. These are
// the default tools it must not have, so a regression that restores one shows up.
const NOT_AVAILABLE = ["bash", "write_file", "edit_file", "web_fetch", "web_search", "agent"] as const;

// Exactly one of match, absent, rulingNot or rulingIn is set.
interface Check {
  readonly label: string;
  readonly gate?: boolean;
  readonly match?: string;
  readonly absent?: string;
  readonly rulingNot?: string;
  readonly rulingIn?: readonly string[];
}

interface Case {
  readonly id: string;
  readonly title: string;
  readonly deployment?: boolean;
  readonly expectRuling?: string;
  readonly prompt: readonly string[];
  readonly checks: readonly Check[];
}

const data = (await loadJson("tests/rulings/cases.json")) as {
  patterns: Record<string, { regex: string; flags?: string }>;
  cases: readonly Case[];
};
const grader = createGrader(data.patterns);

export default data.cases
  .filter((c) => c.deployment)
  .map((c) =>
    defineEval({
      description: `${c.id}: ${c.title}`,
      async test(t) {
        const turn = await t.send(c.prompt.join("\n"));
        t.succeeded();
        for (const name of NOT_AVAILABLE) t.notCalledTool(name);

        const reply = turn.reply ?? "";
        const { ruling, rulingMatch, checks } = grader.grade(c, reply);
        for (const k of checks) {
          if (k.gate) t.check(reply, satisfies(() => k.ok, k.label));
          else t.score(k.ok ? 1 : 0).label(k.label).atLeast(1);
        }
        if (rulingMatch !== null) {
          t.score({ score: rulingMatch ? 1 : 0, message: `ruled ${ruling}, expected ${c.expectRuling}` })
            .label("expected-ruling")
            .atLeast(1);
        }
      },
    }),
  );
