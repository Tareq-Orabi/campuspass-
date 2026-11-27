# Jeeny Campus Pass

Run the demo from the repository root with `python3 scripts/run-campus.py`. Replit's Run button uses this command. FastAPI serves both the React app and its API on the port in `PORT` (default 18741). The ZIP includes the current production React build; Run rebuilds it when the source is newer.

Use [README.md](README.md) for setup, the three-minute walkthrough, the weekly fixture, optional model configuration and test commands.

## Working in this project

- The student plan, driver offers, trips and Operations use the React app in `artifacts/campus-pass`. Keep the existing demo role navigation.
- FastAPI in `artifacts/api-server/campus` owns state and validation. `booking.py` governs trip transitions and `finance.py` owns holds, captures, releases and payouts. Money is stored in integer fils.
- Operations compares two runs on a frozen dataset. Booking a recommendation requires a separate human approval and a current-data check. The demo clock and synthetic fixture wallets keep the scenarios reproducible.
- When the API changes, run `python scripts/export-campus-contract.py` and `pnpm --filter @workspace/api-spec run codegen` to update the shared client and validation types.
