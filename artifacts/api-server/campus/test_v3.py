"""HTTP and durable storage scenarios for the current Campus Pass interface."""
import copy
import os
import tempfile
import unittest
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from unittest.mock import patch

from fastapi.testclient import TestClient
from .legacy_main import app
from .database import setup_schema, connect
from .v3_routes import KEY, scheduler_tick


def at(value, minutes): return (datetime.fromisoformat(value) + timedelta(minutes=minutes)).isoformat()

def plan(mode='SHARED', period='WEEK', start='2026-11-29', both=False):
    return {'id':'','period':period,'startDate':start,'pickupLocation':{'label':'Home entrance','lat':32.01,'lng':35.86},'returnLocation':{'label':'Home entrance','lat':32.01,'lng':35.86},'area':'','meeting':'','returnArea':'','mode':mode,'timing':'STANDARD','flex':15,'flexConsent':False,'sharedConsent':True,'minGroup':2,'maxFare':3000,'days':[{'day':d,'outbound':d==0,'back':d==0 and both,'pickup':'07:40','deadline':'08:30','returnPickup':'15:00','returnDeadline':'00:00'} for d in range(5)]}

class CampusV3Tests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.env=patch.dict(os.environ, {'CAMPUS_SQLITE_PATH':self.temp.name+'/state.sqlite3','CAMPUS_V3_SANDBOX':'1'})
        self.env.start(); setup_schema()
        self.client=TestClient(app)
        self.headers={}
        for role,id in [('student','lina'),('driver','a'),('driver','b'),('driver','c'),('operations','ops')]:
            token=self.client.post('/api/v3/session',json={'role':role,'id':id}).json()['token']
            self.headers[id]={'Authorization':'Bearer '+token}
        self.state=self.client.post('/api/v3/reset',headers=self.headers['ops'],json={'confirm':'RESET_CAMPUS_SANDBOX','clockMode':'test','now':'2026-11-28T17:00:00+03:00'}).json()
    def tearDown(self):
        self.client.close();self.env.stop();self.temp.cleanup()
    def cmd(self, command, actor='ops', status=200, key=None):
        response=self.client.post('/api/v3/commands',headers=self.headers[actor],json={'key':key or str(uuid.uuid4()),'command':command})
        self.assertEqual(response.status_code,status,response.text)
        if status==200:self.state=response.json()
        return response
    def prepared(self,mode='SHARED',fund=True,both=False):
        if fund:self.cmd({'type':'topup','amount':50000},'lina')
        self.cmd({'type':'plan','plan':plan(mode,both=both)},'lina')
        run=self.state['runs'][0]
        self.cmd({'type':'accept','seatId':run['seats'][0]['id']},'lina')
        self.cmd({'type':'driverAccept','runId':run['id']},run['driverId'])
        return self.state['runs'][0]
    def evening(self,run):
        self.cmd({'type':'clock','now':'2026-11-28T18:00:00+03:00'})
        for seat in run['seats']:self.cmd({'type':'evening','seatId':seat['id']},'lina' if seat['mine'] else 'ops')
    def ready(self,mode='SHARED'):
        run=self.prepared(mode,fund=mode=='SHARED');self.evening(run)
        self.cmd({'type':'clock','now':at(run['starts'],-15)})
        for seat in run['seats']:self.cmd({'type':'final','seatId':seat['id']},'lina' if seat['mine'] else 'ops')
        self.cmd({'type':'arrive','runId':run['id']},run['driverId'])
        self.cmd({'type':'dispatch','runId':run['id']},run['driverId'])
        return run
    def complete(self,mode='SHARED'):
        run=self.ready(mode)
        for seat in run['seats']:
            self.cmd({'type':'clock','now':seat['pickup']})
            self.cmd({'type':'pickup','runId':run['id'],'seatId':seat['id']},run['driverId'])
        self.cmd({'type':'clock','now':run['ends']})
        self.cmd({'type':'complete','runId':run['id']},run['driverId'])
        return run
    def held(self,student='lina'):
        return sum(e['amount']*(1 if e['type']=='HOLD' else -1 if e['type'] in ['CAPTURE','RELEASE'] else 0) for e in self.state['ledger'] if e['studentId']==student)
    def test_shared_round_trip_and_completion_once(self):
        run=self.complete()
        self.cmd({'type':'complete','runId':run['id']},run['driverId'])
        self.assertEqual(self.held(),0);self.assertEqual(len(self.state['payouts']),1)
        self.assertEqual(len([e for e in self.state['ledger'] if e['type']=='CAPTURE']),4)
    def test_private_zero_balance_complete_collect_and_refund(self):
        run=self.complete('PRIVATE')
        self.assertEqual(self.state['ledger'],[]);self.assertEqual(self.state['payouts'],[])
        self.assertEqual(self.state['payments'][0]['status'],'due')
        for _ in range(2):self.cmd({'type':'payPrivate','runId':run['id']},run['driverId'])
        self.assertEqual(len(self.state['payouts']),1)
        for _ in range(2):self.cmd({'type':'refund','seatId':run['seats'][0]['id']})
        self.assertEqual(self.state['payments'][0]['status'],'refunded');self.assertEqual(self.state['ledger'],[])
    def test_month_materializes_both_directions(self):
        p=plan(period='MONTH',start='2026-12-01',both=True)
        for d in p['days']:d['outbound']=d['back']=True
        self.cmd({'type':'plan','plan':p},'lina')
        self.assertEqual(len(self.state['runs']),46)
        self.assertEqual(len({r['starts'] for r in self.state['runs']}),46)
        self.assertTrue(all('2026-12' in r['starts'] for r in self.state['runs']))
    def test_server_sets_return_arrival_and_shared_policy(self):
        p=plan(both=True);p.update(minGroup=4,maxFare=1)
        self.cmd({'type':'plan','plan':p},'lina')
        self.assertEqual(len(self.state['runs']),2)
        self.assertTrue(self.state['runs'][1]['seats'][0]['deadline'].startswith('2026-11-29T15:35'))
        self.assertEqual(self.state['plans'][0]['minGroup'],2)
    def test_invalid_locations_dates_modes_and_unknown_fields(self):
        for field,value in [('pickupLocation',None),('returnLocation',{'label':'Outside','lat':50,'lng':35}),('period','YEAR'),('startDate','2026-02-31'),('mode','FREE')]:
            with self.subTest(field=field):
                p=plan();p[field]=value
                self.cmd({'type':'plan','plan':p},'lina',409 if field=='startDate' else 422)
        self.cmd({'type':'topup','amount':10,'fare':0},'lina',422)
        self.assertEqual(self.client.get('/api/v3/state',headers=self.headers['lina']).json()['runs'],[])
    def test_duplicate_and_conflicting_request_keys(self):
        key='repeat-top-up'
        self.cmd({'type':'topup','amount':10000},'lina',key=key)
        self.cmd({'type':'topup','amount':10000},'lina',key=key)
        self.cmd({'type':'topup','amount':20000},'lina',status=409,key=key)
        self.assertEqual(len(self.state['ledger']),1)
    def test_parallel_duplicate_topups_are_atomic(self):
        body={'key':'parallel-request','command':{'type':'topup','amount':10000}}
        def send(_):return self.client.post('/api/v3/commands',headers=self.headers['lina'],json=body).status_code
        with ThreadPoolExecutor(max_workers=4) as pool:self.assertEqual(list(pool.map(send,range(6))),[200]*6)
        state=self.client.get('/api/v3/state',headers=self.headers['lina']).json()
        self.assertEqual(len(state['ledger']),1)
    def test_persistence_survives_client_recreation(self):
        self.prepared('PRIVATE',fund=False)
        with TestClient(app) as second:
            state=second.get('/api/v3/state',headers=self.headers['lina']).json()
        self.assertEqual(state['runs'],self.state['runs'])
        with connect() as conn:stored=conn.execute('SELECT payload FROM campus_demo_state WHERE demo_key=%s',(KEY,)).fetchone()[0]
        self.assertEqual(stored['payments'],self.state['payments'])
    def test_student_role_and_ownership_enforced(self):
        run=self.prepared()
        for command in [{'type':'clock','now':'2026-11-28T18:00:00+03:00'},{'type':'driverAccept','runId':run['id']},{'type':'final','seatId':run['seats'][1]['id']},{'type':'refund','seatId':run['seats'][0]['id']}]:self.cmd(command,'lina',403)
        response=self.client.post('/api/v3/reset',headers=self.headers['lina'],json={'confirm':'RESET_CAMPUS_SANDBOX'})
        self.assertEqual(response.status_code,403)
    def test_captain_cannot_confirm_passengers_or_other_routes(self):
        run=self.prepared()
        self.cmd({'type':'evening','seatId':run['seats'][0]['id']},run['driverId'],403)
        other=next(d for d in ['a','b','c'] if d!=run['driverId'])
        self.cmd({'type':'decline','runId':run['id']},other,403)
        self.cmd({'type':'availability','driverId':run['driverId'],'available':False},other,403)
    def test_missing_and_forged_identity(self):
        self.assertEqual(self.client.get('/api/v3/state').status_code,401)
        self.assertEqual(self.client.get('/api/v3/state',headers={'Authorization':'Bearer forged.token'}).status_code,401)
        self.assertEqual(self.client.post('/api/v3/session',json={'role':'driver','id':'evil'}).status_code,403)
    def test_production_disables_sandbox_identities(self):
        with patch.dict(os.environ,{'CAMPUS_V3_SANDBOX':'0'}):
            self.assertEqual(self.client.post('/api/v3/session',json={'role':'student','id':'lina'}).status_code,503)
    def test_insufficient_funds_atomic(self):
        self.cmd({'type':'plan','plan':plan()},'lina');seat=self.state['runs'][0]['seats'][0]
        self.cmd({'type':'accept','seatId':seat['id']},'lina',409)
        self.assertEqual(self.held(),0)
    def test_night_missed_releases_all_holds(self):
        self.prepared();self.cmd({'type':'clock','now':'2026-11-28T22:00:01+03:00'})
        self.assertEqual(self.state['runs'][0]['status'],'unfulfilled');self.assertEqual(self.held(),0)
        self.assertEqual(self.held('b'),0)
    def test_final_exact_window_then_missing_passenger_releases(self):
        run=self.prepared();self.evening(run)
        self.cmd({'type':'clock','now':at(run['starts'],-16)})
        self.cmd({'type':'final','seatId':run['seats'][0]['id']},'lina',409)
        self.cmd({'type':'clock','now':at(run['starts'],-15)})
        self.cmd({'type':'final','seatId':run['seats'][0]['id']},'lina')
        self.cmd({'type':'clock','now':at(run['starts'],-4)})
        self.assertEqual(self.state['runs'][0]['status'],'unfulfilled');self.assertEqual(self.held(),0)
    def test_server_scheduler_expires_without_a_student_visit(self):
        run=self.prepared()
        with connect(write=True) as conn:
            from psycopg.types.json import Jsonb
            self.state['clockMode']='real'
            conn.execute('UPDATE campus_demo_state SET payload=%s WHERE demo_key=%s',(Jsonb(self.state),KEY))
        with patch('campus.v3_routes.now',return_value='2026-11-28T22:01:00+03:00'):scheduler_tick()
        with connect() as conn:self.state=conn.execute('SELECT payload FROM campus_demo_state WHERE demo_key=%s',(KEY,)).fetchone()[0]
        self.assertEqual(self.state['runs'][0]['status'],'unfulfilled');self.assertEqual(self.held(),0)
    def test_private_cancellation_never_creates_credits(self):
        run=self.prepared('PRIVATE',fund=False)
        for _ in range(2):self.cmd({'type':'cancel','seatId':run['seats'][0]['id']},'lina')
        self.assertEqual(self.state['payments'][0]['status'],'cancelled');self.assertEqual(self.state['ledger'],[])
    def test_captain_decline_and_rematch_require_new_acceptance(self):
        run=self.prepared();self.cmd({'type':'decline','runId':run['id']},run['driverId'])
        self.cmd({'type':'rematch','runId':run['id']})
        new=self.state['runs'][0];self.assertNotEqual(new['driverId'],run['driverId']);self.assertNotIn('driverAccepted',new)
        self.assertEqual(self.held(),2000)
    def test_early_and_out_of_order_pickups_and_completion_reject(self):
        run=self.ready()
        self.cmd({'type':'pickup','runId':run['id'],'seatId':run['seats'][0]['id']},run['driverId'],409)
        self.cmd({'type':'clock','now':run['ends']})
        self.cmd({'type':'pickup','runId':run['id'],'seatId':run['seats'][1]['id']},run['driverId'],409)
        self.cmd({'type':'complete','runId':run['id']},run['driverId'],409)
        self.assertEqual(self.state['payouts'],[])
    def test_clock_cannot_rewind(self):
        self.cmd({'type':'clock','now':'2026-11-27T17:00:00+03:00'},status=409)
    def test_unknown_command_rejected(self):
        self.cmd({'type':'freeMoney'},'lina',422)
    def test_no_available_captain_produces_explicit_unserved(self):
        for d in ['a','b','c']:self.cmd({'type':'availability','driverId':d,'available':False},d)
        self.cmd({'type':'plan','plan':plan()},'lina')
        self.assertEqual(self.state['runs'],[]);self.assertEqual(len(self.state['unserved']),1)
    def test_private_cash_cannot_be_collected_before_completion(self):
        run=self.prepared('PRIVATE',fund=False)
        self.cmd({'type':'payPrivate','runId':run['id']},run['driverId'],409)
        self.assertEqual(self.state['payments'][0]['status'],'reserved')
    def test_unreachable_return_after_midnight_rejects(self):
        p=plan(both=True);p['days'][0]['returnPickup']='23:50'
        self.cmd({'type':'plan','plan':p},'lina',422)

    def test_geocoder_caches_success_and_reports_outage_without_disabling_tls(self):
        import io
        import ssl
        from urllib.error import URLError
        from . import v3_routes
        v3_routes._search_cache.clear();v3_routes._last_search=0
        data=b'[{"display_name":"Test campus entrance","lat":"32.04","lon":"35.78"}]'
        with patch('campus.v3_routes.urlopen',return_value=io.BytesIO(data)) as upstream:
            response=self.client.get('/api/v3/places?q=Test+campus',headers=self.headers['lina'])
            self.assertEqual(response.status_code,200)
            self.assertEqual(response.json()[0]['lat'],32.04)
            self.assertEqual(self.client.get('/api/v3/places?q=Test+campus',headers=self.headers['lina']).status_code,200)
            self.assertEqual(upstream.call_count,1)
            self.assertTrue(upstream.call_args.kwargs['context'].check_hostname)
            self.assertEqual(upstream.call_args.kwargs['context'].verify_mode,ssl.CERT_REQUIRED)
        v3_routes._last_search=0
        with patch('campus.v3_routes.urlopen',side_effect=URLError('unavailable')):
            self.assertEqual(self.client.get('/api/v3/places?q=Different+place',headers=self.headers['lina']).status_code,503)

if __name__=='__main__': unittest.main()
