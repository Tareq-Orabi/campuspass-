"""The sole owner of simulated money, holds, refunds and driver payouts.

Call only while holding the demo aggregate's PostgreSQL row lock. Economic keys
use business identity, never the caller's request key.
"""
from fastapi import HTTPException
from .seed import new_id


def price(fare=4700, commission_bps=1500, operating=1200, pickup=400, variable=200):
    fee = (fare * commission_bps + 5000) // 10000
    payout = fare - fee
    return {
        "fare_fils": fare, "commission_bps": commission_bps,
        "driver_operating_cost_fils": operating, "pickup_cost_fils": pickup,
        "platform_variable_cost_fils": variable, "fee_fils": fee, "payout_fils": payout,
        "driver_contribution_fils": payout - operating - pickup,
        "platform_contribution_before_ai_fils": fee - variable,
        "additional_ai_cost_fils": None,
    }


def fixture():
    reference = price(fare=5000, pickup=1000)
    campus = price()
    expected = [(750, 4250, 2050, 550), (705, 3995, 2395, 505)]
    actual = [tuple(p[k] for k in ("fee_fils", "payout_fils", "driver_contribution_fils", "platform_contribution_before_ai_fils"))
              for p in (reference, campus)]
    return {"reference": reference, "campus": campus, "verified": actual == expected}


def refresh_balances(state):
    state["wallet_balance_fils"] = sum(e["amount_fils"] for e in state["wallet_entries"])
    state["wallet_held_fils"] = sum(h["amount_fils"] for h in state["holds"] if h["status"] == "open")
    state["wallet_available_fils"] = state["wallet_balance_fils"] - state["wallet_held_fils"]
    state["unused_credit_liability_fils"] = state["wallet_balance_fils"]
    captures = -sum(e["amount_fils"] for e in state["wallet_entries"] if e["kind"] == "capture")
    refunds = sum(e["amount_fils"] for e in state["wallet_entries"] if e["kind"] == "refund")
    payouts = sum(e["amount_fils"] for e in state["driver_payouts"])
    state["platform_balance_fils"] = captures - refunds - payouts
    completed = sum(1 for e in state["wallet_entries"] if e["kind"] == "capture")
    state["platform_contribution_fils"] = state["platform_balance_fils"] - completed * state["settings"]["platform_variable_cost_fils"]
    for driver in state["drivers"]:
        driver["payout_balance_fils"] = sum(p["amount_fils"] for p in state["driver_payouts"] if p["driver_id"] == driver["id"])
    if state["wallet_available_fils"] < 0:
        raise HTTPException(409, "Insufficient current available credit")


def entry(state, trip_id, kind, amount=0, held_delta=0, original=None):
    key = f"{trip_id}:{kind}"
    existing = next((e for e in state["wallet_entries"] if e.get("effect_key") == key), None)
    if existing:
        return existing
    item = {
        "id": new_id("wallet"), "student_id": state["student"]["id"], "trip_id": trip_id,
        "kind": kind, "amount_fils": amount, "held_delta_fils": held_delta,
        "created_at": state["clock_now"], "original_debit_id": original, "effect_key": key,
    }
    state["wallet_entries"].append(item)
    return item


def hold_for(state, trip_id):
    return next((h for h in state["holds"] if h["trip_id"] == trip_id), None)


def hold(state, trip, amount):
    existing = hold_for(state, trip["id"])
    if existing:
        if existing["status"] != "open":
            raise HTTPException(409, "This trip's credit commitment is already closed")
        return existing
    refresh_balances(state)
    if state["wallet_available_fils"] < amount:
        raise HTTPException(409, "Insufficient available credit to book this leg")
    item = {"id": new_id("hold"), "trip_id": trip["id"], "amount_fils": amount, "status": "open"}
    state["holds"].append(item)
    entry(state, trip["id"], "hold", held_delta=amount)
    refresh_balances(state)
    return item


def restore(state, trip):
    commitment = hold_for(state, trip["id"])
    if commitment and commitment["status"] == "open":
        commitment["status"] = "released"
        entry(state, trip["id"], "release", held_delta=-commitment["amount_fils"])
    elif commitment and commitment["status"] == "captured":
        refund(state, trip)
    refresh_balances(state)


def settle(state, trip, offer, driver_id):
    if any(p["trip_id"] == trip["id"] for p in state["driver_payouts"]):
        return
    commitment = hold_for(state, trip["id"])
    if not commitment or commitment["status"] != "open":
        raise HTTPException(409, "Completion requires an open credit hold")
    refresh_balances(state)
    commitment["status"] = "captured"
    debit = entry(state, trip["id"], "capture", amount=-commitment["amount_fils"], held_delta=-commitment["amount_fils"])
    state["driver_payouts"].append({
        "id": new_id("payout"), "trip_id": trip["id"], "driver_id": driver_id,
        "amount_fils": offer["price"]["payout_fils"], "created_at": state["clock_now"],
        "debit_id": debit["id"], "effect_key": f"{trip['id']}:driver_completion",
    })
    refresh_balances(state)


def refund(state, trip):
    debit = next((e for e in state["wallet_entries"] if e["trip_id"] == trip["id"] and e["kind"] == "capture"), None)
    if not debit:
        raise HTTPException(409, "No captured debit exists to refund")
    entry(state, trip["id"], "refund", amount=-debit["amount_fils"], original=debit["id"])
    refresh_balances(state)


def pricing_summary(prior_rides=100):
    f = fixture()
    before, after = f["reference"], f["campus"]
    platform = "platform_contribution_before_ai_fils"
    return {
        "reference_fare_fils": before["fare_fils"], "campus_fare_fils": after["fare_fils"], "commission_bps": after["commission_bps"],
        "savings_pct": round(100 * (1 - after["fare_fils"] / before["fare_fils"]), 2),
        "driver_gain_pct": round(100 * (after["driver_contribution_fils"] / before["driver_contribution_fils"] - 1), 2),
        "required_growth_pct": round(100 * (before[platform] / after[platform] - 1), 2),
        "prior_rides": prior_rides, "required_rides": (prior_rides * before[platform] + after[platform] - 1) // after[platform],
        "before_platform_fils": before[platform], "after_platform_fils": after[platform], "additional_ai_cost_fils": None,
    }
