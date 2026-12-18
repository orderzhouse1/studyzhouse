import { Router } from "express";
import {
  adminCourseReferralConfigBodySchema,
  adminReferralCommissionRecoveryBodySchema,
  adminReferralCommissionReverseBodySchema,
  adminReferralProgramPatchBodySchema,
  adminReferralWithdrawalReviewBodySchema,
  referralBindBodySchema,
  referralCodeParamsSchema,
  referralCommissionIdParamsSchema,
  referralCourseIdParamsSchema,
  referralTrackBodySchema,
  referralWithdrawalCreateBodySchema,
  referralWithdrawalIdParamsSchema,
} from "@studyhouse/shared";
import { UserRole } from "@prisma/client";

import * as adminReferralController from "../controllers/adminReferral.controller.js";
import * as studentReferralController from "../controllers/studentReferral.controller.js";
import { asyncHandler } from "../middlewares/asyncHandler.js";
import { optionalAuth } from "../middlewares/optionalAuth.js";
import { referralTrackRateLimiter } from "../middlewares/referralTrackRateLimiter.js";
import { requireAuth } from "../middlewares/requireAuth.js";
import { requireRole } from "../middlewares/requireRole.js";
import {
  validateBody,
  validateParams,
} from "../validators/validate.js";

const STUDENT_ONLY = [UserRole.STUDENT] as const;
const SUPER_ADMIN_ONLY = [UserRole.SUPER_ADMIN] as const;

/** Public + optional-auth referral endpoints (mounted at /api/v1/referrals). */
export const referralsPublicRouter = Router();

referralsPublicRouter.get(
  "/program",
  asyncHandler(studentReferralController.getReferralProgramPublicHandler),
);

referralsPublicRouter.get(
  "/codes/:code",
  validateParams(referralCodeParamsSchema),
  asyncHandler(studentReferralController.resolveReferralCodePublicHandler),
);

referralsPublicRouter.post(
  "/track",
  referralTrackRateLimiter,
  optionalAuth,
  validateBody(referralTrackBodySchema),
  asyncHandler(studentReferralController.trackReferralHandler),
);

/** Authenticated student referral endpoints (mounted under /api/v1/student/referrals). */
export const studentReferralsRouter = Router();

studentReferralsRouter.use(requireAuth, requireRole(STUDENT_ONLY));

studentReferralsRouter.get(
  "/dashboard",
  asyncHandler(studentReferralController.getReferralDashboardHandler),
);

studentReferralsRouter.post(
  "/bind-visitor",
  validateBody(referralBindBodySchema),
  asyncHandler(studentReferralController.bindVisitorHandler),
);

studentReferralsRouter.get(
  "/courses/:courseId/link",
  validateParams(referralCourseIdParamsSchema),
  asyncHandler(studentReferralController.getCourseReferralLinkHandler),
);

studentReferralsRouter.post(
  "/withdrawals",
  validateBody(referralWithdrawalCreateBodySchema),
  asyncHandler(studentReferralController.createWithdrawalHandler),
);

/** Super-admin referral management (mounted at /api/v1/super-admin/referrals). */
export const adminReferralsRouter = Router();

adminReferralsRouter.use(requireAuth, requireRole(SUPER_ADMIN_ONLY));

adminReferralsRouter.get(
  "/dashboard",
  asyncHandler(adminReferralController.getAdminReferralDashboardHandler),
);

adminReferralsRouter.get(
  "/commissions",
  asyncHandler(adminReferralController.listAdminCommissionsHandler),
);

adminReferralsRouter.get(
  "/withdrawals",
  asyncHandler(adminReferralController.listAdminWithdrawalsHandler),
);

adminReferralsRouter.get(
  "/courses/performance",
  asyncHandler(adminReferralController.listCoursePerformanceHandler),
);

adminReferralsRouter.patch(
  "/program",
  validateBody(adminReferralProgramPatchBodySchema),
  asyncHandler(adminReferralController.patchProgramSettingsHandler),
);

adminReferralsRouter.put(
  "/courses/:courseId/config",
  validateParams(referralCourseIdParamsSchema),
  validateBody(adminCourseReferralConfigBodySchema),
  asyncHandler(adminReferralController.upsertCourseConfigHandler),
);

adminReferralsRouter.post(
  "/withdrawals/:withdrawalId/review",
  validateParams(referralWithdrawalIdParamsSchema),
  validateBody(adminReferralWithdrawalReviewBodySchema),
  asyncHandler(adminReferralController.reviewWithdrawalHandler),
);

adminReferralsRouter.post(
  "/commissions/:commissionId/reverse",
  validateParams(referralCommissionIdParamsSchema),
  validateBody(adminReferralCommissionReverseBodySchema),
  asyncHandler(adminReferralController.reverseCommissionHandler),
);

adminReferralsRouter.post(
  "/commissions/:commissionId/recovery",
  validateParams(referralCommissionIdParamsSchema),
  validateBody(adminReferralCommissionRecoveryBodySchema),
  asyncHandler(adminReferralController.recordCommissionRecoveryHandler),
);
