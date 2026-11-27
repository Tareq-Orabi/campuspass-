"""Pure time-aware assignment engine. Never imports or mutates the live store."""
from collections import defaultdict
from copy import deepcopy
from datetime import datetime, timedelta
from math import ceil
from functools import lru_cache
from time import monotonic
from ortools.sat.python import cp_model
from .eligibility import counted_commitments, driver_error
from .finance import price
from .seed import AMMAN


def dt(value):
    return datetime.fromisoformat(value).astimezone(AMMAN)


@lru_cache(maxsize=8192)
def sec(value):
    return int(dt(value).timestamp())


def iso(seconds):
    return datetime.fromtimestamp(seconds, AMMAN).isoformat()


@lru_cache(maxsize=8192)
def day(value):
    return dt(value).date().isoformat()


class Context:
    def __init__(self, snapshot):
        self.s = deepcopy(snapshot)
        self.settings = self.s["settings"]
        self.requests = sorted(self.s["requests"], key=lambda r: (r["order"], r["id"]))
        self.drivers = sorted(self.s["drivers"], key=lambda d: d["id"])
        self.request_by_id = {r["id"]: r for r in self.requests}
        self.driver_by_id = {d["id"]: d for d in self.drivers}
        self.matrix = {(e["origin"], e["destination"]): e for e in self.s["travel_matrix"]}
        self.pay = {(p["driver_id"], p["request_id"]): p["accepted_payout_fils"] for p in self.s["accepted_pay"]}
        self.commitments = counted_commitments(self.s["commitments"], dt(self.s["simulated_now"]))
        self.committed_ids = {c["leg_id"] for c in self.commitments}
        self.counts = defaultdict(set)
        for c in self.commitments:
            self.counts[(c["driver_id"], day(c["pickup_at"]))].add(c["leg_id"])
        self.starts, self.fixed = {}, {}
        clock = sec(self.s["simulated_now"])
        for driver in self.drivers:
            history = [c for c in self.commitments if c["driver_id"] == driver["id"] and sec(c["pickup_at"]) < clock]
            latest = max(history, key=lambda c: sec(c["end_at"]), default=None)
            self.starts[driver["id"]] = {
                "end": max(clock, sec(driver["available_from"]), sec(latest["end_at"]) if latest else 0),
                "destination": latest["destination"] if latest else driver["location"],
                "id": latest["leg_id"] if latest else None,
            }
            self.fixed[driver["id"]] = sorted([
                {"id": c["leg_id"], "origin": c["origin"], "destination": c["destination"],
                 "start": sec(c["pickup_at"]), "end": sec(c["end_at"]), "fixed": True}
                for c in self.commitments if c["driver_id"] == driver["id"] and sec(c["pickup_at"]) >= clock
            ], key=lambda n: (n["start"], n["id"]))
            previous = self.starts[driver["id"]]
            for fixed in self.fixed[driver["id"]]:
                travel = self.edge(previous["destination"], fixed["origin"])
                if travel is None or previous["end"] + travel["seconds"] + self.buffer > fixed["start"] or fixed["end"] > sec(driver["available_until"]):
                    raise ValueError("Existing commitment chain is infeasible under availability, repositioning and buffer; correct the input snapshot")
                previous = fixed
        self.targets = self.distribution_targets()

    def edge(self, origin, destination):
        if origin == destination:
            return {"origin": origin, "destination": destination, "metres": 0, "seconds": 0}
        return self.matrix.get((origin, destination))

    def breakdown(self, request, edge):
        cost = (edge["metres"] * self.settings["pickup_cost_fils_per_km"] + 999) // 1000
        return price(request["fare_fils"], self.settings["commission_bps"],
                     self.settings["driver_operating_cost_fils"], cost, self.settings["platform_variable_cost_fils"])

    def eligible(self, driver, request, edge):
        if request["id"] in self.committed_ids:
            return "Leg is already completed, active or held; it cannot be assigned again"
        if not driver["cap_accepted"]:
            return "Driver has not accepted a personal daily cap"
        if edge is None:
            return "Missing repositioning travel-matrix edge"
        breakdown = self.breakdown(request, edge)
        error = driver_error(driver, self.settings, breakdown)
        if error:
            return error
        if self.pay.get((driver["id"], request["id"])) != breakdown["payout_fils"]:
            return "Applicable payout has not been accepted by this driver"
        return None

    def existing_count(self, driver_id, service_day):
        return len(self.counts[(driver_id, service_day)])

    def distribution_targets(self):
        """Demand/availability-derived target, never a hard personal limit."""
        days = {day(r["pickup_at"]) for r in self.requests}
        result = {}
        for service_day in days:
            requests = [r for r in self.requests if day(r["pickup_at"]) == service_day]
            demand_ids = {r["id"] for r in requests}
            demand_ids.update(c["leg_id"] for c in self.commitments if day(c["pickup_at"]) == service_day)
            available = [d for d in self.drivers if d["eligible"] and d["status"] == "available" and d["capacity"] > 0 and d["cap_accepted"]
                         and any(sec(d["available_from"]) <= sec(r["pickup_window_end"])
                                 and sec(d["available_until"]) >= sec(r["pickup_at"]) + r["duration_seconds"]
                                 and any(self.eligible(d, r, edge) is None for origin in
                                         {self.starts[d["id"]]["destination"]} | {c["destination"] for c in self.fixed[d["id"]]}
                                         if (edge := self.edge(origin, r["origin"])) is not None)
                                 for r in requests)]
            target = ceil(len(demand_ids) / max(1, len(available)))
            for driver in self.drivers:
                result[(driver["id"], service_day)] = min(target, driver["personal_daily_cap"])
        return result

    def opportunities(self, driver_id, service_day):
        date = datetime.fromisoformat(service_day).date()
        week_start = date - timedelta(days=(date.weekday() + 1) % 7)
        week_end = week_start + timedelta(days=7)
        return len({o["leg_id"] for o in self.s["opportunities"] if o["driver_id"] == driver_id and o["suitable"]
                    and week_start <= datetime.fromisoformat(o["service_day"]).date() < week_end})

    @property
    def buffer(self):
        return self.settings["dispatch_buffer_seconds"]

    def insertion(self, driver, request, routes):
        """Earliest feasible insertion without moving an existing pickup."""
        rid, did, service_day = request["id"], driver["id"], day(request["pickup_at"])
        route = routes[did]
        count = self.existing_count(did, service_day) + sum(not n["fixed"] and day(iso(n["start"])) == service_day for n in route)
        if count >= driver["personal_daily_cap"]:
            return None, "Personal daily cap reached"
        best, reasons = None, []
        earliest_end = sec(request["pickup_at"]) + request["duration_seconds"]
        for position in range(len(route) + 1):
            if position < len(route) and earliest_end + self.buffer > route[position]["start"]:
                reasons.append("Overlapping ride or repositioning buffer")
                continue
            prev = route[position - 1] if position else self.starts[did]
            edge = self.edge(prev["destination"], request["origin"])
            error = self.eligible(driver, request, edge)
            if error:
                reasons.append(error)
                continue
            start = max(sec(request["pickup_at"]), self.starts[did]["end"], prev["end"] + edge["seconds"] + self.buffer)
            end = start + request["duration_seconds"]
            if start > sec(request["pickup_window_end"]) or end > sec(request["arrival_deadline"]) or end > sec(driver["available_until"]):
                reasons.append("Availability, previous ride end + repositioning + buffer, pickup window or arrival deadline conflict")
                continue
            if self.settings["three_hour_gap_comparison"] and prev["id"] and start - prev["end"] < 10800:
                reasons.append("Optional three-hour comparison gap")
                continue
            if position < len(route):
                nxt = route[position]
                onward = self.edge(request["destination"], nxt["origin"])
                if onward is None or end + onward["seconds"] + self.buffer > nxt["start"]:
                    reasons.append("Cannot reposition to the next fixed/assigned ride before pickup")
                    continue
                if self.settings["three_hour_gap_comparison"] and nxt["start"] - end < 10800:
                    reasons.append("Optional three-hour comparison gap")
                    continue
                if not nxt["fixed"]:
                    next_request = self.request_by_id[nxt["id"]]
                    if self.eligible(driver, next_request, onward):
                        reasons.append("Insertion would violate accepted pay or contribution on the next ride")
                        continue
            node = {"id": rid, "origin": request["origin"], "destination": request["destination"],
                    "start": start, "end": end, "fixed": False}
            candidate = {"driver": driver, "node": node, "position": position, "edge": edge, "count": count}
            if best is None or (edge["seconds"], edge["metres"], start, position) < (best["edge"]["seconds"], best["edge"]["metres"], best["node"]["start"], best["position"]):
                best = candidate
        return best, "; ".join(sorted(set(reasons))) or "No feasible insertion"


def baseline(ctx):
    routes = deepcopy(ctx.fixed)
    for request in ctx.requests:
        candidates = [candidate for d in ctx.drivers if (candidate := ctx.insertion(d, request, routes)[0])]
        if not candidates:
            continue
        # Strict nearest-first; soft preferences only break equal travel choices.
        best = min(candidates, key=lambda c: (
            c["edge"]["seconds"], c["edge"]["metres"],
            c["count"] >= ctx.targets[(c["driver"]["id"], day(request["pickup_at"]))],
            c["driver"]["id"] != request["preferred_driver_id"] if request["preferred_driver_id"] else False,
            ctx.opportunities(c["driver"]["id"], day(request["pickup_at"])), c["driver"]["id"],
        ))
        routes[best["driver"]["id"]].insert(best["position"], best["node"])
    return routes, "BASELINE_DETERMINISTIC", ["Stable request order; nearest feasible pickup seconds, then metres; equal-travel ties use target, continuity and weekly opportunity."]


def optimize(ctx, time_limit):
    """CP-SAT driver paths with exact selected predecessor travel."""
    began = monotonic()
    model = cp_model.CpModel()
    picked, starts, nodes, arcs = {}, {}, {}, []
    request_vars = defaultdict(list)
    for driver in ctx.drivers:
        did = driver["id"]
        driver_nodes = {}
        for fixed in ctx.fixed[did]:
            key = fixed["id"]
            driver_nodes[key] = fixed | {"duration": fixed["end"] - fixed["start"], "request": None}
            picked[(did, key)] = model.new_constant(1)
            starts[(did, key)] = model.new_constant(fixed["start"])
        for request in ctx.requests:
            if request["id"] in ctx.committed_ids:
                continue
            key = request["id"]
            lo, hi = sec(request["pickup_at"]), min(sec(request["pickup_window_end"]), sec(request["arrival_deadline"]) - request["duration_seconds"],
                                                   sec(driver["available_until"]) - request["duration_seconds"])
            if hi < lo:
                continue
            driver_nodes[key] = {"id": key, "origin": request["origin"], "destination": request["destination"],
                                 "duration": request["duration_seconds"], "request": request}
            picked[(did, key)] = model.new_bool_var(f"x:{did}:{key}")
            starts[(did, key)] = model.new_int_var(lo, hi, f"t:{did}:{key}")
            request_vars[key].append(picked[(did, key)])
        nodes[did] = driver_nodes
        incoming, outgoing = defaultdict(list), defaultdict(list)
        sources, sinks = [], []
        for key, node in driver_nodes.items():
            # Source and inter-leg arcs price the ACTUAL predecessor, not the driver's morning location repeatedly.
            for previous_key in [None] + [p for p in driver_nodes if p != key]:
                previous = driver_nodes.get(previous_key) if previous_key is not None else None
                origin = previous["destination"] if previous else ctx.starts[did]["destination"]
                edge = ctx.edge(origin, node["origin"])
                if edge is None or (node["request"] and ctx.eligible(driver, node["request"], edge)):
                    continue
                arc = model.new_bool_var(f"arc:{did}:{previous_key}:{key}")
                incoming[key].append(arc)
                if previous is None:
                    sources.append(arc)
                    model.add(starts[(did, key)] >= ctx.starts[did]["end"] + edge["seconds"] + ctx.buffer).only_enforce_if(arc)
                    if ctx.settings["three_hour_gap_comparison"] and ctx.starts[did]["id"]:
                        model.add(starts[(did, key)] >= ctx.starts[did]["end"] + 10800).only_enforce_if(arc)
                else:
                    outgoing[previous_key].append(arc)
                    model.add(starts[(did, key)] >= starts[(did, previous_key)] + previous["duration"] + edge["seconds"] + ctx.buffer).only_enforce_if(arc)
                    if ctx.settings["three_hour_gap_comparison"]:
                        model.add(starts[(did, key)] >= starts[(did, previous_key)] + previous["duration"] + 10800).only_enforce_if(arc)
                arcs.append({"var": arc, "did": did, "to": key, "from": previous_key, "edge": edge, "request": node["request"]})
            sink = model.new_bool_var(f"sink:{did}:{key}")
            outgoing[key].append(sink)
            sinks.append(sink)
            model.add(starts[(did, key)] + node["duration"] <= sec(driver["available_until"])).only_enforce_if(picked[(did, key)])
        for key in driver_nodes:
            model.add(sum(incoming[key]) == picked[(did, key)])
            model.add(sum(outgoing[key]) == picked[(did, key)])
        model.add(sum(sources) == sum(sinks))
        model.add(sum(sources) <= 1)
        for service_day in {day(r["pickup_at"]) for r in ctx.requests}:
            variables = [picked[(did, key)] for key, node in driver_nodes.items() if node["request"] and day(node["request"]["pickup_at"]) == service_day]
            model.add(sum(variables) <= max(0, driver["personal_daily_cap"] - ctx.existing_count(did, service_day)))
    for variables in request_vars.values():
        model.add(sum(variables) <= 1)
    served = sum(x for values in request_vars.values() for x in values)
    pickup = sum(a["edge"]["seconds"] * a["var"] for a in arcs if a["request"])
    solver = cp_model.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.random_seed = 0
    statuses = []

    def solve_stage():
        remaining = time_limit - (monotonic() - began)
        if remaining <= 0:
            return None
        solver.parameters.max_time_in_seconds = max(0.001, remaining / max(1, 3 - len(statuses)))
        status = solver.solve(model)
        statuses.append(solver.status_name(status))
        if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            return None
        return {did: sorted([
            {"id": key, "origin": node["origin"], "destination": node["destination"],
             "start": solver.value(starts[(did, key)]), "end": solver.value(starts[(did, key)]) + node["duration"],
             "fixed": node["request"] is None}
            for key, node in driver_nodes.items() if solver.value(picked[(did, key)])
        ], key=lambda n: (n["start"], n["id"])) for did, driver_nodes in nodes.items()}

    model.maximize(served)
    best = solve_stage()
    if best is None:
        return deepcopy(ctx.fixed), " / ".join(statuses) or "TIME_LIMIT", ["No CP-SAT feasible incumbent found; no heuristic result is labelled as optimized."]
    count = int(solver.value(served))
    model.add(served == count)
    model.minimize(pickup)
    second = solve_stage()
    notes = [f"CP-SAT served tier fixed at {count}; staged total wall-clock limit {time_limit:g}s."]
    if second is not None:
        best = second
        minimum_pickup = int(solver.value(pickup))
        tolerance = ctx.settings["extra_pickup_tolerance_seconds"]
        model.add(pickup <= minimum_pickup + tolerance * count)
        reference = {}
        for a in arcs:
            if a["request"] and solver.value(a["var"]):
                reference[a["to"]] = a["edge"]["seconds"]
        for key, variables in request_vars.items():
            legs = [a for a in arcs if a["request"] and a["to"] == key]
            default = min((a["edge"]["seconds"] for a in legs), default=0)
            model.add(sum(a["edge"]["seconds"] * a["var"] for a in legs) <= (reference.get(key, default) + tolerance) * sum(variables))
        fair_terms = []
        for index, driver in enumerate(ctx.drivers):
            did = driver["id"]
            for service_day in {day(r["pickup_at"]) for r in ctx.requests}:
                variables = [picked[(did, key)] for key, node in nodes[did].items()
                             if node["request"] and day(node["request"]["pickup_at"]) == service_day]
                excess = model.new_int_var(0, len(ctx.requests) + 120, f"excess:{did}:{service_day}")
                model.add(excess >= ctx.existing_count(did, service_day) + sum(variables) - ctx.targets[(did, service_day)])
                fair_terms.append(excess * 100000000)
                fair_terms.extend(x * (ctx.opportunities(did, service_day) * 100 + index) for x in variables)
            for key, node in nodes[did].items():
                request = node["request"]
                if request and request["preferred_driver_id"] and request["preferred_driver_id"] != did:
                    fair_terms.append(picked[(did, key)] * 1000000)
        # Fairness cannot change served count; extra pickup stays inside explicit comparable tolerances.
        model.minimize(sum(fair_terms) * 100000 + pickup)
        third = solve_stage()
        if third is not None:
            best = third
        notes.append(f"Fairness/continuity may add at most {tolerance}s per comparable leg and {tolerance * count}s overall versus the minimum-pickup incumbent.")
    return best, " / ".join(statuses), notes


def assignment_rows(ctx, routes):
    result = []
    for driver in ctx.drivers:
        did, counts = driver["id"], defaultdict(int)
        previous = ctx.starts[did]
        for node in routes[did]:
            if not node["fixed"]:
                request = ctx.request_by_id[node["id"]]
                edge = ctx.edge(previous["destination"], node["origin"])
                breakdown = ctx.breakdown(request, edge)
                service_day = day(iso(node["start"]))
                counts[service_day] += 1
                existing = ctx.existing_count(did, service_day)
                total = existing + counts[service_day]
                target = ctx.targets[(did, service_day)]
                above = total > target
                benefit = None
                if above:
                    others = []
                    for other in ctx.drivers:
                        if other["id"] != did:
                            alternative, _ = ctx.insertion(other, request, routes)
                            if alternative:
                                others.append(alternative)
                    if not others:
                        benefit = "Coverage benefit: serves one additional feasible leg; no other driver can insert it into this result within hard constraints."
                    else:
                        best_alt = min(others, key=lambda c: c["edge"]["seconds"])
                        saved = best_alt["edge"]["seconds"] - edge["seconds"]
                        benefit = (f"Pickup benefit: {saved} fewer unpaid pickup seconds than the best feasible alternative." if saved > 0 else
                                   "Continuity benefit within the configured comparable-pickup tolerance." if request["preferred_driver_id"] == did else
                                   f"Fair-opportunity/coverage benefit: served this leg with {ctx.opportunities(did, service_day)} suitable weekly opportunities while retaining all other assignments.")
                result.append({
                    "request_id": request["id"], "driver_id": did, "driver_name": driver["name"],
                    "student_name": request["student_name"], "service_day": service_day,
                    "pickup_at": iso(node["start"]), "end_at": iso(node["end"]),
                    "predecessor_leg_id": previous["id"], "pickup_origin": previous["destination"],
                    "pickup_distance_metres": edge["metres"], "pickup_duration_seconds": edge["seconds"],
                    "pickup_cost_fils": breakdown["pickup_cost_fils"], "price": breakdown,
                    "existing_daily_count": existing, "daily_count_after": total, "personal_daily_cap": driver["personal_daily_cap"],
                    "distribution_target": target, "above_target": above, "above_target_benefit": benefit,
                    "suitable_weekly_opportunities": ctx.opportunities(did, service_day),
                    "continuity_preferred": request["preferred_driver_id"] == did,
                    "decision_note": "Simulation proposal only. Accepted pay and personal cap checked; no commitment, hold, capture or payout was written.",
                })
            previous = node
    return sorted(result, key=lambda a: (ctx.request_by_id[a["request_id"]]["order"], a["request_id"]))


def compute(snapshot, method, time_limit=3):
    began = monotonic()
    ctx = Context(snapshot)
    if method == "baseline":
        routes, status, notes = baseline(ctx)
        actual_method = "baseline_nearest"
    elif snapshot.get("dataset_id") == "campus-week":
        from .campus_week import rolling_match
        routes, status, notes = rolling_match(ctx, time_limit)
        actual_method = "rolling_wave_cp_sat"
    else:
        routes, status, notes = optimize(ctx, time_limit)
        actual_method = "ortools_cp_sat"
    rows = assignment_rows(ctx, routes)
    served = {r["request_id"] for r in rows}
    unserved = []
    for request in ctx.requests:
        if request["id"] not in served:
            reasons = []
            for driver in ctx.drivers:
                candidate, reason = ctx.insertion(driver, request, routes)
                reasons.append(f"{driver['name']}: {reason}" if candidate is None else f"{driver['name']}: global assignment trade-off or solver time limit")
            unserved.append({"request_id": request["id"], "reasons": sorted(set(reasons))})
    return {
        "method": actual_method, "status": "solver_limited" if any(word in status for word in ("UNKNOWN", "INFEASIBLE", "MODEL_INVALID", "TIME_LIMIT")) else "completed",
        "solver_status": status, "elapsed_seconds": round(monotonic() - began, 6),
        "assignments": rows, "unserved": unserved,
        "policy_notes": notes + [
            "Personal accepted daily caps are hard; distinct completed/active/unexpired-held legs are counted once on the Amman pickup day.",
            "Distribution target is a soft ceiling derived from unique demand and available drivers; above-target rows record their benefit.",
            "Pickup costs are rounded up to integer fils at the snapshot's rate. Finance-service additional AI cost remains null.",
            "Three-hour separation is an optional comparison policy only: " + str(ctx.settings["three_hour_gap_comparison"]),
        ],
    }


def summarize(snapshot, rows, unserved):
    """Every displayed/persisted total is re-derived from assignment rows."""
    totals = {
        "served_requests": len(rows), "unserved_requests": len({r["id"] for r in snapshot["requests"]} - {r["request_id"] for r in rows}),
        "pickup_distance_metres": sum(r["pickup_distance_metres"] for r in rows),
        "pickup_duration_seconds": sum(r["pickup_duration_seconds"] for r in rows),
        "pickup_cost_fils": sum(r["pickup_cost_fils"] for r in rows),
        "fares_fils": sum(r["price"]["fare_fils"] for r in rows),
        "payouts_fils": sum(r["price"]["payout_fils"] for r in rows),
        "driver_contribution_fils": sum(r["price"]["driver_contribution_fils"] for r in rows),
        "platform_contribution_before_ai_fils": sum(r["price"]["platform_contribution_before_ai_fils"] for r in rows),
        "additional_ai_cost_fils": None,
    }
    impact = []
    for driver in snapshot["drivers"]:
        items = [r for r in rows if r["driver_id"] == driver["id"]]
        impact.append({
            "driver_id": driver["id"], "driver_name": driver["name"], "assigned_legs": len(items),
            "pickup_distance_metres": sum(r["pickup_distance_metres"] for r in items),
            "pickup_duration_seconds": sum(r["pickup_duration_seconds"] for r in items),
            "pickup_cost_fils": sum(r["pickup_cost_fils"] for r in items),
            "payout_fils": sum(r["price"]["payout_fils"] for r in items),
            "driver_contribution_fils": sum(r["price"]["driver_contribution_fils"] for r in items),
            "suitable_weekly_opportunities": max((r["suitable_weekly_opportunities"] for r in items), default=0),
            "above_target_assignments": sum(r["above_target"] for r in items),
        })
    return totals, impact
