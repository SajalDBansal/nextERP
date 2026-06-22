import type { RequestHandler } from "express";
import { Prisma, prisma } from "@repo/database";
import { cache } from "../services/cache.service";
import { storeFileAsset } from "../services/fileAsset.service";
import { ensureAuthUser, requireFirmMember, requireFirmOwner } from "../services/firmAccess.service";
import { renderReportPdf } from "../services/pdfReport.service";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, NotImplementedError } from "../utils/apiError";

const CACHE_TTL_SECONDS = 60;

type DateQuery = { from?: Date; to?: Date; page?: number; limit?: number };
type CachedPage<T> = { data: T; meta: ReturnType<typeof paginationMeta> };

const reportViewSelect = {
  id: true,
  firmId: true,
  name: true,
  type: true,
  filters: true,
  columns: true,
  isShared: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  createdBy: { select: { id: true, user: { select: { id: true, name: true, email: true } } } },
};

const reportsCachePrefix = (firmId: string) => `firm:${firmId}:reports:`;

const getPagination = (req: Parameters<RequestHandler>[0]) => {
  const page = Number(req.query.page ?? 1);
  const limit = Number(req.query.limit ?? 50);
  return { page, limit, skip: (page - 1) * limit };
};

const paginationMeta = (page: number, limit: number, total: number) => ({
  page,
  limit,
  total,
  pages: Math.ceil(total / limit),
});

const invalidateReportsCache = async (firmId: string) => {
  await cache.delByPrefix(reportsCachePrefix(firmId));
};

const mapPrismaError = (error: unknown, conflictMessage: string): never => {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") throw new ConflictError(conflictMessage);
    if (error.code === "P2025") throw new NotFoundError("Resource not found");
  }
  throw error;
};

const dateWhere = (field: string, query: DateQuery) =>
  query.from || query.to
    ? {
      [field]: {
        ...(query.from ? { gte: query.from } : {}),
        ...(query.to ? { lte: query.to } : {}),
      },
    }
    : {};

const round = (value: number) => Math.round(value * 10000) / 10000;
const supportedExportTypes = new Set(["sales", "purchases", "inventory", "accounts", "tax", "discounts", "audit"]);
const toInputJson = (value: unknown) =>
  JSON.parse(JSON.stringify(value ?? null)) as Prisma.InputJsonValue;

export const createReportView: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const member = await requireFirmMember(req.params.firmId, user.id);
  try {
    const reportView = await prisma.reportView.create({
      data: {
        firmId: req.params.firmId,
        name: req.body.name,
        type: req.body.type,
        filters: req.body.filters,
        columns: req.body.columns,
        isShared: req.body.isShared,
        createdById: member.id,
      },
      select: reportViewSelect,
    });
    await invalidateReportsCache(req.params.firmId);
    res.status(201).json({ success: true, data: { reportView } });
  } catch (error) {
    mapPrismaError(error, "Report view name already exists for this firm");
  }
};

export const listReportViews: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const member = await requireFirmMember(req.params.firmId, user.id);
  const { page, limit, skip } = getPagination(req);
  const type = req.query.type as
    | "INVENTORY"
    | "SALES"
    | "PURCHASES"
    | "ACCOUNTS"
    | "TAX"
    | "AUDIT"
    | undefined;
  const where: Prisma.ReportViewWhereInput = {
    firmId: req.params.firmId,
    ...(type ? { type } : {}),
    OR: [{ isShared: true }, { createdById: member.id }],
  };
  const [reportViews, total] = await prisma.$transaction([
    prisma.reportView.findMany({
      where,
      select: reportViewSelect,
      orderBy: { updatedAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.reportView.count({ where }),
  ]);
  res.json({ success: true, data: { reportViews }, meta: paginationMeta(page, limit, total) });
};

export const getReportView: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const member = await requireFirmMember(req.params.firmId, user.id);
  const reportView = await prisma.reportView.findFirst({
    where: {
      id: req.params.reportViewId,
      firmId: req.params.firmId,
      OR: [{ isShared: true }, { createdById: member.id }],
    },
    select: reportViewSelect,
  });
  if (!reportView) throw new NotFoundError("Report view not found");
  res.json({ success: true, data: { reportView } });
};

const ensureReportViewWritable = async (firmId: string, reportViewId: string, userId: string) => {
  const member = await requireFirmMember(firmId, userId);
  const reportView = await prisma.reportView.findFirst({
    where: { id: reportViewId, firmId },
    select: { id: true, createdById: true, firm: { select: { createdById: true } } },
  });
  if (!reportView) throw new NotFoundError("Report view not found");
  if (reportView.createdById !== member.id && reportView.firm.createdById !== userId) {
    throw new ForbiddenError("Only the creator or firm owner can modify this report view");
  }
  return reportView;
};

export const updateReportView: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const existing = await ensureReportViewWritable(req.params.firmId, req.params.reportViewId, user.id);
  try {
    const reportView = await prisma.reportView.update({
      where: { id: existing.id },
      data: {
        ...(req.body.name !== undefined ? { name: req.body.name } : {}),
        ...(req.body.type !== undefined ? { type: req.body.type } : {}),
        ...(req.body.filters !== undefined ? { filters: req.body.filters } : {}),
        ...(req.body.columns !== undefined ? { columns: req.body.columns } : {}),
        ...(req.body.isShared !== undefined ? { isShared: req.body.isShared } : {}),
      },
      select: reportViewSelect,
    });
    await invalidateReportsCache(req.params.firmId);
    res.json({ success: true, data: { reportView } });
  } catch (error) {
    mapPrismaError(error, "Report view name already exists for this firm");
  }
};

export const deleteReportView: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const existing = await ensureReportViewWritable(req.params.firmId, req.params.reportViewId, user.id);
  await prisma.reportView.delete({ where: { id: existing.id } });
  await invalidateReportsCache(req.params.firmId);
  res.json({ success: true, message: "Report view deleted" });
};

const cacheReport = async <T>(firmId: string, key: string, producer: () => Promise<T>) => {
  const cacheKey = `${reportsCachePrefix(firmId)}${key}`;
  const cached = await cache.getJson<T>(cacheKey);
  if (cached) return { data: cached, cached: true };
  const data = await producer();
  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);
  return { data, cached: false };
};

const salesReport = async (firmId: string, query: DateQuery) => {
  const invoices = await prisma.salesInvoice.findMany({
    where: {
      firmId,
      status: { notIn: ["CANCELLED", "VOID"] },
      ...dateWhere("invoiceDate", query),
    },
    select: {
      id: true,
      invoiceNo: true,
      invoiceDate: true,
      subtotal: true,
      taxTotal: true,
      discountTotal: true,
      grandTotal: true,
      balanceDue: true,
      party: { select: { id: true, displayName: true } },
    },
    orderBy: { invoiceDate: "desc" },
  });
  return {
    invoices,
    summary: {
      count: invoices.length,
      subtotal: round(invoices.reduce((total, row) => total + Number(row.subtotal), 0)),
      taxTotal: round(invoices.reduce((total, row) => total + Number(row.taxTotal), 0)),
      discountTotal: round(invoices.reduce((total, row) => total + Number(row.discountTotal), 0)),
      grandTotal: round(invoices.reduce((total, row) => total + Number(row.grandTotal), 0)),
      balanceDue: round(invoices.reduce((total, row) => total + Number(row.balanceDue), 0)),
    },
  };
};

export const getSalesReport: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const result = await cacheReport(req.params.firmId, `sales:${JSON.stringify(req.query)}`, () =>
    salesReport(req.params.firmId, req.query as DateQuery)
  );
  res.json({ success: true, data: result.data, ...(result.cached ? { meta: { cached: true } } : {}) });
};

export const getSalesByProductReport: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const items = await prisma.salesInvoiceItem.findMany({
    where: {
      salesInvoice: {
        firmId: req.params.firmId,
        status: { notIn: ["CANCELLED", "VOID"] },
        ...dateWhere("invoiceDate", req.query as DateQuery),
      },
    },
    select: { quantity: true, lineTotal: true, product: { select: { id: true, sku: true, name: true } } },
  });
  const rows = new Map<string, { product: unknown; quantity: number; total: number }>();
  for (const item of items) {
    const row = rows.get(item.product.id) ?? { product: item.product, quantity: 0, total: 0 };
    row.quantity += Number(item.quantity);
    row.total += Number(item.lineTotal);
    rows.set(item.product.id, row);
  }
  res.json({ success: true, data: { products: Array.from(rows.values()) } });
};

export const getSalesByPartyReport: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const invoices = await prisma.salesInvoice.findMany({
    where: { firmId: req.params.firmId, status: { notIn: ["CANCELLED", "VOID"] }, ...dateWhere("invoiceDate", req.query as DateQuery) },
    select: { grandTotal: true, balanceDue: true, party: { select: { id: true, displayName: true } } },
  });
  const rows = new Map<string, { party: unknown; total: number; balanceDue: number; count: number }>();
  for (const invoice of invoices) {
    const row = rows.get(invoice.party.id) ?? { party: invoice.party, total: 0, balanceDue: 0, count: 0 };
    row.count += 1;
    row.total += Number(invoice.grandTotal);
    row.balanceDue += Number(invoice.balanceDue);
    rows.set(invoice.party.id, row);
  }
  res.json({ success: true, data: { parties: Array.from(rows.values()) } });
};

export const getSalesTaxReport: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const items = await prisma.salesInvoiceItem.findMany({
    where: { salesInvoice: { firmId: req.params.firmId, status: { notIn: ["CANCELLED", "VOID"] }, ...dateWhere("invoiceDate", req.query as DateQuery) } },
    select: { taxAmount: true, taxRate: { select: { id: true, name: true, rate: true } } },
  });
  const rows = new Map<string, { taxRate: unknown; taxAmount: number }>();
  for (const item of items) {
    const key = item.taxRate?.id ?? "none";
    const row = rows.get(key) ?? { taxRate: item.taxRate ?? null, taxAmount: 0 };
    row.taxAmount += Number(item.taxAmount);
    rows.set(key, row);
  }
  res.json({ success: true, data: { taxes: Array.from(rows.values()) } });
};

const purchasesReport = async (firmId: string, query: DateQuery) => {
  const bills = await prisma.purchaseBill.findMany({
    where: { firmId, status: { notIn: ["CANCELLED", "VOID"] }, ...dateWhere("billDate", query) },
    select: {
      id: true,
      billNo: true,
      supplierBillNo: true,
      billDate: true,
      subtotal: true,
      taxTotal: true,
      discountTotal: true,
      grandTotal: true,
      balanceDue: true,
      party: { select: { id: true, displayName: true } },
    },
    orderBy: { billDate: "desc" },
  });
  return {
    bills,
    summary: {
      count: bills.length,
      subtotal: round(bills.reduce((total, row) => total + Number(row.subtotal), 0)),
      taxTotal: round(bills.reduce((total, row) => total + Number(row.taxTotal), 0)),
      discountTotal: round(bills.reduce((total, row) => total + Number(row.discountTotal), 0)),
      grandTotal: round(bills.reduce((total, row) => total + Number(row.grandTotal), 0)),
      balanceDue: round(bills.reduce((total, row) => total + Number(row.balanceDue), 0)),
    },
  };
};

export const getPurchasesReport: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const result = await cacheReport(req.params.firmId, `purchases:${JSON.stringify(req.query)}`, () =>
    purchasesReport(req.params.firmId, req.query as DateQuery)
  );
  res.json({ success: true, data: result.data, ...(result.cached ? { meta: { cached: true } } : {}) });
};

export const getPurchasesByProductReport: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const items = await prisma.purchaseBillItem.findMany({
    where: { purchaseBill: { firmId: req.params.firmId, status: { notIn: ["CANCELLED", "VOID"] }, ...dateWhere("billDate", req.query as DateQuery) } },
    select: { quantity: true, lineTotal: true, product: { select: { id: true, sku: true, name: true } } },
  });
  const rows = new Map<string, { product: unknown; quantity: number; total: number }>();
  for (const item of items) {
    const row = rows.get(item.product.id) ?? { product: item.product, quantity: 0, total: 0 };
    row.quantity += Number(item.quantity);
    row.total += Number(item.lineTotal);
    rows.set(item.product.id, row);
  }
  res.json({ success: true, data: { products: Array.from(rows.values()) } });
};

export const getPurchasesByPartyReport: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const bills = await prisma.purchaseBill.findMany({
    where: { firmId: req.params.firmId, status: { notIn: ["CANCELLED", "VOID"] }, ...dateWhere("billDate", req.query as DateQuery) },
    select: { grandTotal: true, balanceDue: true, party: { select: { id: true, displayName: true } } },
  });
  const rows = new Map<string, { party: unknown; total: number; balanceDue: number; count: number }>();
  for (const bill of bills) {
    const row = rows.get(bill.party.id) ?? { party: bill.party, total: 0, balanceDue: 0, count: 0 };
    row.count += 1;
    row.total += Number(bill.grandTotal);
    row.balanceDue += Number(bill.balanceDue);
    rows.set(bill.party.id, row);
  }
  res.json({ success: true, data: { parties: Array.from(rows.values()) } });
};

export const getPurchasesTaxReport: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const items = await prisma.purchaseBillItem.findMany({
    where: { purchaseBill: { firmId: req.params.firmId, status: { notIn: ["CANCELLED", "VOID"] }, ...dateWhere("billDate", req.query as DateQuery) } },
    select: { taxAmount: true, taxRate: { select: { id: true, name: true, rate: true } } },
  });
  const rows = new Map<string, { taxRate: unknown; taxAmount: number }>();
  for (const item of items) {
    const key = item.taxRate?.id ?? "none";
    const row = rows.get(key) ?? { taxRate: item.taxRate ?? null, taxAmount: 0 };
    row.taxAmount += Number(item.taxAmount);
    rows.set(key, row);
  }
  res.json({ success: true, data: { taxes: Array.from(rows.values()) } });
};

export const getInventoryReport: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const lots = await prisma.stockLot.findMany({
    where: { firmId: req.params.firmId },
    select: { quantityOnHand: true, unitCost: true, productId: true, warehouseId: true },
  });
  res.json({
    success: true,
    data: {
      summary: {
        lotCount: lots.length,
        productCount: new Set(lots.map((lot) => lot.productId)).size,
        warehouseCount: new Set(lots.map((lot) => lot.warehouseId)).size,
        quantityOnHand: round(lots.reduce((total, lot) => total + Number(lot.quantityOnHand), 0)),
        valuation: round(lots.reduce((total, lot) => total + Number(lot.quantityOnHand) * Number(lot.unitCost ?? 0), 0)),
      },
    },
  });
};

export const getInventoryValuationReport: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const lots = await prisma.stockLot.findMany({
    where: { firmId: req.params.firmId },
    select: {
      quantityOnHand: true,
      unitCost: true,
      product: { select: { id: true, sku: true, name: true } },
      warehouse: { select: { id: true, code: true, name: true } },
    },
  });
  const rows = lots.map((lot) => ({
    product: lot.product,
    warehouse: lot.warehouse,
    quantityOnHand: Number(lot.quantityOnHand),
    unitCost: lot.unitCost,
    valuation: round(Number(lot.quantityOnHand) * Number(lot.unitCost ?? 0)),
  }));
  res.json({ success: true, data: { rows, total: round(rows.reduce((total, row) => total + row.valuation, 0)) } });
};

export const getInventoryMovementReport: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const { page, limit, skip } = getPagination(req);
  const where: Prisma.StockMovementWhereInput = { firmId: req.params.firmId, ...dateWhere("occurredAt", req.query as DateQuery) };
  const [movements, total] = await prisma.$transaction([
    prisma.stockMovement.findMany({
      where,
      select: {
        id: true,
        type: true,
        quantity: true,
        unitCost: true,
        totalCost: true,
        occurredAt: true,
        product: { select: { id: true, sku: true, name: true } },
        warehouse: { select: { id: true, code: true, name: true } },
      },
      orderBy: { occurredAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.stockMovement.count({ where }),
  ]);
  res.json({ success: true, data: { movements }, meta: paginationMeta(page, limit, total) });
};

export const getInventoryLowStockReport: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const products = await prisma.product.findMany({
    where: { firmId: req.params.firmId, status: "ACTIVE", reorderLevel: { not: null } },
    select: { id: true, sku: true, name: true, reorderLevel: true, stockLots: { select: { quantityOnHand: true } } },
  });
  const lowStock = products
    .map((product) => ({ ...product, quantityOnHand: product.stockLots.reduce((total, lot) => total + Number(lot.quantityOnHand), 0) }))
    .filter((product) => product.quantityOnHand < Number(product.reorderLevel));
  res.json({ success: true, data: { products: lowStock } });
};

export const getInventoryExpiryReport: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const before = (req.query.to as Date | undefined) ?? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  const lots = await prisma.stockLot.findMany({
    where: { firmId: req.params.firmId, expiresOn: { not: null, lte: before }, quantityOnHand: { gt: 0 } },
    select: {
      id: true,
      lotNumber: true,
      expiresOn: true,
      quantityOnHand: true,
      product: { select: { id: true, sku: true, name: true } },
      warehouse: { select: { id: true, code: true, name: true } },
    },
    orderBy: { expiresOn: "asc" },
  });
  res.json({ success: true, data: { lots } });
};

const accountBalances = async (firmId: string, query: DateQuery) => {
  const accounts = await prisma.account.findMany({ where: { firmId }, orderBy: { code: "asc" } });
  const lines = await prisma.journalLine.findMany({
    where: {
      journalEntry: {
        firmId,
        status: "POSTED",
        ...(query.from || query.to ? { entryDate: { ...(query.from ? { gte: query.from } : {}), ...(query.to ? { lte: query.to } : {}) } } : {}),
      },
    },
    select: { accountId: true, debit: true, credit: true },
  });
  const balanceMap = new Map<string, { debit: number; credit: number }>();
  for (const line of lines) {
    const row = balanceMap.get(line.accountId) ?? { debit: 0, credit: 0 };
    row.debit += Number(line.debit);
    row.credit += Number(line.credit);
    balanceMap.set(line.accountId, row);
  }
  return accounts.map((account) => {
    const row = balanceMap.get(account.id) ?? { debit: 0, credit: 0 };
    return {
      account,
      debit: round(row.debit),
      credit: round(row.credit),
      balance: round(account.normalBalance === "DEBIT" ? row.debit - row.credit : row.credit - row.debit),
    };
  });
};

export const getAccountsTrialBalanceReport: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const rows = await accountBalances(req.params.firmId, req.query as DateQuery);
  res.json({ success: true, data: { rows, totals: { debit: round(rows.reduce((t, r) => t + r.debit, 0)), credit: round(rows.reduce((t, r) => t + r.credit, 0)) } } });
};

export const getAccountsProfitAndLossReport: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const rows = (await accountBalances(req.params.firmId, req.query as DateQuery)).filter((row) => ["INCOME", "EXPENSE"].includes(row.account.type));
  const income = rows.filter((row) => row.account.type === "INCOME");
  const expenses = rows.filter((row) => row.account.type === "EXPENSE");
  const totalIncome = round(income.reduce((total, row) => total + row.balance, 0));
  const totalExpenses = round(expenses.reduce((total, row) => total + row.balance, 0));
  res.json({ success: true, data: { income, expenses, totalIncome, totalExpenses, netProfit: round(totalIncome - totalExpenses) } });
};

export const getAccountsBalanceSheetReport: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const rows = (await accountBalances(req.params.firmId, req.query as DateQuery)).filter((row) => ["ASSET", "LIABILITY", "EQUITY"].includes(row.account.type));
  const assets = rows.filter((row) => row.account.type === "ASSET");
  const liabilities = rows.filter((row) => row.account.type === "LIABILITY");
  const equity = rows.filter((row) => row.account.type === "EQUITY");
  res.json({ success: true, data: { assets, liabilities, equity } });
};

export const getAccountsCashflowReport: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const payments = await prisma.payment.findMany({
    where: { firmId: req.params.firmId, status: { not: "CANCELLED" }, ...dateWhere("paidAt", req.query as DateQuery) },
    select: { direction: true, amount: true },
  });
  const inflow = payments.filter((p) => p.direction === "IN").reduce((total, p) => total + Number(p.amount), 0);
  const outflow = payments.filter((p) => p.direction === "OUT").reduce((total, p) => total + Number(p.amount), 0);
  res.json({ success: true, data: { cashflow: { inflow: round(inflow), outflow: round(outflow), net: round(inflow - outflow) } } });
};

export const getTaxReport: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const [salesItems, purchaseItems] = await Promise.all([
    prisma.salesInvoiceItem.findMany({
      where: { salesInvoice: { firmId: req.params.firmId, status: { notIn: ["CANCELLED", "VOID"] }, ...dateWhere("invoiceDate", req.query as DateQuery) } },
      select: { taxAmount: true },
    }),
    prisma.purchaseBillItem.findMany({
      where: { purchaseBill: { firmId: req.params.firmId, status: { notIn: ["CANCELLED", "VOID"] }, ...dateWhere("billDate", req.query as DateQuery) } },
      select: { taxAmount: true },
    }),
  ]);
  const salesTax = salesItems.reduce((total, item) => total + Number(item.taxAmount), 0);
  const purchaseTax = purchaseItems.reduce((total, item) => total + Number(item.taxAmount), 0);
  res.json({ success: true, data: { salesTax: round(salesTax), purchaseTax: round(purchaseTax), netTax: round(salesTax - purchaseTax) } });
};

export const getDiscountsReport: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const discounts = await prisma.discount.findMany({
    where: { firmId: req.params.firmId, ...dateWhere("appliedAt", req.query as DateQuery) },
    select: { direction: true, scope: true, amount: true, name: true, appliedAt: true },
    orderBy: { appliedAt: "desc" },
  });
  res.json({
    success: true,
    data: {
      discounts,
      summary: {
        totalGiven: round(discounts.filter((d) => d.direction === "GIVEN").reduce((total, d) => total + Number(d.amount), 0)),
        totalReceived: round(discounts.filter((d) => d.direction === "RECEIVED").reduce((total, d) => total + Number(d.amount), 0)),
      },
    },
  });
};

export const getAuditReport: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const { page, limit, skip } = getPagination(req);
  const where: Prisma.AuditLogWhereInput = { firmId: req.params.firmId, ...dateWhere("createdAt", req.query as DateQuery) };
  const [logs, total] = await prisma.$transaction([
    prisma.auditLog.findMany({
      where,
      select: {
        id: true,
        action: true,
        entityType: true,
        entityId: true,
        metadata: true,
        ipAddress: true,
        userAgent: true,
        createdAt: true,
        actor: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.auditLog.count({ where }),
  ]);
  res.json({ success: true, data: { logs }, meta: paginationMeta(page, limit, total) });
};

const flattenRows = (value: unknown): Array<Record<string, unknown>> => {
  if (Array.isArray(value)) return value as Array<Record<string, unknown>>;
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    for (const key of ["invoices", "bills", "products", "parties", "movements", "lots", "rows", "discounts", "logs"]) {
      if (Array.isArray(obj[key])) return obj[key] as Array<Record<string, unknown>>;
    }
    return [obj];
  }
  return [{ value }];
};

const csvEscape = (value: unknown) => {
  const rawText = typeof value === "object" && value !== null ? JSON.stringify(value) : String(value ?? "");
  const text = /^[=+\-@]/.test(rawText) ? `'${rawText}` : rawText;
  return `"${text.replace(/"/g, '""')}"`;
};

const toCsv = (rows: Array<Record<string, unknown>>) => {
  const headers = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  return [headers.map(csvEscape).join(","), ...rows.map((row) => headers.map((header) => csvEscape(row[header])).join(","))].join("\n");
};

const reportDataByType = async (firmId: string, reportType: string, query: DateQuery) => {
  if (!supportedExportTypes.has(reportType)) {
    throw new BadRequestError("Unsupported report type");
  }

  if (reportType === "sales") return salesReport(firmId, query);
  if (reportType === "purchases") return purchasesReport(firmId, query);
  if (reportType === "inventory") {
    const lots = await prisma.stockLot.findMany({ where: { firmId }, select: { id: true, lotNumber: true, quantityOnHand: true, unitCost: true } });
    return { lots };
  }
  if (reportType === "accounts") return { rows: await accountBalances(firmId, query) };
  if (reportType === "tax") {
    const salesTax = await prisma.salesInvoiceItem.findMany({ where: { salesInvoice: { firmId } }, select: { taxAmount: true } });
    return { rows: salesTax };
  }
  if (reportType === "discounts") {
    const discounts = await prisma.discount.findMany({ where: { firmId }, select: discountExportSelect });
    return { discounts };
  }
  if (reportType === "audit") {
    const logs = await prisma.auditLog.findMany({ where: { firmId }, orderBy: { createdAt: "desc" } });
    return { logs };
  }
  throw new BadRequestError("Unsupported report type");
};

const discountExportSelect = {
  id: true,
  direction: true,
  scope: true,
  name: true,
  amount: true,
  appliedAt: true,
};

export const exportReportCsv: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const data = await reportDataByType(req.params.firmId, req.params.reportType, req.query as DateQuery);
  const csv = toCsv(flattenRows(data));
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", `attachment; filename="${req.params.reportType}.csv"`);
  res.send(csv);
};

export const exportReportXlsx: RequestHandler = async (req, _res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  throw new NotImplementedError("XLSX exporter is not configured yet");
};

export const exportReportPdf: RequestHandler = async (req, _res) => {
  const user = ensureAuthUser(req);
  const member = await requireFirmMember(req.params.firmId, user.id);
  const reportType = req.params.reportType;
  const exportJob = await prisma.exportJob.create({
    data: {
      firmId: req.params.firmId,
      reportType,
      format: "PDF",
      filters: toInputJson(req.query),
      status: "PROCESSING",
      requestedById: member.id,
    },
    select: { id: true },
  });

  try {
    const data = await reportDataByType(
      req.params.firmId,
      reportType,
      req.query as DateQuery,
    );
    const rows = flattenRows(data);
    const pdf = await renderReportPdf({
      title: `${reportType.toUpperCase()} report`,
      rows,
    });
    const file = await storeFileAsset({
      firmId: req.params.firmId,
      kind: "REPORT_EXPORT",
      body: pdf,
      filename: `${reportType}-${Date.now()}.pdf`,
      contentType: "application/pdf",
      createdById: member.id,
      ownerType: "ExportJob",
      ownerId: exportJob.id,
      metadata: {
        reportType,
        filters: toInputJson(req.query),
        rowCount: rows.length,
      },
    });

    await prisma.exportJob.update({
      where: { id: exportJob.id },
      data: {
        status: "COMPLETED",
        fileId: file.id,
        rowCount: rows.length,
        completedAt: new Date(),
      },
    });

    _res.setHeader("Content-Type", "application/pdf");
    _res.setHeader(
      "Content-Disposition",
      `attachment; filename="${reportType}.pdf"`,
    );
    _res.setHeader("X-Export-Job-Id", exportJob.id);
    _res.setHeader("X-File-Id", file.id);
    _res.send(pdf);
  } catch (error) {
    await prisma.exportJob
      .update({
        where: { id: exportJob.id },
        data: {
          status: "FAILED",
          error: error instanceof Error ? error.message : "Unknown error",
          completedAt: new Date(),
        },
      })
      .catch(() => undefined);

    throw error;
  }
};
