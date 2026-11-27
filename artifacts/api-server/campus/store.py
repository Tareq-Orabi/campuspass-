from contextlib import contextmanager
from psycopg.types.json import Jsonb
from .database import connect
from .seed import DEMO_KEY, initial_state, new_id


def fresh_demo():
    from .booking import add_offers, upgrade
    state = initial_state()
    upgrade(state)
    add_offers(state, state["trips"])
    return state


def ensure_seed():
    # Schema is applied explicitly in development, never as startup-time DDL.
    with connect(write=True) as conn:
        conn.execute(
            "INSERT INTO campus_demo_state (demo_key, payload) VALUES (%s, %s) ON CONFLICT (demo_key) DO NOTHING",
            (DEMO_KEY, Jsonb(fresh_demo())),
        )


def read_state():
    from .booking import upgrade
    with connect() as conn:
        state = conn.execute("SELECT payload FROM campus_demo_state WHERE demo_key = %s", (DEMO_KEY,)).fetchone()[0]
        upgrade(state)
        return state


@contextmanager
def edit_state():
    from .booking import upgrade
    with connect(write=True) as conn:
        state = conn.locked(
            "SELECT payload FROM campus_demo_state WHERE demo_key = %s", (DEMO_KEY,),
        ).fetchone()[0]
        upgrade(state)
        yield state
        state["snapshot_id"] = new_id("snapshot")
        state["snapshot_version"] += 1
        conn.execute(
            "UPDATE campus_demo_state SET payload = %s, updated_at = CURRENT_TIMESTAMP WHERE demo_key = %s",
            (Jsonb(state), DEMO_KEY),
        )
