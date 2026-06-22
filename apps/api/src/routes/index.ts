import { Router } from "express";
import accountingRouter from "./accounting.router";
import authRouter from "./auth.router";
import catalogRouter from "./catalog.router";
import crmRouter from "./crm.router";
import discountRouter from "./discount.router";
import filesRouter from "./files.router";
import inventoryRouter from "./inventory.router";
import operationsRouter from "./operations.router";
import organizationRouter from "./organization.router";
import paymentRouter from "./payment.router";
import purchaseRouter from "./purchase.router";
import rbacRouter from "./rbac.router";
import reportsRouter from "./reports.router";
import miscellaneousRouter from "./extra.router";
import salesRouter from "./sales.router";
import settingsRouter from "./settings.router";
import taxRouter from "./tax.router";

const appRouter: Router = Router();

appRouter.get("/status", (_req, res) => {
  res.json({ ok: true });
});
appRouter.use("/auth", authRouter);
appRouter.use("/invitations", miscellaneousRouter);
appRouter.use("/firms", organizationRouter);
appRouter.use("/firms", filesRouter);
appRouter.use("/firms", crmRouter);
appRouter.use("/firms", catalogRouter);
appRouter.use("/firms", taxRouter);
appRouter.use("/firms", inventoryRouter);
appRouter.use("/firms", salesRouter);
appRouter.use("/firms", purchaseRouter);
appRouter.use("/firms", discountRouter);
appRouter.use("/firms", accountingRouter);
appRouter.use("/firms/:firmId", paymentRouter);
appRouter.use("/firms", reportsRouter);
appRouter.use("/firms", settingsRouter);
appRouter.use("/firms", operationsRouter);
appRouter.use("/firms/:firmId", rbacRouter);

export default appRouter;
