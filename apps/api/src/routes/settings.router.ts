import { Router } from "express";
import {
  createBillFormat,
  deleteBillFormat,
  getBillFormat,
  getFirmSettings,
  getNextNumber,
  getNumberingSettings,
  listBillFormats,
  patchNumberingSettings,
  setDefaultBillFormat,
  updateAccountingSettings,
  updateBillFormat,
  updateFirmSettings,
  updateInventorySettings,
  updateNumberingSettings,
  updateTaxSettings,
} from "../controllers/settings.controller";
import { authMiddleware } from "../middlewares/authMiddleware";
import { validateRequest } from "../middlewares/validateRequest";
import { asyncHandler } from "../utils/asyncWrapper";
import {
  billFormatListQuerySchema,
  billFormatParamsSchema,
  createBillFormatSchema,
  firmParamsSchema,
  numberingNextQuerySchema,
  updateBillFormatSchema,
  updateSettingsSchema,
  updateSettingsSectionSchema,
} from "../validators/settings.validation";

const settingsRouter: Router = Router();

settingsRouter.use(authMiddleware);

settingsRouter.post(
  "/:firmId/bill-formats",
  validateRequest({ params: firmParamsSchema, body: createBillFormatSchema }),
  asyncHandler(createBillFormat)
);
settingsRouter.get(
  "/:firmId/bill-formats",
  validateRequest({ params: firmParamsSchema, query: billFormatListQuerySchema }),
  asyncHandler(listBillFormats)
);
settingsRouter.get(
  "/:firmId/bill-formats/:formatId",
  validateRequest({ params: billFormatParamsSchema }),
  asyncHandler(getBillFormat)
);
settingsRouter.patch(
  "/:firmId/bill-formats/:formatId",
  validateRequest({ params: billFormatParamsSchema, body: updateBillFormatSchema }),
  asyncHandler(updateBillFormat)
);
settingsRouter.delete(
  "/:firmId/bill-formats/:formatId",
  validateRequest({ params: billFormatParamsSchema }),
  asyncHandler(deleteBillFormat)
);
settingsRouter.post(
  "/:firmId/bill-formats/:formatId/set-default",
  validateRequest({ params: billFormatParamsSchema }),
  asyncHandler(setDefaultBillFormat)
);

settingsRouter.get(
  "/:firmId/settings",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(getFirmSettings)
);
settingsRouter.patch(
  "/:firmId/settings",
  validateRequest({ params: firmParamsSchema, body: updateSettingsSchema }),
  asyncHandler(updateFirmSettings)
);
settingsRouter.patch(
  "/:firmId/settings/inventory",
  validateRequest({ params: firmParamsSchema, body: updateSettingsSectionSchema }),
  asyncHandler(updateInventorySettings)
);
settingsRouter.patch(
  "/:firmId/settings/accounting",
  validateRequest({ params: firmParamsSchema, body: updateSettingsSectionSchema }),
  asyncHandler(updateAccountingSettings)
);
settingsRouter.patch(
  "/:firmId/settings/tax",
  validateRequest({ params: firmParamsSchema, body: updateSettingsSectionSchema }),
  asyncHandler(updateTaxSettings)
);
settingsRouter.patch(
  "/:firmId/settings/numbering",
  validateRequest({ params: firmParamsSchema, body: updateSettingsSectionSchema }),
  asyncHandler(updateNumberingSettings)
);

settingsRouter.get(
  "/:firmId/numbering",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(getNumberingSettings)
);
settingsRouter.patch(
  "/:firmId/numbering",
  validateRequest({ params: firmParamsSchema, body: updateSettingsSectionSchema }),
  asyncHandler(patchNumberingSettings)
);
settingsRouter.get(
  "/:firmId/numbering/next",
  validateRequest({ params: firmParamsSchema, query: numberingNextQuerySchema }),
  asyncHandler(getNextNumber)
);

export default settingsRouter;
