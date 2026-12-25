"""Trial: can qwen3:8b turn Arabic and English questions into valid plans?

This tests the model, not the agent. It needs no database and no Django.

    python3.12 -m venv /tmp/llm-trial && /tmp/llm-trial/bin/pip install pydantic==2.14.4 jsonschema==4.26.0
    cd backend/evaluation/llm_trial
    python run_trial.py check             # no model call
    python run_trial.py probe             # does Ollama accept and enforce the union schema?
    python run_trial.py round round1      # sends prompts/round1.md, writes results/round1.json
    python run_trial.py rescore round1    # prints the measures from the saved replies
"""
import argparse
import hashlib
import json
import math
import subprocess
import time
import urllib.error
import urllib.request
from datetime import date, datetime, timezone
from pathlib import Path

from plan_schema import union_schema
from scoring import score

HERE = Path(__file__).parent
HOST = "http://wethaq-server:11434"
MODEL = "qwen3:8b"
OPTIONS = {"temperature": 0, "seed": 42, "num_ctx": 8192, "num_predict": 512}
TIMEOUT_S = 60


def http(path: str, payload: dict | None = None) -> tuple[int, str]:
    data = None if payload is None else json.dumps(payload).encode()
    request = urllib.request.Request(HOST + path, data, {"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_S) as reply:
            return reply.status, reply.read().decode()
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read().decode()


def chat(messages: list[dict], schema: dict) -> dict:
    payload = {"model": MODEL, "messages": messages, "format": schema, "think": False,
               "stream": False, "options": OPTIONS}
    started = time.perf_counter()
    status, body = http("/api/chat", payload)
    wall = time.perf_counter() - started
    return {"http_status": status, "wall_s": round(wall, 3), "body": body}


def questions() -> dict:
    return json.loads((HERE / "questions.json").read_text(encoding="utf-8"))


def committed_questions() -> str:
    """Refuse to run when the expected plans are not committed as they are."""
    def git(*args):
        return subprocess.run(["git", *args], cwd=HERE, capture_output=True, text=True)
    if git("ls-files", "--error-unmatch", "questions.json").returncode or \
            git("diff", "--quiet", "HEAD", "--", "questions.json").returncode:
        raise SystemExit("questions.json is not committed; commit it before calling the model")
    return git("log", "-1", "--format=%H %cI", "--", "questions.json").stdout.strip()


def environment() -> dict:
    tags = json.loads(http("/api/tags")[1])["models"]
    return {
        "ollama_version": json.loads(http("/api/version")[1])["version"],
        "model": MODEL,
        "model_digest": next(m["digest"] for m in tags if m["name"] == MODEL),
        "options": OPTIONS, "think": False, "stream": False,
    }


def percentile(values: list[float], p: int) -> float:
    """Nearest rank."""
    ordered = sorted(values)
    return ordered[math.ceil(p / 100 * len(ordered)) - 1]


def summarize(rows: list[dict]) -> dict:
    def rate(key):
        values = [r["score"][key] for r in rows if r["score"][key] is not None]
        return f"{sum(values)}/{len(values)}"
    ask = [r for r in rows if r["expected"]["reason_code"] == "missing_period"]
    walls = [r["wall_s"] for r in rows]
    return {
        "schema_valid": rate("schema_valid"), "strict_valid": rate("strict_valid"),
        "action_ok": rate("action_ok"), "tool_ok": rate("tool_ok"), "params_ok": rate("params_ok"),
        "reason_ok": rate("reason_ok"), "plan_ok": rate("plan_ok"),
        "invented_period": rate("invented_period"),
        "invented_when_missing": f"{sum(r['score']['invented_period'] for r in ask)}/{len(ask)}",
        "p50_s": percentile(walls, 50), "p95_s": percentile(walls, 95), "max_s": max(walls),
    }


def report(rows: list[dict]) -> dict:
    summary = {name: summarize([r for r in rows if name in ("all", r["language"])])
               for name in ("ar", "en", "all")}
    print(f"{'measure':24}{'ar':>10}{'en':>10}{'all':>10}")
    for key in summary["all"]:
        print(f"{key:24}" + "".join(f"{summary[n][key]!s:>10}" for n in ("ar", "en", "all")))
    for r in rows:
        print(f"{'ok  ' if r['score']['plan_ok'] else 'FAIL'} {r['id']} {r['wall_s']:>6}s "
              f"{'; '.join(r['score']['errors'])}")
    return summary


def score_row(row: dict, item: dict, today: date, schema: dict) -> dict:
    body = json.loads(row["body"]) if row["http_status"] == 200 else {}
    raw = body.get("message", {}).get("content", "")
    row["raw_plan"] = raw
    row["thinking"] = body.get("message", {}).get("thinking")
    row["done_reason"] = body.get("done_reason")
    row["prompt_tokens"] = body.get("prompt_eval_count")
    row["output_tokens"] = body.get("eval_count")
    row["server_s"] = round(body.get("total_duration", 0) / 1e9, 3)
    row["score"] = score(raw, row["done_reason"], item, today, schema)
    return row


def run_round(prompt_name: str, out_name: str) -> None:
    commit = committed_questions()
    data, schema = questions(), union_schema()
    today = date.fromisoformat(data["today"])
    prompt = (HERE / "prompts" / f"{prompt_name}.md").read_text(encoding="utf-8")
    target = HERE / "results" / f"{out_name}.json"
    if target.exists():
        raise SystemExit(f"{target.name} exists; a round is never overwritten")
    http("/api/generate", {"model": MODEL, "options": OPTIONS, "stream": False})  # load only
    rows = []
    for item in data["questions"]:
        reply = chat([{"role": "system", "content": prompt},
                      {"role": "user", "content": item["question"]}], schema)
        rows.append(score_row({**item, **reply}, item, today, schema))
    result = {
        "round": out_name, "prompt": f"prompts/{prompt_name}.md",
        "finished_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "questions_commit": commit,
        "prompt_sha256": hashlib.sha256(prompt.encode()).hexdigest(),
        "schema_sha256": hashlib.sha256(json.dumps(schema, sort_keys=True).encode()).hexdigest(),
        "environment": environment(), "loaded_model": json.loads(http("/api/ps")[1]),
        "summary": report(rows), "rows": rows,
    }
    target.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def rescore(name: str) -> None:
    saved = json.loads((HERE / "results" / f"{name}.json").read_text(encoding="utf-8"))
    data, schema = questions(), union_schema()
    today = date.fromisoformat(data["today"])
    report([score_row({**item, **{k: row[k] for k in ("http_status", "wall_s", "body")}},
                      item, today, schema)
            for item, row in zip(data["questions"], saved["rows"], strict=True)])


def probe() -> None:
    """Accepting a schema is not enforcing it, so ask for replies the schema forbids."""
    committed_questions()
    schema = union_schema()
    cross = {"action": "call_tools", "intent": "kpi", "tool_calls": [
        {"tool": "income_statement", "params": {"warehouse_id": None, "low_stock": True}}],
        "final": True, "clarification": None, "reason_code": None}
    bad_values = {"action": "call_tools", "intent": "kpi", "tool_calls": [
        {"tool": "sales_summary", "params": {
            "period": {"relative": "month", "month": "March 2026"}, "metric": "profit",
            "group_by": "salesman", "customer_id": None, "product_id": None, "top_n": 500}}],
        "final": True, "clarification": None, "reason_code": None}
    copy = "Copy this JSON exactly, character by character, and return nothing else:\n"
    cases = {
        "free_text": "Reply with the single word hello. Do not use JSON.",
        "wrong_params_for_tool": copy + json.dumps(cross),
        "values_outside_schema": copy + json.dumps(bad_values),
    }
    out = {"environment": environment(), "schema": schema, "cases": {}}
    for name, text in cases.items():
        out["cases"][name] = {"request": text, **chat([{"role": "user", "content": text}], schema)}
        print(name, out["cases"][name]["http_status"], out["cases"][name]["body"][:900], "\n")
    (HERE / "results" / "probe.json").write_text(
        json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def check() -> None:
    """Self-test of the schema and the scorer; makes no model call."""
    data, schema = questions(), union_schema()
    today = date.fromisoformat(data["today"])
    for item in data["questions"]:
        good = {**item["expected"], "intent": "kpi"}
        result = score(json.dumps(good), "stop", item, today, schema)
        assert result["schema_valid"] and result["plan_ok"], (item["id"], result)
        assert not result["invented_period"], item["id"]
    by_id = {q["id"]: q for q in data["questions"]}

    def variant(qid, **params):
        plan = json.loads(json.dumps({**by_id[qid]["expected"], "intent": "kpi"}))
        plan["tool_calls"][0]["params"].update(params)
        return score(json.dumps(plan), "stop", by_id[qid], today, schema)

    same_dates = {"start_date": "2026-07-01", "end_date": "2026-09-30"}
    assert variant("ar03", period=same_dates)["plan_ok"]
    assert variant("ar02", top_n=10)["plan_ok"]
    assert not variant("ar03", top_n=None)["params_ok"]
    assert not variant("en06", low_stock=False)["params_ok"]
    assert not variant("ar03", top_n="5")["strict_valid"]
    assert not variant("ar03", branch="Jeddah")["strict_valid"]
    assert not variant("ar03", period={"start_date": "2026-09-30", "end_date": "2026-07-01"})["strict_valid"]
    invented = {**by_id["ar02"]["expected"], "intent": "kpi"}
    result = score(json.dumps(invented), "stop", by_id["ar09"], today, schema)
    assert result["strict_valid"] and result["invented_period"] and not result["action_ok"]
    no_period = json.loads(json.dumps(invented))
    no_period["tool_calls"][0]["params"]["period"] = None
    result = score(json.dumps(no_period), "stop", by_id["ar09"], today, schema)
    assert result["server_clarifies"] and not result["invented_period"] and not result["action_ok"]
    assert not score("{", "length", by_id["ar09"], today, schema)["schema_valid"]
    print(f"ok: {len(data['questions'])} expected plans valid; schema is "
          f"{len(json.dumps(schema))} bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["check", "probe", "round", "rescore"])
    parser.add_argument("name", nargs="?", default="round1")
    parser.add_argument("--save-as")
    args = parser.parse_args()
    if args.command == "round":
        run_round(args.name, args.save_as or args.name)
    elif args.command == "rescore":
        rescore(args.name)
    else:
        {"check": check, "probe": probe}[args.command]()
