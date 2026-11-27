"""Mutable fixture bookings and consent live here. Solver inputs remain immutable."""
from collections import Counter
from copy import deepcopy

from fastapi import HTTPException
from psycopg.types.json import Jsonb

from . import booking, finance
from .campus_week import WEEK_ID, week_fixture
from .database import connect
from .seed import new_id
from .sim_engine import Context, sec, day
from .sim_fixture import micro_fixture
from .sim_models import SimulationInput
from .sim_store import build_snapshot, insert_snapshot


def seed_source(dataset_id):
    if dataset_id == WEEK_ID:
        return week_fixture()
    from datetime import timedelta
    source = micro_fixture()
    source.simulated_now = (source.simulated_now - timedelta(days=1)).replace(hour=17, minute=0)
    return source


def new_books(source):
    accounts = {}
    for r in source["requests"]:
        name = r["student_name"]
        if name not in accounts:
            accounts[name] = {
                "student": {"id": name}, "wallet_entries": [{"id": new_id("funding"), "student_id": name,
                "kind": "demo_funding", "amount_fils": 60000, "trip_id": None, "created_at": source["simulated_now"]}],
                "holds": [], "events": [], "driver_payouts": [], "trips": [], "offers": [],
            }
    return {"accounts": accounts, "consented_fares": {r["id"]: r["fare_fils"] for r in source["requests"]}}


def workspace_row(conn, dataset_id, lock=False):
    query = conn.locked if lock else conn.execute
    row = query("SELECT snapshot_id,payload FROM campus_ops_workspaces WHERE dataset_id=%s", (dataset_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Demo dataset has not been initialized")
    snap = conn.execute("SELECT payload FROM campus_sim_snapshots WHERE snapshot_id=%s", (row[0],)).fetchone()[0]
    return snap, row[1]


def ensure_workspace(dataset_id, reset=False):
    if not reset:
        with connect() as conn:
            if conn.execute("SELECT 1 FROM campus_ops_workspaces WHERE dataset_id=%s", (dataset_id,)).fetchone():
                return
    with connect(write=True) as conn:
        conn.namespace_lock(715040)
        row = conn.locked("SELECT snapshot_id FROM campus_ops_workspaces WHERE dataset_id=%s", (dataset_id,)).fetchone()
        if row and not reset:
            return
        version = 1
        if row:
            version += conn.execute("SELECT snapshot_version FROM campus_sim_snapshots WHERE snapshot_id=%s", (row[0],)).fetchone()[0]
        snapshot = build_snapshot(seed_source(dataset_id), dataset_id, version)
        insert_snapshot(conn, snapshot)
        conn.execute("INSERT INTO campus_ops_workspaces(dataset_id,snapshot_id,payload) VALUES (%s,%s,%s) "
                     "ON CONFLICT(dataset_id) DO UPDATE SET snapshot_id=excluded.snapshot_id,payload=excluded.payload",
                     (dataset_id, snapshot["snapshot_id"], Jsonb(new_books(snapshot))))


def view(dataset_id):
    ensure_workspace(dataset_id)
    with connect() as conn:
        s, books = workspace_row(conn, dataset_id)
        row = conn.execute("SELECT analysis_id FROM campus_ops_analyses WHERE dataset_id=%s AND snapshot_id=%s "
                           "ORDER BY started_at DESC LIMIT 1", (dataset_id, s["snapshot_id"])).fetchone()
    drivers = {d["id"]: d for d in s["drivers"]}
    booked, held, available = [], 0, 0
    for name, account in books["accounts"].items():
        holds = {h["trip_id"]: h["amount_fils"] for h in account["holds"] if h["status"] == "open"}
        held += sum(holds.values())
        available += sum(e["amount_fils"] for e in account["wallet_entries"]) - sum(holds.values())
        for trip, offer in zip(account["trips"], account["offers"], strict=True):
            booked.append({"trip_id": trip["id"], "student": name, "driver_name": drivers[trip["driver_id"]]["name"],
                           "fare_fils": trip["fare_fils"], "payout_fils": offer["price"]["payout_fils"],
                           "pickup_at": trip["pickup_at"], "status": trip["status"]})
    return {"dataset_id": dataset_id, "name": s["name"], "snapshot_id": s["snapshot_id"],
            "snapshot_version": s["snapshot_version"], "requested": len(s["requests"]), "booked": booked,
            "held_fils": held, "available_credit_fils": available, "latest_analysis_id": row[0] if row else books.get("last_approval"),
            "drivers": [dict(id=d["id"], name=d["name"], available=d["status"] == "available") for d in drivers.values()]}


def revise(conn, snap, books):
    source = SimulationInput.model_validate({k: snap[k] for k in SimulationInput.model_fields})
    revised = build_snapshot(source, snap["dataset_id"], snap["snapshot_version"] + 1)
    revised["settings_version"] = snap["settings_version"]
    revised["travel_matrix_version"] = snap["travel_matrix_version"]
    insert_snapshot(conn, revised)
    conn.execute("UPDATE campus_ops_workspaces SET snapshot_id=%s,payload=%s WHERE dataset_id=%s",
                 (revised["snapshot_id"], Jsonb(books), snap["dataset_id"]))


def change_availability(dataset_id, driver_id, body):
    ensure_workspace(dataset_id)
    with connect(write=True) as conn:
        snap, books = workspace_row(conn, dataset_id, lock=True)
        if body.snapshot_id != snap["snapshot_id"]:
            raise HTTPException(409, "Driver availability changed in another session. Refresh this dataset.")
        driver = next((d for d in snap["drivers"] if d["id"] == driver_id), None)
        if not driver:
            raise HTTPException(404, "Driver not found in this dataset")
        status = "available" if body.available else "unavailable"
        if driver["status"] != status:
            if any(c["driver_id"] == driver_id for c in snap["commitments"]):
                raise HTTPException(409, "This driver has confirmed fixture bookings. Reset the fixture to replay.")
            driver["status"] = status
            revise(conn, snap, books)
    return view(dataset_id)


def verify_assignments(snap, rows):
    """Independently replay the saved route chronologically, including existing commitments."""
    ctx = Context(snap)
    routes = deepcopy(ctx.fixed)
    seen = set()
    for a in rows:
        rid, did = a["request_id"], a["driver_id"]
        if rid in seen or rid not in ctx.request_by_id or did not in ctx.driver_by_id:
            raise HTTPException(409, "Duplicate or missing trip/driver in the saved result")
        seen.add(rid)
        r = ctx.request_by_id[rid]
        routes[did].append({"id": rid, "origin": r["origin"], "destination": r["destination"],
                            "start": sec(a["pickup_at"]), "end": sec(a["end_at"]), "row": a})
    for driver in ctx.drivers:
        did = driver["id"]
        prev = ctx.starts[did]
        counts = Counter()
        for node in sorted(routes[did], key=lambda n: (n["start"], n["id"])):
            edge = ctx.edge(prev["destination"], node["origin"])
            if edge is None or prev["end"] + edge["seconds"] + ctx.buffer > node["start"] or node["end"] > sec(driver["available_until"]):
                raise HTTPException(409, "Availability, repositioning or dispatch buffer has changed")
            if ctx.settings["three_hour_gap_comparison"] and prev["id"] and prev["end"] + 10800 > node["start"]:
                raise HTTPException(409, "Three-hour comparison policy would be violated")
            if "row" in node:
                a, r = node["row"], ctx.request_by_id[node["id"]]
                if not sec(r["pickup_at"]) <= node["start"] <= sec(r["pickup_window_end"]) or node["end"] != node["start"] + r["duration_seconds"] or node["end"] > sec(r["arrival_deadline"]):
                    raise HTTPException(409, "Saved assignment violates pickup window or deadline")
                error = ctx.eligible(driver, r, edge)
                service_day = day(a["pickup_at"])
                counts[service_day] += 1
                if error or counts[service_day] + ctx.existing_count(did, service_day) > driver["personal_daily_cap"]:
                    raise HTTPException(409, error or "Driver daily cap reached")
                if ctx.breakdown(r, edge) != a["price"] or edge["seconds"] != a["pickup_duration_seconds"] or edge["metres"] != a["pickup_distance_metres"]:
                    raise HTTPException(409, "Saved price or pickup no longer matches the route")
            prev = node
    return ctx


def book_rows(snap, books, rows):
    ctx = verify_assignments(snap, rows)
    new_commitments = []
    for a in sorted(rows, key=lambda v: (v["pickup_at"], v["request_id"])):
        rid = a["request_id"]
        r = ctx.request_by_id[rid]
        account = books["accounts"][r["student_name"]]
        if books["consented_fares"].get(rid) != a["price"]["fare_fils"]:
            raise HTTPException(409, "Student fare consent is missing or has changed")
        # Each student owns a real, separate simulated wallet. Entire batch is under one dataset lock.
        state = account | {"drivers": [dict(d) for d in snap["drivers"]], "clock_now": snap["simulated_now"],
                           "settings": snap["settings"] | {"travel_to_pickup_seconds": a["pickup_duration_seconds"]}}
        trip = {"id": rid, "service_day": a["service_day"], "pickup_at": a["pickup_at"],
                "pickup_window_end": a["pickup_at"], "arrival_deadline": r["arrival_deadline"], "duration_seconds": r["duration_seconds"],
                "driver_id": None, "status": "offered", "withdrawn_driver_ids": [], "fare_fils": r["fare_fils"]}
        trip.update(booking.windows(trip, state["settings"]))
        # Both exact consents were seeded separately and checked above. Approval never creates consent.
        offer = {"id": new_id("offer"), "trip_id": rid, "proposed_driver_id": a["driver_id"], "price": a["price"],
                 "status": "offered", "student_accepted_at": state["clock_now"], "driver_accepted_at": state["clock_now"]}
        trip["offer_id"] = offer["id"]
        state["trips"].append(trip)
        state["offers"].append(offer)
        finance.hold(state, trip, trip["fare_fils"])
        booking.activate(state, trip, offer)
        new_commitments.append({"leg_id": rid, "driver_id": a["driver_id"], "origin": r["origin"],
                                "destination": r["destination"], "pickup_at": a["pickup_at"], "end_at": a["end_at"], "status": "active"})
    snap["commitments"].extend(new_commitments)
    booked = {c["leg_id"] for c in new_commitments}
    snap["requests"] = [r for r in snap["requests"] if r["id"] not in booked]
    snap["accepted_pay"] = [p for p in snap["accepted_pay"] if p["request_id"] not in booked]
