import { json, urlencoded } from "body-parser";
import express, { type Express } from "express";
import morgan from "morgan";
import cors from "cors";
import {
  rejectUnsupportedContentType,
  securityHeaders,
} from "./middlewares/requestGuards";
import { globalRateLimit } from "./middlewares/rateLimitMiddleware";

export const createServer = (): Express => {
  const app = express();
  app
    .disable("x-powered-by")
    .use(securityHeaders)
    .use(globalRateLimit)
    .use(morgan("dev"))
    .use(cors())
    .use(rejectUnsupportedContentType)
    .use(urlencoded({ extended: true, limit: "1mb" }))
    .use(json({ limit: "1mb" }));

  return app;
};
