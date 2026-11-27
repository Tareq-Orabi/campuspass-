"""Run separately: python -m campus.worker. No open browser is required."""
import logging
import time
from .database import connect, setup_schema
from .live import scheduler_tick
from .notifications import deliver_one


def cycle():
    scheduler_tick()
    with connect(write=True) as conn:
        conn.execute("INSERT INTO campus_worker_status(name,heartbeat) VALUES('notifications',%s) ON CONFLICT(name) DO UPDATE SET heartbeat=excluded.heartbeat", (time.time(),))
        conn.execute('DELETE FROM campus_sessions WHERE expires<%s', (time.time(),))
        conn.execute('DELETE FROM campus_auth_tokens WHERE expires<%s', (time.time() - 86400,))
        conn.execute('DELETE FROM campus_rate_limits WHERE started<%s', (time.time() - 86400,))
    for _ in range(20):
        if not deliver_one():
            break


if __name__ == '__main__':
    setup_schema()
    logging.basicConfig(level=logging.INFO)
    while True:
        try:
            cycle()
        except Exception:
            logging.exception('Notification worker cycle failed')
        time.sleep(5)
