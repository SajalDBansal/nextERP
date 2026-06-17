import type { RequestHandler } from "express";
import { prisma } from "@repo/database";
import config from "../config/config";
import { cache } from "../services/cache.service";
import { sendPasswordReset, sendVerification } from "../services/authEmail.service";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "../utils/apiError";
import {
  createRefreshToken,
  hashPassword,
  hashToken,
  signAccessToken,
  verifyPassword,
} from "../utils/crypto";

const userSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  status: true,
  emailVerified: true,
  phoneVerified: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
};

const getClientIp = (req: Parameters<RequestHandler>[0]) => {
  const forwardedFor = req.headers["x-forwarded-for"];

  if (Array.isArray(forwardedFor)) {
    return forwardedFor[0];
  }

  return forwardedFor?.split(",")[0]?.trim() || req.ip;
};

const createSession = async (req: Parameters<RequestHandler>[0], userId: string) => {
  const expiresAt = new Date(Date.now() + config.REFRESH_TOKEN_TTL_SECONDS * 1000);

  const session = await prisma.session.create({
    data: {
      userId,
      tokenHash: hashToken(createRefreshToken()),
      expiresAt,
      ipAddress: getClientIp(req),
      userAgent: req.headers["user-agent"],
    },
    select: {
      id: true,
      expiresAt: true,
    },
  });
  const accessToken = signAccessToken({ userId, sessionId: session.id });
  const refreshToken = createRefreshToken();

  await prisma.session.update({
    where: { id: session.id },
    data: { tokenHash: hashToken(refreshToken) },
  });

  return {
    session,
    accessToken,
    refreshToken,
    accessTokenExpiresIn: config.ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenExpiresIn: config.REFRESH_TOKEN_TTL_SECONDS,
  };
};

export const register: RequestHandler = async (req, res) => {
  const { name, email, phone, password } = req.body;

  const existingUser = await prisma.user.findFirst({
    where: {
      OR: [{ email }, ...(phone ? [{ phone }] : [])],
    },
    select: { id: true },
  });

  if (existingUser) {
    throw new ConflictError("A user with this email or phone already exists");
  }

  const user = await prisma.user.create({
    data: {
      name,
      email,
      phone,
      passwordHash: await hashPassword(password),
      status: "PENDING",
      emailVerified: null,
    },
    select: userSelect,
  });

  const verification = await sendVerification({
    userId: user.id,
    email,
  });

  res.status(201).json({
    success: true,
    message: "Registration successful. Please verify your email before logging in.",
    data: {
      user,
      verification,
    },
  });
};

export const login: RequestHandler = async (req, res) => {
  const { email, password } = req.body;

  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      ...userSelect,
      passwordHash: true,
    },
  });

  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    throw new UnauthorizedError("Invalid email or password");
  }

  if (!user.emailVerified) {
    throw new ForbiddenError("Please verify your email before logging in");
  }

  if (user.status !== "ACTIVE") {
    throw new ForbiddenError("User account is not active");
  }

  const updatedUser = await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
    select: userSelect,
  });

  const {
    session,
    accessToken,
    refreshToken,
    accessTokenExpiresIn,
    refreshTokenExpiresIn,
  } = await createSession(req, user.id);

  res.json({
    success: true,
    data: {
      user: updatedUser,
      session,
      accessToken,
      refreshToken,
      accessTokenExpiresIn,
      refreshTokenExpiresIn,
    },
  });
};

export const logout: RequestHandler = async (req, res) => {
  if (!req.sessionId) {
    throw new UnauthorizedError();
  }

  await prisma.session.update({
    where: { id: req.sessionId },
    data: { revokedAt: new Date() },
  });

  res.json({
    success: true,
    message: "Logged out successfully",
  });
};

export const refreshToken: RequestHandler = async (req, res) => {
  const token = req.body.refreshToken || req.authToken;

  if (!token) {
    throw new UnauthorizedError("Refresh token is required");
  }

  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      id: true,
      userId: true,
      tokenHash: true,
      expiresAt: true,
      revokedAt: true,
      user: {
        select: {
          status: true,
          emailVerified: true,
        },
      },
    },
  });

  if (
    !session ||
    session.revokedAt ||
    session.expiresAt <= new Date() ||
    session.user.status !== "ACTIVE" ||
    !session.user.emailVerified
  ) {
    throw new UnauthorizedError("Refresh token is expired or invalid");
  }

  const accessToken = signAccessToken({ userId: session.userId, sessionId: session.id });
  const refreshToken = createRefreshToken();
  const expiresAt = new Date(Date.now() + config.REFRESH_TOKEN_TTL_SECONDS * 1000);
  const updatedSession = await prisma.session.update({
    where: { id: session.id },
    data: {
      tokenHash: hashToken(refreshToken),
      expiresAt,
      lastUsedAt: new Date(),
    },
    select: {
      id: true,
      expiresAt: true,
    },
  });

  res.json({
    success: true,
    data: {
      session: updatedSession,
      accessToken,
      refreshToken,
      accessTokenExpiresIn: config.ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenExpiresIn: config.REFRESH_TOKEN_TTL_SECONDS,
    },
  });
};

export const forgotPassword: RequestHandler = async (req, res) => {
  const { email } = req.body;
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });

  let reset: Awaited<ReturnType<typeof sendPasswordReset>> | undefined;

  if (user) {
    reset = await sendPasswordReset({
      userId: user.id,
      email,
    });
  }

  res.json({
    success: true,
    message: "If that email exists, a reset link has been generated",
    data: reset ? { reset } : undefined,
  });
};

export const resetPassword: RequestHandler = async (req, res) => {
  const { token, password } = req.body;
  const cacheKey = `reset-password:${hashToken(token)}`;
  const userId = await cache.get(cacheKey);

  if (!userId) {
    throw new BadRequestError("Reset token is invalid or expired");
  }

  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: await hashPassword(password) },
  });

  await prisma.session.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  await cache.del(cacheKey);
  await cache.del(`auth:user:${userId}`);

  res.json({
    success: true,
    message: "Password reset successfully",
  });
};

export const verifyEmail: RequestHandler = async (req, res) => {
  const { token } = req.body;
  const cacheKey = `verify-email:${hashToken(token)}`;
  const tokenPayload = await cache.get(cacheKey);

  if (!tokenPayload) {
    throw new BadRequestError("Verification token is invalid or expired");
  }

  const { userId, email } = JSON.parse(tokenPayload) as {
    userId: string;
    email: string;
  };
  const currentUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true },
  });

  if (!currentUser || currentUser.email !== email) {
    await cache.del(cacheKey);
    throw new BadRequestError("Verification token is no longer valid for this email");
  }

  const user = await prisma.user.update({
    where: { id: userId },
    data: {
      emailVerified: new Date(),
      status: "ACTIVE",
    },
    select: userSelect,
  });
  const {
    session,
    accessToken,
    refreshToken,
    accessTokenExpiresIn,
    refreshTokenExpiresIn,
  } = await createSession(req, user.id);

  await cache.del(cacheKey);
  await cache.del(`auth:user:${userId}`);

  res.json({
    success: true,
    data: {
      user,
      session,
      accessToken,
      refreshToken,
      accessTokenExpiresIn,
      refreshTokenExpiresIn,
    },
  });
};

export const resendVerification: RequestHandler = async (req, res) => {
  const { email } = req.body;
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, emailVerified: true },
  });

  if (!user) {
    throw new NotFoundError("User not found");
  }

  if (user.emailVerified) {
    throw new BadRequestError("Email is already verified");
  }

  const verification = await sendVerification({
    userId: user.id,
    email,
  });

  res.json({
    success: true,
    message: "Verification token generated",
    data: { verification },
  });
};

export const getMe: RequestHandler = async (req, res) => {
  if (!req.user) {
    throw new UnauthorizedError();
  }

  const user = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: userSelect,
  });

  if (!user) {
    throw new UnauthorizedError("User does not exist");
  }

  res.json({
    success: true,
    data: { user },
  });
};

export const updateMe: RequestHandler = async (req, res) => {
  if (!req.user) {
    throw new UnauthorizedError();
  }

  const { name, phone, email } = req.body as {
    name?: string;
    phone?: string | null;
    email?: string;
  };
  const currentUser = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: { id: true, email: true },
  });

  if (!currentUser) {
    throw new UnauthorizedError("User does not exist");
  }

  if (email && email !== currentUser.email) {
    const existingEmail = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (existingEmail) {
      throw new ConflictError("A user with this email already exists");
    }
  }

  if (phone !== undefined && phone !== null) {
    const existingPhone = await prisma.user.findUnique({
      where: { phone },
      select: { id: true },
    });

    if (existingPhone && existingPhone.id !== req.user.id) {
      throw new ConflictError("A user with this phone already exists");
    }
  }

  const emailChanged = Boolean(email && email !== currentUser.email);
  const data = {
    ...(name !== undefined ? { name } : {}),
    ...(phone !== undefined ? { phone } : {}),
    ...(emailChanged
      ? {
        email,
        emailVerified: null,
        status: "PENDING" as const,
      }
      : {}),
  };

  const user = await prisma.user.update({
    where: { id: req.user.id },
    data,
    select: userSelect,
  });

  await cache.del(`auth:user:${user.id}`);

  let verification: Awaited<ReturnType<typeof sendVerification>> | undefined;

  if (emailChanged && email) {
    verification = await sendVerification({
      userId: user.id,
      email,
    });

    // Security choice: changing email immediately revokes all sessions.
    // That prevents continued access with an account whose primary identity is unverified.
    await prisma.session.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  res.json({
    success: true,
    message: emailChanged
      ? "Profile updated. Please verify your new email before continuing."
      : "Profile updated",
    data: {
      user,
      ...(verification ? { verification } : {}),
    },
  });
};

export const changePassword: RequestHandler = async (req, res) => {
  if (!req.user) {
    throw new UnauthorizedError();
  }

  const user = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: { id: true, passwordHash: true },
  });

  if (!user || !(await verifyPassword(req.body.currentPassword, user.passwordHash))) {
    throw new UnauthorizedError("Current password is incorrect");
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(req.body.newPassword) },
  });

  await prisma.session.updateMany({
    where: {
      userId: user.id,
      id: { not: req.sessionId },
      revokedAt: null,
    },
    data: { revokedAt: new Date() },
  });

  await cache.del(`auth:user:${user.id}`);

  res.json({
    success: true,
    message: "Password changed successfully",
  });
};

export const listSessions: RequestHandler = async (req, res) => {
  if (!req.user) {
    throw new UnauthorizedError();
  }

  const sessions = await prisma.session.findMany({
    where: {
      userId: req.user.id,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    select: {
      id: true,
      ipAddress: true,
      userAgent: true,
      expiresAt: true,
      createdAt: true,
      lastUsedAt: true,
    },
    orderBy: { lastUsedAt: "desc" },
  });

  res.json({
    success: true,
    data: { sessions },
  });
};

export const revokeSession: RequestHandler = async (req, res) => {
  if (!req.user) {
    throw new UnauthorizedError();
  }

  const session = await prisma.session.findFirst({
    where: {
      id: req.params.sessionId,
      userId: req.user.id,
    },
    select: { id: true },
  });

  if (!session) {
    throw new NotFoundError("Session not found");
  }

  await prisma.session.update({
    where: { id: session.id },
    data: { revokedAt: new Date() },
  });

  res.json({
    success: true,
    message: "Session revoked",
  });
};

export const revokeAllSessions: RequestHandler = async (req, res) => {
  if (!req.user) {
    throw new UnauthorizedError();
  }

  await prisma.session.updateMany({
    where: {
      userId: req.user.id,
      revokedAt: null,
    },
    data: { revokedAt: new Date() },
  });

  res.json({
    success: true,
    message: "All sessions revoked",
  });
};
