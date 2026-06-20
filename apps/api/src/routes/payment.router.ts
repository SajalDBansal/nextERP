import { Router } from "express";
import {
  cancelPayment,
  clearPayment,
  createAllocationForPayment,
  createBankingAccount,
  createPayment,
  deletePayment,
  deletePaymentAllocation,
  getCashflow,
  getPayablesAging,
  getPayment,
  getReceivablesAging,
  listBankingAccounts,
  listBankingTransactions,
  listPayables,
  listPaymentAllocations,
  listPayments,
  listReceivables,
  postPayment,
  updatePayment,
  updatePaymentAllocation,
} from "../controllers/payment.controller";
import { authMiddleware } from "../middlewares/authMiddleware";
import { validateRequest } from "../middlewares/validateRequest";
import { asyncHandler } from "../utils/asyncWrapper";
import {
  allocationParamsSchema,
  allocationSchema,
  bankingAccountSchema,
  firmParamsSchema,
  paymentListQuerySchema,
  paymentParamsSchema,
  updateAllocationSchema,
  createPaymentSchema,
  updatePaymentSchema,
} from "../validators/payment.validation";

const paymentRouter: Router = Router({ mergeParams: true });

paymentRouter.use(authMiddleware);

paymentRouter.post(
  "/payments",
  validateRequest({ params: firmParamsSchema, body: createPaymentSchema }),
  asyncHandler(createPayment)
);
paymentRouter.get(
  "/payments",
  validateRequest({ params: firmParamsSchema, query: paymentListQuerySchema }),
  asyncHandler(listPayments)
);
paymentRouter.get(
  "/payments/:paymentId",
  validateRequest({ params: paymentParamsSchema }),
  asyncHandler(getPayment)
);
paymentRouter.patch(
  "/payments/:paymentId",
  validateRequest({ params: paymentParamsSchema, body: updatePaymentSchema }),
  asyncHandler(updatePayment)
);
paymentRouter.delete(
  "/payments/:paymentId",
  validateRequest({ params: paymentParamsSchema }),
  asyncHandler(deletePayment)
);
paymentRouter.post(
  "/payments/:paymentId/clear",
  validateRequest({ params: paymentParamsSchema }),
  asyncHandler(clearPayment)
);
paymentRouter.post(
  "/payments/:paymentId/cancel",
  validateRequest({ params: paymentParamsSchema }),
  asyncHandler(cancelPayment)
);
paymentRouter.post(
  "/payments/:paymentId/post",
  validateRequest({ params: paymentParamsSchema }),
  asyncHandler(postPayment)
);

paymentRouter.post(
  "/payments/:paymentId/allocations",
  validateRequest({ params: paymentParamsSchema, body: allocationSchema }),
  asyncHandler(createAllocationForPayment)
);
paymentRouter.get(
  "/payments/:paymentId/allocations",
  validateRequest({ params: paymentParamsSchema }),
  asyncHandler(listPaymentAllocations)
);
paymentRouter.patch(
  "/payments/:paymentId/allocations/:allocationId",
  validateRequest({ params: allocationParamsSchema, body: updateAllocationSchema }),
  asyncHandler(updatePaymentAllocation)
);
paymentRouter.delete(
  "/payments/:paymentId/allocations/:allocationId",
  validateRequest({ params: allocationParamsSchema }),
  asyncHandler(deletePaymentAllocation)
);

paymentRouter.get(
  "/receivables",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(listReceivables)
);
paymentRouter.get(
  "/payables",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(listPayables)
);
paymentRouter.get(
  "/receivables/aging",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(getReceivablesAging)
);
paymentRouter.get(
  "/payables/aging",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(getPayablesAging)
);

paymentRouter.get(
  "/banking/accounts",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(listBankingAccounts)
);
paymentRouter.post(
  "/banking/accounts",
  validateRequest({ params: firmParamsSchema, body: bankingAccountSchema }),
  asyncHandler(createBankingAccount)
);
paymentRouter.get(
  "/banking/transactions",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(listBankingTransactions)
);
paymentRouter.get(
  "/banking/cashflow",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(getCashflow)
);

export default paymentRouter;
