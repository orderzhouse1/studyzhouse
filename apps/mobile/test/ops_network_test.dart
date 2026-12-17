import "dart:async";
import "dart:convert";
import "dart:io";

import "package:dio/dio.dart";
import "package:flutter_test/flutter_test.dart";
import "package:studyzhouse_mobile/src/core/network/api_client.dart";
import "package:studyzhouse_mobile/src/core/network/api_exception.dart";
import "package:studyzhouse_mobile/src/core/network/unauthorized_interceptor.dart";
import "package:studyzhouse_mobile/src/features/ops/data/ops_models.dart";
import "package:studyzhouse_mobile/src/features/ops/data/ops_repository.dart";

/// Runs the real Dio client against a local socket server.
void main() {
  late HttpServer server;
  late OpsRepository repo;
  late int hits;
  late int sessionCleared;
  late Future<void> Function(HttpRequest) handler;

  Future<void> json(HttpRequest r, int status, Object body) async {
    r.response.statusCode = status;
    r.response.headers.contentType = ContentType.json;
    r.response.write(jsonEncode(body));
    await r.response.close();
  }

  Future<void> drop(HttpRequest r) async {
    await r.drain<void>();
    (await r.response.detachSocket(writeHeaders: false)).destroy();
  }

  setUp(() async {
    hits = 0;
    sessionCleared = 0;
    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    server.listen((r) {
      hits++;
      unawaited(handler(r));
    });
    final dio = Dio(
      BaseOptions(
        baseUrl: "http://127.0.0.1:${server.port}",
        receiveTimeout: const Duration(milliseconds: 300),
      ),
    );
    dio.interceptors.add(
      UnauthorizedInterceptor(onUnauthorized: () async => sessionCleared++),
    );
    repo = OpsRepository(ApiClient(dio));
  });

  tearDown(() => server.close(force: true));

  final unknownOutcome = throwsA(
    isA<ApiException>().having(
      (e) => e.code,
      "code",
      OpsRepository.outcomeUnknown,
    ),
  );

  test("approve: timeout is reported as unknown and sent once", () async {
    handler = (r) async => r.drain<void>(); // accepted, never answered
    await expectLater(repo.approvePaymentRequest("p1"), unknownOutcome);
    await Future<void>.delayed(const Duration(milliseconds: 300));
    expect(hits, 1);
  });

  test("reject/enroll/code: dropped connection is sent once each", () async {
    handler = drop;
    await expectLater(repo.rejectPaymentRequest("p1", "سبب"), unknownOutcome);
    await expectLater(repo.enrollStudent("s1", "c1"), unknownOutcome);
    await expectLater(
      repo.createActivationCode(courseId: "c1", usageLimit: 1),
      unknownOutcome,
    );
    expect(hits, 3);
  });

  test("manual retry after a lost response surfaces INVALID_STATUS", () async {
    var applied = 0;
    handler = (r) async {
      if (applied == 0) {
        applied++;
        return drop(r); // server applied it, response lost
      }
      await json(r, 400, {
        "success": false,
        "error": {"code": "INVALID_STATUS", "message": "تمت معالجته"},
      });
    };
    await expectLater(repo.approvePaymentRequest("p1"), unknownOutcome);
    await expectLater(
      repo.approvePaymentRequest("p1"),
      throwsA(
        isA<ApiException>().having((e) => e.code, "code", "INVALID_STATUS"),
      ),
    );
    expect(applied, 1);
  });

  test("reads recover after an interruption", () async {
    handler = (r) async {
      if (hits == 1) return drop(r);
      await json(r, 200, {
        "success": true,
        "data": {"items": <Object>[]},
        "meta": {"page": 1, "pageSize": 1, "total": 7, "totalPages": 7},
      });
    };
    await expectLater(
      repo.pendingPaymentCount(),
      throwsA(isA<ApiException>().having((e) => e.code, "code", isNull)),
    );
    expect(await repo.pendingPaymentCount(), 7);
  });

  test("expired session (401) clears the session", () async {
    handler = (r) => json(r, 401, {
      "success": false,
      "error": {"code": "UNAUTHORIZED", "message": "انتهت الجلسة"},
    });
    await expectLater(repo.listStudents(), throwsA(isA<ApiException>()));
    expect(sessionCleared, 1);
  });

  test("demoted admin (403) sees an error, not a success", () async {
    handler = (r) => json(r, 403, {
      "success": false,
      "error": {"code": "FORBIDDEN", "message": "ليس لديك صلاحية"},
    });
    await expectLater(
      repo.approvePaymentRequest("p1"),
      throwsA(isA<ApiException>().having((e) => e.statusCode, "status", 403)),
    );
  });

  test("receipt bytes are returned; missing receipt is an error", () async {
    handler = (r) async {
      if (hits == 1) {
        r.response.headers.contentType = ContentType("image", "png");
        r.response.add([1, 2, 3]);
        await r.response.close();
      } else {
        await json(r, 404, {
          "success": false,
          "error": {"code": "NOT_FOUND", "message": "لا توجد صورة"},
        });
      }
    };
    expect(await repo.getPaymentReceipt("p1"), [1, 2, 3]);
    await expectLater(
      repo.getPaymentReceipt("p1"),
      throwsA(isA<ApiException>()),
    );
  });

  test("hasReceipt is null on servers without the endpoint", () {
    expect(PaymentRequestDetail.fromJson(const {}).hasReceipt, isNull);
    expect(
      PaymentRequestDetail.fromJson(const {"hasReceipt": true}).hasReceipt,
      isTrue,
    );
  });
}
