# Backend Pending Feature Checklist

Generated from a scan of `apps/api/src/routes`, `apps/api/src/controllers`, `apps/api/src/services`, `apps/api/src/validators`, and `apps/api/package.json`.

This list focuses on backend route features that exist only partially, are placeholders, or are implied by current routes/docs but still need production implementation.

## P0 - Production Blockers

### Email and notification delivery

- [ ] Replace `apps/api/src/services/email.service.ts` placeholder logging with a real provider integration.
  - Candidate providers: Resend, AWS SES, SendGrid, Postmark, SMTP.
  - Add provider config/env validation for API key, sender address, reply-to, templates, and provider mode.
  - Add structured provider errors and safe logging.
- [ ] Send real auth emails from the existing auth token flows.
  - Affected routes: `/api/v1/auth/register`, `/api/v1/auth/forgot-password`, `/api/v1/auth/resend-verification`, `/api/v1/auth/me` when email changes.
  - Current state: token generation exists, but delivery depends on the placeholder email service.
- [ ] Send real firm invitation emails.
  - Affected routes: `/api/v1/firms/:firmId/invitations`, `/api/v1/firms/:firmId/invitations/:invitationId/resend`.
  - Current state: invitation tokens are generated and returned in development, but no email is sent.
- [ ] Add email templates.
  - Verification email.
  - Password reset email.
  - Firm invitation email.
  - Quotation send email.
  - Invoice send email or payment reminder email if required.
- [ ] Add email delivery audit/status tracking.
  - Store queued/sent/failed timestamps, provider message id, retry count, and failure reason.
  - Avoid duplicate sends on retries.
- [ ] Add an async notification/outbox worker.
  - Email sending should not leave auth/invitation/document records inconsistent if a provider fails.
  - Include retry and idempotency keys for auth emails, invitations, quotation sends, invoices, and report exports.

### PDF generation

- [ ] Implement a PDF renderer service for business documents.
  - Affected routes:
    - `/api/v1/firms/:firmId/sales/invoices/:invoiceId/pdf`
    - `/api/v1/firms/:firmId/sales/quotations/:quotationId/pdf`
    - `/api/v1/firms/:firmId/purchases/bills/:billId/pdf`
  - Current state: routes return `pdf: null` with "PDF renderer is not configured yet".
- [ ] Make PDF routes return actual PDF responses.
  - Set `Content-Type: application/pdf`.
  - Set `Content-Disposition` with safe filenames.
  - Stream or buffer generated PDFs consistently.
- [ ] Apply bill format settings to generated PDFs.
  - Use `BillFormat` fields: title, subtitle, terms, footer, signature label, logo URL, accent color, custom fields, and print settings.
  - Define fallback/default formats when no default bill format exists.
- [ ] Add PDF-safe document templates for:
  - Sales invoice.
  - Sales quotation.
  - Purchase bill.
  - Report export PDFs.
- [ ] Add PDF generation tests.
  - Validate content type, authorization, firm scope, totals, item rows, tax/discount values, and bill format selection.

### Report exporters

- [ ] Implement report XLSX exports.
  - Affected route: `/api/v1/firms/:firmId/reports/:reportType/export.xlsx`.
  - Current state: throws `NotImplementedError("XLSX exporter is not configured yet")`.
- [ ] Implement report PDF exports.
  - Affected route: `/api/v1/firms/:firmId/reports/:reportType/export.pdf`.
  - Current state: throws `NotImplementedError("PDF exporter is not configured yet")`.
- [ ] Harden report CSV exports.
  - CSV exists, including formula injection escaping, but should be tested with nested rows, Unicode, empty datasets, large datasets, and date/currency formatting.
- [ ] Decide export response strategy for large reports.
  - Direct download for small reports.
  - Background job plus signed download URL for large reports.
- [ ] Add export metadata.
  - Requested by, firm id, report type, filters, created at, file size, row count, status, and failure reason.

### Document send workflows

- [ ] Implement actual quotation sending.
  - Affected route: `/api/v1/firms/:firmId/sales/quotations/:quotationId/send`.
  - Current state: only changes status to `SENT`.
  - Needed: recipient resolution, email body, optional PDF attachment/link, sent timestamp, sender metadata, delivery status.
- [ ] Add invoice send/reminder workflow if the product requires it.
  - Current routes support invoice print/pdf, but no invoice email/send route exists.
- [ ] Add purchase bill sharing workflow if required.
  - Current routes support purchase bill print/pdf placeholder, but no supplier sharing route exists.

## P1 - Business Logic Gaps

### Atomic numbering engine

- [ ] Replace `count + 1` numbering with an atomic document-number service.
  - Current locations generate numbers from row counts in sales, purchase, payment, and accounting controllers.
  - Risk: concurrent requests can generate duplicate quotation, order, invoice, bill, payment, or journal numbers.
- [ ] Connect number generation to `FirmSetting.numbering`.
  - Current settings routes store and preview numbering config, but creation routes do not use it.
- [ ] Support per-document numbering settings.
  - Sales quotation, sales order, sales invoice, purchase order, purchase bill, payment, journal entry.
  - Prefix, suffix, separator, padding, fiscal-year reset, next number, and manual override policy.
- [ ] Add locking/idempotency tests for concurrent document creation.

### Inventory impact from sales and purchases

- [ ] Make sales invoice posting reduce stock.
  - Affected route: `/api/v1/firms/:firmId/sales/invoices/:invoiceId/post`.
  - Current state: creates accounting journal entries but no stock movements or stock lot deductions.
  - Needed: lot selection, warehouse/location handling, negative stock rules, COGS/inventory entries if required.
- [ ] Make sales invoice void reverse stock.
  - Affected route: `/api/v1/firms/:firmId/sales/invoices/:invoiceId/void`.
  - Current state: marks journal entry and invoice as void; no inventory reversal.
- [ ] Make purchase bill posting increase stock.
  - Affected route: `/api/v1/firms/:firmId/purchases/bills/:billId/post`.
  - Current state: creates accounting journal entries but no stock lots or stock movements.
- [ ] Make purchase bill void reverse stock.
  - Affected route: `/api/v1/firms/:firmId/purchases/bills/:billId/void`.
  - Current state: marks journal entry and bill as void; no inventory reversal.
- [ ] Add transaction-safe inventory/accounting consistency.
  - Posting should be atomic across document status, journal entries, stock lots, and stock movements.
  - Retrying a post/void should not duplicate ledger or stock movements.

### RBAC enforcement

- [ ] Add route-level permission middleware.
  - Current state: RBAC roles/permissions and effective-permissions routes exist, but business routes mostly check only firm member or firm owner.
- [ ] Define permission matrix for all route groups.
  - Auth/account self-service.
  - Organization and invitations.
  - CRM.
  - Catalog and tax.
  - Inventory.
  - Sales.
  - Purchases.
  - Discounts.
  - Accounting.
  - Payments/banking.
  - Reports/exports.
  - Settings.
  - Imports/audit logs/lookups.
- [ ] Seed default roles and permissions for new firms.
  - Example roles: Owner, Admin, Accountant, Inventory Manager, Sales, Purchase, Viewer.
- [ ] Enforce direct deny/allow precedence consistently.
  - Current effective-permissions calculation exists; connect it to actual request authorization.

### File upload and storage

- [ ] Add file storage abstraction.
  - Needed for generated PDFs, export files, uploaded logos, and future attachments.
  - Current state: bill formats store `logoUrl`, but there is no upload/storage route.
- [ ] Add upload routes if the app will upload assets.
  - Firm logo.
  - Bill-format logo.
  - Attachments for invoices, purchase bills, payments, or imports if required.
- [ ] Add signed download links or protected streaming.
  - Ensure files are firm-scoped and cannot be accessed by manipulated paths or ids.

### Import pipeline

- [ ] Add multipart file import support.
  - Current import routes accept JSON arrays only:
    - `/api/v1/firms/:firmId/import/products`
    - `/api/v1/firms/:firmId/import/parties`
    - `/api/v1/firms/:firmId/import/opening-stock`
    - `/api/v1/firms/:firmId/import/accounts`
- [ ] Add CSV/XLSX parsing and validation.
  - Include templates, header mapping, row-level validation errors, and dry-run mode.
- [ ] Define import failure behavior.
  - Full rollback or partial success with row errors.
  - Store import job status and downloadable error report for large files.
- [ ] Add duplicate handling policies.
  - Skip, update, fail, or upsert per import type.

### Dashboard and alerts

- [ ] Add dashboard summary routes.
  - Current docs mention dashboard behavior, but no dashboard router/controller exists.
- [ ] Add dashboard cards for:
  - Sales totals.
  - Purchase totals.
  - Receivables.
  - Payables.
  - Inventory valuation.
  - Cashflow.
  - Profit/loss snapshot.
- [ ] Add alert routes for:
  - Low stock.
  - Expiring stock.
  - Overdue invoices.
  - Overdue purchase bills.
  - Expired quotations.
- [ ] Ensure dashboard data respects date range, fiscal year, firm scope, and RBAC permissions.

## P2 - Consistency, Reliability, and Completion Work

### Discounts and document totals

- [ ] Recalculate linked documents when generic discounts are updated or deleted.
  - Current dedicated apply routes recalculate totals, but generic discount update/delete routes only change/delete the discount record.
- [ ] Enforce discount editability by document status.
  - Prevent changing discounts on posted, void, cancelled, or otherwise locked documents.
- [ ] Decide whether percentage discounts should be calculated server-side.
  - Current validators accept both `value` and `amount`; backend should define whether clients can submit final amount or server recomputes it.

### Accounting completion

- [ ] Add reversal entries or clear audit semantics for voided journal entries.
  - Current void behavior marks entries `VOID`; decide if reports should exclude voided entries only or require reversal journals.
- [ ] Add fiscal-year close process.
  - Current close route marks the year closed after checking for draft journal entries.
  - Missing: retained earnings/closing entries if needed, lock rules, close report, and reopen audit policy.
- [ ] Ensure account delete/status changes are blocked when unsafe.
  - Current account delete deactivates accounts; add checks for posted ledger, children, system references, and active product/tax/party usage.

### Payment and banking completion

- [ ] Add payment gateway or bank-feed integrations if required.
  - Current payments are internal records only.
- [ ] Add bank reconciliation.
  - Current banking routes list asset accounts and payment rows; no statement import, matching, reconciliation status, or bank transaction model exists.
- [ ] Add payment receipt PDF/email if required.
  - Current payment routes do not generate receipt PDFs or send receipts.
- [ ] Add idempotency keys for payment creation, allocation, posting, and cancellation.

### Reports accuracy and filtering

- [ ] Expand report filters.
  - Current report queries mostly support pagination plus `from`/`to`.
  - Add party, product, warehouse, category, status, tax rate, created by, fiscal year, and posted-only filters as needed.
- [ ] Align all reports to source-of-truth posting rules.
  - Decide whether reports include draft/issued documents or only posted ledger/stock movements.
- [ ] Add pagination/streaming to report variants that currently return full grouped arrays.
- [ ] Add reconciliation tests.
  - Sales/purchase reports vs documents.
  - Inventory reports vs stock movements/lots.
  - Accounting reports vs posted journal entries.
  - Dashboard vs reports.

### Production rate limiting and cache behavior

- [ ] Replace in-memory rate limiting with a distributed store.
  - Current rate limiter uses a local `Map`, so limits do not work across multiple API instances.
- [ ] Review cache invalidation coverage.
  - Many controllers clear route-specific prefixes; cross-module side effects should be verified after posting, voiding, payments, discounts, imports, and settings changes.
- [ ] Avoid Redis `KEYS` for production prefix invalidation.
  - Current cache prefix deletion uses `keys(pattern)` when Redis is enabled.

### Audit logging

- [ ] Expand audit action/entity normalization.
  - Current audit action is method plus path, and entity type is parsed from the route path.
- [ ] Capture important failed attempts where useful.
  - Login failures, forbidden access, export denial, and invalid token use may need security audit trails.
- [ ] Add response entity references for create routes.
  - Current middleware records request body and path-derived ids, but does not capture created ids from the response.
- [ ] Add audit retention/export policy.

### API contract and tests

- [ ] Add automated route tests for placeholder and critical flows.
  - Email token flows.
  - Invitation lifecycle.
  - PDF routes.
  - Report CSV/XLSX/PDF exports.
  - Document posting/voiding with stock and accounting.
  - RBAC enforcement.
  - Imports.
  - Dashboard and alerts.
- [ ] Add OpenAPI or generated API contract documentation.
  - Current route/validator definitions are code-first, but there is no generated API spec in the repo scan.
- [ ] Add idempotency support for high-risk write routes.
  - Document conversion, posting, voiding, payments, imports, and sends.

## Existing Partial Implementations To Build On

- Auth token generation, verification, password reset, and session routes are present.
- Email token helpers exist, but provider delivery is not implemented.
- Invitation token creation, resend, cancel, and accept routes are present.
- Bill-format CRUD and default selection are present.
- Print routes return structured data for quotation, invoice, and purchase bill.
- PDF routes exist for quotation, invoice, and purchase bill, but return placeholders.
- Report read routes exist across sales, purchases, inventory, accounts, tax, discounts, and audit.
- CSV report export exists.
- XLSX/PDF report export routes exist, but are not implemented.
- Import routes exist for products, parties, opening stock, and accounts, but accept JSON bodies only.
- RBAC role/permission/assignment routes exist, and effective permission calculation exists.
- Inventory stock lots, stock movements, opening stock, adjustments, and transfers are implemented.
- Sales and purchase document workflows exist, but posting currently focuses on accounting and not inventory stock impact.
- Payment records, allocations, receivables/payables, aging, and basic cashflow routes exist.
