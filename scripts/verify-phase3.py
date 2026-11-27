"""Verify isolated Phase 3 runs through Preview; never call booking mutations."""
import copy
import hashlib
import json
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import os
BASE = os.environ.get("CAMPUS_TEST_API", "http://127.0.0.1:18741/api")


def api(path, body=None, expected=200):
    req = Request(BASE + path, data=json.dumps(body).encode() if body is not None else None,
                  headers={"Content-Type": "application/json"})
    try:
        with urlopen(req, timeout=30) as response:
            status, result = response.status, json.load(response)
    except HTTPError as exc:
        status, result = exc.code, json.load(exc)
    assert status == expected, (path, status, result)
    return result


def digest(data):
    return hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()


def run(snapshot_id, method):
    return api("/simulation/runs", {"snapshot_id": snapshot_id, "method": method, "time_limit_seconds": 3}, 201)


def main():
    live_before = api("/demo")
    pricing_before = api("/pricing/fixture")
    fixture = api("/simulation/dataset")
    # The acceptance fixture always uses the requested default comparison policy.
    if fixture["settings"]["extra_pickup_tolerance_seconds"] != 120 or fixture["settings"]["three_hour_gap_comparison"]:
        fixture = api("/simulation/dataset/reset", {"confirm": "RESET_EXPERIMENT"})
    source = {key: copy.deepcopy(fixture[key]) for key in (
        "name", "simulated_now", "requests", "drivers", "accepted_pay", "travel_matrix", "commitments", "opportunities", "settings",
    )}
    reposition = copy.deepcopy(source)
    reposition["name"] = "Repositioning conflict regression"
    reposition["drivers"] = reposition["drivers"][:1]
    reposition["accepted_pay"] = [p for p in reposition["accepted_pay"] if p["driver_id"] == "experiment-khaled"]
    reposition["requests"][1].update(pickup_at="2026-12-13T08:00:00+03:00",
                                      pickup_window_end="2026-12-13T08:00:00+03:00", arrival_deadline="2026-12-13T09:00:00+03:00")
    conflict_snapshot = api("/simulation/snapshots", reposition, 201)
    conflict_runs = [run(conflict_snapshot["snapshot_id"], m) for m in ("baseline", "optimized")]
    assert all(r["totals"]["served_requests"] == 1 for r in conflict_runs)

    cap = copy.deepcopy(source)
    cap["name"] = "Seventh trip rejected at accepted personal cap six"
    cap["drivers"] = cap["drivers"][:1]
    cap["requests"] = cap["requests"][:1]
    cap["accepted_pay"] = [p for p in cap["accepted_pay"] if p["driver_id"] == "experiment-khaled" and p["request_id"] == "experiment-ahmed"]
    cap["commitments"] = [{
        "leg_id": f"cap-counted-{i}", "driver_id": "experiment-khaled", "origin": "ahmed", "destination": "campus",
        "pickup_at": f"2026-12-13T0{i}:00:00+03:00", "end_at": f"2026-12-13T0{i}:20:00+03:00", "status": "completed",
    } for i in range(6)]
    cap["commitments"].append(cap["commitments"][0] | {"status": "active"})
    cap["commitments"].append(cap["commitments"][0] | {"status": "hold", "expires_at": "2026-12-13T20:00:00+03:00"})
    cap_snapshot = api("/simulation/snapshots", cap, 201)
    cap_runs = [run(cap_snapshot["snapshot_id"], m) for m in ("baseline", "optimized")]
    assert all(r["totals"]["served_requests"] == 0 for r in cap_runs)
    assert all(any("daily cap" in reason for reason in r["unserved"][0]["reasons"]) for r in cap_runs)

    # Both primary methods use exactly the same immutable snapshot, including policy.
    before_input = api("/simulation/snapshots/" + fixture["snapshot_id"])
    baseline = run(fixture["snapshot_id"], "baseline")
    optimized = run(fixture["snapshot_id"], "optimized")
    assert (baseline["totals"]["pickup_distance_metres"], baseline["totals"]["pickup_duration_seconds"], baseline["totals"]["pickup_cost_fils"]) == (12000, 1440, 960)
    assert (optimized["totals"]["pickup_distance_metres"], optimized["totals"]["pickup_duration_seconds"], optimized["totals"]["pickup_cost_fils"]) == (6000, 720, 480)
    assert baseline["input_hash"] == optimized["input_hash"] == fixture["input_hash"]
    assert baseline["snapshot_id"] == optimized["snapshot_id"]
    savings = {d["driver_name"]: d["pickup_cost_fils"] - next(o["pickup_cost_fils"] for o in optimized["per_driver_impact"] if o["driver_id"] == d["driver_id"])
               for d in baseline["per_driver_impact"]}
    assert savings == {"Khaled": 80, "Omar": 400}
    assert before_input == api("/simulation/snapshots/" + fixture["snapshot_id"])
    # A reset advances only the experiment head; old snapshots and runs survive.
    new_head = api("/simulation/dataset/reset", {"confirm": "RESET_EXPERIMENT"})
    assert new_head["snapshot_id"] != fixture["snapshot_id"]
    assert before_input == api("/simulation/snapshots/" + fixture["snapshot_id"])
    assert api("/simulation/runs/" + baseline["run_id"])["totals"] == baseline["totals"]
    assert api("/simulation/runs/" + optimized["run_id"])["totals"] == optimized["totals"]
    live_after = api("/demo")
    assert digest(live_before) == digest(live_after), "Simulation changed live booking state"
    assert pricing_before == api("/pricing/fixture"), "Assignment experiment changed the illustrative pricing fixture"
    evidence = {
        "passed": True, "snapshot_id": fixture["snapshot_id"], "input_hash": fixture["input_hash"],
        "baseline_run_id": baseline["run_id"], "optimized_run_id": optimized["run_id"],
        "baseline_method": baseline["method"], "optimized_method": optimized["method"],
        "baseline_assignments": [{"driver": r["driver_name"], "student": r["student_name"]} for r in baseline["assignments"]],
        "optimized_assignments": [{"driver": r["driver_name"], "student": r["student_name"]} for r in optimized["assignments"]],
        "baseline_totals": baseline["totals"], "optimized_totals": optimized["totals"],
        "pickup_savings_fils": baseline["totals"]["pickup_cost_fils"] - optimized["totals"]["pickup_cost_fils"],
        "per_driver_savings_fils": savings, "solver_status": optimized["solver_status"],
        "repositioning_conflict": [{"run_id": r["run_id"], "served": r["totals"]["served_requests"]} for r in conflict_runs],
        "seventh_trip_rejected": [{"run_id": r["run_id"], "served": r["totals"]["served_requests"], "reasons": r["unserved"][0]["reasons"]} for r in cap_runs],
        "immutable_snapshot_unchanged": True, "history_survived_experiment_reset": True,
        "live_state_hash_before": digest(live_before), "live_state_hash_after": digest(live_after),
        "live_wallet_balance_fils": live_after["wallet_balance_fils"], "live_wallet_held_fils": live_after["wallet_held_fils"],
        "illustrative_pricing_unchanged": True,
    }
    Path(".local").mkdir(exist_ok=True)
    Path(".local/phase3-acceptance.json").write_text(json.dumps(evidence, indent=2))
    print(json.dumps(evidence, indent=2))


if __name__ == "__main__":
    main()
