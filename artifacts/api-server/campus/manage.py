"""Explicit operator provisioning and VAPID setup. No default accounts or passwords."""
import argparse
import base64
import getpass
import os
import time
from pathlib import Path
from email_validator import validate_email
from psycopg.types.json import Jsonb
from .auth import hasher, uid
from .database import connect, setup_schema


def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest='command', required=True)
    admin = sub.add_parser('create-operator')
    admin.add_argument('--email', required=True)
    admin.add_argument('--name', required=True)
    sub.add_parser('migrate')
    vapid = sub.add_parser('generate-vapid')
    vapid.add_argument('--output', required=True)
    args = parser.parse_args()
    if args.command == 'generate-vapid':
        from cryptography.hazmat.primitives.asymmetric import ec
        from cryptography.hazmat.primitives import serialization
        key = ec.generate_private_key(ec.SECP256R1())
        encode = lambda b: base64.urlsafe_b64encode(b).decode().rstrip('=')
        private = encode(key.private_numbers().private_value.to_bytes(32,'big'))
        public = encode(key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint))
        fd = os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd,'w') as f:
            f.write('VAPID_PRIVATE_KEY=' + private + '\nVAPID_PUBLIC_KEY=' + public + '\n')
        print('VAPID key pair saved with owner-only permissions. Store this file in server secrets.')
        return
    setup_schema()
    if args.command == 'migrate':
        print('Schema ready.')
        return
    email = validate_email(args.email, check_deliverability=False).normalized.lower()
    password = getpass.getpass('Operator password (12+ characters): ')
    if len(password) < 12 or len(password) > 128 or password != getpass.getpass('Confirm password: '):
        raise SystemExit('Password length or confirmation is invalid.')
    with connect(write=True) as conn:
        if conn.execute('SELECT id FROM campus_users WHERE email=%s', (email,)).fetchone():
            raise SystemExit('Account already exists. No role was changed.')
        conn.execute('INSERT INTO campus_users(id,email,password_hash,name,role,verified,approved,profile,created_at) VALUES(%s,%s,%s,%s,%s,1,1,%s,%s)', (uid(), email, hasher.hash(password), args.name, 'operations', Jsonb({}), time.time()))
    print('Operator created. No credentials were written to logs.')


if __name__ == '__main__':
    main()
