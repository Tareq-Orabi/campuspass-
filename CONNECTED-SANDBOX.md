# Jeeny Campus Pass

A connected campus mobility sandbox with Student, Driver and Operations workspaces. The accepted visual design is retained; illustrations use SVG/CSS. The current interface uses real HTTP APIs and durable database transactions, with synthetic identities, co-riders, fares and travel estimates.

## Run

Requires Node 24+ and Python 3.12+. From the project root:

```sh
pnpm install --frozen-lockfile
python3 scripts/run-campus.py
```

Open http://127.0.0.1:18741. `PORT` and `HOST` override the listening address. The startup script builds the frontend when needed and starts FastAPI. API documentation is at `/docs`.

For frontend development, start the Python server with `PORT=18743`, then run `pnpm --filter @workspace/campus-pass dev:v3`. Vite serves port 18742 and proxies `/api` to 18743. Set `CAMPUS_API_URL` to change that proxy target. Do not use a static preview server for booking tests.

SQLite persists in `.campus-demo/state.sqlite3` by default; `CAMPUS_SQLITE_PATH` selects an isolated test database. `DATABASE_URL` selects PostgreSQL. V3 uses its own `campus-pass-v3-server-v1` record and never resets the original booking dataset.

## Booking behavior

- Pickup and return destinations are actual latitude/longitude pins, with address search, optional device location, draggable markers, and an accessible coordinate-entry fallback. Captains can open the saved location pin. The sandbox service area is 31.7–32.25 latitude, 35.6–36.15 longitude.
- A week spans seven dates from its selected start. A month spans the selected calendar month. Selected Sunday–Thursday schedules materialize into individual dated journeys. Outbound and return have separate controls; return arrival is calculated by the server, not entered as a deadline.
- Shared groups and fares are service policy. Students cannot set a minimum group or maximum fare. They review the proposed route and exact quote before reserving.
- **Private:** reserve without Campus Balance, complete the ride, then pay the captain in JOD. The sandbox records cash receipt explicitly; no payment gateway is called. Private reservations, cancellations and refunds never touch the Shared ledger. Captain earnings are recorded only once after cash collection.
- **Shared:** reserve funds on acceptance; completion captures once. Cancellation or failed service releases unused holds. Refunds link to a completed seat. Money uses integer fils.
- The first attendance check is **18:00–22:00 on the previous evening, Asia/Amman**. The second opens **15 minutes before vehicle pickup**, with a ten-minute response window. The server expires missed confirmations and releases reservations. Students cannot advance time or respond for another passenger.
- Captains accept their own assignments, report arrival within 30 minutes of pickup, start boarding after all checks, record pickups in order, and complete at the modeled arrival time. They cannot confirm passengers. Reassignment clears the previous captain’s acceptance and arrival.
- Operations provides live search, filters, date sorting, pagination, journey inspection, availability controls and recovery actions. Planning-model comparisons and test controls are separate panels.

## Server contract

`POST /api/v3/session` issues a signed, expiring sandbox role token. `GET /api/v3/state` returns the database snapshot. `POST /api/v3/commands` validates a typed command, actor permissions and ownership, executes the shared TypeScript business engine, and commits atomically. A request key is scoped to its actor; duplicate requests do not double-charge or pay, and conflicting reuse returns 409. The browser retries uncertain requests with the same key.

`POST /api/v3/reset` is restricted to Operations and requires `RESET_CAMPUS_SANDBOX`. `GET /api/v3/places?q=...` proxies explicit address searches. Booking state never falls back to browser storage. Only an unsubmitted planner draft and chosen sandbox captain use session storage.

The Python service invokes `scripts/v3-engine.mjs` using Node 24; `src/v3/domain.ts` is the single authoritative transition implementation. SQLite uses `BEGIN IMMEDIATE`; PostgreSQL uses a namespace advisory lock and row lock. A five-second server worker evaluates expiry even with no browser open. Reads and commands also evaluate real-time expiry. The interface polls every five seconds and displays connection failures.

## Testing in the interface

1. Create a weekly or monthly plan with location pins. For Shared, add simulated funds through Balance. Private needs no top-up.
2. Reserve a journey as Student. In Driver, select its proposed captain and accept the route.
3. In **Operations → Test scenarios**, select the journey and advance to the night-before checkpoint. The shared sandbox clock switches from real time to a paused test clock.
4. Confirm your own ride as Student. For Shared, explicitly submit the synthetic co-rider responses in the Operations test panel.
5. Advance to 15 minutes before pickup. Confirm again as Student and submit the co-rider responses. As Driver, report arrival and start boarding.
6. Advance to each pickup checkpoint and record each pickup as Driver. Advance to destination time and complete. For Private, record the agreed cash received. For Shared, inspect the capture and released hold.
7. Test missed checks, cancellation, insufficient balance, unavailable/declining captains, rematching, refunds, and repeated requests. Clock advancement affects every journey in this sandbox. Resetting the sandbox returns to real time and clears only its test records.

## Verification

```sh
pnpm typecheck
pnpm --filter @workspace/campus-pass build
pnpm --filter @workspace/campus-pass test:v3
PYTHONPATH=artifacts/api-server python -m unittest campus.test_v3 campus.test_booking campus.test_operations campus.test_simulation
```

Verified on 27 November 2026: **54 domain tests + 25 current HTTP/API tests + 43 existing backend tests = 122 passing tests**. Workspace TypeScript checks and the production build pass. Browser checks cover map search and pin selection, a distinct return destination retained after reload, weekly/monthly creation, a zero-balance Private lifecycle through both confirmations and cash collection, Shared insufficient-funds handling/top-up/reservation, table search/filter/sort/pagination, and responsive views at 360, 390, 768 and 1440 pixels. No page-level horizontal overflow or JavaScript console errors were observed in the final checks.

`campus.test_v3` exercises the actual HTTP routes against a temporary SQLite database. It covers successful Shared and Private lifecycles, zero-balance Private payment, refund/cancel isolation, monthly expansion, role/ownership failures, server-derived policy, malformed inputs, duplicate and concurrent writes, client recreation, clock boundaries, background expiry, unavailable captains and recovery. Domain tests cover leap years, year boundaries, exact confirmation timing, fare protection, rotation, ordered pickups and accounting invariants. Existing legacy backend tests are retained.

## Integration boundaries

This is a **connected testing sandbox, not a production transport service**. Role selection intentionally grants access to demo identities; signed tokens enforce the selected role but do not authenticate a real person. Setting `CAMPUS_V3_SANDBOX=0` disables sandbox sessions and writes until production identity/payment services are integrated. Synthetic compatible co-riders and fixed travel estimates are still used; location pins do not constitute real traffic routing or a live fleet integration. Real card processing, automated settlement, SMS/push delivery, and real driver identity/GPS services are not connected. Attendance prompts currently appear in the app; closing it does not deliver an external notification. PostgreSQL uses the common transaction layer but this revision’s integration tests run against SQLite.

Maps use [Leaflet](https://leafletjs.com/reference-1.9.4.html) and attributed [OpenStreetMap tiles](https://operations.osmfoundation.org/policies/tiles/). Address lookup follows the [Nominatim policy](https://operations.osmfoundation.org/policies/nominatim/): explicit search only, caching, a single upstream request per second and an identifying User-Agent. `CAMPUS_GEOCODER_URL` selects an alternative search-compatible provider. The public service limiter/cache is process-local: use one worker for this local sandbox; deploy a shared limiter and suitable hosted provider for a multi-instance service. Map/search outages leave manual pin/coordinate entry available.

Original API, solver and financial-model notes are retained in `LEGACY-BACKEND.md`. The previous frontend switch and developer error-overlay scripts are removed from the current user flow. Existing legacy source and verification scripts remain available for their separate API.
