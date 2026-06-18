import { Router } from "express";
import {
  createTaxRate,
  deleteTaxRate,
  getTaxRate,
  listTaxRates,
  updateTaxRate,
  updateTaxRateStatus,
} from "../controllers/tax.controller";
import { authMiddleware } from "../middlewares/authMiddleware";
import { validateRequest } from "../middlewares/validateRequest";
import { asyncHandler } from "../utils/asyncWrapper";
import {
  createTaxRateSchema,
  firmParamsSchema,
  taxRateListQuerySchema,
  taxRateParamsSchema,
  updateTaxRateSchema,
  updateTaxRateStatusSchema,
} from "../validators/tax.validation";

const taxRouter: Router = Router();

taxRouter.use(authMiddleware);

taxRouter.post(
  "/:firmId/tax-rates",
  validateRequest({ params: firmParamsSchema, body: createTaxRateSchema }),
  asyncHandler(createTaxRate)
);
taxRouter.get(
  "/:firmId/tax-rates",
  validateRequest({ params: firmParamsSchema, query: taxRateListQuerySchema }),
  asyncHandler(listTaxRates)
);
taxRouter.get(
  "/:firmId/tax-rates/:taxRateId",
  validateRequest({ params: taxRateParamsSchema }),
  asyncHandler(getTaxRate)
);
taxRouter.patch(
  "/:firmId/tax-rates/:taxRateId",
  validateRequest({ params: taxRateParamsSchema, body: updateTaxRateSchema }),
  asyncHandler(updateTaxRate)
);
taxRouter.delete(
  "/:firmId/tax-rates/:taxRateId",
  validateRequest({ params: taxRateParamsSchema }),
  asyncHandler(deleteTaxRate)
);
taxRouter.patch(
  "/:firmId/tax-rates/:taxRateId/status",
  validateRequest({ params: taxRateParamsSchema, body: updateTaxRateStatusSchema }),
  asyncHandler(updateTaxRateStatus)
);

export default taxRouter;
