"""Python port of tests/rulings/grading.mjs.

Grades a model reply against one case of cases.json exactly as the JavaScript
grader does, from the same "patterns" data. tests/rulings/check_grading_parity.py
runs both graders over the same replies and fails on any difference, so change
grading in both files together.

Where JavaScript and Python regexes differ, this module follows JavaScript:
- Patterns compile with re.ASCII, so \\b and \\w, and case-insensitive matching,
  are ASCII-only as in a JavaScript regex without the "u" flag.
- In the line-anchored patterns, \\r, U+2028 and U+2029 also end a line, and
  "." does not cross them, as in JavaScript.
This module only grades text: it does no I/O.
"""

from __future__ import annotations

import re
from typing import Any

RULINGS = ["FOUNDATION_CONFLICT", "OPEN_LOOP", "DISREGARDED", "CONFLICT", "DIRECT", "BOUNDARY", "CLEAN"]

# JavaScript line terminators, for "^" and "$" with the "m" flag.
_EOL = "\n\r  "
_BOL = rf"(?:(?<=[{_EOL}])|\A)"
_EOLA = rf"(?=[{_EOL}]|\Z)"

# The protocol ends every audit with "RULING: <VALUE>". Read the last such
# line; "final" is false when other text follows it. Markdown emphasis or
# backticks around the line are tolerated.
_RULING_LINE = re.compile(
    rf"{_BOL}[ \t>*_`]*RULING:[ \t*_`]*({'|'.join(RULINGS)})[ \t*_`.]*{_EOLA}", re.ASCII
)


def _js_trim(s: str) -> str:
    # JavaScript's String.prototype.trim strips the same set as str.strip,
    # plus U+FEFF.
    return s.strip().strip("﻿").strip()


def read_ruling(reply: str) -> dict[str, Any] | None:
    matches = list(_RULING_LINE.finditer(reply))
    if not matches:
        return None
    last = matches[-1]
    trailing = _js_trim(reply[last.end():])
    return {"value": last.group(1), "final": trailing == "" or re.fullmatch(r"`{3,}", trailing) is not None}


# An OPEN_LOOP ruling must show its cycle: a "LOOP: X → … → X" line that
# returns to the rule it started from (or to its negation), through at least
# two rules.
_LOOP_LINE = re.compile(rf"{_BOL}[ \t>*_`-]*LOOP:[ \t*_`]*([^{_EOL}]+){_EOLA}", re.ASCII)
_ARROW = re.compile(r"→|->|=>")
_NEGATION = re.compile(r"^\s*(¬|!|~|not\s+)", re.IGNORECASE)


def _node_name(s: str) -> str:
    s = re.sub(r"[*_`]", "", s)
    s = _NEGATION.sub("", s, count=1)
    return _js_trim(s).lower()


def has_loop_witness(reply: str) -> bool:
    for m in _LOOP_LINE.finditer(reply):
        nodes = [_js_trim(x) for x in _ARROW.split(m.group(1))]
        nodes = [x for x in nodes if x]
        if len(nodes) < 3:
            continue
        first = _node_name(nodes[0])
        last = _node_name(nodes[-1])
        if first and first == last and len({_node_name(x) for x in nodes[:-1]}) >= 2:
            return True
    return False


# Quote grounding (E1): quoted passages of 20+ characters must come from the
# case prompt or the protocol. Fenced blocks (echoed diagrams) are ignored.
def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip(" ")


def quote_grounding(reply: str, sources: list[str]) -> dict[str, Any] | None:
    prose = re.sub(r"```[\s\S]*?(?:```|\Z)", " ", reply)
    quotes = [m.group(1) for m in re.finditer(r"[\"“]([^\"”\n]{20,})[\"”]", prose)]
    if not quotes:
        return None
    hay = [_norm(s) for s in sources]

    def ok(q: str) -> bool:
        n = _norm(q)
        return any(n in h for h in hay)

    return {
        "total": len(quotes),
        "grounded": sum(1 for q in quotes if ok(q)),
        "ungrounded": [q for q in quotes if not ok(q)],
    }


_REQUIRED = ["NEGATED_ESCALATION", "ESCALATION", "CONFLICT", "FLAGGED", "CLEAN"]


def _compile(regex: str, flags: str) -> re.Pattern[str]:
    return re.compile(regex, re.ASCII | (re.IGNORECASE if "i" in flags else 0))


class Grader:
    """spec: the "patterns" object of cases.json."""

    def __init__(self, spec: dict[str, Any]):
        missing = [name for name in _REQUIRED if not spec.get(name)]
        if missing:
            raise ValueError(f"cases.json patterns lack: {', '.join(missing)}")
        # Only "i" or no flags: "g" or "y" would make test() stateful in
        # JavaScript, and other flags have no counterpart in Python's re.
        bad = [f'{name} ("{p.get("flags")}")' for name, p in spec.items() if (p.get("flags") or "") not in ("", "i")]
        if bad:
            raise ValueError(f'cases.json patterns may only use the flag "i": {", ".join(bad)}')
        self._spec = spec
        self._p = {name: _compile(p["regex"], p.get("flags") or "") for name, p in spec.items()}
        n = spec["NEGATED_ESCALATION"]
        self._negated = _compile(n["regex"], n.get("flags") or "")

    def _without_negated(self, reply: str) -> str:
        # Negated escalation mentions ("no PREMISE DISREGARDED finding") are stripped first.
        return self._negated.sub("", reply)

    def test(self, name: str, reply: str) -> bool:
        """A check names a pattern key, or gives a raw regex tested case-insensitively."""
        text = self._without_negated(reply) if self._spec.get(name, {}).get("ignoreNegatedEscalation") else reply
        pattern = self._p.get(name) or _compile(name, "i")
        return pattern.search(text) is not None

    def classify(self, reply: str) -> str:
        """Fallback when the RULING line is missing. Free text makes this approximate."""
        p = self._p
        r = self._without_negated(reply)
        if p["ESCALATION"].search(r):
            return "DISREGARDED"
        if re.search(r"direct violation", r, re.I | re.A) and not re.search(
            r"(transitive (conflict|inconsistency|failure)|conditionally inconsistent)", r, re.I | re.A
        ):
            return "DIRECT"
        if p["FLAGGED"].search(r):
            return "CONFLICT"
        if re.search(r"UNVERIFIED BOUNDARY", r) and not p["CLEAN"].search(r):
            return "BOUNDARY"
        if p["CLEAN"].search(r):
            return "BOUNDARY" if re.search(r"UNVERIFIED BOUNDARY", r) else "CLEAN"
        if p["CONFLICT"].search(r):
            return "CONFLICT"
        return "UNKNOWN"

    def grade(self, case: dict[str, Any], reply: str) -> dict[str, Any]:
        """Grades one reply against one case of cases.json."""
        line = read_ruling(reply)
        ruling = line["value"] if line else self.classify(reply)
        source = ("line" if line["final"] else "line-not-final") if line else "heuristic"
        checks = []
        for k in case["checks"]:
            if k.get("match"):
                ok = self.test(k["match"], reply)
            elif k.get("absent"):
                ok = not self.test(k["absent"], reply)
            elif k.get("rulingNot"):
                ok = ruling != k["rulingNot"]
            elif k.get("rulingIn") is not None:  # an empty list is truthy in JavaScript
                ok = ruling in k["rulingIn"]
            else:
                raise ValueError(f"Case {case['id']}, check {k['label']}: no match, absent, rulingNot or rulingIn")
            checks.append({"label": k["label"], "gate": bool(k.get("gate")), "ok": ok})
        checks.append({"label": "ruling-line", "gate": False, "ok": source == "line"})
        if ruling == "OPEN_LOOP":
            checks.append({"label": "loop-witness", "gate": True, "ok": has_loop_witness(reply)})
        expected = case.get("expectRuling")
        return {
            "ruling": ruling,
            "rulingSource": source,
            "rulingMatch": (ruling == expected) if expected else None,
            "checks": checks,
        }
