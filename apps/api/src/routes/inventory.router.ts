import { Router } from "express";
import {
  createLocation,
  createOpeningStock,
  createStockAdjustment,
  createStockLot,
  createStockTransfer,
  createWarehouse,
  deleteLocation,
  deleteWarehouse,
  getExpiringStock,
  getInventorySummary,
  getInventoryValuation,
  getLowStock,
  getStockLot,
  getStockMovement,
  getWarehouse,
  listLocations,
  listStockLots,
  listStockMovements,
  listWarehouses,
  updateLocation,
  updateStockLot,
  updateWarehouse,
  updateWarehouseStatus,
} from "../controllers/inventory.controller";
import { authMiddleware } from "../middlewares/authMiddleware";
import { validateRequest } from "../middlewares/validateRequest";
import { asyncHandler } from "../utils/asyncWrapper";
import {
  createLocationSchema,
  createStockLotSchema,
  createWarehouseSchema,
  expiringStockQuerySchema,
  firmParamsSchema,
  locationParamsSchema,
  lowStockQuerySchema,
  openingStockSchema,
  stockAdjustmentSchema,
  stockLotListQuerySchema,
  stockLotParamsSchema,
  stockMovementListQuerySchema,
  stockMovementParamsSchema,
  stockTransferSchema,
  updateLocationSchema,
  updateStockLotSchema,
  updateWarehouseSchema,
  updateWarehouseStatusSchema,
  warehouseListQuerySchema,
  warehouseParamsSchema,
} from "../validators/inventory.validation";

const inventoryRouter: Router = Router();

inventoryRouter.use(authMiddleware);

inventoryRouter.post(
  "/:firmId/warehouses",
  validateRequest({ params: firmParamsSchema, body: createWarehouseSchema }),
  asyncHandler(createWarehouse)
);
inventoryRouter.get(
  "/:firmId/warehouses",
  validateRequest({ params: firmParamsSchema, query: warehouseListQuerySchema }),
  asyncHandler(listWarehouses)
);
inventoryRouter.get(
  "/:firmId/warehouses/:warehouseId",
  validateRequest({ params: warehouseParamsSchema }),
  asyncHandler(getWarehouse)
);
inventoryRouter.patch(
  "/:firmId/warehouses/:warehouseId",
  validateRequest({ params: warehouseParamsSchema, body: updateWarehouseSchema }),
  asyncHandler(updateWarehouse)
);
inventoryRouter.delete(
  "/:firmId/warehouses/:warehouseId",
  validateRequest({ params: warehouseParamsSchema }),
  asyncHandler(deleteWarehouse)
);
inventoryRouter.patch(
  "/:firmId/warehouses/:warehouseId/status",
  validateRequest({ params: warehouseParamsSchema, body: updateWarehouseStatusSchema }),
  asyncHandler(updateWarehouseStatus)
);

inventoryRouter.post(
  "/:firmId/warehouses/:warehouseId/locations",
  validateRequest({ params: warehouseParamsSchema, body: createLocationSchema }),
  asyncHandler(createLocation)
);
inventoryRouter.get(
  "/:firmId/warehouses/:warehouseId/locations",
  validateRequest({ params: warehouseParamsSchema }),
  asyncHandler(listLocations)
);
inventoryRouter.patch(
  "/:firmId/warehouses/:warehouseId/locations/:locationId",
  validateRequest({ params: locationParamsSchema, body: updateLocationSchema }),
  asyncHandler(updateLocation)
);
inventoryRouter.delete(
  "/:firmId/warehouses/:warehouseId/locations/:locationId",
  validateRequest({ params: locationParamsSchema }),
  asyncHandler(deleteLocation)
);

inventoryRouter.post(
  "/:firmId/stock-lots",
  validateRequest({ params: firmParamsSchema, body: createStockLotSchema }),
  asyncHandler(createStockLot)
);
inventoryRouter.get(
  "/:firmId/stock-lots",
  validateRequest({ params: firmParamsSchema, query: stockLotListQuerySchema }),
  asyncHandler(listStockLots)
);
inventoryRouter.get(
  "/:firmId/stock-lots/:lotId",
  validateRequest({ params: stockLotParamsSchema }),
  asyncHandler(getStockLot)
);
inventoryRouter.patch(
  "/:firmId/stock-lots/:lotId",
  validateRequest({ params: stockLotParamsSchema, body: updateStockLotSchema }),
  asyncHandler(updateStockLot)
);

inventoryRouter.get(
  "/:firmId/stock-movements",
  validateRequest({ params: firmParamsSchema, query: stockMovementListQuerySchema }),
  asyncHandler(listStockMovements)
);
inventoryRouter.get(
  "/:firmId/stock-movements/:movementId",
  validateRequest({ params: stockMovementParamsSchema }),
  asyncHandler(getStockMovement)
);
inventoryRouter.post(
  "/:firmId/stock-adjustments",
  validateRequest({ params: firmParamsSchema, body: stockAdjustmentSchema }),
  asyncHandler(createStockAdjustment)
);
inventoryRouter.post(
  "/:firmId/stock-transfers",
  validateRequest({ params: firmParamsSchema, body: stockTransferSchema }),
  asyncHandler(createStockTransfer)
);
inventoryRouter.post(
  "/:firmId/opening-stock",
  validateRequest({ params: firmParamsSchema, body: openingStockSchema }),
  asyncHandler(createOpeningStock)
);

inventoryRouter.get(
  "/:firmId/inventory/summary",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(getInventorySummary)
);
inventoryRouter.get(
  "/:firmId/inventory/low-stock",
  validateRequest({ params: firmParamsSchema, query: lowStockQuerySchema }),
  asyncHandler(getLowStock)
);
inventoryRouter.get(
  "/:firmId/inventory/expiring-stock",
  validateRequest({ params: firmParamsSchema, query: expiringStockQuerySchema }),
  asyncHandler(getExpiringStock)
);
inventoryRouter.get(
  "/:firmId/inventory/valuation",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(getInventoryValuation)
);

export default inventoryRouter;
