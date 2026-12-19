# Deployment

Use this guide for a single-host installation with a TLS reverse proxy. For local development, start with the [README](../README.md). [Production Compose](../docker-compose.prod.yml) runs PostgreSQL, an Express API and a static React client served by nginx.

## 1. Prepare the host

Install Docker Engine and Docker Compose. Point the public hostname at the host and prepare a TLS certificate. Initially restrict the site to the operator. **The first person to complete setup becomes the administrator.**

The frontend listens on the host's loopback interface at `127.0.0.1:8080`. It proxies `/api/` and authenticated `/uploads/` requests to the server. The API also listens on `127.0.0.1:3000` for local checks. PostgreSQL has no published port.

If upgrading from a version that published port 80, change the outer proxy's upstream to `127.0.0.1:8080`. Keep both container ports private.

## 2. Configure the build and runtime

From a clean checkout, create a private configuration file **on first installation only**.

```bash
umask 077
cp -n .env.example .env
chmod 600 .env
```

Compose reads `.env` at the repository root for interpolation and passes it to the API service. Using `--env-file` alone does not replace that service's `env_file` setting. Do not commit the file, paste expanded Compose output into issues or include the file in an image.

| Setting | Operator action |
| --- | --- |
| `POSTGRES_PASSWORD` | Generate a unique URL-safe value, for example with `openssl rand -hex 32`. Compose inserts it into the database URL. |
| `POSTGRES_USER`, `POSTGRES_DB` | Default to `onorm1300`. Use URL-safe identifiers. |
| `JWT_SECRET`, `METRICS_TOKEN` | Generate two independent random values. Both are required in production. |
| `FRONTEND_URL` | Exact public HTTPS origin without a trailing slash, e.g. `https://app.example.org`. Used for links, QR codes and origin checks. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Configure a working sender for verification and password reset. Without SMTP, no mail is delivered. |
| `ALLOW_REGISTRATION` | Leave false for private installations. Public sign-up creates unassigned inspectors who share the unassigned property scope. Production defaults to closed registration. |
| `REQUIRE_EMAIL_VERIFICATION` | Enable after confirming the mail path. Browser setup marks its initial operator account as verified. |
| `VITE_LEGAL_NAME`, `VITE_LEGAL_ADDRESS`, `VITE_LEGAL_EMAIL`, `VITE_LEGAL_PHONE` | Use only approved public operator information. Separate address lines with a vertical bar (&#124;). Telephone is optional. Rebuild the client after any change. |

Compose supplies `NODE_ENV=production`, `DATABASE_URL` and `UPLOAD_DIR=/data/uploads`. Leave `PORT=3000`. The client build takes only the listed public legal fields. The [release workflow](../.github/workflows/release.yml) creates generic images without these site-specific fields. Build your own client to publish the intended operator information.

## 3. Start the services

```bash
docker compose -f docker-compose.prod.yml config --quiet
docker compose -f docker-compose.prod.yml up -d --build --wait
docker compose -f docker-compose.prod.yml exec server npm run db:seed
docker compose -f docker-compose.prod.yml ps
```

The server applies pending migrations at startup. The seed initializes the sample checklist only if the catalog is empty. It creates no users or properties. Review each checklist and adapt the scope to each property before field use.

## 4. Connect the TLS proxy and finish setup

Configure the outer proxy to **replace** incoming forwarding headers. Keep the existing operator-only access restriction in effect during setup. This example shows the application location inside an HTTPS nginx server block.

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $remote_addr;
    client_max_body_size 12m;
    # Reset and verification URLs carry tokens in their query strings.
    access_log off;
}
```

Redirect HTTP traffic to HTTPS at the edge. Restrict access to error logs and exclude sensitive URLs, headers, photos and request bodies from external logging systems.

Open `/setup` on the configured HTTPS origin. Create the first organization and its administrator. Confirm that `/api/setup/status` returns `{"initialized":true}` before removing the setup restriction.

For a deliberately instance-wide administrator, the runtime image also includes `node dist/seed_user.js`. This creates an administrator **without an organization**. Supply `ADMIN_EMAIL`, `ADMIN_PASSWORD` and optionally `ADMIN_NAME` from a secret manager to that one process. Do not store an administrator password in the permanent service environment. Creating this account first disables the browser setup flow.

## 5. Verify the installation

- Check readiness from the host with `curl --fail -H 'X-Forwarded-Proto: https' http://127.0.0.1:3000/readyz`. The expected response contains `"status":"ready"`. Liveness is available at `/healthz`. Local `/metrics` requires a bearer token in production.
- Sign in through the public origin while access is still restricted. Check the operator details, mail delivery, authenticated photo upload and PDF export using synthetic data on staging.
- Test restoring both named volumes' data, `db-data` and `uploads-data`. Agree on retention, deletion, device access and backup procedures. Review the supplied legal pages for this deployment.
- Check browser support for IndexedDB on field devices. Wait for synchronization before handing a device to another person.

## Upgrading an existing installation

1. Test the upgrade against a disposable copy. Arrange a maintenance window, finish synchronization on active devices and pause writes. Keep the previous application revision and configuration.
2. Back up PostgreSQL and uploads together with [the backup script](../scripts/backup.sh). Verify readability and restore into a separate environment. Keep the files outside the checkout.
3. Check out the reviewed revision. Run `docker compose -f docker-compose.prod.yml up -d --build --wait` and repeat the checks above. Avoid serving mixed versions of the API and client.
4. Inspect previous reports and open defects before reopening access. Rolling back a schema change may require restoring both backups and the previous code.

The [inspection snapshot migration](../server/prisma/migrations/20261219090000_inspection_snapshots/migration.sql) freezes the best available checklist and property information at upgrade time. It cannot reconstruct earlier edits to those records. The migration logs and reverses provisional defect-register changes made by legacy drafts. The draft answers remain available. Review legacy drafts for completeness before finalizing them.

See the [runbook](RUNBOOK.md) for operational procedures and the [security policy](../SECURITY.md) for private reporting.
