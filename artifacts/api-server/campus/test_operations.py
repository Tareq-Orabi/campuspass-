"""Regression tests for the integrated release; each test gets a disposable database."""
import io
import json
import os
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

from fastapi import HTTPException
from psycopg.types.json import Jsonb

from . import ops_analysis as ops, ops_worker, ops_workspace as workspace
from .database import connect, setup_schema
from .legacy_main import create_plan
from .models import PlanInput
from .ops_models import Availability
from .sim_store import load_run
from .store import ensure_seed, read_state


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        env = patch.dict(os.environ, {"DATABASE_URL": "", "CAMPUS_SQLITE_PATH": temp.name + "/demo.db"})
        env.start()
        self.addCleanup(env.stop)
        setup_schema()
        ensure_seed()

    def analyze(self, dataset="micro", direct=True):
        a, created = ops.start_job(dataset, direct)
        self.assertTrue(created)
        ops_worker.run(a["analysis_id"])
        a = ops.get_analysis(a["analysis_id"])
        self.assertEqual(a["status"], "completed", a["error"])
        return a

    def test_two_rides_read_only_then_atomic_approval_and_replay(self):
        before = read_state()
        a = self.analyze()
        result = a["comparison"]
        self.assertEqual((result["baseline"]["pickup_seconds"], result["optimized"]["pickup_seconds"]), (1440, 720))
        self.assertEqual(result["pickup_saving_fils"], 480)
        self.assertEqual(workspace.view("micro")["held_fils"], 0)
        self.assertEqual(a["pricing"]["required_rides"], 109)
        aid = a["analysis_id"]
        ops.save_pending(aid)
        with ThreadPoolExecutor(max_workers=3) as pool:
            recs = [item["recommendation"] for item in pool.map(ops.approve, [aid] * 3)]
        self.assertTrue(all(rec == recs[0] for rec in recs))
        current = workspace.view("micro")
        self.assertEqual(current["held_fils"], 9400)
        self.assertEqual({(r["student"], r["driver_name"]) for r in current["booked"]}, {("Ahmed","Omar"),("Sara","Khaled")})
        self.assertEqual(current["available_credit_fils"], 120000 - 9400)
        self.assertEqual(before, read_state())

    def test_changed_availability_rejects_entire_pending_proposal(self):
        a = self.analyze()
        ops.save_pending(a["analysis_id"])
        workspace.change_availability("micro", "experiment-omar", Availability(available=False, snapshot_id=a["snapshot_id"]))
        before = workspace.view("micro")
        with self.assertRaises(HTTPException) as failure:
            ops.approve(a["analysis_id"])
        self.assertEqual(failure.exception.status_code, 409)
        self.assertEqual(workspace.view("micro"), before)
        self.assertEqual(self.analyze()["comparison"]["optimized"]["served"], 1)

    def test_second_student_short_of_funds_rolls_back_first_booking(self):
        a = self.analyze()
        ops.save_pending(a["analysis_id"])
        with connect(write=True) as conn:
            _, books = workspace.workspace_row(conn, "micro", lock=True)
            books["accounts"]["Sara"]["wallet_entries"][0]["amount_fils"] = 100
            conn.execute("UPDATE campus_ops_workspaces SET payload=%s WHERE dataset_id=%s", (Jsonb(books), "micro"))
        with self.assertRaises(HTTPException):
            ops.approve(a["analysis_id"])
        self.assertEqual(workspace.view("micro")["booked"], [])
        self.assertEqual(workspace.view("micro")["held_fils"], 0)

    def test_week_replays_and_reconciles(self):
        first = self.analyze("campus-week")
        second = self.analyze("campus-week")
        self.assertEqual(first["snapshot_id"], second["snapshot_id"])
        for key in ("baseline_id", "optimized_id"):
            a, b = load_run(first[key]), load_run(second[key])
            self.assertEqual(a["assignments"], b["assignments"])
            self.assertEqual(a["totals"]["served_requests"] + a["totals"]["unserved_requests"], 300)
            self.assertEqual(a["totals"]["pickup_cost_fils"], sum(r["pickup_cost_fils"] for r in a["assignments"]))
        ops.save_pending(second["analysis_id"])
        rec = ops.approve(second["analysis_id"])["recommendation"]
        self.assertEqual(rec["booked_count"], second["comparison"]["optimized"]["served"])
        self.assertEqual(workspace.view("micro")["held_fils"], 0)

    def test_per_day_directions_survive_and_all_selected_days_are_quoted(self):
        seed = read_state()["plans"][0]
        source = {k: v for k, v in seed.items() if k in PlanInput.model_fields}
        standard = create_plan(PlanInput(**source))
        plan_id = standard["plans"][-1]["id"]
        self.assertEqual(sum(t["plan_id"] == plan_id for t in standard["trips"]), 10)
        monday = dict(weekday=0, pickup_time="08:30", arrival_time="09:30", return_time="17:00",
                      return_arrival_time="18:00", directions=["return"])
        state = create_plan(PlanInput(**(source | {"service_days": [6,0], "day_schedules": [monday]})))
        legs = [r for r in state["trips"] if r["plan_id"] == state["plans"][-1]["id"]]
        self.assertEqual(len(legs), 3)
        self.assertIn("T17:00:", legs[-1]["pickup_at"])
        self.assertEqual(legs[-1]["direction"], "return")

    def test_model_can_choose_only_review_tools(self):
        def fake_provider(req, timeout):
            body = json.loads(req.data)
            count = sum(m["role"] == "tool" for m in body["messages"])
            if count < len(ops.TOOLS):
                message = {"role": "assistant", "content": None, "tool_calls": [{"id": str(count), "type": "function",
                           "function": {"name": ops.TOOLS[count], "arguments": "{}"}}]}
            else:
                message = {"role": "assistant", "content": "The two simulated rides save 480 fils in pickup cost."}
            return io.BytesIO(json.dumps({"choices":[{"message": message}]}).encode())
        with patch.dict(os.environ, {"CAMPUS_ANALYST_MODEL": "test-provider", "CAMPUS_ANALYST_API_KEY": "test"}), patch.object(ops_worker, "urlopen", fake_provider):
            a = self.analyze(direct=False)
        self.assertEqual(a["mode"], "model")
        self.assertEqual(a["recommendation"]["status"], "pending")
        self.assertEqual(len(a["trace"]), 6)
        self.assertEqual(workspace.view("micro")["booked"], [])

    def test_provider_timeout_retains_direct_comparison(self):
        with patch.dict(os.environ, {"CAMPUS_ANALYST_MODEL": "test-provider", "CAMPUS_ANALYST_API_KEY": "test"}), patch.object(ops_worker, "urlopen", side_effect=TimeoutError):
            a = self.analyze(direct=False)
        self.assertEqual(a["mode"], "direct")
        self.assertEqual(a["comparison"]["pickup_saving_fils"], 480)
        self.assertLessEqual(len(a["trace"]), 12)
