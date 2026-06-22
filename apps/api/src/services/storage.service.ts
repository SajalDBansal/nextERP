import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import config from "../config/config";
import { ApiError } from "../utils/apiError";

type PutObjectInput = {
  key: string;
  body: Buffer;
  contentType: string;
  contentLength: number;
  metadata?: Record<string, string>;
};

let r2Client: S3Client | null = null;

const assertR2Config = () => {
  if (
    !config.R2_ACCOUNT_ID ||
    !config.R2_ACCESS_KEY_ID ||
    !config.R2_SECRET_ACCESS_KEY ||
    !config.R2_BUCKET
  ) {
    throw new ApiError(
      500,
      "Cloudflare R2 storage is not configured",
      "STORAGE_NOT_CONFIGURED",
    );
  }

  return {
    accountId: config.R2_ACCOUNT_ID,
    accessKeyId: config.R2_ACCESS_KEY_ID,
    secretAccessKey: config.R2_SECRET_ACCESS_KEY,
    bucket: config.R2_BUCKET,
  };
};

const getClient = () => {
  const r2 = assertR2Config();

  if (!r2Client) {
    r2Client = new S3Client({
      region: "auto",
      endpoint: `https://${r2.accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: r2.accessKeyId,
        secretAccessKey: r2.secretAccessKey,
      },
    });
  }

  return { client: r2Client, bucket: r2.bucket };
};

const normalizePublicBaseUrl = (url: string) => url.replace(/\/+$/g, "");
const normalizeStorageKey = (key: string) => key.replace(/^\/+/g, "");

export const storageService = {
  async putObject(input: PutObjectInput) {
    const { client, bucket } = getClient();

    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: input.key,
        Body: input.body,
        ContentType: input.contentType,
        ContentLength: input.contentLength,
        Metadata: input.metadata,
      }),
    );
  },

  async getSignedDownloadUrl(key: string, expiresInSeconds?: number) {
    const { client, bucket } = getClient();

    return getSignedUrl(
      client,
      new GetObjectCommand({
        Bucket: bucket,
        Key: key,
      }),
      {
        expiresIn:
          expiresInSeconds ?? config.R2_SIGNED_URL_TTL_SECONDS,
      },
    );
  },

  async deleteObject(key: string) {
    const { client, bucket } = getClient();

    await client.send(
      new DeleteObjectCommand({
        Bucket: bucket,
        Key: key,
      }),
    );
  },

  getPublicUrl(key: string) {
    if (!config.R2_PUBLIC_BASE_URL) {
      return null;
    }

    return `${normalizePublicBaseUrl(config.R2_PUBLIC_BASE_URL)}/${normalizeStorageKey(key)}`;
  },
};
