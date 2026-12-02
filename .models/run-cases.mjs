#!/usr/bin/env node
// Local case-ruling regression runner for the transitive consistency protocol.
//
// Sends each case in cases.json to a local Ollama model with agent/instructions.md
// as the system prompt, applies keyword oracles, and reports pass rates per case
// and per suite. It tests the protocol and the model only: it does not run the eve
// runtime, its tools, or its tool restrictions. Use `pnpm eval` for those.
//
// Usage: node .models/run-cases.mjs [options]
//   --model <name>       Ollama model (default: contents of .models/.model)
//   --host <url>         Ollama host (default: $OLLAMA_HOST or http://localhost:11434)
//   --runs <n>           Runs per case (default: 1)
//   --temperature <t>    Sampling temperature (default: 0)
//   --seed <n>           Base seed; run i uses seed + i (default: 42)
//   --num-ctx <n>        Context window (default: 8192)
//   --num-predict <n>    Max reply tokens (default: 1500)
//   --suite <A,B,...>    Only these suites
//   --case <id,...>      Only these case IDs (prefix match)
//   --compare <file>     Diff against an earlier results file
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
    if (["strict", "verbose", "help"].includes(key)) opts[key] = true;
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

const modelFile = join(HERE, ".model");
const model = args.model ?? (existsSync(modelFile) ? readFileSync(modelFile, "utf8").trim() : "");
if (!model) {
  console.error("No model given. Pass --model or write a model name to .models/.model.");
  process.exit(2);
}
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

function classify(reply) {
  const r = reply.replace(NEGATED_ESCALATION, "");
  if (PATTERNS.ESCALATION.test(r)) return "DISREGARDED";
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
    }),
    signal: AbortSignal.timeout(600_000),
  });
  if (!res.ok) throw new Error(`Ollama ${res.status}: ${await res.text()}`);
  const j = await res.json();
  return {
    reply: j.message?.content ?? "",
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

console.log(`Model ${model} | host ${host} | ${cases.length} cases x ${runs} run(s) | temperature ${temperature} | seed ${baseSeed} | num_ctx ${numCtx}\n`);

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
    const checks = c.checks.map((k) => {
      let ok;
      if (k.match) ok = test(k.match, out.reply);
      else if (k.absent) ok = !test(k.absent, out.reply);
      else if (k.rulingNot) ok = classify(out.reply) !== k.rulingNot;
      return { label: k.label, gate: !!k.gate, ok };
    });
    const ruling = classify(out.reply);
    const grounding = quoteGrounding(out.reply, [prompt, system]);
    const gatesOk = !out.error && checks.filter((k) => k.gate).every((k) => k.ok);
    runResults.push({
      run: i,
      seed: baseSeed + i,
      pass: gatesOk,
      ruling,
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
      `${r.pass ? "PASS" : "FAIL"}  ${c.id.padEnd(36)} run ${i}  ruling ${ruling.padEnd(11)}${c.expectRuling && ruling !== c.expectRuling ? `(expected ${c.expectRuling}) ` : ""}${r.seconds.toFixed(1)}s  ${scoreStr}${r.error ? `  ERROR ${r.error}` : ""}`,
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
console.log(`\nOverall gate pass rate: ${pct(overall).trim()}`);

// ---------- persist ----------

const outDir = join(HERE, "results");
mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outFile = join(outDir, `${model.replace(/[^a-z0-9.-]+/gi, "_")}-${stamp}.json`);
const report = {
  model,
  host,
  createdAt: new Date().toISOString(),
  options: { runs, temperature, baseSeed, numCtx, numPredict, suites: suites ? [...suites] : null, cases: caseFilter },
  overallPassRate: overall,
  suites: suiteSummary,
  cases: caseSummary,
  metamorphic,
  grounding,
  details: results,
};
writeFileSync(outFile, JSON.stringify(report, null, 2));
console.log(`Results: ${relative(ROOT, outFile)}`);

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
