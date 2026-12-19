// Playwright starts this file from server/ with the server's tsx loader.
// Start only on loopback. Never reset a schema or reuse a running app.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

function testUrl() {
  const value = process.env.DATABASE_URL;
  const fail = () => { throw new Error('Set DATABASE_URL to a disposable local PostgreSQL database ending in _test.'); };
  if (!value || process.env.NODE_ENV !== 'test') return fail();
  let db: URL;
  try { db = new URL(value); } catch { return fail(); }
  if (!['postgres:', 'postgresql:'].includes(db.protocol)
    || !['localhost', '127.0.0.1', '[::1]'].includes(db.hostname)
    || !/^\/[a-zA-Z0-9_-]+_test$/.test(db.pathname)
    || db.searchParams.getAll('host').some(host => !host.startsWith('/'))) return fail();
  db.searchParams.set('schema', 'playwright');
  return db.toString();
}

process.env.DATABASE_URL = testUrl();
process.env.UPLOAD_DIR = resolve('../test-results/uploads');
for (const script of ['db:migrate:deploy', 'db:seed']) {
  execFileSync('npm', ['run', script], { stdio: 'inherit' });
}

// Load configuration only after selecting the test database and upload path.
const app = require('../server/index').default;
app.listen(Number(process.env.PORT), '127.0.0.1');
