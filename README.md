# Campus Pass — interactive prototype with optional live backend

The current default is the **prototype**, as requested. Open `/student`, `/driver`, or `/operations` directly. The always-visible **Student / Captain / Operations** navigation changes workspaces immediately. No login, logout, password, registration, or verification step is required. Each page loads its corresponding sample identity and persisted data.

The local prototype uses a separate `.campus-prototype/state.sqlite3` database and creates three sample identities, a scheduled return, and 100 sample coins. A fresh judging workspace opens with Lina's Private ride from Khalda to the University of Jordan on Sunday, leaving at 07:40, arriving by 08:00, with an offer of 4.50 JOD. The public Railway demo gives each browser its own set of sample data for seven days. The prototype never sends real email or browser push messages and does not process real money.

Set `CAMPUS_MODE=live` explicitly to use the optional real-account backend described below. Live mode starts empty, exposes no quick-access credentials, and requires email/provider configuration. The previous model-testing sandbox remains separate under `CAMPUS_MODE=sandbox`.

## Architecture

- React/Vite builds static files into `artifacts/campus-pass/dist/public`.
- FastAPI owns booking writes. Prototype requests select one of the fixed sample workspaces; optional live mode authenticates each request. The static site calls `/api` on the same origin through Caddy; it needs no secrets in JavaScript.
- PostgreSQL is the deployment database. SQLite is supported for local development with the same schema and transactions.
- Accounts, sessions, one-time email tokens, notification inbox/outbox and browser subscriptions use persistent tables. A separate worker processes scheduled notifications even when no browser is open.
- The shared TypeScript engine enforces confirmations, cancellation, boarding, pickup, completion, Shared holds/captures and Private JOD cash collection.

## Accounts and trip flow

1. A student or captain registers and verifies their email. Passwords use Argon2id; opaque sessions use HttpOnly cookies and a separate CSRF token. Password reset revokes previous sessions. Public registration cannot create operators.
2. Operations reviews the captain and vehicle, then approves the account. The captain marks themselves available.
3. A student pins their pickup/return and requests weekly or monthly journeys. These are actual waiting requests, not automatically fabricated rides.
4. Operations selects one Private request or 2–4 real Shared requests with the same pickup time and meeting points (within 100 m), checks the route, and enters duration, distance, fare and captain payout. The server enforces capacity, overlapping assignments and outbound arrival deadlines. Operations reviews quotes manually. Map navigation and arrival estimates use OSRM when configured.
5. Each student accepts their own quote. Private reserves a per-ride JOD payment; Shared reserves Campus Balance. Operations records Shared funding only against a unique receipt for an actual received cash/bank payment. There is no card gateway or automatic bank reconciliation.
6. A reminder opens the prior evening at **18:00 Amman**, with confirmation until **22:00**. After that confirmation, the second reminder opens **15 minutes before departure**, closing **5 minutes before departure**. Opening a link never submits attendance. Missed checks expire the booking and release unused holds.
7. Captain acceptance, arrival, boarding, ordered pickups, completion and Private cash receipt are recorded separately. A replacement captain must accept again. Operations can cancel an unserviceable route or reassign an available captain; it cannot confirm attendance on behalf of students.

## Start locally

Requires Node 24+, Python 3.12+ and pnpm. The runner installs missing dependencies and builds the frontend from source.

```sh
python3 scripts/run-campus.py
```

Set `CAMPUS_PUBLIC_URL` to the preview origin you actually use (for example `http://127.0.0.1:18741`). Run the worker in another process with the same environment/database:

```sh
PYTHONPATH=artifacts/api-server .venv/bin/python -m campus.worker
```

In optional live mode, without SMTP configuration registration emails stay queued and accounts stay unverified. Nothing silently bypasses verification or claims delivery. Operations → Reminders shows provider/worker readiness and delivery attempts.

## Optional live deployment: static frontend and API

The repository includes `Dockerfile`, `compose.yaml`, `deploy/Caddyfile`, a hash-pinned `requirements-live.txt` and `.env.example`.

1. Point your public hostname at the server. Copy `.env.example` to `.env` in server secrets and set the hostname, public HTTPS URL, a random alphanumeric PostgreSQL password, SMTP settings and VAPID settings. Do not commit `.env`.
2. Generate VAPID keys once and keep the private key stable across restarts:

```sh
PYTHONPATH=artifacts/api-server .venv/bin/python -m campus.manage generate-vapid --output /secure/path/vapid.env
```

3. Start the services:

```sh
docker compose up --build -d
```

Caddy serves only the static build and proxies `/api` to FastAPI; it obtains HTTPS certificates for the configured hostname. PostgreSQL has a durable volume and no published port. The worker has the same database and provider configuration as the API.

4. Provision the first real operator explicitly (the command prompts for a password and never prints or logs it):

```sh
docker compose exec api python -m campus.manage create-operator --email YOUR_EMAIL --name YOUR_NAME
```

5. Register an actual student and captain, verify the delivered emails, approve the captain, enable browser notifications through the Notifications page, and check Operations → Reminders. Confirm both scheduled messages arrive on the real device before opening the service to riders.

The domain, SMTP sender/provider credentials and running host must be supplied before external delivery can be activated. This repository does not purchase a domain or create a hosted database. The Compose stack has not been deployed to a public host by this change.

For a separately hosted static frontend, prefer a reverse proxy for `/api` on that same origin. A different API subdomain on the same site can use `VITE_API_BASE_URL` and an explicit `CAMPUS_ALLOWED_ORIGINS`; avoid unrelated cross-site cookie setups. Never put SMTP, database or VAPID private keys in `VITE_*` variables.

### Public Railway demo

Use the repository root Dockerfile with its default `railway` target and `/api/health` as the health check. The service starts FastAPI on Railway's `PORT` and configures its public origin from `RAILWAY_PUBLIC_DOMAIN`. Build on Linux x86-64 to include the CPU-only Qwen model. The checkout contains the reproducible build instructions and checksums. The image build downloads the runtime and model weights.

Run one replica. Mount a Railway volume at `/data` to retain demo SQLite files across deployments. The container initializes ownership of the mount and runs the API and model as the `campus` user. Without a volume, demo workspaces start fresh on redeploy. Demo roles can switch within a browser, and each browser only sees its own sample rides. Account creation and password endpoints are disabled on the public demo. Real accounts require the separate live stack with a durable database and providers.

## Delivery behavior and operations

- Reminder jobs are inserted transactionally with booking changes and have unique event keys. Workers claim jobs with database locks and expiring leases; transient failures retry with backoff while the confirmation window is open.
- Delivery is **at least once**: a crash after a provider accepts a message but before its acknowledgement is stored can cause a duplicate. Stable email Message-ID and push tags reduce duplicates; they are not an exactly-once guarantee.
- Cancelled/completed/confirmed stages cancel pending reminder jobs. A message already accepted by a provider cannot be recalled. Provider-accepted email is not proof of inbox placement; push also depends on device connectivity and browser permission.
- SMTP uses TLS. Browser push requires HTTPS and user permission (some mobile platforms require installing the site to the Home Screen). No permission prompt is triggered automatically.
- Outbox payloads are scrubbed after delivery/expiry. Back up the database and VAPID secrets; monitor worker heartbeat and failed delivery, and apply a retention policy appropriate to the service before scaling up.
- Booking state is serialized per campus in one database transaction. This favors consistency for a single-campus deployment; scale-out partitioning and a route optimization provider are future integration work.

## Validation

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-live.txt
.venv/bin/python -m pip install -r requirements-test.txt
pnpm typecheck
pnpm --filter @workspace/campus-pass test:v3
pnpm --filter @workspace/campus-pass build
PYTHONPATH=artifacts/api-server .venv/bin/python -m unittest campus.test_live -v
CAMPUS_MODE=sandbox PYTHONPATH=artifacts/api-server .venv/bin/python -m unittest campus.test_v3 campus.test_booking campus.test_operations campus.test_simulation -q
```

The prototype quick-access checks run with `python -m unittest campus.test_prototype -q`.

Tests use disposable databases and provider doubles, never real recipient delivery. Live-provider delivery and public HTTPS deployment must be verified with the deployment's actual configuration.

See `CONNECTED-SANDBOX.md` and `LEGACY-BACKEND.md` for the older explicit simulation environment. Its identities, generated co-riders and credits are not used by the live API.

### Return journeys

Return is enabled with the initially selected service day; enabling another outbound day also selects its return. Each selected day has an independent finish time and pinned home destination. New returns remain scheduled until one hour before departure, then the persistent scheduler searches available captains and compatible Shared seats. Moving the finish time changes only that dated return. Changes inside the one-hour window trigger an immediate search.

Same-day returns use a departure confirmation (15 to 5 minutes before pickup), rather than requiring an impossible night-before confirmation for a ride just created. Outbound bookings keep both checks. A confirmed seat is required before boarding; completion captures its coins once. **Private returns now use coins**, following the updated requirement; outbound Private rides retain JOD payment. Prototype arithmetic uses 1 coin = 1 JOD, with integer thousandths internally. The sample student starts with 100 sample coins; no money moves.

If no Shared seat exists at the requested time, the student sees Private availability and the earliest compatible Shared departure that day, with wait duration, fare, captain, arrival estimate, and empty seats. A later departure or mode switch always requires their choice. Reservation rechecks capacity and availability under the database lock. Existing passengers' accepted fares are preserved. Edits release the old hold and cancel its reminder atomically; duplicate submissions cannot double-charge, and stale revisions are rejected.

Prototype Private quotes use an illustrative distance-based tariff and available sample captains. They are not live Jeeny bookings or traffic-based ETAs. Shared matching conservatively requires matching endpoints within 100 metres and an accepted captain. Optional live mode requires operations-reviewed Private quotes; no external dispatch provider is configured. Prototype email/push delivery remains disabled.

Return regression command:

```sh
CAMPUS_MODE=live PYTHONPATH=artifacts/api-server python -m unittest campus.test_returns campus.test_prototype -v
```

### Actual local AI ride advisor

Student → Trips and Operations include **Campus AI**. Select a real return or the clearly marked noon-return example, then choose lowest cost, earliest arrival, or a balance, plus budget and maximum waiting time. Qwen3-0.6B ranks the eligible ride/captain combinations. All prices, seats, wait times and arrival facts displayed beside the recommendation come from the booking system. AI never books a seat or changes a fare.

Install the optional CPU runtime and approximately 462 MiB quantized model once:

```sh
python3 scripts/setup-ai.py
```

Then start the prototype normally. Its API starts the local model on loopback port 18750 and stops its owned model process on shutdown. It can also be started separately:

```sh
.cache/campus-ai/runtime/bin/python scripts/serve-ai.py
```

Model/runtime files and logs live in ignored `.cache/campus-ai/`. The download is SHA-256 verified. This uses [Qwen3 GGUF weights](https://huggingface.co/bartowski/Qwen_Qwen3-0.6B-GGUF) with [llama-cpp-python](https://llama-cpp-python.readthedocs.io/en/latest/). No paid API key is required. Names, exact coordinates, emails and booking IDs are excluded from the model prompt. Only anonymous candidate facts and the selected priority are compared. Local reasoning typically takes several seconds and can take up to a minute. The model considers anonymous ride facts; internal reasoning is never displayed or logged. The CPU model is small and its advice can be imperfect; compare the facts before reserving.

The adapter validates that the output ranks only the actual eligible candidates. Unavailable/invalid model output falls back to an explicitly labelled **Basic comparison · AI unavailable**. Budget and wait limits are applied before inference; booking availability and price are checked again by the existing transaction. Responses are cached for 60 seconds using the full anonymous candidate input; inference occurs outside the booking database lock. Prototype example comparisons cannot be booked. Docker deployments need a separately reachable model service configured with `CAMPUS_AI_URL`; the Linux API image does not include model weights.

### Commute interface

The student home now has service shortcuts, a next-journey map, vehicle details and a booking progress indicator. Trips separates bookings, return scheduling and the AI comparison into addressable tabs (`#bookings`, `#returns`, `#campus-ai`). Choosing Shared or Private from home preselects that service in the planner while retaining the saved schedule.

Maps draw road geometry between the stored meeting points when routing is configured. The sample journey can demonstrate a moving captain without collecting GPS from the no-login prototype. The captain’s pickup navigation uses the first active pickup; cancelled passenger stops are excluded. Cash fares remain JOD and Campus Balance is displayed as coins. A failed runtime/config request shows a reconnect screen instead of incorrectly switching a no-login prototype to the sign-in flow.

The `test:v3` command also runs journey presentation regressions (student ownership, active-ride priority, confirmation windows, expired offers, cancelled stops and captain pickup selection). Preview QA uses disposable data, separate from the prototype’s persisted presentation data.


### Road directions and live captain location

Set **CAMPUS_OSRM_URL** to a trusted OSRM car router covering the service area. The backend sends coordinates to that router. The fixed sample journey and simulated approach include recorded road directions from OSRM and OpenStreetMap so the presentation can draw its route without a live routing request. Select **Preview captain** on the map to see the road-based arrival estimate change.

In live mode, the assigned, verified captain can select **Share my live location** from 30 minutes before an accepted ride. Sharing requires browser location permission and HTTPS on a phone. Keep the captain page open and active. Only the assigned captain, operations, and passengers with an active reserved seat can read the position. The app retains the latest position and expires it after 75 seconds without a fresh update. Sharing stops on request or when the ride is inactive. OSRM driving estimates exclude live traffic and time spent waiting at stops.
