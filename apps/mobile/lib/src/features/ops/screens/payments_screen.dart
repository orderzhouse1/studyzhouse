import "dart:typed_data";

import "package:flutter/material.dart";
import "package:flutter_riverpod/flutter_riverpod.dart";
import "package:go_router/go_router.dart";

import "../../../core/network/api_exception.dart";
import "../../../core/theme/app_colors.dart";
import "../../../core/widgets/error_state.dart";
import "../data/ops_models.dart";
import "../data/ops_repository.dart";
import "../ops_providers.dart";
import "../widgets/ops_paged_list.dart";
import "../widgets/ops_widgets.dart";

class PaymentsScreen extends ConsumerStatefulWidget {
  const PaymentsScreen({super.key});

  @override
  ConsumerState<PaymentsScreen> createState() => _PaymentsScreenState();
}

class _PaymentsScreenState extends ConsumerState<PaymentsScreen> {
  final _listKey = GlobalKey<OpsPagedListState<PaymentRequestItem>>();
  String _status = "PENDING";

  @override
  Widget build(BuildContext context) {
    final repo = ref.watch(opsRepositoryProvider);
    return Scaffold(
      backgroundColor: AppColors.canvas,
      appBar: AppBar(title: const Text("طلبات الدفع")),
      body: OpsPagedList<PaymentRequestItem>(
        key: _listKey,
        fetch: (page) => repo.listPaymentRequests(status: _status, page: page),
        emptyTitle: _status == "PENDING"
            ? "لا توجد طلبات بانتظار المراجعة"
            : "لا توجد طلبات",
        emptyIcon: Icons.task_alt_rounded,
        header: Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
          child: SegmentedButton<String>(
            segments: const [
              ButtonSegment(value: "PENDING", label: Text("قيد المراجعة")),
              ButtonSegment(value: "APPROVED", label: Text("مقبولة")),
              ButtonSegment(value: "REJECTED", label: Text("مرفوضة")),
            ],
            selected: {_status},
            onSelectionChanged: (s) {
              setState(() => _status = s.first);
              _listKey.currentState?.reload();
            },
          ),
        ),
        itemBuilder: (context, p) => OpsCard(
          onTap: () async {
            final changed = await context.push<bool>("/ops/payment/${p.id}");
            if (changed == true) {
              _listKey.currentState?.reload();
              ref.invalidate(pendingPaymentsCountProvider);
            }
          },
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      p.studentName,
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                  ),
                  StatusPill.payment(p.status, paymentStatusLabel(p.status)),
                ],
              ),
              const SizedBox(height: 4),
              Text(p.courseTitle),
              const SizedBox(height: 6),
              Row(
                children: [
                  Text(
                    "${p.paidAmount} ${p.currency}",
                    style: const TextStyle(
                      fontWeight: FontWeight.w800,
                      color: AppColors.primary,
                    ),
                  ),
                  if (p.coursePrice != null)
                    Text(
                      "  /  السعر ${p.coursePrice}",
                      style: const TextStyle(color: AppColors.textSecondary),
                    ),
                  const Spacer(),
                  Text(
                    opsDate(p.createdAt),
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.textSecondary,
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

final paymentDetailProvider = FutureProvider.autoDispose
    .family<PaymentRequestDetail, String>(
      (ref, id) => ref.watch(opsRepositoryProvider).getPaymentRequest(id),
    );

class PaymentDetailScreen extends ConsumerStatefulWidget {
  const PaymentDetailScreen({required this.id, super.key});

  final String id;

  @override
  ConsumerState<PaymentDetailScreen> createState() =>
      _PaymentDetailScreenState();
}

class _PaymentDetailScreenState extends ConsumerState<PaymentDetailScreen> {
  bool _busy = false;
  bool _changed = false;

  Future<void> _approve(PaymentRequestDetail d) async {
    final ok = await confirmOpsAction(
      context,
      title: "قبول طلب الدفع",
      message: [
        "تأكد من وصول مبلغ ${d.paidAmount} ${d.currency} فعلياً عبر CliQ "
            "برقم العملية «${d.paymentReference}» قبل القبول.",
        if (d.isUnderpaid)
          "⚠️ المبلغ المدفوع أقل من سعر الكورس (${d.coursePrice}).",
        "سيُفعَّل كورس «${d.courseTitle}» للطالب.",
      ].join("\n\n"),
      confirmLabel: "قبول وتفعيل",
    );
    if (!ok) return;
    await _act(
      () => ref.read(opsRepositoryProvider).approvePaymentRequest(d.id),
      "تم قبول الطلب وتفعيل الكورس.",
    );
  }

  Future<void> _reject(PaymentRequestDetail d) async {
    final reason = await askOpsReason(
      context,
      title: "رفض طلب الدفع",
      message: "سيظهر السبب للطالب.",
      confirmLabel: "رفض الطلب",
      minLength: 3,
      destructive: true,
    );
    if (reason == null) return;
    await _act(
      () => ref.read(opsRepositoryProvider).rejectPaymentRequest(d.id, reason),
      "تم رفض الطلب.",
    );
  }

  Future<void> _act(Future<void> Function() fn, String ok) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await fn();
      _changed = true;
      if (mounted) showOpsSnack(context, ok);
    } catch (e) {
      // e.g. INVALID_STATUS when another admin already processed it.
      if (mounted) showOpsSnack(context, e.toString(), error: true);
    } finally {
      ref.invalidate(paymentDetailProvider(widget.id));
      ref.invalidate(pendingPaymentsCountProvider);
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final async = ref.watch(paymentDetailProvider(widget.id));
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) Navigator.of(context).pop(_changed);
      },
      child: Scaffold(
        backgroundColor: AppColors.canvas,
        appBar: AppBar(title: const Text("تفاصيل طلب الدفع")),
        body: async.when(
          loading: () => const OpsListSkeleton(count: 3),
          error: (e, _) => ErrorState(
            message: e.toString(),
            onRetry: () => ref.invalidate(paymentDetailProvider(widget.id)),
          ),
          data: (d) => ListView(
            padding: const EdgeInsets.all(16),
            children: [
              OpsCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            "${d.paidAmount} ${d.currency}",
                            style: const TextStyle(
                              fontSize: 24,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                        StatusPill.payment(
                          d.status,
                          paymentStatusLabel(d.status),
                        ),
                      ],
                    ),
                    if (d.isUnderpaid)
                      const Padding(
                        padding: EdgeInsets.only(top: 6),
                        child: Text(
                          "المبلغ المدفوع أقل من سعر الكورس",
                          style: TextStyle(
                            color: opsWarning,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    const Divider(height: 24),
                    OpsInfoRow("المرجع", d.id),
                    OpsInfoRow("رقم العملية", d.paymentReference),
                    OpsInfoRow("طريقة الدفع", "CliQ"),
                    OpsInfoRow("الطالب", "${d.studentName}\n${d.studentEmail}"),
                    OpsInfoRow("الكورس", d.courseTitle),
                    OpsInfoRow("سعر الكورس", d.coursePrice ?? "—"),
                    OpsInfoRow("اسم المحوِّل", d.payerName ?? ""),
                    OpsInfoRow("هاتف المحوِّل", d.payerPhone ?? ""),
                    OpsInfoRow("ملاحظة الطالب", d.note ?? ""),
                    OpsInfoRow("تاريخ الإرسال", opsDate(d.createdAt)),
                    if (d.reviewedAt != null)
                      OpsInfoRow(
                        "المراجعة",
                        "${d.reviewedByName ?? ""} · ${opsDate(d.reviewedAt)}",
                      ),
                    if (d.rejectionReason != null)
                      OpsInfoRow("سبب الرفض", d.rejectionReason!),
                  ],
                ),
              ),
              const SizedBox(height: 10),
              _ReceiptSection(detail: d),
              if (d.isPending) ...[
                const SizedBox(height: 20),
                FilledButton.icon(
                  style: FilledButton.styleFrom(
                    minimumSize: const Size.fromHeight(52),
                    backgroundColor: opsSuccess,
                  ),
                  onPressed: _busy ? null : () => _approve(d),
                  icon: _busy
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: Colors.white,
                          ),
                        )
                      : const Icon(Icons.check_rounded),
                  label: const Text("قبول وتفعيل الكورس"),
                ),
                const SizedBox(height: 10),
                OutlinedButton.icon(
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size.fromHeight(52),
                    foregroundColor: AppColors.error,
                  ),
                  onPressed: _busy ? null : () => _reject(d),
                  icon: const Icon(Icons.close_rounded),
                  label: const Text("رفض مع ذكر السبب"),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

final _receiptProvider = FutureProvider.autoDispose.family<Uint8List, String>(
  (ref, id) => ref.watch(opsRepositoryProvider).getPaymentReceipt(id),
);

class _ReceiptSection extends ConsumerWidget {
  const _ReceiptSection({required this.detail});

  final PaymentRequestDetail detail;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (detail.hasReceipt != true) {
      return Text(
        detail.hasReceipt == null
            ? "عرض صورة الإيصال غير متاح حالياً. تحقّق من وصول المبلغ في حساب CliQ قبل القبول."
            : "لم يرفق الطالب صورة إيصال. تحقّق من رقم العملية في حساب CliQ قبل القبول.",
        style: const TextStyle(fontSize: 12, color: AppColors.textSecondary),
      );
    }
    return OpsCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text(
            "صورة الإيصال",
            style: TextStyle(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 10),
          ref
              .watch(_receiptProvider(detail.id))
              .when(
                loading: () => const SizedBox(
                  height: 160,
                  child: Center(child: CircularProgressIndicator()),
                ),
                error: (e, _) => e is ApiException && e.statusCode == 404
                    ? const Text(
                        "ملف الإيصال لم يعد موجوداً على الخادم. تحقّق من وصول المبلغ في حساب CliQ قبل القبول.",
                        style: TextStyle(fontSize: 12, color: opsWarning),
                      )
                    : TextButton.icon(
                        onPressed: () =>
                            ref.invalidate(_receiptProvider(detail.id)),
                        icon: const Icon(Icons.refresh_rounded),
                        label: const Text(
                          "تعذّر تحميل الإيصال — إعادة المحاولة",
                        ),
                      ),
                data: (bytes) => ClipRRect(
                  borderRadius: BorderRadius.circular(12),
                  child: SizedBox(
                    height: 320,
                    child: InteractiveViewer(
                      maxScale: 5,
                      child: Image.memory(
                        bytes,
                        fit: BoxFit.contain,
                        semanticLabel: "صورة إيصال الدفع",
                        errorBuilder: (_, _, _) =>
                            const Center(child: Text("تعذّر عرض الصورة.")),
                      ),
                    ),
                  ),
                ),
              ),
        ],
      ),
    );
  }
}
