"""Real account-scoped bookings. Operations quotes actual applicants and approved captains."""
from copy import deepcopy
from datetime import datetime, timedelta
import json
import math
import time

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import Field
from psycopg.types.json import Jsonb
from .auth import Strict, current_user, verified_user, operator, public_user, uid, COLUMNS, user_dict
from .campus_location import campus_location
from .database import connect
from .v3_routes import engine, now, Request, normalize, authorize, search_places
from .notifications import schedule, AMMAN

router = APIRouter(prefix='/api/v3', tags=['Live bookings'])
KEY = 'campus-live-v1'


def get_locked(conn):
    conn.namespace_lock(715043)
    row = conn.locked('SELECT payload FROM campus_live_state WHERE key=%s', (KEY,)).fetchone()
    if row:
        state = row[0]
    else:
        state = engine(op='seed', now=now())
        for key in ['students', 'drivers', 'history']:
            state[key] = []
        state['bookingRequests'] = []
        state['live'] = True
        conn.execute('INSERT INTO campus_live_state(key,payload) VALUES(%s,%s)', (KEY, Jsonb(state)))
    users = [user_dict(r) for r in conn.execute('SELECT ' + COLUMNS + ' FROM campus_users WHERE disabled=0').fetchall()]
    state['students'] = [{'id': u['id'], 'name': u['name']} for u in users if u['role'] == 'student']
    old = {d['id']: d for d in state['drivers']}
    state['drivers'] = [{'id': u['id'], 'name': u['name'], 'eligible': bool(u['approved'] and u['verified']), 'available': bool(u['approved'] and u['verified'] and old.get(u['id'], {}).get('available', False)), 'capacity': u['profile'].get('capacity', 4), 'plate': u['profile'].get('plate', ''), 'pickupMinutes': 0, 'pickupCost': 0} for u in users if u['role'] == 'driver']
    state = engine(op='tick', state=state, now=now())
    for req in state['bookingRequests']:
        if req['status'] == 'waiting' and datetime.fromisoformat(req['cutoff']).timestamp() < time.time():
            req['status'] = 'expired'
    from .returns import refresh_returns
    refresh_returns(state)
    return state


def save(conn, state):
    schedule(conn, state)
    conn.execute('UPDATE campus_live_state SET payload=%s WHERE key=%s', (Jsonb(state), KEY))


def project(state, user):
    state = deepcopy(state)
    state['currentUser'] = public_user(user)
    state['receipts'] = {}
    for run in state['runs']:
        for seat in run['seats']:
            seat['mine'] = seat['studentId'] == user['id']
    if user['role'] == 'student':
        state['runs'] = [r for r in state['runs'] if any(s['mine'] for s in r['seats'])]
        state['plans'] = [p for p in state['plans'] if p['studentId'] == user['id']]
        state['bookingRequests'] = [r for r in state['bookingRequests'] if r['studentId'] == user['id']]
        # Co-rider identities and addresses are not exposed to other students.
        for run in state['runs']:
            own = {s['id'] for s in run['seats'] if s['mine']}
            for seat in run['seats']:
                if not seat['mine']:
                    seat['studentId'] = 'co-rider'
            run['stops'] = [s for s in run['stops'] if s.get('seatId') in own or s['kind'] == 'dropoff' or s.get('location') == campus_location()]
        state['students'] = [s for s in state['students'] if s['id'] == user['id']]
        state['ledger'] = [e for e in state['ledger'] if e['studentId'] == user['id']]
        own_seats = {s['id'] for r in state['runs'] for s in r['seats'] if s['mine']}
        state['payments'] = [p for p in state['payments'] if p['seatId'] in own_seats]
        state['payouts'] = []
        state['history'] = [h for h in state['history'] if h['studentId'] == user['id']]
        state['drivers'] = [d for d in state['drivers'] if any(r['driverId'] == d['id'] for r in state['runs'])]
        state['audit'] = []
    elif user['role'] == 'driver':
        state['runs'] = [r for r in state['runs'] if r['driverId'] == user['id']]
        run_ids = {r['id'] for r in state['runs']}
        student_ids = {s['studentId'] for r in state['runs'] for s in r['seats']}
        state['students'] = [s for s in state['students'] if s['id'] in student_ids]
        state['drivers'] = [d for d in state['drivers'] if d['id'] == user['id']]
        state['plans'], state['bookingRequests'], state['ledger'], state['history'], state['audit'] = [], [], [], [], []
        state['payouts'] = [p for p in state['payouts'] if p['driverId'] == user['id']]
        state['payments'] = [p for p in state['payments'] if p['runId'] in run_ids]
    return state


@router.get('/state')
def state(user=Depends(current_user)):
    with connect(write=True) as conn:
        value = get_locked(conn)
        save(conn, value)
    return project(value, user)


def plan_requests(state, plan, user, *, outbound_minutes=None):
    dates = engine(op='validatePlan', plan=plan, outboundMinutes=outbound_minutes)
    campus = campus_location()
    if len(state['bookingRequests']) > 10000:
        raise HTTPException(409, 'Booking capacity reached. Contact operations.')
    plan['id'], plan['studentId'] = uid('plan'), user['id']
    requests = []
    for day in dates:
        d, date = day['schedule'], day['date']
        for direction, enabled, pickup, deadline in [('Outbound', d['outbound'], d['pickup'], d['deadline']), ('Return', d['back'], d['returnPickup'], d['returnDeadline'])]:
            if not enabled:
                continue
            start = datetime.fromisoformat(date + 'T' + pickup + ':00+03:00')
            cutoff = start - timedelta(minutes=5) if direction == 'Return' else (start - timedelta(days=1)).replace(hour=22, minute=0)
            if cutoff.timestamp() <= time.time():
                raise HTTPException(409, 'Choose dates whose night-before confirmation window has not closed.')
            if start.timestamp() > time.time() + 366 * 86400:
                raise HTTPException(422, 'Choose a start date within the next year.')
            if any(r['studentId'] == user['id'] and r['pickup'] == start.isoformat() and r['status'] in ['scheduled','choices','waiting','offered'] for r in state['bookingRequests']):
                raise HTTPException(409, 'You already requested a ride at this time.')
            requests.append({'id': uid('request'), 'studentId': user['id'], 'planId': plan['id'], 'day': d['day'], 'direction': direction, 'mode': plan['mode'], 'timing': plan['timing'], 'flex': plan['flex'] if plan['timing'] == 'FLEX' else 0, 'pickup': start.isoformat(), 'deadline': date + 'T' + deadline + ':00+03:00' if direction == 'Outbound' else None, 'cutoff': cutoff.isoformat(), 'from': plan['pickupLocation'] if direction == 'Outbound' else campus, 'to': campus if direction == 'Outbound' else plan['returnLocation'], 'status': 'scheduled' if direction == 'Return' else 'waiting', **({'autoReturn': True, 'revision': 1, 'searchAt': (start-timedelta(hours=1)).isoformat(), 'options': []} if direction == 'Return' else {})})
    if not requests:
        raise HTTPException(422, 'Select at least one journey.')
    state['plans'].append(plan)
    state['bookingRequests'].extend(requests)


@router.post('/commands')
def command(body: Request, user=Depends(verified_user)):
    value = normalize(body.command.model_dump())
    kind = value['type']
    if kind in ['clock', 'topup', 'addSeat', 'rematch'] or value.get('sparse'):
        raise HTTPException(403, 'This simulation action is unavailable for real accounts.')
    if kind == 'plan' and user['role'] != 'student':
        raise HTTPException(403, 'Only students can submit their own commute plans.')
    # Operations never supplies either attendance confirmation on a student's behalf.
    if kind in ['accept','evening','final'] and user['role'] != 'student':
        raise HTTPException(403, 'The student must confirm their own seat.')
    key = user['id'] + ':' + body.key
    with connect(write=True) as conn:
        state = get_locked(conn)
        authorize(user, value, state)
        if kind == 'plan':
            fingerprint = json.dumps(value, sort_keys=True)
            previous = state['receipts'].get(key)
            if previous and previous != fingerprint:
                raise HTTPException(409, 'Request key already used for a different plan.')
            if not previous:
                plan_requests(state, value['plan'], user)
                state['receipts'][key] = fingerprint
                state['revision'] += 1
        else:
            if kind == 'availability' and value['available']:
                driver = next((d for d in state['drivers'] if d['id'] == value['driverId']), None)
                if not driver or not driver['eligible']:
                    raise HTTPException(409, 'Only verified, approved captains can become available.')
            state = engine(op='command', state=state, command=value, key=key)
        if kind == 'cancel':
            for req in state['bookingRequests']:
                if req.get('runId') and any(r['id'] == req['runId'] and any(s['id'] == value['seatId'] and s['studentId'] == req['studentId'] for s in r['seats']) for r in state['runs']):
                    req['status'] = 'cancelled'
        save(conn, state)
    return project(state, user)


@router.get('/places')
def places(q: str = Query(min_length=3, max_length=120), user=Depends(current_user)):
    return search_places(q)


class Quote(Strict):
    requestIds: list[str] = Field(min_length=1, max_length=4)
    driverId: str
    fare: int = Field(gt=0, le=100000, strict=True)
    payout: int = Field(gt=0, le=400000, strict=True)
    durationMinutes: int = Field(ge=5, le=180, strict=True)
    distanceKm: float = Field(gt=0, le=150, allow_inf_nan=False)
    key: str = Field(min_length=8, max_length=120)


def overlap(start, end, other_start, other_end):
    return start < datetime.fromisoformat(other_end) and end > datetime.fromisoformat(other_start)


@router.post('/quotes')
def quote(body: Quote, user=Depends(operator)):
    with connect(write=True) as conn:
        state = get_locked(conn)
        key = 'quote:' + user['id'] + ':' + body.key
        fingerprint = body.model_dump_json()
        if key in state['receipts']:
            if state['receipts'][key] != fingerprint:
                raise HTTPException(409, 'Request key already used.')
            return project(state, user)
        requested = [r for r in state['bookingRequests'] if r['id'] in body.requestIds and r['status'] in ['waiting','choices']]
        if len(requested) != len(body.requestIds) or len(set(body.requestIds)) != len(body.requestIds):
            raise HTTPException(409, 'Select current waiting requests once each.')
        first = requested[0]
        if len({r['studentId'] for r in requested}) != len(requested):
            raise HTTPException(409, 'A student cannot occupy multiple seats.')
        if any(r['mode'] != first['mode'] or r['direction'] != first['direction'] or r['pickup'] != first['pickup'] or r['timing'] != first['timing'] for r in requested):
            raise HTTPException(409, 'Shared requests must have the same direction, pickup time and timing choice.')
        if (first['mode'] == 'PRIVATE' and len(requested) != 1) or (first['mode'] == 'SHARED' and len(requested) < 2):
            raise HTTPException(409, 'Private requires one request; Shared requires at least two actual students.')
        # Restrict automated grouping to the same meeting point and destination.
        # Operators must quote the full journey duration after checking the route.
        for r in requested:
            for point in ['from','to']:
                if math.hypot((r[point]['lat']-first[point]['lat'])*111, (r[point]['lng']-first[point]['lng'])*94) > 0.1:
                    raise HTTPException(409, 'Group only students using the same meeting point and destination (within 100 m).')
        driver = next((d for d in state['drivers'] if d['id'] == body.driverId), None)
        if not driver or not driver['eligible'] or not driver['available'] or driver['capacity'] < len(requested):
            raise HTTPException(409, 'Choose an approved, available captain with enough seats.')
        start = datetime.fromisoformat(first['pickup'])
        end = start + timedelta(minutes=body.durationMinutes + max(r['flex'] for r in requested))
        if any(r['deadline'] and end > datetime.fromisoformat(r['deadline']) for r in requested):
            raise HTTPException(409, 'The complete route must meet every outbound arrival deadline.')
        if body.payout > body.fare * len(requested):
            raise HTTPException(422, 'Captain payout cannot exceed the quoted total.')
        student_ids = {r['studentId'] for r in requested}
        for r in state['runs']:
            if r['status'] in ['unfulfilled','completed']:
                continue
            if overlap(start - timedelta(minutes=15), end, r['starts'], r['ends']) and (r['driverId'] == driver['id'] or any(s['studentId'] in student_ids and s['status'] not in ['cancelled','unfulfilled'] for s in r['seats'])):
                raise HTTPException(409, 'This route overlaps an existing captain or student booking.')
        run_id = uid('run')
        run = {**({'confirmationPolicy':'departure', 'paymentMethod':'COINS'} if first.get('autoReturn') else {}), 'id': run_id, 'planId': first['planId'], 'day': first['day'], 'direction': first['direction'], 'mode': first['mode'], 'timing': first['timing'], 'status': 'offered', 'driverId': driver['id'], 'payout': body.payout, 'seats': [], 'stops': [], 'starts': start.isoformat(), 'ends': end.isoformat(), 'distance': body.distanceKm, 'operatingCost': 0, 'platformCost': 0, 'declined': [], 'notices': ['Operations reviewed this route. Each student and the captain must accept their offer.'], 'rotation': {'selected': driver['id'], 'reason': 'Assigned by operations after reviewing availability and the actual route.', 'exception': False, 'repeats': 0, 'deltaMinutes': 0, 'deltaCost': 0, 'candidates': [driver['id']]}, 'originalOccupancy': len(requested), 'pickedUp': []}
        for r in requested:
            seat_id = uid('seat')
            run['seats'].append({'id': seat_id, 'studentId': r['studentId'], 'runId': run_id, 'mine': False, 'status': 'offered', 'pickup': r['pickup'], 'windowEnd': (start + timedelta(minutes=r['flex'])).isoformat(), 'deadline': r['deadline'] or end.isoformat(), 'offer': {'id': uid('quote'), 'revision': 1, 'fare': body.fare, 'expires': r['cutoff']}})
            run['stops'].append({'id': uid('stop'), 'label': r['from']['label'], 'at': r['pickup'], 'seatId': seat_id, 'kind': 'pickup', 'location': r['from']})
            r['status'], r['runId'] = 'offered', run_id
        run['stops'].append({'id': uid('stop'), 'label': first['to']['label'], 'at': end.isoformat(), 'kind': 'dropoff', 'location': first['to']})
        state['runs'].append(run)
        state['receipts'][key] = fingerprint
        state['revision'] += 1
        save(conn, state)
    return project(state, user)


@router.post('/requests/{request_id}/cancel')
def cancel_request(request_id: str, user=Depends(verified_user)):
    with connect(write=True) as conn:
        state = get_locked(conn)
        req = next((r for r in state['bookingRequests'] if r['id'] == request_id and (r['studentId'] == user['id'] or user['role'] == 'operations')), None)
        if not req or req['status'] not in ['waiting','scheduled','choices','cancelled']:
            raise HTTPException(409, 'This request is unavailable. Cancel a quoted seat from Trips.')
        req['status'] = 'cancelled'
        save(conn, state)
    return project(state, user)


class Assignment(Strict):
    driverId: str


@router.post('/runs/{run_id}/assign')
def reassign(run_id: str, body: Assignment, user=Depends(operator)):
    with connect(write=True) as conn:
        state = get_locked(conn)
        run = next((r for r in state['runs'] if r['id'] == run_id), None)
        driver = next((d for d in state['drivers'] if d['id'] == body.driverId), None)
        if not run or run['status'] not in ['offered','accepted','replacement'] or time.time() >= datetime.fromisoformat(run['starts']).timestamp() - 900:
            raise HTTPException(409, 'The reassignment window has closed.')
        if not driver or not driver['eligible'] or not driver['available'] or driver['capacity'] < len([s for s in run['seats'] if s['status'] not in ['cancelled','unfulfilled']]):
            raise HTTPException(409, 'Choose an eligible available captain with enough seats.')
        if any(r['id'] != run_id and r['driverId'] == driver['id'] and r['status'] not in ['completed','unfulfilled'] and overlap(datetime.fromisoformat(run['starts'])-timedelta(minutes=15), datetime.fromisoformat(run['ends']), r['starts'], r['ends']) for r in state['runs']):
            raise HTTPException(409, 'Captain already has an overlapping route.')
        run.update(driverId=driver['id'], status='offered')
        run.pop('driverAccepted', None)
        run.pop('arrivedAt', None)
        run['rotation'].update(selected=driver['id'], reason='Reassigned by operations. Fresh captain acceptance required.')
        save(conn, state)
    return project(state, user)


@router.get('/accounts')
def accounts(user=Depends(operator)):
    with connect() as conn:
        return [public_user(user_dict(r)) for r in conn.execute('SELECT ' + COLUMNS + ' FROM campus_users ORDER BY created_at DESC LIMIT 500').fetchall()]


@router.post('/accounts/{user_id}/approve')
def approve(user_id: str, user=Depends(operator)):
    with connect(write=True) as conn:
        target = user_dict(conn.execute('SELECT ' + COLUMNS + ' FROM campus_users WHERE id=%s', (user_id,)).fetchone())
        if not target or target['role'] != 'driver' or not target['verified'] or target['disabled']:
            raise HTTPException(409, 'Only a verified driver application can be approved.')
        conn.execute('UPDATE campus_users SET approved=1 WHERE id=%s', (user_id,))
    return {'message': 'Captain approved. They can now set themselves available.'}


class Credit(Strict):
    studentId: str
    amount: int = Field(gt=0, le=1000000, strict=True)
    reference: str = Field(min_length=8, max_length=120)


@router.post('/credits')
def credit(body: Credit, user=Depends(operator)):
    with connect(write=True) as conn:
        state = get_locked(conn)
        if not any(s['id'] == body.studentId for s in state['students']):
            raise HTTPException(404, 'Student not found.')
        key = 'received-payment:' + body.reference
        fingerprint = body.model_dump_json()
        previous = state['receipts'].get(key)
        if previous and previous != fingerprint:
            raise HTTPException(409, 'This payment reference was already recorded with different details.')
        if not previous:
            state['ledger'].append({'id': uid('ledger'), 'studentId': body.studentId, 'type': 'TOP_UP', 'amount': body.amount, 'at': state['now'], 'key': key, 'note': 'Received payment · ' + body.reference})
            state['receipts'][key] = fingerprint
            state['audit'].append({'at': state['now'], 'text': 'Payment recorded by ' + user['id'] + ' · ' + body.reference})
            save(conn, state)
    return project(state, user)


def scheduler_tick():
    with connect(write=True) as conn:
        value = get_locked(conn)
        save(conn, value)
