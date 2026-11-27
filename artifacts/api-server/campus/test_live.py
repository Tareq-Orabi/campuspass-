"""Production-path contracts. No live messages or production data are used."""
import concurrent.futures
from datetime import datetime, timedelta
import json
import os
from pathlib import Path
import tempfile
import time
import unittest
import psycopg
from psycopg import sql
from psycopg.conninfo import make_conninfo
from unittest.mock import patch
from urllib.parse import parse_qs

from fastapi.testclient import TestClient
from psycopg.types.json import Jsonb
from . import auth, live, notifications
from .database import connect, setup_schema
from .production import app

PASSWORD = 'a long test-only passphrase'


class LiveTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.pg = os.getenv('CAMPUS_TEST_POSTGRES_URL', '')
        self.schema = 'campus_test_' + auth.uid().split('_')[1]
        database = ''
        if self.pg:
            with psycopg.connect(self.pg, autocommit=True) as conn:
                conn.execute(sql.SQL('CREATE SCHEMA {}').format(sql.Identifier(self.schema)))
            database = make_conninfo(self.pg, options='-csearch_path=' + self.schema)
        self.env = patch.dict(os.environ, {'CAMPUS_SQLITE_PATH': self.temp.name+'/live.sqlite3', 'CAMPUS_PUBLIC_URL':'http://testserver', 'DATABASE_URL':database})
        self.env.start()
        setup_schema()
        self.client = TestClient(app)
        self.clients = [self.client]
        self.student = self.register('student@example.com')
        self.verify(self.student)
        self.login(self.client, 'student@example.com')
        self.admin = self.make_operator()
        self.ops = self.new_client('operator@example.com')
        self.driver = self.register('captain@example.com', 'driver')
        self.verify(self.driver)
        self.assertEqual(self.ops.post('/api/v3/accounts/'+self.driver+'/approve', json={}).status_code, 200)
        self.captain = self.new_client('captain@example.com')
        self.command(self.captain, {'type':'availability','driverId':self.driver,'available':True})

    def tearDown(self):
        for client in self.clients:
            client.close()
        self.env.stop()
        self.temp.cleanup()
        if self.pg:
            with psycopg.connect(self.pg, autocommit=True) as conn:
                conn.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(self.schema)))

    def new_client(self, email):
        client = TestClient(app)
        self.clients.append(client)
        self.login(client, email)
        return client

    def register(self, email, role='student'):
        response = TestClient(app).post('/api/auth/register', json={'email':email,'password':PASSWORD,'name':email.split('@')[0].title(),'role':role, **({'plate':'12-34567','capacity':4} if role=='driver' else {})})
        self.assertEqual(response.status_code,202,response.text)
        with connect() as conn:
            return conn.execute('SELECT id FROM campus_users WHERE email=%s',(email,)).fetchone()[0]

    def token(self, user, purpose='verify'):
        with connect() as conn:
            rows=conn.execute('SELECT payload FROM campus_deliveries WHERE user_id=%s AND channel=%s ORDER BY due DESC',(user,'email')).fetchall()
        for (payload,) in rows:
            text=payload.get('body','')
            if '/account/'+purpose+'#token=' in text:
                return text.split('#token=')[1].split()[0]
        self.fail('Expected a queued account link')

    def verify(self, user):
        token=self.token(user)
        response=TestClient(app).post('/api/auth/verify',json={'token':token})
        self.assertEqual(response.status_code,200,response.text)
        return token

    def login(self, client, email):
        response=client.post('/api/auth/login',json={'email':email,'password':PASSWORD})
        self.assertEqual(response.status_code,200,response.text)
        client.headers['x-csrf-token']=response.json()['csrf']
        return response

    def make_operator(self):
        user_id=auth.uid()
        with connect(write=True) as conn:
            conn.execute('INSERT INTO campus_users(id,email,password_hash,name,role,verified,approved,profile,created_at) VALUES(%s,%s,%s,%s,%s,1,1,%s,%s)',(user_id,'operator@example.com',auth.hasher.hash(PASSWORD),'Operator','operations',Jsonb({}),time.time()))
        return user_id

    def command(self, client, command, expected=200, key=None):
        response=client.post('/api/v3/commands',json={'key':key or auth.uid('command'),'command':command})
        self.assertEqual(response.status_code,expected,response.text)
        return response.json()

    def plan(self, mode='PRIVATE', client=None, period='WEEK'):
        start=datetime.now(notifications.AMMAN).date()+timedelta(days=4)
        while start.weekday()!=6:
            start+=timedelta(days=1)
        if period == 'MONTH':
            start = (datetime.now(notifications.AMMAN).date().replace(day=28) + timedelta(days=4)).replace(day=1)
        pin={'label':'Campus test meeting point','lat':31.996,'lng':35.847}
        value={'id':'','period':period,'startDate':start.isoformat(),'pickupLocation':pin,'returnLocation':pin,'area':pin['label'],'meeting':'Pinned pickup','returnArea':pin['label'],'mode':mode,'timing':'STANDARD','flex':10,'flexConsent':False,'sharedConsent':mode=='SHARED','minGroup':2,'maxFare':3000,'days':[{'day':0,'outbound':True,'back':False,'pickup':'08:00','deadline':'09:00','returnPickup':'15:00','returnDeadline':'16:00'}]}
        return self.command(client or self.client,{'type':'plan','plan':value})

    def quote(self, requests=None, mode='PRIVATE'):
        if requests is None:
            state=self.plan(mode)
            requests=[state['bookingRequests'][0]['id']]
        response=self.ops.post('/api/v3/quotes',json={'requestIds':requests,'driverId':self.driver,'fare':4000 if mode=='PRIVATE' else 2000,'payout':3600,'durationMinutes':30,'distanceKm':18,'key':auth.uid('quote')})
        self.assertEqual(response.status_code,200,response.text)
        return response.json()['runs'][-1]

    def reserved(self):
        run=self.quote()
        self.command(self.client,{'type':'accept','seatId':run['seats'][0]['id']})
        self.command(self.captain,{'type':'driverAccept','runId':run['id']})
        return run

    def at(self, stamp):
        return patch('campus.live.now',return_value=stamp)

    def checkpoints(self, run):
        start=datetime.fromisoformat(run['starts'])
        return (start-timedelta(days=1)).replace(hour=18).isoformat(), (start-timedelta(minutes=15)).isoformat()

    def test_live_is_empty_and_has_no_fixture_accounts(self):
        state=self.client.get('/api/v3/state').json()
        self.assertEqual(state['runs'],[])
        self.assertEqual([s['id'] for s in state['students']],[self.student])
        self.assertEqual(state['history'],[])
        self.assertEqual(state['ledger'],[])
        self.assertEqual(state['currentUser']['id'],self.student)
        self.assertTrue(state['live'])

    def test_no_public_role_impersonation_or_legacy_routes(self):
        client=TestClient(app)
        for path in ['/api/v3/session','/api/v3/reset','/api/demo/reset','/api/plans']:
            self.assertEqual(client.post(path,json={}).status_code,404)
        self.assertEqual(client.get('/api/v3/state').status_code,401)
        self.assertEqual(client.get('/api/demo').status_code,404)
        self.assertEqual(client.post('/api/auth/register',json={'email':'ops@example.com','password':PASSWORD,'name':'Operator','role':'operations'}).status_code,422)

    def test_password_hash_and_cookie_security(self):
        response=self.login(self.client,'student@example.com')
        cookie=response.headers['set-cookie'].lower()
        self.assertIn('httponly',cookie)
        self.assertIn('samesite=lax',cookie)
        with connect() as conn:
            encoded=conn.execute('SELECT password_hash FROM campus_users WHERE id=%s',(self.student,)).fetchone()[0]
        self.assertTrue(encoded.startswith('$argon2id$'))
        self.assertNotIn('password',response.json()['user'])

    def test_csrf_and_origin_are_enforced(self):
        self.assertEqual(self.client.post('/api/auth/logout',json={},headers={'x-csrf-token':''}).status_code,403)
        self.assertEqual(self.client.post('/api/auth/logout',json={},headers={'origin':'https://attacker.example'}).status_code,403)
        self.assertEqual(self.client.post('/api/auth/login',json={'email':'student@example.com','password':PASSWORD},headers={'origin':'https://attacker.example'}).status_code,403)

    def test_logout_revokes_session(self):
        cookies=dict(self.client.cookies)
        self.assertEqual(self.client.post('/api/auth/logout',json={}).status_code,200)
        other=TestClient(app)
        other.cookies.update(cookies)
        self.assertEqual(other.get('/api/auth/me').status_code,401)

    def test_verification_one_time_and_required(self):
        user=self.register('unverified@example.com')
        client=self.new_client('unverified@example.com')
        self.command(client,{'type':'topup','amount':1000},403)
        token=self.verify(user)
        self.assertEqual(client.post('/api/auth/verify',json={'token':token}).status_code,400)

    def test_reset_revokes_sessions_and_token(self):
        self.client.post('/api/auth/forgot',json={'email':'student@example.com'})
        token=self.token(self.student,'reset')
        response=self.client.post('/api/auth/reset',json={'token':token,'password':PASSWORD+' new'})
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(self.client.get('/api/auth/me').status_code,401)
        self.assertEqual(self.client.post('/api/auth/reset',json={'token':token,'password':PASSWORD+' new'}).status_code,400)

    def test_expired_verification_link_rejected(self):
        user=self.register('expired@example.com');token=self.token(user)
        with connect(write=True) as conn:
            conn.execute('UPDATE campus_auth_tokens SET expires=0 WHERE user_id=%s',(user,))
        self.assertEqual(self.client.post('/api/auth/verify',json={'token':token}).status_code,400)

    def test_driver_requires_verification_and_approval(self):
        driver=self.register('pending@example.com','driver')
        client=self.new_client('pending@example.com')
        self.command(client,{'type':'availability','driverId':driver,'available':True},403)
        self.assertEqual(self.ops.post('/api/v3/accounts/'+driver+'/approve',json={}).status_code,409)
        self.verify(driver)
        self.command(client,{'type':'availability','driverId':driver,'available':True},403)
        self.assertEqual(self.client.post('/api/v3/accounts/'+driver+'/approve',json={}).status_code,403)

    def test_plan_uses_actual_accounts_and_waits_for_quote(self):
        state=self.plan()
        self.assertEqual(state['runs'],[])
        self.assertEqual(state['bookingRequests'][0]['status'],'waiting')
        self.assertEqual(state['bookingRequests'][0]['studentId'],self.student)
        self.assertEqual(state['plans'][0]['studentId'],self.student)

    def test_monthly_plan_expands_calendar_dates(self):
        state=self.plan(period='MONTH')
        self.assertIn(len(state['bookingRequests']),[4,5])
        self.assertEqual(len({r['pickup'] for r in state['bookingRequests']}),len(state['bookingRequests']))

    def test_student_data_and_driver_routes_are_scoped(self):
        run=self.quote()
        user=self.register('second@example.com');self.verify(user)
        second=self.new_client('second@example.com')
        state=second.get('/api/v3/state').json()
        self.assertEqual(state['plans'],[]);self.assertEqual(state['runs'],[])
        self.command(second,{'type':'accept','seatId':run['seats'][0]['id']},403)
        self.assertEqual(self.captain.get('/api/v3/state').json()['bookingRequests'],[])
        self.command(self.captain,{'type':'evening','seatId':run['seats'][0]['id']},403)
        self.command(self.ops,{'type':'evening','seatId':run['seats'][0]['id']},403)

    def test_live_rejects_simulation_and_free_funding(self):
        for command in [{'type':'topup','amount':1000},{'type':'clock','now':'2099-01-01T00:00:00Z'},{'type':'addSeat','runId':'anything'},{'type':'rematch','runId':'anything'}]:
            self.command(self.ops,command,403)

    def test_private_lifecycle_never_uses_campus_balance(self):
        run=self.reserved();seat=run['seats'][0]['id'];night,final=self.checkpoints(run)
        with self.at(night):self.command(self.client,{'type':'evening','seatId':seat})
        with self.at(final):
            self.command(self.client,{'type':'final','seatId':seat})
            self.command(self.captain,{'type':'arrive','runId':run['id']})
            self.command(self.captain,{'type':'dispatch','runId':run['id']})
        with self.at(run['starts']):self.command(self.captain,{'type':'pickup','runId':run['id'],'seatId':seat})
        with self.at(run['ends']):
            self.command(self.captain,{'type':'complete','runId':run['id']})
            self.command(self.captain,{'type':'payPrivate','runId':run['id']})
            self.command(self.captain,{'type':'payPrivate','runId':run['id']})
            state=self.client.get('/api/v3/state').json()
            self.assertEqual(state['ledger'],[])
            self.assertEqual(state['payments'][0]['status'],'paid')

    def test_both_confirmations_and_schedules_are_exact(self):
        run=self.reserved();night,final=self.checkpoints(run)
        self.command(self.client,{'type':'evening','seatId':run['seats'][0]['id']},409)
        with self.at(night):self.command(self.client,{'type':'evening','seatId':run['seats'][0]['id']})
        with connect() as conn:
            rows=conn.execute('SELECT event_key,due,expires FROM campus_notifications WHERE user_id=%s ORDER BY due',(self.student,)).fetchall()
        self.assertEqual(len(rows),2)
        self.assertEqual(rows[0][1],datetime.fromisoformat(night).timestamp())
        self.assertEqual(rows[1][1],datetime.fromisoformat(final).timestamp())
        self.assertEqual(rows[1][2]-rows[1][1],600)

    def test_missed_confirmation_expires_without_charge(self):
        run=self.reserved();night,_=self.checkpoints(run)
        late=(datetime.fromisoformat(night)+timedelta(hours=4,seconds=1)).isoformat()
        with self.at(late):live.scheduler_tick()
        with connect() as conn:
            state=conn.execute('SELECT payload FROM campus_live_state WHERE key=%s',(live.KEY,)).fetchone()[0]
        self.assertEqual(state['runs'][0]['status'],'unfulfilled')
        self.assertEqual(state['ledger'],[])
        self.assertEqual(state['payments'][0]['status'],'cancelled')

    def test_reservation_and_delivery_jobs_are_idempotent(self):
        run=self.quote();seat=run['seats'][0]['id']
        def reserve(_):
            return self.client.post('/api/v3/commands',json={'key':'same-reservation-key','command':{'type':'accept','seatId':seat}}).status_code
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            self.assertEqual(list(pool.map(reserve,range(4))),[200]*4)
        with connect() as conn:
            state=conn.execute('SELECT payload FROM campus_live_state WHERE key=%s',(live.KEY,)).fetchone()[0]
            count=conn.execute('SELECT COUNT(*) FROM campus_notifications WHERE user_id=%s',(self.student,)).fetchone()[0]
        self.assertEqual(len(state['payments']),1)
        self.assertEqual(count,1)

    def test_cancellation_removes_future_notifications(self):
        run=self.reserved()
        self.command(self.client,{'type':'cancel','seatId':run['seats'][0]['id']})
        with connect() as conn:
            self.assertEqual(conn.execute('SELECT cancelled FROM campus_notifications WHERE user_id=%s',(self.student,)).fetchone()[0],1)

    def test_received_credit_requires_operator_and_unique_receipt(self):
        body={'studentId':self.student,'amount':10000,'reference':'bank-receipt-123'}
        self.assertEqual(self.client.post('/api/v3/credits',json=body).status_code,403)
        for _ in range(2):self.assertEqual(self.ops.post('/api/v3/credits',json=body).status_code,200)
        self.assertEqual(self.ops.post('/api/v3/credits',json=body|{'amount':20000}).status_code,409)
        state=self.client.get('/api/v3/state').json()
        self.assertEqual(len(state['ledger']),1)

    def test_shared_requires_real_second_student_and_balance(self):
        first=self.plan('SHARED')['bookingRequests'][0]
        response=self.ops.post('/api/v3/quotes',json={'requestIds':[first['id']],'driverId':self.driver,'fare':2000,'payout':1500,'durationMinutes':35,'distanceKm':18,'key':auth.uid()})
        self.assertEqual(response.status_code,409)
        user=self.register('second@example.com');self.verify(user);second=self.new_client('second@example.com')
        other=self.plan('SHARED',second)['bookingRequests'][0]
        run=self.quote([first['id'],other['id']],'SHARED')
        own=next(s for s in run['seats'] if s['studentId']==self.student)
        self.command(self.client,{'type':'accept','seatId':own['id']},409)
        self.ops.post('/api/v3/credits',json={'studentId':self.student,'amount':10000,'reference':'cash-payment-001'})
        state=self.command(self.client,{'type':'accept','seatId':own['id']})
        self.assertEqual(sum(e['amount'] for e in state['ledger'] if e['type']=='HOLD'),2000)
        self.assertEqual(state['payments'],[])
        self.assertEqual([s['studentId'] for s in state['runs'][0]['seats'] if not s['mine']],['co-rider'])

    def test_overlapping_driver_quote_rejected(self):
        self.quote()
        user=self.register('second@example.com');self.verify(user);second=self.new_client('second@example.com')
        req=self.plan(client=second)['bookingRequests'][0]
        response=self.ops.post('/api/v3/quotes',json={'requestIds':[req['id']],'driverId':self.driver,'fare':4000,'payout':3600,'durationMinutes':30,'distanceKm':18,'key':auth.uid()})
        self.assertEqual(response.status_code,409)

    def test_delivery_claims_are_concurrency_safe_and_scrub_payload(self):
        # Clear auth jobs only in this isolated test DB, then enqueue one message.
        with connect(write=True) as conn:
            conn.execute('DELETE FROM campus_deliveries')
            notifications.queue_email(conn,self.student,'student@example.com','delivery-test','Test','Body',time.time()+3600)
        with patch('campus.notifications.deliver_email') as send:
            with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
                list(pool.map(lambda _:notifications.deliver_one(),range(4)))
            self.assertEqual(send.call_count,1)
        with connect() as conn:
            row=conn.execute('SELECT status,payload FROM campus_deliveries').fetchone()
        self.assertEqual(row,('sent',{}))

    def test_provider_failure_retries_without_claiming_delivery(self):
        with patch('campus.notifications.deliver_email',side_effect=RuntimeError('Email provider is not configured')):
            notifications.deliver_one()
        with connect() as conn:
            row=conn.execute('SELECT status,attempts,last_error,due FROM campus_deliveries WHERE attempts=1').fetchone()
        self.assertEqual(row[0],'pending');self.assertEqual(row[1],1);self.assertGreater(row[3],time.time())

    def test_push_subscription_rejects_ssrf(self):
        keys={'auth':'A'*22,'p256dh':'B'*87}
        for endpoint in ['http://127.0.0.1/secrets','https://fcm.googleapis.com.attacker.example/push','https://localhost/push','https://user:pass@fcm.googleapis.com/push']:
            self.assertEqual(self.client.post('/api/notifications/push/subscribe',json={'endpoint':endpoint,'keys':keys}).status_code,422)

    def test_inbox_is_private_and_opening_does_not_confirm(self):
        run=self.reserved();night,_=self.checkpoints(run)
        with connect(write=True) as conn:
            conn.execute('UPDATE campus_notifications SET due=0 WHERE user_id=%s',(self.student,))
        inbox=self.client.get('/api/notifications').json()
        self.assertEqual(len(inbox),1)
        self.assertEqual(self.captain.get('/api/notifications').json(),[])
        self.client.get(inbox[0]['href'])
        with self.at(night):
            state=self.client.get('/api/v3/state').json()
        self.assertNotIn('evening',state['runs'][0]['seats'][0])

    def test_session_survives_new_client(self):
        other=TestClient(app)
        other.cookies.update(dict(self.client.cookies))
        response=other.get('/api/auth/me')
        self.assertEqual(response.status_code,200)
        self.assertEqual(response.json()['user']['id'],self.student)

    def test_csrf_is_bound_to_session(self):
        self.assertEqual(self.client.post('/api/auth/logout',json={},headers={'x-csrf-token':self.ops.headers['x-csrf-token']}).status_code,403)

    def test_smtp_uses_tls_and_stable_message_id(self):
        with patch.dict(os.environ,{'SMTP_HOST':'smtp.example.com','SMTP_FROM':'rides@example.com','SMTP_SECURITY':'starttls','SMTP_PORT':'587','SMTP_USER':'sender','SMTP_PASSWORD':'test-only'}):
            with patch('campus.notifications.smtplib.SMTP') as smtp:
                notifications.deliver_email({'email':'student@example.com','title':'Confirm your ride','body':'Open Campus Pass.'},'delivery-123')
                client=smtp.return_value
                client.starttls.assert_called_once()
                client.login.assert_called_once_with('sender','test-only')
                message=client.send_message.call_args.args[0]
                self.assertEqual(message['Message-ID'],'<delivery-123@testserver>')

    def test_push_dispatch_uses_encryption_library_and_no_redirects(self):
        payload={'subscription':{'endpoint':'https://fcm.googleapis.com/example','keys':{'p256dh':'B'*87,'auth':'A'*22}},'notification':{'title':'Reminder','url':'/student/trips'}}
        with patch.dict(os.environ,{'VAPID_PRIVATE_KEY':'test-key','VAPID_PUBLIC_KEY':'test-public','VAPID_SUBJECT':'mailto:ops@example.com'}):
            with patch('pywebpush.webpush') as push:
                notifications.deliver_push(payload)
                kwargs=push.call_args.kwargs
                self.assertEqual(kwargs['ttl'],300)
                self.assertEqual(json.loads(kwargs['data'])['title'],'Reminder')
                self.assertEqual(kwargs['subscription_info'],payload['subscription'])
                self.assertIn('requests_session',kwargs)

    def test_expired_outbox_is_not_delivered(self):
        with connect(write=True) as conn:
            conn.execute('UPDATE campus_deliveries SET expires=0')
        with patch('campus.notifications.deliver_email') as send:
            self.assertFalse(notifications.deliver_one())
            send.assert_not_called()
        with connect() as conn:
            self.assertTrue(all(r[0]=='expired' and r[1]=={} for r in conn.execute('SELECT status,payload FROM campus_deliveries').fetchall()))

    def test_worker_records_heartbeat(self):
        from .worker import cycle
        with patch('campus.notifications.deliver_email'):
            cycle()
        with connect() as conn:
            self.assertTrue(notifications.readiness(conn)['worker'])

    def test_login_rate_limit_persists(self):
        response=None
        for _ in range(10):
            response=self.client.post('/api/auth/login',json={'email':'student@example.com','password':'incorrect'})
        self.assertEqual(response.status_code,429)


if __name__ == '__main__':
    unittest.main()
