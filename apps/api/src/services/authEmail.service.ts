import config from "../config/config";
import { cache } from "./cache.service";
import { emailService } from "./email.service";
import { createRandomToken, hashToken } from "../utils/crypto";

type DevTokenResponse = {
  token?: string;
};

type SendVerificationInput = {
  userId: string;
  email: string;
};

type SendPasswordResetInput = {
  userId: string;
  email: string;
};

const developmentToken = (token: string): DevTokenResponse => {
  return config.NODE_ENV === "development" ? { token } : {};
};

export const createVerificationToken = async (
  userId: string,
  email: string
): Promise<string> => {
  const activeTokenKey = `verify-email-active:${userId}:${email}`;
  const activeToken = await cache.get(activeTokenKey);

  if (activeToken) {
    return activeToken;
  }

  const token = createRandomToken(32);

  await cache.set(
    `verify-email:${hashToken(token)}`,
    JSON.stringify({ userId, email }),
    config.EMAIL_TOKEN_TTL_SECONDS
  );
  await cache.set(activeTokenKey, token, config.EMAIL_TOKEN_TTL_SECONDS);

  return token;
};

export const createPasswordResetToken = async (userId: string): Promise<string> => {
  const token = createRandomToken(32);

  await cache.set(
    `reset-password:${hashToken(token)}`,
    userId,
    config.RESET_TOKEN_TTL_SECONDS
  );

  return token;
};

export const sendVerification = async ({
  userId,
  email,
}: SendVerificationInput): Promise<DevTokenResponse> => {
  const token = await createVerificationToken(userId, email);

  if (config.NODE_ENV === "development") {
    return developmentToken(token);
  }

  await emailService.send({
    to: email,
    subject: "Verify your Invento email",
    text: `Use this verification token to activate your account: ${token}`,
  });

  return {};
};

export const sendPasswordReset = async ({
  userId,
  email,
}: SendPasswordResetInput): Promise<DevTokenResponse> => {
  const token = await createPasswordResetToken(userId);

  if (config.NODE_ENV === "development") {
    return developmentToken(token);
  }

  await emailService.send({
    to: email,
    subject: "Reset your Invento password",
    text: `Use this password reset token to reset your password: ${token}`,
  });

  return {};
};
