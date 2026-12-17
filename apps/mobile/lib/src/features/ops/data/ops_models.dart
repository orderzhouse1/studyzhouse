/// Hand-written DTOs for the staff (ADMIN / SUPER_ADMIN) API.
/// Field names mirror apps/api responses exactly; parsing is defensive so an
/// extra/missing optional field never crashes the operations UI.
library;

String _s(Object? v) => v?.toString() ?? "";
String? _ns(Object? v) => v?.toString();
int _i(Object? v) => v is num ? v.toInt() : int.tryParse(_s(v)) ?? 0;
bool _b(Object? v) => v == true;
Map<String, dynamic> _m(Object? v) =>
    v is Map<String, dynamic> ? v : const <String, dynamic>{};
List<Map<String, dynamic>> _l(Object? v) =>
    v is List ? v.whereType<Map<String, dynamic>>().toList() : const [];

class PageMeta {
  const PageMeta({
    required this.page,
    required this.pageSize,
    required this.total,
    required this.totalPages,
  });

  final int page;
  final int pageSize;
  final int total;
  final int totalPages;

  bool get hasMore => page < totalPages;

  factory PageMeta.fromJson(Map<String, dynamic> j) {
    final page = _i(j["page"]);
    final pageSize = _i(j["pageSize"]);
    final total = _i(j["total"]);
    final tp = _i(j["totalPages"]);
    return PageMeta(
      page: page == 0 ? 1 : page,
      pageSize: pageSize,
      total: total,
      totalPages: tp == 0
          ? (pageSize > 0
                ? ((total + pageSize - 1) ~/ pageSize).clamp(1, 1 << 30)
                : 1)
          : tp,
    );
  }
}

class Paged<T> {
  const Paged(this.items, this.meta);
  final List<T> items;
  final PageMeta meta;
}

class StudentListItem {
  const StudentListItem({
    required this.id,
    required this.fullName,
    required this.email,
    required this.status,
    required this.enrollmentsCount,
    required this.averageProgressPercent,
  });

  final String id;
  final String fullName;
  final String email;
  final String status;
  final int enrollmentsCount;
  final int averageProgressPercent;

  factory StudentListItem.fromJson(Map<String, dynamic> j) => StudentListItem(
    id: _s(j["id"]),
    fullName: _s(j["fullName"]),
    email: _s(j["email"]),
    status: _s(j["status"]),
    enrollmentsCount: _i(j["enrollmentsCount"]),
    averageProgressPercent: _i(j["averageProgressPercent"]),
  );
}

class CourseRef {
  const CourseRef({
    required this.id,
    required this.title,
    this.slug,
    this.pricingType,
    this.thumbnailUrl,
  });

  final String id;
  final String title;
  final String? slug;
  final String? pricingType;
  final String? thumbnailUrl;

  bool get isFree => pricingType == "FREE";

  factory CourseRef.fromJson(Map<String, dynamic> j) => CourseRef(
    id: _s(j["id"]),
    title: _s(j["title"]),
    slug: _ns(j["slug"]),
    pricingType: _ns(j["pricingType"]),
    thumbnailUrl: _ns(j["thumbnailUrl"]),
  );
}

class StudentEnrollment {
  const StudentEnrollment({
    required this.id,
    required this.status,
    required this.source,
    required this.progressPercent,
    required this.completedLessons,
    required this.totalLessons,
    required this.course,
    this.lastActivityAt,
    this.completedAt,
  });

  final String id;
  final String status;
  final String source;
  final int progressPercent;
  final int completedLessons;
  final int totalLessons;
  final CourseRef course;
  final String? lastActivityAt;
  final String? completedAt;

  bool get isActive => status == "ACTIVE";

  factory StudentEnrollment.fromJson(Map<String, dynamic> j) =>
      StudentEnrollment(
        id: _s(j["id"]),
        status: _s(j["status"]),
        source: _s(j["source"]),
        progressPercent: _i(j["progressPercent"]),
        completedLessons: _i(j["completedLessons"]),
        totalLessons: _i(j["totalLessons"]),
        course: CourseRef.fromJson(_m(j["course"])),
        lastActivityAt: _ns(j["lastActivityAt"]),
        completedAt: _ns(j["completedAt"]),
      );
}

class StudentDetail {
  const StudentDetail({
    required this.id,
    required this.fullName,
    required this.email,
    required this.status,
    required this.role,
    required this.createdAt,
    required this.enrollments,
    required this.availableCourses,
    this.lastLoginAt,
  });

  final String id;
  final String fullName;
  final String email;
  final String status;
  final String role;
  final String createdAt;
  final String? lastLoginAt;
  final List<StudentEnrollment> enrollments;
  final List<CourseRef> availableCourses;

  List<StudentEnrollment> get activeEnrollments =>
      enrollments.where((e) => e.isActive).toList();

  factory StudentDetail.fromJson(Map<String, dynamic> data) {
    final s = _m(data["student"]);
    return StudentDetail(
      id: _s(s["id"]),
      fullName: _s(s["fullName"]),
      email: _s(s["email"]),
      status: _s(s["status"]),
      role: _s(s["role"]),
      createdAt: _s(s["createdAt"]),
      lastLoginAt: _ns(s["lastLoginAt"]),
      enrollments: _l(
        data["enrollments"],
      ).map(StudentEnrollment.fromJson).toList(),
      availableCourses: _l(
        data["availableCourses"],
      ).map(CourseRef.fromJson).toList(),
    );
  }
}

class GeneratedCodes {
  const GeneratedCodes({required this.course, required this.codes});
  final CourseRef course;
  final List<String> codes;

  factory GeneratedCodes.fromJson(Map<String, dynamic> data) => GeneratedCodes(
    course: CourseRef.fromJson(_m(data["course"])),
    codes: _l(
      data["codes"],
    ).map((c) => _s(c["code"])).where((c) => c.isNotEmpty).toList(),
  );
}

class PaymentRequestItem {
  const PaymentRequestItem({
    required this.id,
    required this.studentName,
    required this.studentEmail,
    required this.courseTitle,
    required this.paidAmount,
    required this.coursePrice,
    required this.currency,
    required this.paymentReference,
    required this.status,
    required this.createdAt,
  });

  final String id;
  final String studentName;
  final String studentEmail;
  final String courseTitle;
  final String paidAmount;
  final String? coursePrice;
  final String currency;
  final String paymentReference;
  final String status;
  final String createdAt;

  factory PaymentRequestItem.fromJson(Map<String, dynamic> j) {
    final st = _m(j["student"]);
    final c = _m(j["course"]);
    return PaymentRequestItem(
      id: _s(j["id"]),
      studentName: _s(st["fullName"]),
      studentEmail: _s(st["email"]),
      courseTitle: _s(c["title"]),
      paidAmount: _s(j["paidAmount"]),
      coursePrice: _ns(j["coursePrice"]),
      currency: _s(j["currency"]),
      paymentReference: _s(j["paymentReference"]),
      status: _s(j["status"]),
      createdAt: _s(j["createdAt"]),
    );
  }
}

class PaymentRequestDetail {
  const PaymentRequestDetail({
    required this.id,
    required this.status,
    required this.paidAmount,
    required this.currency,
    required this.paymentReference,
    required this.createdAt,
    required this.studentId,
    required this.studentName,
    required this.studentEmail,
    required this.courseTitle,
    required this.courseStatus,
    this.coursePrice,
    this.payerName,
    this.payerPhone,
    this.note,
    this.rejectionReason,
    this.reviewedAt,
    this.reviewedByName,
    this.hasReceipt,
  });

  final String id;
  final String status;
  final String paidAmount;
  final String currency;
  final String paymentReference;
  final String createdAt;
  final String studentId;
  final String studentName;
  final String studentEmail;
  final String courseTitle;
  final String courseStatus;
  final String? coursePrice;
  final String? payerName;
  final String? payerPhone;
  final String? note;
  final String? rejectionReason;
  final String? reviewedAt;
  final String? reviewedByName;

  /// Null when the server predates the receipt endpoint.
  final bool? hasReceipt;

  bool get isPending => status == "PENDING";

  /// True when the paid amount is lower than the course price — shown as a
  /// warning only; the server remains the authority on approval.
  bool get isUnderpaid {
    final paid = double.tryParse(paidAmount);
    final price = double.tryParse(coursePrice ?? "");
    if (paid == null || price == null) return false;
    return paid + 0.0001 < price;
  }

  factory PaymentRequestDetail.fromJson(Map<String, dynamic> j) {
    final st = _m(j["student"]);
    final c = _m(j["course"]);
    final rb = j["reviewedBy"];
    return PaymentRequestDetail(
      id: _s(j["id"]),
      status: _s(j["status"]),
      paidAmount: _s(j["paidAmount"]),
      currency: _s(j["currency"]),
      paymentReference: _s(j["paymentReference"]),
      createdAt: _s(j["createdAt"]),
      studentId: _s(st["id"]),
      studentName: _s(st["fullName"]),
      studentEmail: _s(st["email"]),
      courseTitle: _s(c["title"]),
      courseStatus: _s(c["status"]),
      coursePrice: _ns(c["coursePrice"]),
      payerName: _ns(j["payerName"]),
      payerPhone: _ns(j["payerPhone"]),
      note: _ns(j["note"]),
      rejectionReason: _ns(j["rejectionReason"]),
      reviewedAt: _ns(j["reviewedAt"]),
      reviewedByName: rb is Map<String, dynamic> ? _ns(rb["fullName"]) : null,
      hasReceipt: j["hasReceipt"] as bool?,
    );
  }
}

class ProgressLesson {
  const ProgressLesson({
    required this.id,
    required this.title,
    required this.isRequired,
    required this.isCompleted,
    required this.adminCompleted,
    this.sectionTitle,
  });

  final String id;
  final String title;
  final bool isRequired;
  final bool isCompleted;
  final bool adminCompleted;
  final String? sectionTitle;

  factory ProgressLesson.fromJson(Map<String, dynamic> j) => ProgressLesson(
    id: _s(j["id"]),
    title: _s(j["title"]),
    isRequired: _b(j["isRequired"]),
    isCompleted: _b(j["isCompleted"]),
    adminCompleted: _b(j["adminCompleted"]),
    sectionTitle: _ns(j["sectionTitle"]),
  );
}

class ProgressControl {
  const ProgressControl({
    required this.studentName,
    required this.courseTitle,
    required this.completedLessons,
    required this.totalLessons,
    required this.progressPercent,
    required this.remainingLessons,
    required this.hasFinalAssessment,
    required this.eligibilityCode,
    required this.eligibilityReason,
    required this.overrideActive,
    required this.unmetPrerequisites,
    required this.lessons,
    this.overrideReason,
  });

  final String studentName;
  final String courseTitle;
  final int completedLessons;
  final int totalLessons;
  final int progressPercent;
  final int remainingLessons;
  final bool hasFinalAssessment;
  final String eligibilityCode;
  final String? eligibilityReason;
  final bool overrideActive;
  final String? overrideReason;
  final List<String> unmetPrerequisites;
  final List<ProgressLesson> lessons;

  factory ProgressControl.fromJson(Map<String, dynamic> d) {
    final p = _m(d["progress"]);
    final e = _m(d["finalEligibility"]);
    final en = _m(d["enrollment"]);
    return ProgressControl(
      studentName: _s(_m(d["student"])["fullName"]),
      courseTitle: _s(_m(d["course"])["title"]),
      completedLessons: _i(p["completedLessons"]),
      totalLessons: _i(p["totalLessons"]),
      progressPercent: _i(p["progressPercent"]),
      remainingLessons: _i(p["remainingLessons"]),
      hasFinalAssessment: d["finalAssessment"] is Map,
      eligibilityCode: _s(e["code"]),
      eligibilityReason: _ns(e["reason"]),
      overrideActive: _b(e["overrideActive"]),
      overrideReason: _ns(en["finalAssessmentAccessOverrideReason"]),
      unmetPrerequisites: e["unmetPrerequisites"] is List
          ? (e["unmetPrerequisites"] as List).map(_s).toList()
          : const [],
      lessons: _l(d["lessons"]).map(ProgressLesson.fromJson).toList(),
    );
  }
}

class CertificateItem {
  const CertificateItem({
    required this.id,
    required this.certificateNumber,
    required this.verificationCode,
    required this.courseTitle,
    required this.studentName,
    required this.status,
    required this.issuedAt,
    this.finalScore,
    this.revokedReason,
  });

  final String id;
  final String certificateNumber;
  final String verificationCode;
  final String courseTitle;
  final String studentName;
  final String status;
  final String issuedAt;
  final int? finalScore;
  final String? revokedReason;

  bool get isActive => status == "ACTIVE";

  factory CertificateItem.fromJson(Map<String, dynamic> j) => CertificateItem(
    id: _s(j["id"]),
    certificateNumber: _s(j["certificateNumber"]),
    verificationCode: _s(j["verificationCode"]),
    courseTitle: _s(j["courseTitle"]),
    studentName: _s(j["studentName"]),
    status: _s(j["status"]),
    issuedAt: _s(j["issuedAt"]),
    finalScore: j["finalScore"] is num
        ? (j["finalScore"] as num).toInt()
        : null,
    revokedReason: _ns(j["revokedReason"]),
  );
}

class CertificateVerification {
  const CertificateVerification({
    required this.valid,
    this.status,
    this.studentName,
    this.courseTitle,
    this.issuedAt,
    this.revokedAt,
    this.certificateNumber,
    this.message,
  });

  final bool valid;
  final String? status;
  final String? studentName;
  final String? courseTitle;
  final String? issuedAt;
  final String? revokedAt;
  final String? certificateNumber;
  final String? message;

  factory CertificateVerification.fromJson(Map<String, dynamic> j) =>
      CertificateVerification(
        valid: _b(j["valid"]),
        status: _ns(j["status"]),
        studentName: _ns(j["studentName"]),
        courseTitle: _ns(j["courseTitle"]),
        issuedAt: _ns(j["issuedAt"]),
        revokedAt: _ns(j["revokedAt"]),
        certificateNumber: _ns(j["certificateNumber"]),
        message: _ns(j["message"]),
      );
}

/// Arabic labels for server enums.
String userStatusLabel(String s) => switch (s) {
  "ACTIVE" => "نشط",
  "SUSPENDED" => "موقوف",
  "PENDING" => "بانتظار التفعيل",
  "DELETED" => "محذوف",
  _ => s,
};

String enrollmentSourceLabel(String s) => switch (s) {
  "MANUAL_ADMIN" => "تسجيل إداري",
  "CLIQ_PAYMENT" => "دفع CliQ",
  "ACTIVATION_CODE" => "كود تفعيل",
  "APPLE_IAP" => "شراء Apple",
  "FREE" => "مجاني",
  "MANUAL" => "يدوي",
  "PAYMENT" => "دفع",
  _ => s,
};

String paymentStatusLabel(String s) => switch (s) {
  "PENDING" => "قيد المراجعة",
  "APPROVED" => "مقبول",
  "REJECTED" => "مرفوض",
  _ => s,
};
