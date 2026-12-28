import { Router } from "express";
import { UserRole } from "@prisma/client";

import { API_VERSION, apiBasePath, ORDERZHOUSE_INBOUND_PREFIX } from "@studyhouse/shared";

import { requireAuth } from "../middlewares/requireAuth.js";
import { requireRole } from "../middlewares/requireRole.js";
import { adminLearningIntelRouter, studentLearningIntelRouter } from "./learningIntel.routes.js";
import { orderzhouseServerRouter, orderzhouseStudentRouter, orderzhouseSuperAdminRouter } from "./orderzhouseIntegration.routes.js";
import { authRouter } from "./auth.routes.js";
import { categoriesAdminRouter } from "./categoriesAdmin.routes.js";
import { categoriesPublicRouter } from "./categoriesPublic.routes.js";
import { adminActivationCodesRouter } from "./adminActivationCodes.routes.js";
import { adminNotificationsRouter } from "./adminNotifications.routes.js";
import { adminAnalyticsRouter } from "./adminAnalytics.routes.js";
import { adminAuditLogsRouter } from "./adminAuditLogs.routes.js";
import { adminPaymentRequestsRouter } from "./adminPaymentRequests.routes.js";
import { adminReviewsRouter } from "./adminReviews.routes.js";
import { adminStudentsRouter } from "./adminStudents.routes.js";
import { adminUploadsRouter } from "./adminUploads.routes.js";
import { coursesAdminRouter } from "./coursesAdmin.routes.js";
import { coursesPublicRouter } from "./coursesPublic.routes.js";
import { healthRouter } from "./health.routes.js";
import { marketingPublicRouter } from "./marketingPublic.routes.js";
import { adminHomepageHeroStatsRouter } from "./adminHomepageHeroStats.routes.js";
import { mobileAppleIapRouter } from "./mobileAppleIap.routes.js";
import { studentRouter } from "./student.routes.js";
import { mobilePushRouter } from "./mobilePush.routes.js";
import { superAdminRouter } from "./superAdmin.routes.js";
import { adminAssessmentsRouter } from "./adminAssessments.routes.js";
import { adminCertificatesRouter } from "./adminCertificates.routes.js";
import { publicCertificatesRouter } from "./publicCertificates.routes.js";
import {
  adminReferralsRouter,
  referralsPublicRouter,
  studentReferralsRouter,
} from "./referral.routes.js";
import { adminStudentProgressRouter } from "./adminStudentProgress.routes.js";
import { adminCourseOwnerRouter } from "./adminCourseOwner.routes.js";
import { courseOwnerPublicRouter, courseOwnerRouter } from "./courseOwner.routes.js";

const ADMIN_ACCESS_ROLES = [UserRole.ADMIN, UserRole.SUPER_ADMIN] as const;
const STUDENT_ONLY = [UserRole.STUDENT] as const;
const SUPER_ADMIN_ONLY = [UserRole.SUPER_ADMIN] as const;

export function createApiRouter(): Router {
  const router = Router();
  const base = apiBasePath(API_VERSION);

  router.use(`${base}/health`, healthRouter);
  router.use(`${base}/auth`, authRouter);
  router.use(`${base}/marketing`, marketingPublicRouter);
  router.use(`${base}/public/certificates`, publicCertificatesRouter);
  router.use(`${base}/referrals`, referralsPublicRouter);

  router.use(`${base}/categories`, categoriesPublicRouter);
  router.use(
    `${base}/admin/categories`,
    requireAuth,
    requireRole(ADMIN_ACCESS_ROLES),
    categoriesAdminRouter,
  );

  router.use(`${base}/courses`, coursesPublicRouter);
  router.use(
    `${base}/admin/students`,
    requireAuth,
    requireRole(ADMIN_ACCESS_ROLES),
    adminStudentsRouter,
  );

  router.use(
    `${base}/admin/activation-codes`,
    requireAuth,
    requireRole(ADMIN_ACCESS_ROLES),
    adminActivationCodesRouter,
  );

  router.use(
    `${base}/admin/payment-requests`,
    requireAuth,
    requireRole(ADMIN_ACCESS_ROLES),
    adminPaymentRequestsRouter,
  );

  router.use(
    `${base}/admin/courses`,
    requireAuth,
    requireRole(ADMIN_ACCESS_ROLES),
    coursesAdminRouter,
  );

  router.use(
    `${base}/admin/uploads`,
    requireAuth,
    requireRole(ADMIN_ACCESS_ROLES),
    adminUploadsRouter,
  );

  router.use(
    `${base}/admin/notifications`,
    requireAuth,
    requireRole(ADMIN_ACCESS_ROLES),
    adminNotificationsRouter,
  );

  router.use(
    `${base}/admin/analytics`,
    requireAuth,
    requireRole(ADMIN_ACCESS_ROLES),
    adminAnalyticsRouter,
  );

  router.use(
    `${base}/admin/audit-logs`,
    requireAuth,
    requireRole(ADMIN_ACCESS_ROLES),
    adminAuditLogsRouter,
  );

  router.use(
    `${base}/admin/reviews`,
    requireAuth,
    requireRole(ADMIN_ACCESS_ROLES),
    adminReviewsRouter,
  );

  router.use(
    `${base}/admin/homepage-hero-stats`,
    requireAuth,
    requireRole(ADMIN_ACCESS_ROLES),
    adminHomepageHeroStatsRouter,
  );

  router.use(
    `${base}/admin`,
    requireAuth,
    requireRole(ADMIN_ACCESS_ROLES),
    adminAssessmentsRouter,
  );

  router.use(
    `${base}/admin/certificates`,
    requireAuth,
    requireRole(ADMIN_ACCESS_ROLES),
    adminCertificatesRouter,
  );

  router.use(
    `${base}/student`,
    requireAuth,
    requireRole(STUDENT_ONLY),
    studentRouter,
  );

  router.use(`${base}/student/referrals`, studentReferralsRouter);

  router.use(`${base}/mobile/iap/apple`, mobileAppleIapRouter);

  router.use(
    `${base}/mobile`,
    requireAuth,
    requireRole(STUDENT_ONLY),
    mobilePushRouter,
  );

  router.use(
    `${base}/super-admin`,
    requireAuth,
    requireRole(SUPER_ADMIN_ONLY),
    superAdminRouter,
  );

  router.use(`${base}/course-owner`, courseOwnerPublicRouter);
  router.use(
    `${base}/course-owner`,
    requireAuth,
    requireRole(STUDENT_ONLY),
    courseOwnerRouter,
  );

  router.use(`${base}/super-admin/referrals`, adminReferralsRouter);

  router.use(
    `${base}/admin/course-owners`,
    requireAuth,
    requireRole(ADMIN_ACCESS_ROLES),
    adminCourseOwnerRouter,
  );

  router.use(
    `${base}/super-admin/course-owners`,
    requireAuth,
    requireRole(SUPER_ADMIN_ONLY),
    adminCourseOwnerRouter,
  );

  router.use(
    `${base}/super-admin`,
    requireAuth,
    requireRole(SUPER_ADMIN_ONLY),
    adminStudentProgressRouter,
  );

  router.use(`${base}/student`, requireAuth, requireRole(STUDENT_ONLY), studentLearningIntelRouter);
  router.use(`${base}/student`, requireAuth, requireRole(STUDENT_ONLY), orderzhouseStudentRouter);
  router.use(`${base}${ORDERZHOUSE_INBOUND_PREFIX}`, orderzhouseServerRouter);
  router.use(`${base}/super-admin`, requireAuth, requireRole(SUPER_ADMIN_ONLY), orderzhouseSuperAdminRouter);
  router.use(`${base}/admin/learning`, requireAuth, requireRole(ADMIN_ACCESS_ROLES), adminLearningIntelRouter);

  return router;
}
