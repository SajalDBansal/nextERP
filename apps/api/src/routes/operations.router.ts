import { Router } from "express";
import {
  exportAccounts,
  exportInventory,
  exportParties,
  exportProducts,
  getAuditLog,
  importAccounts,
  importOpeningStock,
  importParties,
  importProducts,
  listAuditLogs,
  listAuditLogsForEntity,
  lookupAccounts,
  lookupCategories,
  lookupParties,
  lookupProducts,
  lookupTaxRates,
  lookupUnits,
  lookupWarehouses,
} from "../controllers/operations.controller";
import { authMiddleware } from "../middlewares/authMiddleware";
import { validateRequest } from "../middlewares/validateRequest";
import { asyncHandler } from "../utils/asyncWrapper";
import {
  auditEntityParamsSchema,
  auditLogParamsSchema,
  auditLogQuerySchema,
  firmParamsSchema,
  importAccountsSchema,
  importOpeningStockSchema,
  importPartiesSchema,
  importProductsSchema,
  lookupQuerySchema,
  paginationQuerySchema,
} from "../validators/operations.validation";

const operationsRouter: Router = Router();

operationsRouter.use(authMiddleware);

operationsRouter.get(
  "/:firmId/audit-logs",
  validateRequest({ params: firmParamsSchema, query: auditLogQuerySchema }),
  asyncHandler(listAuditLogs)
);
operationsRouter.get(
  "/:firmId/audit-logs/:auditLogId",
  validateRequest({ params: auditLogParamsSchema }),
  asyncHandler(getAuditLog)
);
operationsRouter.get(
  "/:firmId/audit-logs/entity/:entityType/:entityId",
  validateRequest({ params: auditEntityParamsSchema, query: paginationQuerySchema }),
  asyncHandler(listAuditLogsForEntity)
);

operationsRouter.post(
  "/:firmId/import/products",
  validateRequest({ params: firmParamsSchema, body: importProductsSchema }),
  asyncHandler(importProducts)
);
operationsRouter.post(
  "/:firmId/import/parties",
  validateRequest({ params: firmParamsSchema, body: importPartiesSchema }),
  asyncHandler(importParties)
);
operationsRouter.post(
  "/:firmId/import/opening-stock",
  validateRequest({ params: firmParamsSchema, body: importOpeningStockSchema }),
  asyncHandler(importOpeningStock)
);
operationsRouter.post(
  "/:firmId/import/accounts",
  validateRequest({ params: firmParamsSchema, body: importAccountsSchema }),
  asyncHandler(importAccounts)
);

operationsRouter.get(
  "/:firmId/export/products",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(exportProducts)
);
operationsRouter.get(
  "/:firmId/export/parties",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(exportParties)
);
operationsRouter.get(
  "/:firmId/export/inventory",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(exportInventory)
);
operationsRouter.get(
  "/:firmId/export/accounts",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(exportAccounts)
);

operationsRouter.get(
  "/:firmId/lookups/products",
  validateRequest({ params: firmParamsSchema, query: lookupQuerySchema }),
  asyncHandler(lookupProducts)
);
operationsRouter.get(
  "/:firmId/lookups/parties",
  validateRequest({ params: firmParamsSchema, query: lookupQuerySchema }),
  asyncHandler(lookupParties)
);
operationsRouter.get(
  "/:firmId/lookups/accounts",
  validateRequest({ params: firmParamsSchema, query: lookupQuerySchema }),
  asyncHandler(lookupAccounts)
);
operationsRouter.get(
  "/:firmId/lookups/tax-rates",
  validateRequest({ params: firmParamsSchema, query: lookupQuerySchema }),
  asyncHandler(lookupTaxRates)
);
operationsRouter.get(
  "/:firmId/lookups/warehouses",
  validateRequest({ params: firmParamsSchema, query: lookupQuerySchema }),
  asyncHandler(lookupWarehouses)
);
operationsRouter.get(
  "/:firmId/lookups/units",
  validateRequest({ params: firmParamsSchema, query: lookupQuerySchema }),
  asyncHandler(lookupUnits)
);
operationsRouter.get(
  "/:firmId/lookups/categories",
  validateRequest({ params: firmParamsSchema, query: lookupQuerySchema }),
  asyncHandler(lookupCategories)
);

export default operationsRouter;
