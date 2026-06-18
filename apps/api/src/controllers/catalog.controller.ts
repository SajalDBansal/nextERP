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

const categorySelect = {
  id: true,
  firmId: true,
  parentId: true,
  name: true,
  slug: true,
  description: true,
  createdAt: true,
  updatedAt: true,
};

const unitSelect = {
  id: true,
  firmId: true,
  name: true,
  code: true,
  precision: true,
  createdAt: true,
  updatedAt: true,
};

const productSelect = {
  id: true,
  firmId: true,
  categoryId: true,
  unitId: true,
  taxRateId: true,
  sku: true,
  name: true,
  description: true,
  type: true,
  status: true,
  barcode: true,
  hsnCode: true,
  trackLots: true,
  allowNegativeStock: true,
  reorderLevel: true,
  reorderQuantity: true,
  defaultCost: true,
  defaultPrice: true,
  inventoryAccountId: true,
  incomeAccountId: true,
  expenseAccountId: true,
  createdAt: true,
  updatedAt: true,
  category: { select: { id: true, name: true, slug: true } },
  unit: { select: { id: true, name: true, code: true, precision: true } },
  taxRate: { select: { id: true, name: true, rate: true, type: true } },
};

const variantSelect = {
  id: true,
  firmId: true,
  productId: true,
  sku: true,
  name: true,
  attributes: true,
  barcode: true,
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
  variant: { select: { id: true, sku: true, name: true } },
  warehouse: { select: { id: true, code: true, name: true } },
  location: { select: { id: true, code: true, name: true } },
  lot: { select: { id: true, lotNumber: true, expiresOn: true } },
};

const catalogCachePrefix = (firmId: string) => `firm:${firmId}:catalog:`;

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

const invalidateCatalogCache = async (firmId: string) => {
  await cache.delByPrefix(catalogCachePrefix(firmId));
};

const slugify = (value: string) => {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100)
    .replace(/^-+|-+$/g, "");
};

const normalizeSlug = (value: string) => {
  const slug = slugify(value);

  if (!slug) {
    throw new BadRequestError("Category slug cannot be empty after normalization");
  }

  return slug;
};

const ensureCategoryInFirm = async (firmId: string, categoryId: string) => {
  const category = await prisma.productCategory.findFirst({
    where: { id: categoryId, firmId },
    select: { id: true, parentId: true },
  });

  if (!category) {
    throw new NotFoundError("Category not found");
  }

  return category;
};

const ensureUnitInFirm = async (firmId: string, unitId: string) => {
  const unit = await prisma.unit.findFirst({
    where: { id: unitId, firmId },
    select: { id: true },
  });

  if (!unit) {
    throw new NotFoundError("Unit not found");
  }

  return unit;
};

const ensureProductInFirm = async (firmId: string, productId: string) => {
  const product = await prisma.product.findFirst({
    where: { id: productId, firmId },
    select: { id: true, firmId: true, status: true },
  });

  if (!product) {
    throw new NotFoundError("Product not found");
  }

  return product;
};

const ensureVariantInProduct = async (firmId: string, productId: string, variantId: string) => {
  const variant = await prisma.productVariant.findFirst({
    where: { id: variantId, firmId, productId },
    select: { id: true },
  });

  if (!variant) {
    throw new NotFoundError("Product variant not found");
  }

  return variant;
};

const ensureTaxRateInFirm = async (firmId: string, taxRateId?: string | null) => {
  if (!taxRateId) {
    return;
  }

  const taxRate = await prisma.taxRate.findFirst({
    where: { id: taxRateId, firmId, isActive: true },
    select: { id: true },
  });

  if (!taxRate) {
    throw new BadRequestError("Tax rate does not belong to this firm");
  }
};

const ensureAccountsBelongToFirm = async (
  firmId: string,
  accountIds: Array<string | null | undefined>
) => {
  const ids = Array.from(new Set(accountIds.filter((id): id is string => Boolean(id))));

  if (ids.length === 0) {
    return;
  }

  const accounts = await prisma.account.findMany({
    where: {
      id: { in: ids },
      firmId,
      isActive: true,
    },
    select: { id: true },
  });

  if (accounts.length !== ids.length) {
    throw new BadRequestError("One or more accounts do not belong to this firm");
  }
};

const ensureProductRelationsBelongToFirm = async (firmId: string, body: Record<string, unknown>) => {
  if (typeof body.categoryId === "string") {
    await ensureCategoryInFirm(firmId, body.categoryId);
  }

  if (typeof body.unitId === "string") {
    await ensureUnitInFirm(firmId, body.unitId);
  }

  await ensureTaxRateInFirm(firmId, body.taxRateId as string | null | undefined);
  await ensureAccountsBelongToFirm(firmId, [
    body.inventoryAccountId as string | null | undefined,
    body.incomeAccountId as string | null | undefined,
    body.expenseAccountId as string | null | undefined,
  ]);
};

const assertCategoryParentIsValid = async (
  firmId: string,
  categoryId: string | undefined,
  parentId: string | null | undefined
) => {
  if (!parentId) {
    return;
  }

  if (categoryId && parentId === categoryId) {
    throw new BadRequestError("Category cannot be its own parent");
  }

  await ensureCategoryInFirm(firmId, parentId);

  if (!categoryId) {
    return;
  }

  let cursor: string | null | undefined = parentId;

  while (cursor) {
    if (cursor === categoryId) {
      throw new BadRequestError("Category parent would create a cycle");
    }

    const parent: { parentId: string | null } | null = await prisma.productCategory.findFirst({
      where: { id: cursor, firmId },
      select: { parentId: true },
    });
    cursor = parent?.parentId;
  }
};

type CategoryTreeRow = {
  id: string;
  firmId: string;
  parentId: string | null;
  name: string;
  slug: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
};

type CategoryTreeNode = CategoryTreeRow & { children: CategoryTreeNode[] };

const buildCategoryTree = (
  categories: CategoryTreeRow[]
) => {
  const nodes = new Map<string, CategoryTreeNode>();

  for (const category of categories) {
    nodes.set(category.id, { ...category, children: [] });
  }

  const roots: CategoryTreeNode[] = [];

  for (const node of Array.from(nodes.values())) {
    if (node.parentId && nodes.has(node.parentId)) {
      nodes.get(node.parentId)?.children.push(node);
    } else {
      roots.push(node);
    }
  }

  return roots;
};

export const createCategory: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await assertCategoryParentIsValid(req.params.firmId, undefined, req.body.parentId);

  try {
    const category = await prisma.productCategory.create({
      data: {
        firmId: req.params.firmId,
        parentId: req.body.parentId,
        name: req.body.name,
        slug: normalizeSlug(req.body.slug ?? req.body.name),
        description: req.body.description,
      },
      select: categorySelect,
    });

    await invalidateCatalogCache(req.params.firmId);

    res.status(201).json({ success: true, data: { category } });
  } catch (error) {
    mapPrismaError(error, "Category slug already exists for this firm");
  }
};

export const listCategories: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const { page, limit, skip } = getPagination(req);
  const parentId = typeof req.query.parentId === "string" ? req.query.parentId : undefined;
  const search = typeof req.query.search === "string" ? req.query.search : undefined;
  const cacheKey = `${catalogCachePrefix(req.params.firmId)}categories:list:page:${page}:limit:${limit}:parent:${parentId ?? "all"}:search:${search ?? ""}`;
  const cached = await cache.getJson<CachedPage<{ categories: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  const where: Prisma.ProductCategoryWhereInput = {
    firmId: req.params.firmId,
    ...(parentId ? { parentId } : {}),
    ...(search
      ? {
        OR: [
          { name: { contains: search, mode: "insensitive" } },
          { slug: { contains: search, mode: "insensitive" } },
        ],
      }
      : {}),
  };
  const [categories, total] = await prisma.$transaction([
    prisma.productCategory.findMany({
      where,
      select: categorySelect,
      orderBy: [{ parentId: "asc" }, { name: "asc" }],
      skip,
      take: limit,
    }),
    prisma.productCategory.count({ where }),
  ]);
  const data = { categories };
  const meta = paginationMeta(page, limit, total);

  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);

  res.json({ success: true, data, meta });
};

export const getCategoryTree: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const cacheKey = `${catalogCachePrefix(req.params.firmId)}categories:tree`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const categories = await prisma.productCategory.findMany({
    where: { firmId: req.params.firmId },
    select: categorySelect,
    orderBy: { name: "asc" },
  });
  const data = { categories: buildCategoryTree(categories) };

  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const getCategory: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const cacheKey = `${catalogCachePrefix(req.params.firmId)}categories:${req.params.categoryId}`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const category = await prisma.productCategory.findFirst({
    where: { id: req.params.categoryId, firmId: req.params.firmId },
    select: {
      ...categorySelect,
      parent: { select: { id: true, name: true, slug: true } },
      children: { select: categorySelect, orderBy: { name: "asc" } },
    },
  });

  if (!category) {
    throw new NotFoundError("Category not found");
  }

  const data = { category };
  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const updateCategory: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await ensureCategoryInFirm(req.params.firmId, req.params.categoryId);
  await assertCategoryParentIsValid(req.params.firmId, req.params.categoryId, req.body.parentId);

  try {
    const category = await prisma.productCategory.update({
      where: { id: req.params.categoryId },
      data: {
        ...(req.body.parentId !== undefined ? { parentId: req.body.parentId } : {}),
        ...(req.body.name !== undefined ? { name: req.body.name } : {}),
        ...(req.body.slug !== undefined ? { slug: normalizeSlug(req.body.slug) } : {}),
        ...(req.body.description !== undefined ? { description: req.body.description } : {}),
      },
      select: categorySelect,
    });

    await invalidateCatalogCache(req.params.firmId);

    res.json({ success: true, data: { category } });
  } catch (error) {
    mapPrismaError(error, "Category slug already exists for this firm");
  }
};

export const deleteCategory: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const category = await ensureCategoryInFirm(req.params.firmId, req.params.categoryId);

  const [childCount, productCount] = await prisma.$transaction([
    prisma.productCategory.count({ where: { parentId: category.id, firmId: req.params.firmId } }),
    prisma.product.count({ where: { categoryId: category.id, firmId: req.params.firmId } }),
  ]);

  if (childCount > 0 || productCount > 0) {
    throw new BadRequestError("Category cannot be deleted while it has children or products");
  }

  await prisma.productCategory.delete({ where: { id: category.id } });
  await invalidateCatalogCache(req.params.firmId);

  res.json({ success: true, message: "Category deleted" });
};

export const createUnit: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);

  try {
    const unit = await prisma.unit.create({
      data: {
        firmId: req.params.firmId,
        name: req.body.name,
        code: req.body.code,
        precision: req.body.precision,
      },
      select: unitSelect,
    });

    await invalidateCatalogCache(req.params.firmId);

    res.status(201).json({ success: true, data: { unit } });
  } catch (error) {
    mapPrismaError(error, "Unit code already exists for this firm");
  }
};

export const listUnits: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const { page, limit, skip } = getPagination(req);
  const cacheKey = `${catalogCachePrefix(req.params.firmId)}units:list:page:${page}:limit:${limit}`;
  const cached = await cache.getJson<CachedPage<{ units: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  const where = { firmId: req.params.firmId };
  const [units, total] = await prisma.$transaction([
    prisma.unit.findMany({
      where,
      select: unitSelect,
      orderBy: { code: "asc" },
      skip,
      take: limit,
    }),
    prisma.unit.count({ where }),
  ]);
  const data = { units };
  const meta = paginationMeta(page, limit, total);

  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);

  res.json({ success: true, data, meta });
};

export const getUnit: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const cacheKey = `${catalogCachePrefix(req.params.firmId)}units:${req.params.unitId}`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const unit = await prisma.unit.findFirst({
    where: { id: req.params.unitId, firmId: req.params.firmId },
    select: unitSelect,
  });

  if (!unit) {
    throw new NotFoundError("Unit not found");
  }

  const data = { unit };
  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const updateUnit: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existingUnit = await ensureUnitInFirm(req.params.firmId, req.params.unitId);

  try {
    const unit = await prisma.unit.update({
      where: { id: existingUnit.id },
      data: {
        ...(req.body.name !== undefined ? { name: req.body.name } : {}),
        ...(req.body.code !== undefined ? { code: req.body.code } : {}),
        ...(req.body.precision !== undefined ? { precision: req.body.precision } : {}),
      },
      select: unitSelect,
    });

    await invalidateCatalogCache(req.params.firmId);

    res.json({ success: true, data: { unit } });
  } catch (error) {
    mapPrismaError(error, "Unit code already exists for this firm");
  }
};

export const deleteUnit: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const unit = await ensureUnitInFirm(req.params.firmId, req.params.unitId);
  const productCount = await prisma.product.count({
    where: { unitId: unit.id, firmId: req.params.firmId },
  });

  if (productCount > 0) {
    throw new BadRequestError("Unit cannot be deleted while assigned to products");
  }

  await prisma.unit.delete({ where: { id: unit.id } });
  await invalidateCatalogCache(req.params.firmId);

  res.json({ success: true, message: "Unit deleted" });
};

export const createProduct: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await ensureProductRelationsBelongToFirm(req.params.firmId, req.body);

  try {
    const product = await prisma.product.create({
      data: {
        firmId: req.params.firmId,
        ...req.body,
      },
      select: productSelect,
    });

    await invalidateCatalogCache(req.params.firmId);

    res.status(201).json({ success: true, data: { product } });
  } catch (error) {
    mapPrismaError(error, "Product SKU already exists for this firm");
  }
};

export const listProducts: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const { page, limit, skip } = getPagination(req);
  const { type, status, categoryId, search } = req.query as {
    type?: "STOCKED" | "NON_STOCKED" | "SERVICE" | "BUNDLE";
    status?: "DRAFT" | "ACTIVE" | "INACTIVE" | "DISCONTINUED";
    categoryId?: string;
    search?: string;
  };
  const cacheKey = `${catalogCachePrefix(req.params.firmId)}products:list:page:${page}:limit:${limit}:type:${type ?? "all"}:status:${status ?? "all"}:category:${categoryId ?? "all"}:search:${search ?? ""}`;
  const cached = await cache.getJson<CachedPage<{ products: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  const where: Prisma.ProductWhereInput = {
    firmId: req.params.firmId,
    ...(type ? { type } : {}),
    ...(status ? { status } : {}),
    ...(categoryId ? { categoryId } : {}),
    ...(search
      ? {
        OR: [
          { sku: { contains: search, mode: "insensitive" } },
          { name: { contains: search, mode: "insensitive" } },
          { barcode: { contains: search, mode: "insensitive" } },
          { hsnCode: { contains: search, mode: "insensitive" } },
        ],
      }
      : {}),
  };
  const [products, total] = await prisma.$transaction([
    prisma.product.findMany({
      where,
      select: productSelect,
      orderBy: { name: "asc" },
      skip,
      take: limit,
    }),
    prisma.product.count({ where }),
  ]);
  const data = { products };
  const meta = paginationMeta(page, limit, total);

  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);

  res.json({ success: true, data, meta });
};

export const searchProducts: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const { page, limit, skip } = getPagination(req);
  const q = String(req.query.q);
  const status = req.query.status as
    | "DRAFT"
    | "ACTIVE"
    | "INACTIVE"
    | "DISCONTINUED"
    | undefined;
  const cacheKey = `${catalogCachePrefix(req.params.firmId)}products:search:q:${q}:status:${status ?? "all"}:page:${page}:limit:${limit}`;
  const cached = await cache.getJson<CachedPage<{ products: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  const where: Prisma.ProductWhereInput = {
    firmId: req.params.firmId,
    ...(status ? { status } : {}),
    OR: [
      { sku: { contains: q, mode: "insensitive" } },
      { name: { contains: q, mode: "insensitive" } },
      { barcode: { contains: q, mode: "insensitive" } },
      { variants: { some: { sku: { contains: q, mode: "insensitive" }, isActive: true } } },
      { variants: { some: { name: { contains: q, mode: "insensitive" }, isActive: true } } },
    ],
  };
  const [products, total] = await prisma.$transaction([
    prisma.product.findMany({
      where,
      select: productSelect,
      orderBy: { name: "asc" },
      skip,
      take: limit,
    }),
    prisma.product.count({ where }),
  ]);
  const data = { products };
  const meta = paginationMeta(page, limit, total);

  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);

  res.json({ success: true, data, meta });
};

export const getProduct: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const cacheKey = `${catalogCachePrefix(req.params.firmId)}products:${req.params.productId}`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const product = await prisma.product.findFirst({
    where: { id: req.params.productId, firmId: req.params.firmId },
    select: {
      ...productSelect,
      variants: {
        where: { isActive: true },
        select: variantSelect,
        orderBy: { name: "asc" },
      },
    },
  });

  if (!product) {
    throw new NotFoundError("Product not found");
  }

  const data = { product };
  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const updateProduct: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existingProduct = await ensureProductInFirm(req.params.firmId, req.params.productId);
  await ensureProductRelationsBelongToFirm(req.params.firmId, req.body);

  try {
    const product = await prisma.product.update({
      where: { id: existingProduct.id },
      data: req.body,
      select: productSelect,
    });

    await invalidateCatalogCache(req.params.firmId);

    res.json({ success: true, data: { product } });
  } catch (error) {
    mapPrismaError(error, "Product SKU already exists for this firm");
  }
};

export const deleteProduct: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existingProduct = await ensureProductInFirm(req.params.firmId, req.params.productId);

  const product = await prisma.product.update({
    where: { id: existingProduct.id },
    data: { status: "INACTIVE" },
    select: productSelect,
  });

  await invalidateCatalogCache(req.params.firmId);

  res.json({ success: true, message: "Product deactivated", data: { product } });
};

export const updateProductStatus: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existingProduct = await ensureProductInFirm(req.params.firmId, req.params.productId);

  const product = await prisma.product.update({
    where: { id: existingProduct.id },
    data: { status: req.body.status },
    select: productSelect,
  });

  await invalidateCatalogCache(req.params.firmId);

  res.json({ success: true, data: { product } });
};

export const getProductStock: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  await ensureProductInFirm(req.params.firmId, req.params.productId);

  const cacheKey = `${catalogCachePrefix(req.params.firmId)}products:${req.params.productId}:stock`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const lots = await prisma.stockLot.findMany({
    where: { firmId: req.params.firmId, productId: req.params.productId },
    select: stockLotSelect,
    orderBy: [{ warehouseId: "asc" }, { variantId: "asc" }, { lotNumber: "asc" }],
  });
  const summaryMap = new Map<
    string,
    {
      variantId: string | null;
      warehouseId: string;
      locationId: string | null;
      quantityOnHand: number;
    }
  >();

  for (const lot of lots) {
    const key = `${lot.variantId ?? "base"}:${lot.warehouseId}:${lot.locationId ?? "none"}`;
    const current = summaryMap.get(key) ?? {
      variantId: lot.variantId,
      warehouseId: lot.warehouseId,
      locationId: lot.locationId,
      quantityOnHand: 0,
    };
    current.quantityOnHand += Number(lot.quantityOnHand);
    summaryMap.set(key, current);
  }

  const data = {
    stock: {
      totalQuantityOnHand: Array.from(summaryMap.values()).reduce(
        (total, row) => total + row.quantityOnHand,
        0
      ),
      summary: Array.from(summaryMap.values()),
      lots,
    },
  };

  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const getProductLedger: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  await ensureProductInFirm(req.params.firmId, req.params.productId);

  const { page, limit, skip } = getPagination(req);
  const variantId = typeof req.query.variantId === "string" ? req.query.variantId : undefined;
  const warehouseId = typeof req.query.warehouseId === "string" ? req.query.warehouseId : undefined;
  const cacheKey = `${catalogCachePrefix(req.params.firmId)}products:${req.params.productId}:ledger:page:${page}:limit:${limit}:variant:${variantId ?? "all"}:warehouse:${warehouseId ?? "all"}`;
  const cached = await cache.getJson<CachedPage<{ movements: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  if (variantId) {
    await ensureVariantInProduct(req.params.firmId, req.params.productId, variantId);
  }

  if (warehouseId) {
    const warehouse = await prisma.warehouse.findFirst({
      where: { id: warehouseId, firmId: req.params.firmId },
      select: { id: true },
    });

    if (!warehouse) {
      throw new BadRequestError("Warehouse does not belong to this firm");
    }
  }

  const where: Prisma.StockMovementWhereInput = {
    firmId: req.params.firmId,
    productId: req.params.productId,
    ...(variantId ? { variantId } : {}),
    ...(warehouseId ? { warehouseId } : {}),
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

export const createProductVariant: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await ensureProductInFirm(req.params.firmId, req.params.productId);

  try {
    const variant = await prisma.productVariant.create({
      data: {
        firmId: req.params.firmId,
        productId: req.params.productId,
        sku: req.body.sku,
        name: req.body.name,
        attributes: req.body.attributes,
        barcode: req.body.barcode,
        isActive: req.body.isActive,
      },
      select: variantSelect,
    });

    await invalidateCatalogCache(req.params.firmId);

    res.status(201).json({ success: true, data: { variant } });
  } catch (error) {
    mapPrismaError(error, "Variant SKU already exists for this firm");
  }
};

export const listProductVariants: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  await ensureProductInFirm(req.params.firmId, req.params.productId);

  const cacheKey = `${catalogCachePrefix(req.params.firmId)}products:${req.params.productId}:variants`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const variants = await prisma.productVariant.findMany({
    where: { firmId: req.params.firmId, productId: req.params.productId, isActive: true },
    select: variantSelect,
    orderBy: { name: "asc" },
  });
  const data = { variants };

  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const getProductVariant: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  await ensureProductInFirm(req.params.firmId, req.params.productId);

  const cacheKey = `${catalogCachePrefix(req.params.firmId)}products:${req.params.productId}:variants:${req.params.variantId}`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const variant = await prisma.productVariant.findFirst({
    where: {
      id: req.params.variantId,
      firmId: req.params.firmId,
      productId: req.params.productId,
    },
    select: variantSelect,
  });

  if (!variant) {
    throw new NotFoundError("Product variant not found");
  }

  const data = { variant };
  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const updateProductVariant: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await ensureProductInFirm(req.params.firmId, req.params.productId);
  const existingVariant = await ensureVariantInProduct(
    req.params.firmId,
    req.params.productId,
    req.params.variantId
  );

  try {
    const variant = await prisma.productVariant.update({
      where: { id: existingVariant.id },
      data: req.body,
      select: variantSelect,
    });

    await invalidateCatalogCache(req.params.firmId);

    res.json({ success: true, data: { variant } });
  } catch (error) {
    mapPrismaError(error, "Variant SKU already exists for this firm");
  }
};

export const deleteProductVariant: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await ensureProductInFirm(req.params.firmId, req.params.productId);
  const existingVariant = await ensureVariantInProduct(
    req.params.firmId,
    req.params.productId,
    req.params.variantId
  );

  const variant = await prisma.productVariant.update({
    where: { id: existingVariant.id },
    data: { isActive: false },
    select: variantSelect,
  });

  await invalidateCatalogCache(req.params.firmId);

  res.json({ success: true, message: "Product variant deactivated", data: { variant } });
};
