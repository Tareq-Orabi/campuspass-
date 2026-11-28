import os
import tempfile
import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient
from .database import connect, setup_schema
from .production import app
from .prototype import bootstrap, PASSWORD
from .notifications import deliver_one

class PrototypeTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.env=patch.dict(os.environ,{'CAMPUS_MODE':'prototype','DATABASE_URL':'','CAMPUS_SQLITE_PATH':self.temp.name+'/prototype.db','CAMPUS_PUBLIC_URL':'http://testserver'})
        self.env.start();setup_schema();bootstrap()
        self.client=TestClient(app)
    def tearDown(self):
        self.client.close();self.env.stop();self.temp.cleanup()
    def test_all_quick_access_accounts_enter_their_own_workspace(self):
        config=self.client.get('/api/config').json()
        self.assertEqual(config['mode'],'prototype')
        self.assertEqual(len(config['quickAccess']),3)
        for account in config['quickAccess']:
            response=self.client.post('/api/auth/login',json={'email':account['email'],'password':account['password']})
            self.assertEqual(response.status_code,200,response.text)
            self.assertEqual(response.json()['user']['role'],account['role'])
            self.assertTrue(response.json()['user']['verified'])
            self.assertTrue(response.json()['user']['approved'])
            self.assertEqual(self.client.get('/api/v3/state').status_code,200)
    def test_restart_preserves_sample_booking_ids(self):
        with connect() as conn:
            first=conn.execute('SELECT payload FROM campus_live_state').fetchone()[0]
        bootstrap()
        with connect() as conn:
            second=conn.execute('SELECT payload FROM campus_live_state').fetchone()[0]
        self.assertEqual(len(first['runs']),1)
        self.assertEqual([r['status'] for r in first['bookingRequests'] if r['direction']=='Return'],['scheduled'])
        self.assertEqual(sum(e['amount'] for e in second['ledger'] if e['type']=='TOP_UP'),100000)
        self.assertEqual([r['id'] for r in first['runs']],[r['id'] for r in second['runs']])
    def test_prototype_never_delivers_real_messages(self):
        with patch('campus.notifications.deliver_email') as sender:
            self.assertFalse(deliver_one());sender.assert_not_called()
    def test_live_configuration_does_not_expose_sample_credentials(self):
        with patch.dict(os.environ,{'CAMPUS_MODE':'live'}):
            config=self.client.get('/api/config').json()
            self.assertEqual(config['mode'],'live')
            self.assertEqual(config['quickAccess'],[])
            self.assertEqual(config['campus']['label'],'Al-Ahliyya Amman University')

    def test_prototype_workspaces_open_without_login(self):
        for role in ['student','driver','operations']:
            client=TestClient(app,headers={'x-campus-workspace':role})
            response=client.get('/api/auth/me')
            self.assertEqual(response.status_code,200,response.text)
            self.assertEqual(response.json()['user']['id'],'prototype_'+role)
            state=client.get('/api/v3/state').json()
            self.assertEqual(state['currentUser']['role'],role)
            self.assertFalse(client.cookies)
        with connect() as conn:
            self.assertEqual(conn.execute('SELECT COUNT(*) FROM campus_sessions').fetchone()[0],0)

    def test_direct_prototype_commands_need_no_auth_but_keep_role_rules(self):
        client=TestClient(app,headers={'x-campus-workspace':'driver'})
        response=client.post('/api/v3/commands',json={'key':'prototype-availability','command':{'type':'availability','driverId':'prototype_driver','available':True}})
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(TestClient(app,headers={'x-campus-workspace':'student'}).get('/api/v3/accounts').status_code,403)
        self.assertEqual(client.post('/api/v3/commands',headers={'origin':'https://untrusted.example'},json={'key':'prototype-availability','command':{'type':'availability','driverId':'prototype_driver','available':False}}).status_code,403)

    def test_workspace_header_cannot_bypass_live_auth(self):
        with patch.dict(os.environ,{'CAMPUS_MODE':'live'}):
            client=TestClient(app,headers={'x-campus-workspace':'operations'})
            self.assertEqual(client.get('/api/v3/state').status_code,401)

    def test_public_demo_uses_one_private_workspace_per_browser(self):
        with patch.dict(os.environ, {'CAMPUS_DEMO_SESSIONS_DIR': self.temp.name + '/sessions'}):
            first = TestClient(app)
            second = TestClient(app)
            self.addCleanup(first.close)
            self.addCleanup(second.close)
            self.assertEqual(first.get('/api/v3/state').status_code, 409)
            config = first.get('/api/config')
            self.assertEqual(config.json()['quickAccess'], [])
            self.assertIn('HttpOnly', config.headers['set-cookie'])
            self.assertEqual(first.post('/api/auth/register', json={}).status_code, 404)
            self.assertEqual(second.get('/api/config').status_code, 200)
            self.assertNotEqual(first.cookies['campus_demo'], second.cookies['campus_demo'])
            state = first.get('/api/v3/state').json()
            other_state = second.get('/api/v3/state').json()
            self.assertNotEqual(state['runs'][0]['id'], other_state['runs'][0]['id'])
            captain = {'x-campus-workspace': 'driver'}
            response = first.post('/api/v3/commands', headers=captain, json={
                'key': 'demo-isolation-availability',
                'command': {'type': 'availability', 'driverId': 'prototype_driver', 'available': False},
            })
            self.assertEqual(response.status_code, 200, response.text)
            self.assertFalse(first.get('/api/v3/state', headers=captain).json()['drivers'][0]['available'])
            self.assertTrue(second.get('/api/v3/state', headers=captain).json()['drivers'][0]['available'])
            self.assertEqual(first.get('/api/v3/state').json()['runs'][0]['id'], state['runs'][0]['id'])

    def test_fixed_journey_has_road_geometry_and_moving_captain_offline(self):
        run = self.client.get('/api/v3/state').json()['runs'][0]
        self.assertEqual(self.client.get('/api/config').json()['campus']['label'], 'University of Jordan')
        self.assertEqual(run['stops'][-1]['label'], 'University of Jordan')
        self.assertTrue(run['starts'].endswith('T07:40:00+03:00'))
        self.assertTrue(run['ends'].endswith('T08:00:00+03:00'))
        self.assertEqual(run['seats'][0]['offer']['fare'], 4500)
        path = '/api/v3/runs/' + run['id']
        with patch('campus.tracking.fetch_route', side_effect=AssertionError('Unexpected online routing')):
            road = self.client.get(path + '/road-route').json()
            start = self.client.get(path + '/tracking?preview=0').json()
            later = self.client.get(path + '/tracking?preview=30').json()
        self.assertTrue(road['previewAvailable'])
        self.assertGreater(len(road['route']['coordinates']), 50)
        self.assertTrue(start['simulated'])
        self.assertNotEqual(start['position'], later['position'])
        self.assertGreater(start['etaSeconds'], later['etaSeconds'])
