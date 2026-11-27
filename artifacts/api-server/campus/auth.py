"""Persistent opaque sessions. No browser-selected roles or seeded live accounts."""
import hashlib
import os
import secrets
import time
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from pwdlib import PasswordHash
from psycopg.types.json import Jsonb
from .database import connect

router = APIRouter(prefix='/api/auth', tags=['Accounts'])
hasher = PasswordHash.recommended()
DUMMY_HASH = hasher.hash(secrets.token_urlsafe(24))
COOKIE = 'campus_session'


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def uid(prefix='user'):
    return prefix + '_' + secrets.token_hex(12)


def public_url():
    return os.getenv('CAMPUS_PUBLIC_URL', 'http://127.0.0.1:' + os.getenv('PORT', '18741')).rstrip('/')


def secure_cookie():
    return public_url().startswith('https://')


def check_origin(request):
    origin = request.headers.get('origin')
    allowed = {public_url(), *filter(None, os.getenv('CAMPUS_ALLOWED_ORIGINS', '').split(','))}
    if origin and origin.rstrip('/') not in allowed:
        raise HTTPException(403, 'This website is not allowed to change this account.')
    if request.headers.get('sec-fetch-site') == 'cross-site' and not origin:
        raise HTTPException(403, 'A trusted origin is required.')


def rate_limit(request, action, identity='', maximum=10, window=900):
    if os.getenv('CAMPUS_MODE') == 'prototype':
        return  # Public sample accounts are for quick workspace switching.
    # Do not trust client-supplied forwarding headers. Proxy trust belongs in uvicorn.
    ip = request.client.host if request.client else 'unknown'
    key = digest(action + ':' + ip + ':' + identity)
    t = time.time()
    blocked = False
    with connect(write=True) as conn:
        conn.namespace_lock(715040)
        row = conn.locked('SELECT started,count FROM campus_rate_limits WHERE key=%s', (key,)).fetchone()
        if not row:
            conn.execute('INSERT INTO campus_rate_limits(key,started,count) VALUES(%s,%s,1)', (key, t))
        elif t - row[0] >= window:
            conn.execute('UPDATE campus_rate_limits SET started=%s,count=1 WHERE key=%s', (t, key))
        elif row[1] >= maximum:
            blocked = True
        else:
            conn.execute('UPDATE campus_rate_limits SET count=count+1 WHERE key=%s', (key,))
    if blocked:
        raise HTTPException(429, 'Too many attempts. Please try again later.', headers={'Retry-After': str(window)})


COLUMNS = 'id,email,password_hash,name,role,verified,approved,disabled,profile,created_at'


def user_dict(row):
    if row is None:
        return None
    return dict(zip(COLUMNS.split(','), row))


def public_user(user):
    return {key: user[key] for key in ['id', 'email', 'name', 'role', 'verified', 'approved', 'profile']}


def current_user(request: Request):
    token = request.cookies.get(COOKIE, '')
    # Deliberately unauthenticated workspace navigation only in the isolated prototype.
    workspace = request.headers.get('x-campus-workspace')
    if os.getenv('CAMPUS_MODE') == 'prototype' and (workspace or not token):
        role = workspace or 'student'
        if role not in ['student','driver','operations']:
            raise HTTPException(422,'Choose Student, Captain or Operations.')
        if request.method not in ['GET','HEAD','OPTIONS']:
            check_origin(request)
        with connect() as conn:
            user = user_dict(conn.execute('SELECT ' + COLUMNS + ' FROM campus_users WHERE id=%s', ('prototype_'+role,)).fetchone())
        if not user or user['disabled']:
            raise HTTPException(503,'Prototype workspace is not initialized.')
        request.state.csrf = ''
        return user
    if not token:
        raise HTTPException(401, 'Sign in to continue.')
    t = time.time()
    with connect(write=True) as conn:
        session = conn.execute('SELECT user_id,csrf,expires,last_used FROM campus_sessions WHERE token_hash=%s', (digest(token),)).fetchone()
        if not session or session[2] <= t or session[3] < t - 7200:
            raise HTTPException(401, 'Your session has expired. Please sign in again.')
        user = user_dict(conn.execute('SELECT ' + COLUMNS + ' FROM campus_users WHERE id=%s', (session[0],)).fetchone())
        if not user or user['disabled']:
            raise HTTPException(401, 'This account is unavailable.')
        if request.method not in ['GET', 'HEAD', 'OPTIONS']:
            check_origin(request)
            if not secrets.compare_digest(request.headers.get('x-csrf-token', ''), session[1]):
                raise HTTPException(403, 'Refresh this page before submitting the change.')
        conn.execute('UPDATE campus_sessions SET last_used=%s WHERE token_hash=%s', (t, digest(token)))
    request.state.csrf = session[1]
    return user


def verified_user(user=Depends(current_user)):
    if not user['verified']:
        raise HTTPException(403, 'Verify your email before booking or driving.')
    if user['role'] == 'driver' and not user['approved']:
        raise HTTPException(403, 'Your captain application is awaiting operations approval.')
    return user


def operator(user=Depends(verified_user)):
    if user['role'] != 'operations':
        raise HTTPException(403, 'Operations access is required.')
    return user


class Strict(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)


class Register(Strict):
    email: EmailStr
    password: str = Field(min_length=12, max_length=128)
    name: str = Field(min_length=2, max_length=80)
    role: str = Field(pattern='^(student|driver)$')
    plate: str = Field(default='', max_length=30)
    capacity: int = Field(default=4, ge=1, le=4)


class Login(Strict):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class Email(Strict):
    email: EmailStr


class Token(Strict):
    token: str = Field(min_length=30, max_length=200)


class ResetPassword(Token):
    password: str = Field(min_length=12, max_length=128)


def queue_token(conn, user, purpose):
    from .notifications import queue_email
    token = secrets.token_urlsafe(32)
    expiry = time.time() + (86400 if purpose == 'verify' else 1800)
    # A new message does not invalidate a still-valid previously sent link.
    conn.execute('INSERT INTO campus_auth_tokens(token_hash,user_id,purpose,expires) VALUES(%s,%s,%s,%s)', (digest(token), user['id'], purpose, expiry))
    title = 'Verify your Campus Pass email' if purpose == 'verify' else 'Reset your Campus Pass password'
    link = public_url() + '/account/' + purpose + '#token=' + token
    queue_email(conn, user['id'], user['email'], uid('account'), title, title + '. Open this link and confirm your request:\n\n' + link + '\n\nIf you did not request this, you can ignore this message.', expiry)


@router.post('/register', status_code=202)
def register(body: Register, request: Request):
    check_origin(request)
    rate_limit(request, 'register', maximum=8)
    email = str(body.email).lower()
    if body.role == 'driver' and len(body.plate.strip()) < 3:
        raise HTTPException(422, 'Enter your vehicle plate before applying as a captain.')
    encoded = hasher.hash(body.password)
    with connect(write=True) as conn:
        conn.namespace_lock(715041)
        user = user_dict(conn.execute('SELECT ' + COLUMNS + ' FROM campus_users WHERE email=%s', (email,)).fetchone())
        if not user:
            user = {'id': uid(), 'email': email}
            profile = {'plate': body.plate, 'capacity': body.capacity} if body.role == 'driver' else {}
            conn.execute('INSERT INTO campus_users(id,email,password_hash,name,role,approved,profile,created_at) VALUES(%s,%s,%s,%s,%s,%s,%s,%s)', (user['id'], email, encoded, body.name, body.role, int(body.role == 'student'), Jsonb(profile), time.time()))
            queue_token(conn, user, 'verify')
    return {'message': 'If this email is new, a verification email has been queued. You can sign in to check your account.'}


@router.post('/login')
def login(body: Login, request: Request, response: Response):
    check_origin(request)
    rate_limit(request, 'login-ip', maximum=40)
    rate_limit(request, 'login', str(body.email).lower(), maximum=8)
    with connect() as conn:
        user = user_dict(conn.execute('SELECT ' + COLUMNS + ' FROM campus_users WHERE email=%s', (str(body.email).lower(),)).fetchone())
    valid = hasher.verify(body.password, user['password_hash'] if user else DUMMY_HASH)
    if not valid or not user or user['disabled']:
        raise HTTPException(401, 'Email or password is incorrect.')
    token, csrf = secrets.token_urlsafe(48), secrets.token_urlsafe(32)
    t = time.time()
    with connect(write=True) as conn:
        previous = request.cookies.get(COOKIE)
        if previous:
            conn.execute('DELETE FROM campus_sessions WHERE token_hash=%s', (digest(previous),))
        conn.execute('INSERT INTO campus_sessions(token_hash,user_id,csrf,expires,last_used) VALUES(%s,%s,%s,%s,%s)', (digest(token), user['id'], csrf, t + 86400, t))
    response.set_cookie(COOKIE, token, max_age=86400, httponly=True, secure=secure_cookie(), samesite='lax', path='/')
    return {'user': public_user(user), 'csrf': csrf}


@router.get('/me')
def me(request: Request, user=Depends(current_user)):
    return {'user': public_user(user), 'csrf': request.state.csrf}


@router.post('/logout')
def logout(request: Request, response: Response, user=Depends(current_user)):
    with connect(write=True) as conn:
        conn.execute('DELETE FROM campus_sessions WHERE token_hash=%s', (digest(request.cookies[COOKIE]),))
    response.delete_cookie(COOKIE, path='/', secure=secure_cookie(), httponly=True, samesite='lax')
    return {'message': 'Signed out.'}


@router.post('/resend')
def resend(request: Request, user=Depends(current_user)):
    rate_limit(request, 'resend', user['id'], maximum=3, window=3600)
    if not user['verified']:
        with connect(write=True) as conn:
            queue_token(conn, user, 'verify')
    return {'message': 'Verification email queued. Check your inbox shortly.'}


@router.post('/forgot')
def forgot(body: Email, request: Request):
    check_origin(request)
    rate_limit(request, 'forgot', maximum=5)
    with connect(write=True) as conn:
        user = user_dict(conn.execute('SELECT ' + COLUMNS + ' FROM campus_users WHERE email=%s', (str(body.email).lower(),)).fetchone())
        if user and not user['disabled']:
            queue_token(conn, user, 'reset')
    return {'message': 'If an account exists, a password reset email has been queued.'}


def consume(conn, token, purpose):
    row = conn.locked('SELECT user_id,expires,used FROM campus_auth_tokens WHERE token_hash=%s AND purpose=%s', (digest(token), purpose)).fetchone()
    if not row or row[1] <= time.time() or row[2]:
        raise HTTPException(400, 'This link has expired or was already used. Request a new one.')
    conn.execute('UPDATE campus_auth_tokens SET used=1 WHERE token_hash=%s', (digest(token),))
    return row[0]


@router.post('/verify')
def verify(body: Token, request: Request):
    check_origin(request)
    rate_limit(request, 'verify', maximum=20)
    with connect(write=True) as conn:
        user_id = consume(conn, body.token, 'verify')
        conn.execute('UPDATE campus_users SET verified=1 WHERE id=%s', (user_id,))
    return {'message': 'Email verified. You can now sign in and continue.'}


@router.post('/reset')
def reset_password(body: ResetPassword, request: Request):
    check_origin(request)
    rate_limit(request, 'reset', maximum=10)
    encoded = hasher.hash(body.password)
    with connect(write=True) as conn:
        user_id = consume(conn, body.token, 'reset')
        conn.execute('UPDATE campus_users SET password_hash=%s WHERE id=%s', (encoded, user_id))
        conn.execute('DELETE FROM campus_sessions WHERE user_id=%s', (user_id,))
        conn.execute("UPDATE campus_auth_tokens SET used=1 WHERE user_id=%s AND purpose='reset'", (user_id,))
    return {'message': 'Password changed. Sign in again with your new password.'}
