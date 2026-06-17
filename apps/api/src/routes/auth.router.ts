import { Router } from "express";
import {
  changePassword,
  forgotPassword,
  getMe,
  listSessions,
  login,
  logout,
  refreshToken,
  register,
  resendVerification,
  resetPassword,
  revokeAllSessions,
  revokeSession,
  updateMe,
  verifyEmail,
} from "../controllers/auth.controller";
import { authMiddleware } from "../middlewares/authMiddleware";
import { validateRequest } from "../middlewares/validateRequest";
import { asyncHandler } from "../utils/asyncWrapper";
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  refreshTokenSchema,
  registerSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  sessionParamsSchema,
  updateMeSchema,
  verifyEmailSchema,
} from "../validators/auth.validation";

const authRouter: Router = Router();

authRouter.post("/register", validateRequest({ body: registerSchema }), asyncHandler(register));
authRouter.post("/login", validateRequest({ body: loginSchema }), asyncHandler(login));
authRouter.post("/logout", authMiddleware, asyncHandler(logout));
authRouter.post(
  "/refresh-token",
  validateRequest({ body: refreshTokenSchema }),
  asyncHandler(refreshToken)
);
authRouter.post(
  "/forgot-password",
  validateRequest({ body: forgotPasswordSchema }),
  asyncHandler(forgotPassword)
);
authRouter.post(
  "/reset-password",
  validateRequest({ body: resetPasswordSchema }),
  asyncHandler(resetPassword)
);
authRouter.post(
  "/verify-email",
  validateRequest({ body: verifyEmailSchema }),
  asyncHandler(verifyEmail)
);
authRouter.post(
  "/resend-verification",
  validateRequest({ body: resendVerificationSchema }),
  asyncHandler(resendVerification)
);

authRouter.get("/me", authMiddleware, asyncHandler(getMe));
authRouter.patch(
  "/me",
  authMiddleware,
  validateRequest({ body: updateMeSchema }),
  asyncHandler(updateMe)
);
authRouter.patch(
  "/me/password",
  authMiddleware,
  validateRequest({ body: changePasswordSchema }),
  asyncHandler(changePassword)
);

authRouter.get("/sessions", authMiddleware, asyncHandler(listSessions));
authRouter.delete(
  "/sessions/:sessionId",
  authMiddleware,
  validateRequest({ params: sessionParamsSchema }),
  asyncHandler(revokeSession)
);
authRouter.delete("/sessions", authMiddleware, asyncHandler(revokeAllSessions));

export default authRouter;
