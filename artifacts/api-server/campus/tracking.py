"""Road directions and short-lived, trip-scoped captain positions."""

from datetime import datetime
from functools import lru_cache
import json
import math
import os
from pathlib import Path
import ssl
from threading import Lock
import time
from urllib.error import URLError
from urllib.request import Request, urlopen

from certifi import where as bundled_ca
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import Field

from .auth import Strict, verified_user
from .campus_location import JUDGES_CAMPUS, JUDGES_PICKUP
from .database import connect
from .live import KEY, project

router = APIRouter(prefix="/api/v3/runs", tags=["Trip tracking"])
POSITION_TTL = 75
PREVIEW_ROUTER = "https://routing.openstreetmap.de/routed-car"
_PREVIEW_LOCK = Lock()
_preview_request_at = 0.0


class Position(Strict):
    lat: float = Field(ge=31.5, le=32.5, allow_inf_nan=False)
    lng: float = Field(ge=35.4, le=36.4, allow_inf_nan=False)
    accuracy: float = Field(ge=0, le=200, allow_inf_nan=False)
    capturedAt: float = Field(gt=0, allow_inf_nan=False)


def coordinates(stop):
    pin = stop.get("location") or {}
    lat, lng = pin.get("lat"), pin.get("lng")
    if isinstance(lat, (float, int)) and isinstance(lng, (float, int)):
        if math.isfinite(lat) and math.isfinite(lng):
            return round(lng, 5), round(lat, 5)
    return None


def get_run(conn, run_id, user, *, write=False):
    if write:
        conn.namespace_lock(715043)
    fetch = conn.locked if write else conn.execute
    row = fetch("SELECT payload FROM campus_live_state WHERE key=%s", (KEY,)).fetchone()
    state = row[0] if row else {}
    run = next((item for item in state.get("runs", []) if item["id"] == run_id), None)
    own_seat = next(
        (seat for seat in (run or {}).get("seats", []) if seat["studentId"] == user["id"]),
        None,
    )
    if not run or (
        user["role"] == "student" and not own_seat
        or user["role"] == "driver" and run["driverId"] != user["id"]
    ):
        raise HTTPException(404, "Journey not found.")
    return state, run, own_seat


def active_stops(run):
    active = {s["id"] for s in run["seats"] if s["status"] not in {"cancelled", "unfulfilled"}}
    return [stop for stop in run["stops"] if not stop.get("seatId") or stop["seatId"] in active]


def sample_route_key(run):
    if os.getenv("CAMPUS_MODE") != "prototype" or run["driverId"] != "prototype_driver":
        return None
    points = tuple(coordinates(stop) for stop in active_stops(run))
    pickup = coordinates({'location': JUDGES_PICKUP})
    campus = coordinates({'location': JUDGES_CAMPUS})
    if points == (pickup, campus):
        return 'outbound'
    if points == (campus, pickup):
        return 'return'
    return None


def routing_base():
    return os.getenv("CAMPUS_OSRM_URL", "").rstrip("/")


@lru_cache(maxsize=1)
def demo_road_routes():
    # Recorded OSRM directions on OpenStreetMap roads for the judges' route.
    return json.loads(Path(__file__).with_name("demo_road_routes.json").read_text())


@lru_cache(maxsize=1)
def routing_tls():
    paths = ssl.get_default_verify_paths()
    return ssl.create_default_context(cafile=bundled_ca() if not paths.cafile and not paths.capath else None)


def fetch_route(base, points):
    locations = ";".join(f"{lng:.5f},{lat:.5f}" for lng, lat in points)
    url = f"{base}/route/v1/driving/{locations}?overview=full&geometries=geojson&steps=false"
    try:
        request = Request(url, headers={"User-Agent": "CampusPass/1.0 (university commute prototype)"})
        with urlopen(request, timeout=5, context=routing_tls()) as response:
            raw = json.loads(response.read(2_000_000))
        route = raw["routes"][0]
        geometry = route["geometry"]["coordinates"]
        duration, distance = float(route["duration"]), float(route["distance"])
        if len(geometry) < 2 or not math.isfinite(duration) or not math.isfinite(distance):
            return None
        return {"coordinates": geometry, "durationSeconds": round(duration), "distanceMeters": round(distance)}
    except (URLError, OSError, ValueError, TypeError, KeyError, IndexError):
        return None


@lru_cache(maxsize=256)
def _cached_route(base, points, bucket):
    if base != PREVIEW_ROUTER:
        return fetch_route(base, points)
    global _preview_request_at
    with _PREVIEW_LOCK:
        delay = 1.05 - (time.monotonic() - _preview_request_at)
        if delay > 0:
            time.sleep(delay)
        _preview_request_at = time.monotonic()
        return fetch_route(base, points)


def planned_route(base, points):
    return _cached_route(base, points, int(time.time() // 300))


@router.get("/{run_id}/road-route")
def road_route(run_id: str, user=Depends(verified_user)):
    with connect() as conn:
        state, run, seat = get_run(conn, run_id, user)
        if seat and seat["status"] in {"cancelled", "unfulfilled"}:
            return {"route": None, "previewAvailable": False}
        visible = next(item for item in project(state, user)["runs"] if item["id"] == run_id)
    points = tuple(coordinates(stop) for stop in active_stops(visible))
    sample = sample_route_key(visible)
    if sample:
        return {"route": demo_road_routes()[sample], "previewAvailable": sample == 'outbound', "routingConfigured": True}
    base = routing_base()
    route = planned_route(base, points) if base and len(points) > 1 and all(points) else None
    return {"route": route, "previewAvailable": False, "routingConfigured": bool(base)}


def share_window(run, now):
    starts = datetime.fromisoformat(run["starts"]).timestamp()
    ends = datetime.fromisoformat(run["ends"]).timestamp()
    return run["status"] in {"accepted", "dispatched"} and starts - 30 * 60 <= now <= ends + 60 * 60


def share_allowed(run, user, now):
    return (
        user["role"] == "driver"
        and os.getenv("CAMPUS_MODE") != "prototype"
        and share_window(run, now)
    )


@router.post("/{run_id}/tracking/position")
def update_position(run_id: str, body: Position, user=Depends(verified_user)):
    now = time.time()
    if abs(body.capturedAt / 1000 - now) > 30:
        raise HTTPException(422, "Wait for a fresh GPS fix.")
    with connect(write=True) as conn:
        _, run, _ = get_run(conn, run_id, user, write=True)
        if not share_allowed(run, user, now):
            raise HTTPException(403, "Location sharing is available to the assigned captain during the active journey.")
        conn.execute(
            """INSERT INTO campus_trip_positions(run_id, captain_id, lat, lng, captured_at, expires_at)
            VALUES (%s,%s,%s,%s,%s,%s) ON CONFLICT(run_id) DO UPDATE SET
            captain_id=excluded.captain_id, lat=excluded.lat, lng=excluded.lng,
            captured_at=excluded.captured_at, expires_at=excluded.expires_at
            WHERE excluded.captain_id <> campus_trip_positions.captain_id
                OR excluded.captured_at > campus_trip_positions.captured_at""",
            (run_id, user["id"], body.lat, body.lng, body.capturedAt / 1000, now + POSITION_TTL),
        )
    return {"sharing": True}


@router.post("/{run_id}/tracking/stop")
def stop_sharing(run_id: str, user=Depends(verified_user)):
    if user["role"] != "driver":
        raise HTTPException(403, "Only the assigned captain can stop sharing.")
    with connect(write=True) as conn:
        conn.execute("DELETE FROM campus_trip_positions WHERE run_id=%s AND captain_id=%s", (run_id, user["id"]))
    return {"sharing": False}


def purge_positions():
    with connect(write=True) as conn:
        conn.execute("DELETE FROM campus_trip_positions WHERE expires_at <= %s", (time.time(),))


def tracking_target(run, seat):
    stops = [stop for stop in active_stops(run) if stop.get("seatId") not in run.get("pickedUp", [])]
    if seat and seat["id"] not in run.get("pickedUp", []):
        own_index = next((i for i, stop in enumerate(stops) if stop.get("seatId") == seat["id"]), None)
        return "pickup", stops[:own_index + 1] if own_index is not None else []
    next_pickup = next((stop for stop in stops if stop["kind"] == "pickup"), None)
    if not seat and next_pickup:
        return "pickup", [next_pickup]
    return "destination", stops


def demo_position(route, elapsed):
    geometry = route["coordinates"]
    lengths = [
        math.hypot((b[0] - a[0]) * 0.85, b[1] - a[1])
        for a, b in zip(geometry, geometry[1:])
    ]
    progress = min(1, elapsed / 90)
    remaining = sum(lengths) * progress
    for index, length in enumerate(lengths):
        if remaining <= length and length > 0:
            a, b = geometry[index:index + 2]
            fraction = remaining / length
            point = [a[i] + (b[i] - a[i]) * fraction for i in range(2)]
            return point, [point, *geometry[index + 1:]]
        remaining -= length
    return geometry[-1], [geometry[-1], geometry[-1]]


@router.get("/{run_id}/tracking")
def tracking(run_id: str, preview: int | None = Query(None, ge=0, le=90), user=Depends(verified_user)):
    now = time.time()
    with connect() as conn:
        _, run, seat = get_run(conn, run_id, user)
        can_share = share_allowed(run, user, now)
        if preview is not None and sample_route_key(run) != 'outbound':
            raise HTTPException(404, "No simulated approach for this journey.")
        if preview is None and (
            not share_window(run, now) or seat and seat["status"] not in {"reserved", "dispatched"}
        ):
            return {"position": None, "canShare": can_share}
        row = conn.execute(
            "SELECT lng, lat, captured_at FROM campus_trip_positions WHERE run_id=%s AND captain_id=%s AND expires_at > %s",
            (run_id, run["driverId"], now),
        ).fetchone()

    if preview is not None:
        route = demo_road_routes()["approach"]
        point, remaining = demo_position(route, preview)
        return {
            "position": point, "capturedAt": now, "canShare": False, "simulated": True, "target": "pickup",
            "etaSeconds": round(route["durationSeconds"] * (1 - preview / 90)),
            "approach": remaining,
        }
    if not row:
        return {"position": None, "canShare": can_share}
    point, captured = (row[0], row[1]), row[2]
    target, stops = tracking_target(run, seat)
    waypoints = tuple(coordinates(stop) for stop in stops)
    base = routing_base()
    route = fetch_route(base, (point, *waypoints)) if base and waypoints and all(waypoints) else None
    return {
        "position": point, "capturedAt": captured, "canShare": can_share, "simulated": False, "target": target,
        "etaSeconds": route["durationSeconds"] if route else None,
        "approach": route["coordinates"] if route and (not seat or len(waypoints) == 1) else None,
    }
