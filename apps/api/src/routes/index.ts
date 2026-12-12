import type { Express } from "express";
import type { Env } from "../config/env";
import type { BrokerConnector } from "../connectors/types";
import { healthRouter } from "./health";
import { brokerRouter } from "./broker";
import { authRouter } from "./auth";
import { InMemoryUserStore } from "../auth/userStore";
import { tenantContext } from "../middleware/tenant";
import { rateLimitPlaceholder } from "../middleware/rateLimit";

export function mountRoutes(
  app: Express,
  env: Env,
  connector: BrokerConnector,
  startedAt: number,
): void {
  // Public health check (no tenant required).
  app.use("/health", healthRouter(env, startedAt));

  // Portal login (password + mandatory 2FA). Phase 1 swaps the in-memory
  // store for the Prisma-backed one on the office-server database.
  app.use(
    "/api/v1/auth",
    tenantContext,
    rateLimitPlaceholder,
    authRouter(env, new InMemoryUserStore()),
  );

  // Tenant-aware, rate-limited broker API.
  app.use(
    "/api/v1/broker",
    tenantContext,
    rateLimitPlaceholder,
    brokerRouter(env, connector),
  );
}
