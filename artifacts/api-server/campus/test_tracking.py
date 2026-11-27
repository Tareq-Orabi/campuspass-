"""Tracking permissions, privacy and expiry using disposable data."""

from datetime import datetime, timedelta, timezone
import os
import tempfile
import time
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from psycopg.types.json import Jsonb

from .auth import verified_user
from .database import connect, setup_schema
from .live import KEY
from .production import app
from .tracking import demo_position, purge_positions

ROUTE = {"coordinates": [[35.85, 31.99], [35.845, 32.0], [35.847, 31.996]], "durationSeconds": 135, "distanceMeters": 1500}


class TrackingTests(unittest.TestCase):
    def setUp(self):
        self.temp = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.dict(os.environ, {
            "DATABASE_URL": "", "CAMPUS_MODE": "live",
            "CAMPUS_SQLITE_PATH": self.temp + "/tracking.sqlite3",
            "CAMPUS_OSRM_URL": "http://private-router.invalid",
        }))
        setup_schema()
        now = datetime.now(timezone.utc)
        self.run = {
            "id": "run-test", "driverId": "driver", "status": "accepted",
            "starts": (now + timedelta(minutes=4)).isoformat(),
            "ends": (now + timedelta(minutes=29)).isoformat(),
            "pickedUp": [], "seats": [
                {"id": "other-seat", "studentId": "co-rider", "status": "reserved"},
                {"id": "own-seat", "studentId": "student", "status": "reserved"},
            ],
            "stops": [
                {"seatId": "other-seat", "kind": "pickup", "location": {"lat": 31.9955, "lng": 35.8469}},
                {"seatId": "own-seat", "kind": "pickup", "location": {"lat": 31.996, "lng": 35.847}},
                {"kind": "dropoff", "location": {"lat": 32.04695, "lng": 35.7786}},
            ],
        }
        with connect(write=True) as conn:
            conn.execute(
                """INSERT INTO campus_users(id,email,password_hash,name,role,verified,approved,profile,created_at)
                VALUES(%s,%s,%s,%s,%s,1,1,%s,%s)""",
                ("driver", "driver@example.com", "unused", "Test driver", "driver", Jsonb({}), time.time()),
            )
            conn.execute(
                "INSERT INTO campus_live_state(key,payload) VALUES(%s,%s)",
                (KEY, Jsonb({"runs": [self.run]})),
            )
        self.user = {"id": "driver", "role": "driver"}
        app.dependency_overrides[verified_user] = lambda: self.user
        self.addCleanup(app.dependency_overrides.pop, verified_user)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.path = "/api/v3/runs/run-test/tracking"

    def save_run(self):
        with connect(write=True) as conn:
            conn.execute("UPDATE campus_live_state SET payload=%s WHERE key=%s", (Jsonb({"runs": [self.run]}), KEY))

    def send_position(self):
        return self.client.post(self.path + "/position", json={
            "lat": 31.986, "lng": 35.854, "accuracy": 12, "capturedAt": time.time() * 1000,
        })

    def test_only_assigned_captain_can_publish_during_the_ride(self):
        self.user = {"id": "student", "role": "student"}
        self.assertEqual(self.send_position().status_code, 403)
        self.user = {"id": "another-driver", "role": "driver"}
        self.assertEqual(self.send_position().status_code, 404)
        self.user = {"id": "driver", "role": "driver"}
        self.assertEqual(self.send_position().status_code, 200)
        self.run["status"] = "completed"
        self.save_run()
        self.assertEqual(self.send_position().status_code, 403)
        self.assertIsNone(self.client.get(self.path).json()["position"])

    def test_reserved_student_sees_eta_without_other_pickup_geometry(self):
        self.assertEqual(self.send_position().status_code, 200)
        self.user = {"id": "student", "role": "student"}
        with patch("campus.tracking.fetch_route", return_value=ROUTE) as route:
            result = self.client.get(self.path).json()
            self.assertEqual(result["position"], [35.854, 31.986])
            self.assertEqual(result["etaSeconds"], 135)
            self.assertEqual(result["target"], "pickup")
            self.assertIsNone(result["approach"])
            self.assertEqual(len(route.call_args.args[1]), 3)
            self.run["pickedUp"] = ["own-seat", "other-seat"]
            self.run["status"] = "dispatched"
            self.save_run()
            self.assertEqual(self.client.get(self.path).json()["target"], "destination")
        self.run["seats"][1]["status"] = "cancelled"
        self.save_run()
        self.assertIsNone(self.client.get(self.path).json()["position"])
        self.assertEqual(self.client.get(self.path + "?preview=1").status_code, 404)
        self.user = {"id": "stranger", "role": "student"}
        self.assertEqual(self.client.get(self.path).status_code, 404)

    def test_stop_and_expiry_remove_position(self):
        self.assertEqual(self.send_position().status_code, 200)
        self.assertEqual(self.client.post(self.path + "/stop", json={}).status_code, 200)
        self.assertIsNone(self.client.get(self.path).json()["position"])
        self.assertEqual(self.send_position().status_code, 200)
        with connect(write=True) as conn:
            conn.execute("UPDATE campus_trip_positions SET expires_at=%s", (time.time() - 1,))
        self.assertIsNone(self.client.get(self.path).json()["position"])
        purge_positions()
        with connect() as conn:
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM campus_trip_positions").fetchone()[0], 0)

    def test_simulated_marker_moves_along_the_road_geometry(self):
        start, _ = demo_position(ROUTE, 0)
        midpoint, remaining = demo_position(ROUTE, 45)
        finish, _ = demo_position(ROUTE, 90)
        self.assertEqual(start, ROUTE["coordinates"][0])
        self.assertEqual(finish, ROUTE["coordinates"][-1])
        self.assertNotEqual(midpoint, start)
        self.assertEqual(remaining[0], midpoint)
