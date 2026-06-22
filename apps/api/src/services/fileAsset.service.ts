import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { Prisma, prisma } from "@repo/database";
import { storageService } from "./storage.service";

type StoreFileAssetInput = {
  firmId: string;
  kind:
    | "GENERAL"
    | "FIRM_LOGO"
    | "BILL_FORMAT_LOGO"
    | "DOCUMENT_PDF"
    | "REPORT_EXPORT"
    | "IMPORT_SOURCE"
    | "IMPORT_ERROR"
    | "ATTACHMENT";
  body: Buffer;
  filename: string;
  contentType: string;
  createdById?: string | null;
  ownerType?: string | null;
  ownerId?: string | null;
  metadata?: unknown;
};

export const fileAssetSelect = {
  id: true,
  firmId: true,
  ownerType: true,
  ownerId: true,
  kind: true,
  storageKey: true,
  filename: true,
  contentType: true,
  sizeBytes: true,
  checksum: true,
  metadata: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
};

const normalizeJson = (value: unknown) => value as Prisma.InputJsonValue;

const safeFilename = (filename: string) => {
  const parsed = path.parse(filename || "file");
  const base = (parsed.name || "file")
    .replace(/[^A-Za-z0-9._-]/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 80);
  const ext = parsed.ext.replace(/[^A-Za-z0-9.]/g, "").slice(0, 20);
  return `${base || "file"}${ext}`;
};

const storagePrefixForKind = (kind: StoreFileAssetInput["kind"]) =>
  kind.toLowerCase().replace(/_/g, "-");

export const checksumBuffer = (body: Buffer) =>
  createHash("sha256").update(body).digest("hex");

export const buildStorageKey = (
  firmId: string,
  kind: StoreFileAssetInput["kind"],
  filename: string,
) =>
  [
    "firms",
    firmId,
    storagePrefixForKind(kind),
    `${randomUUID()}-${safeFilename(filename)}`,
  ].join("/");

export const storeFileAsset = async (input: StoreFileAssetInput) => {
  const checksum = checksumBuffer(input.body);
  const storageKey = buildStorageKey(input.firmId, input.kind, input.filename);
  let uploaded = false;

  try {
    await storageService.putObject({
      key: storageKey,
      body: input.body,
      contentType: input.contentType,
      contentLength: input.body.length,
      metadata: {
        checksum,
        firmId: input.firmId,
        kind: input.kind,
      },
    });
    uploaded = true;

    return await prisma.fileAsset.create({
      data: {
        firmId: input.firmId,
        ownerType: input.ownerType,
        ownerId: input.ownerId,
        kind: input.kind,
        storageKey,
        filename: input.filename,
        contentType: input.contentType,
        sizeBytes: input.body.length,
        checksum,
        metadata:
          input.metadata === undefined ? undefined : normalizeJson(input.metadata),
        createdById: input.createdById,
      },
      select: fileAssetSelect,
    });
  } catch (error) {
    if (uploaded) {
      await storageService.deleteObject(storageKey).catch(() => undefined);
    }

    throw error;
  }
};
