import type { RequestHandler } from "express";
import { Prisma, prisma } from "@repo/database";
import { cache } from "../services/cache.service";
import { ensureAuthUser, requireFirmMember, requireFirmOwner } from "../services/firmAccess.service";
import { BadRequestError, NotFoundError } from "../utils/apiError";

const CACHE_TTL_SECONDS = 60;

type CachedPage<T> = {
  data: T;
  meta: ReturnType<typeof paginationMeta>;
};

const discountSelect = {
  id: true,
  firmId: true,
  direction: true,
  scope: true,
  valueType: true,
  name: true,
  reason: true,
  value: true,
  amount: true,
  productId: true,
  variantId: true,
  salesQuotationId: true,
  salesQuotationItemId: true,
  salesInvoiceId: true,
  salesInvoiceItemId: true,
  purchaseBillId: true,
  purchaseBillItemId: true,
  appliedAt: true,
  createdAt: true,
  updatedAt: true,
  product: { select: { id: true, sku: true, name: true } },
  variant: { select: { id: true, sku: true, name: true } },
};

const discountCachePrefix = (firmId: string) => `firm:${firmId}:discounts:`;

const getPagination = (req: Parameters<RequestHandler>[0]) => {
  const page = Number(req.query.page ?? 1);
  const limit = Number(req.query.limit ?? 20);
  return { page, limit, skip: (page - 1) * limit };
};

const paginationMeta = (page: number, limit: number, total: number) => ({
  page,
  limit,
  total,
  pages: Math.ceil(total / limit),
});

const invalidateDiscountCaches = async (firmId: string) => {
  await cache.delByPrefix(discountCachePrefix(firmId));
  await cache.delByPrefix(`firm:${firmId}:sales:`);
  await cache.delByPrefix(`firm:${firmId}:purchases:`);
};

const ensureDiscountInFirm = async (firmId: string, discountId: string) => {
  const discount = await prisma.discount.findFirst({
    where: { id: discountId, firmId },
    select: { id: true },
  });

  if (!discount) {
    throw new NotFoundError("Discount not found");
  }

  return discount;
};

const ensureProductTarget = async (
  firmId: string,
  productId?: string | null,
  variantId?: string | null
) => {
  if (!productId && variantId) {
    throw new BadRequestError("productId is required when variantId is supplied");
  }

  if (productId) {
    const product = await prisma.product.findFirst({
      where: { id: productId, firmId },
      select: { id: true },
    });

    if (!product) {
      throw new BadRequestError("Product does not belong to this firm");
    }
  }

  if (productId && variantId) {
    const variant = await prisma.productVariant.findFirst({
      where: { id: variantId, firmId, productId },
      select: { id: true },
    });

    if (!variant) {
      throw new BadRequestError("Variant does not belong to this product");
    }
  }
};

const recalculateQuotation = async (tx: Prisma.TransactionClient, quotationId: string) => {
  const quotation = await tx.salesQuotation.findUnique({
    where: { id: quotationId },
    select: { shippingTotal: true },
  });

  if (!quotation) {
    throw new NotFoundError("Quotation not found");
  }

  const [items, documentDiscounts] = await Promise.all([
    tx.salesQuotationItem.findMany({
      where: { salesQuotationId: quotationId },
      select: { quantity: true, unitPrice: true, discount: true, taxAmount: true },
    }),
    tx.discount.findMany({
      where: { salesQuotationId: quotationId, salesQuotationItemId: null },
      select: { amount: true },
    }),
  ]);
  const subtotal = items.reduce(
    (total, item) => total + Number(item.quantity) * Number(item.unitPrice),
    0
  );
  const itemDiscounts = items.reduce((total, item) => total + Number(item.discount), 0);
  const documentDiscountTotal = documentDiscounts.reduce(
    (total, discount) => total + Number(discount.amount),
    0
  );
  const taxTotal = items.reduce((total, item) => total + Number(item.taxAmount), 0);
  const discountTotal = itemDiscounts + documentDiscountTotal;
  const grandTotal = subtotal - discountTotal + taxTotal + Number(quotation.shippingTotal);

  return tx.salesQuotation.update({
    where: { id: quotationId },
    data: { subtotal, discountTotal, taxTotal, grandTotal },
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

  const [items, documentDiscounts, allocations] = await Promise.all([
    tx.salesInvoiceItem.findMany({
      where: { salesInvoiceId: invoiceId },
      select: { quantity: true, unitPrice: true, discount: true, taxAmount: true },
    }),
    tx.discount.findMany({
      where: { salesInvoiceId: invoiceId, salesInvoiceItemId: null },
      select: { amount: true },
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
  const itemDiscounts = items.reduce((total, item) => total + Number(item.discount), 0);
  const documentDiscountTotal = documentDiscounts.reduce(
    (total, discount) => total + Number(discount.amount),
    0
  );
  const taxTotal = items.reduce((total, item) => total + Number(item.taxAmount), 0);
  const discountTotal = itemDiscounts + documentDiscountTotal;
  const grandTotal = subtotal - discountTotal + taxTotal + Number(invoice.shippingTotal);
  const paidTotal = allocations.reduce((total, allocation) => total + Number(allocation.amount), 0);

  return tx.salesInvoice.update({
    where: { id: invoiceId },
    data: {
      subtotal,
      discountTotal,
      taxTotal,
      grandTotal,
      balanceDue: Math.max(grandTotal - paidTotal, 0),
    },
  });
};

const recalculatePurchaseBill = async (tx: Prisma.TransactionClient, billId: string) => {
  const bill = await tx.purchaseBill.findUnique({
    where: { id: billId },
    select: { shippingTotal: true },
  });

  if (!bill) {
    throw new NotFoundError("Purchase bill not found");
  }

  const [items, documentDiscounts, allocations] = await Promise.all([
    tx.purchaseBillItem.findMany({
      where: { purchaseBillId: billId },
      select: { quantity: true, unitCost: true, discount: true, taxAmount: true },
    }),
    tx.discount.findMany({
      where: { purchaseBillId: billId, purchaseBillItemId: null },
      select: { amount: true },
    }),
    tx.paymentAllocation.findMany({
      where: { purchaseBillId: billId },
      select: { amount: true },
    }),
  ]);
  const subtotal = items.reduce(
    (total, item) => total + Number(item.quantity) * Number(item.unitCost),
    0
  );
  const itemDiscounts = items.reduce((total, item) => total + Number(item.discount), 0);
  const documentDiscountTotal = documentDiscounts.reduce(
    (total, discount) => total + Number(discount.amount),
    0
  );
  const taxTotal = items.reduce((total, item) => total + Number(item.taxAmount), 0);
  const discountTotal = itemDiscounts + documentDiscountTotal;
  const grandTotal = subtotal - discountTotal + taxTotal + Number(bill.shippingTotal);
  const paidTotal = allocations.reduce((total, allocation) => total + Number(allocation.amount), 0);

  return tx.purchaseBill.update({
    where: { id: billId },
    data: {
      subtotal,
      discountTotal,
      taxTotal,
      grandTotal,
      balanceDue: Math.max(grandTotal - paidTotal, 0),
    },
  });
};

const createDiscountData = (firmId: string, body: Record<string, unknown>) => ({
  firmId,
  direction: body.direction as "GIVEN" | "RECEIVED",
  scope: body.scope as "DOCUMENT" | "ITEM",
  valueType: body.valueType as "PERCENTAGE" | "FIXED_AMOUNT",
  name: body.name as string,
  reason: body.reason as string | null | undefined,
  value: body.value as string | number,
  amount: body.amount as string | number,
  productId: body.productId as string | null | undefined,
  variantId: body.variantId as string | null | undefined,
  salesQuotationId: body.salesQuotationId as string | null | undefined,
  salesQuotationItemId: body.salesQuotationItemId as string | null | undefined,
  salesInvoiceId: body.salesInvoiceId as string | null | undefined,
  salesInvoiceItemId: body.salesInvoiceItemId as string | null | undefined,
  purchaseBillId: body.purchaseBillId as string | null | undefined,
  purchaseBillItemId: body.purchaseBillItemId as string | null | undefined,
  appliedAt: body.appliedAt as Date | undefined,
});

export const createDiscount: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await ensureProductTarget(req.params.firmId, req.body.productId, req.body.variantId);

  const discount = await prisma.discount.create({
    data: createDiscountData(req.params.firmId, req.body),
    select: discountSelect,
  });

  await invalidateDiscountCaches(req.params.firmId);
  res.status(201).json({ success: true, data: { discount } });
};

export const listDiscounts: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const { page, limit, skip } = getPagination(req);
  const { direction, scope, productId } = req.query as {
    direction?: "GIVEN" | "RECEIVED";
    scope?: "DOCUMENT" | "ITEM";
    productId?: string;
  };
  const cacheKey = `${discountCachePrefix(req.params.firmId)}list:page:${page}:limit:${limit}:direction:${direction ?? "all"}:scope:${scope ?? "all"}:product:${productId ?? "all"}`;
  const cached = await cache.getJson<CachedPage<{ discounts: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  const where: Prisma.DiscountWhereInput = {
    firmId: req.params.firmId,
    ...(direction ? { direction } : {}),
    ...(scope ? { scope } : {}),
    ...(productId ? { productId } : {}),
  };
  const [discounts, total] = await prisma.$transaction([
    prisma.discount.findMany({
      where,
      select: discountSelect,
      orderBy: { appliedAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.discount.count({ where }),
  ]);
  const data = { discounts };
  const meta = paginationMeta(page, limit, total);
  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);
  res.json({ success: true, data, meta });
};

export const getDiscount: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const discount = await prisma.discount.findFirst({
    where: { id: req.params.discountId, firmId: req.params.firmId },
    select: discountSelect,
  });

  if (!discount) {
    throw new NotFoundError("Discount not found");
  }

  res.json({ success: true, data: { discount } });
};

export const updateDiscount: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureDiscountInFirm(req.params.firmId, req.params.discountId);
  await ensureProductTarget(req.params.firmId, req.body.productId, req.body.variantId);

  const discount = await prisma.discount.update({
    where: { id: existing.id },
    data: {
      ...(req.body.direction !== undefined ? { direction: req.body.direction } : {}),
      ...(req.body.scope !== undefined ? { scope: req.body.scope } : {}),
      ...(req.body.valueType !== undefined ? { valueType: req.body.valueType } : {}),
      ...(req.body.name !== undefined ? { name: req.body.name } : {}),
      ...(req.body.reason !== undefined ? { reason: req.body.reason } : {}),
      ...(req.body.value !== undefined ? { value: req.body.value } : {}),
      ...(req.body.amount !== undefined ? { amount: req.body.amount } : {}),
      ...(req.body.productId !== undefined ? { productId: req.body.productId } : {}),
      ...(req.body.variantId !== undefined ? { variantId: req.body.variantId } : {}),
      ...(req.body.salesQuotationId !== undefined
        ? { salesQuotationId: req.body.salesQuotationId }
        : {}),
      ...(req.body.salesQuotationItemId !== undefined
        ? { salesQuotationItemId: req.body.salesQuotationItemId }
        : {}),
      ...(req.body.salesInvoiceId !== undefined ? { salesInvoiceId: req.body.salesInvoiceId } : {}),
      ...(req.body.salesInvoiceItemId !== undefined
        ? { salesInvoiceItemId: req.body.salesInvoiceItemId }
        : {}),
      ...(req.body.purchaseBillId !== undefined ? { purchaseBillId: req.body.purchaseBillId } : {}),
      ...(req.body.purchaseBillItemId !== undefined
        ? { purchaseBillItemId: req.body.purchaseBillItemId }
        : {}),
      ...(req.body.appliedAt !== undefined ? { appliedAt: req.body.appliedAt } : {}),
    },
    select: discountSelect,
  });

  await invalidateDiscountCaches(req.params.firmId);
  res.json({ success: true, data: { discount } });
};

export const deleteDiscount: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureDiscountInFirm(req.params.firmId, req.params.discountId);

  await prisma.discount.delete({ where: { id: existing.id } });
  await invalidateDiscountCaches(req.params.firmId);
  res.json({ success: true, message: "Discount deleted" });
};

const applySalesQuotationDiscount = async (
  firmId: string,
  quotationId: string,
  itemId: string | null,
  body: Record<string, unknown>
) => {
  return prisma.$transaction(async (tx) => {
    const quotation = await tx.salesQuotation.findFirst({
      where: { id: quotationId, firmId },
      select: { id: true },
    });

    if (!quotation) {
      throw new NotFoundError("Quotation not found");
    }

    let productId: string | null = null;
    let variantId: string | null = null;

    if (itemId) {
      const item = await tx.salesQuotationItem.findFirst({
        where: { id: itemId, salesQuotationId: quotationId },
        select: { id: true, productId: true, variantId: true, discount: true },
      });

      if (!item) {
        throw new NotFoundError("Quotation item not found");
      }

      productId = item.productId;
      variantId = item.variantId;
      await tx.salesQuotationItem.update({
        where: { id: item.id },
        data: { discount: { increment: Number(body.amount) } },
      });
    }

    const discount = await tx.discount.create({
      data: {
        firmId,
        direction: "GIVEN",
        scope: itemId ? "ITEM" : "DOCUMENT",
        valueType: body.valueType as "PERCENTAGE" | "FIXED_AMOUNT",
        name: body.name as string,
        reason: body.reason as string | null | undefined,
        value: body.value as string | number,
        amount: body.amount as string | number,
        productId,
        variantId,
        salesQuotationId: quotationId,
        salesQuotationItemId: itemId,
        appliedAt: body.appliedAt as Date | undefined,
      },
      select: discountSelect,
    });
    await recalculateQuotation(tx, quotationId);
    return discount;
  });
};

export const createQuotationDiscount: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const discount = await applySalesQuotationDiscount(req.params.firmId, req.params.quotationId, null, req.body);
  await invalidateDiscountCaches(req.params.firmId);
  res.status(201).json({ success: true, data: { discount } });
};

export const createQuotationItemDiscount: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const discount = await applySalesQuotationDiscount(req.params.firmId, req.params.quotationId, req.params.itemId, req.body);
  await invalidateDiscountCaches(req.params.firmId);
  res.status(201).json({ success: true, data: { discount } });
};

const applySalesInvoiceDiscount = async (
  firmId: string,
  invoiceId: string,
  itemId: string | null,
  body: Record<string, unknown>
) => {
  return prisma.$transaction(async (tx) => {
    const invoice = await tx.salesInvoice.findFirst({
      where: { id: invoiceId, firmId },
      select: { id: true },
    });

    if (!invoice) {
      throw new NotFoundError("Sales invoice not found");
    }

    let productId: string | null = null;
    let variantId: string | null = null;

    if (itemId) {
      const item = await tx.salesInvoiceItem.findFirst({
        where: { id: itemId, salesInvoiceId: invoiceId },
        select: { id: true, productId: true, variantId: true },
      });

      if (!item) {
        throw new NotFoundError("Sales invoice item not found");
      }

      productId = item.productId;
      variantId = item.variantId;
      await tx.salesInvoiceItem.update({
        where: { id: item.id },
        data: { discount: { increment: Number(body.amount) } },
      });
    }

    const discount = await tx.discount.create({
      data: {
        firmId,
        direction: "GIVEN",
        scope: itemId ? "ITEM" : "DOCUMENT",
        valueType: body.valueType as "PERCENTAGE" | "FIXED_AMOUNT",
        name: body.name as string,
        reason: body.reason as string | null | undefined,
        value: body.value as string | number,
        amount: body.amount as string | number,
        productId,
        variantId,
        salesInvoiceId: invoiceId,
        salesInvoiceItemId: itemId,
        appliedAt: body.appliedAt as Date | undefined,
      },
      select: discountSelect,
    });
    await recalculateInvoice(tx, invoiceId);
    return discount;
  });
};

export const createInvoiceDiscount: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const discount = await applySalesInvoiceDiscount(req.params.firmId, req.params.invoiceId, null, req.body);
  await invalidateDiscountCaches(req.params.firmId);
  res.status(201).json({ success: true, data: { discount } });
};

export const createInvoiceItemDiscount: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const discount = await applySalesInvoiceDiscount(req.params.firmId, req.params.invoiceId, req.params.itemId, req.body);
  await invalidateDiscountCaches(req.params.firmId);
  res.status(201).json({ success: true, data: { discount } });
};

const applyPurchaseBillDiscount = async (
  firmId: string,
  billId: string,
  itemId: string | null,
  body: Record<string, unknown>
) => {
  return prisma.$transaction(async (tx) => {
    const bill = await tx.purchaseBill.findFirst({
      where: { id: billId, firmId },
      select: { id: true },
    });

    if (!bill) {
      throw new NotFoundError("Purchase bill not found");
    }

    let productId: string | null = null;
    let variantId: string | null = null;

    if (itemId) {
      const item = await tx.purchaseBillItem.findFirst({
        where: { id: itemId, purchaseBillId: billId },
        select: { id: true, productId: true, variantId: true },
      });

      if (!item) {
        throw new NotFoundError("Purchase bill item not found");
      }

      productId = item.productId;
      variantId = item.variantId;
      await tx.purchaseBillItem.update({
        where: { id: item.id },
        data: { discount: { increment: Number(body.amount) } },
      });
    }

    const discount = await tx.discount.create({
      data: {
        firmId,
        direction: "RECEIVED",
        scope: itemId ? "ITEM" : "DOCUMENT",
        valueType: body.valueType as "PERCENTAGE" | "FIXED_AMOUNT",
        name: body.name as string,
        reason: body.reason as string | null | undefined,
        value: body.value as string | number,
        amount: body.amount as string | number,
        productId,
        variantId,
        purchaseBillId: billId,
        purchaseBillItemId: itemId,
        appliedAt: body.appliedAt as Date | undefined,
      },
      select: discountSelect,
    });
    await recalculatePurchaseBill(tx, billId);
    return discount;
  });
};

export const createPurchaseBillDiscount: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const discount = await applyPurchaseBillDiscount(req.params.firmId, req.params.billId, null, req.body);
  await invalidateDiscountCaches(req.params.firmId);
  res.status(201).json({ success: true, data: { discount } });
};

export const createPurchaseBillItemDiscount: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const discount = await applyPurchaseBillDiscount(req.params.firmId, req.params.billId, req.params.itemId, req.body);
  await invalidateDiscountCaches(req.params.firmId);
  res.status(201).json({ success: true, data: { discount } });
};

export const getDiscountSummary: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const discounts = await prisma.discount.findMany({
    where: { firmId: req.params.firmId },
    select: { direction: true, scope: true, amount: true },
  });
  const summary = {
    count: discounts.length,
    totalGiven: discounts
      .filter((discount) => discount.direction === "GIVEN")
      .reduce((total, discount) => total + Number(discount.amount), 0),
    totalReceived: discounts
      .filter((discount) => discount.direction === "RECEIVED")
      .reduce((total, discount) => total + Number(discount.amount), 0),
    documentDiscounts: discounts
      .filter((discount) => discount.scope === "DOCUMENT")
      .reduce((total, discount) => total + Number(discount.amount), 0),
    itemDiscounts: discounts
      .filter((discount) => discount.scope === "ITEM")
      .reduce((total, discount) => total + Number(discount.amount), 0),
  };
  res.json({ success: true, data: { summary } });
};

export const getDiscountsByProduct: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const discounts = await prisma.discount.findMany({
    where: { firmId: req.params.firmId, productId: { not: null } },
    select: {
      amount: true,
      direction: true,
      product: { select: { id: true, sku: true, name: true } },
    },
  });
  const rows = new Map<string, { product: unknown; totalGiven: number; totalReceived: number; count: number }>();

  for (const discount of discounts) {
    if (!discount.product) {
      continue;
    }
    const row = rows.get(discount.product.id) ?? {
      product: discount.product,
      totalGiven: 0,
      totalReceived: 0,
      count: 0,
    };
    row.count += 1;
    if (discount.direction === "GIVEN") row.totalGiven += Number(discount.amount);
    if (discount.direction === "RECEIVED") row.totalReceived += Number(discount.amount);
    rows.set(discount.product.id, row);
  }
  res.json({ success: true, data: { products: Array.from(rows.values()) } });
};

export const getDiscountsByParty: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const discounts = await prisma.discount.findMany({
    where: { firmId: req.params.firmId },
    select: {
      amount: true,
      direction: true,
      salesQuotation: { select: { party: { select: { id: true, displayName: true } } } },
      salesInvoice: { select: { party: { select: { id: true, displayName: true } } } },
      purchaseBill: { select: { party: { select: { id: true, displayName: true } } } },
    },
  });
  const rows = new Map<string, { party: unknown; totalGiven: number; totalReceived: number; count: number }>();

  for (const discount of discounts) {
    const party =
      discount.salesQuotation?.party ?? discount.salesInvoice?.party ?? discount.purchaseBill?.party;
    if (!party) continue;
    const row = rows.get(party.id) ?? { party, totalGiven: 0, totalReceived: 0, count: 0 };
    row.count += 1;
    if (discount.direction === "GIVEN") row.totalGiven += Number(discount.amount);
    if (discount.direction === "RECEIVED") row.totalReceived += Number(discount.amount);
    rows.set(party.id, row);
  }
  res.json({ success: true, data: { parties: Array.from(rows.values()) } });
};

export const getDiscountsByDocument: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const discounts = await prisma.discount.findMany({
    where: { firmId: req.params.firmId },
    select: {
      amount: true,
      direction: true,
      salesQuotation: { select: { id: true, quotationNo: true } },
      salesInvoice: { select: { id: true, invoiceNo: true } },
      purchaseBill: { select: { id: true, billNo: true } },
    },
  });
  const rows = new Map<string, { document: unknown; totalGiven: number; totalReceived: number; count: number }>();

  for (const discount of discounts) {
    const document = discount.salesQuotation
      ? { type: "SALES_QUOTATION", ...discount.salesQuotation }
      : discount.salesInvoice
        ? { type: "SALES_INVOICE", ...discount.salesInvoice }
        : discount.purchaseBill
          ? { type: "PURCHASE_BILL", ...discount.purchaseBill }
          : null;
    if (!document) continue;
    const key = `${document.type}:${document.id}`;
    const row = rows.get(key) ?? { document, totalGiven: 0, totalReceived: 0, count: 0 };
    row.count += 1;
    if (discount.direction === "GIVEN") row.totalGiven += Number(discount.amount);
    if (discount.direction === "RECEIVED") row.totalReceived += Number(discount.amount);
    rows.set(key, row);
  }
  res.json({ success: true, data: { documents: Array.from(rows.values()) } });
};
