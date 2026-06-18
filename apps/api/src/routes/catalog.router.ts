import { Router } from "express";
import {
  createCategory,
  createProduct,
  createProductVariant,
  createUnit,
  deleteCategory,
  deleteProduct,
  deleteProductVariant,
  deleteUnit,
  getCategory,
  getCategoryTree,
  getProduct,
  getProductLedger,
  getProductStock,
  getProductVariant,
  getUnit,
  listCategories,
  listProductVariants,
  listProducts,
  listUnits,
  searchProducts,
  updateCategory,
  updateProduct,
  updateProductStatus,
  updateProductVariant,
  updateUnit,
} from "../controllers/catalog.controller";
import { authMiddleware } from "../middlewares/authMiddleware";
import { validateRequest } from "../middlewares/validateRequest";
import { asyncHandler } from "../utils/asyncWrapper";
import {
  categoryListQuerySchema,
  categoryParamsSchema,
  createCategorySchema,
  createProductSchema,
  createProductVariantSchema,
  createUnitSchema,
  firmParamsSchema,
  paginationQuerySchema,
  productLedgerQuerySchema,
  productListQuerySchema,
  productParamsSchema,
  productSearchQuerySchema,
  unitParamsSchema,
  updateCategorySchema,
  updateProductSchema,
  updateProductStatusSchema,
  updateProductVariantSchema,
  updateUnitSchema,
  variantParamsSchema,
} from "../validators/catalog.validation";

const catalogRouter: Router = Router();

catalogRouter.use(authMiddleware);

catalogRouter.post(
  "/:firmId/categories",
  validateRequest({ params: firmParamsSchema, body: createCategorySchema }),
  asyncHandler(createCategory)
);
catalogRouter.get(
  "/:firmId/categories",
  validateRequest({ params: firmParamsSchema, query: categoryListQuerySchema }),
  asyncHandler(listCategories)
);
catalogRouter.get(
  "/:firmId/categories/tree",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(getCategoryTree)
);
catalogRouter.get(
  "/:firmId/categories/:categoryId",
  validateRequest({ params: categoryParamsSchema }),
  asyncHandler(getCategory)
);
catalogRouter.patch(
  "/:firmId/categories/:categoryId",
  validateRequest({ params: categoryParamsSchema, body: updateCategorySchema }),
  asyncHandler(updateCategory)
);
catalogRouter.delete(
  "/:firmId/categories/:categoryId",
  validateRequest({ params: categoryParamsSchema }),
  asyncHandler(deleteCategory)
);

catalogRouter.post(
  "/:firmId/units",
  validateRequest({ params: firmParamsSchema, body: createUnitSchema }),
  asyncHandler(createUnit)
);
catalogRouter.get(
  "/:firmId/units",
  validateRequest({ params: firmParamsSchema, query: paginationQuerySchema }),
  asyncHandler(listUnits)
);
catalogRouter.get(
  "/:firmId/units/:unitId",
  validateRequest({ params: unitParamsSchema }),
  asyncHandler(getUnit)
);
catalogRouter.patch(
  "/:firmId/units/:unitId",
  validateRequest({ params: unitParamsSchema, body: updateUnitSchema }),
  asyncHandler(updateUnit)
);
catalogRouter.delete(
  "/:firmId/units/:unitId",
  validateRequest({ params: unitParamsSchema }),
  asyncHandler(deleteUnit)
);

catalogRouter.post(
  "/:firmId/products",
  validateRequest({ params: firmParamsSchema, body: createProductSchema }),
  asyncHandler(createProduct)
);
catalogRouter.get(
  "/:firmId/products",
  validateRequest({ params: firmParamsSchema, query: productListQuerySchema }),
  asyncHandler(listProducts)
);
catalogRouter.get(
  "/:firmId/products/search",
  validateRequest({ params: firmParamsSchema, query: productSearchQuerySchema }),
  asyncHandler(searchProducts)
);
catalogRouter.get(
  "/:firmId/products/:productId",
  validateRequest({ params: productParamsSchema }),
  asyncHandler(getProduct)
);
catalogRouter.patch(
  "/:firmId/products/:productId",
  validateRequest({ params: productParamsSchema, body: updateProductSchema }),
  asyncHandler(updateProduct)
);
catalogRouter.delete(
  "/:firmId/products/:productId",
  validateRequest({ params: productParamsSchema }),
  asyncHandler(deleteProduct)
);
catalogRouter.patch(
  "/:firmId/products/:productId/status",
  validateRequest({ params: productParamsSchema, body: updateProductStatusSchema }),
  asyncHandler(updateProductStatus)
);
catalogRouter.get(
  "/:firmId/products/:productId/stock",
  validateRequest({ params: productParamsSchema }),
  asyncHandler(getProductStock)
);
catalogRouter.get(
  "/:firmId/products/:productId/ledger",
  validateRequest({ params: productParamsSchema, query: productLedgerQuerySchema }),
  asyncHandler(getProductLedger)
);

catalogRouter.post(
  "/:firmId/products/:productId/variants",
  validateRequest({ params: productParamsSchema, body: createProductVariantSchema }),
  asyncHandler(createProductVariant)
);
catalogRouter.get(
  "/:firmId/products/:productId/variants",
  validateRequest({ params: productParamsSchema }),
  asyncHandler(listProductVariants)
);
catalogRouter.get(
  "/:firmId/products/:productId/variants/:variantId",
  validateRequest({ params: variantParamsSchema }),
  asyncHandler(getProductVariant)
);
catalogRouter.patch(
  "/:firmId/products/:productId/variants/:variantId",
  validateRequest({ params: variantParamsSchema, body: updateProductVariantSchema }),
  asyncHandler(updateProductVariant)
);
catalogRouter.delete(
  "/:firmId/products/:productId/variants/:variantId",
  validateRequest({ params: variantParamsSchema }),
  asyncHandler(deleteProductVariant)
);

export default catalogRouter;
