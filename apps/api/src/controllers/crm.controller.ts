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

const partySelect = {
  id: true,
  firmId: true,
  type: true,
  status: true,
  displayName: true,
  legalName: true,
  email: true,
  phone: true,
  taxId: true,
  openingBalance: true,
  creditLimit: true,
  payableAccountId: true,
  receivableAccountId: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
};

const partyContactSelect = {
  id: true,
  partyId: true,
  name: true,
  email: true,
  phone: true,
  title: true,
  isPrimary: true,
  createdAt: true,
  updatedAt: true,
};

const partyAddressSelect = {
  id: true,
  firmId: true,
  partyId: true,
  label: true,
  line1: true,
  line2: true,
  city: true,
  state: true,
  postalCode: true,
  countryCode: true,
  isBilling: true,
  isShipping: true,
  createdAt: true,
  updatedAt: true,
};

const crmCachePrefix = (firmId: string) => `firm:${firmId}:crm:`;
const partyCachePrefix = (firmId: string) => `${crmCachePrefix(firmId)}parties:`;
const partyChildCachePrefix = (firmId: string, partyId: string) => `${partyCachePrefix(firmId)}${partyId}:`;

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

const invalidatePartyCache = async (firmId: string, partyId?: string) => {
  await cache.delByPrefix(partyCachePrefix(firmId));

  if (partyId) {
    await cache.delByPrefix(partyChildCachePrefix(firmId, partyId));
  }
};

const ensurePartyInFirm = async (firmId: string, partyId: string) => {
  const party = await prisma.party.findFirst({
    where: { id: partyId, firmId },
    select: {
      id: true,
      firmId: true,
      status: true,
    },
  });

  if (!party) {
    throw new NotFoundError("Party not found");
  }

  return party;
};

const ensureContactInParty = async (partyId: string, contactId: string) => {
  const contact = await prisma.partyContact.findFirst({
    where: { id: contactId, partyId },
    select: { id: true },
  });

  if (!contact) {
    throw new NotFoundError("Party contact not found");
  }

  return contact;
};

const ensureAddressInParty = async (firmId: string, partyId: string, addressId: string) => {
  const address = await prisma.address.findFirst({
    where: { id: addressId, firmId, partyId },
    select: { id: true },
  });

  if (!address) {
    throw new NotFoundError("Party address not found");
  }

  return address;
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

const createPartyData = (firmId: string, body: Record<string, unknown>) => ({
  firmId,
  type: body.type as "BUYER" | "SELLER" | "BOTH",
  displayName: body.displayName as string,
  ...(body.legalName !== undefined ? { legalName: body.legalName as string | null } : {}),
  ...(body.email !== undefined ? { email: body.email as string | null } : {}),
  ...(body.phone !== undefined ? { phone: body.phone as string | null } : {}),
  ...(body.taxId !== undefined ? { taxId: body.taxId as string | null } : {}),
  ...(body.openingBalance !== undefined ? { openingBalance: body.openingBalance as string | number } : {}),
  ...(body.creditLimit !== undefined ? { creditLimit: body.creditLimit as string | number | null } : {}),
  ...(body.payableAccountId !== undefined
    ? { payableAccountId: body.payableAccountId as string | null }
    : {}),
  ...(body.receivableAccountId !== undefined
    ? { receivableAccountId: body.receivableAccountId as string | null }
    : {}),
  ...(body.notes !== undefined ? { notes: body.notes as string | null } : {}),
});

const updatePartyData = (body: Record<string, unknown>) => ({
  ...(body.type !== undefined ? { type: body.type as "BUYER" | "SELLER" | "BOTH" } : {}),
  ...(body.displayName !== undefined ? { displayName: body.displayName as string } : {}),
  ...(body.legalName !== undefined ? { legalName: body.legalName as string | null } : {}),
  ...(body.email !== undefined ? { email: body.email as string | null } : {}),
  ...(body.phone !== undefined ? { phone: body.phone as string | null } : {}),
  ...(body.taxId !== undefined ? { taxId: body.taxId as string | null } : {}),
  ...(body.creditLimit !== undefined ? { creditLimit: body.creditLimit as string | number | null } : {}),
  ...(body.payableAccountId !== undefined
    ? { payableAccountId: body.payableAccountId as string | null }
    : {}),
  ...(body.receivableAccountId !== undefined
    ? { receivableAccountId: body.receivableAccountId as string | null }
    : {}),
  ...(body.notes !== undefined ? { notes: body.notes as string | null } : {}),
});

const listPartiesByType = async (
  req: Parameters<RequestHandler>[0],
  res: Parameters<RequestHandler>[1],
  partyType: "BUYER" | "SELLER"
) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const { page, limit, skip } = getPagination(req);
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const search = typeof req.query.search === "string" ? req.query.search : undefined;
  const cacheKey = `${partyCachePrefix(req.params.firmId)}type:${partyType}:page:${page}:limit:${limit}:status:${status ?? "all"}:search:${search ?? ""}`;
  const cached = await cache.getJson<CachedPage<{ parties: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  const where: Prisma.PartyWhereInput = {
    firmId: req.params.firmId,
    status: status as "ACTIVE" | "INACTIVE" | "BLOCKED" | undefined,
    type: { in: [partyType, "BOTH"] },
    ...(search
      ? {
        OR: [
          { displayName: { contains: search, mode: "insensitive" } },
          { legalName: { contains: search, mode: "insensitive" } },
          { email: { contains: search, mode: "insensitive" } },
          { phone: { contains: search, mode: "insensitive" } },
          { taxId: { contains: search, mode: "insensitive" } },
        ],
      }
      : {}),
  };

  const [parties, total] = await prisma.$transaction([
    prisma.party.findMany({
      where,
      select: partySelect,
      orderBy: { displayName: "asc" },
      skip,
      take: limit,
    }),
    prisma.party.count({ where }),
  ]);
  const data = { parties };
  const meta = paginationMeta(page, limit, total);

  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);

  res.json({ success: true, data, meta });
};

export const createParty: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await ensureAccountsBelongToFirm(req.params.firmId, [
    req.body.payableAccountId,
    req.body.receivableAccountId,
  ]);

  try {
    const party = await prisma.party.create({
      data: createPartyData(req.params.firmId, req.body),
      select: partySelect,
    });

    await invalidatePartyCache(req.params.firmId);

    res.status(201).json({ success: true, data: { party } });
  } catch (error) {
    mapPrismaError(error, "Party display name already exists for this firm");
  }
};

export const listParties: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const { page, limit, skip } = getPagination(req);
  const { type, status, search } = req.query as {
    type?: "BUYER" | "SELLER" | "BOTH";
    status?: "ACTIVE" | "INACTIVE" | "BLOCKED";
    search?: string;
  };
  const cacheKey = `${partyCachePrefix(req.params.firmId)}list:page:${page}:limit:${limit}:type:${type ?? "all"}:status:${status ?? "all"}:search:${search ?? ""}`;
  const cached = await cache.getJson<CachedPage<{ parties: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  const where: Prisma.PartyWhereInput = {
    firmId: req.params.firmId,
    ...(type ? { type } : {}),
    ...(status ? { status } : {}),
    ...(search
      ? {
        OR: [
          { displayName: { contains: search, mode: "insensitive" } },
          { legalName: { contains: search, mode: "insensitive" } },
          { email: { contains: search, mode: "insensitive" } },
          { phone: { contains: search, mode: "insensitive" } },
          { taxId: { contains: search, mode: "insensitive" } },
        ],
      }
      : {}),
  };
  const [parties, total] = await prisma.$transaction([
    prisma.party.findMany({
      where,
      select: partySelect,
      orderBy: { displayName: "asc" },
      skip,
      take: limit,
    }),
    prisma.party.count({ where }),
  ]);
  const data = { parties };
  const meta = paginationMeta(page, limit, total);

  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);

  res.json({ success: true, data, meta });
};

export const listBuyers: RequestHandler = (req, res, next) => {
  void listPartiesByType(req, res, "BUYER").catch(next);
};

export const listSellers: RequestHandler = (req, res, next) => {
  void listPartiesByType(req, res, "SELLER").catch(next);
};

export const getParty: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const cacheKey = `${partyChildCachePrefix(req.params.firmId, req.params.partyId)}detail`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const party = await prisma.party.findFirst({
    where: { id: req.params.partyId, firmId: req.params.firmId },
    select: {
      ...partySelect,
      contacts: {
        select: partyContactSelect,
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      },
      addresses: {
        select: partyAddressSelect,
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!party) {
    throw new NotFoundError("Party not found");
  }

  const data = { party };
  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const updateParty: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existingParty = await ensurePartyInFirm(req.params.firmId, req.params.partyId);
  await ensureAccountsBelongToFirm(req.params.firmId, [
    req.body.payableAccountId,
    req.body.receivableAccountId,
  ]);

  try {
    const party = await prisma.party.update({
      where: { id: existingParty.id },
      data: updatePartyData(req.body),
      select: partySelect,
    });

    await invalidatePartyCache(req.params.firmId, existingParty.id);

    res.json({ success: true, data: { party } });
  } catch (error) {
    mapPrismaError(error, "Party display name already exists for this firm");
  }
};

export const deleteParty: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existingParty = await ensurePartyInFirm(req.params.firmId, req.params.partyId);

  const party = await prisma.party.update({
    where: { id: existingParty.id },
    data: { status: "INACTIVE" },
    select: partySelect,
  });

  await invalidatePartyCache(req.params.firmId, existingParty.id);

  res.json({ success: true, message: "Party deactivated", data: { party } });
};

export const updatePartyStatus: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existingParty = await ensurePartyInFirm(req.params.firmId, req.params.partyId);

  const party = await prisma.party.update({
    where: { id: existingParty.id },
    data: { status: req.body.status },
    select: partySelect,
  });

  await invalidatePartyCache(req.params.firmId, existingParty.id);

  res.json({ success: true, data: { party } });
};

export const createPartyContact: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await ensurePartyInFirm(req.params.firmId, req.params.partyId);

  const contact = await prisma.$transaction(async (tx) => {
    if (req.body.isPrimary) {
      await tx.partyContact.updateMany({
        where: { partyId: req.params.partyId },
        data: { isPrimary: false },
      });
    }

    return tx.partyContact.create({
      data: {
        partyId: req.params.partyId,
        name: req.body.name,
        email: req.body.email,
        phone: req.body.phone,
        title: req.body.title,
        isPrimary: req.body.isPrimary,
      },
      select: partyContactSelect,
    });
  });

  await invalidatePartyCache(req.params.firmId, req.params.partyId);

  res.status(201).json({ success: true, data: { contact } });
};

export const listPartyContacts: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  await ensurePartyInFirm(req.params.firmId, req.params.partyId);

  const cacheKey = `${partyChildCachePrefix(req.params.firmId, req.params.partyId)}contacts`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const contacts = await prisma.partyContact.findMany({
    where: { partyId: req.params.partyId },
    select: partyContactSelect,
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
  });
  const data = { contacts };

  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const updatePartyContact: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await ensurePartyInFirm(req.params.firmId, req.params.partyId);
  const existingContact = await ensureContactInParty(req.params.partyId, req.params.contactId);

  const contact = await prisma.$transaction(async (tx) => {
    if (req.body.isPrimary) {
      await tx.partyContact.updateMany({
        where: { partyId: req.params.partyId, id: { not: existingContact.id } },
        data: { isPrimary: false },
      });
    }

    return tx.partyContact.update({
      where: { id: existingContact.id },
      data: {
        ...(req.body.name !== undefined ? { name: req.body.name } : {}),
        ...(req.body.email !== undefined ? { email: req.body.email } : {}),
        ...(req.body.phone !== undefined ? { phone: req.body.phone } : {}),
        ...(req.body.title !== undefined ? { title: req.body.title } : {}),
        ...(req.body.isPrimary !== undefined ? { isPrimary: req.body.isPrimary } : {}),
      },
      select: partyContactSelect,
    });
  });

  await invalidatePartyCache(req.params.firmId, req.params.partyId);

  res.json({ success: true, data: { contact } });
};

export const deletePartyContact: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await ensurePartyInFirm(req.params.firmId, req.params.partyId);
  const existingContact = await ensureContactInParty(req.params.partyId, req.params.contactId);

  await prisma.partyContact.delete({ where: { id: existingContact.id } });
  await invalidatePartyCache(req.params.firmId, req.params.partyId);

  res.json({ success: true, message: "Party contact deleted" });
};

export const createPartyAddress: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await ensurePartyInFirm(req.params.firmId, req.params.partyId);

  const address = await prisma.address.create({
    data: {
      firmId: req.params.firmId,
      partyId: req.params.partyId,
      ...req.body,
    },
    select: partyAddressSelect,
  });

  await invalidatePartyCache(req.params.firmId, req.params.partyId);

  res.status(201).json({ success: true, data: { address } });
};

export const listPartyAddresses: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  await ensurePartyInFirm(req.params.firmId, req.params.partyId);

  const cacheKey = `${partyChildCachePrefix(req.params.firmId, req.params.partyId)}addresses`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const addresses = await prisma.address.findMany({
    where: {
      firmId: req.params.firmId,
      partyId: req.params.partyId,
    },
    select: partyAddressSelect,
    orderBy: { createdAt: "desc" },
  });
  const data = { addresses };

  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const updatePartyAddress: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await ensurePartyInFirm(req.params.firmId, req.params.partyId);
  const existingAddress = await ensureAddressInParty(
    req.params.firmId,
    req.params.partyId,
    req.params.addressId
  );

  const address = await prisma.address.update({
    where: { id: existingAddress.id },
    data: req.body,
    select: partyAddressSelect,
  });

  await invalidatePartyCache(req.params.firmId, req.params.partyId);

  res.json({ success: true, data: { address } });
};

export const deletePartyAddress: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await ensurePartyInFirm(req.params.firmId, req.params.partyId);
  const existingAddress = await ensureAddressInParty(
    req.params.firmId,
    req.params.partyId,
    req.params.addressId
  );

  await prisma.address.delete({ where: { id: existingAddress.id } });
  await invalidatePartyCache(req.params.firmId, req.params.partyId);

  res.json({ success: true, message: "Party address deleted" });
};
