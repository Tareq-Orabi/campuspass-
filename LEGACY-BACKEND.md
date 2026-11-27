# Original backend demo reference

The following documentation describes the preserved individual-booking backend experience.

# Jeeny Campus Pass

Octagram’s hackathon demo for individual weekly rides to Al-Ahliyya Amman University. Student, driver and Operations share one web app. People, travel estimates, credit and payouts are simulated.

## Run

Import the ZIP into Replit and press **Run**. The same command works from the project root with Python 3.12:

```sh
python3 scripts/run-campus.py
```

Open the web preview or locally visit `http://localhost:18741`. The server serves the bundled React UI with `/api/health` and interactive API docs at `/docs`. It rebuilds the UI when the source is newer. First launch may download Python dependencies; rebuilding requires JavaScript dependencies. No model key is needed for comparisons. The port can be set with `PORT`.

A configured `DATABASE_URL` uses PostgreSQL. Startup creates missing demo tables using additive SQL. An empty URL uses a persistent SQLite file in `.campus-demo/state.sqlite3` for a single-instance preview. Use PostgreSQL for persistence across published instances. The demo role switcher lets a judge try every role on shared synthetic data.

## Three-minute demo

| Elapsed | Action |
|---|---|
| 0:00–0:40 | Select **Build my pass**. Keep Sunday, choose Standard or accept the 15-minute Flex window, then **Get weekly offers**. Review the quoted total. On the outbound card choose **Accept 4.700 JOD and hold credit**. |
| 0:40–1:25 | In **Driver**, select the proposed driver and accept **3.995 JOD**. In **Student**, use **Demo clock → evening check**, confirm, advance to the final check and confirm pickup. In **Driver**, advance to dispatch, dispatch, advance to completion and complete. The wallet shows one captured fare. |
| 1:25–2:20 | In **Operations**, select **Ahmed and Sara** and **Run comparison**. Inspect a ride and the two driver rows. Choose **Save recommendation**, then **Approve recommendation**. The fixture books two rides and holds 9.400 JOD across Ahmed’s and Sara’s wallets. |
| 2:20–3:00 | Open **Illustrative proposal finances**. The separate proposal shows 5.000 to 4.000 JOD, 20% student savings and 2.39× completed rides for contribution break-even. Try 8 traditional versus 20 Campus rides, then 20 versus 20. The current demo booking quote remains 4.700 JOD and is labeled separately. |

The student demo starts Saturday 28 November 2026 at 17:00 in Amman. Sunday’s default outbound pickup is 07:40. Its evening check opens Saturday at 18:00, final response opens Sunday at 06:55, dispatch opens at 07:25, and earliest completion is 08:15. The contextual clock buttons use the selected trip’s actual times.

**Replay.** In Operations, expand **Student demo controls, trips and wallet** and enter `RESET_DEMO` to reset Lina’s demo. In **Fixture controls and booked rides**, **Replay this fixture** resets only the selected assignment dataset. Fixture riders have dedicated synthetic wallets. Earlier analysis records remain inspectable by ID.

**Recovery.** Withdraw a booked driver before dispatch. The replacement can accept the actual payout and complete the trip. To exercise failure, decline the remaining alternative, then advance the student card to the replacement cutoff. The open hold releases once. Duplicate requests preserve the original debit, refund and payout identity. Late cancellation fees are disabled.

## Assignment and approval

The micro experiment uses simultaneous requests from Ahmed and Sara. On identical inputs, the nearest-first baseline assigns Khaled to Ahmed and Omar to Sara. Full OR-Tools CP-SAT swaps the pairings. Pickup changes from 12 km / 24 min to 6 km / 12 min. At 80 fils/km the pair saves **480 fils**, split 80 for Khaled and 400 for Omar.

**Campus week** generates 30 students, 10 drivers and 300 legs over five days. Weekly matching uses OR-Tools on each overlapping departure wave, carrying actual positions, commitments and daily caps through the week. Each run reports its method and solver status. The default seed served 290 legs with both methods. Ten legs exceeded available capacity. Pickup distance fell from 701.520 to 686.700 km. Summing costs rounded to whole fils per pickup reduced modelled pickup cost by 1.188 JOD. The weekly result is a rolling schedule with no guarantee of global optimality.

The server captures snapshot, settings and travel-matrix versions and an input hash. A comparison records both run IDs. Operator approval rechecks the live fixture, route feasibility, actual price, prior consent and wallet funds in one transaction. To test staleness, save a recommendation, mark a driver unavailable in **Fixture controls**, then approve. The server returns HTTP 409. Run a new comparison against the revised input.

**Optional model.** Set `CAMPUS_ANALYST_MODEL` and `CAMPUS_ANALYST_API_KEY` in server secrets to enable an OpenAI-compatible tool-calling provider. Optionally set `CAMPUS_ANALYST_BASE_URL` to its API base. Replit’s OpenAI integration key/base or `OPENAI_API_KEY` are recognized when a model is explicitly selected. Without a configured provider, or if the provider fails, the same solver and finance services run directly. Six analytical tools are available. Each job is limited to 60 seconds, 12 calls and three scenarios. Approval belongs to the separate operator endpoint. Extra AI cost remains unknown.

## Development and verification

The ZIP includes the production frontend build. To check or rebuild after a React change, run:

```sh
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm --filter @workspace/campus-pass run build
```

Run domain and integration tests using the app’s Python environment. The operations tests create disposable databases.

```sh
PYTHONPATH=artifacts/api-server python -m unittest campus.test_booking campus.test_simulation campus.test_operations
```

With a disposable app instance running, `python scripts/verify-phase2.py` exercises the live booking API and `python scripts/verify-phase3.py` checks the immutable simulator. Set `CAMPUS_TEST_API` to target another URL. The booking check advances the demo clock and creates real records in the selected demo database.

The earlier release passed 43 backend tests and Chromium flows at 390, 768 and 1440 pixels. This frontend revision passed all 43 backend tests, `pnpm run typecheck` and a Vite production build. A local preview served the updated landing and plan screens with a healthy SQLite-backed API. The full browser regression at 390, 768 and 1440 pixels has not been rerun for this revision; Replit deployment is not yet verified.

Model orchestration was exercised with a scripted provider and a simulated timeout. Live paid model calls, field demand, real-world earnings and a hosted Replit deployment are outside the verified demo results.
