import type { RequestHandler } from "express";
import { Prisma, prisma } from "@repo/database";
import { cache } from "../services/cache.service";
import { ensureAuthUser, requireFirmMember, requireFirmOwner } from "../services/firmAccess.service";
import { BadRequestError, ConflictError, NotFoundError } from "../utils/apiError";

const CACHE_TTL_SECONDS = 45;

type CachedPage<T> = {
  data: T;
  meta: ReturnType<typeof paginationMeta>;
};

type AllocationInput = {
  salesInvoiceId?: string;
  purchaseBillId?: string;
  amount?: string | number;
};

type CreateAllocationInput = AllocationInput & {
  amount: string | number;
};

const paymentSelect = {
  id: true,
  firmId: true,
  partyId: true,
  accountId: true,
  journalEntryId: true,
  direction: true,
  method: true,
  status: true,
  paymentNo: true,
  paidAt: true,
  amount: true,
  referenceNo: true,
  notes: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  party: { select: { id: true, displayName: true, email: true, phone: true } },
  account: { select: { id: true, code: true, name: true, type: true } },
  journalEntry: { select: { id: true, entryNo: true, status: true } },
};

const allocationSelect = {
  id: true,
  paymentId: true,
  salesInvoiceId: true,
  purchaseBillId: true,
  amount: true,
  createdAt: true,
  salesInvoice: { select: { id: true, invoiceNo: true, grandTotal: true, balanceDue: true } },
  purchaseBill: { select: { id: true, billNo: true, grandTotal: true, balanceDue: true } },
};

const accountSelect = {
  id: true,
  firmId: true,
  parentId: true,
  code: true,
  name: true,
  type: true,
  normalBalance: true,
  isSystem: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
};

const paymentCachePrefix = (firmId: string) => `firm:${firmId}:payments:`;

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
    if (error.code === "P2002") throw new ConflictError(conflictMessage);
    if (error.code === "P2025") throw new NotFoundError("Resource not found");
  }
  throw error;
};

const invalidatePaymentCaches = async (firmId: string) => {
  await cache.delByPrefix(paymentCachePrefix(firmId));
  await cache.delByPrefix(`firm:${firmId}:sales:`);
  await cache.delByPrefix(`firm:${firmId}:purchases:`);
  await cache.delByPrefix(`firm:${firmId}:accounting:`);
};

const nextPaymentNo = async (tx: Prisma.TransactionClient, firmId: string) => {
  const count = await tx.payment.count({ where: { firmId } });
  return `PAY-${String(count + 1).padStart(6, "0")}`;
};

const nextJournalEntryNo = async (tx: Prisma.TransactionClient, firmId: string) => {
  const count = await tx.journalEntry.count({ where: { firmId } });
  return `JE-${String(count + 1).padStart(6, "0")}`;
};

const ensurePaymentInFirm = async (firmId: string, paymentId: string) => {
  const payment = await prisma.payment.findFirst({
    where: { id: paymentId, firmId },
    select: { id: true, firmId: true, direction: true, status: true, journalEntryId: true },
  });
  if (!payment) throw new NotFoundError("Payment not found");
  return payment;
};

const paymentTransitions: Record<string, string[]> = {
  PENDING: ["CLEARED", "FAILED", "CANCELLED"],
  FAILED: ["PENDING", "CANCELLED"],
};

const assertPaymentTransition = (current: string, next: string) => {
  if (current === next) {
    throw new BadRequestError(`Payment is already ${next}`);
  }

  if (!paymentTransitions[current]?.includes(next)) {
    throw new BadRequestError(`Cannot transition payment from ${current} to ${next}`);
  }
};

const ensureAssetAccount = async (firmId: string, accountId: string) => {
  const account = await prisma.account.findFirst({
    where: { id: accountId, firmId, type: "ASSET", isActive: true },
    select: { id: true },
  });
  if (!account) throw new BadRequestError("Payment account must be an active asset account");
};

const ensurePartyInFirm = async (firmId: string, partyId?: string | null) => {
  if (!partyId) return;
  const party = await prisma.party.findFirst({
    where: { id: partyId, firmId },
    select: { id: true },
  });
  if (!party) throw new BadRequestError("Party does not belong to this firm");
};

const recalculateSalesInvoice = async (tx: Prisma.TransactionClient, invoiceId: string) => {
  const invoice = await tx.salesInvoice.findUnique({
    where: { id: invoiceId },
    select: { id: true, grandTotal: true, status: true },
  });
  if (!invoice) return;
  if (["CANCELLED", "VOID"].includes(invoice.status)) return;
  const allocations = await tx.paymentAllocation.findMany({
    where: { salesInvoiceId: invoiceId },
    select: { amount: true, payment: { select: { status: true } } },
  });
  const paid = allocations
    .filter((allocation) => allocation.payment.status !== "CANCELLED")
    .reduce((total, allocation) => total + Number(allocation.amount), 0);
  const balanceDue = Math.max(Number(invoice.grandTotal) - paid, 0);
  const status = balanceDue <= 0 ? "PAID" : paid > 0 ? "PARTIALLY_PAID" : invoice.status;
  await tx.salesInvoice.update({ where: { id: invoiceId }, data: { balanceDue, status } });
};

const recalculatePurchaseBill = async (tx: Prisma.TransactionClient, billId: string) => {
  const bill = await tx.purchaseBill.findUnique({
    where: { id: billId },
    select: { id: true, grandTotal: true, status: true },
  });
  if (!bill) return;
  if (["CANCELLED", "VOID"].includes(bill.status)) return;
  const allocations = await tx.paymentAllocation.findMany({
    where: { purchaseBillId: billId },
    select: { amount: true, payment: { select: { status: true } } },
  });
  const paid = allocations
    .filter((allocation) => allocation.payment.status !== "CANCELLED")
    .reduce((total, allocation) => total + Number(allocation.amount), 0);
  const balanceDue = Math.max(Number(bill.grandTotal) - paid, 0);
  const status = balanceDue <= 0 ? "PAID" : paid > 0 ? "PARTIALLY_PAID" : bill.status;
  await tx.purchaseBill.update({ where: { id: billId }, data: { balanceDue, status } });
};

const validateAllocationTarget = async (
  tx: Prisma.TransactionClient,
  firmId: string,
  direction: "IN" | "OUT",
  allocation: CreateAllocationInput
) => {
  if (direction === "IN") {
    if (!allocation.salesInvoiceId || allocation.purchaseBillId) {
      throw new BadRequestError("Incoming payments can only allocate to sales invoices");
    }
    const invoice = await tx.salesInvoice.findFirst({
      where: { id: allocation.salesInvoiceId, firmId },
      select: { id: true, partyId: true, balanceDue: true },
    });
    if (!invoice) throw new BadRequestError("Sales invoice does not belong to this firm");
    return { partyId: invoice.partyId, outstanding: Number(invoice.balanceDue) };
  }

  if (!allocation.purchaseBillId || allocation.salesInvoiceId) {
    throw new BadRequestError("Outgoing payments can only allocate to purchase bills");
  }
  const bill = await tx.purchaseBill.findFirst({
    where: { id: allocation.purchaseBillId, firmId },
    select: { id: true, partyId: true, balanceDue: true },
  });
  if (!bill) throw new BadRequestError("Purchase bill does not belong to this firm");
  return { partyId: bill.partyId, outstanding: Number(bill.balanceDue) };
};

const createAllocation = async (
  tx: Prisma.TransactionClient,
  firmId: string,
  paymentId: string,
  direction: "IN" | "OUT",
  allocation: CreateAllocationInput
) => {
  const target = await validateAllocationTarget(tx, firmId, direction, allocation);
  const payment = await tx.payment.findFirst({
    where: { id: paymentId, firmId },
    select: { amount: true },
  });

  if (!payment) {
    throw new NotFoundError("Payment not found");
  }

  const existingPaymentAllocations = await tx.paymentAllocation.findMany({
    where: { paymentId },
    select: { amount: true },
  });
  const allocatedForPayment = existingPaymentAllocations.reduce(
    (total, existing) => total + Number(existing.amount),
    0
  );

  if (allocatedForPayment + Number(allocation.amount) > Number(payment.amount)) {
    throw new BadRequestError("Payment allocations cannot exceed the payment amount");
  }

  if (Number(allocation.amount) > target.outstanding) {
    throw new BadRequestError("Allocation amount cannot exceed document outstanding balance");
  }

  const created = await tx.paymentAllocation.create({
    data: {
      paymentId,
      salesInvoiceId: allocation.salesInvoiceId,
      purchaseBillId: allocation.purchaseBillId,
      amount: allocation.amount,
    },
    select: allocationSelect,
  });
  if (created.salesInvoiceId) await recalculateSalesInvoice(tx, created.salesInvoiceId);
  if (created.purchaseBillId) await recalculatePurchaseBill(tx, created.purchaseBillId);
  return created;
};

export const createPayment: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const member = await requireFirmOwner(req.params.firmId, user.id);
  await ensureAssetAccount(req.params.firmId, req.body.accountId);
  await ensurePartyInFirm(req.params.firmId, req.body.partyId);

  try {
    const payment = await prisma.$transaction(async (tx) => {
      const paymentNo = req.body.paymentNo ?? (await nextPaymentNo(tx, req.params.firmId));
      const created = await tx.payment.create({
        data: {
          firmId: req.params.firmId,
          partyId: req.body.partyId,
          accountId: req.body.accountId,
          direction: req.body.direction,
          method: req.body.method,
          status: req.body.status,
          paymentNo,
          paidAt: req.body.paidAt,
          amount: req.body.amount,
          referenceNo: req.body.referenceNo,
          notes: req.body.notes,
          createdById: member.id,
        },
        select: { id: true, direction: true },
      });
      for (const allocation of req.body.allocations ?? []) {
        await createAllocation(tx, req.params.firmId, created.id, created.direction, allocation);
      }
      return tx.payment.findUniqueOrThrow({ where: { id: created.id }, select: paymentSelect });
    });
    await invalidatePaymentCaches(req.params.firmId);
    res.status(201).json({ success: true, data: { payment } });
  } catch (error) {
    mapPrismaError(error, "Payment number already exists for this firm");
  }
};

export const listPayments: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const { page, limit, skip } = getPagination(req);
  const { direction, status, partyId, accountId } = req.query as {
    direction?: "IN" | "OUT";
    status?: "PENDING" | "CLEARED" | "FAILED" | "CANCELLED";
    partyId?: string;
    accountId?: string;
  };
  const cacheKey = `${paymentCachePrefix(req.params.firmId)}list:page:${page}:limit:${limit}:direction:${direction ?? "all"}:status:${status ?? "all"}:party:${partyId ?? "all"}:account:${accountId ?? "all"}`;
  const cached = await cache.getJson<CachedPage<{ payments: unknown }>>(cacheKey);
  if (cached) return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  const where: Prisma.PaymentWhereInput = {
    firmId: req.params.firmId,
    ...(direction ? { direction } : {}),
    ...(status ? { status } : {}),
    ...(partyId ? { partyId } : {}),
    ...(accountId ? { accountId } : {}),
  };
  const [payments, total] = await prisma.$transaction([
    prisma.payment.findMany({ where, select: paymentSelect, orderBy: { paidAt: "desc" }, skip, take: limit }),
    prisma.payment.count({ where }),
  ]);
  const data = { payments };
  const meta = paginationMeta(page, limit, total);
  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);
  res.json({ success: true, data, meta });
};

export const getPayment: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const payment = await prisma.payment.findFirst({
    where: { id: req.params.paymentId, firmId: req.params.firmId },
    select: { ...paymentSelect, allocations: { select: allocationSelect, orderBy: { createdAt: "asc" } } },
  });
  if (!payment) throw new NotFoundError("Payment not found");
  res.json({ success: true, data: { payment } });
};

export const updatePayment: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensurePaymentInFirm(req.params.firmId, req.params.paymentId);
  if (existing.journalEntryId) throw new BadRequestError("Posted payments cannot be modified");
  if (req.body.status !== undefined) assertPaymentTransition(existing.status, req.body.status);
  if (req.body.accountId) await ensureAssetAccount(req.params.firmId, req.body.accountId);
  await ensurePartyInFirm(req.params.firmId, req.body.partyId);
  try {
    const payment = await prisma.payment.update({
      where: { id: existing.id },
      data: {
        ...(req.body.partyId !== undefined ? { partyId: req.body.partyId } : {}),
        ...(req.body.accountId !== undefined ? { accountId: req.body.accountId } : {}),
        ...(req.body.direction !== undefined ? { direction: req.body.direction } : {}),
        ...(req.body.method !== undefined ? { method: req.body.method } : {}),
        ...(req.body.status !== undefined ? { status: req.body.status } : {}),
        ...(req.body.paymentNo !== undefined ? { paymentNo: req.body.paymentNo } : {}),
        ...(req.body.paidAt !== undefined ? { paidAt: req.body.paidAt } : {}),
        ...(req.body.amount !== undefined ? { amount: req.body.amount } : {}),
        ...(req.body.referenceNo !== undefined ? { referenceNo: req.body.referenceNo } : {}),
        ...(req.body.notes !== undefined ? { notes: req.body.notes } : {}),
      },
      select: paymentSelect,
    });
    await invalidatePaymentCaches(req.params.firmId);
    res.json({ success: true, data: { payment } });
  } catch (error) {
    mapPrismaError(error, "Payment number already exists for this firm");
  }
};

export const deletePayment: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensurePaymentInFirm(req.params.firmId, req.params.paymentId);
  if (existing.journalEntryId) throw new BadRequestError("Posted payments cannot be cancelled");
  assertPaymentTransition(existing.status, "CANCELLED");
  const payment = await prisma.$transaction(async (tx) => {
    const allocations = await tx.paymentAllocation.findMany({
      where: { paymentId: existing.id },
      select: { salesInvoiceId: true, purchaseBillId: true },
    });
    const updated = await tx.payment.update({
      where: { id: existing.id },
      data: { status: "CANCELLED" },
      select: paymentSelect,
    });
    for (const allocation of allocations) {
      if (allocation.salesInvoiceId) await recalculateSalesInvoice(tx, allocation.salesInvoiceId);
      if (allocation.purchaseBillId) await recalculatePurchaseBill(tx, allocation.purchaseBillId);
    }
    return updated;
  });
  await invalidatePaymentCaches(req.params.firmId);
  res.json({ success: true, message: "Payment cancelled", data: { payment } });
};

export const clearPayment: RequestHandler = async (req, res) => {
  req.body = { status: "CLEARED" };
  return updatePayment(req, res, () => undefined);
};

export const cancelPayment: RequestHandler = async (req, res) => deletePayment(req, res, () => undefined);

export const postPayment: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const member = await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensurePaymentInFirm(req.params.firmId, req.params.paymentId);
  if (existing.journalEntryId) throw new ConflictError("Payment has already been posted");
  const payment = await prisma.$transaction(async (tx) => {
    const fullPayment = await tx.payment.findFirst({
      where: { id: existing.id, firmId: req.params.firmId },
      include: { party: true, account: true },
    });
    if (!fullPayment) throw new NotFoundError("Payment not found");
    if (!fullPayment.party) throw new BadRequestError("Party is required before posting payment");
    if (fullPayment.account.type !== "ASSET") throw new BadRequestError("Payment account must be an asset account");
    const partyAccountId =
      fullPayment.direction === "IN"
        ? fullPayment.party.receivableAccountId
        : fullPayment.party.payableAccountId;
    if (!partyAccountId) {
      throw new BadRequestError(
        fullPayment.direction === "IN"
          ? "Party receivable account is required before posting"
          : "Party payable account is required before posting"
      );
    }
    const journalEntry = await tx.journalEntry.create({
      data: {
        firmId: req.params.firmId,
        entryNo: await nextJournalEntryNo(tx, req.params.firmId),
        status: "POSTED",
        entryDate: fullPayment.paidAt,
        memo: `Posted payment ${fullPayment.paymentNo}`,
        sourceType: "PAYMENT",
        sourceId: fullPayment.id,
        createdById: member.id,
        postedAt: new Date(),
        lines: {
          create:
            fullPayment.direction === "IN"
              ? [
                {
                  accountId: fullPayment.accountId,
                  partyId: fullPayment.partyId,
                  description: `Payment received ${fullPayment.paymentNo}`,
                  debit: fullPayment.amount,
                  credit: 0,
                },
                {
                  accountId: partyAccountId,
                  partyId: fullPayment.partyId,
                  description: `Receivable cleared ${fullPayment.paymentNo}`,
                  debit: 0,
                  credit: fullPayment.amount,
                },
              ]
              : [
                {
                  accountId: partyAccountId,
                  partyId: fullPayment.partyId,
                  description: `Payable cleared ${fullPayment.paymentNo}`,
                  debit: fullPayment.amount,
                  credit: 0,
                },
                {
                  accountId: fullPayment.accountId,
                  partyId: fullPayment.partyId,
                  description: `Payment made ${fullPayment.paymentNo}`,
                  debit: 0,
                  credit: fullPayment.amount,
                },
              ],
        },
      },
      select: { id: true },
    });
    return tx.payment.update({
      where: { id: fullPayment.id },
      data: { journalEntryId: journalEntry.id, status: "CLEARED" },
      select: paymentSelect,
    });
  });
  await invalidatePaymentCaches(req.params.firmId);
  res.json({ success: true, data: { payment } });
};

export const createAllocationForPayment: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const payment = await ensurePaymentInFirm(req.params.firmId, req.params.paymentId);
  const allocation = await prisma.$transaction((tx) =>
    createAllocation(tx, req.params.firmId, payment.id, payment.direction, req.body)
  );
  await invalidatePaymentCaches(req.params.firmId);
  res.status(201).json({ success: true, data: { allocation } });
};

export const listPaymentAllocations: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  await ensurePaymentInFirm(req.params.firmId, req.params.paymentId);
  const allocations = await prisma.paymentAllocation.findMany({
    where: { paymentId: req.params.paymentId },
    select: allocationSelect,
    orderBy: { createdAt: "asc" },
  });
  res.json({ success: true, data: { allocations } });
};

export const updatePaymentAllocation: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const payment = await ensurePaymentInFirm(req.params.firmId, req.params.paymentId);
  const allocation = await prisma.$transaction(async (tx) => {
    const existing = await tx.paymentAllocation.findFirst({
      where: { id: req.params.allocationId, paymentId: payment.id },
      select: { id: true, salesInvoiceId: true, purchaseBillId: true, amount: true },
    });
    if (!existing) throw new NotFoundError("Payment allocation not found");
    const nextAllocation = { ...existing, ...req.body };
    const target = await validateAllocationTarget(tx, req.params.firmId, payment.direction, nextAllocation);
    const paymentRow = await tx.payment.findFirst({
      where: { id: payment.id, firmId: req.params.firmId },
      select: { amount: true },
    });

    if (!paymentRow) throw new NotFoundError("Payment not found");

    const otherAllocations = await tx.paymentAllocation.findMany({
      where: { paymentId: payment.id, id: { not: existing.id } },
      select: { amount: true },
    });
    const otherTotal = otherAllocations.reduce((total, allocation) => total + Number(allocation.amount), 0);
    const nextAmount = Number(nextAllocation.amount);

    if (otherTotal + nextAmount > Number(paymentRow.amount)) {
      throw new BadRequestError("Payment allocations cannot exceed the payment amount");
    }

    const sameTarget =
      existing.salesInvoiceId === nextAllocation.salesInvoiceId &&
      existing.purchaseBillId === nextAllocation.purchaseBillId;
    const maxTargetAmount = target.outstanding + (sameTarget ? Number(existing.amount) : 0);

    if (nextAmount > maxTargetAmount) {
      throw new BadRequestError("Allocation amount cannot exceed document outstanding balance");
    }

    const updated = await tx.paymentAllocation.update({
      where: { id: existing.id },
      data: {
        ...(req.body.salesInvoiceId !== undefined ? { salesInvoiceId: req.body.salesInvoiceId } : {}),
        ...(req.body.purchaseBillId !== undefined ? { purchaseBillId: req.body.purchaseBillId } : {}),
        ...(req.body.amount !== undefined ? { amount: req.body.amount } : {}),
      },
      select: allocationSelect,
    });
    for (const id of [existing.salesInvoiceId, updated.salesInvoiceId]) if (id) await recalculateSalesInvoice(tx, id);
    for (const id of [existing.purchaseBillId, updated.purchaseBillId]) if (id) await recalculatePurchaseBill(tx, id);
    return updated;
  });
  await invalidatePaymentCaches(req.params.firmId);
  res.json({ success: true, data: { allocation } });
};

export const deletePaymentAllocation: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const payment = await ensurePaymentInFirm(req.params.firmId, req.params.paymentId);
  await prisma.$transaction(async (tx) => {
    const existing = await tx.paymentAllocation.findFirst({
      where: { id: req.params.allocationId, paymentId: payment.id },
      select: { id: true, salesInvoiceId: true, purchaseBillId: true },
    });
    if (!existing) throw new NotFoundError("Payment allocation not found");
    await tx.paymentAllocation.delete({ where: { id: existing.id } });
    if (existing.salesInvoiceId) await recalculateSalesInvoice(tx, existing.salesInvoiceId);
    if (existing.purchaseBillId) await recalculatePurchaseBill(tx, existing.purchaseBillId);
  });
  await invalidatePaymentCaches(req.params.firmId);
  res.json({ success: true, message: "Payment allocation deleted" });
};

export const listReceivables: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const invoices = await prisma.salesInvoice.findMany({
    where: { firmId: req.params.firmId, balanceDue: { gt: 0 }, status: { notIn: ["CANCELLED", "VOID"] } },
    select: { id: true, invoiceNo: true, invoiceDate: true, dueDate: true, grandTotal: true, balanceDue: true, party: { select: { id: true, displayName: true } } },
    orderBy: { dueDate: "asc" },
  });
  res.json({ success: true, data: { receivables: invoices } });
};

export const listPayables: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const bills = await prisma.purchaseBill.findMany({
    where: { firmId: req.params.firmId, balanceDue: { gt: 0 }, status: { notIn: ["CANCELLED", "VOID"] } },
    select: { id: true, billNo: true, supplierBillNo: true, billDate: true, dueDate: true, grandTotal: true, balanceDue: true, party: { select: { id: true, displayName: true } } },
    orderBy: { dueDate: "asc" },
  });
  res.json({ success: true, data: { payables: bills } });
};

const agingBucket = (dueDate: Date | null, now = new Date()) => {
  if (!dueDate) return "unbucketed";
  const days = Math.floor((now.getTime() - dueDate.getTime()) / (24 * 60 * 60 * 1000));
  if (days <= 0) return "current";
  if (days <= 30) return "1_30";
  if (days <= 60) return "31_60";
  if (days <= 90) return "61_90";
  return "90_plus";
};

const emptyAging = () => ({ current: 0, "1_30": 0, "31_60": 0, "61_90": 0, "90_plus": 0, unbucketed: 0 });

export const getReceivablesAging: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const invoices = await prisma.salesInvoice.findMany({
    where: { firmId: req.params.firmId, balanceDue: { gt: 0 }, status: { notIn: ["CANCELLED", "VOID"] } },
    select: { dueDate: true, balanceDue: true },
  });
  const aging = emptyAging();
  for (const invoice of invoices) aging[agingBucket(invoice.dueDate) as keyof typeof aging] += Number(invoice.balanceDue);
  res.json({ success: true, data: { aging } });
};

export const getPayablesAging: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const bills = await prisma.purchaseBill.findMany({
    where: { firmId: req.params.firmId, balanceDue: { gt: 0 }, status: { notIn: ["CANCELLED", "VOID"] } },
    select: { dueDate: true, balanceDue: true },
  });
  const aging = emptyAging();
  for (const bill of bills) aging[agingBucket(bill.dueDate) as keyof typeof aging] += Number(bill.balanceDue);
  res.json({ success: true, data: { aging } });
};

export const listBankingAccounts: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const accounts = await prisma.account.findMany({
    where: { firmId: req.params.firmId, type: "ASSET", isActive: true },
    select: accountSelect,
    orderBy: { code: "asc" },
  });
  res.json({ success: true, data: { accounts } });
};

export const createBankingAccount: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  try {
    const account = await prisma.account.create({
      data: { firmId: req.params.firmId, type: "ASSET", isActive: true, ...req.body },
      select: accountSelect,
    });
    await invalidatePaymentCaches(req.params.firmId);
    res.status(201).json({ success: true, data: { account } });
  } catch (error) {
    mapPrismaError(error, "Account code already exists for this firm");
  }
};

export const listBankingTransactions: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const payments = await prisma.payment.findMany({
    where: { firmId: req.params.firmId, account: { type: "ASSET" } },
    select: paymentSelect,
    orderBy: { paidAt: "desc" },
  });
  res.json({ success: true, data: { transactions: payments } });
};

export const getCashflow: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const payments = await prisma.payment.findMany({
    where: { firmId: req.params.firmId, status: { not: "CANCELLED" } },
    select: { direction: true, amount: true, method: true },
  });
  const inflow = payments
    .filter((payment) => payment.direction === "IN")
    .reduce((total, payment) => total + Number(payment.amount), 0);
  const outflow = payments
    .filter((payment) => payment.direction === "OUT")
    .reduce((total, payment) => total + Number(payment.amount), 0);
  res.json({ success: true, data: { cashflow: { inflow, outflow, net: inflow - outflow } } });
};
