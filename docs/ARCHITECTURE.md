# Architecture

The browser guides a German-language property inspection from the first checklist item to an exported report. The API owns the durable state of the draft, completed inspection and open defects.

```text
Browser · React 19, Vite                     PostgreSQL
  │  draft queue in IndexedDB                    ▲
  ▼                                              │ Prisma
TLS proxy → nginx → Express 5 API ────────────────┘
                  ├─ inspection photos on the uploads volume
                  ├─ PDFKit and CSV exports
                  └─ optional SMTP and telemetry
```

The [deployment guide](DEPLOYMENT.md) describes the production containers. During local development Vite proxies `/api/` and `/uploads/` to Express.

## One inspection, step by step

| Operation | Contract |
| --- | --- |
| Start | `POST /api/inspections` stores a `DRAFT` and the current checklist after applying the property's excluded items. Changes to the shared catalog affect subsequent inspections. |
| Save | `POST /api/inspections/:id/results` updates a single answer in a transaction. The server checks that the item belongs to the draft. One answer can document multiple findings. |
| Review | `GET /api/inspections/:id/validate` reports missing items. A checklist must be nonempty and every included item needs exactly one answer. |
| Complete | `POST /api/inspections/:id/complete` locks the draft, validates answers again, applies changes to open defects, stores a snapshot of the property and records an audit event in one transaction. |
| Discard | `DELETE /api/inspections/:id` removes only a draft and its answers. Completed inspections cannot be discarded through this endpoint. |
| Export | `GET /api/inspections/:id/pdf` and `GET /api/inspections/:id/export/csv` generate reports from the saved data. Keep uploads alongside the database to preserve embedded photos. |

An answer has the status `OK`, `DEFECT` or `NOT_APPLICABLE`. Two damaged handrails at different locations can share one checklist item and still have separate defect IDs. A follow-up inspection explicitly lists the repaired defects in `resolvedDefectIds`. Any other open defects on that item remain open. Marking a question OK alone cannot close them. Discarding a draft leaves the register unchanged.

See [inspection routes](../server/routes/inspections.ts), [lifecycle rules](../server/lib/inspectionLifecycle.ts), [exports](../server/routes/exports.ts) and the [schema](../server/prisma/schema.prisma).

## Connectivity and storage

The inspection wizard requires a connection to load a draft. While it is open, pending answers and photos are queued in the [browser outbox](../client/src/components/inspection/outbox.js), scoped to user, property and draft. [Synchronization](../client/src/components/inspection/draftSync.js) uploads a new photo before posting its answer. It checks revisions so that acknowledging an older save cannot discard a newer edit.

Browser storage is device-local. Clearing it before the server acknowledges a change can lose work. A separate device sees only synchronized answers. Use a single editor per draft. Finishing a report requires a server response.

## Access and operations

- [AuthContext](../client/src/context/AuthContext.jsx) manages bearer tokens in browser storage. The server issues 15-minute access tokens and rotating refresh tokens. Keep browser profiles and third-party scripts under operator control.
- [Authentication middleware](../server/middleware/auth.ts) provides role checks, list filters and individual organization checks. An administrator with no organization has instance-wide access. The initial browser setup creates an organization and an administrator linked to it.
- Users and properties without an organization share a separate unassigned scope. Public registration is disabled by default in production. Only an instance administrator can inspect the complete audit log or reassign memberships. The question catalog is shared across the installation. Grant catalog editing to trusted staff only.
- Inspection photos are stored outside the static client folder. The API authenticates requests for `/uploads/` and sets `Cache-Control: private, no-store`. Treat backups and exported reports as confidential.
- [Express](../server/index.ts) sets a request ID, tracks metrics and applies origin checks and rate limits. Optional OpenTelemetry instrumentation starts before the HTTP modules. The [runbook](RUNBOOK.md) covers diagnostics and backup procedures.

## Where to make changes

| Change | Entry points |
| --- | --- |
| API contract | [Zod schemas](../server/schemas.ts), [routes](../server/routes/), [OpenAPI document](../server/openapi.json) |
| Database | [Prisma schema](../server/prisma/schema.prisma), [versioned migrations](../server/prisma/migrations/) |
| Checklist bootstrap | [Sample data](../server/prisma/seed.js), applied only to an empty catalog |
| Inspection interaction | [Wizard](../client/src/components/InspectionWizard.jsx), [completion](../client/src/components/InspectionFinish.jsx) |
| Regression coverage | [Server tests](../server/__tests__/), [client tests](../client/src/__tests__/), [browser tests](../e2e/) |

More context is in the [architecture decisions](adr/README.md).
