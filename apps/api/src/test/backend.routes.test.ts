import type { Express } from "express";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

type StoredUser = {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  passwordHash: string;
  status: string;
  emailVerified: Date | null;
  phoneVerified: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

type StoredSession = {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  ipAddress?: string;
  userAgent?: string | string[];
  createdAt: Date;
  lastUsedAt: Date | null;
};

type SelectShape = Record<string, true | { select: SelectShape }>;

const backend = vi.hoisted(() => {
  const ids = {
    userId: "cuser0001",
    sessionId: "csession1",
    firmId: "cfirm0001",
  };

  const state = {
    users: new Map<string, StoredUser>(),
    sessions: new Map<string, StoredSession>(),
    counters: {
      user: 1,
      session: 1,
      audit: 1,
    },
  };

  const cloneRow = <T extends Record<string, unknown>>(row: T): T => ({
    ...row,
  });

  const applySelect = <T extends Record<string, unknown>>(
    row: T | null | undefined,
    select?: SelectShape,
  ): Record<string, unknown> | null => {
    if (!row) {
      return null;
    }

    if (!select) {
      return cloneRow(row);
    }

    return Object.fromEntries(
      Object.entries(select).map(([key, value]) => {
        if (value === true) {
          return [key, row[key]];
        }

        return [
          key,
          applySelect(
            row[key] as Record<string, unknown> | null | undefined,
            value.select,
          ),
        ];
      }),
    );
  };

  const userMatchesWhere = (
    user: StoredUser,
    where: Record<string, unknown> = {},
  ): boolean => {
    if (where.id !== undefined) {
      return user.id === where.id;
    }

    if (where.email !== undefined) {
      return user.email === where.email;
    }

    if (where.phone !== undefined) {
      return user.phone === where.phone;
    }

    const or = where.OR;
    if (Array.isArray(or)) {
      return or.some((condition) => userMatchesWhere(user, condition));
    }

    return true;
  };

  const materializeSession = (session: StoredSession) => ({
    ...session,
    user: state.users.get(session.userId) ?? null,
  });

  const sessionMatchesWhere = (
    session: StoredSession,
    where: Record<string, unknown> = {},
  ) => {
    if (where.id !== undefined && session.id !== where.id) {
      return false;
    }

    if (where.userId !== undefined && session.userId !== where.userId) {
      return false;
    }

    if (
      where.tokenHash !== undefined &&
      session.tokenHash !== where.tokenHash
    ) {
      return false;
    }

    if (where.revokedAt === null && session.revokedAt !== null) {
      return false;
    }

    const idFilter = where.id as { not?: string } | string | undefined;
    if (
      typeof idFilter === "object" &&
      idFilter?.not &&
      session.id === idFilter.not
    ) {
      return false;
    }

    const expiresAt = where.expiresAt as { gt?: Date } | undefined;
    if (expiresAt?.gt && session.expiresAt <= expiresAt.gt) {
      return false;
    }

    return true;
  };

  const userModel = {
    findFirst: vi.fn(
      async (
        args: { where?: Record<string, unknown>; select?: SelectShape } = {},
      ) => {
        const user = Array.from(state.users.values()).find((row) =>
          userMatchesWhere(row, args.where),
        );
        return applySelect(user, args.select);
      },
    ),
    findUnique: vi.fn(
      async (
        args: { where?: Record<string, unknown>; select?: SelectShape } = {},
      ) => {
        const user = Array.from(state.users.values()).find((row) =>
          userMatchesWhere(row, args.where),
        );
        return applySelect(user, args.select);
      },
    ),
    create: vi.fn(
      async (args: {
        data: Omit<
          StoredUser,
          "id" | "createdAt" | "updatedAt" | "lastLoginAt" | "phoneVerified"
        >;
        select?: SelectShape;
      }) => {
        const now = new Date();
        const id =
          state.counters.user === 1
            ? ids.userId
            : `cuser${String(state.counters.user).padStart(4, "0")}`;
        state.counters.user += 1;
        const user: StoredUser = {
          id,
          name: args.data.name,
          email: args.data.email,
          phone: args.data.phone ?? null,
          passwordHash: args.data.passwordHash,
          status: args.data.status,
          emailVerified: args.data.emailVerified ?? null,
          phoneVerified: null,
          lastLoginAt: null,
          createdAt: now,
          updatedAt: now,
        };
        state.users.set(user.id, user);
        return applySelect(user, args.select);
      },
    ),
    update: vi.fn(
      async (args: {
        where: { id: string };
        data: Partial<StoredUser>;
        select?: SelectShape;
      }) => {
        const existing = state.users.get(args.where.id);
        if (!existing) {
          throw new Error("User not found");
        }

        const updated = {
          ...existing,
          ...args.data,
          updatedAt: new Date(),
        };
        state.users.set(updated.id, updated);
        return applySelect(updated, args.select);
      },
    ),
  };

  const sessionModel = {
    create: vi.fn(
      async (args: {
        data: Pick<
          StoredSession,
          "userId" | "tokenHash" | "expiresAt" | "ipAddress" | "userAgent"
        >;
        select?: SelectShape;
      }) => {
        const now = new Date();
        const id =
          state.counters.session === 1
            ? ids.sessionId
            : `csession${state.counters.session}`;
        state.counters.session += 1;
        const session: StoredSession = {
          id,
          userId: args.data.userId,
          tokenHash: args.data.tokenHash,
          expiresAt: args.data.expiresAt,
          revokedAt: null,
          ipAddress: args.data.ipAddress,
          userAgent: args.data.userAgent,
          createdAt: now,
          lastUsedAt: null,
        };
        state.sessions.set(session.id, session);
        return applySelect(session, args.select);
      },
    ),
    findUnique: vi.fn(
      async (
        args: { where?: Record<string, unknown>; select?: SelectShape } = {},
      ) => {
        const session = Array.from(state.sessions.values()).find((row) =>
          sessionMatchesWhere(row, args.where),
        );
        return applySelect(
          session ? materializeSession(session) : null,
          args.select,
        );
      },
    ),
    findFirst: vi.fn(
      async (
        args: { where?: Record<string, unknown>; select?: SelectShape } = {},
      ) => {
        const session = Array.from(state.sessions.values()).find((row) =>
          sessionMatchesWhere(row, args.where),
        );
        return applySelect(
          session ? materializeSession(session) : null,
          args.select,
        );
      },
    ),
    findMany: vi.fn(
      async (
        args: { where?: Record<string, unknown>; select?: SelectShape } = {},
      ) =>
        Array.from(state.sessions.values())
          .filter((row) => sessionMatchesWhere(row, args.where))
          .map((row) => applySelect(materializeSession(row), args.select)),
    ),
    update: vi.fn(
      async (args: {
        where: { id: string };
        data: Partial<StoredSession>;
        select?: SelectShape;
      }) => {
        const existing = state.sessions.get(args.where.id);
        if (!existing) {
          throw new Error("Session not found");
        }

        const updated = { ...existing, ...args.data };
        state.sessions.set(updated.id, updated);
        return applySelect(materializeSession(updated), args.select);
      },
    ),
    updateMany: vi.fn(
      async (args: {
        where?: Record<string, unknown>;
        data: Partial<StoredSession>;
      }) => {
        let count = 0;
        for (const session of Array.from(state.sessions.values())) {
          if (!sessionMatchesWhere(session, args.where)) {
            continue;
          }
          state.sessions.set(session.id, { ...session, ...args.data });
          count += 1;
        }
        return { count };
      },
    ),
  };

  const auditLogModel = {
    create: vi.fn(async (args: { data: Record<string, unknown> }) => ({
      id: `caudit${String(state.counters.audit++).padStart(4, "0")}`,
      ...args.data,
    })),
  };

  const reset = () => {
    state.users.clear();
    state.sessions.clear();
    state.counters.user = 1;
    state.counters.session = 1;
    state.counters.audit = 1;
  };

  const seedAuthenticatedUser = () => {
    const now = new Date();
    state.users.set(ids.userId, {
      id: ids.userId,
      name: "Route Tester",
      email: "route.tester@example.com",
      phone: null,
      passwordHash: "unused",
      status: "ACTIVE",
      emailVerified: now,
      phoneVerified: null,
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
    });
    state.sessions.set(ids.sessionId, {
      id: ids.sessionId,
      userId: ids.userId,
      tokenHash: "seed-token-hash",
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      revokedAt: null,
      createdAt: now,
      lastUsedAt: null,
      ipAddress: "127.0.0.1",
      userAgent: "vitest",
    });
  };

  return {
    ids,
    prisma: {
      user: userModel,
      session: sessionModel,
      auditLog: auditLogModel,
    },
    reset,
    seedAuthenticatedUser,
  };
});

vi.mock("morgan", () => ({
  default: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

vi.mock("@repo/database", () => {
  class PrismaClientKnownRequestError extends Error {
    code: string;
    meta?: Record<string, unknown>;

    constructor(
      message: string,
      options: { code: string; meta?: Record<string, unknown> },
    ) {
      super(message);
      this.code = options.code;
      this.meta = options.meta;
    }
  }

  return {
    prisma: backend.prisma,
    Prisma: {
      PrismaClientKnownRequestError,
    },
  };
});

type RouteDefinition = {
  method: "delete" | "get" | "patch" | "post" | "put";
  path: string;
  publicRoute: boolean;
};

type RouterLike = {
  stack: Array<{
    route?: {
      path: string | string[];
      methods: Record<string, boolean>;
    };
  }>;
};

const publicRouteKeys = new Set([
  "GET /api/v1/status",
  "POST /api/v1/auth/register",
  "POST /api/v1/auth/login",
  "POST /api/v1/auth/refresh-token",
  "POST /api/v1/auth/forgot-password",
  "POST /api/v1/auth/reset-password",
  "POST /api/v1/auth/verify-email",
  "POST /api/v1/auth/resend-verification",
]);

const paramSamples: Record<string, string> = {
  accountId: "caccount1",
  addressId: "caddress1",
  allocationId: "callocati",
  auditLogId: "caudit001",
  billId: "cbill0001",
  categoryId: "ccategor",
  contactId: "ccontact",
  discountId: "cdiscoun",
  entryId: "centry001",
  entityId: "centity01",
  fileId: "cfile001",
  fiscalYearId: "cfiscal1",
  firmId: backend.ids.firmId,
  formatId: "cformat1",
  invitationId: "cinvite1",
  invoiceId: "cinvoice",
  itemId: "citem001",
  lineId: "cline001",
  locationId: "clocatio",
  memberId: "cmember1",
  orderId: "corder01",
  partyId: "cparty01",
  paymentId: "cpayment",
  permissionId: "cpermiss",
  productId: "cproduct",
  quotationId: "cquote01",
  roleId: "crole001",
  sessionId: backend.ids.sessionId,
  taxRateId: "ctaxrate",
  unitId: "cunit001",
  variantId: "cvariant",
  warehouseId: "cwarehou",
};

const joinPaths = (...parts: string[]) => {
  const path = parts
    .map((part) => part.replace(/^\/+|\/+$/g, ""))
    .filter(Boolean)
    .join("/");
  return `/${path}`;
};

const compilePath = (path: string, overrides: Record<string, string> = {}) =>
  path.replace(/:([A-Za-z0-9_]+)/g, (_match, paramName: string) => {
    const normalized = paramName.toLowerCase().replace(/[^a-z0-9]/g, "");
    return (
      overrides[paramName] ??
      paramSamples[paramName] ??
      `c${normalized.padEnd(8, "0").slice(0, 8)}`
    );
  });

const flattenRouter = (
  router: RouterLike,
  prefix: string,
): RouteDefinition[] => {
  return router.stack.flatMap((layer) => {
    if (!layer.route) {
      return [];
    }

    const paths = Array.isArray(layer.route.path)
      ? layer.route.path
      : [layer.route.path];
    return paths.flatMap((path) =>
      Object.entries(layer.route?.methods ?? {})
        .filter(([, enabled]) => enabled)
        .filter(([method]) =>
          ["delete", "get", "patch", "post", "put"].includes(method),
        )
        .map(([method]) => {
          const fullPath = joinPaths(prefix, path);
          return {
            method: method as RouteDefinition["method"],
            path: fullPath,
            publicRoute: publicRouteKeys.has(
              `${method.toUpperCase()} ${fullPath}`,
            ),
          };
        }),
    );
  });
};

const loadRouteDefinitions = async () => {
  const [
    { default: accountingRouter },
    { default: authRouter },
    { default: catalogRouter },
    { default: crmRouter },
    { default: discountRouter },
    { default: extraRouter },
    { default: filesRouter },
    { default: inventoryRouter },
    { default: operationsRouter },
    { default: organizationRouter },
    { default: paymentRouter },
    { default: purchaseRouter },
    { default: rbacRouter },
    { default: reportsRouter },
    { default: salesRouter },
    { default: settingsRouter },
    { default: taxRouter },
  ] = await Promise.all([
    import("../routes/accounting.router"),
    import("../routes/auth.router"),
    import("../routes/catalog.router"),
    import("../routes/crm.router"),
    import("../routes/discount.router"),
    import("../routes/extra.router"),
    import("../routes/files.router"),
    import("../routes/inventory.router"),
    import("../routes/operations.router"),
    import("../routes/organization.router"),
    import("../routes/payment.router"),
    import("../routes/purchase.router"),
    import("../routes/rbac.router"),
    import("../routes/reports.router"),
    import("../routes/sales.router"),
    import("../routes/settings.router"),
    import("../routes/tax.router"),
  ]);

  return [
    { prefix: "/api/v1/auth", router: authRouter },
    { prefix: "/api/v1/invitations", router: extraRouter },
    { prefix: "/api/v1/firms", router: organizationRouter },
    { prefix: "/api/v1/firms", router: filesRouter },
    { prefix: "/api/v1/firms", router: crmRouter },
    { prefix: "/api/v1/firms", router: catalogRouter },
    { prefix: "/api/v1/firms", router: taxRouter },
    { prefix: "/api/v1/firms", router: inventoryRouter },
    { prefix: "/api/v1/firms", router: salesRouter },
    { prefix: "/api/v1/firms", router: purchaseRouter },
    { prefix: "/api/v1/firms", router: discountRouter },
    { prefix: "/api/v1/firms", router: accountingRouter },
    { prefix: "/api/v1/firms/:firmId", router: paymentRouter },
    { prefix: "/api/v1/firms", router: reportsRouter },
    { prefix: "/api/v1/firms", router: settingsRouter },
    { prefix: "/api/v1/firms", router: operationsRouter },
    { prefix: "/api/v1/firms/:firmId", router: rbacRouter },
  ].flatMap(({ prefix, router }) =>
    flattenRouter(router as RouterLike, prefix),
  );
};

const createTestApp = async () => {
  const [
    { createServer },
    { auditMutationMiddleware },
    { globalErrorMiddleware, notFoundMiddleware },
    { default: appRouter },
    { methodNotAllowedMiddleware, rejectUnsupportedApiVersion },
  ] = await Promise.all([
    import("../server"),
    import("../middlewares/auditMiddleware"),
    import("../middlewares/globalErrorMiddleware"),
    import("../routes"),
    import("../middlewares/requestGuards"),
  ]);

  const app = createServer();
  app.use(rejectUnsupportedApiVersion);
  app.use(auditMutationMiddleware);
  app.use("/api/v1", appRouter);
  app.use(methodNotAllowedMiddleware(appRouter));
  app.use(notFoundMiddleware);
  app.use(globalErrorMiddleware);
  return app;
};

const issue = (
  app: Express,
  route: RouteDefinition,
  overrides: Record<string, string> = {},
) => {
  const client = request(app) as unknown as Record<
    RouteDefinition["method"],
    (url: string) => request.Test
  >;
  return client[route.method](compilePath(route.path, overrides));
};

const seedAccessToken = async () => {
  backend.seedAuthenticatedUser();
  const { signAccessToken } = await import("../utils/crypto");
  return signAccessToken({
    userId: backend.ids.userId,
    sessionId: backend.ids.sessionId,
  });
};

describe("backend route contract", () => {
  let app: Express;
  let routes: RouteDefinition[];

  beforeAll(async () => {
    app = await createTestApp();
    routes = await loadRouteDefinitions();
  });

  beforeEach(() => {
    backend.reset();
  });

  it("builds a route matrix for the backend routers", () => {
    const routeKeys = routes.map(
      (route) => `${route.method.toUpperCase()} ${route.path}`,
    );

    expect(routes.length).toBeGreaterThan(200);
    expect(new Set(routeKeys).size).toBe(routeKeys.length);
    expect(routeKeys).toContain("POST /api/v1/auth/register");
    expect(routeKeys).toContain("GET /api/v1/firms/:firmId/products");
    expect(routeKeys).toContain("POST /api/v1/firms/:firmId/sales/invoices");
    expect(routeKeys).toContain("POST /api/v1/firms/:firmId/purchases/bills");
    expect(routeKeys).toContain("GET /api/v1/firms/:firmId/reports/audit");
    expect(routeKeys).toContain("GET /api/v1/firms/:firmId/payments");
    expect(routeKeys).toContain("POST /api/v1/firms/:firmId/files");
    expect(routeKeys).toContain("GET /api/v1/firms/:firmId/roles");
  });

  it("serves the versioned health route with security and rate-limit headers", async () => {
    const response = await request(app)
      .get("/api/v1/status")
      .set("X-Forwarded-For", "status-smoke")
      .expect(200);

    expect(response.body).toEqual({ ok: true });
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-frame-options"]).toBe("DENY");
    expect(response.headers["ratelimit-limit"]).toBe("300");
  });

  it("rejects unsupported API versions, unknown routes, unsupported methods, bad content types, and malformed JSON", async () => {
    await request(app)
      .get("/api/v2/status")
      .set("X-Forwarded-For", "api-version-v2")
      .expect(400)
      .expect((response) => {
        expect(response.body.error.code).toBe("BAD_REQUEST");
      });

    await request(app)
      .get("/api/v10/status")
      .set("X-Forwarded-For", "api-version-v10")
      .expect(400);

    await request(app)
      .get("/api/v1/does-not-exist")
      .set("X-Forwarded-For", "unknown-route")
      .expect(404)
      .expect((response) => {
        expect(response.body.error.code).toBe("NOT_FOUND");
      });

    await request(app)
      .post("/api/v1/status")
      .set("X-Forwarded-For", "method-not-allowed")
      .expect(405)
      .expect((response) => {
        expect(response.headers.allow).toBe("GET, HEAD");
        expect(response.body.error.code).toBe("METHOD_NOT_ALLOWED");
      });

    await request(app)
      .post("/api/v1/auth/register")
      .set("X-Forwarded-For", "bad-content-type")
      .set("Content-Type", "text/plain")
      .send("plain text")
      .expect(415)
      .expect((response) => {
        expect(response.body.error.code).toBe("UNSUPPORTED_MEDIA_TYPE");
      });

    await request(app)
      .post("/api/v1/auth/register")
      .set("X-Forwarded-For", "malformed-json")
      .set("Content-Type", "application/json")
      .send("{ invalid")
      .expect(400)
      .expect((response) => {
        expect(response.body.error.message).toBe("Malformed JSON body");
      });
  });

  it("rejects every protected registered route without a bearer token", async () => {
    const protectedRoutes = routes.filter((route) => !route.publicRoute);

    expect(protectedRoutes.length).toBeGreaterThan(190);

    for (let index = 0; index < protectedRoutes.length; index += 1) {
      const route = protectedRoutes[index];
      const response = await issue(app, route)
        .set("X-Forwarded-For", `missing-auth-${index}`)
        .expect(401);

      expect(
        response.body.error.code,
        `${route.method.toUpperCase()} ${route.path}`,
      ).toBe("UNAUTHORIZED");
    }
  });

  it("rejects invalid access tokens before protected handlers run", async () => {
    await request(app)
      .get("/api/v1/auth/me")
      .set("X-Forwarded-For", "invalid-token")
      .set("Authorization", "Bearer not-a-real-token")
      .expect(401)
      .expect((response) => {
        expect(response.body.error.code).toBe("UNAUTHORIZED");
      });
  });

  it("rejects invalid IDs and protected body fields before controller logic", async () => {
    const token = await seedAccessToken();

    await request(app)
      .get("/api/v1/firms/not-a-cuid/products")
      .set("X-Forwarded-For", "invalid-firm-id")
      .set("Authorization", `Bearer ${token}`)
      .expect(422)
      .expect((response) => {
        expect(response.body.error.code).toBe("VALIDATION_ERROR");
      });

    await request(app)
      .post("/api/v1/firms/cfirm0001/sales/invoices")
      .set("X-Forwarded-For", "protected-field")
      .set("Authorization", `Bearer ${token}`)
      .send({
        grandTotal: 999,
        partyId: "cparty01",
        items: [
          {
            productId: "cproduct",
            quantity: 1,
            unitPrice: 100,
          },
        ],
      })
      .expect(422)
      .expect((response) => {
        expect(response.body.error.details).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              code: "protected_field",
              path: "grandTotal",
            }),
          ]),
        );
      });
  });

  it("applies the global rate limiter before routing", async () => {
    let response = await request(app)
      .get("/api/v1/status")
      .set("X-Forwarded-For", "global-rate-limit");

    for (let index = 1; index < 301; index += 1) {
      response = await request(app)
        .get("/api/v1/status")
        .set("X-Forwarded-For", "global-rate-limit");
    }

    expect(response.status).toBe(429);
    expect(response.body.error.code).toBe("TOO_MANY_REQUESTS");
    expect(response.headers["retry-after"]).toBeDefined();
  });

  it("rate-limits sensitive auth routes separately", async () => {
    let response = await request(app)
      .post("/api/v1/auth/login")
      .set("X-Forwarded-For", "auth-rate-limit")
      .send({});

    for (let index = 1; index < 31; index += 1) {
      response = await request(app)
        .post("/api/v1/auth/login")
        .set("X-Forwarded-For", "auth-rate-limit")
        .send({});
    }

    expect(response.status).toBe(429);
    expect(response.body.error.code).toBe("TOO_MANY_REQUESTS");
  });
});

describe("backend program flow", () => {
  let app: Express;

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(() => {
    backend.reset();
  });

  it("registers, verifies email, refreshes a session, reads the profile, and logs out", async () => {
    const email = "flow.user@example.com";
    const password = "StrongPass1";

    const registration = await request(app)
      .post("/api/v1/auth/register")
      .set("X-Forwarded-For", "auth-flow")
      .send({
        name: "Flow User",
        email,
        password,
      })
      .expect(201);

    expect(registration.body.data.user).toMatchObject({
      id: backend.ids.userId,
      email,
      status: "PENDING",
    });
    expect(registration.body.data.user.passwordHash).toBeUndefined();
    expect(registration.body.data.verification.token).toEqual(
      expect.any(String),
    );

    await request(app)
      .post("/api/v1/auth/login")
      .set("X-Forwarded-For", "auth-flow")
      .send({ email, password })
      .expect(403)
      .expect((response) => {
        expect(response.body.error.code).toBe("FORBIDDEN");
      });

    const verification = await request(app)
      .post("/api/v1/auth/verify-email")
      .set("X-Forwarded-For", "auth-flow")
      .send({ token: registration.body.data.verification.token })
      .expect(200);

    const accessToken = verification.body.data.accessToken as string;
    const refreshToken = verification.body.data.refreshToken as string;

    expect(accessToken).toEqual(expect.any(String));
    expect(refreshToken).toEqual(expect.any(String));
    expect(verification.body.data.user).toMatchObject({
      email,
      status: "ACTIVE",
    });

    await request(app)
      .post("/api/v1/auth/refresh-token")
      .set("X-Forwarded-For", "auth-flow")
      .send({ refreshToken })
      .expect(200)
      .expect((response) => {
        expect(response.body.data.accessToken).toEqual(expect.any(String));
        expect(response.body.data.refreshToken).toEqual(expect.any(String));
      });

    await request(app)
      .get("/api/v1/auth/me")
      .set("X-Forwarded-For", "auth-flow")
      .set("Authorization", `Bearer ${accessToken}`)
      .expect(200)
      .expect((response) => {
        expect(response.body.data.user).toMatchObject({
          email,
          name: "Flow User",
        });
        expect(response.body.data.user.passwordHash).toBeUndefined();
      });

    await request(app)
      .post("/api/v1/auth/logout")
      .set("X-Forwarded-For", "auth-flow")
      .set("Authorization", `Bearer ${accessToken}`)
      .expect(200);

    await request(app)
      .get("/api/v1/auth/me")
      .set("X-Forwarded-For", "auth-flow")
      .set("Authorization", `Bearer ${accessToken}`)
      .expect(401)
      .expect((response) => {
        expect(response.body.error.code).toBe("UNAUTHORIZED");
      });
  });
});
