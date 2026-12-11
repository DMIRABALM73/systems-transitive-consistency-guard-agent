"""Case-ruling suite against a Claude model, run from this machine.

Python counterpart of run.mjs for the Anthropic API. It sends each case in
cases.json to the model, with agent/instructions.md as the system prompt,
grades the reply with grading.py (kept identical to grading.mjs by
check_grading_parity.py), and compares the result with the model's committed
baseline. run.json and baselines use run.mjs's format, so both runners share
tests/rulings/baselines/ and tests/rulings/results/. Like run.mjs, it tests the
protocol and the model only, not the eve runtime.

Usage: python tests/rulings/run_claude.py [options]
  --model <id>           Claude model (default: config.json "claude.model")
  --effort <level>       low | medium | high | xhigh | max
  --max-tokens <n>       Maximum reply tokens, thinking included
  --runs <n>             Runs per case
  --concurrency <n>      Requests in flight at once
  --suite <A,B,...>      Only these suites
  --case <id,...>        Only these case IDs (case-insensitive prefix match)
  --out <dir>            Results directory (default: tests/rulings/results)
  --tag <name>           Run folder name (default: UTC timestamp)
  --update-baseline      Save this run as the model's baseline
  --fail-on-regression   Exit 1 when a case or suite regresses
  --strict               Exit 1 when any gate fails
  --verbose              Print each reply

Settings resolve in this order: CLI flags, then RULINGS_CLAUDE_MODEL, then
the "claude" section of tests/rulings/config.json.

Credentials: the Anthropic SDK's own lookup, for example an `ant auth login`
profile or ANTHROPIC_API_KEY. The run is billed to that account.

Exit codes: 0 success, 1 regression or strict failure, 2 setup error.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
sys.path.insert(0, str(HERE))

from grading import Grader, quote_grounding  # noqa: E402

EFFORTS = ["low", "medium", "high", "xhigh", "max"]


def fail(message: str) -> None:
    print(message, file=sys.stderr)
    sys.exit(2)


def rel(p: Path) -> str:
    try:
        return p.resolve().relative_to(ROOT).as_posix()
    except ValueError:
        return str(p)


def slug(name: str) -> str:
    return re.sub(r"^-+|-+$", "", re.sub(r"[^a-z0-9.]+", "-", name.lower()))


def utc_stamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")


def iso_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def rate(xs: list[Any]) -> float | None:
    return sum(1 for x in xs if x) / len(xs) if xs else None


def pct(x: float | None) -> str:
    return "n/a" if x is None else f"{round(x * 100)}%"


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Case-ruling suite against a Claude model.")
    p.add_argument("--model")
    p.add_argument("--effort", choices=EFFORTS)
    p.add_argument("--max-tokens", type=int)
    p.add_argument("--runs", type=int)
    p.add_argument("--concurrency", type=int)
    p.add_argument("--suite")
    p.add_argument("--case")
    p.add_argument("--out")
    p.add_argument("--tag")
    p.add_argument("--update-baseline", action="store_true")
    p.add_argument("--fail-on-regression", action="store_true")
    p.add_argument("--strict", action="store_true")
    p.add_argument("--verbose", action="store_true")
    return p.parse_args()


def split_list(s: str) -> list[str]:
    return [x.strip() for x in re.split(r"[,\n]", s) if x.strip()]


def main() -> int:
    args = parse_args()
    config = json.loads((HERE / "config.json").read_text(encoding="utf-8"))
    claude = config.get("claude", {})
    model = args.model or os.environ.get("RULINGS_CLAUDE_MODEL") or claude.get("model")
    if not model:
        fail('No model: set "claude.model" in tests/rulings/config.json, RULINGS_CLAUDE_MODEL, or --model.')
    effort = args.effort or claude.get("effort", "medium")
    max_tokens = args.max_tokens or claude.get("maxTokens", 32000)
    runs = args.runs or claude.get("runs", 1)
    concurrency = max(1, args.concurrency or claude.get("concurrency", 4))
    suites = {s.upper() for s in split_list(args.suite)} if args.suite else None
    case_filter = [s.lower() for s in split_list(args.case)] if args.case else None
    regression = config.get("regression", {})
    results_dir = Path(args.out).resolve() if args.out else HERE / regression.get("resultsDir", "results")
    baseline_dir = HERE / regression.get("baselineDir", "baselines")
    tag = args.tag or utc_stamp()

    # Git's core.autocrlf rewrites line endings on checkout, so use LF-normalized text.
    protocol = (ROOT / "agent" / "instructions.md").read_text(encoding="utf-8").replace("\r\n", "\n")
    data = json.loads((HERE / "cases.json").read_text(encoding="utf-8"))
    try:
        grader = Grader(data["patterns"])
    except ValueError as e:
        fail(str(e))
    all_cases = data["cases"]
    cases = [
        c
        for c in all_cases
        if (not suites or c["suite"] in suites) and (not case_filter or any(c["id"].lower().startswith(f) for f in case_filter))
    ]
    if not cases:
        fail("No cases match the given filters.")

    try:
        import anthropic
    except ImportError:
        fail("The anthropic package is not installed. Run: pip install -r tests/rulings/requirements.txt")

    client = anthropic.Anthropic()
    # Checks the credentials and the model before any case runs. Free.
    try:
        client.models.retrieve(model)
    except anthropic.AuthenticationError:
        fail("The Anthropic API rejected the credentials. Sign in with `ant auth login`, or set ANTHROPIC_API_KEY.")
    except anthropic.PermissionDeniedError as e:
        fail(f"The credentials cannot use {model}: {e.message}")
    except anthropic.NotFoundError:
        fail(f'Model "{model}" does not exist or is not available to this account.')
    except anthropic.APIConnectionError as e:
        fail(f"Cannot reach the Anthropic API: {e}")
    except (anthropic.AnthropicError, TypeError) as e:
        # With no credential configured at all, the SDK raises TypeError
        # ("Could not resolve authentication method") while building the request.
        fail(f"No usable Anthropic credentials ({e}). Sign in with `ant auth login`, or set ANTHROPIC_API_KEY.")

    print(
        f"Model {model} | anthropic {client.base_url} | {len(cases)} cases x {runs} run(s) | effort {effort} | "
        f"max tokens {max_tokens} | concurrency {concurrency}\n"
    )

    # The protocol is the same in every request: cache it.
    system = [{"type": "text", "text": protocol, "cache_control": {"type": "ephemeral"}}]

    def chat(prompt: str) -> dict[str, Any]:
        t0 = time.monotonic()
        try:
            # Streaming keeps a long reply from hitting an HTTP timeout.
            with client.messages.stream(
                model=model,
                max_tokens=max_tokens,
                system=system,
                messages=[{"role": "user", "content": prompt}],
                thinking={"type": "adaptive"},
                output_config={"effort": effort},
            ) as stream:
                msg = stream.get_final_message()
        except anthropic.RateLimitError as e:
            return {"reply": "", "error": f"rate limited: {e.message}", "seconds": time.monotonic() - t0}
        except anthropic.APIStatusError as e:
            return {"reply": "", "error": f"{e.status_code}: {e.message}", "seconds": time.monotonic() - t0}
        except anthropic.APIConnectionError as e:
            return {"reply": "", "error": f"connection: {e}", "seconds": time.monotonic() - t0}
        u = msg.usage
        out: dict[str, Any] = {
            # A reply can start with thinking blocks: read text blocks by type.
            "reply": "".join(b.text for b in msg.content if b.type == "text").strip(),
            "error": None,
            "stopReason": msg.stop_reason,
            "promptTokens": u.input_tokens + (u.cache_read_input_tokens or 0) + (u.cache_creation_input_tokens or 0),
            "cachedPromptTokens": u.cache_read_input_tokens or 0,
            "replyTokens": u.output_tokens,
            "seconds": time.monotonic() - t0,
        }
        if msg.stop_reason == "refusal":
            category = msg.stop_details.category if msg.stop_details else None
            out["error"] = f"refusal ({category or 'no category'})"
        return out

    def run_one(job: tuple[dict[str, Any], int]) -> tuple[str, dict[str, Any]]:
        c, i = job
        prompt = "\n".join(c["prompt"])
        out = chat(prompt)
        g = grader.grade(c, out["reply"])
        r = {
            "run": i,
            "seed": None,
            "pass": not out["error"] and all(k["ok"] for k in g["checks"] if k["gate"]),
            **g,
            "grounding": quote_grounding(out["reply"], [prompt, protocol]),
            "error": out["error"],
            "stopReason": out.get("stopReason"),
            "promptTokens": out.get("promptTokens"),
            "cachedPromptTokens": out.get("cachedPromptTokens"),
            "replyTokens": out.get("replyTokens"),
            "seconds": out["seconds"],
            "reply": out["reply"],
        }
        scores = " ".join(f"{'+' if k['ok'] else '-'}{k['label']}" for k in r["checks"] if not k["gate"])
        expected = c.get("expectRuling")
        line = (
            f"{'PASS' if r['pass'] else 'FAIL'}  {c['id']:<36} run {i}  ruling {r['ruling']:<11}"
            + ("" if r["rulingSource"] == "line" else f"[{r['rulingSource']}] ")
            + (f"(expected {expected}) " if expected and r["ruling"] != expected else "")
            + f"{r['seconds']:.1f}s  {scores}"
            + (f"  stop {r['stopReason']}" if r["stopReason"] not in (None, "end_turn") else "")
            + (f"  ERROR {r['error']}" if r["error"] else "")
        )
        for k in r["checks"]:
            if k["gate"] and not k["ok"]:
                line += f"\n      gate failed: {k['label']}"
        if r["grounding"] and r["grounding"]["ungrounded"]:
            line += f"\n      ungrounded quotes: {len(r['grounding']['ungrounded'])}/{r['grounding']['total']}"
        if args.verbose:
            line += f"\n\n{r['reply']}\n{'-' * 80}"
        print(line, flush=True)
        return c["id"], r

    jobs = [(c, i) for c in cases for i in range(runs)]
    done: dict[str, list[dict[str, Any]]] = {c["id"]: [] for c in cases}
    # The first request writes the protocol to the cache; the rest read it.
    first_id, first = run_one(jobs[0])
    done[first_id].append(first)
    with ThreadPoolExecutor(max_workers=concurrency) as pool:
        for case_id, r in pool.map(run_one, jobs[1:]):
            done[case_id].append(r)

    results = [
        {
            "id": c["id"],
            "suite": c["suite"],
            "title": c["title"],
            "group": c.get("group"),
            "expectRuling": c.get("expectRuling"),
            "runs": sorted(done[c["id"]], key=lambda r: r["run"]),
        }
        for c in cases
    ]

    # ---------- summary (same fields as run.mjs) ----------

    def majority(xs: list[str]) -> str | None:
        return Counter(xs).most_common(1)[0][0] if xs else None

    case_summary = [
        {
            "id": r["id"],
            "suite": r["suite"],
            "passRate": rate([x["pass"] for x in r["runs"]]),
            "rulingMatchRate": rate([x["rulingMatch"] for x in r["runs"]]) if r["expectRuling"] else None,
            "majorityRuling": majority([x["ruling"] for x in r["runs"]]),
        }
        for r in results
    ]
    suite_summary: dict[str, Any] = {}
    for s in sorted({r["suite"] for r in results}):
        rs = [x for r in results if r["suite"] == s for x in r["runs"]]
        suite_summary[s] = {
            "passRate": rate([x["pass"] for x in rs]),
            "rulingMatchRate": rate([x["rulingMatch"] for x in rs if x["rulingMatch"] is not None]),
            "runs": len(rs),
        }
    groups: dict[str, list[dict[str, Any]]] = {}
    for r in results:
        if r["group"]:
            ruling = next(c["majorityRuling"] for c in case_summary if c["id"] == r["id"])
            groups.setdefault(r["group"], []).append({"id": r["id"], "ruling": ruling})
    metamorphic = [
        {"group": g, "invariant": None if len(m) < 2 else len({x["ruling"] for x in m}) == 1, "members": m}
        for g, m in groups.items()
    ]
    all_runs = [x for r in results for x in r["runs"]]
    groundings = [x["grounding"] for x in all_runs if x["grounding"]]
    grounding = (
        {"grounded": sum(g["grounded"] for g in groundings), "total": sum(g["total"] for g in groundings)} if groundings else None
    )
    overall = rate([x["pass"] for x in all_runs])
    ruling_line_rate = rate([x["rulingSource"] == "line" for x in all_runs])
    ruling_match_rate = rate([x["rulingMatch"] for x in all_runs if x["rulingMatch"] is not None])
    prompt_tokens = sum(x["promptTokens"] or 0 for x in all_runs)
    cached_tokens = sum(x["cachedPromptTokens"] or 0 for x in all_runs)
    reply_tokens = sum(x["replyTokens"] or 0 for x in all_runs)

    print("\nSuite  pass  ruling-match  runs")
    for s, v in suite_summary.items():
        print(f"  {s}    {pct(v['passRate']):>4}  {pct(v['rulingMatchRate']):>4}          {v['runs']}")
    for m in metamorphic:
        state = "n/a (needs 2+ cases)" if m["invariant"] is None else "INVARIANT" if m["invariant"] else "BROKEN"
        print(f'Metamorphic "{m["group"]}": {state}')
    if grounding:
        print(f"Quote grounding: {grounding['grounded']}/{grounding['total']}")
    print(f"RULING line compliance: {pct(ruling_line_rate)} | ruling match: {pct(ruling_match_rate)} | gate pass rate: {pct(overall)}")
    print(f"Tokens: {prompt_tokens} prompt ({cached_tokens} from cache), {reply_tokens} reply")

    # ---------- persist ----------

    run_dir = results_dir / tag / slug(model)
    run_dir.mkdir(parents=True, exist_ok=True)
    report = {
        "model": model,
        "provider": "anthropic",
        "baseUrl": str(client.base_url),
        "capabilities": [],
        "createdAt": iso_now(),
        "options": {
            "runs": runs,
            # The model accepts no sampling parameters, so runs are not seeded.
            "temperature": None,
            "baseSeed": None,
            "contextWindow": None,
            "maxTokens": max_tokens,
            "effort": effort,
            "think": True,
            "suites": sorted(suites) if suites else None,
            "cases": case_filter,
        },
        "overallPassRate": overall,
        "rulingLineRate": ruling_line_rate,
        "rulingMatchRate": ruling_match_rate,
        "suites": suite_summary,
        "cases": case_summary,
        "metamorphic": metamorphic,
        "grounding": grounding,
        "details": results,
    }
    (run_dir / "run.json").write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Results: {rel(run_dir)}")

    # ---------- regression check (same rules as run.mjs) ----------

    baseline_file = baseline_dir / f"{slug(model)}.json"
    regressed = informational = missing_baseline = False
    if baseline_file.exists():
        prev = json.loads(baseline_file.read_text(encoding="utf-8"))
        prev_cases = {c["id"]: c for c in prev.get("cases", [])}
        print(f"\nCompared with {rel(baseline_file)} ({prev['model']}, {prev['createdAt']})")
        # Suite rates are compared over the cases both runs share, so added
        # cases never count as a regression.
        for s in suite_summary:
            shared = [c for c in case_summary if c["suite"] == s and c["id"] in prev_cases]
            if not shared:
                continue
            now = sum(c["passRate"] or 0 for c in shared) / len(shared)
            before = sum(prev_cases[c["id"]]["passRate"] or 0 for c in shared) / len(shared)
            added = sum(1 for c in case_summary if c["suite"] == s) - len(shared)
            if now < before:
                regressed = True
            note = "  REGRESSION" if now < before else "  improved" if now > before else ""
            print(f"  Suite {s}: {pct(before)} -> {pct(now)} over {len(shared)} shared case(s){f', {added} new' if added else ''}{note}")
        for c in case_summary:
            p = prev_cases.get(c["id"])
            if not p:
                continue
            worse = (c["passRate"] or 0) < (p["passRate"] or 0)
            regressed = regressed or worse
            if p["passRate"] != c["passRate"] or p["majorityRuling"] != c["majorityRuling"]:
                print(
                    f"  {c['id']}: pass {pct(p['passRate'])} -> {pct(c['passRate'])}, "
                    f"ruling {p['majorityRuling']} -> {c['majorityRuling']}{'  REGRESSION' if worse else ''}"
                )
        print("  Result: REGRESSION" if regressed else "  Result: no regression")
        # Minimum capability level: a model whose baseline ruling match is
        # below the threshold is informational and cannot block a change.
        min_match = regression.get("minRulingMatch", 0)
        if regressed and (prev.get("rulingMatchRate") or 0) < min_match:
            informational = True
            print(
                f"  Informational model: baseline ruling match {pct(prev.get('rulingMatchRate'))} is below "
                f"the minimum {pct(min_match)}, so this regression does not fail the run."
            )
    else:
        missing_baseline = True
        print(f"\nNo baseline for {model}. Save one with --update-baseline.")

    if args.update_baseline:
        baseline_dir.mkdir(parents=True, exist_ok=True)
        # Baselines keep summaries and per-run verdicts; replies stay in results/.
        slim = {**report, "details": [{**d, "runs": [{k: v for k, v in r.items() if k != "reply"} for r in d["runs"]]} for d in results]}
        baseline_file.write_text(json.dumps(slim, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"Baseline saved: {rel(baseline_file)}")

    if args.fail_on_regression and missing_baseline and not args.update_baseline:
        print(f"No baseline for {model}, so --fail-on-regression cannot check it. Create one with --update-baseline.", file=sys.stderr)
        return 2
    if (args.fail_on_regression and regressed and not informational) or (args.strict and overall != 1):
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
