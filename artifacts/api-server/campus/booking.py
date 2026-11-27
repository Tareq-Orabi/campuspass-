"""Transactional booking rules. All times use the persisted simulated clock."""
from datetime import datetime, timedelta
from fastapi import HTTPException
from . import finance
from .models import DemoSettings
from .seed import AMMAN, new_id
from .eligibility import driver_error, intervals_overlap

TERMINAL = {"completed", "cancelled", "unfulfilled"}
COMMITTED = {"active", "dispatched"}


def dt(value):
    return datetime.fromisoformat(value).astimezone(AMMAN)


def now(state):
    return dt(state["clock_now"])


def fail(message):
    raise HTTPException(409, message)


def event(state, trip, action, message, driver_id=None):
    state["events"].append({
        "id": new_id("event"), "trip_id": trip["id"], "simulated_at": state["clock_now"],
        "action": action, "message": message, "driver_id": driver_id,
    })


def windows(trip, settings):
    pickup = dt(trip["pickup_at"])
    previous = pickup - timedelta(days=1)
    cutoff = pickup - timedelta(seconds=settings["travel_to_pickup_seconds"] + settings["dispatch_buffer_seconds"])
    return {
        "evening_opens_at": previous.replace(hour=settings["evening_open_hour"], minute=0, second=0).isoformat(),
        "evening_deadline": previous.replace(hour=settings["evening_deadline_hour"], minute=0, second=0).isoformat(),
        "final_opens_at": (cutoff - timedelta(seconds=settings["final_response_window_seconds"])).isoformat(),
        "final_deadline": cutoff.isoformat(), "dispatch_at": cutoff.isoformat(),
        "dispatch_deadline": (pickup - timedelta(seconds=settings["travel_to_pickup_seconds"])).isoformat(),
        "completion_at": (pickup + timedelta(seconds=trip["duration_seconds"])).isoformat(),
    }


def upgrade(state):
    """Add Phase 2 fields without replacing any existing IDs, trips or ledger."""
    for key in ("offers", "events", "holds", "driver_payouts"):
        state.setdefault(key, [])
    state.setdefault("request_receipts", {})
    if state.get("phase", 1) < 2:
        state["settings_version"] += 1
        state["phase"] = 2
    state.setdefault("settings", DemoSettings().model_dump())
    for i, driver in enumerate(state["drivers"]):
        driver.setdefault("eligible", True)
        driver.setdefault("capacity", 1)
        driver.setdefault("personal_daily_cap", 6)
        driver.setdefault("replacement_risk_bps", 1000 + 1000 * i)
    for trip in state["trips"]:
        trip.update(windows(trip, state["settings"]))
        for key in ("evening_confirmed_at", "final_confirmed_at", "dispatched_at", "completed_at", "cancelled_at", "completing_driver_id"):
            trip.setdefault(key, None)
        trip.setdefault("withdrawn_driver_ids", [])
    state["pricing_fixture"] = finance.fixture()
    finance.refresh_balances(state)


def current_offer(state, trip):
    return next((o for o in state["offers"] if o["id"] == trip["offer_id"]), None)


def timing_ok(state, trip):
    if now(state) > dt(trip["final_deadline"]):
        fail("Booking/acceptance cutoff has passed")
    if dt(trip["pickup_window_end"]) + timedelta(seconds=trip["duration_seconds"]) > dt(trip["arrival_deadline"]):
        fail("The pickup window cannot meet the hard arrival deadline")
    if now(state) + timedelta(seconds=state["settings"]["travel_to_pickup_seconds"] + state["settings"]["dispatch_buffer_seconds"]) > dt(trip["pickup_at"]):
        fail("Not enough time to reach pickup with the dispatch buffer")


def eligibility_error(state, trip, driver, breakdown):
    settings = state["settings"]
    error = driver_error(driver, settings, breakdown, trip["withdrawn_driver_ids"])
    if error:
        return error
    commitments = []
    for other in state["trips"]:
        if other["id"] == trip["id"]:
            continue
        owner = other["driver_id"]
        if other["status"] in {"awaiting_driver", "replacement_pending"}:
            pending = current_offer(state, other)
            if not pending or now(state) > dt(pending["expires_at"]):
                continue
            owner = pending["proposed_driver_id"]
        elif other["status"] not in COMMITTED | {"completed"}:
            continue
        if owner == driver["id"]:
            commitments.append(other)
    if sum(t["service_day"] == trip["service_day"] for t in commitments) >= driver.get("personal_daily_cap", 6):
        return "Driver's personal daily cap is already reached"
    start, end = dt(trip["dispatch_at"]), dt(trip["pickup_window_end"]) + timedelta(seconds=trip["duration_seconds"])
    for other in commitments:
        other_start = dt(other["dispatch_at"])
        other_end = dt(other["pickup_window_end"]) + timedelta(seconds=other["duration_seconds"])
        if intervals_overlap(start, end, other_start, other_end):
            return "Driver already has an overlapping individual ride commitment"
    return None


def quote(state, trip, replacement=False):
    timing_ok(state, trip)
    settings = state["settings"]
    breakdown = finance.price(settings["campus_fare_fils"], settings["commission_bps"],
                              settings["driver_operating_cost_fils"], settings["pickup_cost_fils"],
                              settings["platform_variable_cost_fils"])
    candidates = sorted(state["drivers"], key=lambda d: d["id"] != trip["preferred_driver_id"])
    checked = [(d, eligibility_error(state, trip, d, breakdown)) for d in candidates]
    driver = next((d for d, error in checked if error is None), None)
    previous = current_offer(state, trip)
    accepted = previous["student_accepted_at"] if replacement and previous else None
    expires = dt(trip["final_deadline"])
    if not replacement:
        expires = min(expires, now(state) + timedelta(seconds=settings["offer_valid_seconds"]))
    offer = {
        "id": new_id("offer"), "trip_id": trip["id"],
        "proposed_driver_id": driver["id"] if driver else None,
        "price": breakdown, "expires_at": expires.isoformat(),
        "student_accepted_at": accepted, "driver_accepted_at": None,
        "status": "offered" if driver else "no_driver", "replacement": replacement,
        "reason": None if driver else " · ".join(f"{d['name']}: {error}" for d, error in checked),
    }
    state["offers"].append(offer)
    trip["offer_id"] = offer["id"]
    trip["fare_fils"] = breakdown["fare_fils"]
    trip["status"] = "replacement_pending" if replacement else "offered"
    event(state, trip, "replacement_offered" if replacement else "offer_created",
          "Student notification: replacement payout acceptance is required." if replacement else "Priced per-leg offer created under labelled demo assumptions.",
          offer["proposed_driver_id"])
    return offer


def add_offers(state, trips):
    for trip in trips:
        trip.update(windows(trip, state["settings"]))
        trip["withdrawn_driver_ids"] = []
        for key in ("evening_confirmed_at", "final_confirmed_at", "dispatched_at", "completed_at", "cancelled_at", "completing_driver_id"):
            trip[key] = None
        event(state, trip, "requested", "Individual ride leg requested.")
        quote(state, trip)


def require_offer(state, trip, body, live=True):
    offer = current_offer(state, trip)
    if not offer or body.offer_id != offer["id"]:
        fail("Use the current offer ID; the offer may have changed")
    if live and (now(state) > dt(offer["expires_at"]) or offer["status"] in {"withdrawn", "expired", "cancelled"}):
        fail("Offer is expired or no longer available; request a new quote")
    return offer


def check_commitment(state, trip, offer):
    timing_ok(state, trip)
    driver = next((d for d in state["drivers"] if d["id"] == offer["proposed_driver_id"]), None)
    error = eligibility_error(state, trip, driver, offer["price"])
    if error:
        fail(error)
    commitment = finance.hold_for(state, trip["id"])
    finance.refresh_balances(state)
    if not commitment or commitment["status"] != "open" or commitment["amount_fils"] != offer["price"]["fare_fils"]:
        fail("An open hold for the accepted price is required")
    return driver


def activate(state, trip, offer):
    if not offer["student_accepted_at"] or not offer["driver_accepted_at"]:
        fail("Student price acceptance and driver payout acceptance are both required")
    driver = check_commitment(state, trip, offer)
    if trip["status"] == "active":
        return
    trip["driver_id"] = driver["id"]
    trip["status"] = "active"
    offer["status"] = "accepted"
    event(state, trip, "activated", "Both parties accepted; credit, timing, availability, capacity, contributions and replacement risk rechecked.", driver["id"])


def expire_replacements(state):
    for trip in state["trips"]:
        offer = current_offer(state, trip)
        replacement_lapsed = trip["status"] == "replacement_pending" and now(state) > dt(trip["final_deadline"])
        offer_lapsed = trip["status"] == "awaiting_driver" and offer and now(state) > dt(offer["expires_at"])
        dispatch_missed = trip["status"] == "active" and now(state) > dt(trip["dispatch_deadline"])
        if replacement_lapsed or offer_lapsed or dispatch_missed:
            finance.restore(state, trip)
            trip["status"] = "unfulfilled"
            trip["driver_id"] = None
            if offer:
                offer["status"] = "expired"
            reason = ("no accepted eligible replacement by cutoff" if replacement_lapsed else
                      "driver acceptance offer expired" if offer_lapsed else "dispatch deadline missed")
            event(state, trip, "unfulfilled", f"Student notification: {reason}; unfulfilled leg value restored once.")


def execute(state, trip, body):
    action = body.action
    stamp = state["clock_now"]
    # Semantic terminal guards work even with a NEW caller request key.
    if action == "complete" and trip["status"] == "completed":
        if body.driver_id != trip["completing_driver_id"]:
            fail("Only the completing driver can retry completion")
        return
    if action == "cancel" and trip["status"] in {"cancelled", "unfulfilled"}:
        return
    if action == "refund":
        if trip["status"] != "completed" or not body.reason or not body.reason.strip():
            fail("A completed captured trip and service-adjustment reason are required")
        existing = any(e["trip_id"] == trip["id"] and e["kind"] == "refund" for e in state["wallet_entries"])
        finance.refund(state, trip)
        if not existing:
            event(state, trip, "refunded", "Simulated service adjustment linked to original capture: " + body.reason.strip())
        return
    if trip["status"] in TERMINAL:
        fail("This trip is already closed")
    if action == "quote":
        if trip["status"] in COMMITTED or finance.hold_for(state, trip["id"]):
            fail("An existing booking cannot be repriced")
        quote(state, trip)
        return
    if action == "cancel":
        if trip["status"] == "dispatched" or now(state) >= dt(trip["dispatch_at"]):
            fail("Self-service cancellation is only eligible before dispatch cutoff; late fees remain disabled")
        finance.restore(state, trip)
        trip["status"] = "cancelled"
        trip["cancelled_at"] = stamp
        trip["driver_id"] = None
        offer = current_offer(state, trip)
        if offer:
            offer["status"] = "cancelled"
        event(state, trip, "cancelled", "Eligible early cancellation; open hold released. No cancellation fee.")
        return
    if action == "decline":
        offer = require_offer(state, trip, body)
        if not body.driver_id or offer["proposed_driver_id"] != body.driver_id or trip["status"] not in {"offered", "awaiting_driver", "replacement_pending"}:
            fail("Only the proposed driver can decline a pending offer")
        trip["withdrawn_driver_ids"].append(body.driver_id)
        offer["status"] = "declined"
        event(state, trip, "payout_declined", "Driver declined. Searching for an eligible alternative.", body.driver_id)
        quote(state, trip, replacement=bool(offer["student_accepted_at"]))
        return
    if action == "withdraw":
        if body.driver_id in trip["withdrawn_driver_ids"]:
            return
        if trip["status"] != "active" or trip["driver_id"] != body.driver_id or now(state) >= dt(trip["dispatch_at"]):
            fail("Only the committed driver may withdraw before dispatch cutoff")
        old = current_offer(state, trip)
        old["status"] = "withdrawn"
        trip["withdrawn_driver_ids"].append(body.driver_id)
        trip["driver_id"] = None
        trip["final_confirmed_at"] = None
        trip["final_confirmed_by"] = None
        event(state, trip, "driver_withdrew", "Old driver commitment released; student notified and replacement search started.", body.driver_id)
        quote(state, trip, replacement=True)
        return
    if action == "resolve_replacement":
        if trip["status"] != "replacement_pending":
            fail("Trip is not awaiting a replacement")
        if now(state) > dt(trip["final_deadline"]):
            expire_replacements(state)
        else:
            old = current_offer(state, trip)
            old["status"] = "withdrawn"
            quote(state, trip, replacement=True)
        return
    if action in {"accept_price", "accept_payout", "activate"} and trip["status"] in COMMITTED:
        offer = require_offer(state, trip, body, live=False)
        if action == "accept_price" and body.accepted_amount_fils != offer["price"]["fare_fils"]:
            fail("Accepted fare does not match this booking")
        if action == "accept_payout" and (body.driver_id != trip["driver_id"] or body.accepted_amount_fils != offer["price"]["payout_fils"]):
            fail("Accepted driver or payout does not match this booking")
        return
    if action in {"accept_price", "accept_payout", "activate"}:
        offer = require_offer(state, trip, body)
        timing_ok(state, trip)
        if action == "accept_price":
            if body.accepted_amount_fils != offer["price"]["fare_fils"]:
                fail("Explicitly accept the currently offered fare")
            if not offer["student_accepted_at"]:
                proposed = next((d for d in state["drivers"] if d["id"] == offer["proposed_driver_id"]), None)
                error = eligibility_error(state, trip, proposed, offer["price"])
                if error:
                    fail(error)
                finance.hold(state, trip, offer["price"]["fare_fils"])
                offer["student_accepted_at"] = stamp
                trip["status"] = "awaiting_driver"
                event(state, trip, "price_accepted", "Student accepted the fare; credit held, not captured.")
        elif action == "accept_payout":
            if body.driver_id != offer["proposed_driver_id"] or body.driver_id is None:
                fail("Only the proposed driver can accept this payout")
            if body.accepted_amount_fils != offer["price"]["payout_fils"]:
                fail("Explicitly accept the current driver payout")
            driver = next((d for d in state["drivers"] if d["id"] == body.driver_id), None)
            error = eligibility_error(state, trip, driver, offer["price"])
            if error:
                fail(error)
            if not offer["driver_accepted_at"]:
                offer["driver_accepted_at"] = stamp
                event(state, trip, "payout_accepted", "Proposed driver accepted the payout.", body.driver_id)
        if offer["student_accepted_at"] and offer["driver_accepted_at"]:
            activate(state, trip, offer)
        elif action == "activate":
            fail("Both acceptances are required")
        return
    offer = current_offer(state, trip)
    if trip["status"] not in COMMITTED or not offer:
        fail("An activated booking is required")
    if action == "evening_confirm":
        if trip["evening_confirmed_at"]:
            return
        if not dt(trip["evening_opens_at"]) <= now(state) <= dt(trip["evening_deadline"]):
            fail("Student evening check is outside the prior-day 18:00–22:00 response window")
        trip["evening_confirmed_at"] = stamp
        event(state, trip, "evening_confirmed", "Student evening confirmation stored separately.")
    elif action in {"final_confirm", "student_final_confirm"}:
        if action == "final_confirm" and body.driver_id != trip["driver_id"]:
            fail("Only the assigned driver can give final confirmation")
        if trip["final_confirmed_at"]:
            return
        if not dt(trip["final_opens_at"]) <= now(state) <= dt(trip["final_deadline"]):
            fail("Driver final confirmation is outside its response window")
        trip["final_confirmed_at"] = stamp
        trip["final_confirmed_by"] = "student" if action == "student_final_confirm" else body.driver_id
        event(state, trip, "final_confirmed", f"Final confirmation recorded by {trip['final_confirmed_by']}.", body.driver_id)
    elif action == "dispatch":
        if body.driver_id is not None and body.driver_id != trip["driver_id"]:
            fail("Only the assigned driver can dispatch this trip")
        if trip["status"] == "dispatched":
            return
        if not trip["evening_confirmed_at"] or not trip["final_confirmed_at"]:
            fail("Dispatch rejected: both evening and final confirmations are required")
        if not (dt(trip["evening_opens_at"]) <= dt(trip["evening_confirmed_at"]) <= dt(trip["evening_deadline"])):
            fail("Dispatch rejected: evening check was late")
        if not (dt(trip["final_opens_at"]) <= dt(trip["final_confirmed_at"]) <= dt(trip["final_deadline"])):
            fail("Dispatch rejected: final check was late")
        if not dt(trip["dispatch_at"]) <= now(state) <= dt(trip["dispatch_deadline"]):
            fail("Dispatch must occur between cutoff and the latest travel-to-pickup departure")
        # At dispatch the buffer has elapsed; independently recheck current travel feasibility.
        driver = next((d for d in state["drivers"] if d["id"] == trip["driver_id"]), None)
        error = eligibility_error(state, trip, driver, offer["price"])
        if error:
            fail(error)
        finance.refresh_balances(state)
        commitment = finance.hold_for(state, trip["id"])
        if not commitment or commitment["status"] != "open":
            fail("An open hold is required for dispatch")
        if now(state) + timedelta(seconds=state["settings"]["travel_to_pickup_seconds"]) > dt(trip["pickup_at"]):
            fail("Driver cannot reach pickup in time")
        trip["status"] = "dispatched"
        trip["dispatched_at"] = stamp
        event(state, trip, "dispatched", "Both timely confirmations and current assignment eligibility verified.", trip["driver_id"])
    elif action == "complete":
        if trip["status"] != "dispatched" or body.driver_id != trip["driver_id"]:
            fail("Only the dispatched driver can complete the trip")
        if now(state) < dt(trip["completion_at"]):
            fail("Trip cannot complete before pickup plus travel duration")
        trip["status"] = "completed"
        trip["completed_at"] = stamp
        trip["completing_driver_id"] = body.driver_id
        finance.settle(state, trip, offer, body.driver_id)
        event(state, trip, "completed", "Credit captured once; only the completing driver was paid.", body.driver_id)
    else:
        fail("Unsupported transition")
