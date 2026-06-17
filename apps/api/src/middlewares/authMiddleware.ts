import type { RequestHandler } from "express";
import { prisma } from "@repo/database";
import { UnauthorizedError, ForbiddenError } from "../utils/apiError";
import { verifyAccessToken } from "../utils/crypto";

const getBearerToken = (authorizationHeader?: string): string | null => {
  if (!authorizationHeader) {
    return null;
  }

  const [scheme, token] = authorizationHeader.split(" ");

  if (scheme !== "Bearer" || !token) {
    return null;
  }

  return token;
};

export const authMiddleware: RequestHandler = async (req, _res, next) => {
  try {
    const token = getBearerToken(req.headers.authorization);

    if (!token) {
      throw new UnauthorizedError("Missing bearer token");
    }

    const payload = verifyAccessToken(token);
    const session = await prisma.session.findUnique({
      where: { id: payload.sessionId },
      select: {
        id: true,
        userId: true,
        expiresAt: true,
        revokedAt: true,
      },
    });

    if (!session || session.revokedAt || session.expiresAt <= new Date()) {
      throw new UnauthorizedError("Session is expired or invalid");
    }

    if (session.userId !== payload.userId) {
      throw new UnauthorizedError("Access token session mismatch");
    }

    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      select: {
        id: true,
        email: true,
        phone: true,
        name: true,
        status: true,
        emailVerified: true,
      },
    });

    if (!user) {
      throw new UnauthorizedError("User does not exist");
    }

    if (user.status !== "ACTIVE" || !user.emailVerified) {
      throw new ForbiddenError("Please verify your email before continuing");
    }

    await prisma.session.update({
      where: { id: session.id },
      data: { lastUsedAt: new Date() },
    });

    req.user = user;
    req.sessionId = session.id;
    req.authToken = token;

    next();
  } catch (error) {
    next(error);
  }
};
