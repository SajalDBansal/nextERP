import type { RequestHandler } from "express";
import { Router } from "express";
import multer from "multer";
import config from "../config/config";
import {
  deleteFile,
  getFile,
  getFileDownloadUrl,
  listFiles,
  uploadFile,
} from "../controllers/files.controller";
import { authMiddleware } from "../middlewares/authMiddleware";
import { validateRequest } from "../middlewares/validateRequest";
import { asyncHandler } from "../utils/asyncWrapper";
import {
  fileListQuerySchema,
  fileParamsSchema,
  firmParamsSchema,
  uploadFileBodySchema,
} from "../validators/files.validation";

const filesRouter: Router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: config.UPLOAD_MAX_BYTES,
    files: 1,
  },
});

const validateUploadBody: RequestHandler = (req, _res, next) => {
  try {
    req.body = uploadFileBodySchema.parse(req.body);
    next();
  } catch (error) {
    next(error);
  }
};

filesRouter.use(authMiddleware);

filesRouter.post(
  "/:firmId/files",
  validateRequest({ params: firmParamsSchema }),
  upload.single("file"),
  validateUploadBody,
  asyncHandler(uploadFile),
);
filesRouter.get(
  "/:firmId/files",
  validateRequest({ params: firmParamsSchema, query: fileListQuerySchema }),
  asyncHandler(listFiles),
);
filesRouter.get(
  "/:firmId/files/:fileId",
  validateRequest({ params: fileParamsSchema }),
  asyncHandler(getFile),
);
filesRouter.get(
  "/:firmId/files/:fileId/download-url",
  validateRequest({ params: fileParamsSchema }),
  asyncHandler(getFileDownloadUrl),
);
filesRouter.delete(
  "/:firmId/files/:fileId",
  validateRequest({ params: fileParamsSchema }),
  asyncHandler(deleteFile),
);

export default filesRouter;
