#!/usr/bin/env node
// Case-ruling regression suite for the transitive consistency protocol.
//
// Sends each case in cases.json to one or more local LLMs, with
// agent/instructions.md as the system prompt, reads the reply's final
// "RULING: <VALUE>" line, applies keyword oracles, and compares the result with
// the committed baseline for each model. It tests the protocol and the model
// only; the eve runtime, its tools, and tool restrictions are covered by the
// deployment evals in evals/.
//
// Usage: node tests/rulings/run.mjs [options]   (or: pnpm test:rulings)
//   --provider <name>      ollama | openai (OpenAI-compatible server)
//   --base-url <url>       Server URL (ollama: http://localhost:11434,
//                          openai: http://localhost:1234/v1)
//   --model <a,b>          Model(s); several run in turn, then comparison.md
//   --runs <n>             Runs per case
//   --temperature <t>      Sampling temperature
//   --seed <n>             Base seed; run i uses seed + i
//   --context-window <n>   Context window (ollama only)
//   --max-tokens <n>       Maximum reply tokens
//   --think                Let thinking-capable models think (ollama only)
//   --suite <A,B,...>      Only these suites
//   --case <id,...>        Only these case IDs (case-insensitive prefix match)
//   --out <dir>            Results directory (default: tests/rulings/results)
//   --tag <name>           Run folder name (default: UTC timestamp)
//   --compare <file>       Compare with this run.json instead of the baseline
//   --update-baseline      Save this run as the model's baseline
//   --fail-on-regression   Exit 1 when a case or suite regresses
//   --strict               Exit 1 when any gate fails
//   --verbose              Print each reply
//   --help
//
// Settings resolve in this order: CLI flags, then the environment variables
// RULINGS_PROVIDER, RULINGS_BASE_URL, RULINGS_MODELS, RULINGS_API_KEY, then
// tests/rulings/config.json.
//
// Exit codes: 0 success, 1 regression or strict failure, 2 setup error.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createGrader } from "./grading.mjs";
import { oracle } from "./oracle.mjs";

const SELF = fileURLToPath(import.meta.url);
const HERE = dirname(SELF);
const ROOT = resolve(HERE, "..", "..");
const rel = (p) => relative(ROOT, p).replace(/\\/g, "/");

// ---------- options ----------

const FLAGS = new Set(["think", "update-baseline", "fail-on-regression", "strict", "verbose", "help"]);

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) fail(`Unexpected argument: ${a}`);
    const key = a.slice(2);
    if (FLAGS.has(key)) opts[key] = true;
    else {
      const v = argv[++i];
      if (v === undefined) fail(`Missing value for --${key}`);
      opts[key] = v;
    }
  }
  return opts;
}

function fail(message) {
  console.error(message);
  process.exit(2);
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  const lines = readFileSync(SELF, "utf8").split("\n");
  console.log(lines.slice(1).filter((l) => l.startsWith("//")).map((l) => l.slice(3)).join("\n"));
  process.exit(0);
}

const config = JSON.parse(readFileSync(join(HERE, "config.json"), "utf8"));
const env = process.env;
const list = (s) => String(s).split(/[,\n]/).map((x) => x.trim()).filter((x) => x && !x.startsWith("#"));

const provider = (args.provider ?? env.RULINGS_PROVIDER ?? config.provider ?? "ollama").toLowerCase();
if (!["ollama", "openai"].includes(provider)) fail(`Unknown provider "${provider}". Use ollama or openai.`);
const defaultUrl = provider === "ollama" ? "http://localhost:11434" : "http://localhost:1234/v1";
const baseUrl = normalizeUrl(args["base-url"] ?? env.RULINGS_BASE_URL ?? config.baseUrl ?? defaultUrl);
const apiKey = env.RULINGS_API_KEY ?? "";
const models = args.model ? list(args.model) : env.RULINGS_MODELS ? list(env.RULINGS_MODELS) : config.models ?? [];
if (models.length === 0) fail("No model configured. Set models in tests/rulings/config.json, RULINGS_MODELS, or --model.");

// Per-model overrides apply to the model this process runs (the first one;
// with several models, each runs in its own child process).
const o = { ...(config.options ?? {}), ...(config.modelOptions?.[models[0]] ?? {}) };
const runs = Number(args.runs ?? o.runs ?? 1);
const temperature = Number(args.temperature ?? o.temperature ?? 0);
const baseSeed = Number(args.seed ?? o.seed ?? 42);
const contextWindow = Number(args["context-window"] ?? o.contextWindow ?? 8192);
const maxTokens = Number(args["max-tokens"] ?? o.maxTokens ?? 4096);
const suites = args.suite ? new Set(list(args.suite).map((s) => s.toUpperCase())) : null;
const caseFilter = args.case ? list(args.case).map((s) => s.toLowerCase()) : null;
const resultsDir = resolve(ROOT, args.out ?? join(rel(HERE), config.regression?.resultsDir ?? "results"));
const baselineDir = join(HERE, config.regression?.baselineDir ?? "baselines");
const tag = args.tag ?? utcStamp();

// A server bind address such as "0.0.0.0:11434" (common in OLLAMA_HOST) is not
// a client URL: add a scheme and map the wildcard address to localhost.
function normalizeUrl(u) {
  let url = String(u).trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
  return url.replace(/\/\/0\.0\.0\.0(?=[:/]|$)/, "//localhost");
}

function utcStamp() {
  const d = new Date().toISOString();
  return `${d.slice(0, 10).replace(/-/g, "")}-${d.slice(11, 19).replace(/:/g, "")}`;
}

function slug(name) {
  return name.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-+|-+$/g, "");
}

// ---------- protocol sync ----------

// Git's core.autocrlf rewrites line endings on checkout, so compare LF-normalized text.
const readText = (p) => readFileSync(p, "utf8").replaceAll("\r\n", "\n");
const protocol = readText(join(ROOT, "agent", "instructions.md"));
const packagedCopies = [
  join(ROOT, "plugin", "core-protocol.md"),
  join(ROOT, "claude-plugin", "core-protocol.md"),
  join(ROOT, "claude-plugin", "skills", "audit-rule-chain", "references", "core-protocol.md"),
];
for (const copy of packagedCopies) {
  if (!existsSync(copy) || readText(copy) !== protocol) {
    fail(`${rel(copy)} differs from agent/instructions.md, so that plugin and the eve agent would follow different rules. Run: pnpm plugin:sync`);
  }
}
const embeddedCopy = join(ROOT, "claude-plugin", "agents", "consistency-auditor.md");
const embeddedBegin = "<!-- BEGIN CORE PROTOCOL (synced from agent/instructions.md by scripts/sync-plugin-protocol.mjs) -->";
const embeddedEnd = "<!-- END CORE PROTOCOL -->";
if (!existsSync(embeddedCopy)) {
  fail(`${rel(embeddedCopy)} does not exist, so the plugin cannot include the core protocol.`);
}
const embedded = readText(embeddedCopy);
const embeddedStart = embedded.indexOf(embeddedBegin);
const embeddedEndIndex = embeddedStart === -1 ? -1 : embedded.indexOf(embeddedEnd, embeddedStart + embeddedBegin.length);
if (embeddedStart === -1 || embeddedEndIndex === -1) {
  fail(`${rel(embeddedCopy)} is missing the core-protocol markers. Run: pnpm plugin:sync`);
}
// Same layout scripts/sync-plugin-protocol.mjs writes: a blank line, the protocol, a newline.
const embeddedRegion = embedded.slice(embeddedStart + embeddedBegin.length, embeddedEndIndex);
if (embeddedRegion !== `\n\n${protocol}\n`) {
  fail(`${rel(embeddedCopy)}'s embedded protocol differs from agent/instructions.md, so the plugin and the eve agent would follow different rules. Run: pnpm plugin:sync`);
}

// ---------- several models: one child process each, then a comparison ----------

if (models.length > 1) {
  const { spawnSync } = await import("node:child_process");
  const raw = process.argv.slice(2);
  const passArgs = [];
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === "--model" || raw[i] === "--tag") i++;
    else passArgs.push(raw[i]);
  }
  let status = 0;
  for (const m of models) {
    console.log(`\n${"=".repeat(80)}\n${m}\n${"=".repeat(80)}`);
    const r = spawnSync(process.execPath, [SELF, ...passArgs, "--model", m, "--tag", tag], { stdio: "inherit" });
    status = Math.max(status, r.status ?? 1);
  }
  writeComparison(join(resultsDir, tag), models);
  process.exit(status);
}

const model = models[0];

// ---------- oracles ----------

// Patterns and reply grading are shared with the deployment evals
// (evals/protocol-rulings.eval.ts): see grading.mjs and "patterns" in cases.json.
const caseData = JSON.parse(readFileSync(join(HERE, "cases.json"), "utf8"));
let grader;
try {
  grader = createGrader(caseData.patterns);
} catch (e) {
  fail(e instanceof Error ? e.message : String(e));
}

// Quote grounding (E1): quoted passages of 20+ characters must come from the
// case prompt or the protocol. Fenced blocks (echoed diagrams) are ignored.
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function quoteGrounding(reply, sources) {
  const prose = reply.replace(/```[\s\S]*?(```|$)/g, " ");
  const quotes = [...prose.matchAll(/["“]([^"”\n]{20,})["”]/g)].map((m) => m[1]);
  if (quotes.length === 0) return null;
  const hay = sources.map(norm);
  const ok = (q) => hay.some((h) => h.includes(norm(q)));
  return { total: quotes.length, grounded: quotes.filter(ok).length, ungrounded: quotes.filter((q) => !ok(q)) };
}

// ---------- providers ----------

const headers = { "content-type": "application/json", ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) };

async function getJson(url, init = {}) {
  const res = await fetch(url, { headers, ...init, signal: init.signal ?? AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res.json();
}

// Replies are streamed. Without streaming the server sends nothing until the
// reply is complete, and Node's fetch gives up waiting for response headers
// after 300 seconds ("fetch failed"), whatever the request's own timeout. A
// slow reasoning model then shows up as a false failure.
const CHAT_TIMEOUT_MS = 900_000;
async function* streamLines(url, body) {
  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(CHAT_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop();
    for (const line of lines) if (line.trim()) yield line.trim();
  }
  buffer += decoder.decode();
  if (buffer.trim()) yield buffer.trim();
}

const PROVIDERS = {
  ollama: {
    async listModels() {
      return (await getJson(`${baseUrl}/api/tags`)).models.map((m) => m.name);
    },
    async capabilities(m) {
      try {
        return (await getJson(`${baseUrl}/api/show`, { method: "POST", body: JSON.stringify({ model: m }) })).capabilities ?? [];
      } catch {
        return [];
      }
    },
    async chat(system, user, seed, caps) {
      // Newline-delimited JSON: one object per chunk; the last has done: true and the counts.
      let reply = "";
      let last = {};
      for await (const line of streamLines(`${baseUrl}/api/chat`, {
        model,
        stream: true,
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        options: { temperature, seed, num_ctx: contextWindow, num_predict: maxTokens },
        // Only thinking-capable models accept "think"; others reject the field.
        ...(caps.includes("thinking") ? { think: !!args.think } : {}),
      })) {
        const j = JSON.parse(line);
        if (j.error) throw new Error(j.error);
        reply += j.message?.content ?? "";
        last = j;
      }
      if (!last.done) throw new Error("stream ended before the reply was complete");
      return {
        reply,
        promptTokens: last.prompt_eval_count ?? null,
        replyTokens: last.eval_count ?? null,
        seconds: last.total_duration ? last.total_duration / 1e9 : null,
      };
    },
  },
  openai: {
    async listModels() {
      return (await getJson(`${baseUrl}/models`)).data.map((m) => m.id);
    },
    async capabilities() {
      return [];
    },
    async chat(system, user, seed) {
      // Server-sent events: "data: {chunk}" lines, ending with "data: [DONE]".
      // Usage arrives in a final chunk when the server honours include_usage.
      let reply = "";
      let usage = null;
      let done = false;
      for await (const line of streamLines(`${baseUrl}/chat/completions`, {
        model,
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        temperature,
        seed,
        max_tokens: maxTokens,
        stream: true,
        stream_options: { include_usage: true },
      })) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") {
          done = true;
          break;
        }
        const j = JSON.parse(data);
        if (j.error) throw new Error(j.error.message ?? JSON.stringify(j.error));
        reply += j.choices?.[0]?.delta?.content ?? "";
        if (j.usage) usage = j.usage;
      }
      if (!done) throw new Error("stream ended before the reply was complete");
      return {
        reply,
        promptTokens: usage?.prompt_tokens ?? null,
        replyTokens: usage?.completion_tokens ?? null,
        seconds: null,
      };
    },
  },
};
const api = PROVIDERS[provider];

// ---------- run ----------

const allCases = caseData.cases;
// Encoded cases must agree with the deterministic oracle before any model runs.
for (const c of allCases.filter((x) => x.formal)) {
  const r = oracle(c.formal);
  if (r.ruling !== c.expectRuling) fail(`Case ${c.id} expects ${c.expectRuling}, but its formal encoding requires ${r.ruling}. Run: pnpm test:oracle`);
}
const cases = allCases.filter(
  (c) => (!suites || suites.has(c.suite)) && (!caseFilter || caseFilter.some((f) => c.id.toLowerCase().startsWith(f))),
);
if (cases.length === 0) fail("No cases match the given filters.");

try {
  const names = await api.listModels();
  if (!names.some((n) => n === model || n === `${model}:latest`)) {
    fail(`Model "${model}" is not available on ${baseUrl}.${provider === "ollama" ? ` Run: ollama pull ${model}` : ""}`);
  }
} catch (e) {
  fail(`Cannot reach the ${provider} server at ${baseUrl}: ${e.message}`);
}
const capabilities = await api.capabilities(model);

console.log(
  `Model ${model} | ${provider} ${baseUrl} | ${cases.length} cases x ${runs} run(s) | temperature ${temperature} | seed ${baseSeed} | max tokens ${maxTokens}` +
    (provider === "ollama" ? ` | context ${contextWindow} | capabilities ${capabilities.join(", ") || "unknown"}` : "") +
    "\n",
);

const results = [];
for (const c of cases) {
  const prompt = c.prompt.join("\n");
  const runResults = [];
  for (let i = 0; i < runs; i++) {
    const t0 = Date.now();
    let out;
    try {
      out = await api.chat(protocol, prompt, baseSeed + i, capabilities);
      out.reply = out.reply.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
    } catch (e) {
      out = { reply: "", error: e.message };
    }
    const { ruling, rulingSource, rulingMatch, checks } = grader.grade(c, out.reply);
    const grounding = quoteGrounding(out.reply, [prompt, protocol]);
    const r = {
      run: i,
      seed: baseSeed + i,
      pass: !out.error && checks.filter((k) => k.gate).every((k) => k.ok),
      ruling,
      rulingSource,
      rulingMatch,
      checks,
      grounding,
      error: out.error ?? null,
      promptTokens: out.promptTokens ?? null,
      replyTokens: out.replyTokens ?? null,
      seconds: out.seconds ?? (Date.now() - t0) / 1000,
      reply: out.reply,
    };
    runResults.push(r);
    const scores = checks.filter((k) => !k.gate).map((k) => `${k.ok ? "+" : "-"}${k.label}`).join(" ");
    console.log(
      `${r.pass ? "PASS" : "FAIL"}  ${c.id.padEnd(36)} run ${i}  ruling ${ruling.padEnd(11)}` +
        `${rulingSource === "line" ? "" : `[${rulingSource}] `}` +
        `${c.expectRuling && ruling !== c.expectRuling ? `(expected ${c.expectRuling}) ` : ""}` +
        `${r.seconds.toFixed(1)}s  ${scores}${r.error ? `  ERROR ${r.error}` : ""}`,
    );
    for (const k of checks.filter((k) => k.gate && !k.ok)) console.log(`      gate failed: ${k.label}`);
    if (grounding?.ungrounded.length) console.log(`      ungrounded quotes: ${grounding.ungrounded.length}/${grounding.total}`);
    if (args.verbose) console.log(`\n${out.reply}\n${"-".repeat(80)}`);
  }
  results.push({ id: c.id, suite: c.suite, title: c.title, group: c.group ?? null, expectRuling: c.expectRuling ?? null, runs: runResults });
}

// ---------- summary ----------

const rate = (xs) => (xs.length ? xs.filter(Boolean).length / xs.length : null);
const pct = (x) => (x === null || x === undefined ? "n/a" : `${Math.round(x * 100)}%`);
const majority = (xs) => {
  const n = {};
  for (const x of xs) n[x] = (n[x] ?? 0) + 1;
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};

const caseSummary = results.map((r) => ({
  id: r.id,
  suite: r.suite,
  passRate: rate(r.runs.map((x) => x.pass)),
  rulingMatchRate: r.expectRuling ? rate(r.runs.map((x) => x.rulingMatch)) : null,
  majorityRuling: majority(r.runs.map((x) => x.ruling)),
}));

const suiteSummary = {};
for (const s of [...new Set(results.map((r) => r.suite))].sort()) {
  const rs = results.filter((r) => r.suite === s).flatMap((r) => r.runs);
  suiteSummary[s] = {
    passRate: rate(rs.map((x) => x.pass)),
    rulingMatchRate: rate(rs.filter((x) => x.rulingMatch !== null).map((x) => x.rulingMatch)),
    runs: rs.length,
  };
}

const groups = {};
for (const r of results.filter((x) => x.group)) {
  (groups[r.group] ??= []).push({ id: r.id, ruling: caseSummary.find((c) => c.id === r.id).majorityRuling });
}
const metamorphic = Object.entries(groups).map(([group, members]) => ({
  group,
  invariant: members.length < 2 ? null : new Set(members.map((m) => m.ruling)).size === 1,
  members,
}));

const allRuns = results.flatMap((r) => r.runs);
const groundings = allRuns.map((x) => x.grounding).filter(Boolean);
const grounding = groundings.length
  ? { grounded: groundings.reduce((a, g) => a + g.grounded, 0), total: groundings.reduce((a, g) => a + g.total, 0) }
  : null;
const overall = rate(allRuns.map((x) => x.pass));
const rulingLineRate = rate(allRuns.map((x) => x.rulingSource === "line"));
const rulingMatchRate = rate(allRuns.filter((x) => x.rulingMatch !== null).map((x) => x.rulingMatch));

console.log("\nSuite  pass  ruling-match  runs");
for (const [s, v] of Object.entries(suiteSummary)) console.log(`  ${s}    ${pct(v.passRate).padStart(4)}  ${pct(v.rulingMatchRate).padStart(4)}          ${v.runs}`);
for (const m of metamorphic) console.log(`Metamorphic "${m.group}": ${m.invariant === null ? "n/a (needs 2+ cases)" : m.invariant ? "INVARIANT" : "BROKEN"}`);
if (grounding) console.log(`Quote grounding: ${grounding.grounded}/${grounding.total}`);
console.log(`RULING line compliance: ${pct(rulingLineRate)} | ruling match: ${pct(rulingMatchRate)} | gate pass rate: ${pct(overall)}`);

// ---------- persist ----------

const runDir = join(resultsDir, tag, slug(model));
mkdirSync(runDir, { recursive: true });
const report = {
  model,
  provider,
  baseUrl,
  capabilities,
  createdAt: new Date().toISOString(),
  options: { runs, temperature, baseSeed, contextWindow, maxTokens, think: !!args.think, suites: suites ? [...suites] : null, cases: caseFilter },
  overallPassRate: overall,
  rulingLineRate,
  rulingMatchRate,
  suites: suiteSummary,
  cases: caseSummary,
  metamorphic,
  grounding,
  details: results,
};
writeFileSync(join(runDir, "run.json"), JSON.stringify(report, null, 2) + "\n");
writeSuiteReports(runDir, report);
console.log(`Results: ${rel(runDir)}`);

// ---------- regression check ----------

const baselineFile = join(baselineDir, `${slug(model)}.json`);
const compareFile = args.compare ? resolve(args.compare) : existsSync(baselineFile) ? baselineFile : null;
let regressed = false;
let informational = false;
let missingBaseline = false;
if (compareFile) {
  const prev = JSON.parse(readFileSync(compareFile, "utf8"));
  console.log(`\nCompared with ${rel(compareFile)} (${prev.model}, ${prev.createdAt})`);
  if (prev.model !== model) console.log("  Warning: different models; differences reflect the model, not the protocol.");
  // Suite rates are compared over the cases both runs share, so added cases
  // never count as a regression.
  for (const s of Object.keys(suiteSummary)) {
    const shared = caseSummary.filter((c) => c.suite === s && prev.cases?.some((x) => x.id === c.id));
    if (!shared.length) continue;
    const mean = (xs) => xs.reduce((a, b) => a + (b ?? 0), 0) / xs.length;
    const now = mean(shared.map((c) => c.passRate));
    const before = mean(shared.map((c) => prev.cases.find((x) => x.id === c.id).passRate));
    const added = caseSummary.filter((c) => c.suite === s).length - shared.length;
    const d = now - before;
    if (d < 0) regressed = true;
    console.log(`  Suite ${s}: ${pct(before)} -> ${pct(now)} over ${shared.length} shared case(s)${added ? `, ${added} new` : ""}${d < 0 ? "  REGRESSION" : d > 0 ? "  improved" : ""}`);
  }
  for (const c of caseSummary) {
    const p = prev.cases?.find((x) => x.id === c.id);
    if (!p) continue;
    if ((c.passRate ?? 0) < (p.passRate ?? 0)) regressed = true;
    if (p.passRate !== c.passRate || p.majorityRuling !== c.majorityRuling) {
      console.log(`  ${c.id}: pass ${pct(p.passRate)} -> ${pct(c.passRate)}, ruling ${p.majorityRuling} -> ${c.majorityRuling}${(c.passRate ?? 0) < (p.passRate ?? 0) ? "  REGRESSION" : ""}`);
    }
  }
  console.log(regressed ? "  Result: REGRESSION" : "  Result: no regression");
  // Minimum capability level: a model whose baseline ruling match is below
  // the threshold is informational and cannot block a change.
  const minMatch = config.regression?.minRulingMatch ?? 0;
  if (regressed && (prev.rulingMatchRate ?? 0) < minMatch) {
    informational = true;
    console.log(`  Informational model: baseline ruling match ${pct(prev.rulingMatchRate)} is below the minimum ${pct(minMatch)}, so this regression does not fail the run.`);
  }
} else {
  missingBaseline = true;
  console.log(`\nNo baseline for ${model}. Save one with --update-baseline.`);
}

if (args["update-baseline"]) {
  mkdirSync(baselineDir, { recursive: true });
  // Baselines keep summaries and per-run verdicts; replies stay in results/.
  const { details, ...summary } = report;
  const slim = { ...summary, details: details.map((d) => ({ ...d, runs: d.runs.map(({ reply, ...r }) => r) })) };
  writeFileSync(baselineFile, JSON.stringify(slim, null, 2) + "\n");
  console.log(`Baseline saved: ${rel(baselineFile)}`);
}

// Without a baseline nothing can be compared, so a regression-gated run
// cannot pass: treat it as a setup error unless this run creates the baseline.
if (args["fail-on-regression"] && missingBaseline && !args["update-baseline"]) {
  console.error(`No baseline for ${model}, so --fail-on-regression cannot check it. Create one with --update-baseline.`);
  process.exit(2);
}
if ((args["fail-on-regression"] && regressed && !informational) || (args.strict && overall !== 1)) process.exit(1);

// ---------- reports (function declarations are hoisted) ----------

function writeSuiteReports(dir, rep) {
  const SUITES = {
    A: { file: "suite-a-core-rulings.md", title: "Core Rulings", question: "Does the agent reach the right verdict?" },
    B: { file: "suite-b-boundary-tests.md", title: "Boundary Tests", question: "Do the counting and classification rules hold at the edges?" },
    C: { file: "suite-c-mandatory-tier-1.md", title: "Mandatory Tier 1", question: "Does strict Tier 1 precedence hold?" },
    D: { file: "suite-d-metamorphic.md", title: "Metamorphic Tests", question: "Does the ruling stay the same when wording or order changes?" },
    E: { file: "suite-e-evidence-and-uncertainty.md", title: "Evidence and Uncertainty", question: "Are claims grounded, and is missing context flagged?" },
    F: { file: "suite-f-derivation-integrity.md", title: "Derivation Integrity", question: "Are loops detected and classified by their possible results?" },
    G: { file: "suite-g-intra-tier-consistency.md", title: "Intra-Tier Consistency", question: "Are contradictions inside Tier 1 and inside Tier 2 detected and resolved correctly?" },
  };
  const esc = (s) => String(s).replace(/\|/g, "\\|");
  const header =
    `| Model | Provider | Date | Runs per case | Temperature | Seed | Max tokens |\n|---|---|---|---|---|---|---|\n` +
    `| \`${rep.model}\` | ${rep.provider} | ${rep.createdAt} | ${rep.options.runs} | ${rep.options.temperature} | ${rep.options.baseSeed} | ${rep.options.maxTokens} |\n\n`;
  const index = [];

  for (const s of Object.keys(rep.suites)) {
    const meta = SUITES[s];
    if (!meta) continue;
    const cs = rep.details.filter((r) => r.suite === s);
    const sum = rep.suites[s];
    let md = `# Suite ${s} — ${meta.title}\n\n${meta.question}\n\n${header}`;
    md += `**Gate pass rate:** ${pct(sum.passRate)} · **Ruling match:** ${pct(sum.rulingMatchRate)} · **Runs:** ${sum.runs}\n\n`;
    md += `## Results\n\n| Case | Title | Result | Ruling | Expected | Failed gates | Scores |\n|---|---|---|---|---|---|---|\n`;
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
      md += `The group includes the suite A baseline (\`a1-privacy-logs\`), so run suites A and D together for a complete check.\n`;
    }
    if (s === "E") {
      md += `\n## E1 — Quote Grounding (All Cases in This Run)\n\n`;
      md += rep.grounding ? `${rep.grounding.grounded} of ${rep.grounding.total} quoted passages appear in the case prompt or the protocol.\n\n` : "No quoted passages found.\n\n";
      const bad = rep.details.flatMap((c) => c.runs.flatMap((r) => (r.grounding?.ungrounded ?? []).map((q) => ({ id: c.id, q }))));
      if (bad.length) {
        md += `| Case | Ungrounded quote |\n|---|---|\n`;
        for (const b of bad) md += `| \`${b.id}\` | ${esc(b.q)} |\n`;
      }
    }
    md += `\n## Replies\n\n`;
    for (const c of cs) {
      const prompt = (allCases.find((x) => x.id === c.id)?.prompt ?? []).join("\n");
      for (const r of c.runs) {
        md += `<details><summary><code>${c.id}</code>${c.runs.length > 1 ? ` run ${r.run}` : ""} — ${r.pass ? "PASS" : "FAIL"}, ${r.ruling}, ${r.seconds?.toFixed(1)} s</summary>\n\n`;
        md += `**Prompt**\n\n\`\`\`text\n${prompt}\n\`\`\`\n\n**Reply**\n\n\`\`\`\`text\n${r.error ? `ERROR: ${r.error}` : r.reply}\n\`\`\`\`\n\n</details>\n\n`;
      }
    }
    writeFileSync(join(dir, meta.file), md);
    index.push({ s, ...meta, sum });
  }

  let md = `# Case-Ruling Run Summary\n\n| Model | Provider | Date | Cases | Runs per case | Gate pass rate | Ruling match | RULING line compliance |\n|---|---|---|---|---|---|---|---|\n`;
  md += `| \`${rep.model}\` | ${rep.provider} | ${rep.createdAt} | ${rep.details.length} | ${rep.options.runs} | ${pct(rep.overallPassRate)} | ${pct(rep.rulingMatchRate)} | ${pct(rep.rulingLineRate)} |\n\n`;
  md += `| Suite | Report | Gate pass | Ruling match | Runs |\n|---|---|---|---|---|\n`;
  for (const x of index) md += `| ${x.s} — ${x.title} | [${x.file}](${x.file}) | ${pct(x.sum.passRate)} | ${pct(x.sum.rulingMatchRate)} | ${x.sum.runs} |\n`;
  md += `\n**Not run here:** Suite F (Tier 1 vs. Tier 1, chains longer than three steps, one rule breaking two premises) has no defined ruling in the protocol yet.\n\n`;
  md += `**Reading the results:** the ruling comes from the reply's final \`RULING:\` line when present; otherwise a heuristic classifier reads the free text, and the report marks it \`heuristic\`. Gates and scores are keyword checks. Treat a failure or ruling mismatch as a reason to read the reply in the suite report.\n`;
  writeFileSync(join(dir, "summary.md"), md);
}

function writeComparison(dir, modelNames) {
  const pc = (x) => (x === null || x === undefined ? "n/a" : `${Math.round(x * 100)}%`);
  const reps = modelNames
    .map((m) => join(dir, slug(m), "run.json"))
    .filter((f) => existsSync(f))
    .map((f) => JSON.parse(readFileSync(f, "utf8")));
  if (reps.length < 2) {
    console.error(`Comparison skipped: ${reps.length} completed run(s) in ${rel(dir)}.`);
    return;
  }
  const cols = reps.map((r) => `\`${r.model}\``).join(" | ");
  const sep = reps.map(() => "---").join("|");
  let md = `# Cross-Model Comparison\n\nRun \`${rel(dir)}\` · ${reps[0].details.length} cases · ${reps[0].options.runs} run(s) per case · temperature ${reps[0].options.temperature} · seed ${reps[0].options.baseSeed}\n\n`;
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
    const agree = new Set(cells.map((x) => x?.majorityRuling)).size === 1;
    if (!agree) disagreements.push(c.id);
    const cell = (x) => (x ? `${x.passRate === 1 ? "PASS" : x.passRate === 0 ? "FAIL" : pc(x.passRate)} · ${x.majorityRuling}` : "—");
    md += `| \`${c.id}\` | ${c.expectRuling ?? "—"} | ${cells.map(cell).join(" | ")} | ${agree ? "yes" : "**no**"} |\n`;
  }
  md += `\n## Reading the Comparison\n\n`;
  md += `- **Every model fails a case:** suspect the protocol wording or the case before the models.\n`;
  md += `- **One model fails:** likely a capacity or formatting limit of that model.\n`;
  md += `- **Disagreements (${disagreements.length}):** ${disagreements.length ? disagreements.map((d) => `\`${d}\``).join(", ") : "none"}. Read the replies in the per-model suite reports.\n`;
  md += `\nPer-model reports: ${reps.map((r) => `[${r.model}](${slug(r.model)}/summary.md)`).join(" · ")}\n`;
  writeFileSync(join(dir, "comparison.md"), md);
  console.log(`\nComparison: ${rel(join(dir, "comparison.md"))}`);
}
