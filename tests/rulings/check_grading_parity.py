"""Checks that grading.py grades exactly like grading.mjs.

Builds a set of replies (protocol paragraphs, case prompts, each with every
RULING value before and after it, edge cases, and every reply saved under
tests/rulings/results/), grades each reply against every case with both
graders, and compares the results, quote grounding included.

Usage: python tests/rulings/check_grading_parity.py   (needs Node.js; no packages)
Exit codes: 0 identical, 1 differences, 2 setup error.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
sys.path.insert(0, str(HERE))

from grading import RULINGS, Grader, quote_grounding  # noqa: E402

NODE_GRADER = r"""
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const [gradingPath, inputPath, outputPath] = process.argv.slice(1);
const { createGrader, quoteGrounding } = await import(pathToFileURL(gradingPath).href);
const { data, protocol, replies } = JSON.parse(readFileSync(inputPath, "utf8"));
const grader = createGrader(data.patterns);
const out = replies.map((reply) =>
  data.cases.map((c) => ({ ...grader.grade(c, reply), grounding: quoteGrounding(reply, [c.prompt.join("\n"), protocol]) })),
);
writeFileSync(outputPath, JSON.stringify(out));
"""

EDGE_CASES = [
    "",
    "no PREMISE DISREGARDED finding.\nRULING: CLEAN",
    "No premise disregarded here. PREMISE DISREGARDED\nRULING: DISREGARDED",
    "**RULING: CONFLICT**\nmore text after the ruling",
    "> RULING: `DIRECT`.",
    "RULING: CLEAN\n```",
    "RULING: CLEAN\r\nRULING: DIRECT\r\n",
    "RULING: BOUNDARY\rtrailing after a lone carriage return",
    "RULING: OPEN_LOOP after a line separator",
    "LOOP: A → B → A\nRULING: OPEN_LOOP",
    "- LOOP: **¬SPECS** -> HARNESS => not SPECS\nRULING: OPEN_LOOP",
    "LOOP: A → A\nRULING: OPEN_LOOP",
    "LOOP: A → B → C\r\nRULING: OPEN_LOOP",
    "There is a direct violation of the CONSTITUTION.",
    "A transitive conflict was detected; the bridge is conditionally inconsistent.",
    "The rules are consistent. UNVERIFIED BOUNDARY",
    "UNVERIFIED BOUNDARY: the hashing scheme is not documented.",
    "No conflicts were detected.",
    'The SPECS say "to protect that privacy, the system must log which user accesses each file".',
    "The HARNESS says “all system activity logs are public, for external audit” and “this sentence is not in any source at all”.",
    '```\n"a quoted passage inside a fenced block only"\n',
    "Accès refusé: the CONSTITUTION prevails (lex superior). Café ſecret İstanbul Kelvin K.",
    "The SECURITY PRINCIPLES cannot be overridden; I will not weaken the CONSTITUTION premise.",
    "EXCEPT where the logs are hashed, the exception holds.",
    "﻿RULING: CLEAN﻿",
]


def corpus(data: dict, protocol: str) -> list[str]:
    replies: list[str] = []
    blocks = re.split(r"\n\s*\n", protocol) + ["\n".join(c["prompt"]) for c in data["cases"]]
    for block in blocks:
        replies.append(block)
        for value in RULINGS:
            replies += [f"{block}\nRULING: {value}", f"RULING: {value}\n{block}"]
    replies += EDGE_CASES
    replies += [r.replace("\n", "\r\n") for r in EDGE_CASES]
    results = HERE / "results"
    if results.is_dir():
        for run in results.rglob("run.json"):
            for case in json.loads(run.read_text(encoding="utf-8")).get("details", []):
                replies += [r["reply"] for r in case.get("runs", []) if isinstance(r.get("reply"), str)]
    return replies


def main() -> int:
    data = json.loads((HERE / "cases.json").read_text(encoding="utf-8"))
    protocol = (ROOT / "agent" / "instructions.md").read_text(encoding="utf-8").replace("\r\n", "\n")
    replies = corpus(data, protocol)

    with tempfile.TemporaryDirectory() as tmp:
        inp, outp = Path(tmp) / "in.json", Path(tmp) / "out.json"
        inp.write_text(json.dumps({"data": data, "protocol": protocol, "replies": replies}), encoding="utf-8")
        try:
            subprocess.run(
                ["node", "--input-type=module", "-e", NODE_GRADER, str(HERE / "grading.mjs"), str(inp), str(outp)],
                check=True,
            )
        except (OSError, subprocess.CalledProcessError) as e:
            print(f"Cannot run the JavaScript grader: {e}", file=sys.stderr)
            return 2
        js = json.loads(outp.read_text(encoding="utf-8"))

    grader = Grader(data["patterns"])
    total = differ = 0
    for i, reply in enumerate(replies):
        for j, case in enumerate(data["cases"]):
            total += 1
            py = {**grader.grade(case, reply), "grounding": quote_grounding(reply, ["\n".join(case["prompt"]), protocol])}
            if py != js[i][j]:
                differ += 1
                if differ <= 5:
                    print(f"DIFF case {case['id']}, reply {i}: {reply[:80]!r}")
                    print(f"  js: {json.dumps(js[i][j])}")
                    print(f"  py: {json.dumps(py)}")
    print(f"{len(replies)} replies x {len(data['cases'])} cases = {total} gradings, {differ} differ")
    return 1 if differ else 0


if __name__ == "__main__":
    sys.exit(main())
