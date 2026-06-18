import { randomUUID } from "node:crypto";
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

const warehouseSelect = {
  id: true,
  firmId: true,
  name: true,
  code: true,
  addressId: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  address: {
    select: {
      id: true,
      label: true,
      line1: true,
      city: true,
      state: true,
      countryCode: true,
    },
  },
};

const locationSelect = {
  id: true,
  warehouseId: true,
  name: true,
  code: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
};

const stockLotSelect = {
  id: true,
  firmId: true,
  productId: true,
  variantId: true,
  warehouseId: true,
  locationId: true,
  lotNumber: true,
  expiresOn: true,
  quantityOnHand: true,
  unitCost: true,
  createdAt: true,
  updatedAt: true,
  product: { select: { id: true, sku: true, name: true, allowNegativeStock: true, reorderLevel: true } },
  variant: { select: { id: true, sku: true, name: true } },
  warehouse: { select: { id: true, code: true, name: true } },
  location: { select: { id: true, code: true, name: true } },
};

const stockMovementSelect = {
  id: true,
  firmId: true,
  productId: true,
  variantId: true,
  warehouseId: true,
  locationId: true,
  lotId: true,
  type: true,
  referenceType: true,
  referenceId: true,
  quantity: true,
  unitCost: true,
  totalCost: true,
  occurredAt: true,
  notes: true,
  createdAt: true,
  product: { select: { id: true, sku: true, name: true } },
  variant: { select: { id: true, sku: true, name: true } },
  warehouse: { select: { id: true, code: true, name: true } },
  location: { select: { id: true, code: true, name: true } },
  lot: { select: { id: true, lotNumber: true, expiresOn: true } },
};

const inventoryCachePrefix = (firmId: string) => `firm:${firmId}:inventory:`;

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

const invalidateInventoryCache = async (firmId: string) => {
  await cache.delByPrefix(inventoryCachePrefix(firmId));
  await cache.delByPrefix(`firm:${firmId}:catalog:`);
};

const ensureAddressInFirm = async (firmId: string, addressId?: string | null) => {
  if (!addressId) {
    return;
  }

  const address = await prisma.address.findFirst({
    where: { id: addressId, firmId },
    select: { id: true },
  });

  if (!address) {
    throw new BadRequestError("Address does not belong to this firm");
  }
};

const ensureWarehouseInFirm = async (firmId: string, warehouseId: string) => {
  const warehouse = await prisma.warehouse.findFirst({
    where: { id: warehouseId, firmId },
    select: { id: true, firmId: true, isActive: true },
  });

  if (!warehouse) {
    throw new NotFoundError("Warehouse not found");
  }

  return warehouse;
};

const ensureLocationInWarehouse = async (
  warehouseId: string,
  locationId?: string | null
) => {
  if (!locationId) {
    return;
  }

  const location = await prisma.inventoryLocation.findFirst({
    where: { id: locationId, warehouseId },
    select: { id: true, isActive: true },
  });

  if (!location) {
    throw new BadRequestError("Location does not belong to this warehouse");
  }

  if (!location.isActive) {
    throw new BadRequestError("Location is not active");
  }
};

const ensureProductInFirm = async (firmId: string, productId: string) => {
  const product = await prisma.product.findFirst({
    where: { id: productId, firmId },
    select: {
      id: true,
      firmId: true,
      type: true,
      status: true,
      allowNegativeStock: true,
      reorderLevel: true,
      defaultCost: true,
    },
  });

  if (!product) {
    throw new BadRequestError("Product does not belong to this firm");
  }

  if (product.type === "SERVICE") {
    throw new BadRequestError("Service products cannot be stocked");
  }

  return product;
};

const ensureVariantInProduct = async (
  firmId: string,
  productId: string,
  variantId?: string | null
) => {
  if (!variantId) {
    return;
  }

  const variant = await prisma.productVariant.findFirst({
    where: { id: variantId, firmId, productId, isActive: true },
    select: { id: true },
  });

  if (!variant) {
    throw new BadRequestError("Variant does not belong to this product");
  }
};

const ensureStockTarget = async (
  firmId: string,
  productId: string,
  variantId: string | null | undefined,
  warehouseId: string,
  locationId: string | null | undefined
) => {
  const [product, warehouse] = await Promise.all([
    ensureProductInFirm(firmId, productId),
    ensureWarehouseInFirm(firmId, warehouseId),
  ]);

  if (!warehouse.isActive) {
    throw new BadRequestError("Warehouse is not active");
  }

  await ensureVariantInProduct(firmId, productId, variantId);
  await ensureLocationInWarehouse(warehouseId, locationId);

  return product;
};

const totalCostFor = (quantity: number, unitCost?: unknown) => {
  if (unitCost === null || unitCost === undefined) {
    return undefined;
  }

  return quantity * Number(unitCost);
};

const assertCanDecrease = (
  currentQuantity: unknown,
  delta: number,
  allowNegativeStock: boolean
) => {
  if (!allowNegativeStock && Number(currentQuantity) + delta < 0) {
    throw new BadRequestError("Stock would become negative");
  }
};

const findLotForOpening = async (
  tx: Prisma.TransactionClient,
  firmId: string,
  productId: string,
  variantId: string | null | undefined,
  warehouseId: string,
  lotNumber: string
) => {
  return tx.stockLot.findFirst({
    where: {
      firmId,
      productId,
      variantId: variantId ?? null,
      warehouseId,
      lotNumber,
    },
    select: {
      id: true,
      firmId: true,
      productId: true,
      variantId: true,
      warehouseId: true,
      locationId: true,
      lotNumber: true,
      expiresOn: true,
      quantityOnHand: true,
      unitCost: true,
    },
  });
};

export const createWarehouse: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await ensureAddressInFirm(req.params.firmId, req.body.addressId);

  try {
    const warehouse = await prisma.warehouse.create({
      data: {
        firmId: req.params.firmId,
        name: req.body.name,
        code: req.body.code,
        addressId: req.body.addressId,
        isActive: req.body.isActive,
      },
      select: warehouseSelect,
    });

    await invalidateInventoryCache(req.params.firmId);

    res.status(201).json({ success: true, data: { warehouse } });
  } catch (error) {
    mapPrismaError(error, "Warehouse code already exists for this firm");
  }
};

export const listWarehouses: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const { page, limit, skip } = getPagination(req);
  const isActive = req.query.isActive as boolean | undefined;
  const cacheKey = `${inventoryCachePrefix(req.params.firmId)}warehouses:list:page:${page}:limit:${limit}:active:${isActive ?? "all"}`;
  const cached = await cache.getJson<CachedPage<{ warehouses: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  const where: Prisma.WarehouseWhereInput = {
    firmId: req.params.firmId,
    ...(isActive !== undefined ? { isActive } : {}),
  };
  const [warehouses, total] = await prisma.$transaction([
    prisma.warehouse.findMany({
      where,
      select: warehouseSelect,
      orderBy: { code: "asc" },
      skip,
      take: limit,
    }),
    prisma.warehouse.count({ where }),
  ]);
  const data = { warehouses };
  const meta = paginationMeta(page, limit, total);

  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);

  res.json({ success: true, data, meta });
};

export const getWarehouse: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const cacheKey = `${inventoryCachePrefix(req.params.firmId)}warehouses:${req.params.warehouseId}`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const warehouse = await prisma.warehouse.findFirst({
    where: { id: req.params.warehouseId, firmId: req.params.firmId },
    select: {
      ...warehouseSelect,
      locations: {
        select: locationSelect,
        orderBy: { code: "asc" },
      },
    },
  });

  if (!warehouse) {
    throw new NotFoundError("Warehouse not found");
  }

  const data = { warehouse };
  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const updateWarehouse: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existingWarehouse = await ensureWarehouseInFirm(req.params.firmId, req.params.warehouseId);
  await ensureAddressInFirm(req.params.firmId, req.body.addressId);

  try {
    const warehouse = await prisma.warehouse.update({
      where: { id: existingWarehouse.id },
      data: {
        ...(req.body.name !== undefined ? { name: req.body.name } : {}),
        ...(req.body.code !== undefined ? { code: req.body.code } : {}),
        ...(req.body.addressId !== undefined ? { addressId: req.body.addressId } : {}),
        ...(req.body.isActive !== undefined ? { isActive: req.body.isActive } : {}),
      },
      select: warehouseSelect,
    });

    await invalidateInventoryCache(req.params.firmId);

    res.json({ success: true, data: { warehouse } });
  } catch (error) {
    mapPrismaError(error, "Warehouse code already exists for this firm");
  }
};

export const deleteWarehouse: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existingWarehouse = await ensureWarehouseInFirm(req.params.firmId, req.params.warehouseId);

  const warehouse = await prisma.warehouse.update({
    where: { id: existingWarehouse.id },
    data: { isActive: false },
    select: warehouseSelect,
  });

  await invalidateInventoryCache(req.params.firmId);

  res.json({ success: true, message: "Warehouse deactivated", data: { warehouse } });
};

export const updateWarehouseStatus: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existingWarehouse = await ensureWarehouseInFirm(req.params.firmId, req.params.warehouseId);

  const warehouse = await prisma.warehouse.update({
    where: { id: existingWarehouse.id },
    data: { isActive: req.body.isActive },
    select: warehouseSelect,
  });

  await invalidateInventoryCache(req.params.firmId);

  res.json({ success: true, data: { warehouse } });
};

export const createLocation: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const warehouse = await ensureWarehouseInFirm(req.params.firmId, req.params.warehouseId);

  try {
    const location = await prisma.inventoryLocation.create({
      data: {
        warehouseId: warehouse.id,
        name: req.body.name,
        code: req.body.code,
        isActive: req.body.isActive,
      },
      select: locationSelect,
    });

    await invalidateInventoryCache(req.params.firmId);

    res.status(201).json({ success: true, data: { location } });
  } catch (error) {
    mapPrismaError(error, "Location code already exists for this warehouse");
  }
};

export const listLocations: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  await ensureWarehouseInFirm(req.params.firmId, req.params.warehouseId);

  const cacheKey = `${inventoryCachePrefix(req.params.firmId)}warehouses:${req.params.warehouseId}:locations`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const locations = await prisma.inventoryLocation.findMany({
    where: { warehouseId: req.params.warehouseId },
    select: locationSelect,
    orderBy: { code: "asc" },
  });
  const data = { locations };

  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const updateLocation: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await ensureWarehouseInFirm(req.params.firmId, req.params.warehouseId);
  await ensureLocationInWarehouse(req.params.warehouseId, req.params.locationId);

  try {
    const location = await prisma.inventoryLocation.update({
      where: { id: req.params.locationId },
      data: {
        ...(req.body.name !== undefined ? { name: req.body.name } : {}),
        ...(req.body.code !== undefined ? { code: req.body.code } : {}),
        ...(req.body.isActive !== undefined ? { isActive: req.body.isActive } : {}),
      },
      select: locationSelect,
    });

    await invalidateInventoryCache(req.params.firmId);

    res.json({ success: true, data: { location } });
  } catch (error) {
    mapPrismaError(error, "Location code already exists for this warehouse");
  }
};

export const deleteLocation: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await ensureWarehouseInFirm(req.params.firmId, req.params.warehouseId);
  await ensureLocationInWarehouse(req.params.warehouseId, req.params.locationId);

  const location = await prisma.inventoryLocation.update({
    where: { id: req.params.locationId },
    data: { isActive: false },
    select: locationSelect,
  });

  await invalidateInventoryCache(req.params.firmId);

  res.json({ success: true, message: "Location deactivated", data: { location } });
};

export const createStockLot: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await ensureStockTarget(
    req.params.firmId,
    req.body.productId,
    req.body.variantId,
    req.body.warehouseId,
    req.body.locationId
  );

  try {
    const lot = await prisma.stockLot.create({
      data: {
        firmId: req.params.firmId,
        productId: req.body.productId,
        variantId: req.body.variantId,
        warehouseId: req.body.warehouseId,
        locationId: req.body.locationId,
        lotNumber: req.body.lotNumber,
        expiresOn: req.body.expiresOn,
        unitCost: req.body.unitCost,
      },
      select: stockLotSelect,
    });

    await invalidateInventoryCache(req.params.firmId);

    res.status(201).json({ success: true, data: { lot } });
  } catch (error) {
    mapPrismaError(error, "Stock lot already exists for this product and warehouse");
  }
};

export const listStockLots: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const { page, limit, skip } = getPagination(req);
  const {
    productId,
    variantId,
    warehouseId,
    expiringBefore,
  } = req.query as {
    productId?: string;
    variantId?: string;
    warehouseId?: string;
    positiveOnly?: boolean;
    expiringBefore?: Date;
  };
  const positiveOnly = (req.query as { positiveOnly?: boolean }).positiveOnly === true;
  const cacheKey = `${inventoryCachePrefix(req.params.firmId)}lots:list:page:${page}:limit:${limit}:product:${productId ?? "all"}:variant:${variantId ?? "all"}:warehouse:${warehouseId ?? "all"}:positive:${positiveOnly}:expires:${expiringBefore?.toISOString() ?? "all"}`;
  const cached = await cache.getJson<CachedPage<{ lots: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  const where: Prisma.StockLotWhereInput = {
    firmId: req.params.firmId,
    ...(productId ? { productId } : {}),
    ...(variantId ? { variantId } : {}),
    ...(warehouseId ? { warehouseId } : {}),
    ...(positiveOnly ? { quantityOnHand: { gt: 0 } } : {}),
    ...(expiringBefore ? { expiresOn: { lte: expiringBefore } } : {}),
  };
  const [lots, total] = await prisma.$transaction([
    prisma.stockLot.findMany({
      where,
      select: stockLotSelect,
      orderBy: [{ updatedAt: "desc" }],
      skip,
      take: limit,
    }),
    prisma.stockLot.count({ where }),
  ]);
  const data = { lots };
  const meta = paginationMeta(page, limit, total);

  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);

  res.json({ success: true, data, meta });
};

export const getStockLot: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const cacheKey = `${inventoryCachePrefix(req.params.firmId)}lots:${req.params.lotId}`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const lot = await prisma.stockLot.findFirst({
    where: { id: req.params.lotId, firmId: req.params.firmId },
    select: stockLotSelect,
  });

  if (!lot) {
    throw new NotFoundError("Stock lot not found");
  }

  const data = { lot };
  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const updateStockLot: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existingLot = await prisma.stockLot.findFirst({
    where: { id: req.params.lotId, firmId: req.params.firmId },
    select: { id: true, warehouseId: true },
  });

  if (!existingLot) {
    throw new NotFoundError("Stock lot not found");
  }

  await ensureLocationInWarehouse(existingLot.warehouseId, req.body.locationId);

  const lot = await prisma.stockLot.update({
    where: { id: existingLot.id },
    data: {
      ...(req.body.locationId !== undefined ? { locationId: req.body.locationId } : {}),
      ...(req.body.expiresOn !== undefined ? { expiresOn: req.body.expiresOn } : {}),
      ...(req.body.unitCost !== undefined ? { unitCost: req.body.unitCost } : {}),
    },
    select: stockLotSelect,
  });

  await invalidateInventoryCache(req.params.firmId);

  res.json({ success: true, data: { lot } });
};

export const listStockMovements: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const { page, limit, skip } = getPagination(req);
  const { productId, variantId, warehouseId, lotId, type } = req.query as {
    productId?: string;
    variantId?: string;
    warehouseId?: string;
    lotId?: string;
    type?: Prisma.EnumStockMovementTypeFilter<"StockMovement">;
  };
  const cacheKey = `${inventoryCachePrefix(req.params.firmId)}movements:list:page:${page}:limit:${limit}:product:${productId ?? "all"}:variant:${variantId ?? "all"}:warehouse:${warehouseId ?? "all"}:lot:${lotId ?? "all"}:type:${String(type ?? "all")}`;
  const cached = await cache.getJson<CachedPage<{ movements: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  const where: Prisma.StockMovementWhereInput = {
    firmId: req.params.firmId,
    ...(productId ? { productId } : {}),
    ...(variantId ? { variantId } : {}),
    ...(warehouseId ? { warehouseId } : {}),
    ...(lotId ? { lotId } : {}),
    ...(type ? { type } : {}),
  };
  const [movements, total] = await prisma.$transaction([
    prisma.stockMovement.findMany({
      where,
      select: stockMovementSelect,
      orderBy: { occurredAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.stockMovement.count({ where }),
  ]);
  const data = { movements };
  const meta = paginationMeta(page, limit, total);

  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);

  res.json({ success: true, data, meta });
};

export const getStockMovement: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const movement = await prisma.stockMovement.findFirst({
    where: { id: req.params.movementId, firmId: req.params.firmId },
    select: stockMovementSelect,
  });

  if (!movement) {
    throw new NotFoundError("Stock movement not found");
  }

  res.json({ success: true, data: { movement } });
};

export const createOpeningStock: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const occurredAt = req.body.occurredAt ?? new Date();
  const referenceId = randomUUID();

  const movements = await prisma.$transaction(async (tx) => {
    const createdMovements = [];

    for (const item of req.body.items) {
      await ensureStockTarget(
        req.params.firmId,
        item.productId,
        item.variantId,
        item.warehouseId,
        item.locationId
      );

      const quantity = Number(item.quantity);
      const existingLot = await findLotForOpening(
        tx,
        req.params.firmId,
        item.productId,
        item.variantId,
        item.warehouseId,
        item.lotNumber
      );
      const lot = existingLot
        ? await tx.stockLot.update({
          where: { id: existingLot.id },
          data: {
            quantityOnHand: { increment: quantity },
            locationId: item.locationId,
            expiresOn: item.expiresOn,
            unitCost: item.unitCost ?? existingLot.unitCost,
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
            quantityOnHand: quantity,
            unitCost: item.unitCost,
          },
          select: { id: true },
        });

      const movement = await tx.stockMovement.create({
        data: {
          firmId: req.params.firmId,
          productId: item.productId,
          variantId: item.variantId,
          warehouseId: item.warehouseId,
          locationId: item.locationId,
          lotId: lot.id,
          type: "OPENING_BALANCE",
          referenceType: "OPENING_STOCK",
          referenceId,
          quantity,
          unitCost: item.unitCost,
          totalCost: totalCostFor(quantity, item.unitCost),
          occurredAt,
          notes: item.notes ?? req.body.notes,
        },
        select: stockMovementSelect,
      });
      createdMovements.push(movement);
    }

    return createdMovements;
  });

  await invalidateInventoryCache(req.params.firmId);

  res.status(201).json({ success: true, data: { referenceId, movements } });
};

export const createStockAdjustment: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const occurredAt = req.body.occurredAt ?? new Date();
  const referenceId = randomUUID();

  const movements = await prisma.$transaction(async (tx) => {
    const createdMovements = [];

    for (const item of req.body.items) {
      const lot = await tx.stockLot.findFirst({
        where: { id: item.lotId, firmId: req.params.firmId },
        select: {
          id: true,
          productId: true,
          variantId: true,
          warehouseId: true,
          locationId: true,
          quantityOnHand: true,
          unitCost: true,
          product: { select: { allowNegativeStock: true } },
        },
      });

      if (!lot) {
        throw new NotFoundError("Stock lot not found");
      }

      const quantity = Number(item.quantity);
      assertCanDecrease(lot.quantityOnHand, quantity, lot.product.allowNegativeStock);

      await tx.stockLot.update({
        where: { id: lot.id },
        data: {
          quantityOnHand: { increment: quantity },
          ...(item.unitCost !== undefined ? { unitCost: item.unitCost } : {}),
        },
      });

      const movement = await tx.stockMovement.create({
        data: {
          firmId: req.params.firmId,
          productId: lot.productId,
          variantId: lot.variantId,
          warehouseId: lot.warehouseId,
          locationId: lot.locationId,
          lotId: lot.id,
          type: quantity > 0 ? "ADJUSTMENT_IN" : "ADJUSTMENT_OUT",
          referenceType: "STOCK_ADJUSTMENT",
          referenceId,
          quantity,
          unitCost: item.unitCost ?? lot.unitCost,
          totalCost: totalCostFor(quantity, item.unitCost ?? lot.unitCost),
          occurredAt,
          notes: item.notes ?? req.body.notes,
        },
        select: stockMovementSelect,
      });
      createdMovements.push(movement);
    }

    return createdMovements;
  });

  await invalidateInventoryCache(req.params.firmId);

  res.status(201).json({ success: true, data: { referenceId, movements } });
};

export const createStockTransfer: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const occurredAt = req.body.occurredAt ?? new Date();
  const referenceId = randomUUID();

  const movements = await prisma.$transaction(async (tx) => {
    const createdMovements = [];

    for (const item of req.body.items) {
      const sourceLot = await tx.stockLot.findFirst({
        where: { id: item.lotId, firmId: req.params.firmId },
        select: {
          id: true,
          productId: true,
          variantId: true,
          warehouseId: true,
          locationId: true,
          lotNumber: true,
          expiresOn: true,
          quantityOnHand: true,
          unitCost: true,
          product: { select: { allowNegativeStock: true } },
        },
      });

      if (!sourceLot) {
        throw new NotFoundError("Stock lot not found");
      }

      await ensureStockTarget(
        req.params.firmId,
        sourceLot.productId,
        sourceLot.variantId,
        item.toWarehouseId,
        item.toLocationId
      );

      const quantity = Number(item.quantity);
      assertCanDecrease(sourceLot.quantityOnHand, -quantity, sourceLot.product.allowNegativeStock);

      await tx.stockLot.update({
        where: { id: sourceLot.id },
        data: { quantityOnHand: { decrement: quantity } },
      });

      const targetLot = await findLotForOpening(
        tx,
        req.params.firmId,
        sourceLot.productId,
        sourceLot.variantId,
        item.toWarehouseId,
        sourceLot.lotNumber
      );
      const destinationLot = targetLot
        ? await tx.stockLot.update({
          where: { id: targetLot.id },
          data: {
            quantityOnHand: { increment: quantity },
            locationId: item.toLocationId,
          },
          select: { id: true },
        })
        : await tx.stockLot.create({
          data: {
            firmId: req.params.firmId,
            productId: sourceLot.productId,
            variantId: sourceLot.variantId,
            warehouseId: item.toWarehouseId,
            locationId: item.toLocationId,
            lotNumber: sourceLot.lotNumber,
            expiresOn: sourceLot.expiresOn,
            quantityOnHand: quantity,
            unitCost: sourceLot.unitCost,
          },
          select: { id: true },
        });

      const common = {
        firmId: req.params.firmId,
        productId: sourceLot.productId,
        variantId: sourceLot.variantId,
        referenceType: "STOCK_TRANSFER",
        referenceId,
        unitCost: sourceLot.unitCost,
        totalCost: totalCostFor(quantity, sourceLot.unitCost),
        occurredAt,
        notes: item.notes ?? req.body.notes,
      };
      const outMovement = await tx.stockMovement.create({
        data: {
          ...common,
          warehouseId: sourceLot.warehouseId,
          locationId: sourceLot.locationId,
          lotId: sourceLot.id,
          type: "TRANSFER_OUT",
          quantity: -quantity,
        },
        select: stockMovementSelect,
      });
      const inMovement = await tx.stockMovement.create({
        data: {
          ...common,
          warehouseId: item.toWarehouseId,
          locationId: item.toLocationId,
          lotId: destinationLot.id,
          type: "TRANSFER_IN",
          quantity,
        },
        select: stockMovementSelect,
      });

      createdMovements.push(outMovement, inMovement);
    }

    return createdMovements;
  });

  await invalidateInventoryCache(req.params.firmId);

  res.status(201).json({ success: true, data: { referenceId, movements } });
};

export const getInventorySummary: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const cacheKey = `${inventoryCachePrefix(req.params.firmId)}summary`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const lots = await prisma.stockLot.findMany({
    where: { firmId: req.params.firmId },
    select: {
      quantityOnHand: true,
      unitCost: true,
      productId: true,
      warehouseId: true,
    },
  });
  const totalQuantityOnHand = lots.reduce((total, lot) => total + Number(lot.quantityOnHand), 0);
  const totalValuation = lots.reduce(
    (total, lot) => total + Number(lot.quantityOnHand) * Number(lot.unitCost ?? 0),
    0
  );
  const data = {
    summary: {
      productCount: new Set(lots.map((lot) => lot.productId)).size,
      warehouseCount: new Set(lots.map((lot) => lot.warehouseId)).size,
      lotCount: lots.length,
      totalQuantityOnHand,
      totalValuation,
    },
  };

  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const getLowStock: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const { page, limit } = getPagination(req);
  const cacheKey = `${inventoryCachePrefix(req.params.firmId)}low-stock:page:${page}:limit:${limit}`;
  const cached = await cache.getJson<CachedPage<{ products: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  const products = await prisma.product.findMany({
    where: {
      firmId: req.params.firmId,
      status: "ACTIVE",
      reorderLevel: { not: null },
    },
    select: {
      id: true,
      sku: true,
      name: true,
      reorderLevel: true,
      stockLots: { select: { quantityOnHand: true } },
    },
    orderBy: { name: "asc" },
  });
  const lowProducts = products
    .map((product) => ({
      id: product.id,
      sku: product.sku,
      name: product.name,
      reorderLevel: product.reorderLevel,
      quantityOnHand: product.stockLots.reduce(
        (total, lot) => total + Number(lot.quantityOnHand),
        0
      ),
    }))
    .filter((product) => product.quantityOnHand < Number(product.reorderLevel));
  const start = (page - 1) * limit;
  const pagedProducts = lowProducts.slice(start, start + limit);
  const data = { products: pagedProducts };
  const meta = paginationMeta(page, limit, lowProducts.length);

  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);

  res.json({ success: true, data, meta });
};

export const getExpiringStock: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const { page, limit, skip } = getPagination(req);
  const before = (req.query.before as Date | undefined) ?? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  const cacheKey = `${inventoryCachePrefix(req.params.firmId)}expiring-stock:page:${page}:limit:${limit}:before:${before.toISOString()}`;
  const cached = await cache.getJson<CachedPage<{ lots: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  const where: Prisma.StockLotWhereInput = {
    firmId: req.params.firmId,
    expiresOn: { not: null, lte: before },
    quantityOnHand: { gt: 0 },
  };
  const [lots, total] = await prisma.$transaction([
    prisma.stockLot.findMany({
      where,
      select: stockLotSelect,
      orderBy: { expiresOn: "asc" },
      skip,
      take: limit,
    }),
    prisma.stockLot.count({ where }),
  ]);
  const data = { lots };
  const meta = paginationMeta(page, limit, total);

  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);

  res.json({ success: true, data, meta });
};

export const getInventoryValuation: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const cacheKey = `${inventoryCachePrefix(req.params.firmId)}valuation`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const lots = await prisma.stockLot.findMany({
    where: { firmId: req.params.firmId },
    select: {
      quantityOnHand: true,
      unitCost: true,
      product: { select: { id: true, sku: true, name: true } },
      warehouse: { select: { id: true, code: true, name: true } },
    },
  });
  const byProduct = new Map<string, { product: unknown; quantityOnHand: number; valuation: number }>();
  const byWarehouse = new Map<string, { warehouse: unknown; quantityOnHand: number; valuation: number }>();

  for (const lot of lots) {
    const quantityOnHand = Number(lot.quantityOnHand);
    const valuation = quantityOnHand * Number(lot.unitCost ?? 0);
    const productRow = byProduct.get(lot.product.id) ?? {
      product: lot.product,
      quantityOnHand: 0,
      valuation: 0,
    };
    productRow.quantityOnHand += quantityOnHand;
    productRow.valuation += valuation;
    byProduct.set(lot.product.id, productRow);

    const warehouseRow = byWarehouse.get(lot.warehouse.id) ?? {
      warehouse: lot.warehouse,
      quantityOnHand: 0,
      valuation: 0,
    };
    warehouseRow.quantityOnHand += quantityOnHand;
    warehouseRow.valuation += valuation;
    byWarehouse.set(lot.warehouse.id, warehouseRow);
  }

  const data = {
    valuation: {
      totalValuation: Array.from(byProduct.values()).reduce((total, row) => total + row.valuation, 0),
      byProduct: Array.from(byProduct.values()),
      byWarehouse: Array.from(byWarehouse.values()),
    },
  };

  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};
