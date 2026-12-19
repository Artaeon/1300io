import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll } from 'vitest';

// Several suites run prisma db push --force-reset. Fail before importing
// the app, and never print a database URL that may include credentials.
function isTestDatabase(value?: string): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    return ['postgresql:', 'postgres:'].includes(url.protocol)
      && /^\/[a-zA-Z0-9_-]+_test$/.test(url.pathname);
  } catch {
    return false;
  }
}

if (process.env.NODE_ENV === 'production' || !isTestDatabase(process.env.DATABASE_URL)) {
  throw new Error('Tests erase data. Set DATABASE_URL to a disposable PostgreSQL database ending in _test.');
}

// Ignore deployment settings when running tests. Test cleanup may delete
// its upload directory, and test registration must never send actual mail.
const uploadDir = mkdtempSync(join(tmpdir(), '1300io-test-uploads-'));
process.env.UPLOAD_DIR = uploadDir;
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-key-at-least-16-characters-long';
process.env.PORT = '0';
process.env.FRONTEND_URL = 'http://localhost:5173';
process.env.SMTP_HOST = '';
process.env.REQUIRE_EMAIL_VERIFICATION = 'false';
process.env.ALLOW_REGISTRATION = 'true';
process.env.SENTRY_DSN = '';
process.env.OTEL_EXPORTER_OTLP_ENDPOINT = '';
afterAll(() => rmSync(uploadDir, { recursive: true, force: true }));
