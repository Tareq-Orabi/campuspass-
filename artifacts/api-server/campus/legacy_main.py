from contextlib import asynccontextmanager, suppress
import asyncio
from datetime import datetime, time, timedelta
from pathlib import Path
import logging
import sqlite3
from .database import backend, setup_schema
import psycopg
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from .models import ClockInput, ClockCheckpoint, DemoState, HealthStatus, PlanInput, ResetInput, Trip, TripAction, PricingFixture
from .seed import AMMAN, STUDENT_ID, new_id, trip_pair
from .store import connect, edit_state, ensure_seed, fresh_demo, read_state
from . import booking, finance
from .sim_routes import router as simulation_router
from .ops_routes import router as operations_router
from .v3_routes import router as v3_router, scheduler_tick

ROOT = Path(__file__).resolve().parents[3]
PUBLIC = ROOT / "artifacts/campus-pass/dist/public"
logger = logging.getLogger("uvicorn.error")


@asynccontextmanager
async def lifespan(app):
    if backend() == "sqlite":
        setup_schema()
    ensure_seed()
    async def maintain_bookings():
        while True:
            try:
                await asyncio.to_thread(scheduler_tick)
            except Exception:
                logger.exception("Campus booking scheduler could not update reservations")
            await asyncio.sleep(5)
    worker = asyncio.create_task(maintain_bookings())
    try:
        yield
    finally:
        worker.cancel()
        with suppress(asyncio.CancelledError):
            await worker


app = FastAPI(title="Jeeny Campus Pass", version="1.0.0-demo", lifespan=lifespan)
app.include_router(simulation_router)
app.include_router(operations_router)
app.include_router(v3_router)


@app.exception_handler(sqlite3.Error)
@app.exception_handler(psycopg.Error)
async def database_error(request, exc):
    logger.error("Database request failed (%s)", type(exc).__name__)
    return JSONResponse(status_code=503, content={"detail": "Database unavailable. No changes were saved."})


@app.get("/api/health", response_model=HealthStatus, operation_id="getHealth")
@app.get("/api/healthz", response_model=HealthStatus, operation_id="healthCheck")
def health():
    with connect() as conn:
        conn.execute("SELECT 1")
    return {"status": "ok", "database": backend(), "simulated": True}


@app.get("/api/demo", response_model=DemoState, operation_id="getDemo")
def demo():
    return read_state()


@app.get("/api/trips", response_model=list[Trip], operation_id="listTrips")
def trips():
    return read_state()["trips"]


@app.post("/api/plans", response_model=DemoState, status_code=201, operation_id="createPlan")
def create_plan(body: PlanInput):
    with edit_state() as state:
        plan = body.model_dump() | {"id": new_id("plan"), "student_id": STUDENT_ID}
        now = datetime.fromisoformat(state["clock_now"]).astimezone(AMMAN)
        overrides = {item["weekday"]: item for item in plan["day_schedules"]}
        legs = []
        for weekday in plan["service_days"]:
            day = now.date() + timedelta(days=(weekday - now.weekday()) % 7)
            evening_close = datetime.combine(day - timedelta(days=1), time(state["settings"]["evening_deadline_hour"]), AMMAN)
            if now > evening_close:
                day += timedelta(days=7)
            legs.extend(trip_pair(plan | overrides.get(weekday, {}), day.isoformat()))
        legs.sort(key=lambda trip: trip["pickup_at"])
        state["plans"].append(plan)
        state["trips"].extend(legs)
        booking.add_offers(state, legs)
        state["student"]["home"] = plan["home"]
    return state


@app.patch("/api/demo/clock", response_model=DemoState, operation_id="updateClock")
def update_clock(body: ClockInput):
    with edit_state() as state:
        if body.now < booking.now(state):
            raise HTTPException(409, "Demo clock cannot rewind recorded economic history; reset explicitly to start again")
        state["clock_now"] = body.now.astimezone(AMMAN).isoformat()
        booking.expire_replacements(state)
    return state


@app.post("/api/demo/reset", response_model=DemoState, operation_id="resetDemo")
def reset_demo(body: ResetInput):
    # Deliberately updates ONE namespaced demo record. No DELETE/TRUNCATE.
    with edit_state() as state:
        version = state["snapshot_version"]
        state.clear()
        state.update(fresh_demo())
        state["snapshot_version"] = version
        booking.upgrade(state)
    return state


@app.get("/api/pricing/fixture", response_model=PricingFixture, operation_id="getPricingFixture")
def pricing_fixture():
    return finance.fixture()


@app.post("/api/trips/{trip_id}/actions", response_model=DemoState, operation_id="transitionTrip")
def transition_trip(trip_id: str, body: TripAction):
    with edit_state() as state:
        trip = next((t for t in state["trips"] if t["id"] == trip_id), None)
        if not trip:
            raise HTTPException(404, "Trip not found")
        receipt = {"trip_id": trip_id, **body.model_dump(exclude={"request_key"})}
        previous = state["request_receipts"].get(body.request_key)
        if previous:
            if previous != receipt:
                raise HTTPException(409, "Request key was already used for a different operation")
        else:
            booking.execute(state, trip, body)
            state["request_receipts"][body.request_key] = receipt
    return state


@app.post("/api/demo/checkpoint", response_model=DemoState, operation_id="advanceCheckpoint")
def advance_checkpoint(body: ClockCheckpoint):
    with edit_state() as state:
        trip = next((t for t in state["trips"] if t["id"] == body.trip_id), None)
        if not trip:
            raise HTTPException(404, "Trip not found")
        fields = {"evening": "evening_opens_at", "final": "final_opens_at",
                  "dispatch": "dispatch_at", "completion": "completion_at",
                  "replacement_cutoff": "final_deadline"}
        target = booking.dt(trip[fields[body.checkpoint]])
        if body.checkpoint == "replacement_cutoff":
            target += timedelta(seconds=1)
        if target < booking.now(state):
            raise HTTPException(409, "Checkpoint is in the past. Create an upcoming plan; history cannot be rewound.")
        state["clock_now"] = target.isoformat()
        booking.event(state, trip, "clock_advanced", f"Demo clock advanced to {body.checkpoint} checkpoint.")
        booking.expire_replacements(state)
    return state


@app.get("/api/{unknown:path}", include_in_schema=False)
def unknown_api(unknown: str):
    raise HTTPException(404, "Unknown API route")


if (PUBLIC / "assets").exists():
    app.mount("/assets", StaticFiles(directory=PUBLIC / "assets"), name="assets")


@app.get("/{path:path}", include_in_schema=False)
def frontend(path: str):
    candidate = (PUBLIC / path).resolve()
    if candidate.is_relative_to(PUBLIC.resolve()) and candidate.is_file():
        return FileResponse(candidate)
    return FileResponse(PUBLIC / "index.html", headers={"Cache-Control": "no-cache"})

