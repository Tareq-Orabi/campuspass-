"""Exercise the requested Phase 2 scenario over the running Preview API.

Adds exactly one plan/two legs, advances the demo clock, and leaves the evidence
visible. Does NOT reset or delete existing data.
"""
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4
from zoneinfo import ZoneInfo

import os
BASE = os.environ.get("CAMPUS_TEST_API", "http://127.0.0.1:18741/api")
TZ = ZoneInfo("Asia/Amman")


def request(path, body=None, method=None, expected=200):
    data = None if body is None else json.dumps(body).encode()
    req = Request(BASE + path, data=data, method=method or ("POST" if body is not None else "GET"),
                  headers={"Content-Type": "application/json"})
    try:
        with urlopen(req, timeout=30) as response:
            status, result = response.status, json.load(response)
    except HTTPError as exc:
        status, result = exc.code, json.load(exc)
    if status != expected:
        raise AssertionError(f"{path}: expected {expected}, got {status}: {result}")
    return result


def action(trip, name, expected=200, **kwargs):
    return request(f"/trips/{trip['id']}/actions", {
        "action": name, "request_key": str(uuid4()), **kwargs,
    }, expected=expected)


def checkpoint(trip, name):
    return request("/demo/checkpoint", {"trip_id": trip["id"], "checkpoint": name})


def main():
    initial = request("/demo")
    ids = {t["id"] for t in initial["trips"]}
    current = datetime.fromisoformat(initial["clock_now"])
    target = current.replace(hour=17, minute=0, second=0, microsecond=0)
    while target.weekday() != 5 or target <= current:
        target += timedelta(days=1)
    request("/demo/clock", {"now": target.isoformat()}, "PATCH")
    plan = {
        "home": "Khalda, Amman", "mode": "standard", "service_days": [6],
        "pickup_time": "07:40", "arrival_time": "08:30", "return_time": "15:00",
        "return_arrival_time": "16:00", "flex_minutes": 15, "flex_accepted": False,
        "prefer_familiar_driver": True,
    }
    # Invalid schedules must be rejected before touching funds.
    request("/plans", plan | {"service_days": []}, expected=422)
    request("/plans", plan | {"service_days": [4]}, expected=422)
    request("/plans", plan | {"arrival_time": "07:45"}, expected=422)
    request("/plans", plan | {"mode": "flex", "flex_accepted": False}, expected=422)
    state = request("/plans", plan, expected=201)
    legs = [t for t in state["trips"] if t["id"] not in ids]
    assert len(legs) == 2
    outbound, returning = legs
    for trip in legs:
        offer = next(o for o in state["offers"] if o["id"] == trip["offer_id"])
        state = action(trip, "accept_price", offer_id=offer["id"], accepted_amount_fils=offer["price"]["fare_fils"])
        state = action(trip, "accept_payout", offer_id=offer["id"],
                       driver_id=offer["proposed_driver_id"], accepted_amount_fils=offer["price"]["payout_fils"])
    held_after_booking = state["wallet_held_fils"]
    assert held_after_booking == 9400 + initial["wallet_held_fils"]
    checkpoint(outbound, "evening")
    action(outbound, "evening_confirm")
    checkpoint(outbound, "dispatch")
    rejected = action(outbound, "dispatch", expected=409)
    assert "both evening and final" in rejected["detail"]
    state = request("/demo")
    assigned = next(t for t in state["trips"] if t["id"] == outbound["id"])["driver_id"]
    state = action(outbound, "final_confirm", driver_id=assigned)
    state = action(outbound, "dispatch")
    checkpoint(outbound, "completion")
    state = action(outbound, "complete", driver_id=assigned)
    # Concurrent retries with unrelated keys must never create a second debit/payout.
    with ThreadPoolExecutor(max_workers=4) as executor:
        retries = list(executor.map(lambda _: action(outbound, "complete", driver_id=assigned), range(4)))
    state = action(returning, "cancel")
    state = action(returning, "cancel")  # A fresh key still cannot release twice.
    entries = [e for e in state["wallet_entries"] if e["trip_id"] in {t["id"] for t in legs}]
    payouts = [p for p in state["driver_payouts"] if p["trip_id"] == outbound["id"]]
    assert len([e for e in entries if e["kind"] == "capture"]) == 1
    assert len([e for e in entries if e["kind"] == "release"]) == 1
    assert len(payouts) == 1 and payouts[0]["amount_fils"] == 3995
    assert state["wallet_balance_fils"] == initial["wallet_balance_fils"] - 4700
    assert state["wallet_held_fils"] == 0
    assert state["wallet_available_fils"] == state["wallet_balance_fils"]
    assert ids.issubset({t["id"] for t in state["trips"]})
    fixture = request("/pricing/fixture")
    assert fixture["verified"]
    result = {
        "passed": True, "outbound_id": outbound["id"], "return_id": returning["id"],
        "original_trip_ids_preserved": sorted(ids),
        "dispatch_rejection_after_one_confirmation": rejected,
        "concurrent_completion_retries": len(retries),
        "held_after_booking_fils": held_after_booking,
        "wallet_entries": entries, "driver_payout": payouts[0],
        "balances": {key: state[key] for key in (
            "wallet_balance_fils", "wallet_held_fils", "wallet_available_fils",
            "unused_credit_liability_fils", "platform_balance_fils", "platform_contribution_fils",
        )},
        "pricing_fixture": fixture,
    }
    output = Path(".local/phase2-acceptance.json")
    output.parent.mkdir(exist_ok=True)
    output.write_text(json.dumps(result, indent=2))
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
