# Browser tests

The suite drives Chromium against the real React client, Express API and PostgreSQL. Playwright starts and stops its own loopback services. It refuses to attach to an existing application. Use a disposable local database with no customer data.

## Run locally

Use Node.js 22. Install the root, server and client dependencies as described in [CONTRIBUTING.md](../CONTRIBUTING.md), then run these commands from the repository root.

```bash
npx playwright install chromium
./scripts/local-test-db.sh start
(
  set -e
  eval "$(./scripts/local-test-db.sh env)"
  npm run test:e2e
)
./scripts/local-test-db.sh stop
```

With a local PostgreSQL installation, create an empty database whose name ends in `_test`, set `DATABASE_URL` for that database, then run `npm run test:e2e`. Use a dedicated test role. Never point the suite at a deployment or an SSH tunnel to a remote database.

- The [API launcher](api.ts) selects the `playwright` schema, applies migrations and seeds the sample checklist. It does not reset or drop schemas. Repeated runs add synthetic records. Do not run server unit tests against the same database at the same time.
- The [fixtures](fixtures.ts) initialize a demo organization and administrator through the first-run API. Use only a disposable database. Test credentials are public, and the test server intentionally disables SMTP, telemetry and email verification.
- The default ports are `127.0.0.1:3193` for Express and `127.0.0.1:5189` for Vite. Override them with `E2E_API_PORT` and `E2E_CLIENT_PORT`. Set `E2E_CHROMIUM_PATH` to an installed Chromium executable if needed.
- Reports, failure screenshots and temporary uploads stay in ignored directories under `e2e-report/` and `test-results/`. Trace capture requires `E2E_TRACE=1`. Treat traces as private because they may include tokens and request bodies.

## Coverage

[Authentication](auth.spec.ts) covers registration, inspector permissions, login, logout, failed login, password reset and an invalid email verification link.

[Inspection](inspection.spec.ts) creates a property through the browser, selects two questions across two categories and checks that an incomplete visit cannot finish. It disconnects at phone width, records two findings and a synthetic photo, closes the document and resumes from IndexedDB. It downloads PDF and CSV files, discards a provisional repair, completes a follow-up that closes only one finding and verifies the original CSV remains unchanged.
