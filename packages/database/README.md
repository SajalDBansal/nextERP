# Invento Database Design

Invento is a multi-tenant inventory management SaaS. The database is designed around firms, users, role-based access, buyers and sellers, product catalog, warehouse inventory, sales, purchases, accounting ledgers, discounts, tax, reports, bill formats, and audit history.

The Prisma schema lives in `packages/database/prisma` and uses a multi-file layout. Prisma is configured in `packages/database/prisma.config.ts` to load the whole `prisma` folder.

## Database Principles

- Every business workspace is a `Firm`.
- A `User` can belong to many firms through `FirmMember`.
- Permissions are assigned through roles and direct member permissions.
- Buyers and sellers are stored as `Party` records.
- Inventory changes are tracked through stock lots and stock movements.
- Sales and purchase documents keep denormalized totals for fast bill rendering.
- Accounting uses accounts, journal entries, and journal lines.
- Discounts are stored in one central table for reporting across quotations, invoices, and purchase bills.
- Editable bill formats store terms, footer notes, logos, and print settings.
- Audit logs provide a history of important actions.

## Prisma Folder Structure

```txt
packages/database/prisma
|
|-- schema.prisma                  # generator and datasource only
|-- shared/
|   |-- enums.prisma               # cross-domain enums
|   |-- discount.prisma            # central discount ledger
|-- auth/
|   |-- user.prisma
|   |-- session.prisma
|-- organization/
|   |-- firm.prisma
|   |-- firm-user.prisma
|   |-- address.prisma
|-- rbac/
|   |-- role.prisma
|   |-- permission.prisma
|-- crm/
|   |-- party.prisma
|-- catalog/
|   |-- category.prisma
|   |-- unit.prisma
|   |-- tax.prisma
|   |-- product.prisma
|-- inventory/
|   |-- warehouse.prisma
|   |-- stock-ledger.prisma
|-- sales/
|   |-- quotation.prisma
|   |-- order.prisma
|   |-- order-item.prisma
|   |-- invoice.prisma
|   |-- invoice-item.prisma
|-- purchase/
|   |-- purchase.prisma
|   |-- purchase-item.prisma
|-- accounting/
|   |-- ledger.prisma
|   |-- journal-entry.prisma
|   |-- journal-line.prisma
|   |-- payment.prisma
|-- reports/
|   |-- report-view.prisma
|-- settings/
|   |-- bill-format.prisma
|-- audit/
|   |-- audit-log.prisma
```

## High-Level Wireframe

```txt
                         +----------------+
                         |      User      |
                         +----------------+
                                  |
                                  | many memberships
                                  v
+----------------+       +----------------+       +----------------+
|    Session     |       |   FirmMember   |       |      Firm      |
+----------------+       +----------------+       +----------------+
                                  |                         |
                                  | roles/permissions       | tenant owns
                                  v                         v
                         +----------------+       +-------------------------+
                         |      RBAC      |       | Operational Documents   |
                         +----------------+       | Catalog, Inventory, CRM |
                                                  | Sales, Purchase, Ledger |
                                                  +-------------------------+
```

Every operational table is attached to a firm directly or indirectly. Application queries should always include firm context to protect tenant boundaries.

## Authentication

### `User`

Stores the global login identity. A user can create firms, join many firms, and have multiple sessions.

Important fields:

- `email`, `phone`: unique login/contact identifiers.
- `passwordHash`: credential hash when password login is enabled.
- `status`: active, invited, suspended, or deleted.
- `emailVerified`, `phoneVerified`, `lastLoginAt`: account lifecycle fields.

### `Session`

Stores login sessions using a hashed token.

Important fields:

- `userId`: owner of the session.
- `tokenHash`: unique token hash, never store raw tokens.
- `expiresAt`, `revokedAt`, `lastUsedAt`: session validity and activity.
- `userAgent`, `ipAddress`: useful for security review.

## Organization And Tenancy

```txt
+--------+       +------------+       +------+
|  User  | ----< | FirmMember | >---- | Firm |
+--------+       +------------+       +------+
                       |
                       | creates/invited by
                       v
                +----------------+
                | FirmInvitation |
                +----------------+

+------+       +---------+
| Firm | ----< | Address |
+------+       +---------+
```

### `Firm`

Represents one business account or tenant. A firm owns products, parties, warehouses, sales, purchases, accounts, reports, and settings.

Important fields:

- `name`, `legalName`, `slug`: display and routing identity.
- `registrationNo`, `taxId`: statutory identifiers.
- `currencyCode`, `timezone`: firm-local financial defaults.
- `valuation`: inventory valuation method, such as FIFO or weighted average.
- `createdById`: user who created the firm.

### `FirmMember`

Joins a user to a firm and acts as the firm-specific actor for permissions and document creation.

Important fields:

- `firmId`, `userId`: unique together.
- `title`: employee role label shown in the UI.
- `status`, `joinedAt`: membership lifecycle.

### `FirmInvitation`

Tracks pending invites to join a firm.

Important fields:

- `email`: invited email.
- `tokenHash`: invitation token hash.
- `expiresAt`, `acceptedAt`: invite lifecycle.
- `createdById`: member who sent the invite.

### `Address`

Stores firm, party, and warehouse addresses.

Important fields:

- `firmId`: tenant owner.
- `partyId`: optional party address owner.
- `isBilling`, `isShipping`: billing/shipping purpose flags.
- `line1`, `line2`, `city`, `state`, `postalCode`, `countryCode`: physical address details.

## RBAC

```txt
+------------+       +------------+       +------+
| FirmMember | ----< | MemberRole | >---- | Role |
+------------+       +------------+       +------+
       |                                      |
       | direct overrides                     | role grants
       v                                      v
+------------------+                 +----------------+
| MemberPermission |                 | RolePermission |
+------------------+                 +----------------+
       |                                      |
       +----------------> Permission <--------+
```

### `Role`

Groups permissions for a firm.

Important fields:

- `firmId`: tenant owner.
- `name`: unique per firm.
- `isSystem`: marks seed/system roles that should be protected.

### `Permission`

Defines allowed actions over a resource.

Important fields:

- `resource`: logical area, such as `sales.invoice` or `inventory.stock`.
- `action`: create, read, update, delete, approve, export, or manage.
- `firmId`: permissions can be customized per tenant.

### `RolePermission`

Join table between roles and permissions.

### `MemberRole`

Join table between members and roles.

### `MemberPermission`

Direct member-level permission override.

Important fields:

- `granted`: `true` grants access, `false` can be used as an explicit denial.

## CRM

```txt
+------+       +-------+       +--------------+
| Firm | ----< | Party | ----< | PartyContact |
+------+       +-------+       +--------------+
                   |
                   +----< Address
```

### `Party`

Represents buyers, sellers, or parties that are both.

Important fields:

- `type`: buyer, seller, or both.
- `displayName`, `legalName`: customer/vendor identity.
- `email`, `phone`, `taxId`: contact and statutory data.
- `openingBalance`, `creditLimit`: finance controls.
- `payableAccountId`, `receivableAccountId`: accounting links.

### `PartyContact`

Stores people inside a buyer or seller organization.

Important fields:

- `partyId`: owning party.
- `name`, `email`, `phone`, `title`.
- `isPrimary`: preferred contact.

## Catalog And Tax

```txt
             +-----------------+
             | ProductCategory |
             +-----------------+
                      |
                      v
+------+       +---------+       +---------------+
| Unit | ----< | Product | ----< | ProductVariant|
+------+       +---------+       +---------------+
                  |
                  v
              +---------+
              | TaxRate |
              +---------+
```

### `ProductCategory`

Hierarchical product grouping.

Important fields:

- `parentId`: supports category trees.
- `slug`: unique per firm.
- `name`, `description`.

### `Unit`

Defines measurement units like pieces, kg, liters, boxes.

Important fields:

- `code`: unique per firm.
- `precision`: decimal precision for quantities.

### `TaxRate`

Stores sales and purchase tax rules.

Important fields:

- `type`: sales, purchase, or both.
- `rate`: tax percentage.
- `taxAccountId`: account used when posting tax entries.
- `startsOn`, `endsOn`: date validity.

### `Product`

Main sellable or purchasable item.

Important fields:

- `sku`: unique per firm.
- `type`: stocked, non-stocked, service, or bundle.
- `trackLots`: enables lot/batch tracking.
- `allowNegativeStock`: stock policy.
- `reorderLevel`, `reorderQuantity`: replenishment planning.
- `defaultCost`, `defaultPrice`: pricing defaults.
- `inventoryAccountId`, `incomeAccountId`, `expenseAccountId`: accounting integration.

### `ProductVariant`

Variation of a product, such as color, size, or packaging.

Important fields:

- `sku`: variant SKU.
- `attributes`: JSON for flexible variant attributes.
- `barcode`: optional scan code.

## Inventory

```txt
+-----------+       +-------------------+
| Warehouse | ----< | InventoryLocation |
+-----------+       +-------------------+
      |                       |
      v                       v
   +----------+       +---------------+
   | StockLot | ----< | StockMovement |
   +----------+       +---------------+
        ^                    ^
        |                    |
     Product ------------ ProductVariant
```

### `Warehouse`

Physical or logical stock storage.

Important fields:

- `code`: unique per firm.
- `addressId`: optional address for the warehouse.
- `isActive`: hides closed warehouses from normal workflows.

### `InventoryLocation`

Sub-location inside a warehouse, such as shelf, bin, rack, or room.

Important fields:

- `warehouseId`: owning warehouse.
- `code`: unique inside the warehouse.
- `isActive`.

### `StockLot`

Current quantity and cost for a product lot in a warehouse/location.

Important fields:

- `productId`, `variantId`: item being stored.
- `warehouseId`, `locationId`: where it is stored.
- `lotNumber`, `expiresOn`: batch tracking.
- `quantityOnHand`, `unitCost`: current lot balance.

### `StockMovement`

Inventory ledger. Each stock-changing event is recorded here.

Important fields:

- `type`: purchase receipt, sale issue, adjustment, transfer, return, opening balance.
- `quantity`: positive or negative movement quantity depending on type.
- `unitCost`, `totalCost`: valuation data.
- `referenceType`, `referenceId`: document that caused the movement.
- `occurredAt`: movement date.

## Sales

```txt
Quotation flow:

+-------+       +----------------+       +--------------------+
| Party | ----< | SalesQuotation | ----< | SalesQuotationItem |
+-------+       +----------------+       +--------------------+
                       |
                       | convert to bill
                       v
                +--------------+
                | SalesInvoice |
                +--------------+

Sales order/invoice flow:

+-------+       +------------+       +----------------+
| Party | ----< | SalesOrder | ----< | SalesOrderItem |
+-------+       +------------+       +----------------+
                    |
                    v
             +--------------+       +------------------+
             | SalesInvoice | ----< | SalesInvoiceItem |
             +--------------+       +------------------+
```

### `SalesQuotation`

Offer sent to a buyer before billing. It can be converted into a sales invoice.

Important fields:

- `quotationNo`: unique per firm.
- `status`: draft, sent, accepted, rejected, expired, cancelled, void.
- `validUntil`: quotation expiry.
- `subtotal`, `taxTotal`, `discountTotal`, `shippingTotal`, `grandTotal`: calculated totals.
- `convertedAt`: set when registered as an invoice/bill.

### `SalesQuotationItem`

Line items in a quotation.

Important fields:

- `productId`, `variantId`: quoted product.
- `quantity`, `unitPrice`.
- `discount`, `taxAmount`, `lineTotal`.

### `SalesOrder`

Confirmed sales order before invoicing.

Important fields:

- `orderNo`: unique per firm.
- `status`: draft, approved, fulfilled, cancelled, and related states.
- `expectedDate`: expected delivery or fulfillment date.
- Totals mirror invoice totals for fast list/report views.

### `SalesOrderItem`

Line items in a sales order.

### `SalesInvoice`

Customer-facing bill/invoice.

Important fields:

- `quotationId`: optional link to the quotation that created it.
- `salesOrderId`: optional link to a sales order.
- `journalEntryId`: accounting posting link.
- `invoiceNo`: unique per firm.
- `status`: issued, partially paid, paid, overdue, cancelled, void.
- `balanceDue`: unpaid balance.

### `SalesInvoiceItem`

Line items in a sales invoice.

Important fields:

- `productId`, `variantId`, `taxRateId`.
- `quantity`, `unitPrice`, `discount`, `taxAmount`, `lineTotal`.

## Purchase

```txt
+-------+       +---------------+       +-------------------+
| Party | ----< | PurchaseOrder | ----< | PurchaseOrderItem |
+-------+       +---------------+       +-------------------+
                    |
                    v
              +--------------+       +------------------+
              | PurchaseBill | ----< | PurchaseBillItem |
              +--------------+       +------------------+
```

### `PurchaseOrder`

Order placed with a seller/vendor.

Important fields:

- `orderNo`: unique per firm.
- `status`: draft, approved, fulfilled, cancelled, and related states.
- `expectedDate`.
- `subtotal`, `taxTotal`, `discountTotal`, `grandTotal`.

### `PurchaseOrderItem`

Line items requested from a seller/vendor.

Important fields:

- `productId`, `variantId`.
- `quantity`, `unitCost`, `discount`, `lineTotal`.

### `PurchaseBill`

Vendor bill payable by the firm.

Important fields:

- `billNo`: internal bill number, unique per firm.
- `supplierBillNo`: vendor's original bill number.
- `purchaseOrderId`: optional source order.
- `journalEntryId`: accounting posting link.
- `balanceDue`: unpaid amount.

### `PurchaseBillItem`

Line items in a vendor bill.

Important fields:

- `productId`, `variantId`, `taxRateId`.
- `quantity`, `unitCost`, `discount`, `taxAmount`, `lineTotal`.

## Discounts

```txt
                         +----------+
                         | Discount |
                         +----------+
                              |
        +---------------------+----------------------+
        |                     |                      |
        v                     v                      v
 SalesQuotation        SalesInvoice           PurchaseBill
 SalesQuotationItem    SalesInvoiceItem       PurchaseBillItem
        |
        v
 Product / ProductVariant
```

### `Discount`

Central list of discounts given or received. This supports future reports such as "discounts given on product X", "discounts given to buyer Y", or "discounts received from vendor Z".

Important fields:

- `direction`: `GIVEN` for sales/quotation discounts, `RECEIVED` for purchase discounts.
- `scope`: document-level or item-level.
- `valueType`: percentage or fixed amount.
- `value`: original entered value, such as `10` for 10 percent.
- `amount`: computed money value.
- `productId`, `variantId`: optional product reference for item-specific analysis.
- `salesQuotationId`, `salesQuotationItemId`: quote discount links.
- `salesInvoiceId`, `salesInvoiceItemId`: sales bill discount links.
- `purchaseBillId`, `purchaseBillItemId`: purchase bill discount links.

## Accounting

```txt
+------+       +-------------+       +-------------+
| Firm | ----< | FiscalYear  | ----< | JournalEntry|
+------+       +-------------+       +-------------+
                                           |
                                           v
+---------+       +-------------+       +-------------+
| Account | ----< | JournalLine | >---- |    Party    |
+---------+       +-------------+       +-------------+

+---------+       +---------+       +-------------------+
| Account | ----< | Payment | ----< | PaymentAllocation |
+---------+       +---------+       +-------------------+
                                      |               |
                                      v               v
                                SalesInvoice    PurchaseBill
```

### `FiscalYear`

Financial year boundary for accounting and reporting.

Important fields:

- `startsOn`, `endsOn`: accounting period range.
- `isClosed`, `closedAt`: period lock status.

### `Account`

Chart of accounts.

Important fields:

- `code`: unique per firm.
- `type`: asset, liability, equity, income, or expense.
- `normalBalance`: debit or credit.
- `parentId`: supports account hierarchy.
- `isSystem`: protects generated accounts.

### `JournalEntry`

Accounting transaction header.

Important fields:

- `entryNo`: unique per firm.
- `status`: draft, posted, or void.
- `entryDate`: accounting date.
- `sourceType`, `sourceId`: originating document.
- `postedAt`, `voidedAt`: lifecycle timestamps.

### `JournalLine`

Debit/credit rows in a journal entry.

Important fields:

- `accountId`: ledger account.
- `partyId`: optional buyer/seller connection.
- `debit`, `credit`: monetary values.

### `Payment`

Money received from buyers or paid to sellers.

Important fields:

- `direction`: money in or out.
- `method`: cash, bank transfer, card, cheque, UPI, wallet, other.
- `status`: pending, cleared, failed, cancelled.
- `paymentNo`: unique per firm.
- `accountId`: cash/bank account used.
- `journalEntryId`: accounting posting link.

### `PaymentAllocation`

Allocates a payment to one or more sales invoices or purchase bills.

Important fields:

- `paymentId`: source payment.
- `salesInvoiceId`: invoice being paid, when receiving money.
- `purchaseBillId`: bill being paid, when paying vendor.
- `amount`: amount allocated.

## Bill Formats And Reports

```txt
+------+       +------------+
| Firm | ----< | BillFormat |
+------+       +------------+

+------+       +------------+
| Firm | ----< | ReportView |
+------+       +------------+
```

### `BillFormat`

Editable print configuration for quotations, sales invoices, and purchase bills.

Important fields:

- `type`: sales quotation, sales invoice, or purchase bill.
- `name`: format name.
- `isDefault`: default format flag.
- `title`, `subTitle`: printable headings.
- `termsConditions`: terms printed on documents.
- `footerNote`, `signatureLabel`, `logoUrl`, `accentColor`.
- `customFields`: JSON for firm-specific fields.
- `printSettings`: JSON for layout/page settings.

### `ReportView`

Saved report configuration.

Important fields:

- `type`: inventory, sales, purchases, accounts, tax, or audit.
- `filters`: saved report filters.
- `columns`: selected/ordered columns.
- `isShared`: visible to other firm members.

## Audit

```txt
+------+       +----------+       +------+
| Firm | ----< | AuditLog | >---- | User |
+------+       +----------+       +------+
```

### `AuditLog`

Append-style history of important actions.

Important fields:

- `actorUserId`: user who performed the action.
- `action`: event name, such as `invoice.created`.
- `entityType`, `entityId`: affected record.
- `metadata`: JSON details.
- `ipAddress`, `userAgent`: request context.

## Common Business Flows

### 1. User Creates A Firm

```txt
User
  |
  +-- creates Firm
        |
        +-- creates FirmMember for owner
        |
        +-- assigns owner Role and Permissions
```

### 2. Firm Sends A Quotation And Converts It To Bill

```txt
Party(BUYER)
  |
  +-- SalesQuotation
        |
        +-- SalesQuotationItem
        |
        +-- Discount records, optional
        |
        +-- accepted by buyer
        |
        v
      SalesInvoice
        |
        +-- SalesInvoiceItem
        +-- JournalEntry, when posted
        +-- StockMovement, when inventory is issued
```

### 3. Firm Purchases Stock

```txt
Party(SELLER)
  |
  +-- PurchaseOrder
        |
        +-- PurchaseOrderItem
        |
        v
      PurchaseBill
        |
        +-- PurchaseBillItem
        +-- Discount records, optional
        +-- JournalEntry, when posted
        +-- StockMovement PURCHASE_RECEIPT
```

### 4. Payment Is Received Or Paid

```txt
Payment
  |
  +-- PaymentAllocation
        |
        +-- SalesInvoice, for money received
        |
        +-- PurchaseBill, for money paid
  |
  +-- JournalEntry
```

## Development Commands

Run these from `packages/database`.

```sh
bun run format
bun run generate
bun run db:migrate:dev
bun run studio
```

`bun run format` and `bun run generate` both load the multi-file Prisma schema from the `prisma` folder.
