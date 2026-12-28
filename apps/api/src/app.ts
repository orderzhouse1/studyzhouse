import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";

import { loadEnv } from "./config/env.js";
import { createRedisClient } from "./lib/redis.js";
import { errorHandler } from "./middlewares/errorHandler.js";
import { notFoundHandler } from "./middlewares/notFound.js";
import { getCourseThumbnailsDir } from "./lib/courseThumbnailStorage.js";
import { getLessonResourcesDir } from "./lib/lessonResourceStorage.js";
import { createApiRouter } from "./routes/index.js";

export function createApp(): Express {
  const env = loadEnv();

  const redis = createRedisClient(env.REDIS_URL);
  if (!redis && env.NODE_ENV === "development") {
    // eslint-disable-next-line no-console -- bootstrap notice
    console.info("[studyhouse/api] Redis stub: no REDIS_URL — Phase 1 placeholder.");
  }

  const app = express();

  app.set("trust proxy", 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
    }),
  );

  /** CORS: أصل واحد صريح (CLIENT_ORIGIN) + credentials للكوكي — لا تستخدم wildcard مع credentials. */
  app.use(
    cors({
      origin: env.CLIENT_ORIGIN,
      credentials: true,
      methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
    }),
  );

  // 28mb supports ~20MB base64 assessment submission attachments
  // Small JSON limit for high-frequency telemetry; uploads (base64 data URLs) keep the larger limit.
  const telemetryJson = express.json({ limit: "256kb" });
  const defaultJson = express.json({ limit: "28mb" });
  // Signed server-to-server requests: keep the exact bytes, the signature covers them.
  const integrationJson = express.json({
    limit: "64kb",
    verify: (req, _res, buf) => {
      (req as { rawBody?: Buffer }).rawBody = buf;
    },
  });
  app.use((req, res, next) =>
    (req.path.startsWith("/api/v1/integrations/")
      ? integrationJson
      : req.path.startsWith("/api/v1/student/telemetry/")
        ? telemetryJson
        : defaultJson)(req, res, next),
  );
  app.use(cookieParser());

  // Receipts and student submissions are private: served only by authenticated routes.
  app.use(
    "/api/v1/uploads/course-thumbnails",
    express.static(getCourseThumbnailsDir(), {
      maxAge: "30d",
      index: false,
    }),
  );

  app.use(
    "/api/v1/uploads/lesson-resources",
    express.static(getLessonResourcesDir(), {
      maxAge: "30d",
      index: false,
    }),
  );

  app.use(createApiRouter());

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
