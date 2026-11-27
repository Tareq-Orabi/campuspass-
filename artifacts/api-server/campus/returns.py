"""Deferred campus returns. All choices are rechecked under the booking lock."""
from datetime import datetime, timedelta
import math
import os
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field
from .auth import Strict, verified_user, uid
from .database import connect
from .v3_routes import engine
from .notifications import AMMAN

router = APIRouter(prefix='/api/v3/returns', tags=['Return journeys'])
CLOSED = {'cancelled', 'unfulfilled', 'completed'}


def stamp(value):
    return datetime.fromisoformat(value)


def active(run):
    return [s for s in run['seats'] if s['status'] not in CLOSED]


def near(a, b):
    return a and b and math.hypot((a['lat']-b['lat'])*111, (a['lng']-b['lng'])*94) <= .1


def conflict(state, start, end, student=None, driver=None, exclude=None):
    return any(r['id'] != exclude and r['status'] not in ['completed','unfulfilled'] and start-timedelta(minutes=15) < stamp(r['ends']) and end > stamp(r['starts']) and (r['driverId'] == driver or any(s['studentId'] == student for s in active(r))) for r in state['runs'])


def options(state, req, all_drivers=False):
    now, wanted = stamp(state['now']), stamp(req['pickup'])
    choices = []
    for run in state['runs']:
        start, end = stamp(run['starts']), stamp(run['ends'])
        seats = active(run)
        driver = next((d for d in state['drivers'] if d['id'] == run['driverId'] and d['eligible'] and d['available']), None)
        # Only accepted same-day routes with a real spare seat, identical endpoints,
        # and departure-only checks can take a same-day passenger without changing others' checks.
        if (run['mode'] != 'SHARED' or run['direction'] != 'Return' or run.get('confirmationPolicy') != 'departure' or run['status'] != 'accepted' or not run.get('driverAccepted') or not driver or len(seats) < 2 or len(seats) >= driver['capacity'] or start < wanted or start <= now+timedelta(minutes=5) or start.astimezone(AMMAN).date() != wanted.astimezone(AMMAN).date()):
            continue
        pickups = [s for s in run['stops'] if s['kind'] == 'pickup' and s.get('seatId') in {seat['id'] for seat in seats}]
        if not pickups or not all(near(req['from'], s.get('location')) for s in pickups) or not near(req['to'], run['stops'][-1].get('location')):
            continue
        if any(s['studentId'] == req['studentId'] for s in seats) or conflict(state,start,end,student=req['studentId'],exclude=run['id']):
            continue
        fare = max(s['offer']['fare'] for s in seats)
        choices.append({'id':'shared:'+run['id'], 'mode':'SHARED', 'pickup':run['starts'], 'arrival':run['ends'], 'fare':fare, 'driverName':driver['name'], 'seatsAvailable':driver['capacity']-len(seats), 'waitMinutes':round((start-wanted).total_seconds()/60), 'distanceKm':run['distance']})
    choices.sort(key=lambda o: (o['pickup'], o['fare'], o['id']))
    # The prototype uses an explicitly illustrative tariff, not a Jeeny/routing integration.
    # Live operations can still quote waiting requests with a reviewed route and fare.
    if os.getenv('CAMPUS_MODE') == 'prototype' and wanted > now+timedelta(minutes=5):
        distance = round(math.hypot((req['from']['lat']-req['to']['lat'])*111, (req['from']['lng']-req['to']['lng'])*94)*1.3, 1)
        duration = max(10, math.ceil(distance / 25 * 60))
        end = wanted+timedelta(minutes=duration)
        fare = max(2000, round((1000+distance*200)/50)*50)
        for driver in sorted(state['drivers'], key=lambda d:d['id']):
            if driver['eligible'] and driver['available'] and driver['capacity'] >= 1 and not conflict(state,wanted,end,student=req['studentId'],driver=driver['id']):
                choices.insert(0, {'id':'private:'+driver['id'], 'mode':'PRIVATE', 'pickup':req['pickup'], 'arrival':end.isoformat(), 'fare':fare, 'driverName':driver['name'], 'seatsAvailable':1, 'waitMinutes':0, 'distanceKm':distance})
                if not all_drivers:
                    break
    return choices


def attach(state, req, choice):
    start, end = stamp(choice['pickup']), stamp(choice['arrival'])
    if choice['mode'] == 'SHARED':
        run = next(r for r in state['runs'] if 'shared:'+r['id'] == choice['id'])
    else:
        driver_id = choice['id'].split(':',1)[1]
        run = {'id':uid('run'), 'planId':req['planId'], 'day':req['day'], 'direction':'Return', 'mode':'PRIVATE', 'timing':'STANDARD', 'status':'offered', 'driverId':driver_id, 'payout':round(choice['fare']*.9), 'seats':[], 'stops':[], 'starts':start.isoformat(), 'ends':end.isoformat(), 'distance':choice['distanceKm'], 'operatingCost':0, 'platformCost':0, 'declined':[], 'notices':['Prototype distance and fare estimate. Captain acceptance is required.'], 'rotation':{'selected':driver_id,'reason':'Available captain with no overlapping assignment.','exception':False,'repeats':0,'deltaMinutes':0,'deltaCost':0,'candidates':[driver_id]}, 'originalOccupancy':1, 'pickedUp':[], 'confirmationPolicy':'departure','paymentMethod':'COINS'}
        state['runs'].append(run)
    seat_id = uid('seat')
    seat = {'id':seat_id,'studentId':req['studentId'],'runId':run['id'],'mine':False,'status':'offered','pickup':start.isoformat(),'windowEnd':start.isoformat(),'deadline':end.isoformat(),'offer':{'id':uid('offer'),'revision':req.get('revision',1),'fare':choice['fare'],'expires':(start-timedelta(minutes=5)).isoformat()}}
    run['seats'].append(seat)
    pickup = {'id':uid('stop'),'label':req['from']['label'],'at':start.isoformat(),'seatId':seat_id,'kind':'pickup','location':req['from']}
    if run['stops']:
        run['stops'].insert(len(run['stops'])-1,pickup)
    else:
        run['stops'] = [pickup,{'id':uid('stop'),'label':req['to']['label'],'at':end.isoformat(),'kind':'dropoff','location':req['to']}]
    req.update(status='offered',runId=run['id'],options=[],matchedPickup=start.isoformat())
    state['revision'] += 1
    return seat


def refresh_returns(state):
    now = stamp(state['now'])
    for req in state['bookingRequests']:
        if not req.get('autoReturn') or req['status'] not in ['scheduled','waiting','choices']:
            continue
        if now >= stamp(req['cutoff']):
            req.update(status='expired',options=[])
        elif now >= stamp(req['searchAt']):
            req['options'] = options(state,req)
            exact = next((o for o in req['options'] if o['mode'] == req['mode'] and o['waitMinutes'] == 0), None)
            if exact:
                attach(state,req,exact)
            else:
                req['status'] = 'choices'


class Update(Strict):
    pickup: datetime
    mode: Literal['PRIVATE','SHARED']
    revision: int = Field(ge=0)
    key: str = Field(min_length=8,max_length=120)


class Choice(Strict):
    fare: int = Field(gt=0, strict=True)
    optionId: str = Field(max_length=200)
    revision: int = Field(ge=0)
    key: str = Field(min_length=8,max_length=120)


def owned(state, request_id, user):
    req = next((r for r in state['bookingRequests'] if r['id'] == request_id and r['studentId'] == user['id'] and r['direction'] == 'Return'), None)
    if user['role'] != 'student' or not req:
        raise HTTPException(404,'Return journey not found.')
    return req


def receipt(state,user,request_id,body,action):
    key = action+':'+user['id']+':'+request_id+':'+body.key
    fingerprint = body.model_dump_json()
    if key in state['receipts'] and state['receipts'][key] != fingerprint:
        raise HTTPException(409,'This request key was used for a different change.')
    return key, fingerprint, key in state['receipts']


@router.post('/{request_id}/update')
def update(request_id: str, body: Update, user=Depends(verified_user)):
    from .live import get_locked, save, project
    with connect(write=True) as conn:
        state = get_locked(conn)
        req = owned(state,request_id,user)
        key, fingerprint, repeated = receipt(state,user,request_id,body,'return-update')
        if repeated:
            return project(state,user)
        if body.revision != req.get('revision',0):
            raise HTTPException(409,'This return changed. Refresh and review it again.')
        if req['status'] in ['cancelled','expired'] or body.pickup.tzinfo is None:
            raise HTTPException(409,'Use an active return and a time with its timezone.')
        start = body.pickup.astimezone(AMMAN)
        if start.date() != stamp(req['pickup']).astimezone(AMMAN).date() or start <= stamp(state['now'])+timedelta(minutes=5):
            raise HTTPException(422,'Choose a time on the same day, more than five minutes from now.')
        # Never schedule a return before this day's outbound ride reaches campus.
        outbound = [r for r in state['bookingRequests'] if r['studentId'] == user['id'] and r['planId'] == req['planId'] and r['direction'] == 'Outbound' and stamp(r['pickup']).astimezone(AMMAN).date() == start.date() and r['status'] not in ['cancelled','expired']]
        if any(start <= stamp(r['deadline'] or r['pickup']) for r in outbound):
            raise HTTPException(422,'Return time must be after your planned arrival at campus.')
        old = next((r for r in state['runs'] if r['id'] == req.get('runId')),None)
        if old:
            seat = next(s for s in old['seats'] if s['studentId'] == user['id'])
            if seat['status'] in ['dispatched','completed'] or old['status'] in ['dispatched','completed']:
                raise HTTPException(409,'A boarded or completed trip cannot be rescheduled.')
            if seat['status'] not in ['cancelled','unfulfilled']:
                prior_status, accepted, arrived = old['status'], old.get('driverAccepted'), old.get('arrivedAt')
                state = engine(op='command',state=state,command={'type':'cancel','seatId':seat['id']},key=key+':release')
                req = owned(state,request_id,user)
                old = next(r for r in state['runs'] if r['id'] == old['id'])
                # A remaining viable Shared route keeps its captain and accepted fares.
                if old['mode'] == 'SHARED' and len(active(old)) >= 2:
                    old['status'] = prior_status
                    if accepted: old['driverAccepted'] = accepted
                    if arrived: old['arrivedAt'] = arrived
        if conflict(state,start,start+timedelta(minutes=30),student=user['id']):
            raise HTTPException(409,'This time overlaps another active journey.')
        req.pop('runId',None)
        req.update(autoReturn=True, pickup=start.isoformat(),mode=body.mode,revision=body.revision+1,searchAt=(start-timedelta(hours=1)).isoformat(),cutoff=(start-timedelta(minutes=5)).isoformat(),status='scheduled',options=[])
        state['receipts'][key] = fingerprint
        state['revision'] += 1
        refresh_returns(state)
        save(conn,state)
    return project(state,user)


@router.post('/{request_id}/choose')
def choose(request_id: str, body: Choice, user=Depends(verified_user)):
    from .live import get_locked, save, project
    with connect(write=True) as conn:
        state = get_locked(conn)
        req = owned(state,request_id,user)
        key,fingerprint,repeated = receipt(state,user,request_id,body,'return-choice')
        if repeated:
            return project(state,user)
        if req['status'] != 'choices' or body.revision != req.get('revision',0):
            raise HTTPException(409,'This return changed. Review the current offer.')
        choice = next((o for o in options(state,req) if o['id'] == body.optionId),None)
        if choice and choice['fare'] != body.fare:
            raise HTTPException(409,'The fare changed. Review the new price before reserving.')
        if not choice:
            raise HTTPException(409,'That seat or captain is no longer available. Refresh to see alternatives.')
        seat = attach(state,req,choice)
        state = engine(op='command',state=state,command={'type':'accept','seatId':seat['id']},key=key+':reserve')
        state['receipts'][key] = fingerprint
        save(conn,state)
    return project(state,user)
