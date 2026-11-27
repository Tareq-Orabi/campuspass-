"""Assignment fixtures and hard-constraint regressions; no database writes."""
from copy import deepcopy
from datetime import datetime, timedelta
import unittest
from . import finance
from .eligibility import counted_commitments
from .sim_fixture import micro_fixture
from .sim_models import SimulationInput
from .sim_engine import compute, summarize


class SimulationTests(unittest.TestCase):
    def setUp(self):
        self.source = micro_fixture().model_dump(mode="json")

    def run_method(self, source=None, method="optimized"):
        snapshot = SimulationInput.model_validate(source or self.source).model_dump(mode="json")
        before = deepcopy(snapshot)
        result = compute(snapshot, method)
        self.assertEqual(snapshot, before, "Simulation mutated its inputs")
        totals, impact = summarize(snapshot, result["assignments"], result["unserved"])
        return result, totals, impact

    def one_driver(self, source):
        source["drivers"] = source["drivers"][:1]
        source["accepted_pay"] = [p for p in source["accepted_pay"] if p["driver_id"] == source["drivers"][0]["id"]]
        return source

    def test_micro_fixture_exact_totals_and_per_driver_savings(self):
        baseline, b, bi = self.run_method(method="baseline")
        optimized, o, oi = self.run_method()
        self.assertEqual([(r["driver_name"], r["student_name"]) for r in baseline["assignments"]], [("Khaled", "Ahmed"), ("Omar", "Sara")])
        self.assertEqual([(r["driver_name"], r["student_name"]) for r in optimized["assignments"]], [("Omar", "Ahmed"), ("Khaled", "Sara")])
        self.assertEqual((b["pickup_distance_metres"], b["pickup_duration_seconds"], b["pickup_cost_fils"]), (12000, 1440, 960))
        self.assertEqual((o["pickup_distance_metres"], o["pickup_duration_seconds"], o["pickup_cost_fils"]), (6000, 720, 480))
        savings = {d["driver_name"]: d["pickup_cost_fils"] - next(x["pickup_cost_fils"] for x in oi if x["driver_id"] == d["driver_id"]) for d in bi}
        self.assertEqual(savings, {"Khaled": 80, "Omar": 400})
        self.assertEqual(optimized["method"], "ortools_cp_sat")
        self.assertTrue(all(s == "OPTIMAL" for s in optimized["solver_status"].split(" / ")))

    def test_baseline_stable_request_order(self):
        source = deepcopy(self.source)
        source["requests"].reverse()
        result, _, _ = self.run_method(source, "baseline")
        self.assertEqual(result["assignments"][0]["student_name"], "Ahmed")
        self.assertEqual(result["assignments"][0]["driver_name"], "Khaled")

    def test_repositioning_conflict_blocks_second_ride(self):
        source = self.one_driver(deepcopy(self.source))
        source["requests"][1].update(pickup_at="2026-12-13T08:00:00+03:00",
                                      pickup_window_end="2026-12-13T08:00:00+03:00",
                                      arrival_deadline="2026-12-13T09:00:00+03:00")
        for method in ("baseline", "optimized"):
            with self.subTest(method=method):
                result, totals, _ = self.run_method(source, method)
                self.assertEqual(totals["served_requests"], 1)
                self.assertTrue(result["unserved"])

    def test_existing_future_commitment_reserves_capacity(self):
        source = self.one_driver(deepcopy(self.source))
        source["commitments"] = [{
            "leg_id": "existing-leg", "driver_id": "experiment-khaled", "origin": "ahmed", "destination": "campus",
            "pickup_at": "2026-12-13T07:30:00+03:00", "end_at": "2026-12-13T07:50:00+03:00", "status": "active",
        }]
        for method in ("baseline", "optimized"):
            _, totals, _ = self.run_method(source, method)
            self.assertEqual(totals["served_requests"], 0)

    def test_invalid_existing_commitment_chain_is_rejected_by_both(self):
        source = self.one_driver(deepcopy(self.source))
        source["commitments"] = [{
            "leg_id": "impossible-existing-leg", "driver_id": "experiment-khaled", "origin": "ahmed", "destination": "campus",
            "pickup_at": "2026-12-13T07:01:00+03:00", "end_at": "2026-12-13T07:21:00+03:00", "status": "active",
        }]
        for method in ("baseline", "optimized"):
            with self.subTest(method=method), self.assertRaisesRegex(ValueError, "Existing commitment chain"):
                self.run_method(source, method)

    def test_opted_in_flex_makes_repositioning_feasible_and_priced(self):
        source = self.one_driver(deepcopy(self.source))
        source["requests"][1].update(pickup_at="2026-12-13T08:00:00+03:00",
                                      pickup_window_end="2026-12-13T08:10:00+03:00",
                                      arrival_deadline="2026-12-13T09:00:00+03:00", mode="flex", flex_accepted=True)
        for method in ("baseline", "optimized"):
            with self.subTest(method=method):
                result, totals, _ = self.run_method(source, method)
                self.assertEqual(totals["served_requests"], 2)
                sara = next(a for a in result["assignments"] if a["student_name"] == "Sara")
                self.assertEqual(sara["pickup_at"], "2026-12-13T08:10:00+03:00")
                self.assertEqual(sara["pickup_origin"], "campus")
                self.assertEqual(sara["predecessor_leg_id"], "experiment-ahmed")
                self.assertEqual(sara["pickup_duration_seconds"], 900)
                self.assertEqual(sara["pickup_cost_fils"], 640)

    def test_seventh_leg_rejected_at_six_cap(self):
        source = self.one_driver(deepcopy(self.source))
        source["requests"] = source["requests"][:1]
        source["accepted_pay"] = [p for p in source["accepted_pay"] if p["request_id"] == source["requests"][0]["id"]]
        source["commitments"] = [{
            "leg_id": f"completed-{i}", "driver_id": "experiment-khaled", "origin": "ahmed", "destination": "campus",
            "pickup_at": f"2026-12-13T0{i}:00:00+03:00", "end_at": f"2026-12-13T0{i}:20:00+03:00", "status": "completed",
        } for i in range(6)]
        # Duplicate feed entries for one leg cannot be counted twice.
        source["commitments"].append(source["commitments"][0] | {"status": "active"})
        source["commitments"].append(source["commitments"][0] | {"status": "hold", "expires_at": "2026-12-13T20:00:00+03:00"})
        for method in ("baseline", "optimized"):
            with self.subTest(method=method):
                result, totals, _ = self.run_method(source, method)
                self.assertEqual(totals["served_requests"], 0)
                self.assertTrue(any("daily cap" in reason for reason in result["unserved"][0]["reasons"]))

    def test_commitments_count_once_with_amman_day_and_expiry(self):
        clock = datetime.fromisoformat(self.source["simulated_now"])
        c = {"leg_id": "one", "driver_id": "experiment-khaled", "status": "completed",
             "origin": "ahmed", "destination": "campus", "pickup_at": "2026-12-12T23:30:00+00:00", "end_at": "2026-12-13T00:00:00+00:00"}
        from .sim_engine import Context
        source = deepcopy(self.source)
        source["commitments"] = [c, c | {"status": "active"}, c | {"status": "hold", "expires_at": self.source["simulated_now"]},
                                 c | {"leg_id": "expired", "status": "hold", "expires_at": "2026-12-13T06:00:00+03:00"}]
        self.assertEqual(len(counted_commitments(source["commitments"], clock)), 1)
        context = Context(source)
        self.assertEqual(context.existing_count("experiment-khaled", "2026-12-13"), 1)
        self.assertEqual(context.existing_count("experiment-khaled", "2026-12-12"), 0)

    def test_comparable_opportunity_fairness_and_configurable_tolerance(self):
        source = deepcopy(self.source)
        source["requests"] = source["requests"][:1]
        source["accepted_pay"] = [p for p in source["accepted_pay"] if p["request_id"] == "experiment-ahmed"]
        source["opportunities"] = [{"leg_id": f"opportunity-{i}", "driver_id": "experiment-khaled",
                                    "service_day": "2026-12-13", "suitable": True} for i in range(5)]
        result, _, _ = self.run_method(source)
        self.assertEqual(result["assignments"][0]["driver_name"], "Omar")
        source["settings"]["extra_pickup_tolerance_seconds"] = 0
        result, _, _ = self.run_method(source)
        self.assertEqual(result["assignments"][0]["driver_name"], "Khaled")

    def test_continuity_is_soft_within_comparable_tolerance(self):
        source = deepcopy(self.source)
        source["requests"] = source["requests"][:1]
        source["requests"][0]["preferred_driver_id"] = "experiment-omar"
        source["accepted_pay"] = [p for p in source["accepted_pay"] if p["request_id"] == "experiment-ahmed"]
        result, _, _ = self.run_method(source)
        self.assertEqual(result["assignments"][0]["driver_name"], "Omar")
        source["settings"]["extra_pickup_tolerance_seconds"] = 0
        result, _, _ = self.run_method(source)
        self.assertEqual(result["assignments"][0]["driver_name"], "Khaled")

    def test_accepted_pay_and_availability_are_hard(self):
        source = deepcopy(self.source)
        source["accepted_pay"] = []
        for method in ("baseline", "optimized"):
            _, totals, _ = self.run_method(source, method)
            self.assertEqual(totals["served_requests"], 0)
        source = deepcopy(self.source)
        for d in source["drivers"]:
            d["available_from"] = "2026-12-13T08:00:00+03:00"
        _, totals, _ = self.run_method(source)
        self.assertEqual(totals["served_requests"], 0)

    def test_three_hour_gap_is_optional_only(self):
        source = self.one_driver(deepcopy(self.source))
        source["requests"][1].update(pickup_at="2026-12-13T09:00:00+03:00", pickup_window_end="2026-12-13T09:00:00+03:00",
                                      arrival_deadline="2026-12-13T10:00:00+03:00")
        _, totals, _ = self.run_method(source)
        self.assertEqual(totals["served_requests"], 2)
        source["settings"]["three_hour_gap_comparison"] = True
        _, totals, _ = self.run_method(source)
        self.assertEqual(totals["served_requests"], 1)

    def test_above_target_assignment_records_real_benefit_within_cap(self):
        source = deepcopy(self.source)
        first = source["requests"][0]
        source["requests"] = [first | {"id": f"leg-{i}", "order": i, "student_name": f"Student {i}",
                                      "pickup_at": f"2026-12-13T{h}:30:00+03:00",
                                      "pickup_window_end": f"2026-12-13T{h}:30:00+03:00",
                                      "arrival_deadline": f"2026-12-13T{int(h)+1:02d}:15:00+03:00"}
                              for i, h in enumerate(["07", "09", "11", "13"])]
        source["drivers"][0]["available_until"] = "2026-12-13T12:00:00+03:00"
        source["drivers"][1]["available_from"] = "2026-12-13T12:00:00+03:00"
        source["accepted_pay"] = [{"driver_id": d["id"], "request_id": r["id"], "accepted_payout_fils": 3995}
                                  for d in source["drivers"] for r in source["requests"]]
        for method in ("baseline", "optimized"):
            result, totals, _ = self.run_method(source, method)
            self.assertEqual(totals["served_requests"], 4)
            above = [r for r in result["assignments"] if r["above_target"]]
            self.assertTrue(above)
            self.assertTrue(all(r["above_target_benefit"] and r["daily_count_after"] <= r["personal_daily_cap"] for r in above))

    def test_totals_and_finance_are_computed_from_rows_not_expected_constants(self):
        result, totals, _ = self.run_method()
        result["assignments"][0]["pickup_distance_metres"] += 123
        changed, _ = summarize(self.source, result["assignments"], result["unserved"])
        self.assertEqual(changed["pickup_distance_metres"], totals["pickup_distance_metres"] + 123)
        self.assertTrue(finance.fixture()["verified"])


if __name__ == "__main__":
    unittest.main()
