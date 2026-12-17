import "dart:typed_data";

import "package:dio/dio.dart";
import "package:flutter_riverpod/flutter_riverpod.dart";

import "../../../core/network/api_client.dart";
import "../../../core/network/api_exception.dart";
import "../../../core/utils/api_error_message.dart";
import "ops_models.dart";

/// Thin client over the EXISTING staff API. No business rules live here —
/// every authorization, idempotency and audit decision is made server-side.
class OpsRepository {
  OpsRepository(this._client);

  final ApiClient _client;

  static const pageSize = 20;
  static const outcomeUnknown = "OUTCOME_UNKNOWN";
  static const outcomeUnknownMessage =
      "انقطع الاتصال قبل تأكيد النتيجة، وقد تكون العملية نُفِّذت. "
      "راجع الحالة الحالية قبل إعادة المحاولة.";

  Future<T> _run<T>(Future<T> Function() body) async {
    try {
      return await body();
    } on DioException catch (e) {
      throw apiExceptionFromDio(e);
    }
  }

  /// For writes: if the connection drops after the request may have left the
  /// device, the server may have applied it. Never retried automatically.
  Future<T> _write<T>(Future<T> Function() body) async {
    try {
      return await body();
    } on DioException catch (e) {
      if (e.response == null && e.type != DioExceptionType.connectionTimeout) {
        throw ApiException(
          message: outcomeUnknownMessage,
          code: outcomeUnknown,
        );
      }
      throw apiExceptionFromDio(e);
    }
  }

  Map<String, dynamic> _data(Response<Map<String, dynamic>> r) {
    final body = r.data;
    if (body == null || body["success"] != true) {
      throw ApiException(message: "استجابة غير صالحة من الخادم.");
    }
    final d = body["data"];
    return d is Map<String, dynamic> ? d : <String, dynamic>{};
  }

  PageMeta _meta(Response<Map<String, dynamic>> r, Map<String, dynamic> d) {
    final m = r.data?["meta"];
    if (m is Map<String, dynamic>) return PageMeta.fromJson(m);
    return PageMeta.fromJson(d); // certificates put paging inside data
  }

  List<Map<String, dynamic>> _items(Map<String, dynamic> d) =>
      (d["items"] as List? ?? const [])
          .whereType<Map<String, dynamic>>()
          .toList();

  // ---------------- Students ----------------

  Future<Paged<StudentListItem>> listStudents({
    String? search,
    String? status,
    int page = 1,
  }) => _run(() async {
    final r = await _client.get<Map<String, dynamic>>(
      "/admin/students",
      queryParameters: {
        "page": page,
        "pageSize": pageSize,
        if (search != null && search.trim().isNotEmpty) "search": search.trim(),
        "status": ?status,
      },
    );
    final d = _data(r);
    return Paged(_items(d).map(StudentListItem.fromJson).toList(), _meta(r, d));
  });

  Future<StudentDetail> getStudent(String id) => _run(() async {
    final r = await _client.get<Map<String, dynamic>>("/admin/students/$id");
    return StudentDetail.fromJson(_data(r));
  });

  Future<void> enrollStudent(String studentId, String courseId) =>
      _write(() async {
        await _client.post<Map<String, dynamic>>(
          "/admin/students/$studentId/enrollments",
          data: {"courseId": courseId},
        );
      });

  Future<void> setStudentStatus(String studentId, String status) =>
      _write(() async {
        await _client.patch<Map<String, dynamic>>(
          "/admin/students/$studentId",
          data: {"status": status},
        );
      });

  // ---------------- Courses ----------------

  Future<List<CourseRef>> listPublishedCourses({String? search}) =>
      _run(() async {
        final r = await _client.get<Map<String, dynamic>>(
          "/admin/courses",
          queryParameters: {
            "status": "PUBLISHED",
            "pageSize": 100,
            if (search != null && search.trim().isNotEmpty)
              "search": search.trim(),
          },
        );
        return _items(_data(r)).map(CourseRef.fromJson).toList();
      });

  // ---------------- Activation codes ----------------

  Future<GeneratedCodes> createActivationCode({
    required String courseId,
    required int usageLimit,
    DateTime? expiresAt,
    String? note,
  }) => _write(() async {
    final r = await _client.post<Map<String, dynamic>>(
      "/admin/activation-codes",
      data: {
        "courseId": courseId,
        "usageLimit": usageLimit,
        "count": 1,
        if (expiresAt != null) "expiresAt": expiresAt.toUtc().toIso8601String(),
        if (note != null && note.trim().isNotEmpty) "note": note.trim(),
      },
    );
    return GeneratedCodes.fromJson(_data(r));
  });

  // ---------------- Payment requests ----------------

  Future<Paged<PaymentRequestItem>> listPaymentRequests({
    String status = "PENDING",
    String? search,
    int page = 1,
  }) => _run(() async {
    final r = await _client.get<Map<String, dynamic>>(
      "/admin/payment-requests",
      queryParameters: {
        "status": status,
        "page": page,
        "pageSize": pageSize,
        if (search != null && search.trim().isNotEmpty) "search": search.trim(),
      },
    );
    final d = _data(r);
    return Paged(
      _items(d).map(PaymentRequestItem.fromJson).toList(),
      _meta(r, d),
    );
  });

  Future<int> pendingPaymentCount() => _run(() async {
    final r = await _client.get<Map<String, dynamic>>(
      "/admin/payment-requests",
      queryParameters: {"status": "PENDING", "page": 1, "pageSize": 1},
    );
    return _meta(r, _data(r)).total;
  });

  Future<PaymentRequestDetail> getPaymentRequest(String id) => _run(() async {
    final r = await _client.get<Map<String, dynamic>>(
      "/admin/payment-requests/$id",
    );
    return PaymentRequestDetail.fromJson(_data(r));
  });

  /// Receipt bytes over the authenticated channel; kept in memory only.
  Future<Uint8List> getPaymentReceipt(String id) => _run(() async {
    final r = await _client.dio.get<List<int>>(
      "/admin/payment-requests/$id/receipt",
      options: Options(responseType: ResponseType.bytes),
    );
    return Uint8List.fromList(r.data ?? const []);
  });

  Future<void> approvePaymentRequest(String id) => _write(() async {
    await _client.post<Map<String, dynamic>>(
      "/admin/payment-requests/$id/approve",
      data: <String, dynamic>{},
    );
  });

  Future<void> rejectPaymentRequest(String id, String reason) =>
      _write(() async {
        await _client.post<Map<String, dynamic>>(
          "/admin/payment-requests/$id/reject",
          data: {"rejectionReason": reason.trim()},
        );
      });

  // ---------------- Progress control (SUPER_ADMIN only on server) ----------

  String _progressBase(String studentId, String enrollmentId) =>
      "/super-admin/students/$studentId/enrollments/$enrollmentId";

  Future<ProgressControl> getProgressControl(
    String studentId,
    String enrollmentId,
  ) => _run(() async {
    final r = await _client.get<Map<String, dynamic>>(
      "${_progressBase(studentId, enrollmentId)}/progress-control",
    );
    return ProgressControl.fromJson(_data(r));
  });

  Future<void> progressAction(
    String studentId,
    String enrollmentId,
    String action,
    String reason,
  ) => _write(() async {
    await _client.post<Map<String, dynamic>>(
      "${_progressBase(studentId, enrollmentId)}/$action",
      data: {"reason": reason.trim()},
    );
  });

  // ---------------- Certificates ----------------

  Future<Paged<CertificateItem>> listCertificates({
    String? studentId,
    String? status,
    int page = 1,
  }) => _run(() async {
    final r = await _client.get<Map<String, dynamic>>(
      "/admin/certificates",
      queryParameters: {
        "page": page,
        "pageSize": pageSize,
        "studentId": ?studentId,
        "status": ?status,
      },
    );
    final d = _data(r);
    return Paged(_items(d).map(CertificateItem.fromJson).toList(), _meta(r, d));
  });

  Future<CertificateVerification> verifyCertificate(String code) =>
      _run(() async {
        final r = await _client.get<Map<String, dynamic>>(
          "/public/certificates/verify/${Uri.encodeComponent(code.trim())}",
        );
        return CertificateVerification.fromJson(_data(r));
      });
}

final opsRepositoryProvider = Provider<OpsRepository>(
  (ref) => OpsRepository(ref.watch(apiClientProvider)),
);
