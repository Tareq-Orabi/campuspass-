"""Five days of synthetic demand and bounded per-departure CP-SAT matching."""
from collections import defaultdict
from copy import deepcopy
from datetime import datetime, timedelta
from itertools import groupby
from time import monotonic


from .seed import AMMAN
from .sim_models import SimulationInput

WEEK_ID = "campus-week"


def week_fixture():
    sunday = datetime(2026, 12, 13, tzinfo=AMMAN)
    homes = [f"Area {n + 1}" for n in range(10)]
    campus = "AAU"
    locations = homes + [campus]
    drivers = [{
        "id": f"week-driver-{i + 1:02}", "name": f"Driver {i + 1:02}", "location": home,
        "available_from": sunday.replace(hour=6), "available_until": (sunday + timedelta(days=4)).replace(hour=19),
        "personal_daily_cap": 6 if i < 8 else 5,
    } for i, home in enumerate(homes)]
    matrix = []
    for i, origin in enumerate(locations):
        for j, destination in enumerate(locations):
            if i == j:
                continue
            metres = (2800 + 340 * abs((i if j == 10 else j) - 4) if 10 in (i, j)
                      else 650 + 310 * abs(i - j))
            matrix.append(dict(origin=origin, destination=destination, metres=metres, seconds=60 + metres // 8))
    requests, pay = [], []
    for day in range(5):
        for direction, hour in (("out", 7), ("back", 15)):
            for student in range(30):
                group, zone = divmod(student, 10)
                start = sunday + timedelta(days=day, hours=hour, minutes=15 + group * 50)
                flex = student % 4 == 0
                rid = f"week-{day + 1}-{direction}-{student + 1:02}"
                origin, destination = (homes[zone], campus) if direction == "out" else (campus, homes[zone])
                requests.append({
                    "id": rid, "order": len(requests), "student_name": f"Student {student + 1:02}",
                    "origin": origin, "destination": destination, "pickup_at": start,
                    "pickup_window_end": start + timedelta(minutes=10 if flex else 0),
                    "arrival_deadline": start + timedelta(minutes=39), "duration_seconds": (20 + zone % 5) * 60,
                    "ride_distance_metres": 11000 + 330 * zone, "mode": "flex" if flex else "standard",
                    "flex_accepted": flex, "preferred_driver_id": drivers[zone]["id"],
                })
                # Synthetic standing pay consent for three nearby drivers and a network backup.
                accepted = {zone, (zone + 1) % 10, (zone + 9) % 10, (zone + 4) % 10}
                for index in sorted(accepted):
                    pay.append(dict(driver_id=drivers[index]["id"], request_id=rid, accepted_payout_fils=3995))
    return SimulationInput.model_validate({
        "name": "Campus week · seed 1", "simulated_now": sunday - timedelta(hours=7),
        "requests": requests, "drivers": drivers, "accepted_pay": pay, "travel_matrix": matrix,
    })


def rolling_match(ctx, time_limit):
    """Overlapping departures form disjoint matching problems; carry full routes between waves."""
    from ortools.sat.python import cp_model
    from .sim_engine import day
    routes = deepcopy(ctx.fixed)
    deadline = monotonic() + time_limit
    statuses = []
    for _, requests in groupby(sorted(ctx.requests, key=lambda r: (r["pickup_at"], r["order"])), lambda r: r["pickup_at"]):
        wave = list(requests)
        candidates = []
        for request in wave:
            for driver in ctx.drivers:
                candidate, _ = ctx.insertion(driver, request, routes)
                if candidate:
                    candidates.append((request, candidate))
        model = cp_model.CpModel()
        by_request, by_driver = defaultdict(list), defaultdict(list)
        variables, costs = [], []
        for index, (r, c) in enumerate(candidates):
            did = c["driver"]["id"]
            var = model.new_bool_var(str(index))
            variables.append(var)
            by_request[r["id"]].append(var)
            by_driver[did].append(var)
            target = ctx.targets[(did, day(r["pickup_at"]))]
            costs.append(c["edge"]["seconds"] * 1000 + 100 * (c["count"] >= target)
                         + 10 * (did != r["preferred_driver_id"]) + ctx.opportunities(did, day(r["pickup_at"])))
        for group in (*by_request.values(), *by_driver.values()):
            model.add_at_most_one(group)
        reward = 1 + sum(sorted(costs, reverse=True)[:len(wave)])
        model.maximize(sum((reward - cost) * var for cost, var in zip(costs, variables)))
        solver = cp_model.CpSolver()
        solver.parameters.num_search_workers = 1
        solver.parameters.random_seed = 0
        remaining = deadline - monotonic()
        if remaining > 0:
            solver.parameters.max_time_in_seconds = min(0.25, remaining)
            status = solver.solve(model)
        else:
            status = cp_model.UNKNOWN
        if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            chosen = [c for (_, c), v in zip(candidates, variables) if solver.value(v)]
            statuses.append(solver.status_name(status))
        else:
            # Feasible deterministic incumbent for this disjoint wave.
            used_legs, used_drivers, chosen = set(), set(), []
            for r, c in sorted(candidates, key=lambda item: (item[1]["edge"]["seconds"], item[0]["order"], item[1]["driver"]["id"])):
                did = c["driver"]["id"]
                if r["id"] not in used_legs and did not in used_drivers:
                    chosen.append(c)
                    used_legs.add(r["id"])
                    used_drivers.add(did)
            statuses.append("DETERMINISTIC_FALLBACK")
        for c in chosen:
            routes[c["driver"]["id"]].insert(c["position"], c["node"])
    counts = {s: statuses.count(s) for s in sorted(set(statuses))}
    label = ", ".join(f"{n} waves {s}" for s, n in counts.items()) or "EMPTY"
    return routes, label, ["CP-SAT matches each overlapping pickup wave and carries positions, commitments and daily caps forward. Weekly global optimality is not asserted."]
