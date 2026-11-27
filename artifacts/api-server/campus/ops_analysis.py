"""Persisted comparisons. Solvers can propose; only the approval route can book."""
import sys
import os
import subprocess
from pathlib import Path
from time import time
from uuid import uuid4

from fastapi import HTTPException
from psycopg.types.json import Jsonb

from . import finance
from .database import connect
from .ops_models import Analysis
from .ops_workspace import book_rows, ensure_workspace, revise, verify_assignments, workspace_row
from .sim_engine import sec
from .sim_models import RunInput
from .sim_store import execute_run, load_snapshot

VERSIONS = ("snapshot_id", "snapshot_version", "settings_version", "travel_matrix_version", "input_hash")
TOOLS = ("get_operational_snapshot", "evaluate_current_plan", "simulate_plan", "evaluate_economics",
         "compare_scenarios", "save_recommendation")
LIMIT_SECONDS = 60
MAX_CALLS = 12
MAX_SCENARIOS = 3


def write_analysis(conn, analysis):
    conn.execute("UPDATE campus_ops_analyses SET payload=%s WHERE analysis_id=%s",
                 (Jsonb(analysis), analysis["analysis_id"]))


def read_analysis(conn, aid, lock=False):
    read = conn.locked if lock else conn.execute
    row = read("SELECT payload,started_at FROM campus_ops_analyses WHERE analysis_id=%s", (aid,)).fetchone()
    if not row:
        raise HTTPException(404, "Analysis not found")
    return row


def expire_job(conn, analysis, started):
    if analysis["status"] == "running" and time() >= started + LIMIT_SECONDS:
        analysis.update(status="failed", error="The analysis exceeded its 60-second budget or its worker stopped. Run comparison again.")
        write_analysis(conn, analysis)
    return analysis


def get_analysis(aid):
    with connect() as conn:
        a, started = read_analysis(conn, aid)
    if a["status"] == "running" and time() >= started + LIMIT_SECONDS:
        with connect(write=True) as conn:
            a, started = read_analysis(conn, aid, lock=True)
            expire_job(conn, a, started)
    return a


def start_job(dataset_id, direct_only=False):
    ensure_workspace(dataset_id)
    with connect(write=True) as conn:
        snap, _ = workspace_row(conn, dataset_id, lock=True)
        row = conn.execute("SELECT analysis_id FROM campus_ops_analyses WHERE dataset_id=%s ORDER BY started_at DESC LIMIT 1",
                           (dataset_id,)).fetchone()
        if row:
            old, started = read_analysis(conn, row[0], lock=True)
            if expire_job(conn, old, started)["status"] == "running":
                if old["snapshot_id"] == snap["snapshot_id"]:
                    return old, False
                raise HTTPException(409, "A comparison is finishing for the previous revision. Retry shortly.")
        if not snap["requests"]:
            raise HTTPException(409, "All fixture requests have been booked. Reset this fixture to replay.")
        a = Analysis(analysis_id=f"analysis-{uuid4()}", dataset_id=dataset_id, status="running", note="Direct simulation selected" if direct_only else "",
                     **{k: snap[k] for k in VERSIONS}).model_dump()
        conn.execute("INSERT INTO campus_ops_analyses(analysis_id,dataset_id,snapshot_id,started_at,payload) VALUES (%s,%s,%s,%s,%s)",
                     (a["analysis_id"], dataset_id, snap["snapshot_id"], time(), Jsonb(a)))
    return a, True


def supervise(aid):
    with connect() as conn:
        _, started = read_analysis(conn, aid)
    api_dir = str(Path(__file__).resolve().parent.parent)
    env = dict(os.environ, PYTHONPATH=os.pathsep.join(filter(None, [api_dir, os.getenv("PYTHONPATH")])))
    try:
        subprocess.run([sys.executable, "-m", "campus.ops_worker", aid], check=True, env=env,
                       timeout=max(0.05, started + LIMIT_SECONDS - time()))
        return
    except (OSError, subprocess.SubprocessError):
        with connect(write=True) as conn:
            a, _ = read_analysis(conn, aid, lock=True)
            if a["status"] == "running":
                a.update(status="failed", error="The analysis worker stopped or timed out. Run again in direct mode.")
                write_analysis(conn, a)


def metric(snap, run):
    requests = {r["id"]: r for r in snap["requests"]}
    t, rows = run["totals"], run["assignments"]
    return {
        "requested": len(requests), "served": len(rows), "unserved": t["unserved_requests"],
        "on_time": sum(sec(r["end_at"]) <= sec(requests[r["request_id"]]["arrival_deadline"]) for r in rows),
        "preferred_eligible_legs": sum(bool(requests[r["request_id"]]["preferred_driver_id"]) for r in rows),
        "preferred_matches": sum(r["continuity_preferred"] for r in rows),
        "pickup_metres": t["pickup_distance_metres"], "pickup_seconds": t["pickup_duration_seconds"],
        "pickup_cost_fils": t["pickup_cost_fils"], "driver_contribution_fils": t["driver_contribution_fils"],
        "platform_contribution_fils": t["platform_contribution_before_ai_fils"],
    }


def compare(snap, baseline, optimized):
    for run in (baseline, optimized):
        if any(run[k] != snap[k] for k in VERSIONS):
            raise HTTPException(409, "Runs must share all frozen inputs and versions")
        verify_assignments(snap, run["assignments"])
        requested = {r["id"] for r in snap["requests"]}
        served = {r["request_id"] for r in run["assignments"]}
        unserved = {r["request_id"] for r in run["unserved"]}
        if served & unserved or served | unserved != requested:
            raise HTTPException(409, "Demand reconciliation failed")
    b, o = metric(snap, baseline), metric(snap, optimized)
    def rank(m):
        return (m["served"], -m["pickup_seconds"], -m["pickup_cost_fils"], m["preferred_matches"])
    selected = optimized if rank(o) >= rank(b) else baseline
    saving = b["pickup_cost_fils"] - o["pickup_cost_fils"]
    summary = (f"Baseline serves {b['served']}/{b['requested']} with {b['pickup_metres']/1000:g} km of pickup. "
               f"The alternative serves {o['served']}/{o['requested']} with {o['pickup_metres']/1000:g} km. "
               f"Pickup cost changes from {b['pickup_cost_fils']} to {o['pickup_cost_fils']} fils.")
    return dict(baseline=b, optimized=o, selected_run_id=selected["run_id"], pickup_saving_fils=saving, explanation=summary)


def make_recommendation(a):
    if not a["comparison"] or not max(a["comparison"][key]["served"] for key in ("baseline", "optimized")):
        raise HTTPException(409, "There is no feasible assignment to recommend")
    return {"id": f"recommendation-{uuid4()}", "run_id": a["comparison"]["selected_run_id"],
            "status": "pending", "booked_count": 0, "held_fils": 0}


def save_pending(aid):
    with connect(write=True) as conn:
        a, _ = read_analysis(conn, aid, lock=True)
        if a["status"] != "completed":
            raise HTTPException(409, "Complete the comparison first")
        if not a["recommendation"]:
            a["recommendation"] = make_recommendation(a)
            if len(a["trace"]) >= MAX_CALLS:
                raise HTTPException(409, "Tool-call budget exhausted. Start a direct comparison.")
            a["trace"].append({"name": "save_recommendation", "outcome": "Saved for human review"})
            write_analysis(conn, a)
    return a


def approve(aid):
    # The dataset row always precedes the analysis row in the lock order.
    lookup = get_analysis(aid)
    with connect(write=True) as conn:
        snap, books = workspace_row(conn, lookup["dataset_id"], lock=True)
        a, _ = read_analysis(conn, aid, lock=True)
        rec = a["recommendation"]
        if a["status"] != "completed" or not rec:
            raise HTTPException(409, "Save a completed recommendation before approving")
        if rec["status"] == "approved":
            return a
        if any(snap[k] != a[k] for k in VERSIONS):
            raise HTTPException(409, "Stale recommendation. Current availability, commitments or revision changed. Run a new comparison.")
        row = conn.execute("SELECT metadata FROM campus_sim_runs WHERE run_id=%s", (rec["run_id"],)).fetchone()
        if not row or row[0]["analysis_id"] != aid or any(row[0][k] != snap[k] for k in VERSIONS):
            raise HTTPException(409, "The saved run does not belong to this analysis and snapshot")
        rows = [r[0] for r in conn.execute("SELECT payload FROM campus_sim_assignments WHERE run_id=%s ORDER BY request_id", (rec["run_id"],))]
        if not rows:
            raise HTTPException(409, "The selected run has no feasible legs")
        book_rows(snap, books, rows)
        rec.update(status="approved", booked_count=len(rows), held_fils=sum(r["price"]["fare_fils"] for r in rows))
        books["last_approval"] = aid
        revise(conn, snap, books)
        write_analysis(conn, a)
    return a


class Analyst:
    def __init__(self, aid):
        with connect() as conn:
            self.a, started = read_analysis(conn, aid)
        self.deadline = started + LIMIT_SECONDS
        self.snap = None
        self.runs = {}
        self.scenarios = 0

    def persist(self):
        with connect(write=True) as conn:
            current, started = read_analysis(conn, self.a["analysis_id"], lock=True)
            if current["status"] != "running" or time() >= started + LIMIT_SECONDS:
                raise TimeoutError("Analysis budget expired")
            write_analysis(conn, self.a)

    def invoke(self, name):
        if name not in TOOLS:
            raise ValueError("Unknown analytical tool")
        if len(self.a["trace"]) >= MAX_CALLS or time() >= self.deadline:
            raise TimeoutError("Analytical tool budget exhausted")
        item = {"name": name, "outcome": "Started"}
        self.a["trace"].append(item)
        self.persist()
        try:
            result = self._run_tool(name)
        except (ValueError, HTTPException) as exc:
            item["outcome"] = str(getattr(exc, "detail", exc))
            self.persist()
            return {"error": item["outcome"]}
        item["outcome"] = result.get("run_id", result.get("status", "Completed"))
        self.persist()
        return result

    def _run_tool(self, name):
        a = self.a
        if name == "get_operational_snapshot":
            self.snap = load_snapshot(a["snapshot_id"])
            return {"snapshot_id": a["snapshot_id"], "requested": len(self.snap["requests"]), "drivers": len(self.snap["drivers"])}
        if self.snap is None:
            raise ValueError("Get the frozen snapshot first")
        if name in {"evaluate_current_plan", "simulate_plan"}:
            key = "baseline" if name == "evaluate_current_plan" else "optimized"
            if key not in self.runs:
                if self.scenarios >= MAX_SCENARIOS:
                    raise ValueError("Scenario limit reached")
                self.scenarios += 1
                run = execute_run(RunInput(snapshot_id=a["snapshot_id"], method=key, time_limit_seconds=6), a["analysis_id"])
                self.runs[key] = run
                a[key + "_id"] = run["run_id"]
            run = self.runs[key]
            return {"run_id": run["run_id"], "method": run["method"], "solver_status": run["solver_status"], **run["totals"]}
        if name == "evaluate_economics":
            a["pricing"] = finance.pricing_summary()
            return a["pricing"]
        if name == "compare_scenarios":
            if len(self.runs) != 2:
                raise ValueError("Run baseline and alternative first")
            a["comparison"] = compare(self.snap, self.runs["baseline"], self.runs["optimized"])
            return a["comparison"]
        if not a["pricing"]:
            raise ValueError("Evaluate economics before saving")
        a["recommendation"] = a["recommendation"] or make_recommendation(a)
        return {"status": "Pending operator approval", "id": a["recommendation"]["id"]}

    def direct(self):
        for name, ready in zip(TOOLS, (self.snap, self.runs.get("baseline"), self.runs.get("optimized"), self.a["pricing"], self.a["comparison"])):
            if ready is None:
                result = self.invoke(name)
                if "error" in result:
                    raise ValueError(result["error"])
