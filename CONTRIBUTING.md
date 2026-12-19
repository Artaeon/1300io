# Contributing to 1300.io

Issues and pull requests in German or English are welcome. Use the issue forms for reproducible bugs and feature proposals. Follow the [security policy](SECURITY.md) for private reports.

## Keep public examples fictional

- Use a disposable database, synthetic property records and addresses such as `team@example.test`. Keep real addresses, photos, signatures, invoices, GPS coordinates, QR codes and inspection reports out of issues, commits and recordings.
- Reproduce issues locally. Write down the steps, expected result and observed result. A short error message usually suffices. Avoid uploading logs, network traces and database exports.
- Use your public Git identity or GitHub's no-reply address. Check the author and committer fields before pushing.
- Store operator contact details and credentials outside source control. The only environment template is [`.env.example`](.env.example). Any `VITE_*` value used in the client becomes public.
- Only contribute text, fonts, graphics and checklists you have the right to redistribute. Link to a standard instead of copying its tables.

## Set up the project

Use Node.js 22, npm 10 or later, and Docker with Compose. The root, client and server each have a lockfile. Run commands from the repository root unless indicated.

```bash
npm ci
npm ci --prefix server
npm ci --prefix client
npm run db:generate --prefix server
```

See the [README](README.md) to start the app. For local email tests, start `./scripts/local-mailhog.sh start`, then run `eval "$(./scripts/local-mailhog.sh env)"` in the shell that starts the API. Open the [test inbox](http://localhost:8026) locally. Stop it with `./scripts/local-mailhog.sh stop`.

## Verify a change

**Server tests erase the target database.** Use a separate, disposable PostgreSQL database whose name ends in `_test`. The helper below uses port 5433. Keep test environment variables inside the subshell.

```bash
./scripts/local-test-db.sh start
(
  set -e
  eval "$(./scripts/local-test-db.sh env)"
  npm run db:migrate:deploy --prefix server
  npm test
)
./scripts/local-test-db.sh stop

npm run lint
npm run typecheck --prefix server
npm run build --prefix server
npm run build --prefix client
```

Client tests can also run independently with `npm run test:client`. See [browser tests](e2e/README.md) for Playwright. Check both phone and desktop layouts for UI changes.

For workflow changes, try one inspection with two defects at different locations on the same item. Verify that discarding a draft leaves both open. In a subsequent inspection close only one, finish the report and check both records. For changes to synchronization, disconnect during a photo upload and reconnect before completing.

## Submit a pull request

1. Branch from `main` using `feat/`, `fix/` or `chore/`. Use [Conventional Commits](https://www.conventionalcommits.org/), for example `fix(inspection): preserve open defects when discarding a draft`.
2. Include regression tests and update relevant [architecture](docs/ARCHITECTURE.md) or [deployment](docs/DEPLOYMENT.md) notes. Check migrations against an empty database and a synthetic upgrade fixture.
3. Inspect `git diff --cached` and `git status --short`. Run `git ls-files -ci --exclude-standard` to detect tracked files covered by ignore rules. It should produce no output. If installed, `gitleaks git --staged --redact` checks the staged patch. Review binary assets separately.
4. Run `npm audit --audit-level=moderate` in the repository root, `client/` and `server/` when changing dependencies.
5. Open a pull request against `main`. Describe the problem, how you verified the fix, and any migration or rollout steps. Link related public issues and request a review.

By contributing, you agree to license your contributions under the [MIT License](LICENSE).
