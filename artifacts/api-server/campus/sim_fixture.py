"""Independent assignment fixture; not the illustrative pricing fixture."""
from .sim_models import SimulationInput

DATASET_ID = "assignment-micro-fixture"


def micro_fixture(tolerance=120, three_hour_gap=False):
    start = "2026-12-13T"
    requests = [{
        "id": f"experiment-{name.lower()}", "order": i, "student_name": name,
        "origin": name.lower(), "destination": "campus",
        "pickup_at": start + "07:30:00+03:00", "pickup_window_end": start + "07:30:00+03:00",
        "arrival_deadline": start + "08:15:00+03:00",
        "duration_seconds": duration, "ride_distance_metres": distance, "fare_fils": 4700,
    } for i, (name, duration, distance) in enumerate([("Ahmed", 1200, 15000), ("Sara", 1500, 17000)])]
    drivers = [{
        "id": f"experiment-{name.lower()}", "name": name, "location": name.lower(),
        "available_from": start + "07:00:00+03:00", "available_until": start + "20:00:00+03:00",
        "personal_daily_cap": 6, "cap_accepted": True,
    } for name in ("Khaled", "Omar")]
    matrix = [{"origin": driver, "destination": student, "metres": metres, "seconds": seconds}
              for driver, student, metres, seconds in [
                  ("khaled", "ahmed", 3000, 360), ("khaled", "sara", 2000, 240),
                  ("omar", "ahmed", 4000, 480), ("omar", "sara", 9000, 1080),
                  ("campus", "ahmed", 8000, 900), ("campus", "sara", 8000, 900),
              ]]
    return SimulationInput.model_validate({
        "name": "Ahmed / Sara — independent assignment micro fixture",
        "simulated_now": start + "06:50:00+03:00",
        "requests": requests, "drivers": drivers, "travel_matrix": matrix,
        "accepted_pay": [{"driver_id": d["id"], "request_id": r["id"], "accepted_payout_fils": 3995}
                         for d in drivers for r in requests],
        "settings": {"extra_pickup_tolerance_seconds": tolerance, "three_hour_gap_comparison": three_hour_gap},
    })
