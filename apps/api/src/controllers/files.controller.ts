import type { RequestHandler } from "express";
import { Prisma, type FileAssetKind, prisma } from "@repo/database";
import config from "../config/config";
import { storeFileAsset, fileAssetSelect } from "../services/fileAsset.service";
import { ensureAuthUser, requireFirmMember, requireFirmOwner } from "../services/firmAccess.service";
import { storageService } from "../services/storage.service";
import { BadRequestError, NotFoundError } from "../utils/apiError";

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

const parseMetadata = (value: unknown) => {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }

  if (typeof value !== "string") {
    throw new BadRequestError("metadata must be a JSON string");
  }

  try {
    const parsed = JSON.parse(value) as unknown;

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new BadRequestError("metadata must be a JSON object");
    }

    return parsed;
  } catch (error) {
    if (error instanceof BadRequestError) {
      throw error;
    }

    throw new BadRequestError("metadata must be valid JSON");
  }
};

const getFileAssetInFirm = async (firmId: string, fileId: string) => {
  const file = await prisma.fileAsset.findFirst({
    where: { id: fileId, firmId },
    select: fileAssetSelect,
  });

  if (!file) {
    throw new NotFoundError("File not found");
  }

  return file;
};

export const uploadFile: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const member = await requireFirmMember(req.params.firmId, user.id);

  if (!req.file) {
    throw new BadRequestError("file is required");
  }

  const metadata = parseMetadata(req.body.metadata);
  const file = await storeFileAsset({
    firmId: req.params.firmId,
    kind: req.body.kind,
    body: req.file.buffer,
    filename: req.file.originalname,
    contentType: req.file.mimetype || "application/octet-stream",
    ownerType: req.body.ownerType,
    ownerId: req.body.ownerId,
    metadata,
    createdById: member.id,
  });

  res.status(201).json({ success: true, data: { file } });
};

export const listFiles: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const { page, limit, skip } = getPagination(req);
  const kind = req.query.kind as FileAssetKind | undefined;
  const where: Prisma.FileAssetWhereInput = {
    firmId: req.params.firmId,
    ...(kind ? { kind } : {}),
    ...(req.query.ownerType ? { ownerType: req.query.ownerType as string } : {}),
    ...(req.query.ownerId ? { ownerId: req.query.ownerId as string } : {}),
  };

  const [files, total] = await prisma.$transaction([
    prisma.fileAsset.findMany({
      where,
      select: fileAssetSelect,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.fileAsset.count({ where }),
  ]);

  res.json({
    success: true,
    data: { files },
    meta: paginationMeta(page, limit, total),
  });
};

export const getFile: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const file = await getFileAssetInFirm(req.params.firmId, req.params.fileId);

  res.json({ success: true, data: { file } });
};

export const getFileDownloadUrl: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  const file = await getFileAssetInFirm(req.params.firmId, req.params.fileId);
  const publicUrl = storageService.getPublicUrl(file.storageKey);
  const downloadUrl =
    publicUrl ?? (await storageService.getSignedDownloadUrl(file.storageKey));

  res.json({
    success: true,
    data: {
      file,
      downloadUrl,
      expiresInSeconds: publicUrl ? null : config.R2_SIGNED_URL_TTL_SECONDS,
    },
  });
};

export const deleteFile: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const file = await getFileAssetInFirm(req.params.firmId, req.params.fileId);

  await storageService.deleteObject(file.storageKey);
  await prisma.fileAsset.delete({ where: { id: file.id } });

  res.json({ success: true, message: "File deleted" });
};
