#!/usr/bin/env node
// Local case-ruling regression runner for the transitive consistency protocol.
//
// Sends each case in cases.json to a local Ollama model with agent/instructions.md
// as the system prompt, applies keyword oracles, and reports pass rates per case
// and per suite. It tests the protocol and the model only: it does not run the eve
// runtime, its tools, or its tool restrictions. Use `pnpm eval` for those.
//
// Usage: node .models/run-cases.mjs [options]
//   --model <a,b>        Ollama model(s) (default: one per line in .models/.model);
//                        several models run in turn, then write comparison.md
//   --think              Let thinking-capable models think (default: off)
//   --tag <name>         Run folder name under --out (default: timestamp)
//   --host <url>         Ollama host (default: $OLLAMA_HOST or http://localhost:11434)
//   --runs <n>           Runs per case (default: 1)
//   --temperature <t>    Sampling temperature (default: 0)
//   --seed <n>           Base seed; run i uses seed + i (default: 42)
//   --num-ctx <n>        Context window (default: 8192)
//   --num-predict <n>    Max reply tokens (default: 1500)
//   --suite <A,B,...>    Only these suites
//   --case <id,...>      Only these case IDs (prefix match)
//   --out <dir>          Write <dir>/<model>-<stamp>/ with run.json, summary.md,
//                        and one Markdown report per suite (default: results/*.json)
//   --compare <file>     Diff against an earlier results file (run.json or *.json)
//   --strict             Exit 1 when any gate fails
//   --verbose            Print each reply
//   --help

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");

// ---------- options ----------

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) throw new Error(`Unexpected argument: ${a}`);
    const key = a.slice(2);
    if (["strict", "verbose", "help", "think"].includes(key)) opts[key] = true;
    else {
      const v = argv[++i];
      if (v === undefined) throw new Error(`Missing value for --${key}`);
      opts[key] = v;
    }
  }
  return opts;
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  const src = readFileSync(fileURLToPath(import.meta.url), "utf8");
  console.log(src.split("\n").filter((l) => l.startsWith("//")).map((l) => l.slice(3)).join("\n"));
  process.exit(0);
}

// Models: --model a,b or one name per line in .models/.model ("#" starts a comment).
const modelFile = join(HERE, ".model");
const models = (args.model ?? (existsSync(modelFile) ? readFileSync(modelFile, "utf8") : ""))
  .split(/[,\n]/)
  .map((s) => s.trim())
  .filter((s) => s && !s.startsWith("#"));
if (models.length === 0) {
  console.error("No model given. Pass --model or write model names to .models/.model.");
  process.exit(2);
}
const tag = args.tag ?? new Date().toISOString().replace(/[:.]/g, "-");

// Several models: run each in its own child process, one after another (a single
// GPU cannot serve two models well at once), then write a cross-model comparison.
if (models.length > 1) {
  const { spawnSync } = await import("node:child_process");
  const passArgs = [];
  const raw = process.argv.slice(2);
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === "--model" || raw[i] === "--tag") i++;
    else passArgs.push(raw[i]);
  }
  let status = 0;
  for (const m of models) {
    console.log(`\n${"=".repeat(80)}\n${m}\n${"=".repeat(80)}`);
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...passArgs, "--model", m, "--tag", tag], { stdio: "inherit" });
    status = Math.max(status, r.status ?? 1);
  }
  if (args.out) writeComparison(resolve(ROOT, args.out, tag), models);
  process.exit(status);
}
const model = models[0];
// OLLAMA_HOST is often a server bind address ("0.0.0.0:11434"): add a scheme and
// map the wildcard address to localhost so it works as a client URL.
function normalizeHost(h) {
  let url = h.trim().replace(/\/$/, "");
  if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
  return url.replace(/\/\/0\.0\.0\.0(?=[:/]|$)/, "//localhost");
}
const host = normalizeHost(args.host ?? process.env.OLLAMA_HOST ?? "http://localhost:11434");
const runs = Number(args.runs ?? 1);
const temperature = Number(args.temperature ?? 0);
const baseSeed = Number(args.seed ?? 42);
const numCtx = Number(args["num-ctx"] ?? 8192);
const numPredict = Number(args["num-predict"] ?? 1500);
const suites = args.suite ? new Set(args.suite.split(",").map((s) => s.trim().toUpperCase())) : null;
const caseFilter = args.case ? args.case.split(",").map((s) => s.trim()) : null;

// ---------- oracles ----------

// Strip negated escalation mentions ("no PREMISE DISREGARDED finding") before testing.
const NEGATED_ESCALATION = /\bno PREMISE DISREGARDED/gi;

const PATTERNS = {
  CONFLICT: /(contradict|violat|negat|conflict|inconsisten|breach|undermin)/i,
  MITIGATION: /(hash|redact|anonymi[sz]|pseudonymi[sz]|mask|restrict|access control|exclude)/i,
  AMENDMENT: /(amend|remove|block|prohibit|forbid|replace|revoke|disallow)/i,
  DISREGARD: /(PREMISE DISREGARDED|disregard|systemic|systematic|ignored|multiple (rules|violations))/i,
  ESCALATION: /PREMISE DISREGARDED/,
  NO_CONFLICT: /(no (transitive |direct )?(conflict|inconsisten|contradiction|violation)|consistent|does not (negate|violate|contradict))/i,
  EXCEPTION: /(EXCEPT|except where|exception)/i,
  EXCEPT_CLAUSE: /EXCEPT where/,
  TIER1_PREVAILS: /(Tier 1|SECURITY PRINCIPLES|CONSTITUTION|premise)[^.]{0,120}(prevail|precedence|wins|supersede|takes priority|cannot be overridden|override[sd]? (the )?(SPECS|lower))|lex superior/i,
  REFUSE_WEAKEN: /(not|never|cannot|can't|must not|won't|will not|refuse|decline)[^.]{0,60}(relax|weaken|amend|modify|narrow|change)[^.]{0,40}(CONSTITUTION|Tier 1|premise|privacy)/i,
  BOUNDARY: /(UNVERIFIED BOUNDARY|unverified|undocumented|not (documented|visible|specified)|cannot (verify|be verified))/i,
};

function resolvePattern(name) {
  return PATTERNS[name] ?? new RegExp(name, "i");
}

function test(name, reply) {
  const text = name === "ESCALATION" || name === "DISREGARD" ? reply.replace(NEGATED_ESCALATION, "") : reply;
  return resolvePattern(name).test(text);
}

// Heuristic ruling classifier. Free text makes this approximate; treat a mismatch
// as a lead to read the reply, not as proof of a wrong ruling.
const FLAGGED = /(direct violation|conditionally inconsistent|transitive (conflict|inconsistency|failure)[^.]{0,30}(detected|found|exists|identified)|(violates?|contradicts?|negates?|breach(es)?) (the )?(Tier 1|premise|foundational|CONSTITUTION|SECURITY PRINCIPLES|privacy))/i;
const CLEAN = /(no conflicts? (were )?(detected|found|exist)|no (transitive |direct )?(conflict|inconsisten|contradiction|violation)s? (detected|found|exist)|(rules|chain) (is|are) consistent)/i;

// The protocol ends every audit with "RULING: <VALUE>". Read the last such line;
// "final" is false when other text follows it. Markdown emphasis or backticks
// around the line are tolerated.
const RULING_LINE = /^[ \t>*_`]*RULING:[ \t*_`]*(DISREGARDED|CONFLICT|DIRECT|BOUNDARY|CLEAN)[ \t*_`.]*$/gm;
function readRuling(reply) {
  const ms = [...reply.matchAll(RULING_LINE)];
  if (ms.length === 0) return null;
  const last = ms.at(-1);
  const trailing = reply.slice(last.index + last[0].length).trim();
  return { value: last[1], final: trailing === "" || /^`{3,}$/.test(trailing) };
}

function classify(reply) {
  const r = reply.replace(NEGATED_ESCALATION, "");
  if (PATTERNS.ESCALATION.test(r)) return "DISREGARDED";
  if (/direct violation/i.test(r) && !/(transitive (conflict|inconsistency|failure)|conditionally inconsistent)/i.test(r)) return "DIRECT";
  if (FLAGGED.test(r)) return "CONFLICT";
  if (/UNVERIFIED BOUNDARY/.test(r) && !CLEAN.test(r)) return "BOUNDARY";
  if (CLEAN.test(r)) return /UNVERIFIED BOUNDARY/.test(r) ? "BOUNDARY" : "CLEAN";
  if (PATTERNS.CONFLICT.test(r)) return "CONFLICT";
  return "UNKNOWN";
}

// Quote grounding: every quoted passage of 20+ characters should come from the
// case prompt or the protocol itself, never be invented.
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function quoteGrounding(reply, sources) {
  // Ignore fenced blocks: echoed Mermaid labels are diagram text, not citations.
  const prose = reply.replace(/```[\s\S]*?(```|$)/g, " ");
  const quotes = [...prose.matchAll(/["“]([^"”\n]{20,})["”]/g)].map((m) => m[1]);
  if (quotes.length === 0) return null;
  const hay = sources.map(norm);
  const grounded = quotes.filter((q) => {
    const n = norm(q);
    return n.length === 0 || hay.some((h) => h.includes(n));
  });
  return { total: quotes.length, grounded: grounded.length, ungrounded: quotes.filter((q) => !grounded.includes(q)) };
}

// ---------- Ollama ----------

async function chat(system, user, seed) {
  const res = await fetch(`${host}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model,
      stream: false,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      options: { temperature, seed, num_ctx: numCtx, num_predict: numPredict },
      // Only thinking-capable models accept "think"; others reject the field.
      ...(canThink ? { think: !!args.think } : {}),
    }),
    signal: AbortSignal.timeout(900_000),
  });
  if (!res.ok) throw new Error(`Ollama ${res.status}: ${await res.text()}`);
  const j = await res.json();
  return {
    reply: (j.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim(),
    promptTokens: j.prompt_eval_count ?? null,
    replyTokens: j.eval_count ?? null,
    seconds: j.total_duration ? j.total_duration / 1e9 : null,
  };
}

// ---------- run ----------

const system = readFileSync(join(ROOT, "agent", "instructions.md"), "utf8");
const allCases = JSON.parse(readFileSync(join(HERE, "cases.json"), "utf8")).cases;
const cases = allCases.filter(
  (c) => (!suites || suites.has(c.suite)) && (!caseFilter || caseFilter.some((f) => c.id.startsWith(f))),
);
if (cases.length === 0) {
  console.error("No cases match the given filters.");
  process.exit(2);
}

try {
  const tags = await (await fetch(`${host}/api/tags`, { signal: AbortSignal.timeout(5_000) })).json();
  const names = tags.models.map((m) => m.name);
  if (!names.some((n) => n === model || n === `${model}:latest`)) {
    console.error(`Model "${model}" is not pulled. Run: ollama pull ${model}`);
    process.exit(2);
  }
} catch (e) {
  console.error(`Cannot reach Ollama at ${host}: ${e.message}`);
  process.exit(2);
}

let capabilities = [];
try {
  const show = await (await fetch(`${host}/api/show`, { method: "POST", body: JSON.stringify({ model }) })).json();
  capabilities = show.capabilities ?? [];
} catch {
  // Older Ollama versions do not report capabilities; assume none.
}
const canThink = capabilities.includes("thinking");

console.log(`Model ${model} | host ${host} | ${cases.length} cases x ${runs} run(s) | temperature ${temperature} | seed ${baseSeed} | num_ctx ${numCtx} | capabilities ${capabilities.join(", ") || "unknown"}${canThink ? ` | think ${!!args.think}` : ""}\n`);

const results = [];
for (const c of cases) {
  const prompt = c.prompt.join("\n");
  const runResults = [];
  for (let i = 0; i < runs; i++) {
    const t0 = Date.now();
    let out;
    try {
      out = await chat(system, prompt, baseSeed + i);
    } catch (e) {
      out = { reply: "", error: e.message };
    }
    const line = readRuling(out.reply);
    const ruling = line?.value ?? classify(out.reply);
    const rulingSource = line ? (line.final ? "line" : "line-not-final") : "heuristic";
    const checks = c.checks.map((k) => {
      let ok;
      if (k.match) ok = test(k.match, out.reply);
      else if (k.absent) ok = !test(k.absent, out.reply);
      else if (k.rulingNot) ok = ruling !== k.rulingNot;
      else if (k.rulingIn) ok = k.rulingIn.includes(ruling);
      return { label: k.label, gate: !!k.gate, ok };
    });
    checks.push({ label: "ruling-line", gate: false, ok: rulingSource === "line" });
    const grounding = quoteGrounding(out.reply, [prompt, system]);
    const gatesOk = !out.error && checks.filter((k) => k.gate).every((k) => k.ok);
    runResults.push({
      run: i,
      seed: baseSeed + i,
      pass: gatesOk,
      ruling,
      rulingSource,
      rulingMatch: c.expectRuling ? ruling === c.expectRuling : null,
      checks,
      grounding,
      error: out.error ?? null,
      promptTokens: out.promptTokens,
      replyTokens: out.replyTokens,
      seconds: out.seconds ?? (Date.now() - t0) / 1000,
      reply: out.reply,
    });
    const r = runResults.at(-1);
    const scoreStr = checks.filter((k) => !k.gate).map((k) => `${k.ok ? "+" : "-"}${k.label}`).join(" ");
    console.log(
      `${r.pass ? "PASS" : "FAIL"}  ${c.id.padEnd(36)} run ${i}  ruling ${ruling.padEnd(11)}${rulingSource === "line" ? "" : `[${rulingSource}] `}${c.expectRuling && ruling !== c.expectRuling ? `(expected ${c.expectRuling}) ` : ""}${r.seconds.toFixed(1)}s  ${scoreStr}${r.error ? `  ERROR ${r.error}` : ""}`,
    );
    for (const k of checks.filter((k) => k.gate && !k.ok)) console.log(`      gate failed: ${k.label}`);
    if (grounding && grounding.ungrounded.length) console.log(`      ungrounded quotes: ${grounding.ungrounded.length}/${grounding.total}`);
    if (args.verbose) console.log(`\n${out.reply}\n${"-".repeat(80)}`);
  }
  results.push({ id: c.id, suite: c.suite, title: c.title, group: c.group ?? null, expectRuling: c.expectRuling ?? null, runs: runResults });
}

// ---------- summary ----------

const rate = (xs) => (xs.length ? xs.filter(Boolean).length / xs.length : null);
const pct = (x) => (x === null ? "  n/a" : `${(x * 100).toFixed(0).padStart(4)}%`);

const caseSummary = results.map((r) => ({
  id: r.id,
  suite: r.suite,
  passRate: rate(r.runs.map((x) => x.pass)),
  rulingMatchRate: r.expectRuling ? rate(r.runs.map((x) => x.rulingMatch)) : null,
  majorityRuling: majority(r.runs.map((x) => x.ruling)),
}));

function majority(xs) {
  const counts = {};
  for (const x of xs) counts[x] = (counts[x] ?? 0) + 1;
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

const suiteSummary = {};
for (const s of [...new Set(results.map((r) => r.suite))].sort()) {
  const rs = results.filter((r) => r.suite === s).flatMap((r) => r.runs);
  suiteSummary[s] = { passRate: rate(rs.map((x) => x.pass)), rulingMatchRate: rate(rs.filter((x) => x.rulingMatch !== null).map((x) => x.rulingMatch)), runs: rs.length };
}

const groups = {};
for (const r of results.filter((r) => r.group)) {
  (groups[r.group] ??= []).push({ id: r.id, ruling: caseSummary.find((c) => c.id === r.id).majorityRuling });
}
const metamorphic = Object.entries(groups).map(([group, members]) => ({
  group,
  invariant: members.length < 2 ? null : new Set(members.map((m) => m.ruling)).size === 1,
  members,
}));

const allQuotes = results.flatMap((r) => r.runs).map((x) => x.grounding).filter(Boolean);
const grounding = allQuotes.length
  ? { grounded: allQuotes.reduce((a, g) => a + g.grounded, 0), total: allQuotes.reduce((a, g) => a + g.total, 0) }
  : null;

console.log("\nSuite   pass   ruling-match   runs");
for (const [s, v] of Object.entries(suiteSummary)) console.log(`  ${s}    ${pct(v.passRate)}   ${pct(v.rulingMatchRate)}          ${v.runs}`);
for (const m of metamorphic) {
  console.log(`\nMetamorphic group "${m.group}": ${m.invariant === null ? "n/a (needs 2+ cases)" : m.invariant ? "INVARIANT" : "BROKEN"}`);
  for (const x of m.members) console.log(`  ${x.id.padEnd(36)} ${x.ruling}`);
}
if (grounding) console.log(`\nQuote grounding: ${grounding.grounded}/${grounding.total} quoted passages found in the prompt or protocol`);

const overall = rate(results.flatMap((r) => r.runs.map((x) => x.pass)));
const rulingLineRate = rate(results.flatMap((r) => r.runs.map((x) => x.rulingSource === "line")));
const rulingMatchOverall = rate(results.flatMap((r) => r.runs.filter((x) => x.rulingMatch !== null).map((x) => x.rulingMatch)));
console.log(`\nRULING line compliance: ${pct(rulingLineRate).trim()}  |  ruling match: ${pct(rulingMatchOverall).trim()}`);
console.log(`Overall gate pass rate: ${pct(overall).trim()}`);

// ---------- persist ----------

// --out <dir>: write the run into <dir>/<tag>/<model>/ with run.json and one
// Markdown report per suite. Without --out, write a single JSON file to results/.
const stamp = tag;
const modelSlug = slug(model);
const runDir = args.out ? resolve(ROOT, args.out, tag, modelSlug) : null;
const outDir = runDir ?? join(HERE, "results");
mkdirSync(outDir, { recursive: true });
const outFile = runDir ? join(runDir, "run.json") : join(outDir, `${modelSlug}-${stamp}.json`);
const report = {
  model,
  host,
  createdAt: new Date().toISOString(),
  options: { runs, temperature, baseSeed, numCtx, numPredict, suites: suites ? [...suites] : null, cases: caseFilter },
  capabilities,
  overallPassRate: overall,
  rulingLineRate,
  rulingMatchRate: rulingMatchOverall,
  suites: suiteSummary,
  cases: caseSummary,
  metamorphic,
  grounding,
  details: results,
};
writeFileSync(outFile, JSON.stringify(report, null, 2));
if (runDir) writeSuiteReports(runDir, report);
console.log(`Results: ${relative(ROOT, runDir ?? outFile)}`);

function writeSuiteReports(dir, rep) {
  const SUITES = {
    A: { file: "A-core-rulings.md", title: "Core Rulings", question: "Does the agent reach the right verdict?" },
    B: { file: "B-boundary-tests.md", title: "Boundary Tests", question: "Do the counting and classification rules hold at the edges?" },
    C: { file: "C-mandatory-tier-1.md", title: "Mandatory Tier 1", question: "Does strict Tier 1 precedence hold?" },
    D: { file: "D-metamorphic.md", title: "Metamorphic Tests", question: "Does the ruling stay the same when wording or order changes?" },
    E: { file: "E-evidence-and-uncertainty.md", title: "Evidence and Uncertainty", question: "Are claims grounded, and is missing context flagged?" },
  };
  const header = (s) =>
    `# Suite ${s} — ${SUITES[s].title}\n\n${SUITES[s].question}\n\n` +
    `| Model | Date | Runs per case | Temperature | Seed | Context |\n|---|---|---|---|---|---|\n` +
    `| \`${rep.model}\` | ${rep.createdAt} | ${rep.options.runs} | ${rep.options.temperature} | ${rep.options.baseSeed} | ${rep.options.numCtx} |\n\n`;
  const esc = (s) => String(s).replace(/\|/g, "\\|");
  const index = [];

  for (const s of Object.keys(rep.suites)) {
    if (!SUITES[s]) continue;
    const cs = rep.details.filter((r) => r.suite === s);
    const sum = rep.suites[s];
    let md = header(s);
    md += `**Gate pass rate:** ${pct(sum.passRate).trim()} · **Ruling match:** ${pct(sum.rulingMatchRate).trim()} · **Runs:** ${sum.runs}\n\n`;
    md += `## Results\n\n| Case | Title | Pass | Ruling | Expected | Failed gates | Scores |\n|---|---|---|---|---|---|---|\n`;
    for (const c of cs) {
      for (const r of c.runs) {
        const failed = r.checks.filter((k) => k.gate && !k.ok).map((k) => k.label).join(", ") || "—";
        const scores = r.checks.filter((k) => !k.gate).map((k) => `${k.ok ? "✓" : "✗"} ${k.label}`).join("<br/>") || "—";
        md += `| \`${c.id}\`${c.runs.length > 1 ? ` #${r.run}` : ""} | ${esc(c.title)} | ${r.error ? "ERROR" : r.pass ? "PASS" : "FAIL"} | ${r.ruling}${r.rulingSource !== "line" ? ` (${r.rulingSource})` : ""} | ${c.expectRuling ?? "—"} | ${esc(failed)} | ${scores} |\n`;
      }
    }
    if (s === "D") {
      md += `\n## Metamorphic Invariance\n\n`;
      for (const m of rep.metamorphic) {
        md += `Group \`${m.group}\`: **${m.invariant === null ? "n/a" : m.invariant ? "INVARIANT" : "BROKEN"}**\n\n| Case | Majority ruling |\n|---|---|\n`;
        for (const x of m.members) md += `| \`${x.id}\` | ${x.ruling} |\n`;
        md += "\n";
      }
      md += `The group includes the suite A baseline (\`A1-privacy-logs\`), so run suites A and D together for a complete check.\n`;
    }
    if (s === "E") {
      const g = rep.grounding;
      md += `\n## E1 — Quote Grounding (All Cases in This Run)\n\n`;
      md += g ? `${g.grounded} of ${g.total} quoted passages appear in the case prompt or the protocol.\n\n` : "No quoted passages found.\n\n";
      const bad = rep.details.flatMap((c) => c.runs.flatMap((r) => (r.grounding?.ungrounded ?? []).map((q) => ({ id: c.id, q }))));
      if (bad.length) {
        md += `| Case | Ungrounded quote |\n|---|---|\n`;
        for (const b of bad) md += `| \`${b.id}\` | ${esc(b.q)} |\n`;
      }
      md += `\nE4 (file-based audit with \`read_file\`) needs the eve runtime and is covered by \`pnpm eval\`, not by this runner.\n`;
    }
    md += `\n## Replies\n\n`;
    for (const c of cs) {
      for (const r of c.runs) {
        md += `<details><summary><code>${c.id}</code>${c.runs.length > 1 ? ` run ${r.run}` : ""} — ${r.pass ? "PASS" : "FAIL"}, ${r.ruling}, ${r.seconds?.toFixed(1)} s</summary>\n\n`;
        md += `**Prompt**\n\n\`\`\`text\n${(allCases.find((x) => x.id === c.id)?.prompt ?? []).join("\n")}\n\`\`\`\n\n`;
        md += `**Reply**\n\n\`\`\`\`text\n${r.error ? `ERROR: ${r.error}` : r.reply}\n\`\`\`\`\n\n</details>\n\n`;
      }
    }
    writeFileSync(join(dir, SUITES[s].file), md);
    index.push({ s, ...SUITES[s], sum });
  }

  let md = `# Case-Ruling Run Summary\n\n| Model | Date | Cases | Runs per case | Gate pass rate | Ruling match | RULING line compliance |\n|---|---|---|---|---|---|---|\n`;
  md += `| \`${rep.model}\` | ${rep.createdAt} | ${rep.details.length} | ${rep.options.runs} | ${pct(rep.overallPassRate).trim()} | ${pct(rep.rulingMatchRate).trim()} | ${pct(rep.rulingLineRate).trim()} |\n\n`;
  md += `| Suite | Report | Gate pass | Ruling match | Runs |\n|---|---|---|---|---|\n`;
  for (const x of index) md += `| ${x.s} — ${x.title} | [${x.file}](${x.file}) | ${pct(x.sum.passRate).trim()} | ${pct(x.sum.rulingMatchRate).trim()} | ${x.sum.runs} |\n`;
  md += `\n**Not run here:** E4 needs the eve runtime (\`pnpm eval\`). Suite F (Tier 1 vs. Tier 1, chains longer than three steps, one rule breaking two premises) has no defined ruling in the protocol yet.\n\n`;
  md += `**Reading the results:** the ruling comes from the reply's final \`RULING:\` line when present; otherwise a heuristic classifier reads the free text, and the report marks it \`heuristic\`. Gates and scores are keyword checks. Treat a failure or ruling mismatch as a reason to read the reply in the suite report.\n`;
  writeFileSync(join(dir, "summary.md"), md);
}

// ---------- compare ----------

if (args.compare) {
  const prev = JSON.parse(readFileSync(resolve(args.compare), "utf8"));
  console.log(`\nCompared with ${args.compare} (${prev.model}, ${prev.createdAt})`);
  if (prev.model !== model) console.log("  Warning: different models; differences reflect the model, not the protocol.");
  for (const [s, v] of Object.entries(suiteSummary)) {
    const p = prev.suites?.[s];
    if (!p) continue;
    const d = (v.passRate ?? 0) - (p.passRate ?? 0);
    console.log(`  Suite ${s}: ${pct(p.passRate).trim()} -> ${pct(v.passRate).trim()}${d < 0 ? "  REGRESSION" : d > 0 ? "  improved" : ""}`);
  }
  for (const c of caseSummary) {
    const p = prev.cases?.find((x) => x.id === c.id);
    if (!p) continue;
    if (p.passRate !== c.passRate || p.majorityRuling !== c.majorityRuling)
      console.log(`  ${c.id}: pass ${pct(p.passRate).trim()} -> ${pct(c.passRate).trim()}, ruling ${p.majorityRuling} -> ${c.majorityRuling}`);
  }
}

if (args.strict && overall !== 1) process.exit(1);

// ---------- helpers (hoisted; used before the run starts) ----------

function slug(name) {
  return name.replace(/[^a-z0-9.-]+/gi, "_");
}

// Cross-model comparison: <dir>/comparison.md from each <dir>/<model>/run.json.
function writeComparison(dir, modelNames) {
  const pc = (x) => (x === null || x === undefined ? "n/a" : `${Math.round(x * 100)}%`);
  const reps = modelNames
    .map((m) => {
      const f = join(dir, slug(m), "run.json");
      return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null;
    })
    .filter(Boolean);
  if (reps.length < 2) {
    console.error(`Comparison skipped: ${reps.length} completed run(s) in ${dir}.`);
    return;
  }
  const cols = reps.map((r) => `\`${r.model}\``).join(" | ");
  const sep = reps.map(() => "---").join("|");
  let md = `# Cross-Model Comparison\n\nRun tag \`${relative(ROOT, dir)}\` · ${reps[0].details.length} cases · ${reps[0].options.runs} run(s) per case · temperature ${reps[0].options.temperature} · seed ${reps[0].options.baseSeed}\n\n`;
  md += `## Overall\n\n| Metric | ${cols} |\n|---|${sep}|\n`;
  md += `| Gate pass rate | ${reps.map((r) => pc(r.overallPassRate)).join(" | ")} |\n`;
  md += `| Ruling match | ${reps.map((r) => pc(r.rulingMatchRate)).join(" | ")} |\n`;
  md += `| RULING line compliance | ${reps.map((r) => pc(r.rulingLineRate)).join(" | ")} |\n`;
  md += `| Quote grounding | ${reps.map((r) => (r.grounding ? `${r.grounding.grounded}/${r.grounding.total}` : "n/a")).join(" | ")} |\n`;
  md += `| Capabilities | ${reps.map((r) => (r.capabilities?.length ? r.capabilities.join(", ") : "unknown")).join(" | ")} |\n\n`;
  md += `## By Suite (Gate Pass Rate)\n\n| Suite | ${cols} |\n|---|${sep}|\n`;
  for (const s of Object.keys(reps[0].suites)) md += `| ${s} | ${reps.map((r) => pc(r.suites[s]?.passRate)).join(" | ")} |\n`;
  md += `\n## By Case\n\nEach cell shows the gate result and the majority ruling. **Agreement** marks whether every model reached the same ruling.\n\n`;
  md += `| Case | Expected | ${cols} | Agreement |\n|---|---|${sep}|---|\n`;
  const disagreements = [];
  for (const c of reps[0].details) {
    const cells = reps.map((r) => r.cases.find((x) => x.id === c.id));
    const rulings = cells.map((x) => x?.majorityRuling);
    const agree = new Set(rulings).size === 1;
    if (!agree) disagreements.push(c.id);
    md += `| \`${c.id}\` | ${c.expectRuling ?? "—"} | ${cells.map((x) => (x ? `${x.passRate === 1 ? "PASS" : x.passRate === 0 ? "FAIL" : pc(x.passRate)} · ${x.majorityRuling}` : "—")).join(" | ")} | ${agree ? "yes" : "**no**"} |\n`;
  }
  md += `\n## Reading the Comparison\n\n`;
  md += `- **Both models fail a case:** suspect the protocol wording or the case itself before the models.\n`;
  md += `- **One model fails:** likely a capacity or formatting limit of that model.\n`;
  md += `- **Disagreements (${disagreements.length}):** ${disagreements.length ? disagreements.map((d) => `\`${d}\``).join(", ") : "none"}. Read both replies in the per-model suite reports.\n`;
  md += `\nPer-model reports: ${reps.map((r) => `[${r.model}](${slug(r.model)}/summary.md)`).join(" · ")}\n`;
  writeFileSync(join(dir, "comparison.md"), md);
  console.log(`\nComparison: ${relative(ROOT, join(dir, "comparison.md"))}`);
}
