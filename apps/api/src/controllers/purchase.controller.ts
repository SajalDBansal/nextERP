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

type PurchaseOrderItemInput = {
  productId: string;
  variantId?: string | null;
  description?: string | null;
  quantity: string | number;
  unitCost: string | number;
  discount?: string | number;
};

type PurchaseBillItemInput = PurchaseOrderItemInput & {
  taxRateId?: string | null;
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
  purchaseOrderId: true,
  productId: true,
  variantId: true,
  description: true,
  quantity: true,
  unitCost: true,
  discount: true,
  lineTotal: true,
  product: { select: { id: true, sku: true, name: true } },
  variant: { select: { id: true, sku: true, name: true } },
};

const billSelect = {
  id: true,
  firmId: true,
  partyId: true,
  purchaseOrderId: true,
  journalEntryId: true,
  billNo: true,
  supplierBillNo: true,
  status: true,
  billDate: true,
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
  purchaseOrder: { select: { id: true, orderNo: true } },
  createdBy: { select: { id: true, user: { select: { id: true, name: true, email: true } } } },
};

const billItemSelect = {
  id: true,
  purchaseBillId: true,
  productId: true,
  variantId: true,
  taxRateId: true,
  description: true,
  quantity: true,
  unitCost: true,
  discount: true,
  taxAmount: true,
  lineTotal: true,
  product: { select: { id: true, sku: true, name: true } },
  variant: { select: { id: true, sku: true, name: true } },
  taxRate: { select: { id: true, name: true, rate: true, type: true } },
};

const purchaseCachePrefix = (firmId: string) => `firm:${firmId}:purchases:`;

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

const invalidatePurchaseCache = async (firmId: string) => {
  await cache.delByPrefix(purchaseCachePrefix(firmId));
  await cache.delByPrefix(`firm:${firmId}:accounting:`);
};

const nextDocumentNo = async (
  tx: Prisma.TransactionClient,
  firmId: string,
  kind: "order" | "bill" | "journal"
) => {
  const prefix = kind === "order" ? "PO" : kind === "bill" ? "PB" : "JE";
  const count =
    kind === "order"
      ? await tx.purchaseOrder.count({ where: { firmId } })
      : kind === "bill"
        ? await tx.purchaseBill.count({ where: { firmId } })
        : await tx.journalEntry.count({ where: { firmId } });

  return `${prefix}-${String(count + 1).padStart(6, "0")}`;
};

const ensureSupplierParty = async (firmId: string, partyId: string) => {
  const party = await prisma.party.findFirst({
    where: {
      id: partyId,
      firmId,
      status: "ACTIVE",
      type: { in: ["SELLER", "BOTH"] },
    },
    select: { id: true },
  });

  if (!party) {
    throw new BadRequestError("Supplier does not belong to this firm or is inactive");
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

const orderItemData = (item: PurchaseOrderItemInput) => {
  const quantity = Number(item.quantity);
  const unitCost = Number(item.unitCost);
  const discount = Number(item.discount ?? 0);
  const lineTotal = quantity * unitCost - discount;

  if (lineTotal < 0) {
    throw new BadRequestError("Purchase order item line total cannot be negative");
  }

  return {
    productId: item.productId,
    variantId: item.variantId,
    description: item.description,
    quantity,
    unitCost,
    discount,
    lineTotal,
  };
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

const billItemData = async (
  tx: Prisma.TransactionClient,
  firmId: string,
  item: PurchaseBillItemInput
) => {
  const quantity = Number(item.quantity);
  const unitCost = Number(item.unitCost);
  const discount = Number(item.discount ?? 0);
  const taxableAmount = quantity * unitCost - discount;
  const taxAmount = await taxAmountFor(tx, firmId, item.taxRateId, taxableAmount);
  const lineTotal = quantity * unitCost - discount + taxAmount;

  if (lineTotal < 0) {
    throw new BadRequestError("Purchase bill item line total cannot be negative");
  }

  return {
    productId: item.productId,
    variantId: item.variantId,
    taxRateId: item.taxRateId,
    description: item.description,
    quantity,
    unitCost,
    discount,
    taxAmount,
    lineTotal,
  };
};

const recalculateOrder = async (tx: Prisma.TransactionClient, orderId: string) => {
  const items = await tx.purchaseOrderItem.findMany({
    where: { purchaseOrderId: orderId },
    select: { quantity: true, unitCost: true, discount: true },
  });
  const subtotal = items.reduce(
    (total, item) => total + Number(item.quantity) * Number(item.unitCost),
    0
  );
  const discountTotal = items.reduce((total, item) => total + Number(item.discount), 0);
  const taxTotal = 0;
  const grandTotal = subtotal - discountTotal + taxTotal;

  return tx.purchaseOrder.update({
    where: { id: orderId },
    data: { subtotal, discountTotal, taxTotal, grandTotal },
    select: orderSelect,
  });
};

const recalculateBill = async (tx: Prisma.TransactionClient, billId: string) => {
  const bill = await tx.purchaseBill.findUnique({
    where: { id: billId },
    select: { shippingTotal: true },
  });

  if (!bill) {
    throw new NotFoundError("Purchase bill not found");
  }

  const [items, allocations] = await Promise.all([
    tx.purchaseBillItem.findMany({
      where: { purchaseBillId: billId },
      select: { quantity: true, unitCost: true, discount: true, taxAmount: true },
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
  const discountTotal = items.reduce((total, item) => total + Number(item.discount), 0);
  const taxTotal = items.reduce((total, item) => total + Number(item.taxAmount), 0);
  const shippingTotal = Number(bill.shippingTotal);
  const grandTotal = subtotal - discountTotal + taxTotal + shippingTotal;
  const paidTotal = allocations.reduce((total, allocation) => total + Number(allocation.amount), 0);
  const balanceDue = Math.max(grandTotal - paidTotal, 0);

  return tx.purchaseBill.update({
    where: { id: billId },
    data: { subtotal, discountTotal, taxTotal, grandTotal, balanceDue },
    select: billSelect,
  });
};

const ensureOrderInFirm = async (firmId: string, orderId: string) => {
  const order = await prisma.purchaseOrder.findFirst({
    where: { id: orderId, firmId },
    select: { id: true, firmId: true, status: true },
  });

  if (!order) {
    throw new NotFoundError("Purchase order not found");
  }

  return order;
};

const ensureBillInFirm = async (firmId: string, billId: string) => {
  const bill = await prisma.purchaseBill.findFirst({
    where: { id: billId, firmId },
    select: { id: true, firmId: true, status: true, journalEntryId: true },
  });

  if (!bill) {
    throw new NotFoundError("Purchase bill not found");
  }

  return bill;
};

const ensureEditableDocument = (status: string) => {
  if (["CANCELLED", "VOID", "FULFILLED"].includes(status)) {
    throw new BadRequestError("Document can no longer be modified");
  }
};

const ensureEditableBill = (status: string) => {
  if (["ISSUED", "PARTIALLY_PAID", "PAID", "CANCELLED", "VOID"].includes(status)) {
    throw new BadRequestError("Purchase bill can no longer be modified");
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

const orderTransitions: Record<string, string[]> = {
  DRAFT: ["APPROVED", "CANCELLED"],
  PENDING: ["APPROVED", "CANCELLED"],
  APPROVED: ["PARTIALLY_FULFILLED", "FULFILLED", "CANCELLED"],
  PARTIALLY_FULFILLED: ["FULFILLED", "CANCELLED"],
};

const billTransitions: Record<string, string[]> = {
  DRAFT: ["ISSUED", "CANCELLED"],
  ISSUED: ["OVERDUE", "CANCELLED", "VOID"],
  OVERDUE: ["PARTIALLY_PAID", "PAID", "CANCELLED", "VOID"],
  PARTIALLY_PAID: ["PAID", "VOID"],
  PAID: ["VOID"],
};

export const createPurchaseOrder: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const member = await requireFirmOwner(req.params.firmId, user.id);
  await ensureSupplierParty(req.params.firmId, req.body.partyId);

  try {
    const order = await prisma.$transaction(async (tx) => {
      const orderNo = req.body.orderNo ?? (await nextDocumentNo(tx, req.params.firmId, "order"));
      const created = await tx.purchaseOrder.create({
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
        await tx.purchaseOrderItem.create({
          data: { purchaseOrderId: created.id, ...orderItemData(item) },
        });
      }

      return recalculateOrder(tx, created.id);
    });

    await invalidatePurchaseCache(req.params.firmId);
    res.status(201).json({ success: true, data: { order } });
  } catch (error) {
    mapPrismaError(error, "Purchase order number already exists for this firm");
  }
};

export const listPurchaseOrders: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const { page, limit, skip } = getPagination(req);
  const status = req.query.status as string | undefined;
  const partyId = req.query.partyId as string | undefined;
  const cacheKey = `${purchaseCachePrefix(req.params.firmId)}orders:list:page:${page}:limit:${limit}:status:${status ?? "all"}:party:${partyId ?? "all"}`;
  const cached = await cache.getJson<CachedPage<{ orders: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  const where: Prisma.PurchaseOrderWhereInput = {
    firmId: req.params.firmId,
    ...(status ? { status: status as Prisma.EnumDocumentStatusFilter<"PurchaseOrder"> } : {}),
    ...(partyId ? { partyId } : {}),
  };
  const [orders, total] = await prisma.$transaction([
    prisma.purchaseOrder.findMany({
      where,
      select: orderSelect,
      orderBy: { orderDate: "desc" },
      skip,
      take: limit,
    }),
    prisma.purchaseOrder.count({ where }),
  ]);
  const data = { orders };
  const meta = paginationMeta(page, limit, total);

  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);
  res.json({ success: true, data, meta });
};

export const getPurchaseOrder: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const cacheKey = `${purchaseCachePrefix(req.params.firmId)}orders:${req.params.orderId}`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const order = await prisma.purchaseOrder.findFirst({
    where: { id: req.params.orderId, firmId: req.params.firmId },
    select: {
      ...orderSelect,
      items: { select: orderItemSelect, orderBy: { id: "asc" } },
    },
  });

  if (!order) {
    throw new NotFoundError("Purchase order not found");
  }

  const data = { order };
  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);
  res.json({ success: true, data });
};

export const updatePurchaseOrder: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureOrderInFirm(req.params.firmId, req.params.orderId);
  ensureEditableDocument(existing.status);

  if (req.body.partyId) {
    await ensureSupplierParty(req.params.firmId, req.body.partyId);
  }

  try {
    const order = await prisma.$transaction(async (tx) => {
      await tx.purchaseOrder.update({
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

    await invalidatePurchaseCache(req.params.firmId);
    res.json({ success: true, data: { order } });
  } catch (error) {
    mapPrismaError(error, "Purchase order number already exists for this firm");
  }
};

export const deletePurchaseOrder: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureOrderInFirm(req.params.firmId, req.params.orderId);
  assertStatusTransition(existing.status, "CANCELLED", orderTransitions, "purchase order");
  const order = await prisma.purchaseOrder.update({
    where: { id: existing.id },
    data: { status: "CANCELLED" },
    select: orderSelect,
  });

  await invalidatePurchaseCache(req.params.firmId);
  res.json({ success: true, message: "Purchase order cancelled", data: { order } });
};

export const updatePurchaseOrderStatus: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureOrderInFirm(req.params.firmId, req.params.orderId);
  assertStatusTransition(existing.status, req.body.status, orderTransitions, "purchase order");
  const order = await prisma.purchaseOrder.update({
    where: { id: existing.id },
    data: { status: req.body.status },
    select: orderSelect,
  });

  await invalidatePurchaseCache(req.params.firmId);
  res.json({ success: true, data: { order } });
};

export const approvePurchaseOrder: RequestHandler = async (req, res) => {
  req.body = { status: "APPROVED" };
  return updatePurchaseOrderStatus(req, res, () => undefined);
};

export const convertPurchaseOrderToBill: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const member = await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureOrderInFirm(req.params.firmId, req.params.orderId);

  if (existing.status !== "APPROVED") {
    throw new BadRequestError("Only approved purchase orders can be converted to bills");
  }

  const bill = await prisma.$transaction(async (tx) => {
    const order = await tx.purchaseOrder.findFirst({
      where: { id: req.params.orderId, firmId: req.params.firmId },
      include: { items: true },
    });

    if (!order) {
      throw new NotFoundError("Purchase order not found");
    }

    if (order.items.length === 0) {
      throw new BadRequestError("Purchase order must have at least one item before conversion");
    }

    const created = await tx.purchaseBill.create({
      data: {
        firmId: req.params.firmId,
        partyId: order.partyId,
        purchaseOrderId: order.id,
        billNo: await nextDocumentNo(tx, req.params.firmId, "bill"),
        billDate: new Date(),
        subtotal: order.subtotal,
        taxTotal: order.taxTotal,
        discountTotal: order.discountTotal,
        grandTotal: order.grandTotal,
        balanceDue: order.grandTotal,
        notes: order.notes,
        createdById: member.id,
      },
      select: { id: true },
    });

    for (const item of order.items) {
      await tx.purchaseBillItem.create({
        data: {
          purchaseBillId: created.id,
          productId: item.productId,
          variantId: item.variantId,
          description: item.description,
          quantity: item.quantity,
          unitCost: item.unitCost,
          discount: item.discount,
          taxAmount: 0,
          lineTotal: item.lineTotal,
        },
      });
    }

    await tx.purchaseOrder.update({ where: { id: order.id }, data: { status: "FULFILLED" } });
    return tx.purchaseBill.findUniqueOrThrow({ where: { id: created.id }, select: billSelect });
  });

  await invalidatePurchaseCache(req.params.firmId);
  res.status(201).json({ success: true, data: { bill } });
};

export const addPurchaseOrderItem: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureOrderInFirm(req.params.firmId, req.params.orderId);
  ensureEditableDocument(existing.status);
  const order = await prisma.$transaction(async (tx) => {
    await ensureProductTarget(tx, req.params.firmId, req.body.productId, req.body.variantId);
    await tx.purchaseOrderItem.create({
      data: { purchaseOrderId: existing.id, ...orderItemData(req.body) },
    });
    return recalculateOrder(tx, existing.id);
  });
  await invalidatePurchaseCache(req.params.firmId);
  res.status(201).json({ success: true, data: { order } });
};

export const updatePurchaseOrderItem: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureOrderInFirm(req.params.firmId, req.params.orderId);
  ensureEditableDocument(existing.status);
  const order = await prisma.$transaction(async (tx) => {
    const item = await tx.purchaseOrderItem.findFirst({
      where: { id: req.params.itemId, purchaseOrderId: existing.id },
    });

    if (!item) {
      throw new NotFoundError("Purchase order item not found");
    }

    const nextItem = { ...item, ...req.body };
    await ensureProductTarget(tx, req.params.firmId, nextItem.productId, nextItem.variantId);
    await tx.purchaseOrderItem.update({ where: { id: item.id }, data: orderItemData(nextItem) });
    return recalculateOrder(tx, existing.id);
  });
  await invalidatePurchaseCache(req.params.firmId);
  res.json({ success: true, data: { order } });
};

export const deletePurchaseOrderItem: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureOrderInFirm(req.params.firmId, req.params.orderId);
  ensureEditableDocument(existing.status);
  const order = await prisma.$transaction(async (tx) => {
    const item = await tx.purchaseOrderItem.findFirst({
      where: { id: req.params.itemId, purchaseOrderId: existing.id },
      select: { id: true },
    });

    if (!item) {
      throw new NotFoundError("Purchase order item not found");
    }

    await tx.purchaseOrderItem.delete({ where: { id: item.id } });
    return recalculateOrder(tx, existing.id);
  });
  await invalidatePurchaseCache(req.params.firmId);
  res.json({ success: true, message: "Purchase order item deleted", data: { order } });
};

export const replacePurchaseOrderItems: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureOrderInFirm(req.params.firmId, req.params.orderId);
  ensureEditableDocument(existing.status);
  const order = await prisma.$transaction(async (tx) => {
    await tx.purchaseOrderItem.deleteMany({ where: { purchaseOrderId: existing.id } });
    for (const item of req.body.items) {
      await ensureProductTarget(tx, req.params.firmId, item.productId, item.variantId);
      await tx.purchaseOrderItem.create({
        data: { purchaseOrderId: existing.id, ...orderItemData(item) },
      });
    }
    return recalculateOrder(tx, existing.id);
  });
  await invalidatePurchaseCache(req.params.firmId);
  res.json({ success: true, data: { order } });
};

const ensureBillSourceInFirm = async (firmId: string, purchaseOrderId?: string | null) => {
  if (purchaseOrderId) {
    await ensureOrderInFirm(firmId, purchaseOrderId);
  }
};

export const createPurchaseBill: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const member = await requireFirmOwner(req.params.firmId, user.id);
  await ensureSupplierParty(req.params.firmId, req.body.partyId);
  await ensureBillSourceInFirm(req.params.firmId, req.body.purchaseOrderId);

  try {
    const bill = await prisma.$transaction(async (tx) => {
      const billNo = req.body.billNo ?? (await nextDocumentNo(tx, req.params.firmId, "bill"));
      const created = await tx.purchaseBill.create({
        data: {
          firmId: req.params.firmId,
          partyId: req.body.partyId,
          purchaseOrderId: req.body.purchaseOrderId,
          billNo,
          supplierBillNo: req.body.supplierBillNo,
          billDate: req.body.billDate,
          dueDate: req.body.dueDate,
          shippingTotal: req.body.shippingTotal,
          notes: req.body.notes,
          createdById: member.id,
        },
        select: { id: true },
      });

      for (const item of req.body.items ?? []) {
        await ensureProductTarget(tx, req.params.firmId, item.productId, item.variantId, item.taxRateId);
        await tx.purchaseBillItem.create({
          data: {
            purchaseBillId: created.id,
            ...(await billItemData(tx, req.params.firmId, item)),
          },
        });
      }

      return recalculateBill(tx, created.id);
    });

    await invalidatePurchaseCache(req.params.firmId);
    res.status(201).json({ success: true, data: { bill } });
  } catch (error) {
    mapPrismaError(error, "Purchase bill number already exists for this firm");
  }
};

export const listPurchaseBills: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const { page, limit, skip } = getPagination(req);
  const status = req.query.status as string | undefined;
  const partyId = req.query.partyId as string | undefined;
  const cacheKey = `${purchaseCachePrefix(req.params.firmId)}bills:list:page:${page}:limit:${limit}:status:${status ?? "all"}:party:${partyId ?? "all"}`;
  const cached = await cache.getJson<CachedPage<{ bills: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  const where: Prisma.PurchaseBillWhereInput = {
    firmId: req.params.firmId,
    ...(status ? { status: status as Prisma.EnumInvoiceStatusFilter<"PurchaseBill"> } : {}),
    ...(partyId ? { partyId } : {}),
  };
  const [bills, total] = await prisma.$transaction([
    prisma.purchaseBill.findMany({
      where,
      select: billSelect,
      orderBy: { billDate: "desc" },
      skip,
      take: limit,
    }),
    prisma.purchaseBill.count({ where }),
  ]);
  const data = { bills };
  const meta = paginationMeta(page, limit, total);
  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);
  res.json({ success: true, data, meta });
};

export const getPurchaseBill: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const cacheKey = `${purchaseCachePrefix(req.params.firmId)}bills:${req.params.billId}`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const bill = await prisma.purchaseBill.findFirst({
    where: { id: req.params.billId, firmId: req.params.firmId },
    select: {
      ...billSelect,
      items: { select: billItemSelect, orderBy: { id: "asc" } },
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

  if (!bill) {
    throw new NotFoundError("Purchase bill not found");
  }

  const data = { bill };
  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);
  res.json({ success: true, data });
};

export const updatePurchaseBill: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureBillInFirm(req.params.firmId, req.params.billId);
  ensureEditableBill(existing.status);

  if (req.body.partyId) {
    await ensureSupplierParty(req.params.firmId, req.body.partyId);
  }

  await ensureBillSourceInFirm(req.params.firmId, req.body.purchaseOrderId);

  try {
    const bill = await prisma.$transaction(async (tx) => {
      await tx.purchaseBill.update({
        where: { id: existing.id },
        data: {
          ...(req.body.partyId !== undefined ? { partyId: req.body.partyId } : {}),
          ...(req.body.purchaseOrderId !== undefined
            ? { purchaseOrderId: req.body.purchaseOrderId }
            : {}),
          ...(req.body.billNo !== undefined ? { billNo: req.body.billNo } : {}),
          ...(req.body.supplierBillNo !== undefined
            ? { supplierBillNo: req.body.supplierBillNo }
            : {}),
          ...(req.body.billDate !== undefined ? { billDate: req.body.billDate } : {}),
          ...(req.body.dueDate !== undefined ? { dueDate: req.body.dueDate } : {}),
          ...(req.body.shippingTotal !== undefined ? { shippingTotal: req.body.shippingTotal } : {}),
          ...(req.body.notes !== undefined ? { notes: req.body.notes } : {}),
        },
      });
      return recalculateBill(tx, existing.id);
    });

    await invalidatePurchaseCache(req.params.firmId);
    res.json({ success: true, data: { bill } });
  } catch (error) {
    mapPrismaError(error, "Purchase bill number already exists for this firm");
  }
};

export const deletePurchaseBill: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureBillInFirm(req.params.firmId, req.params.billId);
  assertStatusTransition(existing.status, "CANCELLED", billTransitions, "purchase bill");

  if (existing.journalEntryId) {
    throw new BadRequestError("Posted purchase bills must be voided instead of cancelled");
  }

  const bill = await prisma.purchaseBill.update({
    where: { id: existing.id },
    data: { status: "CANCELLED" },
    select: billSelect,
  });
  await invalidatePurchaseCache(req.params.firmId);
  res.json({ success: true, message: "Purchase bill cancelled", data: { bill } });
};

export const updatePurchaseBillStatus: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureBillInFirm(req.params.firmId, req.params.billId);
  assertStatusTransition(existing.status, req.body.status, billTransitions, "purchase bill");

  if (req.body.status === "CANCELLED" && existing.journalEntryId) {
    throw new BadRequestError("Posted purchase bills must be voided instead of cancelled");
  }

  const bill = await prisma.purchaseBill.update({
    where: { id: existing.id },
    data: { status: req.body.status },
    select: billSelect,
  });
  await invalidatePurchaseCache(req.params.firmId);
  res.json({ success: true, data: { bill } });
};

export const postPurchaseBill: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const member = await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureBillInFirm(req.params.firmId, req.params.billId);

  if (existing.journalEntryId) {
    throw new ConflictError("Purchase bill has already been posted");
  }

  if (["CANCELLED", "VOID"].includes(existing.status)) {
    throw new BadRequestError("Cancelled or void purchase bills cannot be posted");
  }

  const bill = await prisma.$transaction(async (tx) => {
    const fullBill = await tx.purchaseBill.findFirst({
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

    if (!fullBill) {
      throw new NotFoundError("Purchase bill not found");
    }

    if (fullBill.items.length === 0) {
      throw new BadRequestError("Purchase bill must have at least one item before posting");
    }

    if (!fullBill.party.payableAccountId) {
      throw new BadRequestError("Supplier payable account is required before posting bill");
    }

    const journalLines: Array<{
      accountId: string;
      partyId?: string;
      description: string;
      debit?: number;
      credit?: number;
    }> = [];
    let firstDebitAccountId: string | null = null;

    for (const item of fullBill.items) {
      const debitAccountId =
        item.product.type === "STOCKED"
          ? item.product.inventoryAccountId ?? item.product.expenseAccountId
          : item.product.expenseAccountId;

      if (!debitAccountId) {
        throw new BadRequestError(`Expense or inventory account is required for product ${item.product.sku}`);
      }

      firstDebitAccountId = firstDebitAccountId ?? debitAccountId;
      journalLines.push({
        accountId: debitAccountId,
        description: item.description ?? `Purchase for ${item.product.name}`,
        debit: Number(item.quantity) * Number(item.unitCost) - Number(item.discount),
        credit: 0,
      });

      if (Number(item.taxAmount) > 0) {
        if (!item.taxRate?.taxAccountId) {
          throw new BadRequestError("Tax account is required for taxable bill items");
        }

        journalLines.push({
          accountId: item.taxRate.taxAccountId,
          description: `Tax for bill ${fullBill.billNo}`,
          debit: Number(item.taxAmount),
          credit: 0,
        });
      }
    }

    if (Number(fullBill.shippingTotal) > 0) {
      if (!firstDebitAccountId) {
        throw new BadRequestError("Expense account is required before posting shipping");
      }

      journalLines.push({
        accountId: firstDebitAccountId,
        description: `Shipping for bill ${fullBill.billNo}`,
        debit: Number(fullBill.shippingTotal),
        credit: 0,
      });
    }

    journalLines.push({
      accountId: fullBill.party.payableAccountId,
      partyId: fullBill.partyId,
      description: `Payable for bill ${fullBill.billNo}`,
      debit: 0,
      credit: Number(fullBill.grandTotal),
    });

    const debitTotal = journalLines.reduce((total, line) => total + Number(line.debit ?? 0), 0);
    const creditTotal = journalLines.reduce((total, line) => total + Number(line.credit ?? 0), 0);

    if (Math.abs(debitTotal - creditTotal) > 0.0001) {
      throw new BadRequestError("Purchase bill journal entry is not balanced");
    }

    const journalEntry = await tx.journalEntry.create({
      data: {
        firmId: req.params.firmId,
        entryNo: await nextDocumentNo(tx, req.params.firmId, "journal"),
        status: "POSTED",
        entryDate: fullBill.billDate,
        memo: `Posted purchase bill ${fullBill.billNo}`,
        sourceType: "PURCHASE_BILL",
        sourceId: fullBill.id,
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

    return tx.purchaseBill.update({
      where: { id: fullBill.id },
      data: {
        journalEntryId: journalEntry.id,
        status: fullBill.status === "DRAFT" ? "ISSUED" : fullBill.status,
      },
      select: billSelect,
    });
  });

  await invalidatePurchaseCache(req.params.firmId);
  res.json({ success: true, data: { bill } });
};

export const voidPurchaseBill: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureBillInFirm(req.params.firmId, req.params.billId);

  if (!existing.journalEntryId) {
    throw new BadRequestError("Only posted purchase bills can be voided");
  }

  const journalEntryId = existing.journalEntryId;
  assertStatusTransition(existing.status, "VOID", billTransitions, "purchase bill");

  const bill = await prisma.$transaction(async (tx) => {
    await tx.journalEntry.update({
      where: { id: journalEntryId },
      data: { status: "VOID", voidedAt: new Date() },
    });
    return tx.purchaseBill.update({
      where: { id: existing.id },
      data: { status: "VOID" },
      select: billSelect,
    });
  });
  await invalidatePurchaseCache(req.params.firmId);
  res.json({ success: true, data: { bill } });
};

export const cancelPurchaseBill: RequestHandler = async (req, res) => {
  req.body = { status: "CANCELLED" };
  return updatePurchaseBillStatus(req, res, () => undefined);
};

const printableBill = async (firmId: string, billId: string) => {
  const bill = await prisma.purchaseBill.findFirst({
    where: { id: billId, firmId },
    select: {
      ...billSelect,
      items: { select: billItemSelect, orderBy: { id: "asc" } },
      firm: { select: { id: true, name: true, legalName: true, taxId: true } },
    },
  });

  if (!bill) {
    throw new NotFoundError("Purchase bill not found");
  }

  const billFormat = await prisma.billFormat.findFirst({
    where: { firmId, type: "PURCHASE_BILL", isDefault: true },
    orderBy: { createdAt: "desc" },
  });

  return { bill, billFormat };
};

export const printPurchaseBill: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const printable = await printableBill(req.params.firmId, req.params.billId);
  res.json({ success: true, data: printable });
};

export const purchaseBillPdf: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const printable = await printableBill(req.params.firmId, req.params.billId);
  res.json({
    success: true,
    message: "PDF renderer is not configured yet",
    data: { ...printable, pdf: null },
  });
};

export const listPurchaseBillPayments: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  await ensureBillInFirm(req.params.firmId, req.params.billId);
  const payments = await prisma.paymentAllocation.findMany({
    where: { purchaseBillId: req.params.billId },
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

export const addPurchaseBillItem: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureBillInFirm(req.params.firmId, req.params.billId);
  ensureEditableBill(existing.status);
  const bill = await prisma.$transaction(async (tx) => {
    await ensureProductTarget(tx, req.params.firmId, req.body.productId, req.body.variantId, req.body.taxRateId);
    await tx.purchaseBillItem.create({
      data: {
        purchaseBillId: existing.id,
        ...(await billItemData(tx, req.params.firmId, req.body)),
      },
    });
    return recalculateBill(tx, existing.id);
  });
  await invalidatePurchaseCache(req.params.firmId);
  res.status(201).json({ success: true, data: { bill } });
};

export const updatePurchaseBillItem: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureBillInFirm(req.params.firmId, req.params.billId);
  ensureEditableBill(existing.status);
  const bill = await prisma.$transaction(async (tx) => {
    const item = await tx.purchaseBillItem.findFirst({
      where: { id: req.params.itemId, purchaseBillId: existing.id },
    });

    if (!item) {
      throw new NotFoundError("Purchase bill item not found");
    }

    const nextItem = { ...item, ...req.body };
    await ensureProductTarget(
      tx,
      req.params.firmId,
      nextItem.productId,
      nextItem.variantId,
      nextItem.taxRateId
    );
    await tx.purchaseBillItem.update({
      where: { id: item.id },
      data: await billItemData(tx, req.params.firmId, nextItem),
    });
    return recalculateBill(tx, existing.id);
  });
  await invalidatePurchaseCache(req.params.firmId);
  res.json({ success: true, data: { bill } });
};

export const deletePurchaseBillItem: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureBillInFirm(req.params.firmId, req.params.billId);
  ensureEditableBill(existing.status);
  const bill = await prisma.$transaction(async (tx) => {
    const item = await tx.purchaseBillItem.findFirst({
      where: { id: req.params.itemId, purchaseBillId: existing.id },
      select: { id: true },
    });

    if (!item) {
      throw new NotFoundError("Purchase bill item not found");
    }

    await tx.purchaseBillItem.delete({ where: { id: item.id } });
    return recalculateBill(tx, existing.id);
  });
  await invalidatePurchaseCache(req.params.firmId);
  res.json({ success: true, message: "Purchase bill item deleted", data: { bill } });
};

export const replacePurchaseBillItems: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureBillInFirm(req.params.firmId, req.params.billId);
  ensureEditableBill(existing.status);
  const bill = await prisma.$transaction(async (tx) => {
    await tx.purchaseBillItem.deleteMany({ where: { purchaseBillId: existing.id } });
    for (const item of req.body.items) {
      await ensureProductTarget(tx, req.params.firmId, item.productId, item.variantId, item.taxRateId);
      await tx.purchaseBillItem.create({
        data: {
          purchaseBillId: existing.id,
          ...(await billItemData(tx, req.params.firmId, item)),
        },
      });
    }
    return recalculateBill(tx, existing.id);
  });
  await invalidatePurchaseCache(req.params.firmId);
  res.json({ success: true, data: { bill } });
};
