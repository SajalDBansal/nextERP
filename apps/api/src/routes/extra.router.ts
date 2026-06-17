import { Router } from "express";
import { validateRequest } from "../middlewares/validateRequest";
import { asyncHandler } from "../utils/asyncWrapper";
import { acceptInvitationSchema } from "../validators/organization.validation";
import { acceptInvitation } from "../controllers/organization.controller";
import { authMiddleware } from "../middlewares/authMiddleware";

const miscellaneousRouter: Router = Router()

miscellaneousRouter.use(authMiddleware);

miscellaneousRouter.post(
    "/invitations/accept",
    validateRequest({ body: acceptInvitationSchema }),
    asyncHandler(acceptInvitation)
);

export default miscellaneousRouter;