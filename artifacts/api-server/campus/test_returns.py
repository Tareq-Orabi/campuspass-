"""Return search/reschedule contracts against the actual HTTP API and shared engine."""
from datetime import timedelta
import concurrent.futures
import os
import unittest
from unittest.mock import patch
from psycopg.types.json import Jsonb
from . import test_live
from . import live, returns, auth
from .database import connect

class ReturnTests(unittest.TestCase):
    # Reuse isolated DB/account fixtures without re-running inherited test methods.
    setUp = test_live.LiveTests.setUp
    tearDown = test_live.LiveTests.tearDown
    register = test_live.LiveTests.register
    verify = test_live.LiveTests.verify
    token = test_live.LiveTests.token
    login = test_live.LiveTests.login
    make_operator = test_live.LiveTests.make_operator
    new_client = test_live.LiveTests.new_client
    command = test_live.LiveTests.command
    plan = test_live.LiveTests.plan
    at = test_live.LiveTests.at

    def make_return(self,mode='SHARED'):
        state=self.plan(mode)
        plan=state['plans'][0]
        plan.pop('studentId',None)
        plan['days'][0].update(outbound=False,back=True,returnPickup='14:00',returnDeadline='15:00')
        state=self.command(self.client,{'type':'plan','plan':plan})
        self.req=next(r for r in state['bookingRequests'] if r['direction']=='Return')
        self.day=self.req['pickup'][:10]
        return self.req

    def clock(self,hour):
        return self.at(self.day+'T'+hour+':00+03:00')

    def read(self):
        response=self.client.get('/api/v3/state');self.assertEqual(response.status_code,200,response.text)
        state=response.json()
        return state,next(r for r in state['bookingRequests'] if r['id']==self.req['id'])

    def update(self,hour,mode='SHARED',revision=1,key=None,expected=200,client=None):
        response=(client or self.client).post('/api/v3/returns/'+self.req['id']+'/update',json={'pickup':self.day+'T'+hour+':00+03:00','mode':mode,'revision':revision,'key':key or auth.uid()})
        self.assertEqual(response.status_code,expected,response.text)
        return response.json()

    def credit(self,student=None,amount=100000):
        self.assertEqual(self.ops.post('/api/v3/credits',json={'studentId':student or self.student,'amount':amount,'reference':auth.uid('receipt')}).status_code,200)

    def shared_fixture(self,hour='13:00',capacity=4,different_destination=False):
        ids=[]
        for email in ['peer1@example.com','peer2@example.com']:
            user=self.register(email);self.verify(user);ids.append(user)
        with connect(write=True) as conn:
            state=live.get_locked(conn)
            req=dict(self.req,studentId=ids[0])
            choice={'id':'private:'+self.driver,'mode':'PRIVATE','pickup':self.day+'T'+hour+':00+03:00','arrival':self.day+'T'+hour[:2]+':30:00+03:00','fare':2000,'distanceKm':12}
            returns.attach(state,req,choice)
            run=state['runs'][-1];run['mode']='SHARED';run['status']='accepted';run['driverAccepted']=state['now'];run['payout']=3000
            returns.attach(state,dict(self.req,studentId=ids[1]),dict(choice,id='shared:'+run['id'],mode='SHARED'))
            run['originalOccupancy']=2
            for seat in run['seats']:
                seat['status']='reserved';seat['final']=state['now']
                state['ledger'].extend([{'id':auth.uid(),'key':auth.uid(),'studentId':seat['studentId'],'type':'TOP_UP','amount':10000,'at':state['now']},{'id':auth.uid(),'key':auth.uid(),'studentId':seat['studentId'],'seatId':seat['id'],'type':'HOLD','amount':2000,'at':state['now']}])
            if different_destination:run['stops'][-1]['location']=dict(run['stops'][-1]['location'],lat=32.1)
            conn.execute('UPDATE campus_users SET profile=%s WHERE id=%s',(Jsonb({'capacity':capacity,'plate':'test'}),self.driver))
            live.save(conn,state)
            return run['id']

    def choose(self,option,revision=2,key=None,expected=200):
        response=self.client.post('/api/v3/returns/'+self.req['id']+'/choose',json={'optionId':option,'fare':2000,'revision':revision,'key':key or auth.uid()})
        self.assertEqual(response.status_code,expected,response.text)
        return response.json()

    def test_return_scheduled_until_exactly_one_hour_before(self):
        self.make_return('PRIVATE')
        with patch.dict(os.environ,{'CAMPUS_MODE':'prototype'}):
            with self.clock('12:59'):self.assertEqual(self.read()[1]['status'],'scheduled')
            with self.clock('13:00'):
                state,req=self.read();self.assertEqual(req['status'],'offered')
                self.assertEqual(len(state['runs']),1);self.assertEqual(state['runs'][0]['confirmationPolicy'],'departure')
                self.assertEqual(self.read()[1]['runId'],req['runId'])

    def test_update_earlier_than_search_window_stays_scheduled(self):
        self.make_return()
        with self.clock('09:00'):
            state=self.update('12:00');req=state['bookingRequests'][-1]
            self.assertEqual(req['status'],'scheduled');self.assertIn('11:00',req['searchAt'])
        with self.clock('11:00'):self.assertEqual(self.read()[1]['status'],'choices')

    def test_shared_fallback_shows_one_hour_wait_without_booking(self):
        self.make_return()
        with self.clock('11:10'):
            run=self.shared_fixture()
            state=self.update('12:00');req=state['bookingRequests'][-1]
            option=next(o for o in req['options'] if o['mode']=='SHARED')
            self.assertEqual(option['waitMinutes'],60);self.assertEqual(option['seatsAvailable'],2)
            self.assertEqual(state['runs'],[]);self.assertEqual(state['ledger'],[])
            self.assertNotIn('studentId',option)

    def test_shared_choice_reserves_once_and_preserves_existing_fares(self):
        self.make_return()
        with self.clock('11:10'):
            run=self.shared_fixture();self.credit();self.update('12:00')
            key=auth.uid();state=self.choose('shared:'+run,key=key);self.choose('shared:'+run,key=key)
            self.assertEqual(len([s for s in state['runs'][0]['seats'] if s['mine']]),1)
            self.assertEqual([e['amount'] for e in state['ledger'] if e['type']=='HOLD'],[2000])
            self.assertTrue(all(s['offer']['fare']==2000 for s in state['runs'][0]['seats']))

    def test_full_or_wrong_destination_shared_not_suggested(self):
        self.make_return()
        with self.clock('11:10'):
            self.shared_fixture(capacity=2,different_destination=True)
            self.update('12:00');self.assertEqual(self.read()[1]['options'],[])

    def test_exact_shared_match_offered_without_automatic_charge(self):
        self.make_return()
        with self.clock('12:10'):
            run=self.shared_fixture();state=self.update('13:00')
            self.assertEqual(state['bookingRequests'][-1]['runId'],run)
            self.assertEqual(next(s for s in state['runs'][0]['seats'] if s['mine'])['status'],'offered')
            self.assertEqual(state['ledger'],[])

    def test_private_return_full_lifecycle_captures_coins_once_no_cash(self):
        self.make_return()
        with patch.dict(os.environ,{'CAMPUS_MODE':'prototype'}):
            with self.clock('11:10'):
                self.credit();state=self.update('12:00','PRIVATE');run=state['runs'][0];seat=run['seats'][0]
                self.command(self.client,{'type':'accept','seatId':seat['id']})
                self.command(self.captain,{'type':'driverAccept','runId':run['id']})
                self.command(self.client,{'type':'final','seatId':seat['id']},409)
                self.assertEqual(self.read()[0]['payments'],[])
                with connect() as conn:
                    keys=[r[0] for r in conn.execute('SELECT event_key FROM campus_notifications WHERE cancelled=0').fetchall()]
                self.assertIn(seat['id']+':final',keys);self.assertNotIn(seat['id']+':evening',keys)
            with self.clock('11:45'):
                self.command(self.client,{'type':'final','seatId':seat['id']})
                self.command(self.captain,{'type':'arrive','runId':run['id']})
                self.command(self.captain,{'type':'dispatch','runId':run['id']})
            with self.clock('12:00'):self.command(self.captain,{'type':'pickup','runId':run['id'],'seatId':seat['id']})
            with self.at(run['ends']):
                state=self.command(self.captain,{'type':'complete','runId':run['id']})
                self.command(self.captain,{'type':'complete','runId':run['id']})
                state=self.read()[0]
                self.assertEqual(len([e for e in state['ledger'] if e['type']=='CAPTURE']),1)
                self.assertEqual(state['payments'],[])
                self.command(self.captain,{'type':'payPrivate','runId':run['id']},409)

    def test_reschedule_releases_hold_cancels_stale_reminder_and_is_idempotent(self):
        self.make_return('PRIVATE')
        with patch.dict(os.environ,{'CAMPUS_MODE':'prototype'}), self.clock('13:00'):
            self.credit();state,req=self.read();seat=state['runs'][0]['seats'][0]
            self.command(self.client,{'type':'accept','seatId':seat['id']})
            key=auth.uid();self.update('13:30','PRIVATE',key=key);state=self.update('13:30','PRIVATE',key=key)
            self.assertEqual(len([e for e in state['ledger'] if e['type']=='RELEASE']),1)
            self.assertEqual(state['bookingRequests'][-1]['revision'],2)
            with connect() as conn:
                self.assertEqual(conn.execute('SELECT cancelled FROM campus_notifications WHERE event_key=%s',(seat['id']+':final',)).fetchone()[0],1)

    def test_insufficient_coins_does_not_leave_partial_reservation(self):
        self.make_return()
        with self.clock('11:10'):
            run=self.shared_fixture();self.update('12:00');self.choose('shared:'+run,expected=409)
            state,req=self.read();self.assertEqual(req['status'],'choices');self.assertEqual(state['runs'],[])

    def test_stale_choice_driver_unavailable_rejected(self):
        self.make_return()
        with self.clock('11:10'):
            run=self.shared_fixture();self.credit();self.update('12:00')
            self.command(self.captain,{'type':'availability','driverId':self.driver,'available':False})
            self.choose('shared:'+run,expected=409)

    def test_invalid_time_revision_and_ownership(self):
        self.make_return()
        with self.clock('11:10'):
            self.update('11:00',expected=422);self.update('12:00',revision=0,expected=409)
            self.update('12:00',client=self.captain,expected=404)
            self.update('12:00');self.update('12:30',expected=409)

    def test_missed_confirmation_releases_private_hold(self):
        self.make_return('PRIVATE')
        with patch.dict(os.environ,{'CAMPUS_MODE':'prototype'}):
            with self.clock('13:00'):
                self.credit();state,_=self.read();self.command(self.client,{'type':'accept','seatId':state['runs'][0]['seats'][0]['id']})
            with self.clock('13:56'):
                state,_=self.read();self.assertEqual(state['runs'][0]['status'],'unfulfilled')
                self.assertEqual(len([e for e in state['ledger'] if e['type']=='RELEASE']),1)

    def test_upcoming_shared_requires_explicit_choice_and_can_survive_other_no_show(self):
        self.make_return()
        with self.clock('11:10'):
            run=self.shared_fixture();self.update('12:00');self.credit();self.choose('shared:'+run)
        with self.clock('12:56'):
            state,_=self.read();run=state['runs'][0]
            self.assertEqual(run['status'],'accepted')
            self.assertEqual(next(s for s in run['seats'] if s['mine'])['status'],'unfulfilled')
            self.assertFalse(any(s.get('seatId') == next(s['id'] for s in run['seats'] if s['mine']) for s in run['stops']))

    def test_concurrent_changes_have_one_winner(self):
        self.make_return()
        with self.clock('10:00'):
            body={'pickup':self.day+'T12:00:00+03:00','mode':'SHARED','revision':1,'key':auth.uid()}
            with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
                responses=list(pool.map(lambda i:self.client.post('/api/v3/returns/'+self.req['id']+'/update',json=body|{'key':auth.uid()}),range(2)))
            self.assertEqual(sorted(r.status_code for r in responses),[200,409])
            self.assertEqual(self.read()[1]['revision'],2)

    def test_seat_taken_between_display_and_booking_rolls_back(self):
        self.make_return()
        with self.clock('11:10'):
            run=self.shared_fixture(capacity=3);self.credit();self.update('12:00')
            with connect(write=True) as conn:
                state=live.get_locked(conn)
                target=next(r for r in state['runs'] if r['id']==run)
                other=dict(target['seats'][0],id=auth.uid(),status='offered',studentId=self.admin)
                target['seats'].append(other)
                live.save(conn,state)
            self.choose('shared:'+run,expected=409)
            self.assertEqual(self.read()[0]['ledger'][0]['type'],'TOP_UP')
            self.assertFalse(any(e['type']=='HOLD' for e in self.read()[0]['ledger']))

    def test_no_driver_no_upcoming_shared_has_honest_empty_options(self):
        self.make_return()
        with patch.dict(os.environ,{'CAMPUS_MODE':'prototype'}),self.clock('11:10'):
            self.command(self.captain,{'type':'availability','driverId':self.driver,'available':False})
            state=self.update('12:00');self.assertEqual(state['bookingRequests'][-1]['options'],[])
            self.assertEqual(state['runs'],[])

    def test_departure_window_reschedule_is_blocked_and_keeps_hold(self):
        self.make_return('PRIVATE')
        with patch.dict(os.environ,{'CAMPUS_MODE':'prototype'}):
            with self.clock('13:00'):
                self.credit();state,_=self.read();run=state['runs'][0];seat=run['seats'][0]
                self.command(self.client,{'type':'accept','seatId':seat['id']})
                self.command(self.captain,{'type':'driverAccept','runId':run['id']})
            with self.clock('13:45'):
                self.command(self.client,{'type':'final','seatId':seat['id']})
                self.command(self.captain,{'type':'arrive','runId':run['id']})
                self.command(self.captain,{'type':'dispatch','runId':run['id']})
                self.update('15:00',expected=409)
                self.assertFalse(any(e['type']=='RELEASE' for e in self.read()[0]['ledger']))

    def test_changed_fare_is_not_silently_accepted(self):
        self.make_return()
        with self.clock('11:10'):
            run=self.shared_fixture();self.credit();self.update('12:00')
            response=self.client.post('/api/v3/returns/'+self.req['id']+'/choose',json={'optionId':'shared:'+run,'fare':1000,'revision':2,'key':auth.uid()})
            self.assertEqual(response.status_code,409)
            self.assertIn('fare changed',response.json()['detail'])
            self.assertFalse(any(e['type']=='HOLD' for e in self.read()[0]['ledger']))

if __name__=='__main__':unittest.main()
