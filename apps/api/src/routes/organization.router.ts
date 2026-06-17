import { Router } from "express";
import {
  createAddress,
  createFirm,
  createInvitation,
  deleteAddress,
  deleteFirm,
  deleteInvitation,
  deleteMember,
  getAddress,
  getFirm,
  getMember,
  listAddresses,
  listFirms,
  listInvitations,
  listMembers,
  resendInvitation,
  updateAddress,
  updateFirm,
  updateFirmStatus,
  updateMember,
  updateMemberStatus,
} from "../controllers/organization.controller";
import { authMiddleware } from "../middlewares/authMiddleware";
import { validateRequest } from "../middlewares/validateRequest";
import { asyncHandler } from "../utils/asyncWrapper";
import {
  addressDetailParamsSchema,
  addressParamsSchema,
  createAddressSchema,
  createFirmSchema,
  createInvitationSchema,
  firmParamsSchema,
  invitationParamsSchema,
  invitationListQuerySchema,
  memberParamsSchema,
  paginationQuerySchema,
  updateAddressSchema,
  updateFirmSchema,
  updateFirmStatusSchema,
  updateMemberSchema,
  updateMemberStatusSchema,
} from "../validators/organization.validation";

const organizationRouter: Router = Router();

organizationRouter.use(authMiddleware);

organizationRouter.post("/", validateRequest({ body: createFirmSchema }), asyncHandler(createFirm));
organizationRouter.get(
  "/",
  validateRequest({ query: paginationQuerySchema }),
  asyncHandler(listFirms)
);
organizationRouter.get(
  "/:firmId",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(getFirm)
);
organizationRouter.patch(
  "/:firmId",
  validateRequest({ params: firmParamsSchema, body: updateFirmSchema }),
  asyncHandler(updateFirm)
);
organizationRouter.delete(
  "/:firmId",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(deleteFirm)
);
organizationRouter.patch(
  "/:firmId/status",
  validateRequest({ params: firmParamsSchema, body: updateFirmStatusSchema }),
  asyncHandler(updateFirmStatus)
);

organizationRouter.get(
  "/:firmId/members",
  validateRequest({ params: firmParamsSchema, query: paginationQuerySchema }),
  asyncHandler(listMembers)
);
organizationRouter.get(
  "/:firmId/members/:memberId",
  validateRequest({ params: memberParamsSchema }),
  asyncHandler(getMember)
);
organizationRouter.patch(
  "/:firmId/members/:memberId",
  validateRequest({ params: memberParamsSchema, body: updateMemberSchema }),
  asyncHandler(updateMember)
);
organizationRouter.delete(
  "/:firmId/members/:memberId",
  validateRequest({ params: memberParamsSchema }),
  asyncHandler(deleteMember)
);
organizationRouter.patch(
  "/:firmId/members/:memberId/status",
  validateRequest({ params: memberParamsSchema, body: updateMemberStatusSchema }),
  asyncHandler(updateMemberStatus)
);

organizationRouter.post(
  "/:firmId/invitations",
  validateRequest({ params: firmParamsSchema, body: createInvitationSchema }),
  asyncHandler(createInvitation)
);
organizationRouter.get(
  "/:firmId/invitations",
  validateRequest({ params: firmParamsSchema, query: invitationListQuerySchema }),
  asyncHandler(listInvitations)
);
organizationRouter.post(
  "/:firmId/invitations/:invitationId/resend",
  validateRequest({ params: invitationParamsSchema }),
  asyncHandler(resendInvitation)
);
organizationRouter.delete(
  "/:firmId/invitations/:invitationId",
  validateRequest({ params: invitationParamsSchema }),
  asyncHandler(deleteInvitation)
);

// acceptInvitation is in extra.router.ts

organizationRouter.post(
  "/:firmId/addresses",
  validateRequest({ params: addressParamsSchema, body: createAddressSchema }),
  asyncHandler(createAddress)
);
organizationRouter.get(
  "/:firmId/addresses",
  validateRequest({ params: addressParamsSchema, query: paginationQuerySchema }),
  asyncHandler(listAddresses)
);
organizationRouter.get(
  "/:firmId/addresses/:addressId",
  validateRequest({ params: addressDetailParamsSchema }),
  asyncHandler(getAddress)
);
organizationRouter.patch(
  "/:firmId/addresses/:addressId",
  validateRequest({ params: addressDetailParamsSchema, body: updateAddressSchema }),
  asyncHandler(updateAddress)
);
organizationRouter.delete(
  "/:firmId/addresses/:addressId",
  validateRequest({ params: addressDetailParamsSchema }),
  asyncHandler(deleteAddress)
);

export default organizationRouter;
