import { Router } from "express";
import {
  createParty,
  createPartyAddress,
  createPartyContact,
  deleteParty,
  deletePartyAddress,
  deletePartyContact,
  getParty,
  listBuyers,
  listParties,
  listPartyAddresses,
  listPartyContacts,
  listSellers,
  updateParty,
  updatePartyAddress,
  updatePartyContact,
  updatePartyStatus,
} from "../controllers/crm.controller";
import { authMiddleware } from "../middlewares/authMiddleware";
import { validateRequest } from "../middlewares/validateRequest";
import { asyncHandler } from "../utils/asyncWrapper";
import {
  createPartyAddressSchema,
  createPartyContactSchema,
  createPartySchema,
  firmParamsSchema,
  partyAddressParamsSchema,
  partyContactParamsSchema,
  partyListQuerySchema,
  partyParamsSchema,
  updatePartyAddressSchema,
  updatePartyContactSchema,
  updatePartySchema,
  updatePartyStatusSchema,
} from "../validators/crm.validation";

const crmRouter: Router = Router();

crmRouter.use(authMiddleware);

crmRouter.post(
  "/:firmId/parties",
  validateRequest({ params: firmParamsSchema, body: createPartySchema }),
  asyncHandler(createParty)
);
crmRouter.get(
  "/:firmId/parties",
  validateRequest({ params: firmParamsSchema, query: partyListQuerySchema }),
  asyncHandler(listParties)
);
crmRouter.get(
  "/:firmId/parties/:partyId",
  validateRequest({ params: partyParamsSchema }),
  asyncHandler(getParty)
);
crmRouter.patch(
  "/:firmId/parties/:partyId",
  validateRequest({ params: partyParamsSchema, body: updatePartySchema }),
  asyncHandler(updateParty)
);
crmRouter.delete(
  "/:firmId/parties/:partyId",
  validateRequest({ params: partyParamsSchema }),
  asyncHandler(deleteParty)
);
crmRouter.patch(
  "/:firmId/parties/:partyId/status",
  validateRequest({ params: partyParamsSchema, body: updatePartyStatusSchema }),
  asyncHandler(updatePartyStatus)
);

crmRouter.get(
  "/:firmId/buyers",
  validateRequest({ params: firmParamsSchema, query: partyListQuerySchema }),
  asyncHandler(listBuyers)
);
crmRouter.get(
  "/:firmId/sellers",
  validateRequest({ params: firmParamsSchema, query: partyListQuerySchema }),
  asyncHandler(listSellers)
);

crmRouter.post(
  "/:firmId/parties/:partyId/contacts",
  validateRequest({ params: partyParamsSchema, body: createPartyContactSchema }),
  asyncHandler(createPartyContact)
);
crmRouter.get(
  "/:firmId/parties/:partyId/contacts",
  validateRequest({ params: partyParamsSchema }),
  asyncHandler(listPartyContacts)
);
crmRouter.patch(
  "/:firmId/parties/:partyId/contacts/:contactId",
  validateRequest({ params: partyContactParamsSchema, body: updatePartyContactSchema }),
  asyncHandler(updatePartyContact)
);
crmRouter.delete(
  "/:firmId/parties/:partyId/contacts/:contactId",
  validateRequest({ params: partyContactParamsSchema }),
  asyncHandler(deletePartyContact)
);

crmRouter.post(
  "/:firmId/parties/:partyId/addresses",
  validateRequest({ params: partyParamsSchema, body: createPartyAddressSchema }),
  asyncHandler(createPartyAddress)
);
crmRouter.get(
  "/:firmId/parties/:partyId/addresses",
  validateRequest({ params: partyParamsSchema }),
  asyncHandler(listPartyAddresses)
);
crmRouter.patch(
  "/:firmId/parties/:partyId/addresses/:addressId",
  validateRequest({ params: partyAddressParamsSchema, body: updatePartyAddressSchema }),
  asyncHandler(updatePartyAddress)
);
crmRouter.delete(
  "/:firmId/parties/:partyId/addresses/:addressId",
  validateRequest({ params: partyAddressParamsSchema }),
  asyncHandler(deletePartyAddress)
);

export default crmRouter;
