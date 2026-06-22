# Frontend Pages And Feature Roadmap

This document lists the frontend pages needed for Invento and the order in which they should be built. It is based on the current backend domains: auth, firms, catalog, CRM, inventory, sales, purchases, payments, accounting, reports, files, settings, audit, and RBAC.

Current frontend status:

- `apps/web/app/page.tsx` is only a starter shell.
- No production app routes, layouts, auth screens, data fetching layer, dashboard, or module pages exist yet.

## Frontend Principles

Every authenticated page should support:

- Firm-aware routing, preferably `/firms/[firmId]/...`.
- A persistent app shell with sidebar navigation, firm switcher, user menu, breadcrumbs, and global search.
- Permission-aware actions, so buttons and menu items hide or disable based on role/RBAC.
- Loading, empty, error, and unauthorized states.
- Table filtering, search, sorting, pagination, column visibility, and export where useful.
- Create/edit forms with Zod-compatible client validation and server error display.
- Optimistic UI only for safe actions; financial posting/voiding should wait for confirmed API success.
- Confirmation dialogs for destructive or irreversible actions.
- Audit-friendly UI: show created/updated dates, status badges, and important lifecycle transitions.
- Mobile and tablet support for read-heavy screens; dense document creation can prioritize desktop.

## Recommended Build Order

### Step 1: App Foundation

Build these first because every later page depends on them.

- API client with auth token refresh, typed error handling, and firm-scoped helpers.
- Auth store/session provider.
- Protected route guard.
- App shell layout.
- Sidebar navigation grouped by module.
- Firm switcher and active firm context.
- Shared UI primitives: data table, form field, date picker, currency input, status badge, confirm dialog, toast, drawer, command menu.
- Standard page templates: list page, detail page, edit form page, report page.

### Step 2: Auth And Firm Onboarding

These unlock real user flows.

- Login.
- Register.
- Verify email.
- Forgot/reset password.
- Accept invitation.
- Firm list/select.
- Create firm.
- Initial firm setup checklist.

### Step 3: Core Master Data

Build master data before transactional workflows.

- Firm profile and addresses.
- Team members and invitations.
- Roles and permissions.
- Product categories.
- Units.
- Tax rates.
- Products and variants.
- Parties/customers/suppliers.
- Warehouses and locations.
- Chart of accounts.
- Fiscal years.

### Step 4: Inventory Operations

Build inventory movement before sales and purchases so stock-aware workflows have useful context.

- Inventory dashboard.
- Stock lots.
- Stock movements.
- Opening stock.
- Stock adjustments.
- Stock transfers.
- Low-stock and expiring-stock views.
- Product stock ledger.

### Step 5: Sales And Purchases

Build document workflows after master data and inventory are stable.

- Sales quotations.
- Sales orders.
- Sales invoices.
- Purchase orders.
- Purchase bills.
- Document print/PDF previews.
- Send/share actions.

### Step 6: Payments And Accounting

Build payment and posting workflows once documents exist.

- Payments.
- Allocations.
- Receivables/payables.
- Banking accounts and transactions.
- Journal entries.
- Ledger views.
- Trial balance, profit and loss, and balance sheet.

### Step 7: Reports, Files, Imports, And Exports

Build operational depth after core CRUD and transaction flows.

- Report center.
- Saved report views.
- CSV/PDF/XLSX export states.
- File manager.
- Import center.
- Export job/download center.
- Audit logs.

### Step 8: Settings, Polish, And Production Readiness

Finish with organization-level controls and product polish.

- Firm settings sections.
- Bill formats/templates.
- Numbering settings.
- Notification/email settings.
- Session management.
- Accessibility pass.
- Keyboard shortcuts.
- Performance pass.
- End-to-end tests for critical flows.

## Route And Page Catalogue

Use this as the target route map. Exact route names can change, but the product should cover these pages.

## Public And Auth Pages

### `/`

Purpose: Decide whether to show a public landing page or redirect authenticated users into their active firm.

Features:

- Redirect authenticated users to `/firms/[firmId]/dashboard`.
- Show login/register actions for guests.
- Handle missing active firm by routing to firm selection.

### `/auth/login`

Features:

- Email/phone and password form.
- Inline validation and server error display.
- Forgot password link.
- Register link.
- Preserve redirect target after login.
- Rate-limit friendly UI message.

### `/auth/register`

Features:

- Name, email, optional phone, password fields.
- Password strength guidance.
- Terms/privacy acknowledgement if required.
- Success state that explains email verification.
- Development-mode token support only if intentionally exposed for local testing.

### `/auth/verify-email`

Features:

- Token input or token-from-link handling.
- Resend verification action.
- Success redirect to firm selection or dashboard.
- Expired/invalid token state.

### `/auth/forgot-password`

Features:

- Email input.
- Generic success message that does not reveal whether an account exists.
- Link back to login.

### `/auth/reset-password`

Features:

- Token input or token-from-link handling.
- New password and confirmation fields.
- Expired/invalid token state.
- Success redirect to login.

### `/invitations/accept`

Features:

- Invitation token validation.
- If logged out, prompt login/register while preserving token.
- Show firm name and invite role hint.
- Accept invitation action.
- Success redirect to invited firm dashboard.

## Firm Selection And Onboarding

### `/firms`

Features:

- List firms the user belongs to.
- Search firms.
- Firm status badge.
- Create firm action.
- Last used firm shortcut.
- Empty state for first-time users.

### `/firms/new`

Features:

- Firm name, legal name, slug, tax ID, currency, timezone, valuation method.
- Create firm action.
- Validation for slug/tax fields.
- Redirect to setup checklist after creation.

### `/firms/[firmId]/setup`

Features:

- Checklist for firm profile, fiscal year, accounts, units, tax rates, warehouses, products, parties, numbering.
- Progress indicator.
- Deep links to each setup page.
- Ability to skip optional items.

## App Shell

### `/firms/[firmId]/dashboard`

Features:

- KPI cards: revenue, purchases, receivables, payables, stock value, low-stock count.
- Recent sales invoices, purchase bills, payments, stock movements.
- Alerts: low stock, expiring stock, overdue receivables, overdue payables, pending invitations.
- Quick actions: create invoice, quotation, purchase bill, payment, product, party, stock adjustment.
- Date range selector.
- Module health/status cards.

### Global App Shell

Features:

- Sidebar module groups: Dashboard, Sales, Purchases, Inventory, Catalog, Parties, Payments, Accounting, Reports, Operations, Settings.
- Firm switcher.
- Global search for products, parties, documents, payments.
- Notifications/activity menu.
- User profile menu.
- Breadcrumbs.
- Keyboard command menu.
- Responsive collapsed navigation.

## Organization Pages

### `/firms/[firmId]/profile`

Features:

- Firm legal/profile fields.
- Currency, timezone, valuation display.
- Active/inactive state.
- Edit action for owners/admins.
- Audit metadata.

### `/firms/[firmId]/addresses`

Features:

- Address list.
- Billing/shipping badges.
- Create/edit/delete address.
- Default billing/shipping indicators if later supported.

### `/firms/[firmId]/members`

Features:

- Member list with name, email, title, status, joined date.
- Search and status filter.
- Member detail drawer.
- Update title/status.
- Remove member confirmation.
- Role assignment shortcut.

### `/firms/[firmId]/invitations`

Features:

- Pending/accepted/expired/cancelled invitation list.
- Invite member form.
- Resend invitation action.
- Cancel/delete invitation action.
- Expired invitation visibility toggle.

### `/firms/[firmId]/roles`

Features:

- Role list.
- Create/edit/delete role.
- Role permission matrix.
- Assign members.
- Guard system/default roles from destructive edits if needed.

### `/firms/[firmId]/permissions`

Features:

- Permission catalog.
- Create/edit permission if backend supports custom permissions.
- Group by module/action.
- Read-only mode for non-owners.

### `/firms/[firmId]/audit-logs`

Features:

- Audit event table.
- Filters by actor, entity type, entity ID, action, date range.
- Detail view showing metadata, IP, user agent.
- Export CSV.

## Catalog Pages

### `/firms/[firmId]/products`

Features:

- Product table with SKU, name, category, unit, type, status, default cost, default price.
- Search by SKU/name/barcode.
- Filters: category, status, type, low stock.
- Create product action.
- Bulk status actions if supported later.
- Import/export links.

### `/firms/[firmId]/products/new`

Features:

- Product basics: SKU, name, description, category, unit, tax rate.
- Type/status fields.
- Cost/price fields.
- Inventory flags: track lots, allow negative stock, reorder level, reorder quantity.
- Account mappings: inventory, income, expense accounts.
- Save and add variant action.

### `/firms/[firmId]/products/[productId]`

Features:

- Product summary and editable details.
- Stock by warehouse/location.
- Variant list.
- Stock ledger tab.
- Sales/purchase history tab.
- Files/attachments tab if relevant.
- Actions: edit, change status, delete, add variant, view ledger.

### `/firms/[firmId]/products/[productId]/variants`

Features:

- Variant table with SKU, name, attributes, barcode, active status.
- Create/edit/delete variant.
- Attribute editor.
- Stock by variant.

### `/firms/[firmId]/categories`

Features:

- Category tree and table views.
- Create/edit/delete category.
- Parent category selection.
- Slug editing.

### `/firms/[firmId]/units`

Features:

- Unit table with name, code, precision.
- Create/edit/delete unit.
- Prevent deletion if used by products.

### `/firms/[firmId]/tax-rates`

Features:

- Tax rate table with name, type, rate, active dates, compound flag, account mapping.
- Create/edit/delete tax rate.
- Activate/deactivate action.
- Date-based validity display.

### `/firms/[firmId]/discounts`

Features:

- Discount list by direction, scope, value type, active period.
- Create/edit/delete discount.
- Product/variant/document applicability display.
- Preview calculation helper.

## CRM And Party Pages

### `/firms/[firmId]/parties`

Features:

- Party table with display name, type, status, email, phone, balances.
- Filters: buyer, seller, both, active, blocked.
- Search by name/email/phone/tax ID.
- Create party action.
- Import/export links.

### `/firms/[firmId]/parties/new`

Features:

- Party type, display name, legal name.
- Contact info.
- Tax ID.
- Opening balance and credit limit.
- Receivable/payable account mappings.
- Initial address and primary contact sections.

### `/firms/[firmId]/parties/[partyId]`

Features:

- Party profile.
- Contacts tab.
- Addresses tab.
- Sales documents tab.
- Purchase documents tab.
- Payments tab.
- Ledger tab.
- Credit/balance summary.
- Actions: edit, block/unblock, create invoice, create purchase bill, create payment.

### `/firms/[firmId]/parties/[partyId]/contacts`

Features:

- Contact list.
- Create/edit/delete contact.
- Primary contact marker.

### `/firms/[firmId]/parties/[partyId]/addresses`

Features:

- Address list.
- Create/edit/delete address.
- Billing/shipping markers.

## Inventory Pages

### `/firms/[firmId]/inventory`

Features:

- Inventory summary cards.
- Stock valuation.
- Low-stock count.
- Expiring-stock count.
- Recent stock movements.
- Warehouse stock breakdown.
- Quick actions: adjustment, transfer, opening stock, create lot.

### `/firms/[firmId]/warehouses`

Features:

- Warehouse table with code, name, address, active status.
- Create/edit/delete warehouse.
- Activate/deactivate action.
- Location count and stock value.

### `/firms/[firmId]/warehouses/[warehouseId]`

Features:

- Warehouse profile.
- Locations tab.
- Stock lots tab.
- Movements tab.
- Edit/status actions.

### `/firms/[firmId]/warehouses/[warehouseId]/locations`

Features:

- Location table.
- Create/edit/delete location.
- Active stock indicator.

### `/firms/[firmId]/stock-lots`

Features:

- Lot table with product, variant, warehouse, location, lot number, expiry, quantity, unit cost.
- Filters: product, warehouse, expiring, expired, positive stock.
- Create/edit lot.
- Link to product and warehouse.

### `/firms/[firmId]/stock-movements`

Features:

- Movement ledger with type, product, warehouse, quantity, cost, reference, date.
- Filters by type, product, warehouse, date range.
- Movement detail drawer.
- Export CSV.

### `/firms/[firmId]/inventory/opening-stock`

Features:

- Opening stock entry form.
- Product/variant/warehouse/location selector.
- Lot number, quantity, unit cost.
- Bulk row editor.
- Validation for duplicate rows.

### `/firms/[firmId]/inventory/adjustments`

Features:

- Adjustment form for increase/decrease.
- Reason/notes.
- Product/lot selector.
- Cost impact preview.
- Confirmation before submission.

### `/firms/[firmId]/inventory/transfers`

Features:

- Transfer form from warehouse/location to warehouse/location.
- Product/lot selector.
- Quantity validation.
- Transfer summary.

### `/firms/[firmId]/inventory/low-stock`

Features:

- Low-stock table.
- Current quantity versus reorder level.
- Quick create purchase order action if supported later.
- Export.

### `/firms/[firmId]/inventory/expiring-stock`

Features:

- Expiring lots table.
- Date range filter.
- Expired/soon badges.
- Quick adjustment/write-off action if supported later.

### `/firms/[firmId]/inventory/valuation`

Features:

- Valuation by product, warehouse, category.
- Total value summary.
- Export CSV/PDF.

## Sales Pages

### `/firms/[firmId]/sales`

Features:

- Sales dashboard.
- KPIs: invoice total, unpaid amount, quotations pending, orders pending.
- Recent quotations, orders, invoices.
- Quick actions.

### `/firms/[firmId]/sales/quotations`

Features:

- Quotation table with number, party, status, date, valid until, total.
- Filters by status, party, date range.
- Create quotation action.
- Row actions: send, accept, reject, convert to invoice, print, PDF.

### `/firms/[firmId]/sales/quotations/new`

Features:

- Party selector.
- Quotation date and valid until.
- Line item editor with product, variant, description, quantity, unit price, tax, discount.
- Totals preview.
- Terms and notes.
- Save draft/send actions.

### `/firms/[firmId]/sales/quotations/[quotationId]`

Features:

- Quotation detail.
- Status timeline.
- Item table.
- Totals.
- Print/PDF preview.
- Actions: edit, send, accept, reject, convert to invoice, delete if allowed.

### `/firms/[firmId]/sales/orders`

Features:

- Sales order table with number, party, status, order date, total.
- Filters and search.
- Create order action.
- Actions: approve, convert to invoice, update status.

### `/firms/[firmId]/sales/orders/new`

Features:

- Party selector.
- Order date and expected/fulfillment dates if supported.
- Line item editor.
- Totals preview.
- Notes.

### `/firms/[firmId]/sales/orders/[orderId]`

Features:

- Order detail.
- Item editor.
- Status timeline.
- Actions: edit, approve, convert to invoice, delete if allowed.

### `/firms/[firmId]/sales/invoices`

Features:

- Invoice table with number, party, status, invoice date, due date, total, balance due.
- Filters: status, overdue, party, date range.
- Create invoice action.
- Row actions: issue, post, void, cancel, print, PDF, payment list.

### `/firms/[firmId]/sales/invoices/new`

Features:

- Party selector.
- Invoice and due dates.
- Optional source quotation/order reference.
- Line item editor.
- Shipping/discount/tax totals.
- Notes.
- Save draft/issue actions.

### `/firms/[firmId]/sales/invoices/[invoiceId]`

Features:

- Invoice detail.
- Status timeline.
- Item table.
- Payment allocations.
- Balance due.
- Print/PDF preview.
- Actions: edit, issue, post, void, cancel, create payment, delete if allowed.

## Purchase Pages

### `/firms/[firmId]/purchases`

Features:

- Purchase dashboard.
- KPIs: purchase total, unpaid bills, pending orders.
- Recent purchase orders and bills.
- Quick actions.

### `/firms/[firmId]/purchases/orders`

Features:

- Purchase order table.
- Filters by status, supplier, date.
- Create order action.
- Actions: approve, convert to bill, update status.

### `/firms/[firmId]/purchases/orders/new`

Features:

- Supplier selector.
- Order date and expected date.
- Line item editor with product, quantity, unit cost, discount.
- Totals preview.
- Notes.

### `/firms/[firmId]/purchases/orders/[orderId]`

Features:

- Order detail.
- Item table.
- Status timeline.
- Actions: edit, approve, convert to bill, delete if allowed.

### `/firms/[firmId]/purchases/bills`

Features:

- Bill table with bill number, supplier bill number, supplier, status, bill date, due date, total, balance due.
- Filters by status, overdue, supplier, date.
- Create bill action.
- Actions: post, void, cancel, print, PDF, payment list.

### `/firms/[firmId]/purchases/bills/new`

Features:

- Supplier selector.
- Bill date and due date.
- Supplier bill number.
- Optional purchase order reference.
- Line item editor.
- Shipping/tax/discount totals.
- Notes.

### `/firms/[firmId]/purchases/bills/[billId]`

Features:

- Bill detail.
- Status timeline.
- Item table.
- Payment allocations.
- Balance due.
- Print/PDF preview.
- Actions: edit, post, void, cancel, create payment, delete if allowed.

## Payments And Banking Pages

### `/firms/[firmId]/payments`

Features:

- Payment table with direction, party, method, status, amount, paid date.
- Filters by direction, status, party, method, date.
- Create payment action.
- Actions: post, clear, cancel, edit, delete if allowed.

### `/firms/[firmId]/payments/new`

Features:

- Direction: incoming/outgoing.
- Party selector.
- Amount, method, date, reference.
- Banking account selector.
- Allocation section for invoices or bills.
- Remaining unallocated amount preview.

### `/firms/[firmId]/payments/[paymentId]`

Features:

- Payment detail.
- Allocation list.
- Status timeline.
- Actions: edit, post, clear, cancel, add allocation, delete allocation.

### `/firms/[firmId]/receivables`

Features:

- Open customer receivables.
- Party, invoice, due date, balance due.
- Aging bucket filters.
- Create payment shortcut.
- Export.

### `/firms/[firmId]/payables`

Features:

- Open supplier payables.
- Party, purchase bill, due date, balance due.
- Aging bucket filters.
- Create payment shortcut.
- Export.

### `/firms/[firmId]/receivables/aging`

Features:

- Aging report by customer.
- Buckets: current, 1-30, 31-60, 61-90, 90+.
- Drill into party and invoice.
- Export CSV/PDF.

### `/firms/[firmId]/payables/aging`

Features:

- Aging report by supplier.
- Buckets: current, 1-30, 31-60, 61-90, 90+.
- Drill into party and bill.
- Export CSV/PDF.

### `/firms/[firmId]/banking/accounts`

Features:

- Banking account list.
- Create account action.
- Account balance display if supported.
- Link to transactions.

### `/firms/[firmId]/banking/transactions`

Features:

- Banking transaction table.
- Filters by account, date, direction.
- Matched payment status.
- Reconciliation placeholder if backend adds matching later.

### `/firms/[firmId]/banking/cashflow`

Features:

- Cash inflow/outflow summary.
- Date range filter.
- Chart by period.
- Drill into payments.

## Accounting Pages

### `/firms/[firmId]/accounting`

Features:

- Accounting dashboard.
- Current fiscal year.
- Posted/unposted journal count.
- Links to chart of accounts, journals, reports.

### `/firms/[firmId]/fiscal-years`

Features:

- Fiscal year table.
- Create/edit fiscal year.
- Close/reopen actions.
- Closed year warning states.

### `/firms/[firmId]/accounts`

Features:

- Chart of accounts tree.
- Account table with code, name, type, normal balance, active state.
- Create/edit/delete account.
- Activate/deactivate action.
- Link to account ledger.

### `/firms/[firmId]/journal-entries`

Features:

- Journal entry table with number, date, status, memo, source.
- Filters by status, date, source.
- Create journal entry action.
- Actions: post, void, edit, delete if draft.

### `/firms/[firmId]/journal-entries/new`

Features:

- Entry date, memo, fiscal year.
- Balanced debit/credit line editor.
- Account and party selectors.
- Debit/credit totals.
- Save draft/post actions.

### `/firms/[firmId]/journal-entries/[entryId]`

Features:

- Journal entry detail.
- Line table.
- Posted/void status.
- Actions: edit draft, replace lines, post, void.

### `/firms/[firmId]/ledger`

Features:

- General ledger table.
- Date range filter.
- Account/party/source filters.
- Opening/closing balance display if supported.
- Export.

### `/firms/[firmId]/accounts/[accountId]/ledger`

Features:

- Account ledger.
- Date filter.
- Debit/credit/balance columns.
- Source document links.

### `/firms/[firmId]/trial-balance`

Features:

- Date range filter.
- Debit and credit totals.
- Difference warning if unbalanced.
- Export CSV/PDF.

### `/firms/[firmId]/profit-and-loss`

Features:

- Date range filter.
- Income and expense sections.
- Net profit calculation.
- Drill into account ledger.
- Export CSV/PDF.

### `/firms/[firmId]/balance-sheet`

Features:

- As-of date filter.
- Assets, liabilities, equity sections.
- Balance check.
- Drill into account ledger.
- Export CSV/PDF.

## Reports Pages

### `/firms/[firmId]/reports`

Features:

- Report catalog grouped by sales, purchases, inventory, accounting, tax, discounts, audit.
- Saved report views.
- Recently exported reports.
- Search reports.

### `/firms/[firmId]/reports/sales`

Features:

- Sales summary.
- Date range filter.
- Invoices table.
- Summary totals.
- Export CSV/PDF/XLSX actions.

### `/firms/[firmId]/reports/sales/by-product`

Features:

- Product-level sales rows.
- Quantity and total.
- Product drilldown.
- Export.

### `/firms/[firmId]/reports/sales/by-party`

Features:

- Customer-level sales totals.
- Balance due.
- Party drilldown.
- Export.

### `/firms/[firmId]/reports/sales/tax`

Features:

- Tax collected by rate.
- Tax rate drilldown.
- Export.

### `/firms/[firmId]/reports/purchases`

Features:

- Purchase summary.
- Date range filter.
- Bills table.
- Summary totals.
- Export.

### `/firms/[firmId]/reports/purchases/by-product`

Features:

- Product-level purchase rows.
- Quantity and total.
- Product drilldown.
- Export.

### `/firms/[firmId]/reports/purchases/by-party`

Features:

- Supplier-level purchase totals.
- Balance due.
- Party drilldown.
- Export.

### `/firms/[firmId]/reports/purchases/tax`

Features:

- Purchase tax by rate.
- Tax rate drilldown.
- Export.

### `/firms/[firmId]/reports/inventory`

Features:

- Inventory summary.
- Stock quantity and valuation totals.
- Warehouse/category breakdown if added client-side.
- Export.

### `/firms/[firmId]/reports/inventory/movement`

Features:

- Movement report.
- Type/product/warehouse/date filters.
- Export.

### `/firms/[firmId]/reports/inventory/low-stock`

Features:

- Low-stock report.
- Reorder level comparison.
- Purchase shortcut.
- Export.

### `/firms/[firmId]/reports/inventory/expiry`

Features:

- Expiring stock report.
- Date range filter.
- Expired and soon-expiring badges.
- Export.

### `/firms/[firmId]/reports/accounts/trial-balance`

Features:

- Trial balance report.
- Date range filter.
- Totals and balance check.
- Export.

### `/firms/[firmId]/reports/accounts/profit-and-loss`

Features:

- Profit and loss report.
- Income/expense grouping.
- Net profit.
- Export.

### `/firms/[firmId]/reports/accounts/balance-sheet`

Features:

- Balance sheet report.
- Assets/liabilities/equity grouping.
- Balance check.
- Export.

### `/firms/[firmId]/reports/accounts/cashflow`

Features:

- Cashflow report.
- Inflow/outflow/net values.
- Chart by period.
- Export.

### `/firms/[firmId]/reports/tax`

Features:

- Sales tax, purchase tax, net tax.
- Date range filter.
- Export.

### `/firms/[firmId]/reports/discounts`

Features:

- Discount totals by direction and scope.
- Discount list.
- Date range filter.
- Export.

### `/firms/[firmId]/reports/audit`

Features:

- Audit report.
- Actor/entity/action filters.
- Metadata drawer.
- Export.

### `/firms/[firmId]/report-views`

Features:

- Saved report view list.
- Create/edit/delete saved view.
- Shared/private indicator.
- Filters and column configuration editor.

## Files, Imports, And Operations Pages

### `/firms/[firmId]/files`

Features:

- File table with name, type, kind, size, owner, created by, created date.
- Filters by kind, owner type, owner ID.
- Upload file action.
- Download URL action.
- Delete action for owners/admins.
- Link file to source document/job where possible.

### `/firms/[firmId]/imports`

Features:

- Import type selector: products, parties, opening stock, accounts.
- Upload CSV/XLSX once backend import files are fully connected.
- Dry run toggle.
- Validation preview.
- Import job status table.
- Error row download.

### `/firms/[firmId]/exports`

Features:

- Export job list.
- Status badges: pending, processing, completed, failed.
- Download completed file.
- Retry failed export if backend supports it.
- Link to source report.

### `/firms/[firmId]/operations/audit`

Features:

- Operational audit log explorer.
- Entity and actor filters.
- Event detail drawer.

### `/firms/[firmId]/lookups`

Features:

- Read-only lookup utilities if needed for support/admin users.
- Product, party, account, tax, warehouse quick pickers.

## Settings Pages

### `/firms/[firmId]/settings`

Features:

- Settings dashboard with sections.
- General, inventory, accounting, tax, numbering, document templates.
- Unsaved changes guard.
- Permission-aware editing.

### `/firms/[firmId]/settings/general`

Features:

- Firm display preferences.
- Locale/timezone/currency review.
- Business metadata.

### `/firms/[firmId]/settings/inventory`

Features:

- Inventory policy settings.
- Negative stock behavior display.
- Valuation method display or editor if backend allows updates.

### `/firms/[firmId]/settings/accounting`

Features:

- Accounting defaults.
- Default accounts.
- Posting behavior settings.

### `/firms/[firmId]/settings/tax`

Features:

- Tax defaults.
- Tax account mappings.
- Compound tax behavior if supported.

### `/firms/[firmId]/settings/numbering`

Features:

- Numbering settings by document type.
- Prefix, suffix, separator, padding, next number.
- Preview next number.
- Save section.

### `/firms/[firmId]/bill-formats`

Features:

- Bill format list by type: sales quotation, sales invoice, purchase bill.
- Default format badge.
- Create/edit/delete format.
- Set default action.
- Logo upload using file manager/R2.

### `/firms/[firmId]/bill-formats/[formatId]`

Features:

- Format editor: title, subtitle, terms, footer, signature, accent color.
- Custom fields.
- Print settings.
- Preview panel.
- Set default action.

## User Account Pages

### `/account/profile`

Features:

- User name, email, phone.
- Update profile.
- Email verification status.
- Change password link.

### `/account/security`

Features:

- Change password.
- Active sessions.
- Revoke session.
- Revoke all other sessions.

### `/account/preferences`

Features:

- Theme preference.
- Table density.
- Default firm.
- Notification preferences placeholder.

## Cross-Module Components To Build

### Document Line Item Editor

Used by quotations, sales orders, invoices, purchase orders, and purchase bills.

Features:

- Product search.
- Variant selector.
- Description override.
- Quantity, price/cost, discount, tax.
- Line total calculation.
- Keyboard-friendly row creation.
- Server-side recalculation reconciliation.

### Status Timeline

Used by sales, purchases, payments, journals, imports, exports.

Features:

- Current status badge.
- Lifecycle events.
- Actor and timestamp if available.
- Disabled actions with reason.

### Export Controls

Used by reports and data-heavy lists.

Features:

- CSV/PDF/XLSX buttons.
- Sync download for direct exports.
- Job status handling for async exports.
- File download from R2-backed file route.

### Entity Search

Used globally and inside forms.

Features:

- Product search.
- Party search.
- Account search.
- Warehouse/location search.
- Recent selections.
- Keyboard navigation.

### Permission Guard

Used throughout the app.

Features:

- Hide unauthorized navigation items.
- Disable unauthorized actions with tooltip.
- Block direct route access with a clear unauthorized state.

## Minimum Release Scope

The smallest useful frontend release should include:

- Login, register, verify email, forgot/reset password.
- Firm selection and firm creation.
- Protected app shell.
- Dashboard.
- Products, categories, units.
- Parties.
- Warehouses and stock lots.
- Sales invoices.
- Purchase bills.
- Payments.
- Basic reports.
- Settings for numbering and bill formats.

## Production Readiness Checklist

- All forms validate before submit and show API errors inline.
- All protected pages handle `401`, `403`, and firm-not-found states.
- Tables handle empty data and large data.
- Financial mutation buttons require confirmation when posting, voiding, cancelling, deleting, or closing.
- PDFs and downloads open in a stable user flow.
- Import/export jobs have retry/failure messaging.
- The app shell works at desktop, tablet, and mobile widths.
- Critical flows have automated tests: auth, create firm, product, party, invoice, purchase bill, payment, report export.
