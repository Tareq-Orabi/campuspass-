"""Append-only input/run persistence, separate from live bookings and finance.

Only the fixture HEAD pointer changes. Reset never edits a previous snapshot,
run or assignment row, and never reads/writes campus_demo_state.
"""
import hashlib
import json
from uuid import uuid4
from fastapi import HTTPException
from psycopg.types.json import Jsonb
from .store import connect
from .sim_fixture import DATASET_ID, micro_fixture
from .sim_models import ExperimentReset, RunInput, SimulationInput, SimulationSnapshot, SimulationRun
from .sim_engine import compute, summarize


def canonical_hash(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def build_snapshot(body, dataset_id, version):
    payload = body.model_dump(mode="json")
    payload.update({
        "snapshot_id": f"simulation-snapshot-{uuid4()}", "snapshot_version": version,
        "settings_version": version, "travel_matrix_version": 1, "dataset_id": dataset_id,
        "input_hash": canonical_hash(payload), "immutable": True, "simulated": True,
    })
    return SimulationSnapshot.model_validate(payload).model_dump(mode="json")


def insert_snapshot(conn, snapshot):
    conn.execute(
        "INSERT INTO campus_sim_snapshots (snapshot_id,dataset_id,snapshot_version,payload) VALUES (%s,%s,%s,%s)",
        (snapshot["snapshot_id"], snapshot["dataset_id"], snapshot["snapshot_version"], Jsonb(snapshot)),
    )


def get_dataset():
    with connect() as conn:
        row = conn.execute(
            "SELECT s.payload FROM campus_sim_datasets d JOIN campus_sim_snapshots s USING(snapshot_id) WHERE d.dataset_id=%s",
            (DATASET_ID,),
        ).fetchone()
        if row:
            return row[0]
    return reset_fixture(ExperimentReset(confirm="RESET_EXPERIMENT"), initialize_only=True)


def reset_fixture(body, initialize_only=False):
    with connect(write=True) as conn:
        # Lock the namespace even when its head is not present yet.
        conn.namespace_lock(715033)
        row = conn.locked("SELECT revision,snapshot_id FROM campus_sim_datasets WHERE dataset_id=%s", (DATASET_ID,)).fetchone()
        if row and initialize_only:
            return conn.execute("SELECT payload FROM campus_sim_snapshots WHERE snapshot_id=%s", (row[1],)).fetchone()[0]
        version = row[0] + 1 if row else 1
        fixture = micro_fixture(body.extra_pickup_tolerance_seconds, body.three_hour_gap_comparison)
        snapshot = build_snapshot(fixture, DATASET_ID, version)
        insert_snapshot(conn, snapshot)
        conn.execute(
            "INSERT INTO campus_sim_datasets(dataset_id,snapshot_id,revision) VALUES (%s,%s,%s) "
            "ON CONFLICT(dataset_id) DO UPDATE SET snapshot_id=excluded.snapshot_id,revision=excluded.revision",
            (DATASET_ID, snapshot["snapshot_id"], version),
        )
    return snapshot


def save_snapshot(body: SimulationInput):
    snapshot = build_snapshot(body, f"custom-experiment-{uuid4()}", 1)
    with connect(write=True) as conn:
        insert_snapshot(conn, snapshot)
    return snapshot


def load_snapshot(snapshot_id):
    with connect() as conn:
        row = conn.execute("SELECT payload FROM campus_sim_snapshots WHERE snapshot_id=%s", (snapshot_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Immutable simulation snapshot not found")
    result = row[0]
    source = SimulationInput.model_validate({k: result[k] for k in SimulationInput.model_fields}).model_dump(mode="json")
    if canonical_hash(source) != result["input_hash"]:
        raise HTTPException(409, "Simulation input hash mismatch")
    return result


def execute_run(body: RunInput, analysis_id=None):
    snapshot = load_snapshot(body.snapshot_id)
    # Pure compute operates on its own deep copy. This module does not invoke
    # booking actions, edit_state, hold, settle, refund or driver-commitment writes.
    try:
        calculated = compute(snapshot, body.method, body.time_limit_seconds)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    rows = calculated.pop("assignments")
    metadata = {
        **calculated, "run_id": f"run-{uuid4()}", "analysis_id": analysis_id or f"analysis-{uuid4()}",
        "time_limit_seconds": body.time_limit_seconds,
        **{k: snapshot[k] for k in ("snapshot_id", "snapshot_version", "settings_version", "travel_matrix_version", "input_hash")},
        "simulated": True, "live_bookings_unchanged": True,
    }
    with connect(write=True) as conn:
        conn.execute("INSERT INTO campus_sim_runs(run_id,snapshot_id,metadata) VALUES (%s,%s,%s)",
                     (metadata["run_id"], snapshot["snapshot_id"], Jsonb(metadata)))
        for item in rows:
            conn.execute("INSERT INTO campus_sim_assignments(run_id,request_id,payload) VALUES (%s,%s,%s)",
                         (metadata["run_id"], item["request_id"], Jsonb(item)))
    return load_run(metadata["run_id"])


def run_from_rows(metadata, snapshot, rows):
    totals, impact = summarize(snapshot, rows, metadata["unserved"])
    return SimulationRun.model_validate(metadata | {"assignments": rows, "totals": totals, "per_driver_impact": impact}).model_dump(mode="json")


def load_run(run_id):
    with connect() as conn:
        row = conn.execute(
            "SELECT r.metadata,s.payload FROM campus_sim_runs r JOIN campus_sim_snapshots s USING(snapshot_id) WHERE r.run_id=%s",
            (run_id,),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Simulation run not found")
        rows = [r[0] for r in conn.execute("SELECT payload FROM campus_sim_assignments WHERE run_id=%s ORDER BY request_id", (run_id,))]
    return run_from_rows(row[0], row[1], rows)


def list_runs():
    # Bound work and fetch rows in bulk, not one connection per assignment.
    with connect() as conn:
        runs = conn.execute(
            "SELECT r.run_id,r.metadata,s.payload FROM campus_sim_runs r JOIN campus_sim_snapshots s USING(snapshot_id) ORDER BY r.created_at DESC,r.run_id DESC LIMIT 30"
        ).fetchall()
        ids = [row[0] for row in runs]
        slots = ",".join(["%s"] * len(ids))
        assignments = conn.execute(f"SELECT run_id,payload FROM campus_sim_assignments WHERE run_id IN ({slots}) ORDER BY request_id", ids).fetchall() if ids else []
    grouped = {run_id: [] for run_id in ids}
    for run_id, assignment in assignments:
        grouped[run_id].append(assignment)
    return [run_from_rows(metadata, snapshot, grouped[run_id]) for run_id, metadata, snapshot in runs]
