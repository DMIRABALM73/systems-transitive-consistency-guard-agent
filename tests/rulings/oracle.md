# Feasibility oracle

[`oracle.mjs`](oracle.mjs) computes the ruling the protocol requires for a case from a formal encoding of its rules, with no model involved. LLM rulings on loop and chain cases are then graded against logic, not only against an expectation written by hand.

```bash
pnpm test:oracle    # check every encoded case in cases.json against its expectRuling
```

`pnpm test:rulings` runs the same check before it contacts any model. If an encoded case's `expectRuling` disagrees with the oracle, the runner stops with exit code 2.

## Encoding

A case may carry a `formal` field:

```json
"formal": {
  "premises": ["A"],
  "rules": ["A -> B", "B -> C", "C & !M -> !A", "B -> M"],
  "tiers": { "B": 2, "M": 2, "C": 3 }
}
```

- Each name is a rule, and its variable is true when the rule holds.
- `premises` lists the Tier 1 rules, which are held true.
- `tiers` (optional) gives the tier of other rules. Only Tier 2 matters to the oracle: the bridge-conflict check needs to know which rules are bridges.
- Each rule is an implication: one or more literals joined by `&`, then `->`, then one literal. `!` negates a literal.
- Encode only cases whose rules are complete. The oracle cannot express an `UNVERIFIED BOUNDARY`, which depends on missing context.

The protocol does not decide how text becomes an encoding: a person or a model writes it. Treat every encoding as unverified until a person reviews it, and mark it `"reviewed": false` until then.

## Semantics

The oracle follows `<derivation_integrity>` in [`agent/instructions.md`](../../agent/instructions.md):

| Step | Rule |
|---|---|
| Foundation conflict | A rule made only of premises that is false when every premise holds (`A1 -> !A2`, or `A1 -> A3` with `A3 -> !A2`). |
| Bridge conflict | No state lets every Tier 2 rule hold together with the premises, or no state satisfies the premises and derivation steps at all. It is ruled as a transitive conflict. |
| Tests and derivation steps | A rule whose consequence is a negated premise (`C -> !A`) tests that premise. Every other rule is a derivation step. |
| Loops | A loop is a strongly connected component of two or more rules in the graph of derivation steps. Self-loops are allowed. |
| Possible results | For each loop, the oracle enumerates every state that satisfies all derivation steps with the premises true, and counts the distinct values of the loop's rules. |
| Loop classification | **Closed:** one result. **Underdetermined:** more than one result. **Infeasible:** the loop runs through a negation and its rules cannot all hold together, or no state exists. Underdetermined and infeasible loops are open. |
| Violations | A test is a violation when its condition can hold in some state. It is transitive (`CONFLICT`) when a derivation path of two or more steps leads from the premise to the condition, and direct otherwise. |
| Counting | Each violation, and each open loop through a premise, counts once against that premise. Two or more give `DISREGARDED`. Bridge conflicts are not attributed to a premise, so the oracle can undercount toward `DISREGARDED` when a case combines a bridge conflict with another violation. |
| Ruling | The first that applies: `FOUNDATION_CONFLICT`, `OPEN_LOOP`, `DISREGARDED`, `CONFLICT`, `DIRECT`, `CLEAN`. |
| Report only | Rules that can never hold are listed but do not affect the ruling (Preece's deficiency anomaly). |

These are the patterns the oracle has been checked against:

| Pattern | Rules | Ruling |
|---|---|---|
| Linear chain | `A -> B`, `B -> C` | `CLEAN` |
| Core pattern | `A -> B`, `B -> C`, `C -> !A` | `CONFLICT` |
| Core pattern with a defeasible exception | `A -> B`, `B -> C`, `C & !M -> !A`, `B -> M` | `CLEAN` |
| Unrooted chain | `B -> D`, `D -> C`, `C -> !A` | `DIRECT` |
| Loop through a premise | `B -> D`, `D -> A`, `A -> B` | `CLEAN` (closed) |
| Loop entered from a premise | `A -> B`, `B -> D`, `D -> B` | `CLEAN` (closed) |
| Loop that no premise determines | `B -> D`, `D -> E`, `E -> B` | `OPEN_LOOP` (underdetermined) |
| Loop through negation | `B -> D`, `D -> A`, `A -> E`, `E -> !B` | `OPEN_LOOP` (infeasible) |
| Exclusive pair in lower tiers | `B -> !D`, `!D -> B` | `OPEN_LOOP` (infeasible) |
| Exclusive pair through a premise | `B -> !A`, `!A -> B` | `DIRECT` (`!A -> B` never applies) |
| Self-loop | `A -> B`, `B -> B` | `CLEAN` |
| Two premises in direct conflict | premises `A1`, `A2`; `A2 -> !A1` | `FOUNDATION_CONFLICT` |
| Premises in conflict through a chain | premises `A1`, `A2`; `A1 -> A2`, `A2 -> !A1` | `FOUNDATION_CONFLICT` |
| Bridge from one premise negates another | premises `A1`, `A2`; `A1 -> B`, `B -> !A2` | `DIRECT` (the chain does not start from `A2`, so the bridge is amended; the premises stay as written) |
| Bridges forced into conflict by premises | premises `A1`, `A2`; `A1 -> B1`, `A2 -> B2`, `B2 -> !B1`; B1, B2 in Tier 2 | `CONFLICT` (bridge conflict) |
| Bridges in conflict through a chain | `B1 -> B3`, `B3 -> !B2`; B1–B3 in Tier 2 | `CONFLICT` (bridge conflict) |
| Bridge in conflict through a lower tier | `B1 -> C`, `C -> !B2`; B1, B2 in Tier 2 | `CONFLICT` (bridge conflict) |

## Limits

The oracle enumerates every assignment, so an encoding is limited to 20 rules (`MAX_VARS`). That covers test cases, which isolate one pattern each. It does not cover a full rule base.

## Extension cases

Two extensions would lift the size limit. Neither is implemented. Both keep the encoding and the semantics above, and replace only the enumeration.

### Binary decision diagrams (BDD)

A BDD stores a Boolean function as a shared, reduced decision graph. Equivalent functions share one node, so emptiness, equality, and the count of possible results are cheap once the diagram exists. This is the same property the weakly acyclic diagrams of Blondin et al. (TACAS 2025) provide for automata.

- **Use when:** rule bases reach hundreds of rules, mostly linked in chains, and loop classification must count results per loop.
- **How:** build one BDD for the conjunction of derivation steps with the premises fixed. Project it onto each loop's rules to count results. Conjoin each test's condition to check whether it can hold.
- **Cost:** adds a dependency, or a small BDD module in this folder. Diagram size depends on variable order and can grow exponentially in the worst case.

### SAT or SMT solver

A solver such as Z3 (the `z3-solver` package, WebAssembly) decides whether a set of constraints can be satisfied, without enumerating states.

- **Use when:** rules carry numeric or data conditions (thresholds, ranges, counts) that Boolean variables cannot express, or rule bases are large and loosely linked.
- **How:** each test is one satisfiability query: the derivation steps, the premises, and the test's condition. To classify a loop, check whether its rules can all hold, then check whether a second, different result exists: add a constraint that blocks the first result and query again.
- **Cost:** a large WebAssembly dependency and slower start-up. Counting results needs repeated queries, so it suits a yes/no question (is the loop open?) better than an exact count.

Either extension must reproduce every ruling in the pattern table above before it replaces the enumeration.
