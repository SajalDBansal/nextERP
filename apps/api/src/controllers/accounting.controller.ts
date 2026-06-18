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

type JournalLineInput = {
  accountId: string;
  partyId?: string | null;
  description?: string | null;
  debit?: string | number;
  credit?: string | number;
};

const fiscalYearSelect = {
  id: true,
  firmId: true,
  name: true,
  startsOn: true,
  endsOn: true,
  isClosed: true,
  closedAt: true,
  createdAt: true,
  updatedAt: true,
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

const journalLineSelect = {
  id: true,
  journalEntryId: true,
  accountId: true,
  partyId: true,
  description: true,
  debit: true,
  credit: true,
  createdAt: true,
  account: { select: { id: true, code: true, name: true, type: true, normalBalance: true } },
  party: { select: { id: true, displayName: true } },
};

const journalEntrySelect = {
  id: true,
  firmId: true,
  fiscalYearId: true,
  entryNo: true,
  status: true,
  entryDate: true,
  memo: true,
  sourceType: true,
  sourceId: true,
  createdById: true,
  postedAt: true,
  voidedAt: true,
  createdAt: true,
  updatedAt: true,
  fiscalYear: { select: { id: true, name: true, startsOn: true, endsOn: true, isClosed: true } },
  createdBy: { select: { id: true, user: { select: { id: true, name: true, email: true } } } },
};

const accountingCachePrefix = (firmId: string) => `firm:${firmId}:accounting:`;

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

const invalidateAccountingCache = async (firmId: string) => {
  await cache.delByPrefix(accountingCachePrefix(firmId));
};

const nextJournalEntryNo = async (tx: Prisma.TransactionClient, firmId: string) => {
  const count = await tx.journalEntry.count({ where: { firmId } });
  return `JE-${String(count + 1).padStart(6, "0")}`;
};

const ensureFiscalYearInFirm = async (firmId: string, fiscalYearId: string) => {
  const fiscalYear = await prisma.fiscalYear.findFirst({
    where: { id: fiscalYearId, firmId },
    select: { id: true, isClosed: true, startsOn: true, endsOn: true },
  });

  if (!fiscalYear) throw new NotFoundError("Fiscal year not found");
  return fiscalYear;
};

const ensureOpenFiscalYear = async (firmId: string, fiscalYearId?: string | null, entryDate?: Date) => {
  if (fiscalYearId) {
    const fiscalYear = await ensureFiscalYearInFirm(firmId, fiscalYearId);
    if (fiscalYear.isClosed) throw new BadRequestError("Fiscal year is closed");
    if (entryDate && (entryDate < fiscalYear.startsOn || entryDate > fiscalYear.endsOn)) {
      throw new BadRequestError("Entry date must be inside the selected fiscal year");
    }
    return;
  }

  if (entryDate) {
    const fiscalYear = await prisma.fiscalYear.findFirst({
      where: {
        firmId,
        startsOn: { lte: entryDate },
        endsOn: { gte: entryDate },
        isClosed: false,
      },
      select: { id: true },
    });

    if (!fiscalYear) throw new BadRequestError("No open fiscal year exists for entry date");
  }
};

const assertNoFiscalYearOverlap = async (
  firmId: string,
  startsOn: Date,
  endsOn: Date,
  excludeId?: string
) => {
  const overlap = await prisma.fiscalYear.findFirst({
    where: {
      firmId,
      ...(excludeId ? { id: { not: excludeId } } : {}),
      startsOn: { lte: endsOn },
      endsOn: { gte: startsOn },
    },
    select: { id: true },
  });

  if (overlap) throw new ConflictError("Fiscal year overlaps an existing fiscal year");
};

const ensureAccountInFirm = async (firmId: string, accountId: string) => {
  const account = await prisma.account.findFirst({
    where: { id: accountId, firmId },
    select: { id: true, firmId: true, parentId: true, type: true, normalBalance: true, isActive: true, isSystem: true },
  });

  if (!account) throw new NotFoundError("Account not found");
  return account;
};

const ensurePartyInFirm = async (firmId: string, partyId?: string | null) => {
  if (!partyId) return;
  const party = await prisma.party.findFirst({
    where: { id: partyId, firmId },
    select: { id: true },
  });
  if (!party) throw new BadRequestError("Party does not belong to this firm");
};

const assertAccountParentIsValid = async (
  firmId: string,
  accountId: string | undefined,
  parentId: string | null | undefined,
  type?: string
) => {
  if (!parentId) return;
  if (accountId && parentId === accountId) throw new BadRequestError("Account cannot be its own parent");
  const parent = await ensureAccountInFirm(firmId, parentId);
  if (type && parent.type !== type) throw new BadRequestError("Parent account must have the same account type");
  if (!accountId) return;

  let cursor: string | null | undefined = parentId;
  while (cursor) {
    if (cursor === accountId) throw new BadRequestError("Account parent would create a cycle");
    const next: { parentId: string | null } | null = await prisma.account.findFirst({
      where: { id: cursor, firmId },
      select: { parentId: true },
    });
    cursor = next?.parentId;
  }
};

const lineData = (line: JournalLineInput) => ({
  accountId: line.accountId,
  partyId: line.partyId,
  description: line.description,
  debit: Number(line.debit ?? 0),
  credit: Number(line.credit ?? 0),
});

const ensureLinesBelongToFirm = async (firmId: string, lines: JournalLineInput[]) => {
  for (const line of lines) {
    const account = await ensureAccountInFirm(firmId, line.accountId);
    if (!account.isActive) throw new BadRequestError("Journal line account is inactive");
    await ensurePartyInFirm(firmId, line.partyId);
  }
};

const assertBalanced = async (tx: Prisma.TransactionClient, entryId: string) => {
  const lines = await tx.journalLine.findMany({
    where: { journalEntryId: entryId },
    select: { debit: true, credit: true },
  });
  if (lines.length < 2) throw new BadRequestError("Journal entry requires at least two lines");
  const debitTotal = lines.reduce((total, line) => total + Number(line.debit), 0);
  const creditTotal = lines.reduce((total, line) => total + Number(line.credit), 0);
  if (Math.abs(debitTotal - creditTotal) > 0.0001) {
    throw new BadRequestError("Journal entry is not balanced");
  }
};

const ensureJournalEntryInFirm = async (firmId: string, entryId: string) => {
  const entry = await prisma.journalEntry.findFirst({
    where: { id: entryId, firmId },
    select: { id: true, firmId: true, status: true, fiscalYearId: true, entryDate: true },
  });
  if (!entry) throw new NotFoundError("Journal entry not found");
  return entry;
};

const ensureDraftEntry = (status: string) => {
  if (status !== "DRAFT") throw new BadRequestError("Only draft journal entries can be modified");
};

type TreeAccount = {
  id: string;
  firmId: string;
  parentId: string | null;
  code: string;
  name: string;
  type: "ASSET" | "LIABILITY" | "EQUITY" | "INCOME" | "EXPENSE";
  normalBalance: "DEBIT" | "CREDIT";
  isSystem: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  children: TreeAccount[];
};

const buildAccountTree = (accounts: Omit<TreeAccount, "children">[]) => {
  const nodes = new Map<string, TreeAccount>();
  for (const account of accounts) nodes.set(account.id, { ...account, children: [] });
  const roots: TreeAccount[] = [];
  for (const node of Array.from(nodes.values())) {
    if (node.parentId && nodes.has(node.parentId)) nodes.get(node.parentId)?.children.push(node);
    else roots.push(node);
  }
  return roots;
};

export const createFiscalYear: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await assertNoFiscalYearOverlap(req.params.firmId, req.body.startsOn, req.body.endsOn);

  try {
    const fiscalYear = await prisma.fiscalYear.create({
      data: { firmId: req.params.firmId, ...req.body },
      select: fiscalYearSelect,
    });
    await invalidateAccountingCache(req.params.firmId);
    res.status(201).json({ success: true, data: { fiscalYear } });
  } catch (error) {
    mapPrismaError(error, "Fiscal year name already exists for this firm");
  }
};

export const listFiscalYears: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const fiscalYears = await prisma.fiscalYear.findMany({
    where: { firmId: req.params.firmId },
    select: fiscalYearSelect,
    orderBy: { startsOn: "desc" },
  });
  res.json({ success: true, data: { fiscalYears } });
};

export const getFiscalYear: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const fiscalYear = await prisma.fiscalYear.findFirst({
    where: { id: req.params.fiscalYearId, firmId: req.params.firmId },
    select: fiscalYearSelect,
  });
  if (!fiscalYear) throw new NotFoundError("Fiscal year not found");
  res.json({ success: true, data: { fiscalYear } });
};

export const updateFiscalYear: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureFiscalYearInFirm(req.params.firmId, req.params.fiscalYearId);
  if (existing.isClosed) throw new BadRequestError("Closed fiscal years cannot be modified");
  const startsOn = req.body.startsOn ?? existing.startsOn;
  const endsOn = req.body.endsOn ?? existing.endsOn;
  await assertNoFiscalYearOverlap(req.params.firmId, startsOn, endsOn, existing.id);

  try {
    const fiscalYear = await prisma.fiscalYear.update({
      where: { id: existing.id },
      data: {
        ...(req.body.name !== undefined ? { name: req.body.name } : {}),
        ...(req.body.startsOn !== undefined ? { startsOn: req.body.startsOn } : {}),
        ...(req.body.endsOn !== undefined ? { endsOn: req.body.endsOn } : {}),
      },
      select: fiscalYearSelect,
    });
    await invalidateAccountingCache(req.params.firmId);
    res.json({ success: true, data: { fiscalYear } });
  } catch (error) {
    mapPrismaError(error, "Fiscal year name already exists for this firm");
  }
};

export const closeFiscalYear: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureFiscalYearInFirm(req.params.firmId, req.params.fiscalYearId);
  const draftCount = await prisma.journalEntry.count({
    where: { fiscalYearId: existing.id, status: "DRAFT" },
  });
  if (draftCount > 0) throw new BadRequestError("Cannot close fiscal year with draft journal entries");
  const fiscalYear = await prisma.fiscalYear.update({
    where: { id: existing.id },
    data: { isClosed: true, closedAt: new Date() },
    select: fiscalYearSelect,
  });
  await invalidateAccountingCache(req.params.firmId);
  res.json({ success: true, data: { fiscalYear } });
};

export const reopenFiscalYear: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureFiscalYearInFirm(req.params.firmId, req.params.fiscalYearId);
  const fiscalYear = await prisma.fiscalYear.update({
    where: { id: existing.id },
    data: { isClosed: false, closedAt: null },
    select: fiscalYearSelect,
  });
  await invalidateAccountingCache(req.params.firmId);
  res.json({ success: true, data: { fiscalYear } });
};

export const createAccount: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await assertAccountParentIsValid(req.params.firmId, undefined, req.body.parentId, req.body.type);
  try {
    const account = await prisma.account.create({
      data: { firmId: req.params.firmId, ...req.body },
      select: accountSelect,
    });
    await invalidateAccountingCache(req.params.firmId);
    res.status(201).json({ success: true, data: { account } });
  } catch (error) {
    mapPrismaError(error, "Account code already exists for this firm");
  }
};

export const listAccounts: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const { page, limit, skip } = getPagination(req);
  const type = req.query.type as
    | "ASSET"
    | "LIABILITY"
    | "EQUITY"
    | "INCOME"
    | "EXPENSE"
    | undefined;
  const isActive = req.query.isActive as boolean | undefined;
  const where: Prisma.AccountWhereInput = {
    firmId: req.params.firmId,
    ...(type ? { type } : {}),
    ...(isActive !== undefined ? { isActive } : {}),
  };
  const [accounts, total] = await prisma.$transaction([
    prisma.account.findMany({ where, select: accountSelect, orderBy: { code: "asc" }, skip, take: limit }),
    prisma.account.count({ where }),
  ]);
  res.json({ success: true, data: { accounts }, meta: paginationMeta(page, limit, total) });
};

export const getAccountsTree: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const cacheKey = `${accountingCachePrefix(req.params.firmId)}accounts:tree`;
  const cached = await cache.getJson(cacheKey);
  if (cached) return res.json({ success: true, data: cached, meta: { cached: true } });
  const accounts = await prisma.account.findMany({
    where: { firmId: req.params.firmId },
    select: accountSelect,
    orderBy: { code: "asc" },
  });
  const data = { accounts: buildAccountTree(accounts) };
  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);
  res.json({ success: true, data });
};

export const getAccount: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const account = await prisma.account.findFirst({
    where: { id: req.params.accountId, firmId: req.params.firmId },
    select: { ...accountSelect, parent: { select: accountSelect }, children: { select: accountSelect } },
  });
  if (!account) throw new NotFoundError("Account not found");
  res.json({ success: true, data: { account } });
};

export const updateAccount: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureAccountInFirm(req.params.firmId, req.params.accountId);
  if (existing.isSystem && (req.body.type || req.body.normalBalance)) {
    throw new BadRequestError("System account type and balance cannot be modified");
  }
  await assertAccountParentIsValid(req.params.firmId, existing.id, req.body.parentId, req.body.type ?? existing.type);
  try {
    const account = await prisma.account.update({
      where: { id: existing.id },
      data: {
        ...(req.body.parentId !== undefined ? { parentId: req.body.parentId } : {}),
        ...(req.body.code !== undefined ? { code: req.body.code } : {}),
        ...(req.body.name !== undefined ? { name: req.body.name } : {}),
        ...(req.body.type !== undefined ? { type: req.body.type } : {}),
        ...(req.body.normalBalance !== undefined ? { normalBalance: req.body.normalBalance } : {}),
        ...(req.body.isSystem !== undefined ? { isSystem: req.body.isSystem } : {}),
        ...(req.body.isActive !== undefined ? { isActive: req.body.isActive } : {}),
      },
      select: accountSelect,
    });
    await invalidateAccountingCache(req.params.firmId);
    res.json({ success: true, data: { account } });
  } catch (error) {
    mapPrismaError(error, "Account code already exists for this firm");
  }
};

export const deleteAccount: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureAccountInFirm(req.params.firmId, req.params.accountId);
  if (existing.isSystem) throw new BadRequestError("System accounts cannot be deleted");
  const account = await prisma.account.update({
    where: { id: existing.id },
    data: { isActive: false },
    select: accountSelect,
  });
  await invalidateAccountingCache(req.params.firmId);
  res.json({ success: true, message: "Account deactivated", data: { account } });
};

export const updateAccountStatus: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureAccountInFirm(req.params.firmId, req.params.accountId);
  const account = await prisma.account.update({
    where: { id: existing.id },
    data: { isActive: req.body.isActive },
    select: accountSelect,
  });
  await invalidateAccountingCache(req.params.firmId);
  res.json({ success: true, data: { account } });
};

export const createJournalEntry: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const member = await requireFirmOwner(req.params.firmId, user.id);
  await ensureOpenFiscalYear(req.params.firmId, req.body.fiscalYearId, req.body.entryDate);
  await ensureLinesBelongToFirm(req.params.firmId, req.body.lines ?? []);
  try {
    const entry = await prisma.$transaction(async (tx) => {
      const created = await tx.journalEntry.create({
        data: {
          firmId: req.params.firmId,
          fiscalYearId: req.body.fiscalYearId,
          entryNo: req.body.entryNo ?? (await nextJournalEntryNo(tx, req.params.firmId)),
          entryDate: req.body.entryDate,
          memo: req.body.memo,
          sourceType: req.body.sourceType,
          sourceId: req.body.sourceId,
          createdById: member.id,
        },
        select: { id: true },
      });
      for (const line of req.body.lines ?? []) {
        await tx.journalLine.create({ data: { journalEntryId: created.id, ...lineData(line) } });
      }
      return tx.journalEntry.findUniqueOrThrow({ where: { id: created.id }, select: journalEntrySelect });
    });
    await invalidateAccountingCache(req.params.firmId);
    res.status(201).json({ success: true, data: { entry } });
  } catch (error) {
    mapPrismaError(error, "Journal entry number already exists for this firm");
  }
};

export const listJournalEntries: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const { page, limit, skip } = getPagination(req);
  const { status, fiscalYearId, sourceType } = req.query as {
    status?: "DRAFT" | "POSTED" | "VOID";
    fiscalYearId?: string;
    sourceType?: string;
  };
  const where: Prisma.JournalEntryWhereInput = {
    firmId: req.params.firmId,
    ...(status ? { status } : {}),
    ...(fiscalYearId ? { fiscalYearId } : {}),
    ...(sourceType ? { sourceType } : {}),
  };
  const [entries, total] = await prisma.$transaction([
    prisma.journalEntry.findMany({ where, select: journalEntrySelect, orderBy: { entryDate: "desc" }, skip, take: limit }),
    prisma.journalEntry.count({ where }),
  ]);
  res.json({ success: true, data: { entries }, meta: paginationMeta(page, limit, total) });
};

export const getJournalEntry: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const entry = await prisma.journalEntry.findFirst({
    where: { id: req.params.entryId, firmId: req.params.firmId },
    select: { ...journalEntrySelect, lines: { select: journalLineSelect, orderBy: { createdAt: "asc" } } },
  });
  if (!entry) throw new NotFoundError("Journal entry not found");
  res.json({ success: true, data: { entry } });
};

export const updateJournalEntry: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureJournalEntryInFirm(req.params.firmId, req.params.entryId);
  ensureDraftEntry(existing.status);
  await ensureOpenFiscalYear(req.params.firmId, req.body.fiscalYearId ?? existing.fiscalYearId, req.body.entryDate ?? existing.entryDate);
  try {
    const entry = await prisma.journalEntry.update({
      where: { id: existing.id },
      data: {
        ...(req.body.fiscalYearId !== undefined ? { fiscalYearId: req.body.fiscalYearId } : {}),
        ...(req.body.entryNo !== undefined ? { entryNo: req.body.entryNo } : {}),
        ...(req.body.entryDate !== undefined ? { entryDate: req.body.entryDate } : {}),
        ...(req.body.memo !== undefined ? { memo: req.body.memo } : {}),
        ...(req.body.sourceType !== undefined ? { sourceType: req.body.sourceType } : {}),
        ...(req.body.sourceId !== undefined ? { sourceId: req.body.sourceId } : {}),
      },
      select: journalEntrySelect,
    });
    await invalidateAccountingCache(req.params.firmId);
    res.json({ success: true, data: { entry } });
  } catch (error) {
    mapPrismaError(error, "Journal entry number already exists for this firm");
  }
};

export const deleteJournalEntry: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureJournalEntryInFirm(req.params.firmId, req.params.entryId);
  ensureDraftEntry(existing.status);
  await prisma.journalEntry.delete({ where: { id: existing.id } });
  await invalidateAccountingCache(req.params.firmId);
  res.json({ success: true, message: "Journal entry deleted" });
};

export const postJournalEntry: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureJournalEntryInFirm(req.params.firmId, req.params.entryId);
  ensureDraftEntry(existing.status);
  await ensureOpenFiscalYear(req.params.firmId, existing.fiscalYearId, existing.entryDate);
  const entry = await prisma.$transaction(async (tx) => {
    await assertBalanced(tx, existing.id);
    return tx.journalEntry.update({
      where: { id: existing.id },
      data: { status: "POSTED", postedAt: new Date() },
      select: journalEntrySelect,
    });
  });
  await invalidateAccountingCache(req.params.firmId);
  res.json({ success: true, data: { entry } });
};

export const voidJournalEntry: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await ensureJournalEntryInFirm(req.params.firmId, req.params.entryId);
  if (existing.status === "VOID") throw new BadRequestError("Journal entry is already void");
  const entry = await prisma.journalEntry.update({
    where: { id: existing.id },
    data: { status: "VOID", voidedAt: new Date() },
    select: journalEntrySelect,
  });
  await invalidateAccountingCache(req.params.firmId);
  res.json({ success: true, data: { entry } });
};

export const addJournalLine: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const entry = await ensureJournalEntryInFirm(req.params.firmId, req.params.entryId);
  ensureDraftEntry(entry.status);
  await ensureLinesBelongToFirm(req.params.firmId, [req.body]);
  const line = await prisma.journalLine.create({
    data: { journalEntryId: entry.id, ...lineData(req.body) },
    select: journalLineSelect,
  });
  await invalidateAccountingCache(req.params.firmId);
  res.status(201).json({ success: true, data: { line } });
};

export const updateJournalLine: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const entry = await ensureJournalEntryInFirm(req.params.firmId, req.params.entryId);
  ensureDraftEntry(entry.status);
  const existing = await prisma.journalLine.findFirst({
    where: { id: req.params.lineId, journalEntryId: entry.id },
  });
  if (!existing) throw new NotFoundError("Journal line not found");
  const nextLine = { ...existing, ...req.body };
  await ensureLinesBelongToFirm(req.params.firmId, [nextLine]);
  const line = await prisma.journalLine.update({
    where: { id: existing.id },
    data: lineData(nextLine),
    select: journalLineSelect,
  });
  await invalidateAccountingCache(req.params.firmId);
  res.json({ success: true, data: { line } });
};

export const deleteJournalLine: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const entry = await ensureJournalEntryInFirm(req.params.firmId, req.params.entryId);
  ensureDraftEntry(entry.status);
  await prisma.journalLine.deleteMany({ where: { id: req.params.lineId, journalEntryId: entry.id } });
  await invalidateAccountingCache(req.params.firmId);
  res.json({ success: true, message: "Journal line deleted" });
};

export const replaceJournalLines: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const entry = await ensureJournalEntryInFirm(req.params.firmId, req.params.entryId);
  ensureDraftEntry(entry.status);
  await ensureLinesBelongToFirm(req.params.firmId, req.body.lines);
  const lines = await prisma.$transaction(async (tx) => {
    await tx.journalLine.deleteMany({ where: { journalEntryId: entry.id } });
    const created = [];
    for (const line of req.body.lines) {
      created.push(await tx.journalLine.create({ data: { journalEntryId: entry.id, ...lineData(line) }, select: journalLineSelect }));
    }
    return created;
  });
  await invalidateAccountingCache(req.params.firmId);
  res.json({ success: true, data: { lines } });
};

const ledgerWhere = (
  firmId: string,
  query: { from?: Date; to?: Date },
  extra: Prisma.JournalLineWhereInput = {}
): Prisma.JournalLineWhereInput => ({
  journalEntry: {
    firmId,
    status: "POSTED",
    ...(query.from || query.to
      ? {
        entryDate: {
          ...(query.from ? { gte: query.from } : {}),
          ...(query.to ? { lte: query.to } : {}),
        },
      }
      : {}),
  },
  ...extra,
});

const getLedgerRows = async (firmId: string, query: { from?: Date; to?: Date }, extra: Prisma.JournalLineWhereInput = {}) => {
  return prisma.journalLine.findMany({
    where: ledgerWhere(firmId, query, extra),
    select: {
      ...journalLineSelect,
      journalEntry: { select: { id: true, entryNo: true, entryDate: true, memo: true, sourceType: true, sourceId: true } },
    },
    orderBy: [{ journalEntry: { entryDate: "asc" } }, { createdAt: "asc" }],
  });
};

export const getLedger: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const lines = await getLedgerRows(req.params.firmId, req.query as { from?: Date; to?: Date });
  res.json({ success: true, data: { lines } });
};

export const getAccountLedger: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  await ensureAccountInFirm(req.params.firmId, req.params.accountId);
  const lines = await getLedgerRows(req.params.firmId, req.query as { from?: Date; to?: Date }, { accountId: req.params.accountId });
  res.json({ success: true, data: { lines } });
};

export const getPartyLedger: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  await ensurePartyInFirm(req.params.firmId, req.params.partyId);
  const lines = await getLedgerRows(req.params.firmId, req.query as { from?: Date; to?: Date }, { partyId: req.params.partyId });
  res.json({ success: true, data: { lines } });
};

const accountBalances = async (firmId: string, query: { from?: Date; to?: Date }) => {
  const accounts = await prisma.account.findMany({
    where: { firmId },
    select: accountSelect,
    orderBy: { code: "asc" },
  });
  const lines = await prisma.journalLine.findMany({
    where: ledgerWhere(firmId, query),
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
    const balance =
      account.normalBalance === "DEBIT" ? row.debit - row.credit : row.credit - row.debit;
    return { account, debit: row.debit, credit: row.credit, balance };
  });
};

export const getTrialBalance: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const rows = await accountBalances(req.params.firmId, req.query as { from?: Date; to?: Date });
  res.json({
    success: true,
    data: {
      rows,
      totals: {
        debit: rows.reduce((total, row) => total + row.debit, 0),
        credit: rows.reduce((total, row) => total + row.credit, 0),
      },
    },
  });
};

export const getProfitAndLoss: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const rows = (await accountBalances(req.params.firmId, req.query as { from?: Date; to?: Date })).filter(
    (row) => row.account.type === "INCOME" || row.account.type === "EXPENSE"
  );
  const income = rows.filter((row) => row.account.type === "INCOME");
  const expenses = rows.filter((row) => row.account.type === "EXPENSE");
  const totalIncome = income.reduce((total, row) => total + row.balance, 0);
  const totalExpenses = expenses.reduce((total, row) => total + row.balance, 0);
  res.json({ success: true, data: { income, expenses, totalIncome, totalExpenses, netProfit: totalIncome - totalExpenses } });
};

export const getBalanceSheet: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const rows = (await accountBalances(req.params.firmId, req.query as { from?: Date; to?: Date })).filter(
    (row) => ["ASSET", "LIABILITY", "EQUITY"].includes(row.account.type)
  );
  const assets = rows.filter((row) => row.account.type === "ASSET");
  const liabilities = rows.filter((row) => row.account.type === "LIABILITY");
  const equity = rows.filter((row) => row.account.type === "EQUITY");
  res.json({
    success: true,
    data: {
      assets,
      liabilities,
      equity,
      totals: {
        assets: assets.reduce((total, row) => total + row.balance, 0),
        liabilities: liabilities.reduce((total, row) => total + row.balance, 0),
        equity: equity.reduce((total, row) => total + row.balance, 0),
      },
    },
  });
};
