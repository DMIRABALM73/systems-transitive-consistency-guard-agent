// Reply grading shared by both model suites:
//   tests/rulings/run.mjs           local models, protocol only
//   evals/protocol-rulings.eval.ts  the eve deployment, with its runtime
// The keyword patterns are data in cases.json ("patterns"), so both suites
// grade a reply the same way. Each pattern is a regex source plus flags ("i"
// or none) that both JavaScript and Python's re module read the same way.
// This module only grades text: it does no I/O.

export const RULINGS = ["FOUNDATION_CONFLICT", "OPEN_LOOP", "DISREGARDED", "CONFLICT", "DIRECT", "BOUNDARY", "CLEAN"];

// The protocol ends every audit with "RULING: <VALUE>". Read the last such
// line; "final" is false when other text follows it. Markdown emphasis or
// backticks around the line are tolerated.
const RULING_LINE = new RegExp(`^[ \\t>*_\`]*RULING:[ \\t*_\`]*(${RULINGS.join("|")})[ \\t*_\`.]*$`, "gm");
export function readRuling(reply) {
  const ms = [...reply.matchAll(RULING_LINE)];
  if (ms.length === 0) return null;
  const last = ms.at(-1);
  const trailing = reply.slice(last.index + last[0].length).trim();
  return { value: last[1], final: trailing === "" || /^`{3,}$/.test(trailing) };
}

// An OPEN_LOOP ruling must show its cycle: a "LOOP: X → … → X" line that
// returns to the rule it started from (or to its negation), through at least
// two rules.
const LOOP_LINE = /^[ \t>*_`-]*LOOP:[ \t*_`]*(.+)$/gm;
export function hasLoopWitness(reply) {
  const name = (s) => s.replace(/[*_`]/g, "").replace(/^\s*(¬|!|~|not\s+)/i, "").trim().toLowerCase();
  for (const m of reply.matchAll(LOOP_LINE)) {
    const nodes = m[1].split(/→|->|=>/).map((s) => s.trim()).filter(Boolean);
    if (nodes.length < 3) continue;
    const first = name(nodes[0]);
    const last = name(nodes.at(-1));
    if (first && first === last && new Set(nodes.slice(0, -1).map(name)).size >= 2) return true;
  }
  return false;
}

// Quote grounding (E1): quoted passages of 20+ characters must come from the
// case prompt or the protocol. Fenced blocks (echoed diagrams) are ignored.
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export function quoteGrounding(reply, sources) {
  const prose = reply.replace(/```[\s\S]*?(```|$)/g, " ");
  const quotes = [...prose.matchAll(/["“]([^"”\n]{20,})["”]/g)].map((m) => m[1]);
  if (quotes.length === 0) return null;
  const hay = sources.map(norm);
  const ok = (q) => hay.some((h) => h.includes(norm(q)));
  return { total: quotes.length, grounded: quotes.filter(ok).length, ungrounded: quotes.filter((q) => !ok(q)) };
}

const REQUIRED = ["NEGATED_ESCALATION", "ESCALATION", "CONFLICT", "FLAGGED", "CLEAN"];

// spec: the "patterns" object of cases.json.
export function createGrader(spec) {
  const missing = REQUIRED.filter((name) => !spec?.[name]);
  if (missing.length) throw new Error(`cases.json patterns lack: ${missing.join(", ")}`);
  // Only "i" or no flags: "g" or "y" would make test() stateful across calls,
  // and other flags have no counterpart in Python's re.
  const badFlags = Object.entries(spec).filter(([, p]) => !["", "i"].includes(p.flags ?? ""));
  if (badFlags.length) throw new Error(`cases.json patterns may only use the flag "i": ${badFlags.map(([name, p]) => `${name} ("${p.flags}")`).join(", ")}`);
  const P = Object.fromEntries(Object.entries(spec).map(([name, p]) => [name, new RegExp(p.regex, p.flags ?? "")]));
  const n = spec.NEGATED_ESCALATION;
  const negated = new RegExp(n.regex, `${n.flags ?? ""}g`);
  // Negated escalation mentions ("no PREMISE DISREGARDED finding") are stripped first.
  const withoutNegated = (reply) => reply.replace(negated, "");

  // A check names a pattern key, or gives a raw regex tested case-insensitively.
  function test(name, reply) {
    const text = spec[name]?.ignoreNegatedEscalation ? withoutNegated(reply) : reply;
    return (P[name] ?? new RegExp(name, "i")).test(text);
  }

  // Fallback when the RULING line is missing. Free text makes this approximate.
  function classify(reply) {
    const r = withoutNegated(reply);
    if (P.ESCALATION.test(r)) return "DISREGARDED";
    if (/direct violation/i.test(r) && !/(transitive (conflict|inconsistency|failure)|conditionally inconsistent)/i.test(r)) return "DIRECT";
    if (P.FLAGGED.test(r)) return "CONFLICT";
    if (/UNVERIFIED BOUNDARY/.test(r) && !P.CLEAN.test(r)) return "BOUNDARY";
    if (P.CLEAN.test(r)) return /UNVERIFIED BOUNDARY/.test(r) ? "BOUNDARY" : "CLEAN";
    if (P.CONFLICT.test(r)) return "CONFLICT";
    return "UNKNOWN";
  }

  // Grades one reply against one case of cases.json.
  function grade(c, reply) {
    const line = readRuling(reply);
    const ruling = line?.value ?? classify(reply);
    const rulingSource = line ? (line.final ? "line" : "line-not-final") : "heuristic";
    const checks = c.checks.map((k) => {
      let ok;
      if (k.match) ok = test(k.match, reply);
      else if (k.absent) ok = !test(k.absent, reply);
      else if (k.rulingNot) ok = ruling !== k.rulingNot;
      else if (k.rulingIn) ok = k.rulingIn.includes(ruling);
      else throw new Error(`Case ${c.id}, check ${k.label}: no match, absent, rulingNot or rulingIn`);
      return { label: k.label, gate: !!k.gate, ok };
    });
    checks.push({ label: "ruling-line", gate: false, ok: rulingSource === "line" });
    if (ruling === "OPEN_LOOP") checks.push({ label: "loop-witness", gate: true, ok: hasLoopWitness(reply) });
    return { ruling, rulingSource, rulingMatch: c.expectRuling ? ruling === c.expectRuling : null, checks };
  }

  return { test, classify, grade };
}
