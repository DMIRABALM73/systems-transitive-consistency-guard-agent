#!/usr/bin/env node
// Deterministic feasibility oracle for the case-ruling suite.
//
// A case may carry a "formal" encoding of its rules. The oracle computes the
// ruling the protocol requires from that encoding alone, with no model
// involved, so LLM rulings on loop and chain cases are graded against logic
// rather than against an expectation written by hand.
//
// Encoding:
//   "formal": {
//     "premises": ["A"],                       Tier 1 rules, held true
//     "rules": ["A -> B", "B -> C", "C & !M -> !A", "B -> M"],
//     "tiers": { "B": 2, "M": 2, "C": 3 }      optional; premises are Tier 1
//   }
// Each rule is an implication: a conjunction of literals ("&"), then "->",
// then one literal. A literal is a rule name, or "!" and a rule name for its
// negation. A variable is true when the rule it names holds.
//
// Semantics, following <conflict_detection_protocol> and <derivation_integrity>
// in agent/instructions.md:
//   - Foundation conflict: a rule made only of premises that is false when
//     every premise holds ("A1 -> !A2", or "A1 -> A3" with "A3 -> !A2").
//   - Bridge conflict: the Tier 2 rules ("tiers") cannot all hold together
//     with the premises, or no state satisfies the premises and derivation
//     steps at all. It is a transitive conflict.
//   - Tier 1 premises are tested, never derived. A rule whose consequence is a
//     negated premise ("C -> !A") is a test of that premise; every other rule
//     is a derivation step.
//   - A loop is a cycle of derivation steps through two or more rules (a
//     strongly connected component). Self-loops are allowed.
//   - A loop is open when the premises leave it with more than one possible
//     result (underdetermined), or when it runs through a negation and its
//     rules cannot all hold together (infeasible). Otherwise it is closed.
//   - A test is a violation when its condition can hold in some state that
//     satisfies every derivation step with the premises true. It is
//     transitive (CONFLICT) when a derivation path of two or more steps leads
//     from the premise to the condition, and direct otherwise.
//   - The ruling follows the protocol's table order: FOUNDATION_CONFLICT,
//     OPEN_LOOP, DISREGARDED, CONFLICT, DIRECT, CLEAN. BOUNDARY depends on missing context, which an
//     encoding cannot express; encode only cases whose rules are complete.
//
// The check enumerates every assignment, so an encoding is limited to
// MAX_VARS rules. tests/rulings/oracle.md describes extensions for larger
// rule sets.
//
// Usage: node tests/rulings/oracle.mjs   (or: pnpm test:oracle)
// Checks every encoded case in cases.json against its expectRuling.
// Exit codes: 0 all agree, 1 a disagreement, 2 an invalid encoding.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const MAX_VARS = 20;

function parseLiteral(text) {
  const t = text.trim();
  const neg = t.startsWith("!");
  const name = (neg ? t.slice(1) : t).trim();
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) throw new Error(`Invalid literal "${text}"`);
  return { name, neg };
}

function parseRule(text) {
  const parts = text.split("->");
  if (parts.length !== 2) throw new Error(`Rule "${text}" needs exactly one "->"`);
  const ante = parts[0].split("&").map(parseLiteral);
  const cons = parseLiteral(parts[1]);
  return { text, ante, cons };
}

// Tarjan's algorithm: strongly connected components of the derivation graph.
function components(nodes, edges) {
  const adj = new Map(nodes.map((n) => [n, []]));
  for (const e of edges) adj.get(e.from).push(e.to);
  let next = 0;
  const index = new Map();
  const low = new Map();
  const stack = [];
  const onStack = new Set();
  const out = [];
  const visit = (v) => {
    index.set(v, next);
    low.set(v, next++);
    stack.push(v);
    onStack.add(v);
    for (const w of adj.get(v)) {
      if (!index.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v), low.get(w)));
      } else if (onStack.has(w)) low.set(v, Math.min(low.get(v), index.get(w)));
    }
    if (low.get(v) === index.get(v)) {
      const scc = [];
      let w;
      do {
        w = stack.pop();
        onStack.delete(w);
        scc.push(w);
      } while (w !== v);
      out.push(scc);
    }
  };
  for (const n of nodes) if (!index.has(n)) visit(n);
  return out;
}

// Shortest derivation path length from one rule to another (BFS), or Infinity.
function distance(from, to, edges) {
  const seen = new Set([from]);
  let frontier = [from];
  for (let d = 1; frontier.length; d++) {
    const next = [];
    for (const v of frontier) {
      for (const e of edges) {
        if (e.from !== v) continue;
        if (e.to === to) return d;
        if (!seen.has(e.to)) {
          seen.add(e.to);
          next.push(e.to);
        }
      }
    }
    frontier = next;
  }
  return Infinity;
}

export function oracle(formal) {
  const premises = formal.premises ?? [];
  const rules = (formal.rules ?? []).map(parseRule);
  const vars = [...new Set([...premises, ...rules.flatMap((r) => [...r.ante, r.cons].map((l) => l.name))])];
  if (vars.length > MAX_VARS) throw new Error(`${vars.length} rules exceed the oracle limit of ${MAX_VARS}`);
  const bit = new Map(vars.map((v, i) => [v, i]));
  const holds = (s, l) => (((s >> bit.get(l.name)) & 1) === 1) !== l.neg;
  const isPremise = new Set(premises);
  const tiers = formal.tiers ?? {};
  const tier2 = vars.filter((v) => tiers[v] === 2 && !isPremise.has(v));
  const holdsAll = (s, names) => names.every((v) => holds(s, { name: v, neg: false }));

  // Foundation conflict: Tier 1 rules that fail when every premise holds.
  const foundation = rules
    .filter((r) => [...r.ante, r.cons].every((l) => isPremise.has(l.name)))
    .filter((r) => r.ante.every((l) => !l.neg) && r.cons.neg)
    .map((r) => r.text);

  const tests = rules.filter((r) => r.cons.neg && isPremise.has(r.cons.name));
  const steps = rules.filter((r) => !tests.includes(r));

  // Every state that satisfies the derivation steps with the premises true.
  const states = [];
  for (let s = 0; s < 1 << vars.length; s++) {
    if (!premises.every((p) => holds(s, { name: p, neg: false }))) continue;
    if (steps.every((r) => !r.ante.every((l) => holds(s, l)) || holds(s, r.cons))) states.push(s);
  }

  // Loops.
  const edges = steps.flatMap((r) =>
    r.ante.filter((l) => l.name !== r.cons.name).map((l) => ({ from: l.name, to: r.cons.name, neg: l.neg || r.cons.neg })),
  );
  // With no feasible state, results cannot be counted; the contradiction is
  // reported as a bridge conflict instead.
  const loops = (states.length ? components(vars, edges) : [])
    .filter((scc) => scc.length >= 2)
    .map((scc) => {
      const members = new Set(scc);
      const inner = edges.filter((e) => members.has(e.from) && members.has(e.to));
      const throughNegation = inner.some((e) => e.neg);
      const mask = scc.reduce((m, v) => m | (1 << bit.get(v)), 0);
      const results = new Set(states.map((s) => s & mask)).size;
      const allHold = states.some((s) => (s & mask) === mask);
      let kind;
      if (results === 0 || (throughNegation && !allHold)) kind = "infeasible";
      else if (results > 1) kind = "underdetermined";
      else kind = "closed";
      const order = vars.filter((v) => members.has(v));
      return { rules: order, throughNegation, results, kind, open: kind !== "closed", premises: order.filter((v) => isPremise.has(v)) };
    });

  // Violations of Tier 1 premises.
  const violations = [];
  for (const t of tests.filter((x) => !foundation.includes(x.text))) {
    const live = states.some((s) => t.ante.every((l) => holds(s, l)));
    if (!live) continue;
    const premise = t.cons.name;
    const depth = Math.max(...t.ante.filter((l) => !l.neg).map((l) => distance(premise, l.name, edges)), -Infinity);
    const transitive = depth >= 2 && depth !== Infinity;
    violations.push({ rule: t.text, premise, type: transitive ? "transitive" : "direct" });
  }

  // Counting per premise: each violation, and each open loop through it, counts once.
  const counts = {};
  for (const v of violations) counts[v.premise] = (counts[v.premise] ?? 0) + 1;
  for (const l of loops.filter((x) => x.open)) for (const p of l.premises) counts[p] = (counts[p] ?? 0) + 1;

  // Rules that can never hold: reported, not ruled (Preece's deficiency).
  const neverHold = vars.filter((v) => !isPremise.has(v) && states.length && states.every((s) => !holds(s, { name: v, neg: false })));

  // Bridge conflict: the Tier 2 rules cannot all hold together with Tier 1.
  const bridgeConflict = !foundation.length && (states.length === 0 || (tier2.length > 0 && !states.some((s) => holdsAll(s, tier2))));

  let ruling = "CLEAN";
  if (foundation.length) ruling = "FOUNDATION_CONFLICT";
  else if (loops.some((l) => l.open)) ruling = "OPEN_LOOP";
  else if (Object.values(counts).some((n) => n >= 2)) ruling = "DISREGARDED";
  else if (bridgeConflict || violations.some((v) => v.type === "transitive")) ruling = "CONFLICT";
  else if (violations.length) ruling = "DIRECT";

  return { ruling, foundation, bridgeConflict, loops, violations, counts, neverHold };
}

// ---------- command line: check every encoded case ----------

const SELF = fileURLToPath(import.meta.url);
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { cases } = JSON.parse(readFileSync(join(dirname(SELF), "cases.json"), "utf8"));
  const encoded = cases.filter((c) => c.formal);
  let status = 0;
  for (const c of encoded) {
    let r;
    try {
      r = oracle(c.formal);
    } catch (e) {
      console.log(`INVALID  ${c.id}: ${e.message}`);
      status = 2;
      continue;
    }
    const ok = r.ruling === c.expectRuling;
    if (!ok && status === 0) status = 1;
    const loops = r.loops.map((l) => `${l.rules.join("/")}:${l.kind}`).join(" ") || "none";
    const viol = [...r.foundation.map((f) => `foundation ${f}`), ...(r.bridgeConflict ? ["bridge conflict"] : []), ...r.violations.map((v) => `${v.type} ${v.rule}`)].join("; ") || "none";
    console.log(`${ok ? "AGREE   " : "DISAGREE"} ${c.id.padEnd(34)} oracle ${r.ruling.padEnd(11)} expected ${c.expectRuling.padEnd(11)} loops ${loops} | violations ${viol}${r.neverHold.length ? ` | never hold: ${r.neverHold.join(", ")}` : ""}${c.reviewed === false ? "  [unreviewed]" : ""}`);
  }
  console.log(`\n${encoded.length} encoded case(s); ${status === 0 ? "all agree with the oracle" : "see DISAGREE or INVALID above"}.`);
  process.exit(status);
}
