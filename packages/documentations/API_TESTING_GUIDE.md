# Inventory Management API Testing Parameters

## Global API Route Parameters

- Verify every route uses the expected `/api/v1` prefix and rejects unsupported API versions.
- Verify every route accepts only its documented HTTP method and returns a proper error for unsupported methods.
- Verify unknown routes return a consistent `404 Not Found` response.
- Verify all protected routes reject missing, expired, malformed, or tampered access tokens.
- Verify all firm-scoped routes require a valid `firmId` and reject missing, invalid, deleted, inactive, or unauthorized firm IDs.
- Verify users cannot access records belonging to another firm by changing `firmId`, resource ID, or nested route ID.
- Verify route parameters such as `firmId`, `productId`, `invoiceId`, `partyId`, `warehouseId`, and similar IDs reject invalid formats.
- Verify nested resources belong to their parent resource, such as item belongs to invoice, location belongs to warehouse, and member belongs to firm.
- Verify role-based access control for create, read, update, delete, approve, post, void, cancel, export, import, and settings routes.
- Verify inactive, suspended, invited, or removed members cannot perform protected actions.
- Verify request bodies reject missing required fields, unknown critical fields, wrong data types, empty strings, invalid enum values, negative numbers, and invalid dates.
- Verify numeric fields handle zero, negative values, large values, decimal precision, rounding, and currency/tax precision correctly.
- Verify date fields handle invalid dates, past dates, future dates, timezone boundaries, start date after end date, and fiscal-year boundaries.
- Verify duplicate-safe fields enforce uniqueness inside the correct firm scope, not globally unless required.
- Verify soft-deleted records are hidden from normal list/search/lookup routes unless explicitly requested.
- Verify delete routes fail or soft-delete correctly when the record is already used by transactions.
- Verify status routes allow only valid status transitions and reject invalid reverse transitions.
- Verify create and update routes do not allow clients to override protected fields such as `id`, `firmId`, `createdBy`, `createdAt`, `updatedAt`, totals, ledger balances, or audit fields.
- Verify list routes support expected pagination parameters and reject invalid `page`, `limit`, `cursor`, `sort`, and filter values.
- Verify list routes return stable ordering when multiple records have the same sort value.
- Verify search routes handle empty search, short search, special characters, case-insensitive search, partial search, and no-result search.
- Verify filters can be combined without returning records from other firms.
- Verify responses follow a consistent success and error structure across all modules.
- Verify validation errors return field-level messages that Codex tests can assert reliably.
- Verify repeated identical requests do not create unintended duplicates where idempotency is required.
- Verify concurrent requests do not break uniqueness, numbering, stock balances, payment allocation, or ledger posting.
- Verify all write actions create appropriate audit logs where audit logging is expected.
- Verify every route rejects unsupported content types and malformed JSON bodies.
- Verify large payloads are rejected or handled safely according to configured limits.
- Verify security headers, rate limiting, and brute-force protections exist on sensitive auth and mutation routes.
- Verify all money, tax, discount, stock, and accounting calculations are deterministic and do not depend on client-submitted totals.

## Auth API Parameters

- Verify registration succeeds with valid user details and creates a default verified/unverified state as designed.
- Verify registration rejects duplicate email, invalid email, weak password, missing name, invalid phone, and extra protected fields.
- Verify login succeeds with correct credentials and rejects wrong password, unknown email, unverified email if required, locked account, and inactive account.
- Verify login rate limiting or lockout behavior after repeated failed attempts.
- Verify logout invalidates the current session or refresh token and prevents reuse.
- Verify refresh-token route accepts only valid refresh tokens and rejects expired, revoked, reused, malformed, or mismatched tokens.
- Verify forgot-password does not reveal whether an email exists.
- Verify reset-password rejects expired, already-used, invalid, or mismatched reset tokens.
- Verify reset-password enforces password policy and invalidates old sessions if required.
- Verify verify-email accepts only valid verification tokens and rejects expired, reused, or tampered tokens.
- Verify resend-verification is rate-limited and does not create duplicate active verification tokens unnecessarily.
- Verify `GET /auth/me` returns only safe user profile fields and does not expose password hashes, tokens, or internal secrets.
- Verify `PATCH /auth/me` rejects protected fields such as role, status, email verification status, and firm membership changes.
- Verify password-change route requires correct current password and rejects weak new password or same-as-old password.
- Verify sessions list returns only the authenticated user’s sessions.
- Verify deleting one session does not delete other sessions unless requested.
- Verify deleting all sessions preserves or removes the current session according to product design.

## Firm / Organization Parameters

- Verify firm creation succeeds with valid organization details and assigns the creator as owner/admin.
- Verify firm creation rejects duplicate firm identifiers, invalid tax/GST/company data, missing required address fields, and invalid status.
- Verify firm list returns only firms where the user is a member.
- Verify firm detail route rejects access for non-members.
- Verify firm update rejects changes from users without firm-admin permission.
- Verify firm delete is blocked when active transactions, members, invoices, stock, or ledger entries exist if hard delete is unsafe.
- Verify firm status changes affect access to all firm-scoped resources consistently.
- Verify inactive or suspended firm blocks write operations but allows limited read/export only if designed.
- Verify member list supports pagination, filtering by role/status, and search by name/email.
- Verify member detail rejects members from another firm.
- Verify member update rejects protected fields and invalid role/status combinations.
- Verify member deletion/removal cannot remove the last owner/admin unless ownership is transferred.
- Verify a user cannot remove or demote themselves if it would leave the firm without an admin.
- Verify member status changes prevent inactive members from logging into or acting inside the firm.
- Verify invitation creation rejects duplicate active invitations, existing members, invalid email, invalid role, and insufficient permission.
- Verify invitation resend respects rate limits and does not create duplicate memberships.
- Verify invitation deletion/cancel prevents later acceptance.
- Verify invitation acceptance rejects expired, revoked, already-used, wrong-email, wrong-firm, or invalid-role invitations.
- Verify firm address creation, update, and deletion validate address fields and default-address rules.
- Verify deleting the default firm address either fails or automatically assigns a new default according to design.

## Roles / Permissions Parameters

- Verify role creation enforces unique role names within a firm.
- Verify system/default roles cannot be deleted or modified in unsafe ways.
- Verify role update rejects duplicate names, invalid descriptions, and protected system fields.
- Verify role deletion is blocked when assigned to active members unless reassignment is handled.
- Verify permission list includes only permissions allowed for the user’s firm and plan.
- Verify permission creation/update/delete is restricted to super-admin/system users if permissions are platform-defined.
- Verify role-permission assignment rejects duplicate permissions, invalid permission IDs, cross-firm permission IDs, and missing role IDs.
- Verify bulk replace of role permissions removes old permissions, adds new permissions, and remains atomic on failure.
- Verify member-role assignment rejects duplicate roles, invalid roles, cross-firm roles, and role assignment by unauthorized users.
- Verify bulk replace of member roles cannot remove the last admin/owner accidentally.
- Verify direct member-permission assignment works only if the product supports direct overrides.
- Verify direct permission removal does not remove permissions inherited from roles unless explicitly designed.
- Verify effective permission calculation combines roles and direct permissions correctly.

## Parties / CRM Parameters

- Verify party creation supports buyer, seller, and combined party types if allowed.
- Verify party creation rejects duplicate party codes, invalid email, invalid phone, invalid tax/GST/PAN fields, and missing required type/name fields.
- Verify party list filters by buyer, seller, active/inactive, city, state, and search text.
- Verify buyer and seller shortcut routes return only parties with matching type.
- Verify party detail rejects access to parties outside the firm.
- Verify party update does not allow unsafe changes when the party has posted invoices, bills, payments, or ledger entries.
- Verify party delete is blocked or soft-deletes when transaction history exists.
- Verify party status change prevents new documents but preserves historical reports.
- Verify party contact creation validates name, email, phone, designation, and default-contact behavior.
- Verify party contacts reject duplicate primary contact when only one primary is allowed.
- Verify deleting default contact either fails or assigns another default according to design.
- Verify party address creation validates billing/shipping type, required address fields, and default-address behavior.
- Verify deleting a party address used on historical documents does not corrupt old documents.

## Product Catalog Parameters

- Verify category creation enforces unique names/codes within the same parent or firm as designed.
- Verify category tree route returns correct hierarchy, order, and nested children.
- Verify category update rejects circular parent relationships and invalid parent IDs.
- Verify category deletion is blocked when products or child categories exist unless reassignment is handled.
- Verify unit creation rejects duplicate symbols/names, invalid decimals, and unsupported unit types.
- Verify unit update is blocked or safely handled when used by products or documents.
- Verify unit deletion is blocked when assigned to active products or transactions.
- Verify product creation validates name, SKU, barcode, category, unit, tax rate, opening stock behavior, pricing, reorder level, and track-inventory flag.
- Verify product creation rejects duplicate SKU/barcode within the firm.
- Verify product creation rejects invalid unit/category/tax IDs or IDs from another firm.
- Verify product update handles changing category, unit, tax rate, prices, stock settings, and inactive status safely.
- Verify product delete is blocked when stock, ledger, invoice, bill, or movement history exists.
- Verify product status route prevents inactive products from being added to new documents.
- Verify product search handles SKU, barcode, name, variant, and partial terms.
- Verify product stock route returns correct quantity by firm, warehouse, location, lot, and variant.
- Verify product ledger route includes opening stock, purchases, sales, adjustments, transfers, and reversals in correct order.
- Verify variant creation validates unique option combinations under the same product.
- Verify variant update rejects duplicate SKU/barcode and invalid option values.
- Verify variant delete is blocked when stock or transaction history exists.
- Verify variant routes reject variant IDs that do not belong to the given product.

## Tax Parameters

- Verify tax-rate creation validates name, rate percentage, tax type, effective date, and active status.
- Verify tax-rate creation rejects negative rates, rates above allowed maximum, duplicate active tax names/codes, and invalid effective ranges.
- Verify tax-rate update preserves historical document tax amounts after invoices/bills are posted.
- Verify tax-rate delete is blocked when used by products or documents.
- Verify inactive tax rates cannot be applied to new products or transaction items.
- Verify tax calculation handles inclusive tax, exclusive tax, zero-rated tax, exempt items, compound tax, and rounding.

## Inventory Parameters

- Verify warehouse creation validates name, code, address, and uniqueness within firm.
- Verify warehouse update rejects unsafe changes when active stock exists if applicable.
- Verify warehouse delete is blocked when stock, locations, or movements exist.
- Verify warehouse status change prevents new stock operations while preserving historical reports.
- Verify location creation validates unique location code inside warehouse.
- Verify location routes reject locations that do not belong to the selected warehouse.
- Verify location delete is blocked when stock exists in that location.
- Verify stock-lot creation validates product, variant, lot number, warehouse, location, quantity, cost, expiry date, and manufacturing date.
- Verify stock-lot creation rejects duplicate lot numbers where uniqueness is required.
- Verify stock-lot update is blocked after movements exist except allowed metadata fields.
- Verify stock lot cannot have expiry date before manufacturing date.
- Verify stock movement list filters by product, warehouse, lot, date range, movement type, and reference document.
- Verify stock movement detail is immutable and belongs to the selected firm.
- Verify stock adjustment validates reason, quantity, product, warehouse, location, lot, and signed adjustment direction.
- Verify stock adjustment rejects negative resulting stock unless negative stock is allowed by settings.
- Verify stock transfer validates source warehouse/location, destination warehouse/location, product, variant, lot, quantity, and transfer reason.
- Verify stock transfer rejects same source and destination, insufficient stock, inactive warehouse, inactive product, and invalid lot.
- Verify opening stock can be created only once per product/warehouse/lot combination unless design allows revisions.
- Verify opening stock cannot be added after fiscal period close or after product has movements if not allowed.
- Verify inventory summary totals match product stock and movement ledger.
- Verify low-stock report respects reorder level, warehouse filters, inactive products, and variant-level stock.
- Verify expiring-stock report handles expired lots, near-expiry lots, missing expiry dates, and date-window filters.
- Verify inventory valuation handles FIFO, weighted average, standard cost, zero quantity, negative stock, and rounding according to settings.

## Sales Quotation Parameters

- Verify quotation creation validates customer party, quotation date, expiry date, currency, items, tax, discount, and numbering.
- Verify quotation creation rejects inactive parties, inactive products, empty item list, duplicate line items if not allowed, and invalid quantities/prices.
- Verify quotation list filters by status, customer, date range, expiry, created by, and search number.
- Verify quotation update is allowed only in draft/editable statuses.
- Verify quotation delete is blocked after send, accept, reject, or conversion if business rules require it.
- Verify quotation status changes follow valid transitions only.
- Verify send action requires valid customer contact/email and prevents sending cancelled/rejected quotations.
- Verify accept action rejects expired, cancelled, rejected, or already converted quotations.
- Verify reject action requires optional/required reason according to design.
- Verify convert-to-invoice creates invoice with correct customer, items, tax, discounts, totals, references, and numbering.
- Verify convert-to-invoice is idempotent and does not create duplicate invoices on repeated requests.
- Verify quotation print/pdf routes return correct content type, permissions, and latest document data.
- Verify quotation item creation/update/delete recalculates subtotal, discount, tax, and grand total server-side.
- Verify bulk item replacement is atomic and rejects invalid items without partially saving.

## Sales Order Parameters

- Verify sales order creation validates customer, order date, delivery date, products, quantities, prices, tax, discount, and stock policy.
- Verify sales order creation rejects inactive customer, inactive product, insufficient stock if stock reservation is enforced, and invalid warehouse.
- Verify sales order approval requires approval permission and valid draft/submitted status.
- Verify approved orders cannot be edited except allowed fields.
- Verify sales order conversion to invoice copies all valid data and preserves source order reference.
- Verify conversion rejects cancelled, rejected, unapproved, or already converted orders.
- Verify conversion is idempotent under repeated or concurrent requests.
- Verify sales order item routes recalculate totals and validate product/variant/warehouse IDs.
- Verify sales order delete is blocked after approval or conversion according to business rules.

## Sales Invoice / Billing Parameters

- Verify invoice creation validates customer, invoice date, due date, items, warehouse, tax, discount, payment terms, and numbering.
- Verify invoice creation rejects inactive customer, inactive product, insufficient stock when negative stock is disabled, and empty item list.
- Verify draft invoice can be updated but posted/issued/void/cancelled invoice cannot be edited except allowed fields.
- Verify invoice issue action applies valid status transition and locks document fields if required.
- Verify invoice post action creates correct stock movements, customer ledger entries, tax ledger entries, revenue entries, and receivable balance.
- Verify invoice post action is atomic and rolls back stock and ledger changes if any part fails.
- Verify invoice post action is idempotent and does not double-post ledger or stock movements.
- Verify invoice void reverses stock and accounting entries correctly and preserves audit trail.
- Verify invoice cancel follows valid business rules and does not corrupt posted ledger entries.
- Verify invoice payment list returns only payments allocated to that invoice.
- Verify invoice print/pdf routes return correct file type, authorization, numbering, totals, and bill format.
- Verify invoice item add/update/delete recalculates totals and validates inventory availability.
- Verify invoice item deletion is blocked after posting if line-level changes are not allowed.
- Verify bulk invoice item replacement is atomic and rejects invalid line items.
- Verify invoice totals are calculated server-side and ignore client-submitted totals.

## Purchase Order Parameters

- Verify purchase order creation validates supplier, order date, expected date, products, quantities, prices, tax, and discount.
- Verify purchase order creation rejects inactive supplier, inactive product, invalid warehouse, and empty item list.
- Verify purchase order approval requires permission and valid status.
- Verify approved purchase orders cannot be edited except allowed fields.
- Verify purchase order conversion to bill copies supplier, products, quantities, tax, discounts, totals, and references correctly.
- Verify conversion rejects cancelled, unapproved, or already converted orders.
- Verify purchase order item routes validate products, tax, quantity, price, and recalculated totals.
- Verify purchase order delete is blocked after approval or conversion according to design.

## Purchase Bill Parameters

- Verify purchase bill creation validates supplier, bill date, due date, supplier invoice number, items, tax, discount, warehouse, and numbering.
- Verify purchase bill creation rejects duplicate supplier invoice number if uniqueness is required.
- Verify purchase bill creation rejects inactive supplier, inactive product, invalid warehouse, and empty item list.
- Verify bill post action increases stock, creates payable ledger entries, tax entries, inventory entries, and supplier balance.
- Verify bill post action is atomic and idempotent under retries or concurrent requests.
- Verify bill void reverses stock and accounting entries correctly.
- Verify bill cancel follows status rules and does not corrupt posted ledger entries.
- Verify purchase bill payment list returns only payments allocated to that bill.
- Verify bill print/pdf routes return correct content type, permissions, and document data.
- Verify purchase bill item routes recalculate totals and validate item references.
- Verify bulk purchase bill item replacement is atomic and rejects invalid rows.

## Discount Parameters

- Verify discount creation validates name, type, value, start date, end date, applicability, and active status.
- Verify percentage discounts reject values below 0 or above 100.
- Verify fixed discounts reject negative values and values greater than allowed subtotal.
- Verify discount update does not alter historical posted documents.
- Verify discount delete is blocked when used by existing documents if history must be preserved.
- Verify document-level and item-level discount helpers apply only to editable documents.
- Verify discounts cannot be applied to cancelled, posted, voided, rejected, or locked documents.
- Verify stacking multiple discounts follows configured rules.
- Verify discounts summary, by-product, by-party, and by-document reports match source documents.

## Accounting / Ledger Parameters

- Verify fiscal-year creation validates start date, end date, name, overlap prevention, and firm scope.
- Verify fiscal-year close blocks posting new transactions inside the closed period.
- Verify fiscal-year reopen requires permission and restores posting ability according to rules.
- Verify account creation validates account name, code, type, parent account, and uniqueness.
- Verify account tree route returns correct parent-child hierarchy.
- Verify account update rejects circular parent relationships and unsafe type changes after transactions exist.
- Verify account delete is blocked when account has child accounts or ledger entries.
- Verify account status change prevents new posting but keeps historical reports intact.
- Verify journal entry creation validates date, fiscal year, memo, lines, accounts, debit, credit, and balancing.
- Verify journal entry rejects unbalanced debit/credit totals.
- Verify journal entry rejects posting into closed fiscal years or inactive accounts.
- Verify journal entry update/delete is allowed only before posting unless reversal workflow exists.
- Verify journal post action creates immutable ledger entries and is idempotent.
- Verify journal void action creates reversal entries or marks entry void according to accounting design.
- Verify journal line routes maintain balanced entry after add/update/delete/bulk replace.
- Verify ledger views filter by account, party, date range, fiscal year, and transaction type correctly.
- Verify trial balance debit and credit totals always balance.
- Verify profit-and-loss and balance-sheet reports match posted ledger data only.

## Banking / Payment Parameters

- Verify payment creation validates payment type, party, account, amount, date, mode, reference number, and allocations.
- Verify payment creation rejects negative amount, zero amount, inactive account, inactive party, and closed fiscal period.
- Verify payment update is allowed only before posting/clearing/cancellation.
- Verify payment delete is blocked after posting or clearing according to design.
- Verify payment clear action validates clearing date and bank/cash account.
- Verify payment cancel action reverses allocations and ledger impact correctly.
- Verify payment post action creates ledger entries and is idempotent.
- Verify payment allocations reject allocation amounts greater than payment amount.
- Verify payment allocations reject allocation amounts greater than invoice/bill outstanding balance.
- Verify payment allocations reject documents from a different party or firm.
- Verify deleting an allocation restores document outstanding balance.
- Verify receivables and payables routes include only posted unpaid/partially paid documents.
- Verify aging reports bucket invoices/bills correctly by due date and timezone.
- Verify banking account helpers create only valid asset/cash/bank accounts.
- Verify banking transactions and cashflow reports match posted payment and ledger data.

## Reports Parameters

- Verify saved report view creation validates report type, filters, columns, sorting, visibility, and unique name if required.
- Verify saved report views are firm-scoped and user-permission scoped.
- Verify operational sales reports filter by date range, party, product, tax, status, and created by.
- Verify purchase reports filter by date range, supplier, product, tax, and status.
- Verify inventory reports filter by product, warehouse, category, low stock, expiry, and movement type.
- Verify accounting reports include only posted ledger entries unless draft inclusion is explicitly requested.
- Verify tax reports reconcile with sales invoices and purchase bills.
- Verify audit reports filter by user, action, entity type, date range, and firm.
- Verify export routes produce valid CSV, XLSX, and PDF content types.
- Verify export routes reject unsupported report types and invalid filters.
- Verify exports handle empty data, large data, special characters, Unicode, and formula-injection-safe CSV values.
- Verify report totals match source APIs and ledger/inventory calculations.

## Dashboard Parameters

- Verify dashboard summary totals match sales, purchases, inventory, accounts, receivables, and payables APIs.
- Verify dashboard cards respect firm, date range, fiscal year, and user permissions.
- Verify dashboard sales and purchases handle no data, partial data, cancelled documents, and posted-only filters.
- Verify dashboard inventory handles low stock, expiring stock, inactive products, and multiple warehouses.
- Verify dashboard accounts handle closed fiscal years and posted ledger entries only.
- Verify dashboard receivables/payables match aging reports.
- Verify dashboard alerts return correct low-stock, overdue invoice, overdue bill, expiring stock, and expired quotation counts.
- Verify alert routes do not leak documents from other firms.

## Settings / Billing Format Parameters

- Verify bill format creation validates name, template fields, document type, active status, and firm scope.
- Verify only one default bill format exists per document type and firm.
- Verify deleting a default format is blocked or reassigns default safely.
- Verify firm settings update validates inventory, accounting, tax, and numbering fields.
- Verify settings changes affect future documents and do not mutate historical posted documents unless explicitly designed.
- Verify inventory settings control negative stock, valuation method, lot tracking, and expiry tracking behavior.
- Verify accounting settings control fiscal year, default accounts, posting rules, and rounding behavior.
- Verify tax settings control inclusive/exclusive tax, default tax rates, and tax rounding.
- Verify numbering settings enforce unique prefixes, suffixes, padding, reset rules, and document type scope.
- Verify numbering next route returns the correct next number without consuming it unless designed to consume.
- Verify concurrent document creation never generates duplicate document numbers.

## Audit Parameters

- Verify audit log list is read-only and restricted to authorized users.
- Verify audit detail route rejects audit IDs from another firm.
- Verify audit entity route returns all actions for the selected entity in chronological order.
- Verify audit logs include actor, action, entity type, entity ID, timestamp, old values, new values, IP/user agent if designed, and firm ID.
- Verify normal app APIs cannot edit or delete audit logs.
- Verify sensitive values such as passwords, tokens, and secrets are never stored in audit logs.

## Import / Export Parameters

- Verify product, party, opening-stock, and account import routes accept only supported file types and reject empty files.
- Verify imports validate required columns, data types, duplicate rows, invalid references, invalid enum values, and cross-firm IDs.
- Verify imports support dry-run/preview behavior if implemented.
- Verify partial import failure behavior is clear: full rollback or row-level error reporting.
- Verify import routes prevent duplicate products, parties, accounts, and opening stock according to unique constraints.
- Verify import routes handle large files within configured limits.
- Verify import routes sanitize formulas, scripts, and unsafe file content.
- Verify export routes include only authorized firm data.
- Verify export routes handle large datasets, empty datasets, Unicode, special characters, and date/currency formatting.

## Search / Lookup Parameters

- Verify lookup routes return only active/selectable records by default.
- Verify lookup routes support minimal payloads suitable for forms.
- Verify product lookup handles name, SKU, barcode, variant, category, and active stock filters.
- Verify party lookup handles buyer/seller filters, name, phone, email, and tax identifier search.
- Verify account lookup excludes inactive or non-postable parent accounts if required.
- Verify tax-rate lookup excludes inactive/expired tax rates for new documents.
- Verify warehouse, unit, and category lookup routes reject unauthorized firm access.
- Verify lookup routes are paginated or limited to prevent huge responses.
- Verify lookup search handles special characters, empty query, and no-result cases.

## End-to-End Flow Parameters

- Verify complete onboarding flow: register user, verify email, create firm, create firm settings, create roles, invite member, accept invitation, and access firm resources.
- Verify RBAC flow: admin creates role, assigns permissions, assigns role to member, member can perform allowed actions and is blocked from disallowed actions.
- Verify catalog setup flow: create category, create unit, create tax rate, create product, create variant, create warehouse, create location, and add opening stock.
- Verify sales flow: create customer, create quotation, add items, send quotation, accept quotation, convert to invoice, issue invoice, post invoice, receive payment, and verify stock, ledger, receivables, reports, and dashboard.
- Verify sales order flow: create sales order, approve order, convert to invoice, post invoice, and verify stock and ledger impact.
- Verify purchase flow: create supplier, create purchase order, approve order, convert to bill, post bill, make payment, and verify stock, ledger, payables, reports, and dashboard.
- Verify inventory transfer flow: create source stock, transfer between warehouses/locations, verify source reduction, destination increase, movement ledger, and valuation.
- Verify stock adjustment flow: create adjustment, verify inventory balance, movement ledger, valuation, audit log, and report updates.
- Verify invoice void/cancel flow: post invoice, void or cancel it, verify stock reversal, ledger reversal, receivable change, audit log, and reports.
- Verify bill void/cancel flow: post bill, void or cancel it, verify stock reversal, ledger reversal, payable change, audit log, and reports.
- Verify payment allocation flow: create multiple invoices/bills, allocate partial and full payments, verify outstanding balances and aging reports.
- Verify fiscal close flow: create fiscal year, post transactions, close fiscal year, reject new postings in closed period, reopen fiscal year, and allow posting again.
- Verify reporting consistency flow: posted source documents, stock movements, ledger entries, dashboard cards, and exports all show matching totals.

## Data Integrity and Transaction Parameters

- Verify multi-step operations use database transactions and rollback completely on failure.
- Verify document posting never creates stock movement without ledger entry or ledger entry without document reference.
- Verify stock quantity, stock value, receivable, payable, and account balances remain consistent after retries and failures.
- Verify duplicate requests caused by network retry do not duplicate invoices, bills, payments, postings, or conversions.
- Verify concurrent stock sale and transfer cannot oversell when negative stock is disabled.
- Verify concurrent payment allocations cannot overpay the same invoice or bill.
- Verify concurrent numbering cannot generate duplicate invoice, bill, order, quotation, journal, or payment numbers.
- Verify deleting or deactivating master data does not corrupt historical transactions.
- Verify all generated records include correct created-by, updated-by, firm ID, timestamps, and references.

## Security and Abuse Parameters

- Verify every mutation route rejects CSRF-risky requests if cookie-based auth is used.
- Verify every input field is protected against SQL/NoSQL injection, script injection, path traversal, and formula injection where relevant.
- Verify file import routes reject executable files, oversized files, and wrong MIME types.
- Verify PDF/export routes cannot access files using manipulated report type or document ID.
- Verify users cannot escalate permissions by editing role IDs, member IDs, firm IDs, or permission arrays in request bodies.
- Verify users cannot infer existence of cross-firm records through different error messages.
- Verify sensitive auth routes are rate-limited.
- Verify audit logs are created for sensitive security actions such as login failure, password change, role change, permission change, firm status change, posting, voiding, and cancellation.

## Performance and Reliability Parameters

- Verify list, report, dashboard, lookup, and export routes perform acceptably with large seeded datasets.
- Verify indexes support common filters such as firm ID, date, status, product, party, warehouse, and document number.
- Verify pagination prevents full-table responses on high-volume routes.
- Verify report and export routes do not timeout or exhaust memory on large datasets.
- Verify dashboard routes do not perform excessive N+1 queries.
- Verify search routes are debounced or optimized enough for form usage.
- Verify slow or failed downstream services such as email, PDF generation, and file storage do not leave database records in inconsistent states.
- Verify background jobs or async side effects can be retried safely without duplicating emails, PDFs, ledger entries, or stock movements.
