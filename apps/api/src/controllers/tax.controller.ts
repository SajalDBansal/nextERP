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

const taxRateSelect = {
  id: true,
  firmId: true,
  name: true,
  type: true,
  rate: true,
  taxAccountId: true,
  isCompound: true,
  isActive: true,
  startsOn: true,
  endsOn: true,
  createdAt: true,
  updatedAt: true,
  taxAccount: {
    select: {
      id: true,
      code: true,
      name: true,
      type: true,
    },
  },
};

const taxCachePrefix = (firmId: string) => `firm:${firmId}:tax:`;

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

const invalidateTaxCache = async (firmId: string) => {
  await cache.delByPrefix(taxCachePrefix(firmId));
  await cache.delByPrefix(`firm:${firmId}:catalog:`);
};

const ensureTaxRateInFirm = async (firmId: string, taxRateId: string) => {
  const taxRate = await prisma.taxRate.findFirst({
    where: { id: taxRateId, firmId },
    select: { id: true, startsOn: true, endsOn: true },
  });

  if (!taxRate) {
    throw new NotFoundError("Tax rate not found");
  }

  return taxRate;
};

const ensureTaxAccountInFirm = async (firmId: string, taxAccountId?: string | null) => {
  if (!taxAccountId) {
    return;
  }

  const account = await prisma.account.findFirst({
    where: {
      id: taxAccountId,
      firmId,
      isActive: true,
    },
    select: { id: true },
  });

  if (!account) {
    throw new BadRequestError("Tax account does not belong to this firm");
  }
};

const validateDateRange = (startsOn?: Date | null, endsOn?: Date | null) => {
  if (startsOn && endsOn && startsOn > endsOn) {
    throw new BadRequestError("Tax rate start date must be before end date");
  }
};

export const createTaxRate: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await ensureTaxAccountInFirm(req.params.firmId, req.body.taxAccountId);
  validateDateRange(req.body.startsOn, req.body.endsOn);

  try {
    const taxRate = await prisma.taxRate.create({
      data: {
        firmId: req.params.firmId,
        name: req.body.name,
        type: req.body.type,
        rate: req.body.rate,
        taxAccountId: req.body.taxAccountId,
        isCompound: req.body.isCompound,
        isActive: req.body.isActive,
        startsOn: req.body.startsOn,
        endsOn: req.body.endsOn,
      },
      select: taxRateSelect,
    });

    await invalidateTaxCache(req.params.firmId);

    res.status(201).json({ success: true, data: { taxRate } });
  } catch (error) {
    mapPrismaError(error, "Tax rate name already exists for this firm");
  }
};

export const listTaxRates: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const { page, limit, skip } = getPagination(req);
  const type = req.query.type as "SALES" | "PURCHASE" | "BOTH" | undefined;
  const isActive = req.query.isActive as boolean | undefined;
  const cacheKey = `${taxCachePrefix(req.params.firmId)}list:page:${page}:limit:${limit}:type:${type ?? "all"}:active:${isActive ?? "all"}`;
  const cached = await cache.getJson<CachedPage<{ taxRates: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  const where: Prisma.TaxRateWhereInput = {
    firmId: req.params.firmId,
    ...(type ? { type } : {}),
    ...(isActive !== undefined ? { isActive } : {}),
  };
  const [taxRates, total] = await prisma.$transaction([
    prisma.taxRate.findMany({
      where,
      select: taxRateSelect,
      orderBy: { name: "asc" },
      skip,
      take: limit,
    }),
    prisma.taxRate.count({ where }),
  ]);
  const data = { taxRates };
  const meta = paginationMeta(page, limit, total);

  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);

  res.json({ success: true, data, meta });
};

export const getTaxRate: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const cacheKey = `${taxCachePrefix(req.params.firmId)}detail:${req.params.taxRateId}`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const taxRate = await prisma.taxRate.findFirst({
    where: { id: req.params.taxRateId, firmId: req.params.firmId },
    select: taxRateSelect,
  });

  if (!taxRate) {
    throw new NotFoundError("Tax rate not found");
  }

  const data = { taxRate };
  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const updateTaxRate: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existingTaxRate = await ensureTaxRateInFirm(req.params.firmId, req.params.taxRateId);
  await ensureTaxAccountInFirm(req.params.firmId, req.body.taxAccountId);
  validateDateRange(
    req.body.startsOn !== undefined ? req.body.startsOn : existingTaxRate.startsOn,
    req.body.endsOn !== undefined ? req.body.endsOn : existingTaxRate.endsOn
  );

  try {
    const taxRate = await prisma.taxRate.update({
      where: { id: existingTaxRate.id },
      data: {
        ...(req.body.name !== undefined ? { name: req.body.name } : {}),
        ...(req.body.type !== undefined ? { type: req.body.type } : {}),
        ...(req.body.rate !== undefined ? { rate: req.body.rate } : {}),
        ...(req.body.taxAccountId !== undefined ? { taxAccountId: req.body.taxAccountId } : {}),
        ...(req.body.isCompound !== undefined ? { isCompound: req.body.isCompound } : {}),
        ...(req.body.isActive !== undefined ? { isActive: req.body.isActive } : {}),
        ...(req.body.startsOn !== undefined ? { startsOn: req.body.startsOn } : {}),
        ...(req.body.endsOn !== undefined ? { endsOn: req.body.endsOn } : {}),
      },
      select: taxRateSelect,
    });

    await invalidateTaxCache(req.params.firmId);

    res.json({ success: true, data: { taxRate } });
  } catch (error) {
    mapPrismaError(error, "Tax rate name already exists for this firm");
  }
};

export const deleteTaxRate: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existingTaxRate = await ensureTaxRateInFirm(req.params.firmId, req.params.taxRateId);

  const taxRate = await prisma.taxRate.update({
    where: { id: existingTaxRate.id },
    data: { isActive: false },
    select: taxRateSelect,
  });

  await invalidateTaxCache(req.params.firmId);

  res.json({ success: true, message: "Tax rate deactivated", data: { taxRate } });
};

export const updateTaxRateStatus: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existingTaxRate = await ensureTaxRateInFirm(req.params.firmId, req.params.taxRateId);

  const taxRate = await prisma.taxRate.update({
    where: { id: existingTaxRate.id },
    data: { isActive: req.body.isActive },
    select: taxRateSelect,
  });

  await invalidateTaxCache(req.params.firmId);

  res.json({ success: true, data: { taxRate } });
};
