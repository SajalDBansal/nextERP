import { Router } from "express";
import {
  createDiscount,
  createInvoiceDiscount,
  createInvoiceItemDiscount,
  createPurchaseBillDiscount,
  createPurchaseBillItemDiscount,
  createQuotationDiscount,
  createQuotationItemDiscount,
  deleteDiscount,
  getDiscount,
  getDiscountsByDocument,
  getDiscountsByParty,
  getDiscountsByProduct,
  getDiscountSummary,
  listDiscounts,
  updateDiscount,
} from "../controllers/discount.controller";
import { authMiddleware } from "../middlewares/authMiddleware";
import { validateRequest } from "../middlewares/validateRequest";
import { asyncHandler } from "../utils/asyncWrapper";
import {
  applyDiscountSchema,
  createDiscountSchema,
  discountListQuerySchema,
  discountParamsSchema,
  firmParamsSchema,
  invoiceDiscountParamsSchema,
  invoiceItemDiscountParamsSchema,
  purchaseBillDiscountParamsSchema,
  purchaseBillItemDiscountParamsSchema,
  quotationDiscountParamsSchema,
  quotationItemDiscountParamsSchema,
  updateDiscountSchema,
} from "../validators/discount.validation";

const discountRouter: Router = Router();

discountRouter.use(authMiddleware);

discountRouter.post(
  "/:firmId/discounts",
  validateRequest({ params: firmParamsSchema, body: createDiscountSchema }),
  asyncHandler(createDiscount)
);
discountRouter.get(
  "/:firmId/discounts",
  validateRequest({ params: firmParamsSchema, query: discountListQuerySchema }),
  asyncHandler(listDiscounts)
);
discountRouter.get(
  "/:firmId/discounts/summary",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(getDiscountSummary)
);
discountRouter.get(
  "/:firmId/discounts/by-product",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(getDiscountsByProduct)
);
discountRouter.get(
  "/:firmId/discounts/by-party",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(getDiscountsByParty)
);
discountRouter.get(
  "/:firmId/discounts/by-document",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(getDiscountsByDocument)
);
discountRouter.get(
  "/:firmId/discounts/:discountId",
  validateRequest({ params: discountParamsSchema }),
  asyncHandler(getDiscount)
);
discountRouter.patch(
  "/:firmId/discounts/:discountId",
  validateRequest({ params: discountParamsSchema, body: updateDiscountSchema }),
  asyncHandler(updateDiscount)
);
discountRouter.delete(
  "/:firmId/discounts/:discountId",
  validateRequest({ params: discountParamsSchema }),
  asyncHandler(deleteDiscount)
);

discountRouter.post(
  "/:firmId/sales/quotations/:quotationId/discounts",
  validateRequest({ params: quotationDiscountParamsSchema, body: applyDiscountSchema }),
  asyncHandler(createQuotationDiscount)
);
discountRouter.post(
  "/:firmId/sales/quotations/:quotationId/items/:itemId/discounts",
  validateRequest({ params: quotationItemDiscountParamsSchema, body: applyDiscountSchema }),
  asyncHandler(createQuotationItemDiscount)
);
discountRouter.post(
  "/:firmId/sales/invoices/:invoiceId/discounts",
  validateRequest({ params: invoiceDiscountParamsSchema, body: applyDiscountSchema }),
  asyncHandler(createInvoiceDiscount)
);
discountRouter.post(
  "/:firmId/sales/invoices/:invoiceId/items/:itemId/discounts",
  validateRequest({ params: invoiceItemDiscountParamsSchema, body: applyDiscountSchema }),
  asyncHandler(createInvoiceItemDiscount)
);
discountRouter.post(
  "/:firmId/purchases/bills/:billId/discounts",
  validateRequest({ params: purchaseBillDiscountParamsSchema, body: applyDiscountSchema }),
  asyncHandler(createPurchaseBillDiscount)
);
discountRouter.post(
  "/:firmId/purchases/bills/:billId/items/:itemId/discounts",
  validateRequest({ params: purchaseBillItemDiscountParamsSchema, body: applyDiscountSchema }),
  asyncHandler(createPurchaseBillItemDiscount)
);

export default discountRouter;
