import { randomBytes, createHash } from "node:crypto";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import config from "../config/config";
import { UnauthorizedError } from "./apiError";

type TokenType = "access" | "refresh";

export type AuthTokenPayload = {
  userId: string;
  sessionId: string;
  type: TokenType;
};

export const createRandomToken = (bytes = 48): string => {
  return randomBytes(bytes).toString("base64url");
};

export const hashToken = (token: string): string => {
  return createHash("sha256").update(token).digest("hex");
};

export const hashPassword = async (password: string): Promise<string> => {
  return bcrypt.hash(password, config.BCRYPT_SALT_ROUNDS);
};

export const verifyPassword = async (
  password: string,
  storedHash: string | null | undefined
): Promise<boolean> => {
  if (!storedHash) {
    return false;
  }

  return bcrypt.compare(password, storedHash);
};

const signToken = (
  payload: AuthTokenPayload,
  secret: string,
  expiresInSeconds: number
): string => {
  return jwt.sign(payload, secret, { expiresIn: expiresInSeconds });
};

export const signAccessToken = (payload: Omit<AuthTokenPayload, "type">): string => {
  return signToken(
    { ...payload, type: "access" },
    config.JWT_ACCESS_SECRET,
    config.ACCESS_TOKEN_TTL_SECONDS
  );
};

export const createRefreshToken = (): string => {
  return createRandomToken(64);
};

export const verifyAccessToken = (token: string): AuthTokenPayload => {
  try {
    const payload = jwt.verify(token, config.JWT_ACCESS_SECRET) as AuthTokenPayload;

    if (payload.type !== "access") {
      throw new UnauthorizedError("Invalid access token");
    }

    return payload;
  } catch {
    throw new UnauthorizedError("Access token is expired or invalid");
  }
};
