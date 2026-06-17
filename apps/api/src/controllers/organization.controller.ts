import type { RequestHandler } from "express";
import { prisma } from "@repo/database";
import config from "../config/config";
import { cache } from "../services/cache.service";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "../utils/apiError";
import { createRandomToken, hashToken } from "../utils/crypto";

const CACHE_TTL_SECONDS = 60;

type CachedPage<T> = {
  data: T;
  meta: ReturnType<typeof paginationMeta>;
};

const firmSelect = {
  id: true,
  name: true,
  legalName: true,
  slug: true,
  registrationNo: true,
  taxId: true,
  currencyCode: true,
  timezone: true,
  valuation: true,
  isActive: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
};

const memberSelect = {
  id: true,
  firmId: true,
  userId: true,
  title: true,
  status: true,
  joinedAt: true,
  createdAt: true,
  updatedAt: true,
  user: {
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      status: true,
      emailVerified: true,
    },
  },
};

const invitationSelect = {
  id: true,
  firmId: true,
  email: true,
  roleHint: true,
  status: true,
  acceptedAt: true,
  expiresAt: true,
  createdAt: true,
  createdById: true,
};

const slugify = (value: string) => {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/^-+|-+$/g, "");
};

const normalizeSlug = (value: string) => {
  const normalized = slugify(value);

  if (!normalized) {
    throw new BadRequestError("Firm slug cannot be empty after normalization");
  }

  if (normalized.length > 80 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(normalized)) {
    throw new BadRequestError("Firm slug must contain only lowercase letters, numbers, and hyphens");
  }

  return normalized;
};

const getPagination = (req: Parameters<RequestHandler>[0]) => {
  const page = Number(req.query.page ?? 1);
  const limit = Number(req.query.limit ?? 20);

  return {
    page,
    limit,
    skip: (page - 1) * limit,
  };
};

const paginationMeta = (page: number, limit: number, total: number) => {
  return {
    page,
    limit,
    total,
    pages: Math.ceil(total / limit),
  };
};

const ensureAuthUser = (req: Parameters<RequestHandler>[0]) => {
  if (!req.user) {
    throw new UnauthorizedError();
  }

  return req.user;
};

const createInvitationToken = async () => {
  const token = createRandomToken(32);
  return {
    token,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + config.EMAIL_TOKEN_TTL_SECONDS * 1000),
  };
};

const devToken = (token: string) => {
  return config.NODE_ENV === "development" ? { invitationToken: token } : {};
};

const firmCachePrefix = (firmId: string) => `firm:${firmId}:`;
const userFirmCachePrefix = (userId: string) => `user:${userId}:firms:`;
const addressCachePrefix = (firmId: string) => `firm:${firmId}:addresses:`;
const memberCachePrefix = (firmId: string) => `${firmCachePrefix(firmId)}members:`;
const invitationCachePrefix = (firmId: string) => `${firmCachePrefix(firmId)}invitations:`;

const invalidateFirmCache = async (firmId: string, userId?: string) => {
  await cache.delByPrefix(firmCachePrefix(firmId));

  if (userId) {
    await cache.delByPrefix(userFirmCachePrefix(userId));
  }
};

const invalidateMemberCache = async (firmId: string, userId?: string) => {
  await cache.delByPrefix(memberCachePrefix(firmId));

  if (userId) {
    await cache.delByPrefix(userFirmCachePrefix(userId));
  }
};

const invalidateInvitationCache = async (firmId: string) => {
  await cache.delByPrefix(invitationCachePrefix(firmId));
};

const markExpiredInvitations = async (firmId: string) => {
  const result = await prisma.firmInvitation.updateMany({
    where: {
      firmId,
      status: "PENDING",
      acceptedAt: null,
      expiresAt: { lte: new Date() },
    },
    data: { status: "EXPIRED" },
  });

  if (result.count > 0) {
    await invalidateInvitationCache(firmId);
  }
};

const findActiveMembership = async (firmId: string, userId: string) => {
  return prisma.firmMember.findFirst({
    where: {
      firmId,
      userId,
      status: "ACTIVE",
    },
    select: {
      id: true,
      firmId: true,
      userId: true,
      firm: {
        select: {
          id: true,
          createdById: true,
          isActive: true,
        },
      },
    },
  });
};

const requireFirmExists = async (firmId: string) => {
  const firm = await prisma.firm.findUnique({
    where: { id: firmId },
    select: {
      id: true,
      createdById: true,
      isActive: true,
    },
  });

  if (!firm) {
    throw new NotFoundError("Firm not found");
  }

  return firm;
};

const requireFirmMember = async (firmId: string, userId: string) => {
  const firm = await requireFirmExists(firmId);
  const member = await findActiveMembership(firmId, userId);

  if (!member) {
    throw new ForbiddenError("You do not have access to this firm");
  }

  if (!firm.isActive) {
    throw new BadRequestError("Firm is not active");
  }

  return member;
};

const requireFirmOwner = async (firmId: string, userId: string) => {
  const member = await requireFirmMember(firmId, userId);

  if (member.firm.createdById !== userId) {
    throw new ForbiddenError("Only the firm owner can perform this action");
  }

  return member;
};

const uniqueSlug = async (baseSlug: string) => {
  const safeBaseSlug = normalizeSlug(baseSlug || "firm");
  let candidate = safeBaseSlug;
  let suffix = 1;

  while (await prisma.firm.findUnique({ where: { slug: candidate }, select: { id: true } })) {
    suffix += 1;
    const suffixText = `-${suffix}`;
    candidate = `${safeBaseSlug.slice(0, 80 - suffixText.length)}${suffixText}`;
  }

  return candidate;
};

export const createFirm: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const {
    name,
    legalName,
    slug,
    registrationNo,
    taxId,
    currencyCode,
    timezone,
    valuation,
  } = req.body;
  const firmSlug = await uniqueSlug(slug || name);

  const firm = await prisma.firm.create({
    data: {
      name,
      legalName,
      slug: firmSlug,
      registrationNo,
      taxId,
      currencyCode,
      timezone,
      valuation,
      createdById: user.id,
      members: {
        create: {
          userId: user.id,
          title: "Owner",
          status: "ACTIVE",
          joinedAt: new Date(),
        },
      },
    },
    select: firmSelect,
  });

  await invalidateFirmCache(firm.id, user.id);

  res.status(201).json({
    success: true,
    data: { firm },
  });
};

export const listFirms: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const { page, limit, skip } = getPagination(req);
  const cacheKey = `${userFirmCachePrefix(user.id)}list:page:${page}:limit:${limit}`;
  const cached = await cache.getJson<CachedPage<{ firms: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  const where = {
    members: {
      some: {
        userId: user.id,
        status: "ACTIVE" as const,
      },
    },
  };
  const [firms, total] = await prisma.$transaction([
    prisma.firm.findMany({
      where,
      select: {
        ...firmSelect,
        members: {
          where: { userId: user.id },
          select: {
            id: true,
            title: true,
            status: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.firm.count({ where }),
  ]);

  const data = { firms };
  const meta = paginationMeta(page, limit, total);
  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);

  res.json({ success: true, data, meta });
};

export const getFirm: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const cacheKey = `${firmCachePrefix(req.params.firmId)}detail`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const firm = await prisma.firm.findUnique({
    where: { id: req.params.firmId },
    select: firmSelect,
  });

  if (!firm) {
    throw new NotFoundError("Firm not found");
  }

  const data = { firm };
  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const updateFirm: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);

  const normalizedSlug =
    req.body.slug !== undefined ? normalizeSlug(req.body.slug) : undefined;

  if (normalizedSlug) {
    const existingSlug = await prisma.firm.findUnique({
      where: { slug: normalizedSlug },
      select: { id: true },
    });

    if (existingSlug && existingSlug.id !== req.params.firmId) {
      throw new ConflictError("Firm slug is already in use");
    }
  }

  const allowedData = {
    ...(req.body.name !== undefined ? { name: req.body.name } : {}),
    ...(req.body.legalName !== undefined ? { legalName: req.body.legalName } : {}),
    ...(normalizedSlug !== undefined ? { slug: normalizedSlug } : {}),
    ...(req.body.registrationNo !== undefined
      ? { registrationNo: req.body.registrationNo }
      : {}),
    ...(req.body.taxId !== undefined ? { taxId: req.body.taxId } : {}),
    ...(req.body.currencyCode !== undefined ? { currencyCode: req.body.currencyCode } : {}),
    ...(req.body.timezone !== undefined ? { timezone: req.body.timezone } : {}),
    ...(req.body.valuation !== undefined ? { valuation: req.body.valuation } : {}),
  };

  const firm = await prisma.firm.update({
    where: { id: req.params.firmId },
    data: allowedData,
    select: firmSelect,
  });

  await invalidateFirmCache(req.params.firmId, user.id);

  res.json({
    success: true,
    data: { firm },
  });
};

export const deleteFirm: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);

  const firm = await prisma.firm.update({
    where: { id: req.params.firmId },
    data: { isActive: false },
    select: firmSelect,
  });

  await invalidateFirmCache(req.params.firmId, user.id);

  res.json({
    success: true,
    message: "Firm deactivated",
    data: { firm },
  });
};

export const updateFirmStatus: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);

  const firm = await prisma.firm.update({
    where: { id: req.params.firmId },
    data: { isActive: req.body.isActive },
    select: firmSelect,
  });

  await invalidateFirmCache(req.params.firmId, user.id);

  res.json({
    success: true,
    data: { firm },
  });
};

export const listMembers: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const { page, limit, skip } = getPagination(req);
  const cacheKey = `${memberCachePrefix(req.params.firmId)}list:page:${page}:limit:${limit}`;
  const cached = await cache.getJson<CachedPage<{ members: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  const where = { firmId: req.params.firmId };
  const [members, total] = await prisma.$transaction([
    prisma.firmMember.findMany({
      where,
      select: memberSelect,
      orderBy: { createdAt: "asc" },
      skip,
      take: limit,
    }),
    prisma.firmMember.count({ where }),
  ]);

  const data = { members };
  const meta = paginationMeta(page, limit, total);
  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);

  res.json({ success: true, data, meta });
};

export const getMember: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const cacheKey = `${firmCachePrefix(req.params.firmId)}members:${req.params.memberId}`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const member = await prisma.firmMember.findFirst({
    where: {
      id: req.params.memberId,
      firmId: req.params.firmId,
    },
    select: memberSelect,
  });

  if (!member) {
    throw new NotFoundError("Firm member not found");
  }

  const data = { member };
  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const updateMember: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);

  const existingMember = await prisma.firmMember.findFirst({
    where: {
      id: req.params.memberId,
      firmId: req.params.firmId,
    },
    select: { id: true, userId: true },
  });

  if (!existingMember) {
    throw new NotFoundError("Firm member not found");
  }

  if (existingMember.userId === user.id) {
    throw new BadRequestError("Owner membership cannot be modified");
  }

  const member = await prisma.firmMember.update({
    where: { id: existingMember.id },
    data: {
      ...(req.body.title !== undefined ? { title: req.body.title } : {}),
    },
    select: memberSelect,
  });

  await invalidateMemberCache(req.params.firmId, existingMember.userId);

  res.json({
    success: true,
    data: { member },
  });
};

export const deleteMember: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);

  const member = await prisma.firmMember.findFirst({
    where: {
      id: req.params.memberId,
      firmId: req.params.firmId,
    },
    select: {
      id: true,
      userId: true,
    },
  });

  if (!member) {
    throw new NotFoundError("Firm member not found");
  }

  if (member.userId === user.id) {
    throw new BadRequestError("Owner membership cannot be modified");
  }

  const removedMember = await prisma.firmMember.update({
    where: { id: member.id },
    data: { status: "REMOVED" },
    select: memberSelect,
  });

  await invalidateFirmCache(req.params.firmId, member.userId);

  res.json({
    success: true,
    message: "Firm member removed",
    data: { member: removedMember },
  });
};

export const updateMemberStatus: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);

  const member = await prisma.firmMember.findFirst({
    where: {
      id: req.params.memberId,
      firmId: req.params.firmId,
    },
    select: {
      id: true,
      userId: true,
    },
  });

  if (!member) {
    throw new NotFoundError("Firm member not found");
  }

  if (member.userId === user.id) {
    throw new BadRequestError("Owner membership cannot be modified");
  }

  const updatedMember = await prisma.firmMember.update({
    where: { id: member.id },
    data: {
      status: req.body.status,
      joinedAt: req.body.status === "ACTIVE" ? new Date() : undefined,
    },
    select: memberSelect,
  });

  await invalidateFirmCache(req.params.firmId, member.userId);

  res.json({
    success: true,
    data: { member: updatedMember },
  });
};

export const createInvitation: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const ownerMember = await requireFirmOwner(req.params.firmId, user.id);
  const { email, roleHint } = req.body;
  const existingMember = await prisma.firmMember.findFirst({
    where: {
      firmId: req.params.firmId,
      user: { email },
      status: { not: "REMOVED" },
    },
    select: { id: true },
  });

  if (existingMember) {
    throw new ConflictError("This user is already a member of the firm");
  }

  const invitationToken = await createInvitationToken();
  const invitation = await prisma.firmInvitation.upsert({
    where: {
      firmId_email: {
        firmId: req.params.firmId,
        email,
      },
    },
    update: {
      tokenHash: invitationToken.tokenHash,
      roleHint,
      expiresAt: invitationToken.expiresAt,
      acceptedAt: null,
      status: "PENDING",
      createdById: ownerMember.id,
    },
    create: {
      firmId: req.params.firmId,
      email,
      roleHint,
      tokenHash: invitationToken.tokenHash,
      expiresAt: invitationToken.expiresAt,
      status: "PENDING",
      createdById: ownerMember.id,
    },
    select: invitationSelect,
  });

  await invalidateFirmCache(req.params.firmId);

  res.status(201).json({
    success: true,
    data: {
      invitation,
      ...devToken(invitationToken.token),
    },
  });
};

export const listInvitations: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  await markExpiredInvitations(req.params.firmId);

  const { page, limit, skip } = getPagination(req);
  const includeExpiredQuery = req.query.includeExpired as boolean | string | undefined;
  const includeExpired = includeExpiredQuery === true || includeExpiredQuery === "true";
  const cacheKey = `${invitationCachePrefix(req.params.firmId)}list:page:${page}:limit:${limit}:includeExpired:${includeExpired}`;
  const cached = await cache.getJson<CachedPage<{ invitations: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  const where = {
    firmId: req.params.firmId,
    ...(includeExpired
      ? {}
      : {
        status: "PENDING" as const,
        acceptedAt: null,
        expiresAt: { gt: new Date() },
      }),
  };
  const [invitations, total] = await prisma.$transaction([
    prisma.firmInvitation.findMany({
      where,
      select: invitationSelect,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.firmInvitation.count({ where }),
  ]);

  const data = { invitations };
  const meta = paginationMeta(page, limit, total);
  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);

  res.json({ success: true, data, meta });
};

export const resendInvitation: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const ownerMember = await requireFirmOwner(req.params.firmId, user.id);
  const existingInvitation = await prisma.firmInvitation.findFirst({
    where: {
      id: req.params.invitationId,
      firmId: req.params.firmId,
    },
    select: {
      id: true,
      acceptedAt: true,
      status: true,
    },
  });

  if (!existingInvitation) {
    throw new NotFoundError("Invitation not found");
  }

  if (existingInvitation.acceptedAt || existingInvitation.status === "ACCEPTED") {
    throw new BadRequestError("Invitation has already been accepted");
  }

  if (existingInvitation.status === "CANCELLED") {
    throw new BadRequestError("Invitation has been cancelled");
  }

  const invitationToken = await createInvitationToken();
  const invitation = await prisma.firmInvitation.update({
    where: { id: existingInvitation.id },
    data: {
      tokenHash: invitationToken.tokenHash,
      expiresAt: invitationToken.expiresAt,
      status: "PENDING",
      createdById: ownerMember.id,
    },
    select: invitationSelect,
  });

  await invalidateFirmCache(req.params.firmId);

  res.json({
    success: true,
    message: "Invitation resent",
    data: {
      invitation,
      ...devToken(invitationToken.token),
    },
  });
};

export const deleteInvitation: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);

  const invitation = await prisma.firmInvitation.findFirst({
    where: {
      id: req.params.invitationId,
      firmId: req.params.firmId,
    },
    select: { id: true },
  });

  if (!invitation) {
    throw new NotFoundError("Invitation not found");
  }

  await prisma.firmInvitation.update({
    where: { id: invitation.id },
    data: { status: "CANCELLED" },
  });

  await invalidateFirmCache(req.params.firmId);

  res.json({
    success: true,
    message: "Invitation deleted",
  });
};

export const acceptInvitation: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const invitation = await prisma.firmInvitation.findUnique({
    where: { tokenHash: hashToken(req.body.token) },
    select: {
      id: true,
      firmId: true,
      email: true,
      status: true,
      acceptedAt: true,
      expiresAt: true,
      firm: {
        select: {
          isActive: true,
        },
      },
    },
  });

  if (!invitation) {
    throw new BadRequestError("Invitation token is invalid or expired");
  }

  if (invitation.acceptedAt || invitation.status === "ACCEPTED") {
    throw new BadRequestError("Invitation has already been accepted");
  }

  if (invitation.status === "CANCELLED") {
    throw new BadRequestError("Invitation has been cancelled");
  }

  if (invitation.status === "EXPIRED") {
    throw new BadRequestError("Invitation token is invalid or expired");
  }

  if (invitation.expiresAt <= new Date()) {
    await prisma.firmInvitation.update({
      where: { id: invitation.id },
      data: { status: "EXPIRED" },
    });
    await invalidateInvitationCache(invitation.firmId);
    throw new BadRequestError("Invitation token is invalid or expired");
  }

  if (!invitation.firm.isActive) {
    throw new BadRequestError("Firm is not active");
  }

  const authenticatedEmail = user.email?.trim().toLowerCase();
  const invitedEmail = invitation.email.trim().toLowerCase();

  if (!authenticatedEmail || authenticatedEmail !== invitedEmail) {
    throw new ForbiddenError("Invitation email does not match the authenticated user");
  }

  const member = await prisma.firmMember.upsert({
    where: {
      firmId_userId: {
        firmId: invitation.firmId,
        userId: user.id,
      },
    },
    update: {
      status: "ACTIVE",
      joinedAt: new Date(),
    },
    create: {
      firmId: invitation.firmId,
      userId: user.id,
      status: "ACTIVE",
      joinedAt: new Date(),
    },
    select: memberSelect,
  });

  await prisma.firmInvitation.update({
    where: { id: invitation.id },
    data: { acceptedAt: new Date(), status: "ACCEPTED" },
  });

  await invalidateFirmCache(invitation.firmId, user.id);

  res.json({
    success: true,
    message: "Invitation accepted",
    data: { member },
  });
};

const addressSelect = {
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

const invalidateAddressCache = async (firmId: string) => {
  await cache.delByPrefix(addressCachePrefix(firmId));
};

export const createAddress: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);

  const address = await prisma.address.create({
    data: {
      firmId: req.params.firmId,
      ...req.body,
    },
    select: addressSelect,
  });

  await invalidateAddressCache(req.params.firmId);

  res.status(201).json({ success: true, data: { address } });
};

export const listAddresses: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const { page, limit, skip } = getPagination(req);
  const cacheKey = `${addressCachePrefix(req.params.firmId)}list:page:${page}:limit:${limit}`;
  const cached = await cache.getJson<CachedPage<{ addresses: unknown }>>(cacheKey);

  if (cached) {
    return res.json({ success: true, ...cached, meta: { ...cached.meta, cached: true } });
  }

  const where = { firmId: req.params.firmId, partyId: null };
  const [addresses, total] = await prisma.$transaction([
    prisma.address.findMany({
      where,
      select: addressSelect,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.address.count({ where }),
  ]);

  const data = { addresses };
  const meta = paginationMeta(page, limit, total);
  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);

  res.json({ success: true, data, meta });
};

export const getAddress: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const cacheKey = `${addressCachePrefix(req.params.firmId)}detail:${req.params.addressId}`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const address = await prisma.address.findFirst({
    where: {
      id: req.params.addressId,
      firmId: req.params.firmId,
      partyId: null,
    },
    select: addressSelect,
  });

  if (!address) {
    throw new NotFoundError("Address not found");
  }

  const data = { address };
  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const updateAddress: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);

  const existingAddress = await prisma.address.findFirst({
    where: {
      id: req.params.addressId,
      firmId: req.params.firmId,
      partyId: null,
    },
    select: { id: true },
  });

  if (!existingAddress) {
    throw new NotFoundError("Address not found");
  }

  const address = await prisma.address.update({
    where: { id: existingAddress.id },
    data: req.body,
    select: addressSelect,
  });

  await invalidateAddressCache(req.params.firmId);

  res.json({ success: true, data: { address } });
};

export const deleteAddress: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);

  const existingAddress = await prisma.address.findFirst({
    where: {
      id: req.params.addressId,
      firmId: req.params.firmId,
      partyId: null,
    },
    select: { id: true },
  });

  if (!existingAddress) {
    throw new NotFoundError("Address not found");
  }

  await prisma.address.delete({ where: { id: existingAddress.id } });
  await invalidateAddressCache(req.params.firmId);

  res.json({ success: true, message: "Address deleted" });
};
