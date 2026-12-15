import "package:flutter_test/flutter_test.dart";
import "package:studyzhouse_mobile/src/app/route_guard.dart";
import "package:studyzhouse_mobile/src/core/network/auth_paths.dart";
import "package:studyzhouse_mobile/src/features/auth/models/auth_user.dart";
import "package:studyzhouse_mobile/src/features/ops/data/ops_models.dart";

AuthUser _u(String role) => AuthUser(
  id: "u1",
  fullName: "Test",
  email: "t@example.test",
  role: role,
  status: "ACTIVE",
);

void main() {
  group("roles", () {
    test("STUDENT is not staff", () {
      final u = _u("STUDENT");
      expect(u.isAdmin, isFalse);
      expect(u.isSuperAdmin, isFalse);
      expect(u.canUseMobileApp, isTrue);
    });
    test("ADMIN is staff but not super admin", () {
      final u = _u("ADMIN");
      expect(u.isAdmin, isTrue);
      expect(u.isSuperAdmin, isFalse);
    });
    test("SUPER_ADMIN has both", () {
      final u = _u("SUPER_ADMIN");
      expect(u.isAdmin, isTrue);
      expect(u.isSuperAdmin, isTrue);
    });
    test("unknown roles cannot use the app", () {
      expect(_u("COURSE_OWNER").canUseMobileApp, isFalse);
    });
  });

  group("roleRedirect", () {
    test("anonymous /ops deep link goes to splash", () {
      expect(roleRedirect("/ops/student/abc", null), "/splash");
    });
    test("student cannot enter /ops", () {
      expect(roleRedirect("/ops", _u("STUDENT")), isNotNull);
      expect(roleRedirect("/ops/payments", _u("STUDENT")), isNot("/ops/payments"));
    });
    test("admin can enter /ops", () {
      expect(roleRedirect("/ops", _u("ADMIN")), isNull);
      expect(roleRedirect("/ops/student/x/progress/y", _u("SUPER_ADMIN")), isNull);
    });
    test("admin is kept out of student-only routes", () {
      expect(roleRedirect("/home", _u("ADMIN")), "/ops");
      expect(roleRedirect("/learn/abc", _u("SUPER_ADMIN")), "/ops");
    });
    test("student routes unchanged for students", () {
      expect(roleRedirect("/home", _u("STUDENT")), isNull);
      expect(roleRedirect("/my-courses", _u("STUDENT")), isNull);
    });
    test("auth routes are always reachable", () {
      expect(roleRedirect("/login", _u("ADMIN")), isNull);
      expect(roleRedirect("/splash", null), isNull);
    });
  });

  group("session clearing", () {
    test("403 on staff endpoint keeps session (permission, not auth)", () {
      expect(
        shouldClearSessionOnAuthError(
          "/super-admin/students/a/enrollments/b/progress-control",
          403,
        ),
        isFalse,
      );
      expect(shouldClearSessionOnAuthError("/admin/students", 403), isFalse);
    });
    test("401 on staff endpoint clears session", () {
      expect(shouldClearSessionOnAuthError("/admin/students", 401), isTrue);
    });
    test("403 on student endpoint still clears session", () {
      expect(shouldClearSessionOnAuthError("/student/courses", 403), isTrue);
    });
  });

  group("models", () {
    test("page meta", () {
      final m = PageMeta.fromJson({"page": 1, "pageSize": 20, "total": 45, "totalPages": 3});
      expect(m.hasMore, isTrue);
    });
    test("certificates paging inside data falls back to computed totalPages", () {
      final m = PageMeta.fromJson({"page": 2, "pageSize": 20, "total": 40});
      expect(m.totalPages, 2);
      expect(m.hasMore, isFalse);
    });
    test("student detail parses enrollments and available courses", () {
      final d = StudentDetail.fromJson({
        "student": {"id": "s", "fullName": "A", "email": "a@x", "status": "ACTIVE", "role": "STUDENT", "createdAt": "2026-01-01T00:00:00Z"},
        "enrollments": [
          {"id": "e", "status": "ACTIVE", "source": "MANUAL_ADMIN", "progressPercent": 40, "completedLessons": 2, "totalLessons": 5, "course": {"id": "c", "title": "Course"}},
          {"id": "e2", "status": "REVOKED", "source": "CLIQ_PAYMENT", "progressPercent": 0, "completedLessons": 0, "totalLessons": 5, "course": {"id": "c2", "title": "Old"}},
        ],
        "availableCourses": [{"id": "c3", "title": "New", "pricingType": "FREE"}],
      });
      expect(d.activeEnrollments.length, 1);
      expect(d.availableCourses.single.isFree, isTrue);
    });
    test("generated codes", () {
      final g = GeneratedCodes.fromJson({
        "course": {"id": "c", "title": "T"},
        "codes": [{"id": "1", "code": "ABCD-1234"}],
      });
      expect(g.codes, ["ABCD-1234"]);
    });
    test("underpaid warning", () {
      final p = PaymentRequestDetail.fromJson({
        "id": "p", "status": "PENDING", "paidAmount": "10.00", "currency": "JOD",
        "paymentReference": "R", "createdAt": "", "student": {"id": "s", "fullName": "A", "email": "a"},
        "course": {"title": "C", "status": "PUBLISHED", "coursePrice": "25.00"},
      });
      expect(p.isPending, isTrue);
      expect(p.isUnderpaid, isTrue);
    });
    test("progress control eligibility", () {
      final p = ProgressControl.fromJson({
        "student": {"fullName": "A"}, "course": {"title": "C"},
        "enrollment": {"finalAssessmentAccessOverrideReason": null},
        "progress": {"completedLessons": 1, "totalLessons": 3, "progressPercent": 33, "remainingLessons": 2},
        "finalAssessment": {"id": "f"},
        "finalEligibility": {"code": "locked_prerequisites", "overrideActive": false, "unmetPrerequisites": ["أكمل الدروس"]},
        "lessons": [{"id": "l", "title": "L1", "isRequired": true, "isCompleted": true, "adminCompleted": true}],
      });
      expect(p.hasFinalAssessment, isTrue);
      expect(p.unmetPrerequisites, ["أكمل الدروس"]);
      expect(p.lessons.single.adminCompleted, isTrue);
    });
  });
}
