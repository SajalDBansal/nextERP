import config from "./config/config";
import {
  globalErrorMiddleware,
  notFoundMiddleware,
} from "./middlewares/globalErrorMiddleware";
import { auditMutationMiddleware } from "./middlewares/auditMiddleware";
import {
  methodNotAllowedMiddleware,
  rejectUnsupportedApiVersion,
} from "./middlewares/requestGuards";
import appRouter from "./routes";
import { createServer } from "./server";
import dotenv from "dotenv";

dotenv.config();

const port = config.PORT;
const server = createServer();

server.use(rejectUnsupportedApiVersion);
server.use(auditMutationMiddleware);
server.use("/api/v1", appRouter);
server.use(methodNotAllowedMiddleware(appRouter));
server.use(notFoundMiddleware);
server.use(globalErrorMiddleware);

server.listen(port, () => {
  console.log(`Api server running on ${port}`);
});
