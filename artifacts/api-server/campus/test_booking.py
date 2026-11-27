"""Pure domain tests; no live wallet or database writes."""
import copy
import unittest
from datetime import timedelta
from fastapi import HTTPException
from pydantic import ValidationError
from . import booking, finance
from .models import DemoState, PlanInput, TripAction
from .seed import initial_state, trip_pair


class BookingTests(unittest.TestCase):
    def setUp(self):
        self.state = initial_state()
        self.state["clock_now"] = "2026-12-05T17:00:00+03:00"
        booking.upgrade(self.state)
        self.plan = self.state["plans"][0]
        self.legs = trip_pair(self.plan, "2026-12-06")
        self.state["trips"].extend(self.legs)
        booking.add_offers(self.state, self.legs)
        self.trip = self.legs[0]

    def action(self, name, trip=None, **kwargs):
        trip = trip or self.trip
        offer = booking.current_offer(self.state, trip)
        defaults = {"action": name, "request_key": "unit-" + name, "offer_id": offer["id"]}
        defaults.update(kwargs)
        booking.execute(self.state, trip, TripAction(**defaults))

    def book(self, trip=None):
        trip = trip or self.trip
        offer = booking.current_offer(self.state, trip)
        self.action("accept_price", trip, accepted_amount_fils=4700)
        self.action("accept_payout", trip, driver_id=offer["proposed_driver_id"], accepted_amount_fils=3995)

    def confirm_evening(self):
        self.state["clock_now"] = self.trip["evening_opens_at"]
        self.action("evening_confirm")

    def dispatch(self):
        self.confirm_evening()
        self.state["clock_now"] = self.trip["final_deadline"]
        self.action("final_confirm", driver_id=self.trip["driver_id"])
        self.action("dispatch")

    def test_acceptance_replay_cannot_move_dispatched_trip_back_to_active(self):
        self.book()
        self.dispatch()
        self.action("accept_price", accepted_amount_fils=4700, request_key="fare-replay")
        self.action("accept_payout", driver_id=self.trip["driver_id"], accepted_amount_fils=3995, request_key="pay-replay")
        self.assertEqual(self.trip["status"], "dispatched")
        self.assertEqual(len(self.state["holds"]), 1)

    def test_fixture(self):
        result = finance.fixture()
        self.assertTrue(result["verified"])
        self.assertEqual(result["campus"]["fee_fils"], 705)
        self.assertIsNone(result["campus"]["additional_ai_cost_fils"])

    def test_two_legs_and_response_contract(self):
        self.assertEqual(len(self.legs), 2)
        self.assertEqual(self.legs[1]["direction"], "return")
        DemoState.model_validate(self.state)

    def test_empty_weekend_and_infeasible_plan_rejected(self):
        source = {k: v for k, v in self.plan.items() if k not in {"id", "student_id"}}
        for changes in ({"service_days": []}, {"service_days": [4]}, {"arrival_time": "07:45"},
                        {"mode": "flex", "flex_accepted": False}):
            with self.subTest(changes=changes), self.assertRaises(ValidationError):
                PlanInput.model_validate(source | changes)

    def test_flex_preserves_deadline(self):
        plan = self.plan | {"mode": "flex", "flex_accepted": True, "flex_minutes": 15}
        legs = trip_pair(plan, "2026-12-06")
        self.assertEqual(booking.dt(legs[0]["pickup_window_end"]).minute, 55)
        self.assertEqual(booking.dt(legs[0]["arrival_deadline"]).strftime("%H:%M"), "08:30")

    def test_one_acceptance_never_activates(self):
        self.action("accept_price", accepted_amount_fils=4700)
        self.assertEqual(self.trip["status"], "awaiting_driver")
        self.assertIsNone(self.trip["driver_id"])
        self.assertEqual(self.state["wallet_held_fils"], 4700)
        self.assertEqual(self.state["wallet_balance_fils"], 60000)

    def test_wrong_fare_and_wrong_payout_rejected(self):
        with self.assertRaises(HTTPException):
            self.action("accept_price", accepted_amount_fils=1)
        self.action("accept_price", accepted_amount_fils=4700)
        with self.assertRaises(HTTPException):
            self.action("accept_payout", driver_id="driver-demo-002", accepted_amount_fils=3995)

    def test_insufficient_credit(self):
        self.state["wallet_entries"][0]["amount_fils"] = 1000
        with self.assertRaises(HTTPException):
            self.action("accept_price", accepted_amount_fils=4700)

    def test_duplicate_price_acceptance_single_hold(self):
        self.action("accept_price", accepted_amount_fils=4700)
        self.action("accept_price", accepted_amount_fils=4700)
        self.assertEqual(len(self.state["holds"]), 1)
        self.assertEqual(len([e for e in self.state["wallet_entries"] if e["kind"] == "hold"]), 1)

    def test_dispatch_requires_both_separate_checks(self):
        self.book()
        self.confirm_evening()
        self.state["clock_now"] = self.trip["dispatch_at"]
        with self.assertRaises(HTTPException):
            self.action("dispatch")
        self.assertIsNotNone(self.trip["evening_confirmed_at"])
        self.assertIsNone(self.trip["final_confirmed_at"])

    def test_late_checks_rejected(self):
        self.book()
        self.state["clock_now"] = (booking.dt(self.trip["evening_deadline"]) + timedelta(seconds=1)).isoformat()
        with self.assertRaises(HTTPException):
            self.action("evening_confirm")
        self.state["clock_now"] = (booking.dt(self.trip["final_deadline"]) + timedelta(seconds=1)).isoformat()
        with self.assertRaises(HTTPException):
            self.action("final_confirm", driver_id=self.trip["driver_id"])

    def test_complete_once_cancel_other_balances(self):
        self.book()
        self.book(self.legs[1])
        self.dispatch()
        self.state["clock_now"] = self.trip["completion_at"]
        driver_id = self.trip["driver_id"]
        self.action("complete", driver_id=driver_id)
        self.action("complete", driver_id=driver_id, request_key="different-key")
        self.action("cancel", self.legs[1])
        self.action("cancel", self.legs[1], request_key="another-key")
        self.assertEqual(self.state["wallet_balance_fils"], 55300)
        self.assertEqual(self.state["wallet_available_fils"], 55300)
        self.assertEqual(self.state["wallet_held_fils"], 0)
        self.assertEqual(len(self.state["driver_payouts"]), 1)
        self.assertEqual(self.state["driver_payouts"][0]["amount_fils"], 3995)
        self.assertEqual(self.state["platform_balance_fils"], 705)
        self.assertEqual(self.state["platform_contribution_fils"], 505)
        self.assertEqual(self.state["unused_credit_liability_fils"], 55300)

    def test_only_completing_driver_paid(self):
        self.book()
        self.dispatch()
        self.state["clock_now"] = self.trip["completion_at"]
        with self.assertRaises(HTTPException):
            self.action("complete", driver_id="not-the-driver")
        self.assertEqual(self.state["driver_payouts"], [])

    def test_linked_refund_once(self):
        self.book()
        self.dispatch()
        self.state["clock_now"] = self.trip["completion_at"]
        self.action("complete", driver_id=self.trip["driver_id"])
        self.action("refund", reason="Simulated service adjustment")
        self.action("refund", reason="Same adjustment", request_key="new")
        refunds = [e for e in self.state["wallet_entries"] if e["kind"] == "refund"]
        debit = next(e for e in self.state["wallet_entries"] if e["kind"] == "capture")
        self.assertEqual(len(refunds), 1)
        self.assertEqual(refunds[0]["original_debit_id"], debit["id"])
        self.assertEqual(self.state["wallet_balance_fils"], 60000)

    def test_replacement_requires_fresh_acceptance(self):
        self.book()
        self.confirm_evening()
        previous = self.trip["driver_id"]
        self.action("withdraw", driver_id=previous)
        offer = booking.current_offer(self.state, self.trip)
        self.assertNotEqual(offer["proposed_driver_id"], previous)
        self.assertIsNone(offer["driver_accepted_at"])
        self.assertIsNone(self.trip["driver_id"])
        self.assertEqual(self.trip["status"], "replacement_pending")
        self.action("accept_payout", driver_id=offer["proposed_driver_id"], accepted_amount_fils=3995)
        self.assertEqual(self.trip["driver_id"], offer["proposed_driver_id"])
        self.assertEqual(self.state["wallet_held_fils"], 4700)
        self.state["clock_now"] = self.trip["final_deadline"]
        self.action("final_confirm", driver_id=self.trip["driver_id"])
        self.action("dispatch")
        self.state["clock_now"] = self.trip["completion_at"]
        self.action("complete", driver_id=self.trip["driver_id"])
        self.assertNotEqual(self.state["driver_payouts"][0]["driver_id"], previous)

    def test_no_replacement_restores_once_at_cutoff(self):
        self.book()
        self.state["drivers"][1]["eligible"] = False
        self.action("withdraw", driver_id=self.trip["driver_id"])
        self.assertIsNone(booking.current_offer(self.state, self.trip)["proposed_driver_id"])
        self.state["clock_now"] = (booking.dt(self.trip["final_deadline"]) + timedelta(seconds=1)).isoformat()
        booking.expire_replacements(self.state)
        booking.expire_replacements(self.state)
        self.assertEqual(self.trip["status"], "unfulfilled")
        self.assertEqual(self.state["wallet_available_fils"], 60000)
        self.assertEqual(len([e for e in self.state["wallet_entries"] if e["kind"] == "release"]), 1)

    def test_capacity_availability_contributions_and_risk(self):
        for change in ({"capacity": 0}, {"eligible": False}, {"replacement_risk_bps": 9999}, {"status": "offline"}):
            with self.subTest(change=change):
                driver = copy.deepcopy(self.state["drivers"][0]) | change
                error = booking.eligibility_error(self.state, self.trip, driver, finance.price())
                self.assertIsNotNone(error)
        self.state["settings"]["minimum_driver_contribution_fils"] = 9999
        self.assertIsNotNone(booking.eligibility_error(self.state, self.trip, self.state["drivers"][0], finance.price()))
        self.state["settings"]["minimum_driver_contribution_fils"] = 2000
        self.state["settings"]["minimum_platform_contribution_fils"] = 9999
        self.assertIsNotNone(booking.eligibility_error(self.state, self.trip, self.state["drivers"][0], finance.price()))

    def test_overlapping_driver_assignment_blocked(self):
        self.book()
        conflict = trip_pair(self.plan, "2026-12-06")[0]
        self.state["trips"].append(conflict)
        booking.add_offers(self.state, [conflict])
        offer = booking.current_offer(self.state, conflict)
        self.assertEqual(offer["proposed_driver_id"], "driver-demo-002")

    def test_offer_expiry(self):
        self.state["clock_now"] = "2026-12-05T17:31:00+03:00"
        with self.assertRaises(HTTPException):
            self.action("accept_price", accepted_amount_fils=4700)
        self.action("quote")
        self.action("accept_price", accepted_amount_fils=4700)
        self.assertEqual(self.state["wallet_held_fils"], 4700)

    def test_unaccepted_payout_expiry_releases_hold(self):
        self.action("accept_price", accepted_amount_fils=4700)
        self.state["clock_now"] = "2026-12-05T17:31:00+03:00"
        booking.expire_replacements(self.state)
        self.assertEqual(self.trip["status"], "unfulfilled")
        self.assertEqual(self.state["wallet_available_fils"], 60000)

    def test_missed_dispatch_releases_hold_without_fee(self):
        self.book()
        self.state["clock_now"] = (booking.dt(self.trip["dispatch_deadline"]) + timedelta(seconds=1)).isoformat()
        booking.expire_replacements(self.state)
        self.assertEqual(self.trip["status"], "unfulfilled")
        self.assertEqual(self.state["wallet_held_fils"], 0)
        self.assertEqual(self.state["wallet_available_fils"], 60000)

    def test_legacy_ids_preserved(self):
        state = initial_state()
        ids = [t["id"] for t in state["trips"]]
        booking.upgrade(state)
        booking.upgrade(state)
        self.assertEqual(ids, [t["id"] for t in state["trips"]])
        self.assertEqual(state["settings_version"], 2)


if __name__ == "__main__":
    unittest.main()
