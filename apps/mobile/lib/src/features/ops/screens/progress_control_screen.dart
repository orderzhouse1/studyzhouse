import "package:flutter/material.dart";
import "package:flutter_riverpod/flutter_riverpod.dart";

import "../../../core/theme/app_colors.dart";
import "../../../core/widgets/error_state.dart";
import "../data/ops_models.dart";
import "../data/ops_repository.dart";
import "../widgets/ops_widgets.dart";
import "student_detail_screen.dart";

typedef _Key = ({String studentId, String enrollmentId});

final _progressProvider = FutureProvider.autoDispose
    .family<ProgressControl, _Key>(
      (ref, k) => ref
          .watch(opsRepositoryProvider)
          .getProgressControl(k.studentId, k.enrollmentId),
    );

/// SUPER_ADMIN progress control. Lesson completion and final-assessment access
/// are separate server actions: neither passes the exam, issues a
/// certificate, awards scores, nor alters real watch time.
class ProgressControlScreen extends ConsumerStatefulWidget {
  const ProgressControlScreen({
    required this.studentId,
    required this.enrollmentId,
    super.key,
  });

  final String studentId;
  final String enrollmentId;

  @override
  ConsumerState<ProgressControlScreen> createState() =>
      _ProgressControlScreenState();
}

class _ProgressControlScreenState extends ConsumerState<ProgressControlScreen> {
  bool _busy = false;

  _Key get _key =>
      (studentId: widget.studentId, enrollmentId: widget.enrollmentId);

  Future<void> _run({
    required String action,
    required String title,
    required String message,
    required String confirm,
    required String success,
    bool destructive = false,
  }) async {
    if (_busy) return;
    final reason = await askOpsReason(
      context,
      title: title,
      message: message,
      confirmLabel: confirm,
      destructive: destructive,
    );
    if (reason == null || !mounted) return;
    setState(() => _busy = true);
    try {
      await ref
          .read(opsRepositoryProvider)
          .progressAction(
            widget.studentId,
            widget.enrollmentId,
            action,
            reason,
          );
      if (mounted) showOpsSnack(context, success);
    } catch (e) {
      if (mounted) showOpsSnack(context, e.toString(), error: true);
    } finally {
      ref.invalidate(_progressProvider(_key));
      ref.invalidate(studentDetailProvider(widget.studentId));
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final async = ref.watch(_progressProvider(_key));
    return Scaffold(
      backgroundColor: AppColors.canvas,
      appBar: AppBar(
        title: const Text("إدارة التقدم"),
        bottom: _busy
            ? const PreferredSize(
                preferredSize: Size.fromHeight(3),
                child: LinearProgressIndicator(minHeight: 3),
              )
            : null,
      ),
      body: async.when(
        loading: () => const OpsListSkeleton(count: 5),
        error: (e, _) => ErrorState(
          message: e.toString(),
          onRetry: () => ref.invalidate(_progressProvider(_key)),
        ),
        data: (p) => RefreshIndicator(
          onRefresh: () async => ref.invalidate(_progressProvider(_key)),
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              OpsCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      p.courseTitle,
                      style: const TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    Text(
                      p.studentName,
                      style: const TextStyle(color: AppColors.textSecondary),
                    ),
                    const SizedBox(height: 10),
                    LinearProgressIndicator(
                      value: (p.progressPercent / 100).clamp(0, 1),
                      minHeight: 8,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      "${p.progressPercent}% · ${p.completedLessons}/${p.totalLessons} درس · متبقٍ ${p.remainingLessons}",
                    ),
                  ],
                ),
              ),
              const OpsSectionTitle("الاختبار النهائي"),
              OpsCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (!p.hasFinalAssessment)
                      const Text("لا يوجد اختبار نهائي لهذا الكورس.")
                    else ...[
                      Row(
                        children: [
                          const Expanded(
                            child: Text(
                              "حالة الأهلية",
                              style: TextStyle(fontWeight: FontWeight.w700),
                            ),
                          ),
                          StatusPill(
                            label: p.overrideActive
                                ? "متاح باستثناء إداري"
                                : (p.eligibilityCode == "locked_prerequisites"
                                      ? "مقفل"
                                      : p.eligibilityCode),
                            color: p.overrideActive ? opsSuccess : opsWarning,
                          ),
                        ],
                      ),
                      if (p.eligibilityReason != null) ...[
                        const SizedBox(height: 6),
                        Text(p.eligibilityReason!),
                      ],
                      if (p.unmetPrerequisites.isNotEmpty) ...[
                        const SizedBox(height: 8),
                        const Text(
                          "متطلبات غير مستوفاة:",
                          style: TextStyle(fontWeight: FontWeight.w700),
                        ),
                        for (final u in p.unmetPrerequisites) Text("• $u"),
                      ],
                      if (p.overrideActive && p.overrideReason != null) ...[
                        const SizedBox(height: 6),
                        Text("سبب الاستثناء: ${p.overrideReason}"),
                      ],
                      const SizedBox(height: 12),
                      const Text(
                        "إتاحة الاختبار لا تغيّر نسبة التقدم ولا تمنح نجاحاً أو شهادة.",
                        style: TextStyle(
                          fontSize: 12,
                          color: AppColors.textSecondary,
                        ),
                      ),
                      const SizedBox(height: 8),
                      SizedBox(
                        width: double.infinity,
                        child: p.overrideActive
                            ? OutlinedButton(
                                style: OutlinedButton.styleFrom(
                                  minimumSize: const Size.fromHeight(48),
                                  foregroundColor: AppColors.error,
                                ),
                                onPressed: _busy
                                    ? null
                                    : () => _run(
                                        action:
                                            "final-assessment-access/revoke",
                                        title: "سحب إتاحة الاختبار",
                                        message:
                                            "سيُلغى الاستثناء الإداري ويعود الطالب لقواعد الأهلية العادية.",
                                        confirm: "سحب الإتاحة",
                                        success: "تم سحب الاستثناء.",
                                        destructive: true,
                                      ),
                                child: const Text("سحب إتاحة الاختبار النهائي"),
                              )
                            : FilledButton(
                                style: FilledButton.styleFrom(
                                  minimumSize: const Size.fromHeight(48),
                                ),
                                onPressed: _busy
                                    ? null
                                    : () => _run(
                                        action: "final-assessment-access/grant",
                                        title: "إتاحة الاختبار النهائي",
                                        message:
                                            "سيتمكن الطالب من دخول الاختبار النهائي دون استيفاء المتطلبات. لن تتغير نسبة التقدم.",
                                        confirm: "إتاحة الاختبار",
                                        success: "تمت إتاحة الاختبار النهائي.",
                                      ),
                                child: const Text("إتاحة الاختبار النهائي"),
                              ),
                      ),
                    ],
                  ],
                ),
              ),
              OpsSectionTitle(
                "الدروس",
                trailing: p.remainingLessons > 0
                    ? TextButton(
                        onPressed: _busy
                            ? null
                            : () => _run(
                                action: "complete-remaining-lessons",
                                title: "إكمال الدروس المتبقية",
                                message:
                                    "سيُعلَّم ${p.remainingLessons} درس كمكتمل إدارياً. لن يُمنح نجاح في الاختبار ولا شهادة، ولن تتغير بيانات المشاهدة الفعلية.",
                                confirm: "إكمال المتبقي",
                                success: "تم إكمال الدروس المتبقية.",
                              ),
                        child: const Text("إكمال المتبقي"),
                      )
                    : null,
              ),
              for (final l in p.lessons)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: OpsCard(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 6,
                    ),
                    child: ListTile(
                      contentPadding: EdgeInsets.zero,
                      minTileHeight: 56,
                      leading: Icon(
                        l.isCompleted
                            ? Icons.check_circle_rounded
                            : Icons.radio_button_unchecked_rounded,
                        color: l.isCompleted
                            ? opsSuccess
                            : AppColors.textSecondary,
                      ),
                      title: Text(l.title),
                      subtitle: Text(
                        [
                          ?l.sectionTitle,
                          if (l.adminCompleted) "إكمال إداري",
                          if (!l.isRequired) "اختياري",
                        ].join(" · "),
                      ),
                      trailing: _lessonAction(l),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }

  Widget? _lessonAction(ProgressLesson l) {
    if (!l.isCompleted) {
      return IconButton(
        tooltip: "تعليم كمكتمل",
        icon: const Icon(Icons.done_rounded),
        onPressed: _busy
            ? null
            : () => _run(
                action: "lessons/${l.id}/complete",
                title: "تعليم الدرس كمكتمل",
                message: "«${l.title}» سيُعلَّم كمكتمل إدارياً.",
                confirm: "تعليم كمكتمل",
                success: "تم تعليم الدرس كمكتمل.",
              ),
      );
    }
    if (l.adminCompleted) {
      // Only admin-created completions can be reverted; genuine ones are kept.
      return IconButton(
        tooltip: "التراجع عن الإكمال الإداري",
        icon: const Icon(Icons.undo_rounded),
        onPressed: _busy
            ? null
            : () => _run(
                action: "lessons/${l.id}/revert-admin-completion",
                title: "التراجع عن الإكمال الإداري",
                message: "سيعود «${l.title}» غير مكتمل.",
                confirm: "تراجع",
                success: "تم التراجع.",
                destructive: true,
              ),
      );
    }
    return null;
  }
}
