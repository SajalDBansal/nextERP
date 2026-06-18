import { Router } from "express";
import {
  addJournalLine,
  closeFiscalYear,
  createAccount,
  createFiscalYear,
  createJournalEntry,
  deleteAccount,
  deleteJournalEntry,
  deleteJournalLine,
  getAccount,
  getAccountLedger,
  getAccountsTree,
  getBalanceSheet,
  getFiscalYear,
  getJournalEntry,
  getLedger,
  getPartyLedger,
  getProfitAndLoss,
  getTrialBalance,
  listAccounts,
  listFiscalYears,
  listJournalEntries,
  postJournalEntry,
  reopenFiscalYear,
  replaceJournalLines,
  updateAccount,
  updateAccountStatus,
  updateFiscalYear,
  updateJournalEntry,
  updateJournalLine,
  voidJournalEntry,
} from "../controllers/accounting.controller";
import { authMiddleware } from "../middlewares/authMiddleware";
import { validateRequest } from "../middlewares/validateRequest";
import { asyncHandler } from "../utils/asyncWrapper";
import {
  accountListQuerySchema,
  accountParamsSchema,
  createAccountSchema,
  createFiscalYearSchema,
  createJournalEntrySchema,
  createJournalLineSchema,
  firmParamsSchema,
  fiscalYearParamsSchema,
  journalEntryListQuerySchema,
  journalEntryParamsSchema,
  journalLineParamsSchema,
  partyLedgerParamsSchema,
  paginationQuerySchema,
  replaceJournalLinesSchema,
  reportQuerySchema,
  updateAccountSchema,
  updateAccountStatusSchema,
  updateFiscalYearSchema,
  updateJournalEntrySchema,
  updateJournalLineSchema,
} from "../validators/accounting.validation";

const accountingRouter: Router = Router();

accountingRouter.use(authMiddleware);

accountingRouter.post(
  "/:firmId/fiscal-years",
  validateRequest({ params: firmParamsSchema, body: createFiscalYearSchema }),
  asyncHandler(createFiscalYear)
);
accountingRouter.get(
  "/:firmId/fiscal-years",
  validateRequest({ params: firmParamsSchema, query: paginationQuerySchema }),
  asyncHandler(listFiscalYears)
);
accountingRouter.get(
  "/:firmId/fiscal-years/:fiscalYearId",
  validateRequest({ params: fiscalYearParamsSchema }),
  asyncHandler(getFiscalYear)
);
accountingRouter.patch(
  "/:firmId/fiscal-years/:fiscalYearId",
  validateRequest({ params: fiscalYearParamsSchema, body: updateFiscalYearSchema }),
  asyncHandler(updateFiscalYear)
);
accountingRouter.post(
  "/:firmId/fiscal-years/:fiscalYearId/close",
  validateRequest({ params: fiscalYearParamsSchema }),
  asyncHandler(closeFiscalYear)
);
accountingRouter.post(
  "/:firmId/fiscal-years/:fiscalYearId/reopen",
  validateRequest({ params: fiscalYearParamsSchema }),
  asyncHandler(reopenFiscalYear)
);

accountingRouter.post(
  "/:firmId/accounts",
  validateRequest({ params: firmParamsSchema, body: createAccountSchema }),
  asyncHandler(createAccount)
);
accountingRouter.get(
  "/:firmId/accounts",
  validateRequest({ params: firmParamsSchema, query: accountListQuerySchema }),
  asyncHandler(listAccounts)
);
accountingRouter.get(
  "/:firmId/accounts/tree",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(getAccountsTree)
);
accountingRouter.get(
  "/:firmId/accounts/:accountId",
  validateRequest({ params: accountParamsSchema }),
  asyncHandler(getAccount)
);
accountingRouter.patch(
  "/:firmId/accounts/:accountId",
  validateRequest({ params: accountParamsSchema, body: updateAccountSchema }),
  asyncHandler(updateAccount)
);
accountingRouter.delete(
  "/:firmId/accounts/:accountId",
  validateRequest({ params: accountParamsSchema }),
  asyncHandler(deleteAccount)
);
accountingRouter.patch(
  "/:firmId/accounts/:accountId/status",
  validateRequest({ params: accountParamsSchema, body: updateAccountStatusSchema }),
  asyncHandler(updateAccountStatus)
);

accountingRouter.post(
  "/:firmId/journal-entries",
  validateRequest({ params: firmParamsSchema, body: createJournalEntrySchema }),
  asyncHandler(createJournalEntry)
);
accountingRouter.get(
  "/:firmId/journal-entries",
  validateRequest({ params: firmParamsSchema, query: journalEntryListQuerySchema }),
  asyncHandler(listJournalEntries)
);
accountingRouter.get(
  "/:firmId/journal-entries/:entryId",
  validateRequest({ params: journalEntryParamsSchema }),
  asyncHandler(getJournalEntry)
);
accountingRouter.patch(
  "/:firmId/journal-entries/:entryId",
  validateRequest({ params: journalEntryParamsSchema, body: updateJournalEntrySchema }),
  asyncHandler(updateJournalEntry)
);
accountingRouter.delete(
  "/:firmId/journal-entries/:entryId",
  validateRequest({ params: journalEntryParamsSchema }),
  asyncHandler(deleteJournalEntry)
);
accountingRouter.post(
  "/:firmId/journal-entries/:entryId/post",
  validateRequest({ params: journalEntryParamsSchema }),
  asyncHandler(postJournalEntry)
);
accountingRouter.post(
  "/:firmId/journal-entries/:entryId/void",
  validateRequest({ params: journalEntryParamsSchema }),
  asyncHandler(voidJournalEntry)
);

accountingRouter.post(
  "/:firmId/journal-entries/:entryId/lines",
  validateRequest({ params: journalEntryParamsSchema, body: createJournalLineSchema }),
  asyncHandler(addJournalLine)
);
accountingRouter.patch(
  "/:firmId/journal-entries/:entryId/lines/:lineId",
  validateRequest({ params: journalLineParamsSchema, body: updateJournalLineSchema }),
  asyncHandler(updateJournalLine)
);
accountingRouter.delete(
  "/:firmId/journal-entries/:entryId/lines/:lineId",
  validateRequest({ params: journalLineParamsSchema }),
  asyncHandler(deleteJournalLine)
);
accountingRouter.put(
  "/:firmId/journal-entries/:entryId/lines",
  validateRequest({ params: journalEntryParamsSchema, body: replaceJournalLinesSchema }),
  asyncHandler(replaceJournalLines)
);

accountingRouter.get(
  "/:firmId/ledger",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getLedger)
);
accountingRouter.get(
  "/:firmId/accounts/:accountId/ledger",
  validateRequest({ params: accountParamsSchema, query: reportQuerySchema }),
  asyncHandler(getAccountLedger)
);
accountingRouter.get(
  "/:firmId/parties/:partyId/ledger",
  validateRequest({ params: partyLedgerParamsSchema, query: reportQuerySchema }),
  asyncHandler(getPartyLedger)
);
accountingRouter.get(
  "/:firmId/trial-balance",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getTrialBalance)
);
accountingRouter.get(
  "/:firmId/profit-and-loss",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getProfitAndLoss)
);
accountingRouter.get(
  "/:firmId/balance-sheet",
  validateRequest({ params: firmParamsSchema, query: reportQuerySchema }),
  asyncHandler(getBalanceSheet)
);

export default accountingRouter;
