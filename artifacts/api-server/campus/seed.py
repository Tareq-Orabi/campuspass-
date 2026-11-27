from datetime import datetime, timedelta
from uuid import uuid4
from zoneinfo import ZoneInfo

AMMAN = ZoneInfo("Asia/Amman")
DEMO_KEY = "campus-pass-phase1"
STUDENT_ID = "student-demo-001"
CAMPUS = "Al-Ahliyya Amman University"


def new_id(prefix):
    return f"{prefix}-{uuid4()}"


def trip_pair(plan, day, seeded=False):
    result = []
    for direction, pickup, deadline in [
        ("outbound", plan["pickup_time"], plan["arrival_time"]),
        ("return", plan["return_time"], plan["return_arrival_time"]),
    ]:
        if direction not in plan.get("directions", ("outbound", "return")):
            continue
        start = datetime.fromisoformat(f"{day}T{pickup}:00").replace(tzinfo=AMMAN)
        end = start + timedelta(minutes=plan["flex_minutes"] if plan["mode"] == "flex" else 0)
        arrival = datetime.fromisoformat(f"{day}T{deadline}:00").replace(tzinfo=AMMAN)
        result.append({
            "id": f"trip-demo-{direction}-001" if seeded else new_id("trip"),
            "plan_id": plan["id"], "student_id": STUDENT_ID,
            "direction": direction,
            "origin": plan["home"] if direction == "outbound" else CAMPUS,
            "destination": CAMPUS if direction == "outbound" else plan["home"],
            "service_day": day, "pickup_at": start.isoformat(),
            "pickup_window_end": end.isoformat(), "arrival_deadline": arrival.isoformat(),
            "mode": plan["mode"], "status": "requested", "fare_fils": 4700,
            "distance_metres": 18400, "duration_seconds": 2100,
            "preferred_driver_id": "driver-demo-001" if plan["prefer_familiar_driver"] else "",
            "driver_id": None, "offer_id": None,
        })
    return result


def initial_state():
    plan = {
        "id": "plan-demo-001", "student_id": STUDENT_ID,
        "home": "Khalda, Amman", "mode": "standard",
        "service_days": [6, 0, 1, 2, 3], "pickup_time": "07:40",
        "arrival_time": "08:30", "return_time": "15:00",
        "return_arrival_time": "16:00", "flex_minutes": 15,
        "flex_accepted": False, "prefer_familiar_driver": True,
    }
    return {
        "snapshot_id": new_id("snapshot"), "snapshot_version": 1,
        "settings_version": 1, "travel_matrix_version": 1,
        "clock_now": "2026-11-28T17:00:00+03:00", "timezone": "Asia/Amman",
        "simulated": True,
        "student": {"id": STUDENT_ID, "name": "Lina", "university": CAMPUS, "home": plan["home"]},
        "wallet_balance_fils": 60000,
        "wallet_entries": [{
            "id": "wallet-entry-demo-001", "student_id": STUDENT_ID,
            "amount_fils": 60000, "kind": "demo_funding",
            "created_at": "2026-11-28T16:00:00+03:00", "trip_id": None,
        }],
        "trips": trip_pair(plan, "2026-11-29", seeded=True),
        "drivers": [
            {"id": "driver-demo-001", "name": "Ahmad", "vehicle": "Toyota Prius · White", "plate": "DEMO 01", "familiar": True, "status": "available", "rating": 4.9},
            {"id": "driver-demo-002", "name": "Omar", "vehicle": "Hyundai Ioniq · Silver", "plate": "DEMO 02", "familiar": False, "status": "available", "rating": 4.8},
        ],
        "plans": [plan],
    }
