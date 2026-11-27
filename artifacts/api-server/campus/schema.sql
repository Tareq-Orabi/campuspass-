-- Apply explicitly to the development database before the first Run.
-- Never executed automatically on server startup.
CREATE TABLE IF NOT EXISTS campus_demo_state (
    demo_key text PRIMARY KEY,
    payload jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Isolated, append-only simulation inputs/results. No FK or writes to live state.
CREATE TABLE IF NOT EXISTS campus_sim_snapshots (
    snapshot_id text PRIMARY KEY,
    dataset_id text NOT NULL,
    snapshot_version integer NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS campus_sim_datasets (
    dataset_id text PRIMARY KEY,
    snapshot_id text NOT NULL REFERENCES campus_sim_snapshots(snapshot_id),
    revision integer NOT NULL
);
CREATE TABLE IF NOT EXISTS campus_sim_runs (
    run_id text PRIMARY KEY,
    snapshot_id text NOT NULL REFERENCES campus_sim_snapshots(snapshot_id),
    metadata jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS campus_sim_assignments (
    run_id text NOT NULL REFERENCES campus_sim_runs(run_id),
    request_id text NOT NULL,
    payload jsonb NOT NULL,
    PRIMARY KEY (run_id, request_id)
);

CREATE TABLE IF NOT EXISTS campus_ops_workspaces (
    dataset_id text PRIMARY KEY,
    snapshot_id text NOT NULL REFERENCES campus_sim_snapshots(snapshot_id),
    payload jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS campus_ops_analyses (
    analysis_id text PRIMARY KEY,
    dataset_id text NOT NULL REFERENCES campus_ops_workspaces(dataset_id),
    snapshot_id text NOT NULL REFERENCES campus_sim_snapshots(snapshot_id),
    started_at DOUBLE PRECISION NOT NULL,
    payload jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS campus_ops_recent ON campus_ops_analyses(dataset_id, started_at DESC);

CREATE TABLE IF NOT EXISTS campus_users (
    id text PRIMARY KEY,
    email text NOT NULL UNIQUE,
    password_hash text NOT NULL,
    name text NOT NULL,
    role text NOT NULL CHECK (role IN ('student','driver','operations')),
    verified integer NOT NULL DEFAULT 0,
    approved integer NOT NULL DEFAULT 0,
    disabled integer NOT NULL DEFAULT 0,
    profile jsonb NOT NULL,
    created_at DOUBLE PRECISION NOT NULL
);
CREATE TABLE IF NOT EXISTS campus_sessions (
    token_hash text PRIMARY KEY,
    user_id text NOT NULL REFERENCES campus_users(id),
    csrf text NOT NULL,
    expires DOUBLE PRECISION NOT NULL,
    last_used DOUBLE PRECISION NOT NULL
);
CREATE TABLE IF NOT EXISTS campus_auth_tokens (
    token_hash text PRIMARY KEY,
    user_id text NOT NULL REFERENCES campus_users(id),
    purpose text NOT NULL,
    expires DOUBLE PRECISION NOT NULL,
    used integer NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS campus_rate_limits (
    key text PRIMARY KEY,
    started DOUBLE PRECISION NOT NULL,
    count integer NOT NULL
);
CREATE TABLE IF NOT EXISTS campus_live_state (
    key text PRIMARY KEY,
    payload jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS campus_notifications (
    id text PRIMARY KEY,
    user_id text NOT NULL REFERENCES campus_users(id),
    event_key text NOT NULL UNIQUE,
    title text NOT NULL,
    body text NOT NULL,
    href text NOT NULL,
    due DOUBLE PRECISION NOT NULL,
    expires DOUBLE PRECISION NOT NULL,
    read_at DOUBLE PRECISION,
    cancelled integer NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS campus_deliveries (
    id text PRIMARY KEY,
    event_key text NOT NULL UNIQUE,
    user_id text NOT NULL REFERENCES campus_users(id),
    channel text NOT NULL,
    payload jsonb NOT NULL,
    due DOUBLE PRECISION NOT NULL,
    expires DOUBLE PRECISION NOT NULL,
    attempts integer NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT 'pending',
    lease_until DOUBLE PRECISION NOT NULL DEFAULT 0,
    lease_token text,
    last_error text,
    sent_at DOUBLE PRECISION
);
CREATE INDEX IF NOT EXISTS campus_delivery_due ON campus_deliveries(status,due,lease_until);
CREATE TABLE IF NOT EXISTS campus_push_subscriptions (
    endpoint text PRIMARY KEY,
    user_id text NOT NULL REFERENCES campus_users(id),
    payload jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS campus_worker_status (
    name text PRIMARY KEY,
    heartbeat DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS campus_trip_positions (
    run_id text PRIMARY KEY,
    captain_id text NOT NULL REFERENCES campus_users(id),
    lat DOUBLE PRECISION NOT NULL,
    lng DOUBLE PRECISION NOT NULL,
    captured_at DOUBLE PRECISION NOT NULL,
    expires_at DOUBLE PRECISION NOT NULL
);
