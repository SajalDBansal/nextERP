import type { RequestHandler } from "express";
import { Prisma, prisma } from "@repo/database";
import { cache } from "../services/cache.service";
import { ensureAuthUser, requireFirmMember, requireFirmOwner } from "../services/firmAccess.service";
import { BadRequestError, ConflictError, NotFoundError } from "../utils/apiError";

const CACHE_TTL_SECONDS = 60;

const billFormatSelect = {
  id: true,
  firmId: true,
  type: true,
  name: true,
  isDefault: true,
  title: true,
  subTitle: true,
  termsConditions: true,
  footerNote: true,
  signatureLabel: true,
  logoUrl: true,
  accentColor: true,
  customFields: true,
  printSettings: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
};

const firmSettingSelect = {
  id: true,
  firmId: true,
  general: true,
  inventory: true,
  accounting: true,
  tax: true,
  numbering: true,
  createdAt: true,
  updatedAt: true,
};

const settingsCachePrefix = (firmId: string) => `firm:${firmId}:settings:`;

const invalidateSettingsCache = async (firmId: string) => {
  await cache.delByPrefix(settingsCachePrefix(firmId));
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

const getBillFormatInFirm = async (firmId: string, formatId: string) => {
  const billFormat = await prisma.billFormat.findFirst({
    where: { id: formatId, firmId },
    select: billFormatSelect,
  });

  if (!billFormat) {
    throw new NotFoundError("Bill format not found");
  }

  return billFormat;
};

const normalizeJson = (value: unknown) => value as Prisma.InputJsonValue;

const getOrCreateFirmSetting = async (firmId: string) => {
  return prisma.firmSetting.upsert({
    where: { firmId },
    create: { firmId },
    update: {},
    select: firmSettingSelect,
  });
};

const numberingTypeFromQuery = (query: Record<string, unknown>) => {
  return Object.entries(query).find(([, value]) => value === true)?.[0] ?? "salesInvoice";
};

const nextNumberPreview = (numbering: unknown, type: string) => {
  const settings =
    numbering && typeof numbering === "object" && !Array.isArray(numbering)
      ? (numbering as Record<string, unknown>)
      : {};
  const typeSettings =
    settings[type] && typeof settings[type] === "object" && !Array.isArray(settings[type])
      ? (settings[type] as Record<string, unknown>)
      : {};
  const prefix = typeof typeSettings.prefix === "string" ? typeSettings.prefix : "";
  const suffix = typeof typeSettings.suffix === "string" ? typeSettings.suffix : "";
  const nextNumber =
    typeof typeSettings.nextNumber === "number" && Number.isInteger(typeSettings.nextNumber)
      ? typeSettings.nextNumber
      : 1;
  const padding =
    typeof typeSettings.padding === "number" && Number.isInteger(typeSettings.padding)
      ? Math.min(Math.max(typeSettings.padding, 0), 12)
      : 0;
  const separator = typeof typeSettings.separator === "string" ? typeSettings.separator : "";
  const number = padding > 0 ? String(nextNumber).padStart(padding, "0") : String(nextNumber);

  return {
    type,
    prefix,
    suffix,
    nextNumber,
    padding,
    value: [prefix, number, suffix].filter(Boolean).join(separator),
  };
};

export const createBillFormat: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const member = await requireFirmOwner(req.params.firmId, user.id);

  try {
    const billFormat = await prisma.$transaction(async (tx) => {
      if (req.body.isDefault) {
        await tx.billFormat.updateMany({
          where: { firmId: req.params.firmId, type: req.body.type },
          data: { isDefault: false },
        });
      }

      return tx.billFormat.create({
        data: {
          firmId: req.params.firmId,
          type: req.body.type,
          name: req.body.name,
          isDefault: req.body.isDefault ?? false,
          title: req.body.title,
          subTitle: req.body.subTitle,
          termsConditions: req.body.termsConditions,
          footerNote: req.body.footerNote,
          signatureLabel: req.body.signatureLabel,
          logoUrl: req.body.logoUrl,
          accentColor: req.body.accentColor,
          customFields:
            req.body.customFields !== undefined ? normalizeJson(req.body.customFields) : undefined,
          printSettings:
            req.body.printSettings !== undefined
              ? normalizeJson(req.body.printSettings)
              : undefined,
          createdById: member.id,
        },
        select: billFormatSelect,
      });
    });

    await invalidateSettingsCache(req.params.firmId);

    res.status(201).json({ success: true, data: { billFormat } });
  } catch (error) {
    mapPrismaError(error, "Bill format name already exists for this firm and type");
  }
};

export const listBillFormats: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const type = req.query.type as string | undefined;
  const cacheKey = `${settingsCachePrefix(req.params.firmId)}bill-formats:type:${type ?? "all"}`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const billFormats = await prisma.billFormat.findMany({
    where: {
      firmId: req.params.firmId,
      ...(type ? { type: type as "SALES_QUOTATION" | "SALES_INVOICE" | "PURCHASE_BILL" } : {}),
    },
    select: billFormatSelect,
    orderBy: [{ type: "asc" }, { isDefault: "desc" }, { name: "asc" }],
  });
  const data = { billFormats };

  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const getBillFormat: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const cacheKey = `${settingsCachePrefix(req.params.firmId)}bill-format:${req.params.formatId}`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const billFormat = await getBillFormatInFirm(req.params.firmId, req.params.formatId);
  const data = { billFormat };

  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const updateBillFormat: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await getBillFormatInFirm(req.params.firmId, req.params.formatId);
  const nextType = req.body.type ?? existing.type;

  try {
    const billFormat = await prisma.$transaction(async (tx) => {
      if (req.body.isDefault === true) {
        await tx.billFormat.updateMany({
          where: { firmId: req.params.firmId, type: nextType, id: { not: existing.id } },
          data: { isDefault: false },
        });
      }

      return tx.billFormat.update({
        where: { id: existing.id },
        data: {
          ...(req.body.type !== undefined ? { type: req.body.type } : {}),
          ...(req.body.name !== undefined ? { name: req.body.name } : {}),
          ...(req.body.isDefault !== undefined ? { isDefault: req.body.isDefault } : {}),
          ...(req.body.title !== undefined ? { title: req.body.title } : {}),
          ...(req.body.subTitle !== undefined ? { subTitle: req.body.subTitle } : {}),
          ...(req.body.termsConditions !== undefined
            ? { termsConditions: req.body.termsConditions }
            : {}),
          ...(req.body.footerNote !== undefined ? { footerNote: req.body.footerNote } : {}),
          ...(req.body.signatureLabel !== undefined
            ? { signatureLabel: req.body.signatureLabel }
            : {}),
          ...(req.body.logoUrl !== undefined ? { logoUrl: req.body.logoUrl } : {}),
          ...(req.body.accentColor !== undefined ? { accentColor: req.body.accentColor } : {}),
          ...(req.body.customFields !== undefined
            ? { customFields: normalizeJson(req.body.customFields) }
            : {}),
          ...(req.body.printSettings !== undefined
            ? { printSettings: normalizeJson(req.body.printSettings) }
            : {}),
        },
        select: billFormatSelect,
      });
    });

    await invalidateSettingsCache(req.params.firmId);

    res.json({ success: true, data: { billFormat } });
  } catch (error) {
    mapPrismaError(error, "Bill format name already exists for this firm and type");
  }
};

export const deleteBillFormat: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await getBillFormatInFirm(req.params.firmId, req.params.formatId);

  if (existing.isDefault) {
    throw new BadRequestError("Default bill format cannot be deleted");
  }

  await prisma.billFormat.delete({ where: { id: existing.id } });
  await invalidateSettingsCache(req.params.firmId);

  res.status(204).send();
};

export const setDefaultBillFormat: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existing = await getBillFormatInFirm(req.params.firmId, req.params.formatId);

  const billFormat = await prisma.$transaction(async (tx) => {
    await tx.billFormat.updateMany({
      where: { firmId: req.params.firmId, type: existing.type },
      data: { isDefault: false },
    });

    return tx.billFormat.update({
      where: { id: existing.id },
      data: { isDefault: true },
      select: billFormatSelect,
    });
  });

  await invalidateSettingsCache(req.params.firmId);

  res.json({ success: true, data: { billFormat } });
};

export const getFirmSettings: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const cacheKey = `${settingsCachePrefix(req.params.firmId)}firm-settings`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const settings = await getOrCreateFirmSetting(req.params.firmId);
  const data = { settings };

  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const updateFirmSettings: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);

  const settings = await prisma.firmSetting.upsert({
    where: { firmId: req.params.firmId },
    create: {
      firmId: req.params.firmId,
      ...(req.body.general !== undefined ? { general: normalizeJson(req.body.general) } : {}),
      ...(req.body.inventory !== undefined ? { inventory: normalizeJson(req.body.inventory) } : {}),
      ...(req.body.accounting !== undefined
        ? { accounting: normalizeJson(req.body.accounting) }
        : {}),
      ...(req.body.tax !== undefined ? { tax: normalizeJson(req.body.tax) } : {}),
      ...(req.body.numbering !== undefined ? { numbering: normalizeJson(req.body.numbering) } : {}),
    },
    update: {
      ...(req.body.general !== undefined ? { general: normalizeJson(req.body.general) } : {}),
      ...(req.body.inventory !== undefined ? { inventory: normalizeJson(req.body.inventory) } : {}),
      ...(req.body.accounting !== undefined
        ? { accounting: normalizeJson(req.body.accounting) }
        : {}),
      ...(req.body.tax !== undefined ? { tax: normalizeJson(req.body.tax) } : {}),
      ...(req.body.numbering !== undefined ? { numbering: normalizeJson(req.body.numbering) } : {}),
    },
    select: firmSettingSelect,
  });

  await invalidateSettingsCache(req.params.firmId);

  res.json({ success: true, data: { settings } });
};

export const updateInventorySettings: RequestHandler = async (req, res) => {
  req.body = { inventory: req.body };
  return updateFirmSettings(req, res, () => undefined);
};

export const updateAccountingSettings: RequestHandler = async (req, res) => {
  req.body = { accounting: req.body };
  return updateFirmSettings(req, res, () => undefined);
};

export const updateTaxSettings: RequestHandler = async (req, res) => {
  req.body = { tax: req.body };
  return updateFirmSettings(req, res, () => undefined);
};

export const updateNumberingSettings: RequestHandler = async (req, res) => {
  req.body = { numbering: req.body };
  return updateFirmSettings(req, res, () => undefined);
};

export const getNumberingSettings: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const settings = await getOrCreateFirmSetting(req.params.firmId);

  res.json({ success: true, data: { numbering: settings.numbering ?? {} } });
};

export const patchNumberingSettings: RequestHandler = updateNumberingSettings;

export const getNextNumber: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const settings = await getOrCreateFirmSetting(req.params.firmId);
  const type = numberingTypeFromQuery(req.query);

  res.json({ success: true, data: { next: nextNumberPreview(settings.numbering, type) } });
};
