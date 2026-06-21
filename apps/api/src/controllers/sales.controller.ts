import type { RequestHandler } from "express";
import { Prisma, prisma } from "@repo/database";
import { cache } from "../services/cache.service";
import { ensureAuthUser, requireFirmMember, requireFirmOwner } from "../services/firmAccess.service";
import { BadRequestError, ConflictError, NotFoundError } from "../utils/apiError";

const CACHE_TTL_SECONDS = 60;

type CachedPage<T> = {
  data: T;
  meta: ReturnType<typeof paginationMeta>;
};

type QuotationItemInput = {
  productId: string;
  variantId?: string | null;
  taxRateId?: string | null;
  description?: string | null;
  quantity: string | number;
  unitPrice: string | number;
  discount?: string | number;
};

type OrderItemInput = {
  productId: string;
  variantId?: string | null;
  description?: string | null;
  quantity: string | number;
  unitPrice: string | number;
  discount?: string | number;
};

type InvoiceItemInput = QuotationItemInput;

const quotationSelect = {
  id: true,
  firmId: true,
  partyId: true,
  quotationNo: true,
  status: true,
  quotationDate: true,
  validUntil: true,
  subtotal: true,
  taxTotal: true,
  discountTotal: true,
  shippingTotal: true,
  grandTotal: true,
  terms: true,
  notes: true,
  convertedAt: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  party: { select: { id: true, displayName: true, email: true, phone: true, taxId: true } },
  createdBy: { select: { id: true, user: { select: { id: true, name: true, email: true } } } },
};

const quotationItemSelect = {
  id: true,
  salesQuotationId: true,
  productId: true,
  variantId: true,
  taxRateId: true,
  description: true,
  quantity: true,
  unitPrice: true,
  discount: true,
  taxAmount: true,
  lineTotal: true,
  product: { select: { id: true, sku: true, name: true } },
  variant: { select: { id: true, sku: true, name: true } },
  taxRate: { select: { id: true, name: true, rate: true, type: true } },
};

const orderSelect = {
  id: true,
  firmId: true,
  partyId: true,
  orderNo: true,
  status: true,
  orderDate: true,
  expectedDate: true,
  subtotal: true,
  taxTotal: true,
  discountTotal: true,
  grandTotal: true,
  notes: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  party: { select: { id: true, displayName: true, email: true, phone: true, taxId: true } },
  createdBy: { select: { id: true, user: { select: { id: true, name: true, email: true } } } },
};

const orderItemSelect = {
  id: true,
  salesOrderId: true,
  productId: true,
  variantId: true,
  description: true,
  quantity: true,
  unitPrice: true,
  discount: true,
  lineTotal: true,
  product: { select: { id: true, sku: true, name: true } },
  variant: { select: { id: true, sku: true, name: true } },
};

const invoiceSelect = {
  id: true,
  firmId: true,
  partyId: true,
  quotationId: true,
  salesOrderId: true,
  invoiceNo: true,
  status: true,
  invoiceDate: true,
  dueDate: true,
  subtotal: true,
  taxTotal: true,
  discountTotal: true,
  shippingTotal: true,
  grandTotal: true,
  balanceDue: true,
  notes: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  party: { select: { id: true, displayName: true, email: true, phone: true, taxId: true } },
  quotation: { select: { id: true, quotationNo: true } },
  salesOrder: { select: { id: true, orderNo: true } },
  createdBy: { select: { id: true, user: { select: { id: true, name: true, email: true } } } },
};

const invoiceItemSelect = {
  id: true,
  salesInvoiceId: true,
  productId: true,
  variantId: true,
  taxRateId: true,
  description: true,
  quantity: true,
  unitPrice: true,
  discount: true,
  taxAmount: true,
  lineTotal: true,
  product: { select: { id: true, sku: true, name: true } },
  variant: { select: { id: true, sku: true, name: true } },
  taxRate: { select: { id: true, name: true, rate: true, type: true } },
};

const salesCachePrefix = (firmId: string) => `firm:${firmId}:sales:`;

const getPagination = (req: Parameters<RequestHandler>[0]) => {
  const page = Number(req.query.page ?? 1);
  const limit = Number(req.query.limit ?? 20);

  return {
    page,
    limit,
    skip: (page - 1) * limit,
  };
};

const paginationMeta = (page: number, limit: number, total: number) => ({
  page,
  limit,
  total,
  pages: Math.ceil(total / limit),
});

const mapPrismaError = (error: unknown, conflictMessage: string): never => {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      throw new ConflictError(conflictMessage);
    }

    if (error.code === "P2025") {
      throw new NotFoundError("Resource not found");
    }
  }

  throw error;
};

const invalidateSalesCache = async (firmId: string) => {
  await cache.delByPrefix(salesCachePrefix(firmId));
  await cache.delByPrefix(`firm:${firmId}:accounting:`);
};

const nextDocumentNo = async (
  tx: Prisma.TransactionClient,
  firmId: string,
  kind: "quotation" | "order" | "invoice"
) => {
  const prefix = kind === "quotation" ? "QT" : kind === "order" ? "SO" : "SI";
  const count =
    kind === "quotation"
      ? await tx.salesQuotation.count({ where: { firmId } })
      : kind === "order"
        ? await tx.salesOrder.count({ where: { firmId } })
        : await tx.salesInvoice.count({ where: { firmId } });

  return `${prefix}-${String(count + 1).padStart(6, "0")}`;
};

const ensureSalesParty = async (firmId: string, partyId: string) => {
  const party = await prisma.party.findFirst({
    where: {
      id: partyId,
      firmId,
      status: "ACTIVE",
      type: { in: ["BUYER", "BOTH"] },
    },
    select: { id: true },
  });

  if (!party) {
    throw new BadRequestError("Buyer does not belong to this firm or is inactive");
  }
};

const ensureProductTarget = async (
  tx: Prisma.TransactionClient,
  firmId: string,
  productId: string,
  variantId?: string | null,
  taxRateId?: string | null
) => {
  const product = await tx.product.findFirst({
    where: { id: productId, firmId, status: { not: "INACTIVE" } },
    select: { id: true },
  });

  if (!product) {
    throw new BadRequestError("Product does not belong to this firm or is inactive");
  }

  if (variantId) {
    const variant = await tx.productVariant.findFirst({
      where: { id: variantId, productId, firmId, isActive: true },
      select: { id: true },
    });

    if (!variant) {
      throw new BadRequestError("Variant does not belong to this product");
    }
  }

  if (taxRateId) {
    const taxRate = await tx.taxRate.findFirst({
      where: { id: taxRateId, firmId, isActive: true },
      select: { id: true },
    });

    if (!taxRate) {
      throw new BadRequestError("Tax rate does not belong to this firm");
    }
  }
};

const roundMoney = (value: number) => Math.round(value * 10000) / 10000;

const taxAmountFor = async (
  tx: Prisma.TransactionClient,
  firmId: string,
  taxRateId: string | null | undefined,
  taxableAmount: number
) => {
  if (!taxRateId || taxableAmount <= 0) {
    return 0;
  }

  const taxRate = await tx.taxRate.findFirst({
    where: { id: taxRateId, firmId, isActive: true },
    select: { rate: true },
  });

  if (!taxRate) {
    throw new BadRequestError("Tax rate does not belong to this firm");
  }

  return roundMoney((taxableAmount * Number(taxRate.rate)) / 100);
};

const quotationItemData = async (
  tx: Prisma.TransactionClient,
  firmId: string,
  item: QuotationItemInput
) => {
  const quantity = Number(item.quantity);
  const unitPrice = Number(item.unitPrice);
  const discount = Number(item.discount ?? 0);
  const taxableAmount = quantity * unitPrice - discount;
  const taxAmount = await taxAmountFor(tx, firmId, item.taxRateId, taxableAmount);
  const lineTotal = quantity * unitPrice - discount + taxAmount;

  if (lineTotal < 0) {
    throw new BadRequestError("Quotation item line total cannot be negative");
  }

  return {
    productId: item.productId,
    variantId: item.variantId,
    taxRateId: item.taxRateId,
    description: item.description,
    quantity,
    unitPrice,
    discount,
    taxAmount,
    lineTotal,
  };
};

const orderItemData = (item: OrderItemInput) => {
  const quantity = Number(item.quantity);
  const unitPrice = Number(item.unitPrice);
  const discount = Number(item.discount ?? 0);
  const lineTotal = quantity * unitPrice - discount;

  if (lineTotal < 0) {
    throw new BadRequestError("Order item line total cannot be negative");
  }

  return {
    productId: item.productId,
    variantId: item.variantId,
    description: item.description,
    quantity,
    unitPrice,
    discount,
    lineTotal,
  };
};

const invoiceItemData = (
  tx: Prisma.TransactionClient,
  firmId: string,
  item: InvoiceItemInput
) => quotationItemData(tx, firmId, item);

const recalculateQuotation = async (tx: Prisma.TransactionClient, quotationId: string) => {
  const quotation = await tx.salesQuotation.findUnique({
    where: { id: quotationId },
    select: { shippingTotal: true },
  });

  if (!quotation) {
    throw new NotFoundError("Quotation not found");
  }

  const items = await tx.salesQuotationItem.findMany({
    where: { salesQuotationId: quotationId },
    select: { quantity: true, unitPrice: true, discount: true, taxAmount: true },
  });
  const subtotal = items.reduce(
    (total, item) => total + Number(item.quantity) * Number(item.unitPrice),
    0
  );
  const discountTotal = items.reduce((total, item) => total + Number(item.discount), 0);
  const taxTotal = items.reduce((total, item) => total + Number(item.taxAmount), 0);
  const shippingTotal = Number(quotation.shippingTotal);
  const grandTotal = subtotal - discountTotal + taxTotal + shippingTotal;

  return tx.salesQuotation.update({
    where: { id: quotationId },
    data: { subtotal, discountTotal, taxTotal, grandTotal },
    select: quotationSelect,
  });
};

const recalculateOrder = async (tx: Prisma.TransactionClient, orderId: string) => {
  const items = await tx.salesOrderItem.findMany({
    where: { salesOrderId: orderId },
    select: { quantity: true, unitPrice: true, discount: true },
  });
  const subtotal = items.reduce(
    (total, item) => total + Number(item.quantity) * Number(item.unitPrice),
    0
  );
  const discountTotal = items.reduce((total, item) => total + Number(item.discount), 0);
  const taxTotal = 0;
  const grandTotal = subtotal - discountTotal + taxTotal;

  return tx.salesOrder.update({
    where: { id: orderId },
    data: { subtotal, discountTotal, taxTotal, grandTotal },
    select: orderSelect,
  });
};

const recalculateInvoice = async (tx: Prisma.TransactionClient, invoiceId: string) => {
  const invoice = await tx.salesInvoice.findUnique({
    where: { id: invoiceId },
    select: { shippingTotal: true },
  });

  if (!invoice) {
    throw new NotFoundError("Invoice not found");
  }

  const [items, allocations] = await Promise.all([
    tx.salesInvoiceItem.findMany({
      where: { salesInvoiceId: invoiceId },
      select: { quantity: true, unitPrice: true, discount: true, taxAmount: true },
    }),
    tx.paymentAllocation.findMany({
      where: { salesInvoiceId: invoiceId },
      select: { amount: true },
    }),
  ]);
  const subtotal = items.reduce(
    (total, item) => total + Number(item.quantity) * Number(item.unitPrice),
    0
  );
  const discountTotal = items.reduce((total, item) => total + Number(item.discount), 0);
  const taxTotal = items.reduce((total, item) => total + Number(item.taxAmount), 0);
  const shippingTotal = Number(invoice.shippingTotal);
  const grandTotal = subtotal - discountTotal + taxTotal + shippingTotal;
  const paidTotal = allocations.reduce((total, allocation) => total + Number(allocation.amount), 0);
  const balanceDue = Math.max(grandTotal - paidTotal, 0);

  return tx.salesInvoice.update({
    where: { id: invoiceId },
    data: { subtotal, discountTotal, taxTotal, grandTotal, balanceDue },
    select: invoiceSelect,
  });
};

const ensureQuotationInFirm = async (firmId: string, quotationId: string) => {
  const quotation = await prisma.salesQuotation.findFirst({
    where: { id: quotationId, firmId },
    select: { id: true, firmId: true, status: true, convertedAt: true },
  });

  if (!quotation) {
    throw new NotFoundError("Quotation not found");
  }

  return quotation;
};

const ensureOrderInFirm = async (firmId: string, orderId: string) => {
  const order = await prisma.salesOrder.findFirst({
    where: { id: orderId, firmId },
    select: { id: true, firmId: true, status: true },
  });

  if (!order) {
    throw new NotFoundError("Sales order not found");
  }

  return order;
};

const ensureInvoiceInFirm = async (firmId: string, invoiceId: string) => {
  const invoice = await prisma.salesInvoice.findFirst({
    where: { id: invoiceId, firmId },
    select: { id: true, firmId: true, status: true, journalEntryId: true },
  });

  if (!invoice) {
    throw new NotFoundError("Sales invoice not found");
  }

  return invoice;
};

const ensureEditableDocument = (status: string) => {
  if (["CANCELLED", "VOID", "FULFILLED"].includes(status)) {
    throw new BadRequestError("Document can no longer be modified");
  }
};

const ensureEditableInvoice = (status: string) => {
  if (["ISSUED", "PARTIALLY_PAID", "PAID", "CANCELLED", "VOID"].includes(status)) {
    throw new BadRequestError("Invoice can no longer be modified");
  }
};

const assertStatusTransition = (
  current: string,
  next: string,
  transitions: Record<string, string[]>,
  label: string
) => {
  if (current === next) {
    throw new BadRequestError(`${label} is already ${next}`);
  }

  if (!transitions[current]?.includes(next)) {
    throw new BadRequestError(`Cannot transition ${label} from ${current} to ${next}`);
  }
};

const quotationTransitions: Record<string, string[]> = {
  DRAFT: ["SENT", "CANCELLED"],
  SENT: ["ACCEPTED", "REJECTED", "EXPIRED", "CANCELLED"],
  ACCEPTED: ["FULFILLED"],
};

const orderTransitions: Record<string, string[]> = {
  DRAFT: ["APPROVED", "CANCELLED"],
  PENDING: ["APPROVED", "CANCELLED"],
  APPROVED: ["PARTIALLY_FULFILLED", "FULFILLED", "CANCELLED"],
  PARTIALLY_FULFILLED: ["FULFILLED", "CANCELLED"],
};

const invoiceTransitions: Record<string, string[]> = {
  DRAFT: ["ISSUED", "CANCELLED"],
  ISSUED: ["OVERDUE", "CANCELLED", "VOID"],
  OVERDUE: ["PARTIALLY_PAID", "PAID", "CANCELLED", "VOID"],
  PARTIALLY_PAID: ["PAID", "VOID"],
  PAID: ["VOID"],
};

export const createQuotation: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const member = await requireFirmOwner(req.params.firmId, user.id);
  await ensureSalesParty(req.params.firmId, req.body.partyId);

  try {
    const quotation = await prisma.$transaction(async (tx) => {
      const quotationNo = req.body.quotationNo ?? (await nextDocumentNo(tx, req.params.firmId, "quotation"));
      const created = await tx.salesQuotation.create({
        data: {
          firmId: req.params.firmId,
          partyId: req.body.partyId,
          quotationNo,
          quotationDate: req.body.quotationDate,
          validUntil: req.body.validUntil,
          shippingTotal: req.body.shippingTotal,
          terms: req.body.terms,
          notes: req.body.notes,
          createdById: member.id,
        },
        select: { id: true },
      });

      for (const item of req.body.items ?? []) {
        await ensureProductTarget(tx, req.params.firmId, item.productId, item.variantId, item.taxRateId);
        await tx.salesQuotationItem.create({
          data: {
            salesQuotationId: created.id,
            ...(await quotationItemData(tx, req.params.firmId, item)),
          },
        });
      }

      return recalculateQuotation(tx, created.id);
    });

    await invalidateSalesCache(req.params.firmId);

    res.status(201).json({ success: true, data: { quotation } });
  } catch (error) {
    mapPrismaError(error, "Quotation number already exists for this firm");
  }
};

export const listQuotations: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const { page, limit, skip } = getPagination(req);
  const status = req.query.status as string | undefined;
  const partyId = req.query.partyId as string | undefined;
  const cacheKey = `${salesCachePrefix(req.params.firmId)}quotations:list:page:${page}:limit:${limit}:status:${status ?? "all"}:party:${partyId ?? "all"}`;
  const cached = await cache.getJson<CachedPage<{ quotations: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  const where: Prisma.SalesQuotationWhereInput = {
    firmId: req.params.firmId,
    ...(status ? { status: status as Prisma.EnumDocumentStatusFilter<"SalesQuotation"> } : {}),
    ...(partyId ? { partyId } : {}),
  };
  const [quotations, total] = await prisma.$transaction([
    prisma.salesQuotation.findMany({
      where,
      select: quotationSelect,
      orderBy: { quotationDate: "desc" },
      skip,
      take: limit,
    }),
    prisma.salesQuotation.count({ where }),
  ]);
  const data = { quotations };
  const meta = paginationMeta(page, limit, total);

  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);

  res.json({ success: true, data, meta });
};

export const getQuotation: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const cacheKey = `${salesCachePrefix(req.params.firmId)}quotations:${req.params.quotationId}`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const quotation = await prisma.salesQuotation.findFirst({
    where: { id: req.params.quotationId, firmId: req.params.firmId },
    select: {
      ...quotationSelect,
      items: { select: quotationItemSelect, orderBy: { id: "asc" } },
      discounts: true,
    },
  });

  if (!quotation) {
    throw new NotFoundError("Quotation not found");
  }

  const data = { quotation };
  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const updateQuotation: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureQuotationInFirm(req.params.firmId, req.params.quotationId);
  ensureEditableDocument(existing.status);

  if (req.body.partyId) {
    await ensureSalesParty(req.params.firmId, req.body.partyId);
  }

  try {
    const quotation = await prisma.$transaction(async (tx) => {
      await tx.salesQuotation.update({
        where: { id: existing.id },
        data: {
          ...(req.body.partyId !== undefined ? { partyId: req.body.partyId } : {}),
          ...(req.body.quotationNo !== undefined ? { quotationNo: req.body.quotationNo } : {}),
          ...(req.body.quotationDate !== undefined ? { quotationDate: req.body.quotationDate } : {}),
          ...(req.body.validUntil !== undefined ? { validUntil: req.body.validUntil } : {}),
          ...(req.body.shippingTotal !== undefined ? { shippingTotal: req.body.shippingTotal } : {}),
          ...(req.body.terms !== undefined ? { terms: req.body.terms } : {}),
          ...(req.body.notes !== undefined ? { notes: req.body.notes } : {}),
        },
      });

      return recalculateQuotation(tx, existing.id);
    });

    await invalidateSalesCache(req.params.firmId);

    res.json({ success: true, data: { quotation } });
  } catch (error) {
    mapPrismaError(error, "Quotation number already exists for this firm");
  }
};

export const deleteQuotation: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureQuotationInFirm(req.params.firmId, req.params.quotationId);
  assertStatusTransition(existing.status, "CANCELLED", quotationTransitions, "quotation");

  const quotation = await prisma.salesQuotation.update({
    where: { id: existing.id },
    data: { status: "CANCELLED" },
    select: quotationSelect,
  });

  await invalidateSalesCache(req.params.firmId);

  res.json({ success: true, message: "Quotation cancelled", data: { quotation } });
};

export const updateQuotationStatus: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureQuotationInFirm(req.params.firmId, req.params.quotationId);
  assertStatusTransition(existing.status, req.body.status, quotationTransitions, "quotation");

  const quotation = await prisma.salesQuotation.update({
    where: { id: existing.id },
    data: { status: req.body.status },
    select: quotationSelect,
  });

  await invalidateSalesCache(req.params.firmId);

  res.json({ success: true, data: { quotation } });
};

export const sendQuotation: RequestHandler = async (req, res) => {
  req.body = { status: "SENT" };
  return updateQuotationStatus(req, res, () => undefined);
};

export const acceptQuotation: RequestHandler = async (req, res) => {
  req.body = { status: "ACCEPTED" };
  return updateQuotationStatus(req, res, () => undefined);
};

export const rejectQuotation: RequestHandler = async (req, res) => {
  req.body = { status: "REJECTED" };
  return updateQuotationStatus(req, res, () => undefined);
};

export const convertQuotationToInvoice: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const member = await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureQuotationInFirm(req.params.firmId, req.params.quotationId);

  if (existing.convertedAt) {
    throw new ConflictError("Quotation has already been converted");
  }

  const invoice = await prisma.$transaction(async (tx) => {
    const quotation = await tx.salesQuotation.findFirst({
      where: { id: existing.id, firmId: req.params.firmId },
      include: { items: true },
    });

    if (!quotation) {
      throw new NotFoundError("Quotation not found");
    }

    if (quotation.status !== "ACCEPTED") {
      throw new BadRequestError("Only accepted quotations can be converted to invoices");
    }

    if (quotation.validUntil && quotation.validUntil < new Date()) {
      throw new BadRequestError("Expired quotations cannot be converted to invoices");
    }

    if (quotation.items.length === 0) {
      throw new BadRequestError("Quotation must have at least one item before conversion");
    }

    const invoiceNo = req.body.invoiceNo ?? (await nextDocumentNo(tx, req.params.firmId, "invoice"));
    const created = await tx.salesInvoice.create({
      data: {
        firmId: req.params.firmId,
        partyId: quotation.partyId,
        quotationId: quotation.id,
        invoiceNo,
        invoiceDate: req.body.invoiceDate,
        dueDate: req.body.dueDate,
        subtotal: quotation.subtotal,
        taxTotal: quotation.taxTotal,
        discountTotal: quotation.discountTotal,
        shippingTotal: quotation.shippingTotal,
        grandTotal: quotation.grandTotal,
        balanceDue: quotation.grandTotal,
        notes: req.body.notes ?? quotation.notes,
        createdById: member.id,
      },
      select: { id: true },
    });

    for (const item of quotation.items) {
      await tx.salesInvoiceItem.create({
        data: {
          salesInvoiceId: created.id,
          productId: item.productId,
          variantId: item.variantId,
          taxRateId: item.taxRateId,
          description: item.description,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          discount: item.discount,
          taxAmount: item.taxAmount,
          lineTotal: item.lineTotal,
        },
      });
    }

    await tx.salesQuotation.update({
      where: { id: quotation.id },
      data: { status: "FULFILLED", convertedAt: new Date() },
    });

    return tx.salesInvoice.findUniqueOrThrow({
      where: { id: created.id },
      select: invoiceSelect,
    });
  });

  await invalidateSalesCache(req.params.firmId);

  res.status(201).json({ success: true, data: { invoice } });
};

const printableQuotation = async (firmId: string, quotationId: string) => {
  const quotation = await prisma.salesQuotation.findFirst({
    where: { id: quotationId, firmId },
    select: {
      ...quotationSelect,
      items: { select: quotationItemSelect, orderBy: { id: "asc" } },
      firm: { select: { id: true, name: true, legalName: true, taxId: true } },
    },
  });

  if (!quotation) {
    throw new NotFoundError("Quotation not found");
  }

  const billFormat = await prisma.billFormat.findFirst({
    where: { firmId, type: "SALES_QUOTATION", isDefault: true },
    orderBy: { createdAt: "desc" },
  });

  return { quotation, billFormat };
};

export const printQuotation: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const printable = await printableQuotation(req.params.firmId, req.params.quotationId);

  res.json({ success: true, data: printable });
};

export const quotationPdf: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const printable = await printableQuotation(req.params.firmId, req.params.quotationId);

  res.json({
    success: true,
    message: "PDF renderer is not configured yet",
    data: { ...printable, pdf: null },
  });
};

export const addQuotationItem: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureQuotationInFirm(req.params.firmId, req.params.quotationId);
  ensureEditableDocument(existing.status);

  const quotation = await prisma.$transaction(async (tx) => {
    await ensureProductTarget(tx, req.params.firmId, req.body.productId, req.body.variantId, req.body.taxRateId);
    await tx.salesQuotationItem.create({
      data: {
        salesQuotationId: existing.id,
        ...(await quotationItemData(tx, req.params.firmId, req.body)),
      },
    });
    return recalculateQuotation(tx, existing.id);
  });

  await invalidateSalesCache(req.params.firmId);

  res.status(201).json({ success: true, data: { quotation } });
};

export const updateQuotationItem: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureQuotationInFirm(req.params.firmId, req.params.quotationId);
  ensureEditableDocument(existing.status);

  const quotation = await prisma.$transaction(async (tx) => {
    const item = await tx.salesQuotationItem.findFirst({
      where: { id: req.params.itemId, salesQuotationId: existing.id },
    });

    if (!item) {
      throw new NotFoundError("Quotation item not found");
    }

    const nextItem = { ...item, ...req.body };
    await ensureProductTarget(
      tx,
      req.params.firmId,
      nextItem.productId,
      nextItem.variantId,
      nextItem.taxRateId
    );
    await tx.salesQuotationItem.update({
      where: { id: item.id },
      data: await quotationItemData(tx, req.params.firmId, nextItem),
    });
    return recalculateQuotation(tx, existing.id);
  });

  await invalidateSalesCache(req.params.firmId);

  res.json({ success: true, data: { quotation } });
};

export const deleteQuotationItem: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureQuotationInFirm(req.params.firmId, req.params.quotationId);
  ensureEditableDocument(existing.status);

  const quotation = await prisma.$transaction(async (tx) => {
    const item = await tx.salesQuotationItem.findFirst({
      where: { id: req.params.itemId, salesQuotationId: existing.id },
      select: { id: true },
    });

    if (!item) {
      throw new NotFoundError("Quotation item not found");
    }

    await tx.salesQuotationItem.delete({ where: { id: item.id } });
    return recalculateQuotation(tx, existing.id);
  });

  await invalidateSalesCache(req.params.firmId);

  res.json({ success: true, message: "Quotation item deleted", data: { quotation } });
};

export const replaceQuotationItems: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureQuotationInFirm(req.params.firmId, req.params.quotationId);
  ensureEditableDocument(existing.status);

  const quotation = await prisma.$transaction(async (tx) => {
    await tx.salesQuotationItem.deleteMany({ where: { salesQuotationId: existing.id } });

    for (const item of req.body.items) {
      await ensureProductTarget(tx, req.params.firmId, item.productId, item.variantId, item.taxRateId);
      await tx.salesQuotationItem.create({
        data: {
          salesQuotationId: existing.id,
          ...(await quotationItemData(tx, req.params.firmId, item)),
        },
      });
    }

    return recalculateQuotation(tx, existing.id);
  });

  await invalidateSalesCache(req.params.firmId);

  res.json({ success: true, data: { quotation } });
};

export const createOrder: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const member = await requireFirmOwner(req.params.firmId, user.id);
  await ensureSalesParty(req.params.firmId, req.body.partyId);

  try {
    const order = await prisma.$transaction(async (tx) => {
      const orderNo = req.body.orderNo ?? (await nextDocumentNo(tx, req.params.firmId, "order"));
      const created = await tx.salesOrder.create({
        data: {
          firmId: req.params.firmId,
          partyId: req.body.partyId,
          orderNo,
          orderDate: req.body.orderDate,
          expectedDate: req.body.expectedDate,
          notes: req.body.notes,
          createdById: member.id,
        },
        select: { id: true },
      });

      for (const item of req.body.items ?? []) {
        await ensureProductTarget(tx, req.params.firmId, item.productId, item.variantId);
        await tx.salesOrderItem.create({
          data: { salesOrderId: created.id, ...orderItemData(item) },
        });
      }

      return recalculateOrder(tx, created.id);
    });

    await invalidateSalesCache(req.params.firmId);

    res.status(201).json({ success: true, data: { order } });
  } catch (error) {
    mapPrismaError(error, "Sales order number already exists for this firm");
  }
};

export const listOrders: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const { page, limit, skip } = getPagination(req);
  const status = req.query.status as string | undefined;
  const partyId = req.query.partyId as string | undefined;
  const cacheKey = `${salesCachePrefix(req.params.firmId)}orders:list:page:${page}:limit:${limit}:status:${status ?? "all"}:party:${partyId ?? "all"}`;
  const cached = await cache.getJson<CachedPage<{ orders: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  const where: Prisma.SalesOrderWhereInput = {
    firmId: req.params.firmId,
    ...(status ? { status: status as Prisma.EnumDocumentStatusFilter<"SalesOrder"> } : {}),
    ...(partyId ? { partyId } : {}),
  };
  const [orders, total] = await prisma.$transaction([
    prisma.salesOrder.findMany({
      where,
      select: orderSelect,
      orderBy: { orderDate: "desc" },
      skip,
      take: limit,
    }),
    prisma.salesOrder.count({ where }),
  ]);
  const data = { orders };
  const meta = paginationMeta(page, limit, total);

  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);

  res.json({ success: true, data, meta });
};

export const getOrder: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const cacheKey = `${salesCachePrefix(req.params.firmId)}orders:${req.params.orderId}`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const order = await prisma.salesOrder.findFirst({
    where: { id: req.params.orderId, firmId: req.params.firmId },
    select: {
      ...orderSelect,
      items: { select: orderItemSelect, orderBy: { id: "asc" } },
    },
  });

  if (!order) {
    throw new NotFoundError("Sales order not found");
  }

  const data = { order };
  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const updateOrder: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureOrderInFirm(req.params.firmId, req.params.orderId);
  ensureEditableDocument(existing.status);

  if (req.body.partyId) {
    await ensureSalesParty(req.params.firmId, req.body.partyId);
  }

  try {
    const order = await prisma.$transaction(async (tx) => {
      await tx.salesOrder.update({
        where: { id: existing.id },
        data: {
          ...(req.body.partyId !== undefined ? { partyId: req.body.partyId } : {}),
          ...(req.body.orderNo !== undefined ? { orderNo: req.body.orderNo } : {}),
          ...(req.body.orderDate !== undefined ? { orderDate: req.body.orderDate } : {}),
          ...(req.body.expectedDate !== undefined ? { expectedDate: req.body.expectedDate } : {}),
          ...(req.body.notes !== undefined ? { notes: req.body.notes } : {}),
        },
      });
      return recalculateOrder(tx, existing.id);
    });

    await invalidateSalesCache(req.params.firmId);

    res.json({ success: true, data: { order } });
  } catch (error) {
    mapPrismaError(error, "Sales order number already exists for this firm");
  }
};

export const deleteOrder: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureOrderInFirm(req.params.firmId, req.params.orderId);
  assertStatusTransition(existing.status, "CANCELLED", orderTransitions, "sales order");

  const order = await prisma.salesOrder.update({
    where: { id: existing.id },
    data: { status: "CANCELLED" },
    select: orderSelect,
  });

  await invalidateSalesCache(req.params.firmId);

  res.json({ success: true, message: "Sales order cancelled", data: { order } });
};

export const updateOrderStatus: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureOrderInFirm(req.params.firmId, req.params.orderId);
  assertStatusTransition(existing.status, req.body.status, orderTransitions, "sales order");

  const order = await prisma.salesOrder.update({
    where: { id: existing.id },
    data: { status: req.body.status },
    select: orderSelect,
  });

  await invalidateSalesCache(req.params.firmId);

  res.json({ success: true, data: { order } });
};

export const approveOrder: RequestHandler = async (req, res) => {
  req.body = { status: "APPROVED" };
  return updateOrderStatus(req, res, () => undefined);
};

export const convertOrderToInvoice: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const member = await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureOrderInFirm(req.params.firmId, req.params.orderId);

  if (existing.status !== "APPROVED") {
    throw new BadRequestError("Only approved sales orders can be converted to invoices");
  }

  const invoice = await prisma.$transaction(async (tx) => {
    const order = await tx.salesOrder.findFirst({
      where: { id: req.params.orderId, firmId: req.params.firmId },
      include: { items: true },
    });

    if (!order) {
      throw new NotFoundError("Sales order not found");
    }

    if (order.items.length === 0) {
      throw new BadRequestError("Sales order must have at least one item before conversion");
    }

    const invoiceNo = req.body.invoiceNo ?? (await nextDocumentNo(tx, req.params.firmId, "invoice"));
    const created = await tx.salesInvoice.create({
      data: {
        firmId: req.params.firmId,
        partyId: order.partyId,
        salesOrderId: order.id,
        invoiceNo,
        invoiceDate: req.body.invoiceDate,
        dueDate: req.body.dueDate,
        subtotal: order.subtotal,
        taxTotal: order.taxTotal,
        discountTotal: order.discountTotal,
        grandTotal: order.grandTotal,
        balanceDue: order.grandTotal,
        notes: req.body.notes ?? order.notes,
        createdById: member.id,
      },
      select: { id: true },
    });

    for (const item of order.items) {
      await tx.salesInvoiceItem.create({
        data: {
          salesInvoiceId: created.id,
          productId: item.productId,
          variantId: item.variantId,
          description: item.description,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          discount: item.discount,
          taxAmount: 0,
          lineTotal: item.lineTotal,
        },
      });
    }

    await tx.salesOrder.update({
      where: { id: order.id },
      data: { status: "FULFILLED" },
    });

    return tx.salesInvoice.findUniqueOrThrow({
      where: { id: created.id },
      select: invoiceSelect,
    });
  });

  await invalidateSalesCache(req.params.firmId);

  res.status(201).json({ success: true, data: { invoice } });
};

export const addOrderItem: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureOrderInFirm(req.params.firmId, req.params.orderId);
  ensureEditableDocument(existing.status);

  const order = await prisma.$transaction(async (tx) => {
    await ensureProductTarget(tx, req.params.firmId, req.body.productId, req.body.variantId);
    await tx.salesOrderItem.create({
      data: { salesOrderId: existing.id, ...orderItemData(req.body) },
    });
    return recalculateOrder(tx, existing.id);
  });

  await invalidateSalesCache(req.params.firmId);

  res.status(201).json({ success: true, data: { order } });
};

export const updateOrderItem: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureOrderInFirm(req.params.firmId, req.params.orderId);
  ensureEditableDocument(existing.status);

  const order = await prisma.$transaction(async (tx) => {
    const item = await tx.salesOrderItem.findFirst({
      where: { id: req.params.itemId, salesOrderId: existing.id },
    });

    if (!item) {
      throw new NotFoundError("Sales order item not found");
    }

    const nextItem = { ...item, ...req.body };
    await ensureProductTarget(tx, req.params.firmId, nextItem.productId, nextItem.variantId);
    await tx.salesOrderItem.update({
      where: { id: item.id },
      data: orderItemData(nextItem),
    });
    return recalculateOrder(tx, existing.id);
  });

  await invalidateSalesCache(req.params.firmId);

  res.json({ success: true, data: { order } });
};

export const deleteOrderItem: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureOrderInFirm(req.params.firmId, req.params.orderId);
  ensureEditableDocument(existing.status);

  const order = await prisma.$transaction(async (tx) => {
    const item = await tx.salesOrderItem.findFirst({
      where: { id: req.params.itemId, salesOrderId: existing.id },
      select: { id: true },
    });

    if (!item) {
      throw new NotFoundError("Sales order item not found");
    }

    await tx.salesOrderItem.delete({ where: { id: item.id } });
    return recalculateOrder(tx, existing.id);
  });

  await invalidateSalesCache(req.params.firmId);

  res.json({ success: true, message: "Sales order item deleted", data: { order } });
};

export const replaceOrderItems: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureOrderInFirm(req.params.firmId, req.params.orderId);
  ensureEditableDocument(existing.status);

  const order = await prisma.$transaction(async (tx) => {
    await tx.salesOrderItem.deleteMany({ where: { salesOrderId: existing.id } });

    for (const item of req.body.items) {
      await ensureProductTarget(tx, req.params.firmId, item.productId, item.variantId);
      await tx.salesOrderItem.create({
        data: { salesOrderId: existing.id, ...orderItemData(item) },
      });
    }

    return recalculateOrder(tx, existing.id);
  });

  await invalidateSalesCache(req.params.firmId);

  res.json({ success: true, data: { order } });
};

const ensureInvoiceSourcesInFirm = async (
  firmId: string,
  quotationId?: string | null,
  salesOrderId?: string | null
) => {
  if (quotationId) {
    await ensureQuotationInFirm(firmId, quotationId);
  }

  if (salesOrderId) {
    await ensureOrderInFirm(firmId, salesOrderId);
  }
};

export const createInvoice: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const member = await requireFirmOwner(req.params.firmId, user.id);
  await ensureSalesParty(req.params.firmId, req.body.partyId);
  await ensureInvoiceSourcesInFirm(req.params.firmId, req.body.quotationId, req.body.salesOrderId);

  try {
    const invoice = await prisma.$transaction(async (tx) => {
      const invoiceNo = req.body.invoiceNo ?? (await nextDocumentNo(tx, req.params.firmId, "invoice"));
      const created = await tx.salesInvoice.create({
        data: {
          firmId: req.params.firmId,
          partyId: req.body.partyId,
          quotationId: req.body.quotationId,
          salesOrderId: req.body.salesOrderId,
          invoiceNo,
          invoiceDate: req.body.invoiceDate,
          dueDate: req.body.dueDate,
          shippingTotal: req.body.shippingTotal,
          notes: req.body.notes,
          createdById: member.id,
        },
        select: { id: true },
      });

      for (const item of req.body.items ?? []) {
        await ensureProductTarget(tx, req.params.firmId, item.productId, item.variantId, item.taxRateId);
        await tx.salesInvoiceItem.create({
          data: {
            salesInvoiceId: created.id,
            ...(await invoiceItemData(tx, req.params.firmId, item)),
          },
        });
      }

      return recalculateInvoice(tx, created.id);
    });

    await invalidateSalesCache(req.params.firmId);

    res.status(201).json({ success: true, data: { invoice } });
  } catch (error) {
    mapPrismaError(error, "Sales invoice number already exists for this firm");
  }
};

export const listInvoices: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const { page, limit, skip } = getPagination(req);
  const status = req.query.status as string | undefined;
  const partyId = req.query.partyId as string | undefined;
  const cacheKey = `${salesCachePrefix(req.params.firmId)}invoices:list:page:${page}:limit:${limit}:status:${status ?? "all"}:party:${partyId ?? "all"}`;
  const cached = await cache.getJson<CachedPage<{ invoices: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  const where: Prisma.SalesInvoiceWhereInput = {
    firmId: req.params.firmId,
    ...(status ? { status: status as Prisma.EnumInvoiceStatusFilter<"SalesInvoice"> } : {}),
    ...(partyId ? { partyId } : {}),
  };
  const [invoices, total] = await prisma.$transaction([
    prisma.salesInvoice.findMany({
      where,
      select: invoiceSelect,
      orderBy: { invoiceDate: "desc" },
      skip,
      take: limit,
    }),
    prisma.salesInvoice.count({ where }),
  ]);
  const data = { invoices };
  const meta = paginationMeta(page, limit, total);

  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);

  res.json({ success: true, data, meta });
};

export const getInvoice: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const cacheKey = `${salesCachePrefix(req.params.firmId)}invoices:${req.params.invoiceId}`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const invoice = await prisma.salesInvoice.findFirst({
    where: { id: req.params.invoiceId, firmId: req.params.firmId },
    select: {
      ...invoiceSelect,
      items: { select: invoiceItemSelect, orderBy: { id: "asc" } },
      discounts: true,
      payments: {
        select: {
          id: true,
          amount: true,
          createdAt: true,
          payment: {
            select: {
              id: true,
              paymentNo: true,
              method: true,
              status: true,
              paidAt: true,
              amount: true,
              referenceNo: true,
            },
          },
        },
      },
    },
  });

  if (!invoice) {
    throw new NotFoundError("Sales invoice not found");
  }

  const data = { invoice };
  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const updateInvoice: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureInvoiceInFirm(req.params.firmId, req.params.invoiceId);
  ensureEditableInvoice(existing.status);

  if (req.body.partyId) {
    await ensureSalesParty(req.params.firmId, req.body.partyId);
  }

  await ensureInvoiceSourcesInFirm(req.params.firmId, req.body.quotationId, req.body.salesOrderId);

  try {
    const invoice = await prisma.$transaction(async (tx) => {
      await tx.salesInvoice.update({
        where: { id: existing.id },
        data: {
          ...(req.body.partyId !== undefined ? { partyId: req.body.partyId } : {}),
          ...(req.body.quotationId !== undefined ? { quotationId: req.body.quotationId } : {}),
          ...(req.body.salesOrderId !== undefined ? { salesOrderId: req.body.salesOrderId } : {}),
          ...(req.body.invoiceNo !== undefined ? { invoiceNo: req.body.invoiceNo } : {}),
          ...(req.body.invoiceDate !== undefined ? { invoiceDate: req.body.invoiceDate } : {}),
          ...(req.body.dueDate !== undefined ? { dueDate: req.body.dueDate } : {}),
          ...(req.body.shippingTotal !== undefined ? { shippingTotal: req.body.shippingTotal } : {}),
          ...(req.body.notes !== undefined ? { notes: req.body.notes } : {}),
        },
      });

      return recalculateInvoice(tx, existing.id);
    });

    await invalidateSalesCache(req.params.firmId);

    res.json({ success: true, data: { invoice } });
  } catch (error) {
    mapPrismaError(error, "Sales invoice number already exists for this firm");
  }
};

export const deleteInvoice: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureInvoiceInFirm(req.params.firmId, req.params.invoiceId);
  assertStatusTransition(existing.status, "CANCELLED", invoiceTransitions, "sales invoice");

  if (existing.journalEntryId) {
    throw new BadRequestError("Posted invoices must be voided instead of cancelled");
  }

  const invoice = await prisma.salesInvoice.update({
    where: { id: existing.id },
    data: { status: "CANCELLED" },
    select: invoiceSelect,
  });

  await invalidateSalesCache(req.params.firmId);

  res.json({ success: true, message: "Sales invoice cancelled", data: { invoice } });
};

export const updateInvoiceStatus: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureInvoiceInFirm(req.params.firmId, req.params.invoiceId);
  assertStatusTransition(existing.status, req.body.status, invoiceTransitions, "sales invoice");

  if (req.body.status === "CANCELLED" && existing.journalEntryId) {
    throw new BadRequestError("Posted invoices must be voided instead of cancelled");
  }

  const invoice = await prisma.salesInvoice.update({
    where: { id: existing.id },
    data: { status: req.body.status },
    select: invoiceSelect,
  });

  await invalidateSalesCache(req.params.firmId);

  res.json({ success: true, data: { invoice } });
};

export const issueInvoice: RequestHandler = async (req, res) => {
  req.body = { status: "ISSUED" };
  return updateInvoiceStatus(req, res, () => undefined);
};

const nextJournalEntryNo = async (tx: Prisma.TransactionClient, firmId: string) => {
  const count = await tx.journalEntry.count({ where: { firmId } });
  return `JE-${String(count + 1).padStart(6, "0")}`;
};

export const postInvoice: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const member = await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureInvoiceInFirm(req.params.firmId, req.params.invoiceId);

  if (existing.journalEntryId) {
    throw new ConflictError("Sales invoice has already been posted");
  }

  if (["CANCELLED", "VOID"].includes(existing.status)) {
    throw new BadRequestError("Cancelled or void invoices cannot be posted");
  }

  const invoice = await prisma.$transaction(async (tx) => {
    const fullInvoice = await tx.salesInvoice.findFirst({
      where: { id: existing.id, firmId: req.params.firmId },
      include: {
        party: true,
        items: {
          include: {
            product: true,
            taxRate: true,
          },
        },
      },
    });

    if (!fullInvoice) {
      throw new NotFoundError("Sales invoice not found");
    }

    if (fullInvoice.items.length === 0) {
      throw new BadRequestError("Invoice must have at least one item before posting");
    }

    if (!fullInvoice.party.receivableAccountId) {
      throw new BadRequestError("Buyer receivable account is required before posting invoice");
    }

    const journalLines: Array<{
      accountId: string;
      partyId?: string;
      description: string;
      debit?: number;
      credit?: number;
    }> = [
      {
        accountId: fullInvoice.party.receivableAccountId,
        partyId: fullInvoice.partyId,
        description: `Receivable for invoice ${fullInvoice.invoiceNo}`,
        debit: Number(fullInvoice.grandTotal),
        credit: 0,
      },
    ];
    let firstIncomeAccountId: string | null = null;

    for (const item of fullInvoice.items) {
      if (!item.product.incomeAccountId) {
        throw new BadRequestError(`Income account is required for product ${item.product.sku}`);
      }

      firstIncomeAccountId = firstIncomeAccountId ?? item.product.incomeAccountId;
      journalLines.push({
        accountId: item.product.incomeAccountId,
        description: item.description ?? `Revenue for ${item.product.name}`,
        debit: 0,
        credit: Number(item.quantity) * Number(item.unitPrice) - Number(item.discount),
      });

      if (Number(item.taxAmount) > 0) {
        if (!item.taxRate?.taxAccountId) {
          throw new BadRequestError("Tax account is required for taxable invoice items");
        }

        journalLines.push({
          accountId: item.taxRate.taxAccountId,
          description: `Tax for invoice ${fullInvoice.invoiceNo}`,
          debit: 0,
          credit: Number(item.taxAmount),
        });
      }
    }

    if (Number(fullInvoice.shippingTotal) > 0) {
      if (!firstIncomeAccountId) {
        throw new BadRequestError("Income account is required before posting shipping revenue");
      }

      journalLines.push({
        accountId: firstIncomeAccountId,
        description: `Shipping for invoice ${fullInvoice.invoiceNo}`,
        debit: 0,
        credit: Number(fullInvoice.shippingTotal),
      });
    }

    const debitTotal = journalLines.reduce((total, line) => total + Number(line.debit ?? 0), 0);
    const creditTotal = journalLines.reduce((total, line) => total + Number(line.credit ?? 0), 0);

    if (Math.abs(debitTotal - creditTotal) > 0.0001) {
      throw new BadRequestError("Invoice journal entry is not balanced");
    }

    const journalEntry = await tx.journalEntry.create({
      data: {
        firmId: req.params.firmId,
        entryNo: await nextJournalEntryNo(tx, req.params.firmId),
        status: "POSTED",
        entryDate: fullInvoice.invoiceDate,
        memo: `Posted sales invoice ${fullInvoice.invoiceNo}`,
        sourceType: "SALES_INVOICE",
        sourceId: fullInvoice.id,
        createdById: member.id,
        postedAt: new Date(),
        lines: {
          create: journalLines.map((line) => ({
            accountId: line.accountId,
            partyId: line.partyId,
            description: line.description,
            debit: line.debit ?? 0,
            credit: line.credit ?? 0,
          })),
        },
      },
      select: { id: true },
    });

    return tx.salesInvoice.update({
      where: { id: fullInvoice.id },
      data: {
        journalEntryId: journalEntry.id,
        status: fullInvoice.status === "DRAFT" ? "ISSUED" : fullInvoice.status,
      },
      select: invoiceSelect,
    });
  });

  await invalidateSalesCache(req.params.firmId);

  res.json({ success: true, data: { invoice } });
};

export const voidInvoice: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureInvoiceInFirm(req.params.firmId, req.params.invoiceId);

  if (!existing.journalEntryId) {
    throw new BadRequestError("Only posted invoices can be voided");
  }

  const journalEntryId = existing.journalEntryId;
  assertStatusTransition(existing.status, "VOID", invoiceTransitions, "sales invoice");

  const invoice = await prisma.$transaction(async (tx) => {
    await tx.journalEntry.update({
      where: { id: journalEntryId },
      data: { status: "VOID", voidedAt: new Date() },
    });

    return tx.salesInvoice.update({
      where: { id: existing.id },
      data: { status: "VOID" },
      select: invoiceSelect,
    });
  });

  await invalidateSalesCache(req.params.firmId);

  res.json({ success: true, data: { invoice } });
};

export const cancelInvoice: RequestHandler = async (req, res) => {
  req.body = { status: "CANCELLED" };
  return updateInvoiceStatus(req, res, () => undefined);
};

const printableInvoice = async (firmId: string, invoiceId: string) => {
  const invoice = await prisma.salesInvoice.findFirst({
    where: { id: invoiceId, firmId },
    select: {
      ...invoiceSelect,
      items: { select: invoiceItemSelect, orderBy: { id: "asc" } },
      firm: { select: { id: true, name: true, legalName: true, taxId: true } },
    },
  });

  if (!invoice) {
    throw new NotFoundError("Sales invoice not found");
  }

  const billFormat = await prisma.billFormat.findFirst({
    where: { firmId, type: "SALES_INVOICE", isDefault: true },
    orderBy: { createdAt: "desc" },
  });

  return { invoice, billFormat };
};

export const printInvoice: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const printable = await printableInvoice(req.params.firmId, req.params.invoiceId);

  res.json({ success: true, data: printable });
};

export const invoicePdf: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const printable = await printableInvoice(req.params.firmId, req.params.invoiceId);

  res.json({
    success: true,
    message: "PDF renderer is not configured yet",
    data: { ...printable, pdf: null },
  });
};

export const listInvoicePayments: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  await ensureInvoiceInFirm(req.params.firmId, req.params.invoiceId);

  const payments = await prisma.paymentAllocation.findMany({
    where: { salesInvoiceId: req.params.invoiceId },
    select: {
      id: true,
      amount: true,
      createdAt: true,
      payment: {
        select: {
          id: true,
          paymentNo: true,
          direction: true,
          method: true,
          status: true,
          paidAt: true,
          amount: true,
          referenceNo: true,
          notes: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  res.json({ success: true, data: { payments } });
};

export const addInvoiceItem: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureInvoiceInFirm(req.params.firmId, req.params.invoiceId);
  ensureEditableInvoice(existing.status);

  const invoice = await prisma.$transaction(async (tx) => {
    await ensureProductTarget(tx, req.params.firmId, req.body.productId, req.body.variantId, req.body.taxRateId);
    await tx.salesInvoiceItem.create({
      data: {
        salesInvoiceId: existing.id,
        ...(await invoiceItemData(tx, req.params.firmId, req.body)),
      },
    });
    return recalculateInvoice(tx, existing.id);
  });

  await invalidateSalesCache(req.params.firmId);

  res.status(201).json({ success: true, data: { invoice } });
};

export const updateInvoiceItem: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureInvoiceInFirm(req.params.firmId, req.params.invoiceId);
  ensureEditableInvoice(existing.status);

  const invoice = await prisma.$transaction(async (tx) => {
    const item = await tx.salesInvoiceItem.findFirst({
      where: { id: req.params.itemId, salesInvoiceId: existing.id },
    });

    if (!item) {
      throw new NotFoundError("Sales invoice item not found");
    }

    const nextItem = { ...item, ...req.body };
    await ensureProductTarget(
      tx,
      req.params.firmId,
      nextItem.productId,
      nextItem.variantId,
      nextItem.taxRateId
    );
    await tx.salesInvoiceItem.update({
      where: { id: item.id },
      data: await invoiceItemData(tx, req.params.firmId, nextItem),
    });
    return recalculateInvoice(tx, existing.id);
  });

  await invalidateSalesCache(req.params.firmId);

  res.json({ success: true, data: { invoice } });
};

export const deleteInvoiceItem: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureInvoiceInFirm(req.params.firmId, req.params.invoiceId);
  ensureEditableInvoice(existing.status);

  const invoice = await prisma.$transaction(async (tx) => {
    const item = await tx.salesInvoiceItem.findFirst({
      where: { id: req.params.itemId, salesInvoiceId: existing.id },
      select: { id: true },
    });

    if (!item) {
      throw new NotFoundError("Sales invoice item not found");
    }

    await tx.salesInvoiceItem.delete({ where: { id: item.id } });
    return recalculateInvoice(tx, existing.id);
  });

  await invalidateSalesCache(req.params.firmId);

  res.json({ success: true, message: "Sales invoice item deleted", data: { invoice } });
};

export const replaceInvoiceItems: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureInvoiceInFirm(req.params.firmId, req.params.invoiceId);
  ensureEditableInvoice(existing.status);

  const invoice = await prisma.$transaction(async (tx) => {
    await tx.salesInvoiceItem.deleteMany({ where: { salesInvoiceId: existing.id } });

    for (const item of req.body.items) {
      await ensureProductTarget(tx, req.params.firmId, item.productId, item.variantId, item.taxRateId);
      await tx.salesInvoiceItem.create({
        data: {
          salesInvoiceId: existing.id,
          ...(await invoiceItemData(tx, req.params.firmId, item)),
        },
      });
    }

    return recalculateInvoice(tx, existing.id);
  });

  await invalidateSalesCache(req.params.firmId);

  res.json({ success: true, data: { invoice } });
};
