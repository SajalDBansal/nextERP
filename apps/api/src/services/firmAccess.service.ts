import type { Request } from "express";
import { prisma } from "@repo/database";
import { ForbiddenError, UnauthorizedError } from "../utils/apiError";

export const ensureAuthUser = (req: Request) => {
  if (!req.user) {
    throw new UnauthorizedError();
  }

  return req.user;
};

export const requireFirmMember = async (firmId: string, userId: string) => {
  const member = await prisma.firmMember.findFirst({
    where: {
      firmId,
      userId,
      status: "ACTIVE",
      firm: { isActive: true },
    },
    select: {
      id: true,
      firmId: true,
      userId: true,
      firm: {
        select: {
          id: true,
          createdById: true,
        },
      },
    },
  });

  if (!member) {
    throw new ForbiddenError("You do not have access to this firm");
  }

  return member;
};

export const requireFirmOwner = async (firmId: string, userId: string) => {
  const member = await requireFirmMember(firmId, userId);

  if (member.firm.createdById !== userId) {
    throw new ForbiddenError("Only the firm owner can perform this action");
  }

  return member;
};
