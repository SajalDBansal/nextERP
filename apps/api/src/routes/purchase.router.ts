import { Router } from "express";
import {
  addPurchaseBillItem,
  addPurchaseOrderItem,
  approvePurchaseOrder,
  cancelPurchaseBill,
  convertPurchaseOrderToBill,
  createPurchaseBill,
  createPurchaseOrder,
  deletePurchaseBill,
  deletePurchaseBillItem,
  deletePurchaseOrder,
  deletePurchaseOrderItem,
  getPurchaseBill,
  getPurchaseOrder,
  listPurchaseBillPayments,
  listPurchaseBills,
  listPurchaseOrders,
  postPurchaseBill,
  printPurchaseBill,
  purchaseBillPdf,
  replacePurchaseBillItems,
  replacePurchaseOrderItems,
  updatePurchaseBill,
  updatePurchaseBillItem,
  updatePurchaseBillStatus,
  updatePurchaseOrder,
  updatePurchaseOrderItem,
  updatePurchaseOrderStatus,
  voidPurchaseBill,
} from "../controllers/purchase.controller";
import { authMiddleware } from "../middlewares/authMiddleware";
import { validateRequest } from "../middlewares/validateRequest";
import { asyncHandler } from "../utils/asyncWrapper";
import {
  createPurchaseBillSchema,
  createPurchaseOrderSchema,
  firmParamsSchema,
  purchaseBillItemParamsSchema,
  purchaseBillItemSchema,
  purchaseBillListQuerySchema,
  purchaseBillParamsSchema,
  purchaseOrderItemParamsSchema,
  purchaseOrderItemSchema,
  purchaseOrderListQuerySchema,
  purchaseOrderParamsSchema,
  replacePurchaseBillItemsSchema,
  replacePurchaseOrderItemsSchema,
  updatePurchaseBillItemSchema,
  updatePurchaseBillSchema,
  updatePurchaseBillStatusSchema,
  updatePurchaseOrderItemSchema,
  updatePurchaseOrderSchema,
  updatePurchaseOrderStatusSchema,
} from "../validators/purchase.validation";

const purchaseRouter: Router = Router();

purchaseRouter.use(authMiddleware);

purchaseRouter.post(
  "/:firmId/purchases/orders",
  validateRequest({ params: firmParamsSchema, body: createPurchaseOrderSchema }),
  asyncHandler(createPurchaseOrder)
);
purchaseRouter.get(
  "/:firmId/purchases/orders",
  validateRequest({ params: firmParamsSchema, query: purchaseOrderListQuerySchema }),
  asyncHandler(listPurchaseOrders)
);
purchaseRouter.get(
  "/:firmId/purchases/orders/:orderId",
  validateRequest({ params: purchaseOrderParamsSchema }),
  asyncHandler(getPurchaseOrder)
);
purchaseRouter.patch(
  "/:firmId/purchases/orders/:orderId",
  validateRequest({ params: purchaseOrderParamsSchema, body: updatePurchaseOrderSchema }),
  asyncHandler(updatePurchaseOrder)
);
purchaseRouter.delete(
  "/:firmId/purchases/orders/:orderId",
  validateRequest({ params: purchaseOrderParamsSchema }),
  asyncHandler(deletePurchaseOrder)
);
purchaseRouter.patch(
  "/:firmId/purchases/orders/:orderId/status",
  validateRequest({ params: purchaseOrderParamsSchema, body: updatePurchaseOrderStatusSchema }),
  asyncHandler(updatePurchaseOrderStatus)
);
purchaseRouter.post(
  "/:firmId/purchases/orders/:orderId/approve",
  validateRequest({ params: purchaseOrderParamsSchema }),
  asyncHandler(approvePurchaseOrder)
);
purchaseRouter.post(
  "/:firmId/purchases/orders/:orderId/convert-to-bill",
  validateRequest({ params: purchaseOrderParamsSchema }),
  asyncHandler(convertPurchaseOrderToBill)
);

purchaseRouter.post(
  "/:firmId/purchases/orders/:orderId/items",
  validateRequest({ params: purchaseOrderParamsSchema, body: purchaseOrderItemSchema }),
  asyncHandler(addPurchaseOrderItem)
);
purchaseRouter.patch(
  "/:firmId/purchases/orders/:orderId/items/:itemId",
  validateRequest({ params: purchaseOrderItemParamsSchema, body: updatePurchaseOrderItemSchema }),
  asyncHandler(updatePurchaseOrderItem)
);
purchaseRouter.delete(
  "/:firmId/purchases/orders/:orderId/items/:itemId",
  validateRequest({ params: purchaseOrderItemParamsSchema }),
  asyncHandler(deletePurchaseOrderItem)
);
purchaseRouter.put(
  "/:firmId/purchases/orders/:orderId/items",
  validateRequest({ params: purchaseOrderParamsSchema, body: replacePurchaseOrderItemsSchema }),
  asyncHandler(replacePurchaseOrderItems)
);

purchaseRouter.post(
  "/:firmId/purchases/bills",
  validateRequest({ params: firmParamsSchema, body: createPurchaseBillSchema }),
  asyncHandler(createPurchaseBill)
);
purchaseRouter.get(
  "/:firmId/purchases/bills",
  validateRequest({ params: firmParamsSchema, query: purchaseBillListQuerySchema }),
  asyncHandler(listPurchaseBills)
);
purchaseRouter.get(
  "/:firmId/purchases/bills/:billId",
  validateRequest({ params: purchaseBillParamsSchema }),
  asyncHandler(getPurchaseBill)
);
purchaseRouter.patch(
  "/:firmId/purchases/bills/:billId",
  validateRequest({ params: purchaseBillParamsSchema, body: updatePurchaseBillSchema }),
  asyncHandler(updatePurchaseBill)
);
purchaseRouter.delete(
  "/:firmId/purchases/bills/:billId",
  validateRequest({ params: purchaseBillParamsSchema }),
  asyncHandler(deletePurchaseBill)
);
purchaseRouter.patch(
  "/:firmId/purchases/bills/:billId/status",
  validateRequest({ params: purchaseBillParamsSchema, body: updatePurchaseBillStatusSchema }),
  asyncHandler(updatePurchaseBillStatus)
);
purchaseRouter.post(
  "/:firmId/purchases/bills/:billId/post",
  validateRequest({ params: purchaseBillParamsSchema }),
  asyncHandler(postPurchaseBill)
);
purchaseRouter.post(
  "/:firmId/purchases/bills/:billId/void",
  validateRequest({ params: purchaseBillParamsSchema }),
  asyncHandler(voidPurchaseBill)
);
purchaseRouter.post(
  "/:firmId/purchases/bills/:billId/cancel",
  validateRequest({ params: purchaseBillParamsSchema }),
  asyncHandler(cancelPurchaseBill)
);
purchaseRouter.get(
  "/:firmId/purchases/bills/:billId/print",
  validateRequest({ params: purchaseBillParamsSchema }),
  asyncHandler(printPurchaseBill)
);
purchaseRouter.get(
  "/:firmId/purchases/bills/:billId/pdf",
  validateRequest({ params: purchaseBillParamsSchema }),
  asyncHandler(purchaseBillPdf)
);
purchaseRouter.get(
  "/:firmId/purchases/bills/:billId/payments",
  validateRequest({ params: purchaseBillParamsSchema }),
  asyncHandler(listPurchaseBillPayments)
);

purchaseRouter.post(
  "/:firmId/purchases/bills/:billId/items",
  validateRequest({ params: purchaseBillParamsSchema, body: purchaseBillItemSchema }),
  asyncHandler(addPurchaseBillItem)
);
purchaseRouter.patch(
  "/:firmId/purchases/bills/:billId/items/:itemId",
  validateRequest({ params: purchaseBillItemParamsSchema, body: updatePurchaseBillItemSchema }),
  asyncHandler(updatePurchaseBillItem)
);
purchaseRouter.delete(
  "/:firmId/purchases/bills/:billId/items/:itemId",
  validateRequest({ params: purchaseBillItemParamsSchema }),
  asyncHandler(deletePurchaseBillItem)
);
purchaseRouter.put(
  "/:firmId/purchases/bills/:billId/items",
  validateRequest({ params: purchaseBillParamsSchema, body: replacePurchaseBillItemsSchema }),
  asyncHandler(replacePurchaseBillItems)
);

export default purchaseRouter;
