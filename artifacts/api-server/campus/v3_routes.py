"""Persistent Campus Pass sandbox. Monetary writes are atomic and replay-safe.

Demo identities and test funding are deliberately unavailable when CAMPUS_V3_SANDBOX=0.
The shared TypeScript engine requires Node >=24. No browser state is authoritative.
"""
import base64
import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
import ssl
import sys
import subprocess
import time
from datetime import datetime, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field, model_validator
from psycopg.types.json import Jsonb
from .database import connect

router = APIRouter(prefix='/api/v3', tags=['Campus Pass'])
ROOT = Path(__file__).resolve().parents[3]
KEY = 'campus-pass-v3-server-v1'
SECRET = os.environ.get('CAMPUS_SESSION_SECRET', secrets.token_hex(32)).encode()

def now():
    return datetime.now(timezone.utc).isoformat()

def sandbox():
    if os.environ.get('CAMPUS_V3_SANDBOX', '1') != '1':
        raise HTTPException(503, 'Sandbox identities are disabled. Configure production identity and payment integrations before launch.')

def engine(**request):
    try:
        result = subprocess.run([os.environ.get('CAMPUS_NODE', 'node'), str(ROOT / 'scripts/v3-engine.mjs')], input=json.dumps(request), text=True, capture_output=True, timeout=12, cwd=ROOT)
        if result.returncode:
            raise RuntimeError('Engine process failed')
        output = json.loads(result.stdout)
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as exc:
        raise HTTPException(503, 'Booking engine unavailable. No changes were saved.') from exc
    if 'error' in output:
        raise HTTPException(409, output['error'])
    return output['state']

def get_locked(conn):
    conn.namespace_lock(715034)
    row = conn.locked('SELECT payload FROM campus_demo_state WHERE demo_key=%s', (KEY,)).fetchone()
    if row: return row[0]
    state = engine(op='seed', now=now())
    conn.execute('INSERT INTO campus_demo_state (demo_key,payload) VALUES (%s,%s)', (KEY, Jsonb(state)))
    return state

def save(conn, state):
    conn.execute('UPDATE campus_demo_state SET payload=%s, updated_at=CURRENT_TIMESTAMP WHERE demo_key=%s', (Jsonb(state), KEY))

def tick(state):
    return engine(op='tick', state=state, now=now()) if state.get('clockMode', 'real') == 'real' else state

def scheduler_tick():
    with connect(write=True) as conn:
        state = tick(get_locked(conn))
        save(conn, state)

class Strict(BaseModel):
    model_config = ConfigDict(extra='forbid', allow_inf_nan=False)

class Identity(Strict):
    role: Literal['student', 'driver', 'operations']
    id: str = Field(min_length=1, max_length=20)

@router.post('/session')
def session(body: Identity):
    sandbox()
    if body.id not in ({'student': ['lina'], 'driver': ['a', 'b', 'c'], 'operations': ['ops']}[body.role]):
        raise HTTPException(403, 'Unknown sandbox identity')
    payload = base64.urlsafe_b64encode(json.dumps({'role': body.role, 'id': body.id, 'expires': time.time() + 86400}).encode()).decode()
    signature = hmac.new(SECRET, payload.encode(), hashlib.sha256).hexdigest()
    return {'token': payload + '.' + signature, 'sandbox': True}

def actor(authorization):
    sandbox()
    try:
        token = authorization.removeprefix('Bearer ')
        payload, signature = token.split('.')
        if not hmac.compare_digest(signature, hmac.new(SECRET, payload.encode(), hashlib.sha256).hexdigest()): raise ValueError()
        identity = json.loads(base64.urlsafe_b64decode(payload))
        if identity['expires'] <= time.time(): raise ValueError()
        return identity
    except (AttributeError, ValueError, KeyError, TypeError):
        raise HTTPException(401, 'Choose a valid sandbox identity')

@router.get('/state')
def state(authorization: str | None = Header(default=None)):
    actor(authorization)
    with connect(write=True) as conn:
        state = tick(get_locked(conn))
        save(conn, state)
    return state

class Place(Strict):
    label: str = Field(min_length=2, max_length=180)
    lat: float = Field(ge=31.7, le=32.25)
    lng: float = Field(ge=35.6, le=36.15)

class Day(Strict):
    day: int = Field(ge=0, le=4, strict=True)
    outbound: bool
    back: bool
    pickup: str = Field(pattern=r'^([01]\d|2[0-3]):[0-5]\d$')
    deadline: str = Field(pattern=r'^([01]\d|2[0-3]):[0-5]\d$')
    returnPickup: str = Field(pattern=r'^([01]\d|2[0-3]):[0-5]\d$')
    returnDeadline: str = '16:00'

class Plan(Strict):
    id: str = ''
    period: Literal['WEEK', 'MONTH']
    startDate: str = Field(pattern=r'^\d{4}-\d{2}-\d{2}$')
    pickupLocation: Place
    returnLocation: Place
    area: str = ''
    meeting: str = ''
    returnArea: str = ''
    mode: Literal['PRIVATE', 'SHARED']
    timing: Literal['STANDARD', 'FLEX']
    flex: int = Field(ge=10, le=20, strict=True)
    flexConsent: bool
    sharedConsent: bool
    minGroup: int = 2
    maxFare: int = 3000
    days: list[Day] = Field(min_length=1, max_length=5)

class PlanCommand(Strict):
    type: Literal['plan']
    plan: Plan
    sparse: bool = False
class SeatCommand(Strict):
    type: Literal['accept', 'evening', 'final', 'cancel', 'refund']
    seatId: str = Field(min_length=1, max_length=80)
class RunCommand(Strict):
    type: Literal['driverAccept', 'decline', 'arrive', 'dispatch', 'complete', 'payPrivate', 'rematch', 'fail', 'addSeat']
    runId: str = Field(min_length=1, max_length=80)
class PickupCommand(Strict):
    type: Literal['pickup']
    runId: str
    seatId: str
class TopupCommand(Strict):
    type: Literal['topup']
    amount: int = Field(gt=0, le=1000000, strict=True)
class ClockCommand(Strict):
    type: Literal['clock']
    now: str
class AvailabilityCommand(Strict):
    type: Literal['availability']
    driverId: str
    available: bool
class Policy(Strict):
    enabled: bool
    cooldownDays: int = Field(ge=1, le=30, strict=True)
    maxMinutes: int = Field(ge=0, le=30, strict=True)
    maxCost: int = Field(ge=0, le=100000, strict=True)
class PolicyCommand(Strict):
    type: Literal['policy']
    policy: Policy
Command = Annotated[PlanCommand | SeatCommand | RunCommand | PickupCommand | TopupCommand | ClockCommand | AvailabilityCommand | PolicyCommand, Field(discriminator='type')]
class Request(Strict):
    key: str = Field(min_length=8, max_length=120)
    command: Command

def authorize(identity, command, state):
    role, kind = identity['role'], command['type']
    if role == 'operations': return
    if role == 'student':
        if kind not in ['plan', 'topup', 'accept', 'evening', 'final', 'cancel']:
            raise HTTPException(403, 'This action requires a captain or operator')
        if command.get('sparse'): raise HTTPException(403, 'Fixture controls belong in the operations test panel')
        if 'seatId' in command and not any(s['id'] == command['seatId'] and s['studentId'] == identity['id'] for r in state['runs'] for s in r['seats']):
            raise HTTPException(403, 'This seat belongs to another student')
    elif role == 'driver':
        if kind not in ['driverAccept', 'decline', 'arrive', 'dispatch', 'pickup', 'complete', 'payPrivate', 'availability']:
            raise HTTPException(403, 'Captains cannot confirm passengers or change bookings')
        if kind == 'availability':
            if command['driverId'] != identity['id']: raise HTTPException(403, 'This captain profile is not yours')
        elif not any(r['id'] == command['runId'] and r['driverId'] == identity['id'] for r in state['runs']):
            raise HTTPException(403, 'This route is assigned to another captain')

def normalize(command):
    if command['type'] == 'plan':
        p = command['plan']
        p.update(id='', area=p['pickupLocation']['label'], meeting='Pinned pickup', returnArea=p['returnLocation']['label'], minGroup=2, maxFare=3000)
        duration = (35 if p['mode'] == 'SHARED' else 30) + (p['flex'] if p['timing'] == 'FLEX' else 0)
        for d in p['days']:
            hours, minutes = map(int, d['returnPickup'].split(':'))
            value = hours * 60 + minutes + duration
            if d['back'] and value >= 1440: raise HTTPException(422, 'Return arrival must be before midnight')
            d['returnDeadline'] = f'{value // 60 % 24:02}:{value % 60:02}'
    return command

@router.post('/commands')
def command(body: Request, authorization: str | None = Header(default=None)):
    identity = actor(authorization)
    value = normalize(body.command.model_dump())
    with connect(write=True) as conn:
        state = tick(get_locked(conn))
        authorize(identity, value, state)
        if value['type'] == 'clock': state['clockMode'] = 'test'
        updated = engine(op='command', state=state, command=value, key=f"{identity['role']}:{identity['id']}:{body.key}")
        save(conn, updated)
    return updated

class Reset(Strict):
    confirm: Literal['RESET_CAMPUS_SANDBOX']
    clockMode: Literal['real', 'test'] = 'real'
    now: str | None = None

@router.post('/reset')
def reset(body: Reset, authorization: str | None = Header(default=None)):
    if actor(authorization)['role'] != 'operations': raise HTTPException(403, 'Only operations can reset the sandbox')
    moment = body.now if body.clockMode == 'test' and body.now else now()
    try:
        parsed = datetime.fromisoformat(moment)
        if parsed.tzinfo is None: raise ValueError()
    except ValueError: raise HTTPException(422, 'Use an ISO timestamp with a timezone')
    with connect(write=True) as conn:
        get_locked(conn)
        state = engine(op='seed', now=moment, clockMode=body.clockMode)
        save(conn, state)
    return state

# Explicit search only (no autocomplete); cached and limited to one upstream request/second.
from urllib.parse import urlencode
from urllib.request import Request as UrlRequest, urlopen
from urllib.error import URLError
from threading import Lock
from fastapi import Query
_search_lock = Lock()
_search_cache = {}
_last_search = 0.0
_search_tls = ssl.create_default_context()
# Python.org macOS builds can omit Apple's certificate bundle from default paths.
# Add the trusted platform roots; hostname and chain verification stay enabled.
if sys.platform == 'darwin' and Path('/etc/ssl/cert.pem').is_file():
    _search_tls.load_verify_locations('/etc/ssl/cert.pem')
@router.get('/places')
def places(q: str = Query(min_length=3, max_length=120), authorization: str | None = Header(default=None)):
    actor(authorization)
    return search_places(q)

def search_places(q: str):
    global _last_search
    term = q.strip().lower()
    with _search_lock:
        if term in _search_cache: return _search_cache[term]
        if time.monotonic() - _last_search < 1: raise HTTPException(429, 'Wait a moment before searching again')
        _last_search = time.monotonic()
        url = os.environ.get('CAMPUS_GEOCODER_URL', 'https://nominatim.openstreetmap.org/search') + '?' + urlencode({'q':q, 'format':'jsonv2', 'limit':5, 'countrycodes':'jo', 'viewbox':'35.6,32.25,36.15,31.7', 'bounded':1, 'accept-language':'en'})
        try:
            with urlopen(UrlRequest(url, headers={'User-Agent':'JeenyCampusPassSandbox/1.0 (local campus planning prototype)'}), timeout=6, context=_search_tls) as response:
                data = json.load(response)
            result = [{'label': x['display_name'][:180], 'lat':float(x['lat']), 'lng':float(x['lon'])} for x in data]
        except (URLError, TimeoutError, ValueError, KeyError):
            raise HTTPException(503, 'Address search is unavailable. Place a pin on the map or enter coordinates.')
        if len(_search_cache) >= 500: _search_cache.pop(next(iter(_search_cache)))
        _search_cache[term] = result
        return result
