import { Router } from "express";
import {
  acceptQuotation,
  addInvoiceItem,
  addOrderItem,
  addQuotationItem,
  approveOrder,
  cancelInvoice,
  convertOrderToInvoice,
  convertQuotationToInvoice,
  createInvoice,
  createOrder,
  createQuotation,
  deleteInvoice,
  deleteInvoiceItem,
  deleteOrder,
  deleteOrderItem,
  deleteQuotation,
  deleteQuotationItem,
  getInvoice,
  getOrder,
  getQuotation,
  invoicePdf,
  issueInvoice,
  listInvoicePayments,
  listInvoices,
  listOrders,
  listQuotations,
  postInvoice,
  printQuotation,
  printInvoice,
  quotationPdf,
  rejectQuotation,
  replaceInvoiceItems,
  replaceOrderItems,
  replaceQuotationItems,
  sendQuotation,
  updateInvoice,
  updateInvoiceItem,
  updateInvoiceStatus,
  updateOrder,
  updateOrderItem,
  updateOrderStatus,
  updateQuotation,
  updateQuotationItem,
  updateQuotationStatus,
  voidInvoice,
} from "../controllers/sales.controller";
import { authMiddleware } from "../middlewares/authMiddleware";
import { validateRequest } from "../middlewares/validateRequest";
import { asyncHandler } from "../utils/asyncWrapper";
import {
  convertToInvoiceSchema,
  createOrderSchema,
  createInvoiceSchema,
  createQuotationSchema,
  firmParamsSchema,
  invoiceItemParamsSchema,
  invoiceItemSchema,
  invoiceListQuerySchema,
  invoiceParamsSchema,
  orderItemParamsSchema,
  orderItemSchema,
  orderParamsSchema,
  quotationItemParamsSchema,
  quotationItemSchema,
  quotationParamsSchema,
  replaceOrderItemsSchema,
  replaceInvoiceItemsSchema,
  replaceQuotationItemsSchema,
  salesListQuerySchema,
  updateInvoiceItemSchema,
  updateInvoiceSchema,
  updateInvoiceStatusSchema,
  updateOrderItemSchema,
  updateOrderSchema,
  updateOrderStatusSchema,
  updateQuotationItemSchema,
  updateQuotationSchema,
  updateQuotationStatusSchema,
} from "../validators/sales.validation";

const salesRouter: Router = Router();

salesRouter.use(authMiddleware);

salesRouter.post(
  "/:firmId/sales/invoices",
  validateRequest({ params: firmParamsSchema, body: createInvoiceSchema }),
  asyncHandler(createInvoice)
);
salesRouter.get(
  "/:firmId/sales/invoices",
  validateRequest({ params: firmParamsSchema, query: invoiceListQuerySchema }),
  asyncHandler(listInvoices)
);
salesRouter.get(
  "/:firmId/sales/invoices/:invoiceId",
  validateRequest({ params: invoiceParamsSchema }),
  asyncHandler(getInvoice)
);
salesRouter.patch(
  "/:firmId/sales/invoices/:invoiceId",
  validateRequest({ params: invoiceParamsSchema, body: updateInvoiceSchema }),
  asyncHandler(updateInvoice)
);
salesRouter.delete(
  "/:firmId/sales/invoices/:invoiceId",
  validateRequest({ params: invoiceParamsSchema }),
  asyncHandler(deleteInvoice)
);
salesRouter.patch(
  "/:firmId/sales/invoices/:invoiceId/status",
  validateRequest({ params: invoiceParamsSchema, body: updateInvoiceStatusSchema }),
  asyncHandler(updateInvoiceStatus)
);
salesRouter.post(
  "/:firmId/sales/invoices/:invoiceId/issue",
  validateRequest({ params: invoiceParamsSchema }),
  asyncHandler(issueInvoice)
);
salesRouter.post(
  "/:firmId/sales/invoices/:invoiceId/post",
  validateRequest({ params: invoiceParamsSchema }),
  asyncHandler(postInvoice)
);
salesRouter.post(
  "/:firmId/sales/invoices/:invoiceId/void",
  validateRequest({ params: invoiceParamsSchema }),
  asyncHandler(voidInvoice)
);
salesRouter.post(
  "/:firmId/sales/invoices/:invoiceId/cancel",
  validateRequest({ params: invoiceParamsSchema }),
  asyncHandler(cancelInvoice)
);
salesRouter.get(
  "/:firmId/sales/invoices/:invoiceId/print",
  validateRequest({ params: invoiceParamsSchema }),
  asyncHandler(printInvoice)
);
salesRouter.get(
  "/:firmId/sales/invoices/:invoiceId/pdf",
  validateRequest({ params: invoiceParamsSchema }),
  asyncHandler(invoicePdf)
);
salesRouter.get(
  "/:firmId/sales/invoices/:invoiceId/payments",
  validateRequest({ params: invoiceParamsSchema }),
  asyncHandler(listInvoicePayments)
);

salesRouter.post(
  "/:firmId/sales/invoices/:invoiceId/items",
  validateRequest({ params: invoiceParamsSchema, body: invoiceItemSchema }),
  asyncHandler(addInvoiceItem)
);
salesRouter.patch(
  "/:firmId/sales/invoices/:invoiceId/items/:itemId",
  validateRequest({ params: invoiceItemParamsSchema, body: updateInvoiceItemSchema }),
  asyncHandler(updateInvoiceItem)
);
salesRouter.delete(
  "/:firmId/sales/invoices/:invoiceId/items/:itemId",
  validateRequest({ params: invoiceItemParamsSchema }),
  asyncHandler(deleteInvoiceItem)
);
salesRouter.put(
  "/:firmId/sales/invoices/:invoiceId/items",
  validateRequest({ params: invoiceParamsSchema, body: replaceInvoiceItemsSchema }),
  asyncHandler(replaceInvoiceItems)
);

salesRouter.post(
  "/:firmId/sales/quotations",
  validateRequest({ params: firmParamsSchema, body: createQuotationSchema }),
  asyncHandler(createQuotation)
);
salesRouter.get(
  "/:firmId/sales/quotations",
  validateRequest({ params: firmParamsSchema, query: salesListQuerySchema }),
  asyncHandler(listQuotations)
);
salesRouter.get(
  "/:firmId/sales/quotations/:quotationId",
  validateRequest({ params: quotationParamsSchema }),
  asyncHandler(getQuotation)
);
salesRouter.patch(
  "/:firmId/sales/quotations/:quotationId",
  validateRequest({ params: quotationParamsSchema, body: updateQuotationSchema }),
  asyncHandler(updateQuotation)
);
salesRouter.delete(
  "/:firmId/sales/quotations/:quotationId",
  validateRequest({ params: quotationParamsSchema }),
  asyncHandler(deleteQuotation)
);
salesRouter.patch(
  "/:firmId/sales/quotations/:quotationId/status",
  validateRequest({ params: quotationParamsSchema, body: updateQuotationStatusSchema }),
  asyncHandler(updateQuotationStatus)
);
salesRouter.post(
  "/:firmId/sales/quotations/:quotationId/send",
  validateRequest({ params: quotationParamsSchema }),
  asyncHandler(sendQuotation)
);
salesRouter.post(
  "/:firmId/sales/quotations/:quotationId/accept",
  validateRequest({ params: quotationParamsSchema }),
  asyncHandler(acceptQuotation)
);
salesRouter.post(
  "/:firmId/sales/quotations/:quotationId/reject",
  validateRequest({ params: quotationParamsSchema }),
  asyncHandler(rejectQuotation)
);
salesRouter.post(
  "/:firmId/sales/quotations/:quotationId/convert-to-invoice",
  validateRequest({ params: quotationParamsSchema, body: convertToInvoiceSchema }),
  asyncHandler(convertQuotationToInvoice)
);
salesRouter.get(
  "/:firmId/sales/quotations/:quotationId/print",
  validateRequest({ params: quotationParamsSchema }),
  asyncHandler(printQuotation)
);
salesRouter.get(
  "/:firmId/sales/quotations/:quotationId/pdf",
  validateRequest({ params: quotationParamsSchema }),
  asyncHandler(quotationPdf)
);

salesRouter.post(
  "/:firmId/sales/quotations/:quotationId/items",
  validateRequest({ params: quotationParamsSchema, body: quotationItemSchema }),
  asyncHandler(addQuotationItem)
);
salesRouter.patch(
  "/:firmId/sales/quotations/:quotationId/items/:itemId",
  validateRequest({ params: quotationItemParamsSchema, body: updateQuotationItemSchema }),
  asyncHandler(updateQuotationItem)
);
salesRouter.delete(
  "/:firmId/sales/quotations/:quotationId/items/:itemId",
  validateRequest({ params: quotationItemParamsSchema }),
  asyncHandler(deleteQuotationItem)
);
salesRouter.put(
  "/:firmId/sales/quotations/:quotationId/items",
  validateRequest({ params: quotationParamsSchema, body: replaceQuotationItemsSchema }),
  asyncHandler(replaceQuotationItems)
);

salesRouter.post(
  "/:firmId/sales/orders",
  validateRequest({ params: firmParamsSchema, body: createOrderSchema }),
  asyncHandler(createOrder)
);
salesRouter.get(
  "/:firmId/sales/orders",
  validateRequest({ params: firmParamsSchema, query: salesListQuerySchema }),
  asyncHandler(listOrders)
);
salesRouter.get(
  "/:firmId/sales/orders/:orderId",
  validateRequest({ params: orderParamsSchema }),
  asyncHandler(getOrder)
);
salesRouter.patch(
  "/:firmId/sales/orders/:orderId",
  validateRequest({ params: orderParamsSchema, body: updateOrderSchema }),
  asyncHandler(updateOrder)
);
salesRouter.delete(
  "/:firmId/sales/orders/:orderId",
  validateRequest({ params: orderParamsSchema }),
  asyncHandler(deleteOrder)
);
salesRouter.patch(
  "/:firmId/sales/orders/:orderId/status",
  validateRequest({ params: orderParamsSchema, body: updateOrderStatusSchema }),
  asyncHandler(updateOrderStatus)
);
salesRouter.post(
  "/:firmId/sales/orders/:orderId/approve",
  validateRequest({ params: orderParamsSchema }),
  asyncHandler(approveOrder)
);
salesRouter.post(
  "/:firmId/sales/orders/:orderId/convert-to-invoice",
  validateRequest({ params: orderParamsSchema, body: convertToInvoiceSchema }),
  asyncHandler(convertOrderToInvoice)
);

salesRouter.post(
  "/:firmId/sales/orders/:orderId/items",
  validateRequest({ params: orderParamsSchema, body: orderItemSchema }),
  asyncHandler(addOrderItem)
);
salesRouter.patch(
  "/:firmId/sales/orders/:orderId/items/:itemId",
  validateRequest({ params: orderItemParamsSchema, body: updateOrderItemSchema }),
  asyncHandler(updateOrderItem)
);
salesRouter.delete(
  "/:firmId/sales/orders/:orderId/items/:itemId",
  validateRequest({ params: orderItemParamsSchema }),
  asyncHandler(deleteOrderItem)
);
salesRouter.put(
  "/:firmId/sales/orders/:orderId/items",
  validateRequest({ params: orderParamsSchema, body: replaceOrderItemsSchema }),
  asyncHandler(replaceOrderItems)
);

export default salesRouter;
