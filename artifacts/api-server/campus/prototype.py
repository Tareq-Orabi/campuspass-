"""Explicit sample accounts. Never loaded when CAMPUS_MODE=live."""
import os
import time
from datetime import datetime, timedelta
from functools import lru_cache
from psycopg.types.json import Jsonb
from .auth import hasher
from .campus_location import JUDGES_PICKUP
from .database import connect

PASSWORD = 'CampusPreview2026!'
JUDGES_TRIP_MINUTES = 20
ACCOUNTS = [
    {'id':'prototype_student','name':'Lina Ahmad','role':'student','email':'student@example.com','label':'Student'},
    {'id':'prototype_driver','name':'Ahmad Khalil','role':'driver','email':'captain@example.com','label':'Captain'},
    {'id':'prototype_operations','name':'Campus Operations','role':'operations','email':'operations@example.com','label':'Operations'},
]


def enabled():
    return os.getenv('CAMPUS_MODE') == 'prototype'


def quick_access():
    return [dict(label=a['label'], role=a['role'], email=a['email'], password=PASSWORD, name=a['name']) for a in ACCOUNTS] if enabled() else []


@lru_cache(maxsize=1)
def sample_password_hash():
    return hasher.hash(PASSWORD)


def bootstrap():
    if not enabled():
        return
    with connect(write=True) as conn:
        conn.namespace_lock(715044)
        if not conn.execute('SELECT id FROM campus_users WHERE id=%s', (ACCOUNTS[0]['id'],)).fetchone() and conn.execute('SELECT id FROM campus_users LIMIT 1').fetchone():
            raise RuntimeError('Prototype quick access requires its own database. Refusing to add sample credentials to existing real accounts.')
        for account in ACCOUNTS:
            # Separate namespace, no reset of existing accounts or bookings.
            if conn.execute('SELECT id FROM campus_users WHERE id=%s',(account['id'],)).fetchone():
                continue
            profile = {'plate':'PREVIEW 101','capacity':4} if account['role']=='driver' else {}
            conn.execute('INSERT INTO campus_users(id,email,password_hash,name,role,verified,approved,profile,created_at) VALUES(%s,%s,%s,%s,%s,1,1,%s,%s)',(account['id'],account['email'],sample_password_hash(),account['name'],account['role'],Jsonb(profile),time.time()))
    from .live import get_locked, save, plan_requests, quote, Quote
    from .auth import COLUMNS, user_dict
    from .notifications import AMMAN
    with connect(write=True) as conn:
        state = get_locked(conn)
        fresh = not state.get('prototypeInitialized')
        for driver in state['drivers']:
            if driver['id']=='prototype_driver' and not state.get('prototypeInitialized'):
                driver['available']=True
        if fresh:
            start = datetime.now(AMMAN).date() + timedelta(days=3)
            while start.weekday() != 6:
                start += timedelta(days=1)
            pin = JUDGES_PICKUP
            plan = {'id':'','period':'WEEK','startDate':start.isoformat(),'pickupLocation':pin,'returnLocation':pin,'area':pin['label'],'meeting':'Pinned pickup','returnArea':pin['label'],'mode':'PRIVATE','timing':'STANDARD','flex':10,'flexConsent':False,'sharedConsent':False,'minGroup':2,'maxFare':4500,'days':[{'day':0,'outbound':True,'back':True,'pickup':'07:40','deadline':'08:00','returnPickup':'15:00','returnDeadline':'16:00'}]}
            # The fixed, recorded route takes about eight minutes. Keep a
            # 20-minute window in the sample, including a pickup buffer.
            plan_requests(state, plan, ACCOUNTS[0], outbound_minutes=JUDGES_TRIP_MINUTES)
        if not state.get('prototypeCoinsInitialized'):
            state['ledger'].append({'id':'prototype-starting-coins','studentId':'prototype_student','type':'TOP_UP','amount':100000,'at':state['now'],'key':'prototype-starting-coins','note':'100 sample coins · no real payment'})
            state['prototypeCoinsInitialized']=True
        state['prototypeInitialized']=True
        save(conn,state)
    if fresh:
        from .tracking import demo_road_routes
        distance = demo_road_routes()['outbound']['distanceMeters'] / 1000
        with connect() as conn:
            operator = user_dict(conn.execute('SELECT ' + COLUMNS + ' FROM campus_users WHERE id=%s', (ACCOUNTS[2]['id'],)).fetchone())
        for request in state['bookingRequests']:
            if request['status'] != 'waiting':
                continue
            quote(Quote(requestIds=[request['id']],driverId=ACCOUNTS[1]['id'],fare=4500,payout=3600,durationMinutes=JUDGES_TRIP_MINUTES,distanceKm=distance,key='prototype-initial-'+request['id']), operator)
