import { Router } from "express";
import {
  createReportView,
  deleteReportView,
  exportReportCsv,
  exportReportPdf,
  exportReportXlsx,
  getAccountsBalanceSheetReport,
  getAccountsCashflowReport,
  getAccountsProfitAndLossReport,
  getAccountsTrialBalanceReport,
  getAuditReport,
  getDiscountsReport,
  getInventoryExpiryReport,
  getInventoryLowStockReport,
  getInventoryMovementReport,
  getInventoryReport,
  getInventoryValuationReport,
  getPurchasesByPartyReport,
  getPurchasesByProductReport,
  getPurchasesReport,
  getPurchasesTaxReport,
  getReportView,
  getSalesByPartyReport,
  getSalesByProductReport,
  getSalesReport,
  getSalesTaxReport,
  getTaxReport,
  listReportViews,
  updateReportView,
} from "../controllers/reports.controller";
import { authMiddleware } from "../middlewares/authMiddleware";
import { validateRequest } from "../middlewares/validateRequest";
import { asyncHandler } from "../utils/asyncWrapper";
import {
  createReportViewSchema,
  exportParamsSchema,
  firmParamsSchema,
  reportQuerySchema,
  reportViewListQuerySchema,
  reportViewParamsSchema,
  updateReportViewSchema,
} from "../validators/reports.validation";

const reportsRouter: Router = Router();

reportsRouter.use(authMiddleware);

reportsRouter.post(
  "/:firmId/report-views",
  validateRequest({ params: firmParamsSchema, body: createReportViewSchema }),
  asyncHandler(createReportView)
);
reportsRouter.get(
  "/:firmId/report-views",
  validateRequest({ params: firmParamsSchema, query: reportViewListQuerySchema }),
  asyncHandler(listReportViews)
);
reportsRouter.get(
  "/:firmId/report-views/:reportViewId",
  validateRequest({ params: reportViewParamsSchema }),
  asyncHandler(getReportView)
);
reportsRouter.patch(
  "/:firmId/report-views/:reportViewId",
  validateRequest({ params: reportViewParamsSchema, body: updateReportViewSchema }),
  asyncHandler(updateReportView)
);
reportsRouter.delete(
  "/:firmId/report-views/:reportViewId",
  validateRequest({ params: reportViewParamsSchema }),
  asyncHandler(deleteReportView)
);

reportsRouter.get(
  "/:firmId/reports/sales",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getSalesReport)
);
reportsRouter.get(
  "/:firmId/reports/sales/by-product",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getSalesByProductReport)
);
reportsRouter.get(
  "/:firmId/reports/sales/by-party",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getSalesByPartyReport)
);
reportsRouter.get(
  "/:firmId/reports/sales/tax",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getSalesTaxReport)
);

reportsRouter.get(
  "/:firmId/reports/purchases",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getPurchasesReport)
);
reportsRouter.get(
  "/:firmId/reports/purchases/by-product",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getPurchasesByProductReport)
);
reportsRouter.get(
  "/:firmId/reports/purchases/by-party",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getPurchasesByPartyReport)
);
reportsRouter.get(
  "/:firmId/reports/purchases/tax",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getPurchasesTaxReport)
);

reportsRouter.get(
  "/:firmId/reports/inventory",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getInventoryReport)
);
reportsRouter.get(
  "/:firmId/reports/inventory/valuation",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getInventoryValuationReport)
);
reportsRouter.get(
  "/:firmId/reports/inventory/movement",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getInventoryMovementReport)
);
reportsRouter.get(
  "/:firmId/reports/inventory/low-stock",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getInventoryLowStockReport)
);
reportsRouter.get(
  "/:firmId/reports/inventory/expiry",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getInventoryExpiryReport)
);

reportsRouter.get(
  "/:firmId/reports/accounts/trial-balance",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getAccountsTrialBalanceReport)
);
reportsRouter.get(
  "/:firmId/reports/accounts/profit-and-loss",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getAccountsProfitAndLossReport)
);
reportsRouter.get(
  "/:firmId/reports/accounts/balance-sheet",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getAccountsBalanceSheetReport)
);
reportsRouter.get(
  "/:firmId/reports/accounts/cashflow",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getAccountsCashflowReport)
);

reportsRouter.get(
  "/:firmId/reports/tax",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getTaxReport)
);
reportsRouter.get(
  "/:firmId/reports/discounts",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getDiscountsReport)
);
reportsRouter.get(
  "/:firmId/reports/audit",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getAuditReport)
);

reportsRouter.get(
  "/:firmId/reports/:reportType/export.csv",
  validateRequest({ params: exportParamsSchema, query: reportQuerySchema }),
  asyncHandler(exportReportCsv)
);
reportsRouter.get(
  "/:firmId/reports/:reportType/export.xlsx",
  validateRequest({ params: exportParamsSchema, query: reportQuerySchema }),
  asyncHandler(exportReportXlsx)
);
reportsRouter.get(
  "/:firmId/reports/:reportType/export.pdf",
  validateRequest({ params: exportParamsSchema, query: reportQuerySchema }),
  asyncHandler(exportReportPdf)
);

export default reportsRouter;
