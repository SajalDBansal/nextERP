# Backend Dependencies And Implementation Flows

This document maps the pending backend features to the dependencies, database additions, services, workers, and request flows required to make the API production-complete.

Current stack observed:

- Runtime/workspaces: Bun workspace.
- API framework: Express.
- Database: Prisma/PostgreSQL through `@repo/database`.
- Validation: Zod.
- Auth: JWT, bcrypt, sessions.
- Cache: Redis client with in-memory fallback.
- Tests: Vitest and Supertest are being introduced.

## Recommended Dependency Additions

Install these in `apps/api` as needed. Keep versions resolved by Bun, then commit the updated `bun.lock`.

```bash
bun add --cwd apps/api resend bullmq ioredis puppeteer exceljs multer csv-parse handlebars pino pino-http rate-limiter-flexible @aws-sdk/client-s3 @aws-sdk/s3-request-presigner @asteasolutions/zod-to-openapi swagger-ui-express
bun add --cwd apps/api -d @types/multer @types/swagger-ui-express testcontainers
```

Use this as a menu, not a blind install list. Add packages feature by feature.

| Area | Dependency | Why |
| --- | --- | --- |
| Email | `resend` | Simple provider SDK for transactional email. Replace `email.service.ts` placeholder. |
| Background jobs | `bullmq`, `ioredis` | Queue email, PDF generation, report exports, imports, retries, and scheduled jobs. |
| PDF | `puppeteer` | Render HTML templates to PDF using Chromium. |
| XLSX | `exceljs` | Generate and parse Excel files for report export and import. |
| CSV import | `csv-parse` | Parse uploaded CSV files reliably instead of ad hoc splitting. |
| File upload | `multer`, `@types/multer` | Handle `multipart/form-data` for imports, logos, and attachments. |
| Templates | `handlebars` | Server-side HTML/email/PDF templates with simple data interpolation. |
| Storage | `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner` | Store generated PDFs, exports, logos, and import files in S3-compatible storage. |
| Logging | `pino`, `pino-http` | Structured request and worker logs. |
| Distributed rate limiting | `rate-limiter-flexible` | Redis-backed limits across multiple API instances. |
| API docs | `@asteasolutions/zod-to-openapi`, `swagger-ui-express` | Generate OpenAPI docs from existing Zod validators. |
| Integration tests | `testcontainers` | Spin up PostgreSQL/Redis in tests once integration tests move beyond mocked Prisma. |

Optional alternatives:

- Email: `@aws-sdk/client-sesv2`, `nodemailer`, `@sendgrid/mail`, or `postmark`.
- PDF: `playwright` instead of `puppeteer` if the repo standardizes on Playwright elsewhere.
- Local object storage for development: MinIO via Docker Compose, still using S3-compatible AWS SDK.

## Environment Variables To Add

### Email

- `EMAIL_PROVIDER=resend`
- `EMAIL_FROM`
- `EMAIL_REPLY_TO`
- `RESEND_API_KEY`
- `APP_WEB_URL`
- `EMAIL_DELIVERY_WEBHOOK_SECRET`

### Jobs

- `QUEUE_REDIS_URL`
- `WORKER_CONCURRENCY`
- `JOB_ATTEMPTS`
- `JOB_BACKOFF_MS`

### PDF

- `PDF_RENDERER=puppeteer`
- `PUPPETEER_EXECUTABLE_PATH` if deploying with system Chrome.
- `PDF_STORAGE_BUCKET`
- `PDF_PUBLIC_BASE_URL` or signed URL config.

### Storage

- `STORAGE_DRIVER=s3`
- `S3_ENDPOINT`
- `S3_REGION`
- `S3_BUCKET`
- `S3_ACCESS_KEY_ID`
- `S3_SECRET_ACCESS_KEY`
- `S3_FORCE_PATH_STYLE=true` for MinIO/local S3.

### Security And Limits

- `RATE_LIMIT_REDIS_URL`
- `UPLOAD_MAX_BYTES`
- `IMPORT_MAX_ROWS`
- `EXPORT_SYNC_ROW_LIMIT`
- `SIGNED_URL_TTL_SECONDS`

Use the existing Zod dependency to validate these at boot in `config.ts`.

## Database Models To Add

These do not need to be exact names, but the backend needs equivalent tables.

### Outbox And Jobs

- `OutboxEvent`
  - `id`, `firmId`, `type`, `payload`, `status`, `attempts`, `nextRunAt`, `lastError`, `createdAt`, `updatedAt`.
  - Purpose: reliable side effects after DB transactions.

- `IdempotencyKey`
  - `id`, `firmId`, `userId`, `key`, `scope`, `requestHash`, `responseBody`, `statusCode`, `lockedUntil`, `createdAt`.
  - Purpose: prevent duplicate creates/posts/conversions/sends from retries.

### Email And Delivery

- `EmailDelivery`
  - `id`, `firmId`, `to`, `subject`, `template`, `provider`, `providerMessageId`, `status`, `error`, `sentAt`, `failedAt`, `metadata`.

- `DocumentDelivery`
  - `id`, `firmId`, `documentType`, `documentId`, `channel`, `recipientEmail`, `status`, `fileId`, `sentAt`, `failedAt`.

### Files And Exports

- `FileAsset`
  - `id`, `firmId`, `ownerType`, `ownerId`, `kind`, `storageKey`, `filename`, `contentType`, `sizeBytes`, `checksum`, `createdById`, `createdAt`.

- `ExportJob`
  - `id`, `firmId`, `reportType`, `format`, `filters`, `status`, `fileId`, `rowCount`, `error`, `requestedById`, `createdAt`, `completedAt`.

### Imports

- `ImportJob`
  - `id`, `firmId`, `type`, `status`, `fileId`, `dryRun`, `totalRows`, `validRows`, `failedRows`, `createdById`, `createdAt`, `completedAt`.

- `ImportRowError`
  - `id`, `importJobId`, `rowNumber`, `field`, `message`, `rawRow`.

### Numbering

- `DocumentSequence`
  - `id`, `firmId`, `documentType`, `fiscalYearId`, `prefix`, `suffix`, `separator`, `padding`, `nextNumber`, `createdAt`, `updatedAt`.
  - Unique key: `firmId + documentType + fiscalYearId`.

### Banking

- `BankStatement`
  - `id`, `firmId`, `accountId`, `fileId`, `periodStart`, `periodEnd`, `status`, `createdById`.

- `BankTransaction`
  - `id`, `firmId`, `accountId`, `statementId`, `transactionDate`, `description`, `referenceNo`, `amount`, `direction`, `matchedPaymentId`, `reconciledAt`.

## Core Service Modules To Add

Recommended folder shape:

```text
apps/api/src/services/
  email.service.ts
  notificationQueue.service.ts
  pdf.service.ts
  reportExport.service.ts
  storage.service.ts
  import.service.ts
  numbering.service.ts
  idempotency.service.ts
  permission.service.ts
  audit.service.ts
  logger.service.ts

apps/api/src/workers/
  index.ts
  email.worker.ts
  pdf.worker.ts
  export.worker.ts
  import.worker.ts

apps/api/src/templates/
  emails/
  documents/
  reports/
```

## Feature Flows

### 1. Email Provider Flow

Required dependencies:

- `resend`
- `bullmq`
- `ioredis`
- `handlebars`
- `pino`

Flow:

1. Controller creates or updates the main DB record.
2. Controller writes an `OutboxEvent` in the same transaction.
3. Queue publisher reads pending outbox event or publishes immediately after transaction success.
4. `email.worker.ts` loads the email template and calls `email.service.send`.
5. `email.service.ts` sends through Resend and stores `providerMessageId`.
6. Worker updates `EmailDelivery` and `OutboxEvent` status.
7. Optional webhook updates delivered/bounced/complained status.

Apply this to:

- Verify email.
- Reset password.
- Resend verification.
- Firm invitation.
- Quotation send.
- Invoice send/reminder.
- Payment receipt.

### 2. PDF Document Flow

Required dependencies:

- `puppeteer`
- `handlebars`
- `bullmq`
- `@aws-sdk/client-s3`

Flow for synchronous small PDFs:

1. Route authenticates and checks firm access/RBAC.
2. Controller loads printable data using existing printable helpers.
3. `pdf.service.ts` renders a Handlebars HTML template.
4. Puppeteer renders the HTML to a PDF buffer.
5. Route returns `application/pdf` with `Content-Disposition`.

Flow for stored/generated PDFs:

1. Route creates a `FileAsset`/`DocumentDelivery` record with status `PENDING`.
2. Worker renders PDF.
3. Worker stores it through `storage.service.ts`.
4. Worker marks file/job as complete.
5. Route or frontend downloads via protected route or signed URL.

Apply this to:

- Sales invoice PDF.
- Sales quotation PDF.
- Purchase bill PDF.
- Payment receipt PDF if added.
- Report PDF export.

### 3. Report Export Flow

Required dependencies:

- `exceljs`
- `puppeteer`
- `bullmq`
- `@aws-sdk/client-s3`

Flow:

1. Route validates report type and filters.
2. `reportExport.service.ts` calls existing report data producers.
3. If row count is under `EXPORT_SYNC_ROW_LIMIT`, stream CSV/XLSX/PDF directly.
4. If large, create `ExportJob`, enqueue `export.worker.ts`, and return `202 Accepted`.
5. Worker generates file, stores it, and marks `ExportJob` complete.
6. Download endpoint checks firm/RBAC and returns signed URL or streams file.

Formats:

- CSV: current logic exists; move it into a reusable exporter and test it.
- XLSX: use `exceljs`.
- PDF: use the PDF service and report templates.

### 4. Quotation/Invoice Send Flow

Required dependencies:

- Email dependencies.
- PDF dependencies.
- Storage dependencies if attaching/storing PDFs.

Quotation flow:

1. `POST /sales/quotations/:quotationId/send`.
2. Check status can transition to `SENT`.
3. Resolve recipient from party/contact email.
4. Create `DocumentDelivery` with status `PENDING`.
5. Enqueue email job with quotation id and delivery id.
6. Worker generates current quotation PDF.
7. Worker sends email with attachment or secure link.
8. Worker updates `DocumentDelivery` and quotation `sentAt`.

Invoice send flow to add:

1. Add route: `POST /sales/invoices/:invoiceId/send`.
2. Require invoice status `ISSUED`, `PARTIALLY_PAID`, or allowed equivalent.
3. Generate invoice PDF.
4. Send customer email.
5. Record delivery status.

### 5. Atomic Numbering Flow

Required dependency:

- No new package required. Use Prisma/PostgreSQL transactions.

Recommended model:

- `DocumentSequence`.

Flow:

1. Controller calls `numbering.service.next(tx, firmId, documentType, date)`.
2. Service finds fiscal year if numbering resets by fiscal year.
3. Service locks the sequence row using a transaction.
4. Service formats number from prefix, next number, padding, suffix, and separator.
5. Service increments `nextNumber`.
6. Controller creates document in the same transaction.
7. Unique DB constraint remains the final safety net.

Important:

- Replace all `count + 1` generators.
- Support manual numbers only if they pass uniqueness and permission checks.
- Add concurrency tests for invoices, bills, payments, journals, quotations, and orders.

### 6. Idempotency Flow

Required dependency:

- No new package required.

Flow:

1. Client sends `Idempotency-Key` on high-risk writes.
2. Middleware hashes method, path, user id, firm id, and request body.
3. Middleware checks `IdempotencyKey`.
4. If completed with same hash, return stored response.
5. If in progress, return conflict or wait based on product choice.
6. Controller writes result and status to `IdempotencyKey`.

Apply to:

- Register/login token rotation if needed.
- Document conversion.
- Document post/void/cancel.
- Payment creation/allocation/post/cancel.
- Import start.
- Send email/document.
- Export job creation.

### 7. Sales Invoice Posting Flow

Required dependency:

- No package required; needs service refactor and transaction discipline.

Flow:

1. Lock invoice row inside transaction.
2. Reject if already posted, cancelled, or void.
3. Load items, product stock flags, lot strategy, accounts, tax accounts, and warehouse/location.
4. For each stocked item:
   - Select lots by configured strategy: FIFO, FEFO, or manual lot selection.
   - Check negative stock rules.
   - Decrement `StockLot.quantityOnHand`.
   - Create `StockMovement` with type `SALE` or equivalent source metadata.
5. Create accounting journal:
   - Debit receivable.
   - Credit revenue.
   - Credit tax payable.
   - Optionally debit COGS and credit inventory for stocked products.
6. Update invoice `journalEntryId`, status, and posted timestamp.
7. Invalidate sales, inventory, accounting, reports, dashboard, and product cache prefixes.

Void flow:

1. Lock invoice.
2. Reject if not posted or already void.
3. Create stock reversal movements and restore lots.
4. Void or reverse journal entry.
5. Mark invoice `VOID`.

### 8. Purchase Bill Posting Flow

Required dependency:

- No package required.

Flow:

1. Lock purchase bill row inside transaction.
2. Reject if already posted, cancelled, or void.
3. Load items, product stock flags, accounts, tax accounts, and warehouse/location.
4. For each stocked item:
   - Create or increment `StockLot`.
   - Create `StockMovement` with type `PURCHASE`.
   - Store unit cost for valuation.
5. Create accounting journal:
   - Debit inventory or expense.
   - Debit recoverable tax if applicable.
   - Credit payable.
6. Update bill `journalEntryId`, status, and posted timestamp.
7. Invalidate purchase, inventory, accounting, reports, dashboard, and product cache prefixes.

Void flow:

1. Lock bill.
2. Reject if not posted or already void.
3. Reverse stock quantities, respecting stock already sold/transferred after purchase.
4. Void or reverse journal entry.
5. Mark bill `VOID`.

### 9. RBAC Enforcement Flow

Required dependency:

- No package required.

Flow:

1. Seed permissions per firm:
   - `sales.invoice:create`, `sales.invoice:read`, `sales.invoice:post`, etc.
2. Create default roles at firm creation.
3. Add `permission.service.ts` to resolve effective permissions.
4. Add middleware:
   - `requirePermission(resource, action)`.
   - Firm owner bypass.
   - Direct deny overrides role grants.
5. Attach middleware to all business routes.
6. Cache effective permission results and invalidate when RBAC assignments change.

Route policy examples:

- Read/list/export routes: `read` or `export`.
- Create/update/delete: matching mutation action.
- Post/void/approve/send/import: explicit action names.
- Settings/RBAC management: admin-only permissions.

### 10. File Upload And Storage Flow

Required dependencies:

- `multer`
- `@aws-sdk/client-s3`
- `@aws-sdk/s3-request-presigner`

Flow:

1. Route uses `multer` only on upload endpoints, never globally.
2. Middleware enforces file size, count, MIME type, extension, and route-specific limits.
3. `storage.service.ts` stores file in S3-compatible storage.
4. Create `FileAsset` row with firm scope and owner references.
5. Return file metadata.
6. Download route checks firm/RBAC and streams file or returns signed URL.

Apply to:

- Firm/bill-format logos.
- Import source files.
- Generated exports.
- Generated PDFs.
- Optional document attachments.

### 11. CSV/XLSX Import Flow

Required dependencies:

- `multer`
- `csv-parse`
- `exceljs`
- `bullmq`

Flow:

1. Upload route receives CSV/XLSX.
2. Store original file as `FileAsset`.
3. Create `ImportJob` with `PENDING` or `VALIDATING`.
4. Worker parses rows.
5. Worker maps headers to canonical fields.
6. Worker validates every row through existing Zod schemas.
7. Dry-run returns counts and row errors without writing.
8. Commit mode writes valid rows in chunks.
9. Store row errors in `ImportRowError`.
10. Return job status and downloadable error file.

Import types:

- Products.
- Parties.
- Accounts.
- Opening stock.

### 12. Dashboard And Alerts Flow

Required dependency:

- No package required.

Flow:

1. Add `dashboard.router.ts` and `dashboard.controller.ts`.
2. Add `dashboard.service.ts` with small aggregate queries.
3. Inputs: date range, fiscal year, warehouse, party, posted-only flag.
4. Outputs:
   - Sales summary.
   - Purchase summary.
   - Inventory summary.
   - Receivables/payables.
   - Cashflow.
   - Profit/loss snapshot.
   - Alerts.
5. Cache by firm/filter/user permission scope.
6. Invalidate on document post/void, payment changes, stock movements, imports, and settings changes.

### 13. Banking/Reconciliation Flow

Required dependencies:

- `multer`
- `csv-parse`
- `exceljs`

Flow:

1. Upload bank statement.
2. Parse transactions into `BankTransaction`.
3. Auto-match transactions to `Payment` by amount, date, reference number, and party.
4. User confirms matches.
5. Mark transactions reconciled.
6. Expose reconciliation report by account/date.

Optional future provider integrations:

- Plaid or bank-specific APIs depending on market.

### 14. Distributed Rate Limiting Flow

Required dependency:

- `rate-limiter-flexible`

Flow:

1. Replace local `Map` buckets with Redis-backed limiter.
2. Use keys by IP, user id, firm id, and route class.
3. Apply strict limits to:
   - Login.
   - Forgot password.
   - Verify/resend email.
   - Invitation resend.
   - Import/export starts.
   - PDF generation.
4. Return standard `RateLimit-*` and `Retry-After` headers.

### 15. Audit Flow

Required dependency:

- No package required, but `pino` helps operational logs.

Flow:

1. Move audit creation into `audit.service.ts`.
2. Normalize action names: `sales.invoice.post`, `inventory.stock.transfer`, etc.
3. Capture entity id from response body for create routes.
4. Log selected failed security events:
   - Login failure.
   - Invalid token.
   - Permission denial.
   - Export denial.
5. Store before/after diffs for high-value entities where practical.
6. Keep sensitive-field redaction.

### 16. OpenAPI Flow

Required dependencies:

- `@asteasolutions/zod-to-openapi`
- `swagger-ui-express`
- `@types/swagger-ui-express`

Flow:

1. Register existing Zod schemas with OpenAPI metadata.
2. Add route registry per router.
3. Generate `/api/v1/openapi.json`.
4. Serve docs at `/api/v1/docs` in non-production or behind admin auth.
5. Add CI check that OpenAPI generation succeeds.

### 17. Integration Test Flow

Required dependencies:

- Existing: `vitest`, `supertest`.
- Add later: `testcontainers`.

Flow:

1. Keep fast mocked route tests for routing, validation, and auth edge cases.
2. Add integration test suite with PostgreSQL and Redis containers.
3. Seed minimal firms, users, accounts, products, parties, warehouses, and tax rates.
4. Test real flows:
   - Register -> verify email -> login -> create firm.
   - Create catalog/inventory setup.
   - Create quotation -> send -> accept -> convert to invoice.
   - Post invoice -> verify stock, journal, reports, dashboard.
   - Create purchase bill -> post -> verify stock, journal, payables.
   - Payment allocation -> posting -> aging/cashflow.
   - PDF/export generation.
   - RBAC denial/allow cases.

## Suggested Implementation Order

1. Stabilize infrastructure:
   - Env validation.
   - Structured logger.
   - Distributed rate limiter.
   - Idempotency middleware.
2. Add storage and queue foundation:
   - `storage.service.ts`.
   - `notificationQueue.service.ts`.
   - Worker entrypoint.
   - Outbox model.
3. Implement email:
   - Provider.
   - Templates.
   - Auth emails.
   - Invitations.
4. Implement PDF:
   - Template engine.
   - PDF service.
   - Invoice/quotation/purchase bill PDFs.
5. Implement report exports:
   - Reusable report data producers.
   - CSV hardening.
   - XLSX.
   - PDF.
   - Async large exports.
6. Fix business correctness:
   - Atomic numbering.
   - Sales stock posting and reversal.
   - Purchase stock posting and reversal.
   - Discount recalculation on update/delete.
7. Enforce RBAC:
   - Seed roles/permissions.
   - Permission middleware.
   - Attach to routes.
8. Add import pipeline:
   - Multipart upload.
   - CSV/XLSX parsing.
   - Dry-run and job status.
9. Add dashboard and alerts.
10. Add banking reconciliation if required.
11. Expand integration tests and OpenAPI docs.

## Source Notes

- Resend Node.js docs: https://resend.com/docs/send-with-nodejs
- BullMQ docs: https://docs.bullmq.io/
- Puppeteer `Page.pdf()` docs: https://pptr.dev/api/puppeteer.page.pdf
- ExcelJS repository: https://github.com/exceljs/exceljs
- Multer repository/docs: https://github.com/expressjs/multer
- Zod to OpenAPI repository: https://github.com/asteasolutions/zod-to-openapi
