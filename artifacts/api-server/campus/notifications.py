"""Durable inbox and email/Web Push outbox; delivered by the independent worker."""
import json
import os
import secrets
import smtplib
import ssl
import time
from datetime import datetime, timedelta
from email.message import EmailMessage
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import Field
from psycopg.types.json import Jsonb
from .auth import Strict, current_user, operator, public_url, uid
from .database import connect

router = APIRouter(prefix='/api/notifications', tags=['Notifications'])
AMMAN = ZoneInfo('Asia/Amman')


def insert_delivery(conn, user_id, event_key, channel, payload, due, expires):
    conn.execute("INSERT INTO campus_deliveries(id,event_key,user_id,channel,payload,due,expires) VALUES(%s,%s,%s,%s,%s,%s,%s) ON CONFLICT(event_key) DO NOTHING", (uid('delivery'), event_key, user_id, channel, Jsonb(payload), due, expires))


def queue_email(conn, user_id, email, key, title, body, expires, due=None):
    insert_delivery(conn, user_id, key + ':email', 'email', {'email': email, 'title': title, 'body': body}, due or time.time(), expires)


def schedule(conn, state):
    """Called inside the booking transaction. Unique keys prevent duplicate jobs."""
    active_keys = set()
    for run in state['runs']:
        start = datetime.fromisoformat(run['starts']).astimezone(AMMAN)
        night = (start - timedelta(days=1)).replace(hour=18, minute=0, second=0, microsecond=0)
        for seat in run['seats']:
            for stage, due, end in [('evening', night, night + timedelta(hours=4)), ('final', start - timedelta(minutes=15), start - timedelta(minutes=5))]:
                key = seat['id'] + ':' + stage
                active = seat['status'] == 'reserved' and not seat.get(stage) and run['status'] not in ['unfulfilled', 'completed']
                if stage == 'evening' and run.get('confirmationPolicy') == 'departure':
                    active = False
                if stage == 'final' and not seat.get('evening') and run.get('confirmationPolicy') != 'departure':
                    active = False
                if not active:
                    conn.execute("UPDATE campus_notifications SET cancelled=1 WHERE event_key=%s", (key,))
                    conn.execute("UPDATE campus_deliveries SET status='cancelled',payload=%s WHERE event_key LIKE %s AND status IN ('pending','sending')", (Jsonb({}), key + ':%'))
                    continue
                active_keys.add(key)
                title = 'Confirm tomorrow’s ride' if stage == 'evening' else 'Your ride leaves in 15 minutes'
                body = f"Your {'to-campus' if run['direction'] == 'Outbound' else 'return'} ride leaves at {start:%H:%M} on {start:%d %b}. Confirm by {end:%H:%M} Amman time to keep your seat."
                href = '/student/trips?run=' + run['id']
                conn.execute('INSERT INTO campus_notifications(id,user_id,event_key,title,body,href,due,expires) VALUES(%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT(event_key) DO NOTHING', (uid('notice'), seat['studentId'], key, title, body, href, due.timestamp(), end.timestamp()))
                email = conn.execute('SELECT email FROM campus_users WHERE id=%s', (seat['studentId'],)).fetchone()[0]
                queue_email(conn, seat['studentId'], email, key, title, body + '\n\n' + public_url() + href, end.timestamp(), due.timestamp())
                for endpoint, subscription in conn.execute('SELECT endpoint,payload FROM campus_push_subscriptions WHERE user_id=%s', (seat['studentId'],)).fetchall():
                    from .auth import digest
                    insert_delivery(conn, seat['studentId'], key + ':push:' + digest(endpoint), 'push', {'subscription': subscription, 'notification': {'title': title, 'body': body, 'url': href, 'tag': key}}, due.timestamp(), end.timestamp())


@router.get('')
def inbox(user=Depends(current_user)):
    with connect() as conn:
        rows = conn.execute('SELECT id,title,body,href,due,expires,read_at FROM campus_notifications WHERE user_id=%s AND cancelled=0 AND due<=%s ORDER BY due DESC LIMIT 50', (user['id'], time.time())).fetchall()
    return [dict(zip(['id', 'title', 'body', 'href', 'due', 'expires', 'readAt'], r)) for r in rows]


@router.post('/{notice_id}/read')
def mark_read(notice_id: str, user=Depends(current_user)):
    with connect(write=True) as conn:
        conn.execute('UPDATE campus_notifications SET read_at=%s WHERE id=%s AND user_id=%s', (time.time(), notice_id, user['id']))
    return {'ok': True}


@router.get('/push/config')
def push_config(user=Depends(current_user)):
    return {'publicKey': os.getenv('VAPID_PUBLIC_KEY', ''), 'configured': bool(os.getenv('VAPID_PRIVATE_KEY') and os.getenv('VAPID_PUBLIC_KEY') and os.getenv('VAPID_SUBJECT'))}


class PushKeys(Strict):
    p256dh: str = Field(min_length=80, max_length=100, pattern=r'^[A-Za-z0-9_=-]+$')
    auth: str = Field(min_length=20, max_length=30, pattern=r'^[A-Za-z0-9_=-]+$')


class Subscription(Strict):
    endpoint: str = Field(max_length=2000)
    keys: PushKeys
    expirationTime: float | None = None


def safe_push_endpoint(endpoint):
    parts = urlsplit(endpoint)
    host = parts.hostname or ''
    allowed = host == 'fcm.googleapis.com' or host == 'updates.push.services.mozilla.com' or host.endswith('.push.services.mozilla.com') or host == 'web.push.apple.com' or host.endswith('.web.push.apple.com')
    return parts.scheme == 'https' and allowed and parts.port in [None, 443] and not parts.username and not parts.password


@router.post('/push/subscribe')
def subscribe(body: Subscription, user=Depends(current_user)):
    if not safe_push_endpoint(body.endpoint):
        raise HTTPException(422, 'This browser push service is not supported.')
    with connect(write=True) as conn:
        # The same browser can change accounts; never continue sending the previous account's messages.
        conn.execute('DELETE FROM campus_push_subscriptions WHERE endpoint=%s', (body.endpoint,))
        conn.execute('INSERT INTO campus_push_subscriptions(endpoint,user_id,payload) VALUES(%s,%s,%s)', (body.endpoint, user['id'], Jsonb(body.model_dump())))
    return {'message': 'Browser reminders enabled.'}


@router.post('/push/unsubscribe')
def unsubscribe(body: Subscription, user=Depends(current_user)):
    with connect(write=True) as conn:
        conn.execute('DELETE FROM campus_push_subscriptions WHERE endpoint=%s AND user_id=%s', (body.endpoint, user['id']))
    return {'message': 'Browser reminders disabled on this device.'}


def readiness(conn):
    heartbeat = conn.execute("SELECT heartbeat FROM campus_worker_status WHERE name='notifications'").fetchone()
    return {'email': bool(os.getenv('SMTP_HOST') and os.getenv('SMTP_FROM')), 'push': bool(os.getenv('VAPID_PRIVATE_KEY') and os.getenv('VAPID_PUBLIC_KEY') and os.getenv('VAPID_SUBJECT')), 'publicUrl': public_url(), 'https': secure_public_url(), 'worker': bool(heartbeat and heartbeat[0] > time.time() - 90)}


def secure_public_url():
    return public_url().startswith('https://')


@router.get('/operations/status')
def delivery_status(user=Depends(operator)):
    with connect() as conn:
        status = readiness(conn)
        rows = conn.execute('SELECT id,channel,status,attempts,due,last_error FROM campus_deliveries ORDER BY due DESC LIMIT 100').fetchall()
    return {'configuration': status, 'deliveries': [dict(zip(['id','channel','status','attempts','due','error'], r)) for r in rows]}


def deliver_email(payload, delivery_id):
    host, sender = os.getenv('SMTP_HOST'), os.getenv('SMTP_FROM')
    if not host or not sender:
        raise RuntimeError('Email provider is not configured')
    message = EmailMessage()
    message['From'], message['To'], message['Subject'] = sender, payload['email'], payload['title']
    message['Message-ID'] = '<' + delivery_id + '@' + (urlsplit(public_url()).hostname or 'campus.local') + '>'
    message.set_content(payload['body'])
    context = ssl.create_default_context()
    mode = os.getenv('SMTP_SECURITY', 'starttls')
    port = int(os.getenv('SMTP_PORT', '465' if mode == 'ssl' else '587'))
    if mode not in ['ssl', 'starttls']:
        raise RuntimeError('SMTP requires TLS')
    client = smtplib.SMTP_SSL(host, port, timeout=15, context=context) if mode == 'ssl' else smtplib.SMTP(host, port, timeout=15)
    with client:
        if mode == 'starttls':
            client.starttls(context=context)
        if os.getenv('SMTP_USER'):
            client.login(os.environ['SMTP_USER'], os.environ['SMTP_PASSWORD'])
        client.send_message(message)


def deliver_push(payload):
    from pywebpush import webpush, WebPushException
    import requests
    if not all(os.getenv(k) for k in ['VAPID_PRIVATE_KEY','VAPID_PUBLIC_KEY','VAPID_SUBJECT']):
        raise RuntimeError('Browser push is not configured')
    endpoint = payload['subscription']['endpoint']
    if not safe_push_endpoint(endpoint):
        raise RuntimeError('Unsupported push endpoint')
    class NoRedirectSession(requests.Session):
        def post(self, *args, **kwargs):
            kwargs['allow_redirects'] = False
            return super().post(*args, **kwargs)
    try:
        webpush(subscription_info=payload['subscription'], data=json.dumps(payload['notification']), vapid_private_key=os.environ['VAPID_PRIVATE_KEY'], vapid_claims={'sub': os.environ['VAPID_SUBJECT']}, timeout=15, ttl=300, requests_session=NoRedirectSession())
    except WebPushException as exc:
        if exc.response is not None and exc.response.status_code in [404, 410]:
            with connect(write=True) as conn:
                conn.execute('DELETE FROM campus_push_subscriptions WHERE endpoint=%s', (endpoint,))
            return
        raise RuntimeError('Push provider rejected delivery') from exc


def deliver_one():
    if os.getenv('CAMPUS_MODE') == 'prototype':
        return False  # A preview never sends mail or push to real recipients.
    t, lease = time.time(), secrets.token_hex(16)
    with connect(write=True) as conn:
        conn.namespace_lock(715042)
        conn.execute("UPDATE campus_deliveries SET status='expired',payload=%s WHERE expires<=%s AND status IN ('pending','sending')", (Jsonb({}), t))
        row = conn.locked("SELECT id,user_id,channel,payload,attempts FROM campus_deliveries WHERE due<=%s AND expires>%s AND (status='pending' OR (status='sending' AND lease_until<%s)) ORDER BY due LIMIT 1", (t, t, t)).fetchone()
        if not row:
            return False
        delivery_id, user_id, channel, payload, attempts = row
        conn.execute("UPDATE campus_deliveries SET status='sending',lease_until=%s,lease_token=%s,attempts=attempts+1 WHERE id=%s", (t + 90, lease, delivery_id))
        if channel == 'push':
            owner = conn.execute('SELECT user_id FROM campus_push_subscriptions WHERE endpoint=%s', (payload['subscription']['endpoint'],)).fetchone()
            if not owner or owner[0] != user_id:
                conn.execute("UPDATE campus_deliveries SET status='cancelled',payload=%s WHERE id=%s", (Jsonb({}), delivery_id))
                return True
    try:
        if channel == 'email':
            deliver_email(payload, delivery_id)
        else:
            deliver_push(payload)
    except Exception as exc:
        # Keep provider responses, tokens and recipient details out of the UI/logs.
        error = str(exc) if isinstance(exc, RuntimeError) else 'Provider delivery failed (' + type(exc).__name__ + ')'
        with connect(write=True) as conn:
            conn.execute("UPDATE campus_deliveries SET status=%s,due=%s,last_error=%s WHERE id=%s AND lease_token=%s AND status='sending'", ('failed' if attempts >= 7 else 'pending', t + min(60 * 2 ** attempts, 1800), error[:160], delivery_id, lease))
    else:
        with connect(write=True) as conn:
            conn.execute("UPDATE campus_deliveries SET status='sent',sent_at=%s,last_error=NULL,payload=%s WHERE id=%s AND lease_token=%s AND status='sending'", (time.time(), Jsonb({}), delivery_id, lease))
    return True
