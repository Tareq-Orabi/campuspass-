"""Shared Phase 2/3 driver, contribution and commitment checks."""
from datetime import datetime


def driver_error(driver, settings, breakdown, withdrawn_ids=()):
    if driver is None or not driver["eligible"] or driver["status"] != "available":
        return "Driver is unavailable or ineligible"
    if driver["id"] in withdrawn_ids:
        return "Driver withdrew from this trip"
    if driver["capacity"] < 1:
        return "Driver has no passenger capacity"
    if driver["replacement_risk_bps"] > settings["maximum_replacement_risk_bps"]:
        return "Driver exceeds the configured replacement-risk limit"
    if breakdown["driver_contribution_fils"] < settings["minimum_driver_contribution_fils"]:
        return "Driver contribution is below the configured minimum"
    if breakdown["platform_contribution_before_ai_fils"] < settings["minimum_platform_contribution_fils"]:
        return "Platform contribution before unknown AI cost is below the configured minimum"
    return None


def intervals_overlap(start, end, other_start, other_end):
    return start < other_end and other_start < end


def counted_commitments(commitments, simulated_now):
    """One current economic/assignment commitment per distinct leg.

    Completed > active > unexpired hold if the same leg occurs in several feeds.
    A hold is a driver-specific reservation, not an unassigned wallet-only hold.
    """
    priority = {"hold": 0, "active": 1, "completed": 2}
    distinct = {}
    for item in commitments:
        status = item["status"]
        if status == "hold" and (not item.get("expires_at") or datetime.fromisoformat(item["expires_at"]) <= simulated_now):
            continue
        existing = distinct.get(item["leg_id"])
        if existing is None or priority[status] > priority[existing["status"]]:
            distinct[item["leg_id"]] = item
    return list(distinct.values())
