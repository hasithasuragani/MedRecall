import cors from "cors";
import express from "express";
import helmet from "helmet";
import { checkDbHealth } from "./config/db.js";
import { env } from "./config/env.js";
import { HindsightGateway } from "./integrations/hindsightClient.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { requestIdMiddleware } from "./middleware/requestId.js";
import { createAdminRoutes } from "./routes/adminRoutes.js";
import analyticsRoutes from "./routes/analyticsRoutes.js";
import { createAuthRoutes } from "./routes/authRoutes.js";
import clinicalRoutes from "./routes/clinicalRoutes.js";
import documentRoutes from "./routes/documentRoutes.js";
import incidentRoutes from "./routes/incidentRoutes.js";
import patientPortalRoutes from "./routes/patientPortalRoutes.js";
import { createPatientRoutes } from "./routes/patientRoutes.js";
import { createReviewRoutes } from "./routes/reviewRoutes.js";
import { GoogleOAuthService } from "./services/googleOAuthService.js";

export function createApp({
  hindsightGateway = new HindsightGateway(),
  googleOAuthService = new GoogleOAuthService(),
} = {}) {
  const app = express();

  if (env.trustProxy !== false) {
    app.set("trust proxy", env.trustProxy);
  }

  app.use(helmet());
  app.use(
    cors({
      origin: env.corsOrigins,
      credentials: true,
    })
  );
  app.use(express.json({ limit: "2mb" }));
  app.use(requestIdMiddleware);

  app.get("/api/v1/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.get("/api/v1/health/ready", async (_req, res) => {
    const [dbOk, hindsightStatus] = await Promise.all([
      checkDbHealth(),
      hindsightGateway.checkHealth(),
    ]);
    res.json({
      status: dbOk ? "ok" : "degraded",
      database: dbOk ? "ok" : "unavailable",
      hindsight: hindsightStatus,
    });
  });

  app.use("/api/v1", createAuthRoutes(googleOAuthService));
  app.use("/api/v1", patientPortalRoutes);
  app.use("/api/v1", createPatientRoutes(hindsightGateway));
  app.use("/api/v1", clinicalRoutes);
  app.use("/api/v1", incidentRoutes);
  app.use("/api/v1", documentRoutes);
  app.use("/api/v1", analyticsRoutes);
  app.use("/api/v1", createReviewRoutes(hindsightGateway));
  app.use("/api/v1", createAdminRoutes(hindsightGateway));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
