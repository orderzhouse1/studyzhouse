import "package:flutter_riverpod/flutter_riverpod.dart";

import "data/ops_repository.dart";

/// Real pending payment-request count from `meta.total` — never invented.
final pendingPaymentsCountProvider = FutureProvider.autoDispose<int>(
  (ref) => ref.watch(opsRepositoryProvider).pendingPaymentCount(),
);
