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

const auditLogSelect = {
  id: true,
  firmId: true,
  actorUserId: true,
  action: true,
  entityType: true,
  entityId: true,
  metadata: true,
  ipAddress: true,
  userAgent: true,
  createdAt: true,
  actor: { select: { id: true, name: true, email: true } },
};

const operationsCachePrefix = (firmId: string) => `firm:${firmId}:operations:`;
const lookupCachePrefix = (firmId: string) => `firm:${firmId}:lookups:`;

const paginationMeta = (page: number, limit: number, total: number) => ({
  page,
  limit,
  total,
  pages: Math.ceil(total / limit),
});

const getPagination = (req: Parameters<RequestHandler>[0]) => {
  const page = Number(req.query.page ?? 1);
  const limit = Number(req.query.limit ?? 20);

  return { page, limit, skip: (page - 1) * limit };
};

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

const invalidateImportCaches = async (firmId: string) => {
  await cache.delByPrefix(lookupCachePrefix(firmId));
  await cache.delByPrefix(`firm:${firmId}:catalog:`);
  await cache.delByPrefix(`firm:${firmId}:crm:`);
  await cache.delByPrefix(`firm:${firmId}:inventory:`);
  await cache.delByPrefix(`firm:${firmId}:accounting:`);
  await cache.delByPrefix(`firm:${firmId}:reports:`);
};

const csvEscape = (value: unknown) => {
  if (value === null || value === undefined) {
    return "";
  }

  const stringValue =
    value instanceof Date
      ? value.toISOString()
      : typeof value === "object" && value.constructor.name !== "Decimal"
        ? JSON.stringify(value)
        : String(value);

  return /[",\n\r]/.test(stringValue) ? `"${stringValue.replace(/"/g, '""')}"` : stringValue;
};

const sendCsv = (
  res: Parameters<RequestHandler>[1],
  filename: string,
  headers: string[],
  rows: Array<Record<string, unknown>>
) => {
  const csv = [
    headers.join(","),
    ...rows.map((row) => headers.map((header) => csvEscape(row[header])).join(",")),
  ].join("\n");

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(csv);
};

const ensureIdsBelong = async (
  model: "productCategory" | "unit" | "taxRate" | "account" | "product" | "warehouse",
  firmId: string,
  ids: Array<string | null | undefined>,
  label: string
) => {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean))) as string[];

  if (uniqueIds.length === 0) {
    return;
  }

  let count = 0;

  switch (model) {
    case "productCategory":
      count = await prisma.productCategory.count({ where: { id: { in: uniqueIds }, firmId } });
      break;
    case "unit":
      count = await prisma.unit.count({ where: { id: { in: uniqueIds }, firmId } });
      break;
    case "taxRate":
      count = await prisma.taxRate.count({ where: { id: { in: uniqueIds }, firmId } });
      break;
    case "account":
      count = await prisma.account.count({ where: { id: { in: uniqueIds }, firmId } });
      break;
    case "product":
      count = await prisma.product.count({ where: { id: { in: uniqueIds }, firmId } });
      break;
    case "warehouse":
      count = await prisma.warehouse.count({ where: { id: { in: uniqueIds }, firmId } });
      break;
  }

  if (count !== uniqueIds.length) {
    throw new BadRequestError(`${label} contains ids that do not belong to this firm`);
  }
};

const ensureVariantIdsBelong = async (
  firmId: string,
  items: Array<{ productId: string; variantId?: string | null }>
) => {
  const variantIds = Array.from(new Set(items.map((item) => item.variantId).filter(Boolean))) as string[];

  if (variantIds.length === 0) {
    return;
  }

  const variants = await prisma.productVariant.findMany({
    where: { id: { in: variantIds }, firmId },
    select: { id: true, productId: true },
  });
  const variantMap = new Map(variants.map((variant) => [variant.id, variant.productId]));

  for (const item of items) {
    if (item.variantId && variantMap.get(item.variantId) !== item.productId) {
      throw new BadRequestError("Variant contains ids that do not belong to the selected product");
    }
  }
};

const ensureLocationsBelong = async (
  items: Array<{ warehouseId: string; locationId?: string | null }>
) => {
  const locationIds = Array.from(new Set(items.map((item) => item.locationId).filter(Boolean))) as string[];

  if (locationIds.length === 0) {
    return;
  }

  const locations = await prisma.inventoryLocation.findMany({
    where: { id: { in: locationIds } },
    select: { id: true, warehouseId: true },
  });
  const locationMap = new Map(locations.map((location) => [location.id, location.warehouseId]));

  for (const item of items) {
    if (item.locationId && locationMap.get(item.locationId) !== item.warehouseId) {
      throw new BadRequestError("Location contains ids that do not belong to the selected warehouse");
    }
  }
};

export const listAuditLogs: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const { page, limit, skip } = getPagination(req);
  const where: Prisma.AuditLogWhereInput = {
    firmId: req.params.firmId,
    ...(req.query.action ? { action: req.query.action as string } : {}),
    ...(req.query.entityType ? { entityType: req.query.entityType as string } : {}),
    ...(req.query.actorUserId ? { actorUserId: req.query.actorUserId as string } : {}),
    ...((req.query.from || req.query.to) && {
      createdAt: {
        ...(req.query.from ? { gte: req.query.from as unknown as Date } : {}),
        ...(req.query.to ? { lte: req.query.to as unknown as Date } : {}),
      },
    }),
  };
  const cacheKey = `${operationsCachePrefix(req.params.firmId)}audit:${JSON.stringify({
    page,
    limit,
    q: req.query,
  })}`;
  const cached = await cache.getJson<CachedPage<{ auditLogs: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  const [auditLogs, total] = await prisma.$transaction([
    prisma.auditLog.findMany({
      where,
      select: auditLogSelect,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.auditLog.count({ where }),
  ]);
  const data = { auditLogs };
  const meta = paginationMeta(page, limit, total);

  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);

  res.json({ success: true, data, meta });
};

export const getAuditLog: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const auditLog = await prisma.auditLog.findFirst({
    where: { id: req.params.auditLogId, firmId: req.params.firmId },
    select: auditLogSelect,
  });

  if (!auditLog) {
    throw new NotFoundError("Audit log not found");
  }

  res.json({ success: true, data: { auditLog } });
};

export const listAuditLogsForEntity: RequestHandler = async (req, res) => {
  req.query.entityType = req.params.entityType;
  const { page, limit, skip } = getPagination(req);
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const where: Prisma.AuditLogWhereInput = {
    firmId: req.params.firmId,
    entityType: req.params.entityType,
    entityId: req.params.entityId,
  };
  const [auditLogs, total] = await prisma.$transaction([
    prisma.auditLog.findMany({
      where,
      select: auditLogSelect,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.auditLog.count({ where }),
  ]);

  res.json({ success: true, data: { auditLogs }, meta: paginationMeta(page, limit, total) });
};

export const importProducts: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await ensureIdsBelong("unit", req.params.firmId, req.body.items.map((item: { unitId: string }) => item.unitId), "Unit");
  await ensureIdsBelong("productCategory", req.params.firmId, req.body.items.map((item: { categoryId?: string | null }) => item.categoryId), "Category");
  await ensureIdsBelong("taxRate", req.params.firmId, req.body.items.map((item: { taxRateId?: string | null }) => item.taxRateId), "Tax rate");
  await ensureIdsBelong("account", req.params.firmId, req.body.items.flatMap((item: { inventoryAccountId?: string | null; incomeAccountId?: string | null; expenseAccountId?: string | null }) => [item.inventoryAccountId, item.incomeAccountId, item.expenseAccountId]), "Account");

  try {
    const result = await prisma.product.createMany({
      data: req.body.items.map((item: Record<string, unknown>) => ({
        ...item,
        firmId: req.params.firmId,
      })),
      skipDuplicates: true,
    });

    await invalidateImportCaches(req.params.firmId);

    res.status(201).json({ success: true, data: { inserted: result.count } });
  } catch (error) {
    mapPrismaError(error, "One or more product SKUs already exist");
  }
};

export const importParties: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await ensureIdsBelong("account", req.params.firmId, req.body.items.flatMap((item: { payableAccountId?: string | null; receivableAccountId?: string | null }) => [item.payableAccountId, item.receivableAccountId]), "Account");

  try {
    const result = await prisma.party.createMany({
      data: req.body.items.map((item: Record<string, unknown>) => ({
        ...item,
        firmId: req.params.firmId,
      })),
      skipDuplicates: true,
    });

    await invalidateImportCaches(req.params.firmId);

    res.status(201).json({ success: true, data: { inserted: result.count } });
  } catch (error) {
    mapPrismaError(error, "One or more parties already exist");
  }
};

export const importAccounts: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await ensureIdsBelong("account", req.params.firmId, req.body.items.map((item: { parentId?: string | null }) => item.parentId), "Parent account");

  try {
    const result = await prisma.account.createMany({
      data: req.body.items.map((item: Record<string, unknown>) => ({
        ...item,
        firmId: req.params.firmId,
      })),
      skipDuplicates: true,
    });

    await invalidateImportCaches(req.params.firmId);

    res.status(201).json({ success: true, data: { inserted: result.count } });
  } catch (error) {
    mapPrismaError(error, "One or more account codes already exist");
  }
};

export const importOpeningStock: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await ensureIdsBelong("product", req.params.firmId, req.body.items.map((item: { productId: string }) => item.productId), "Product");
  await ensureIdsBelong("warehouse", req.params.firmId, req.body.items.map((item: { warehouseId: string }) => item.warehouseId), "Warehouse");
  await ensureVariantIdsBelong(req.params.firmId, req.body.items);
  await ensureLocationsBelong(req.body.items);

  const result = await prisma.$transaction(async (tx) => {
    let inserted = 0;

    for (const item of req.body.items) {
      const existingLot = await tx.stockLot.findFirst({
        where: {
          firmId: req.params.firmId,
          productId: item.productId,
          variantId: item.variantId ?? null,
          warehouseId: item.warehouseId,
          lotNumber: item.lotNumber,
        },
        select: { id: true },
      });
      const lot = existingLot
        ? await tx.stockLot.update({
            where: { id: existingLot.id },
            data: {
              quantityOnHand: { increment: item.quantity },
              ...(item.locationId !== undefined ? { locationId: item.locationId } : {}),
              ...(item.expiresOn !== undefined ? { expiresOn: item.expiresOn } : {}),
              ...(item.unitCost !== undefined ? { unitCost: item.unitCost } : {}),
            },
            select: { id: true },
          })
        : await tx.stockLot.create({
            data: {
              firmId: req.params.firmId,
              productId: item.productId,
              variantId: item.variantId,
              warehouseId: item.warehouseId,
              locationId: item.locationId,
              lotNumber: item.lotNumber,
              expiresOn: item.expiresOn,
              quantityOnHand: item.quantity,
              unitCost: item.unitCost,
            },
            select: { id: true },
          });

      await tx.stockMovement.create({
        data: {
          firmId: req.params.firmId,
          productId: item.productId,
          variantId: item.variantId,
          warehouseId: item.warehouseId,
          locationId: item.locationId,
          lotId: lot.id,
          type: "OPENING_BALANCE",
          referenceType: "IMPORT",
          quantity: item.quantity,
          unitCost: item.unitCost,
          totalCost: item.unitCost ? Number(item.quantity) * Number(item.unitCost) : undefined,
          occurredAt: req.body.occurredAt,
          notes: item.notes ?? req.body.notes,
        },
      });
      inserted += 1;
    }

    return { inserted };
  });

  await invalidateImportCaches(req.params.firmId);

  res.status(201).json({ success: true, data: result });
};

export const exportProducts: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const products = await prisma.product.findMany({
    where: { firmId: req.params.firmId },
    select: {
      sku: true,
      name: true,
      type: true,
      status: true,
      barcode: true,
      hsnCode: true,
      defaultCost: true,
      defaultPrice: true,
      reorderLevel: true,
      reorderQuantity: true,
      categoryId: true,
      unitId: true,
      taxRateId: true,
    },
    orderBy: { name: "asc" },
  });

  sendCsv(
    res,
    "products.csv",
    [
      "sku",
      "name",
      "type",
      "status",
      "barcode",
      "hsnCode",
      "defaultCost",
      "defaultPrice",
      "reorderLevel",
      "reorderQuantity",
      "categoryId",
      "unitId",
      "taxRateId",
    ],
    products
  );
};

export const exportParties: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const parties = await prisma.party.findMany({
    where: { firmId: req.params.firmId },
    select: {
      type: true,
      status: true,
      displayName: true,
      legalName: true,
      email: true,
      phone: true,
      taxId: true,
      openingBalance: true,
      creditLimit: true,
    },
    orderBy: { displayName: "asc" },
  });

  sendCsv(
    res,
    "parties.csv",
    [
      "type",
      "status",
      "displayName",
      "legalName",
      "email",
      "phone",
      "taxId",
      "openingBalance",
      "creditLimit",
    ],
    parties
  );
};

export const exportInventory: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const inventory = await prisma.stockLot.findMany({
    where: { firmId: req.params.firmId },
    select: {
      productId: true,
      variantId: true,
      warehouseId: true,
      locationId: true,
      lotNumber: true,
      quantityOnHand: true,
      unitCost: true,
      expiresOn: true,
    },
    orderBy: { createdAt: "desc" },
  });

  sendCsv(
    res,
    "inventory.csv",
    [
      "productId",
      "variantId",
      "warehouseId",
      "locationId",
      "lotNumber",
      "quantityOnHand",
      "unitCost",
      "expiresOn",
    ],
    inventory
  );
};

export const exportAccounts: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const accounts = await prisma.account.findMany({
    where: { firmId: req.params.firmId },
    select: {
      code: true,
      name: true,
      type: true,
      normalBalance: true,
      parentId: true,
      isSystem: true,
      isActive: true,
    },
    orderBy: { code: "asc" },
  });

  sendCsv(
    res,
    "accounts.csv",
    ["code", "name", "type", "normalBalance", "parentId", "isSystem", "isActive"],
    accounts
  );
};

const lookupCache = async <T>(
  firmId: string,
  key: string,
  fetcher: () => Promise<T>
) => {
  const cacheKey = `${lookupCachePrefix(firmId)}${key}`;
  const cached = await cache.getJson<T>(cacheKey);

  if (cached) {
    return { cached: true, data: cached };
  }

  const data = await fetcher();
  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  return { cached: false, data };
};

const contains = (q?: unknown) =>
  q ? { contains: q as string, mode: "insensitive" as const } : undefined;

export const lookupProducts: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const limit = Number(req.query.limit ?? 25);
  const q = req.query.q;
  const result = await lookupCache(req.params.firmId, `products:${q ?? ""}:${limit}`, () =>
    prisma.product.findMany({
      where: {
        firmId: req.params.firmId,
        status: "ACTIVE",
        ...(q ? { OR: [{ name: contains(q) }, { sku: contains(q) }, { barcode: contains(q) }] } : {}),
      },
      select: { id: true, sku: true, name: true, type: true, unitId: true, defaultPrice: true },
      orderBy: { name: "asc" },
      take: limit,
    })
  );

  res.json({ success: true, data: { products: result.data }, meta: { cached: result.cached } });
};

export const lookupParties: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const limit = Number(req.query.limit ?? 25);
  const q = req.query.q;
  const result = await lookupCache(req.params.firmId, `parties:${q ?? ""}:${limit}`, () =>
    prisma.party.findMany({
      where: {
        firmId: req.params.firmId,
        status: "ACTIVE",
        ...(q ? { OR: [{ displayName: contains(q) }, { phone: contains(q) }, { email: contains(q) }] } : {}),
      },
      select: { id: true, type: true, displayName: true, email: true, phone: true },
      orderBy: { displayName: "asc" },
      take: limit,
    })
  );

  res.json({ success: true, data: { parties: result.data }, meta: { cached: result.cached } });
};

export const lookupAccounts: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const limit = Number(req.query.limit ?? 25);
  const q = req.query.q;
  const result = await lookupCache(req.params.firmId, `accounts:${q ?? ""}:${limit}`, () =>
    prisma.account.findMany({
      where: {
        firmId: req.params.firmId,
        isActive: true,
        ...(q ? { OR: [{ name: contains(q) }, { code: contains(q) }] } : {}),
      },
      select: { id: true, code: true, name: true, type: true, normalBalance: true },
      orderBy: { code: "asc" },
      take: limit,
    })
  );

  res.json({ success: true, data: { accounts: result.data }, meta: { cached: result.cached } });
};

export const lookupTaxRates: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const limit = Number(req.query.limit ?? 25);
  const q = req.query.q;
  const result = await lookupCache(req.params.firmId, `tax-rates:${q ?? ""}:${limit}`, () =>
    prisma.taxRate.findMany({
      where: { firmId: req.params.firmId, isActive: true, ...(q ? { name: contains(q) } : {}) },
      select: { id: true, name: true, type: true, rate: true, isCompound: true },
      orderBy: { name: "asc" },
      take: limit,
    })
  );

  res.json({ success: true, data: { taxRates: result.data }, meta: { cached: result.cached } });
};

export const lookupWarehouses: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const limit = Number(req.query.limit ?? 25);
  const q = req.query.q;
  const result = await lookupCache(req.params.firmId, `warehouses:${q ?? ""}:${limit}`, () =>
    prisma.warehouse.findMany({
      where: {
        firmId: req.params.firmId,
        isActive: true,
        ...(q ? { OR: [{ name: contains(q) }, { code: contains(q) }] } : {}),
      },
      select: { id: true, code: true, name: true },
      orderBy: { name: "asc" },
      take: limit,
    })
  );

  res.json({ success: true, data: { warehouses: result.data }, meta: { cached: result.cached } });
};

export const lookupUnits: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const limit = Number(req.query.limit ?? 25);
  const q = req.query.q;
  const result = await lookupCache(req.params.firmId, `units:${q ?? ""}:${limit}`, () =>
    prisma.unit.findMany({
      where: {
        firmId: req.params.firmId,
        ...(q ? { OR: [{ name: contains(q) }, { code: contains(q) }] } : {}),
      },
      select: { id: true, code: true, name: true, precision: true },
      orderBy: { name: "asc" },
      take: limit,
    })
  );

  res.json({ success: true, data: { units: result.data }, meta: { cached: result.cached } });
};

export const lookupCategories: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const limit = Number(req.query.limit ?? 25);
  const q = req.query.q;
  const result = await lookupCache(req.params.firmId, `categories:${q ?? ""}:${limit}`, () =>
    prisma.productCategory.findMany({
      where: {
        firmId: req.params.firmId,
        ...(q ? { OR: [{ name: contains(q) }, { slug: contains(q) }] } : {}),
      },
      select: { id: true, parentId: true, name: true, slug: true },
      orderBy: { name: "asc" },
      take: limit,
    })
  );

  res.json({ success: true, data: { categories: result.data }, meta: { cached: result.cached } });
};
