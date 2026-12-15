import "package:flutter/material.dart";
import "package:flutter_riverpod/flutter_riverpod.dart";
import "package:go_router/go_router.dart";

import "../../../core/auth/current_user_provider.dart";
import "../../../core/theme/app_colors.dart";
import "../../../core/widgets/error_state.dart";
import "../data/ops_models.dart";
import "../data/ops_repository.dart";
import "../widgets/ops_widgets.dart";

final studentDetailProvider = FutureProvider.autoDispose
    .family<StudentDetail, String>(
      (ref, id) => ref.watch(opsRepositoryProvider).getStudent(id),
    );

class StudentDetailScreen extends ConsumerStatefulWidget {
  const StudentDetailScreen({required this.studentId, super.key});

  final String studentId;

  @override
  ConsumerState<StudentDetailScreen> createState() =>
      _StudentDetailScreenState();
}

class _StudentDetailScreenState extends ConsumerState<StudentDetailScreen> {
  bool _busy = false;

  Future<void> _guarded(Future<void> Function() action, String ok) async {
    if (_busy) return; // double-tap protection
    setState(() => _busy = true);
    try {
      await action();
      if (!mounted) return;
      showOpsSnack(context, ok);
    } catch (e) {
      if (mounted) showOpsSnack(context, e.toString(), error: true);
    } finally {
      ref.invalidate(studentDetailProvider(widget.studentId));
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _enroll(StudentDetail s) async {
    final course = await showModalBottomSheet<CourseRef>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _CoursePickerSheet(courses: s.availableCourses),
    );
    if (course == null || !mounted) return;
    final ok = await confirmOpsAction(
      context,
      title: "تأكيد التسجيل",
      message:
          "سيتم تسجيل «${s.fullName}» في كورس «${course.title}» تسجيلاً إدارياً "
          "دون إنشاء أي عملية دفع. سيُسجَّل الإجراء باسمك في سجل التدقيق.",
      confirmLabel: "تسجيل",
    );
    if (!ok) return;
    await _guarded(
      () => ref.read(opsRepositoryProvider).enrollStudent(s.id, course.id),
      "تم تسجيل الطالب في «${course.title}».",
    );
  }

  Future<void> _toggleStatus(StudentDetail s) async {
    final suspend = s.status == "ACTIVE";
    final ok = await confirmOpsAction(
      context,
      title: suspend ? "إيقاف الحساب" : "إعادة تفعيل الحساب",
      message: suspend
          ? "لن يتمكن «${s.fullName}» من تسجيل الدخول حتى إعادة التفعيل."
          : "سيتمكن «${s.fullName}» من تسجيل الدخول مجدداً.",
      confirmLabel: suspend ? "إيقاف" : "إعادة التفعيل",
      destructive: suspend,
    );
    if (!ok) return;
    await _guarded(
      () => ref
          .read(opsRepositoryProvider)
          .setStudentStatus(s.id, suspend ? "SUSPENDED" : "ACTIVE"),
      suspend ? "تم إيقاف الحساب." : "تمت إعادة تفعيل الحساب.",
    );
  }

  @override
  Widget build(BuildContext context) {
    final async = ref.watch(studentDetailProvider(widget.studentId));
    final isSuper = ref.watch(currentUserProvider)?.isSuperAdmin ?? false;

    return Scaffold(
      backgroundColor: AppColors.canvas,
      appBar: AppBar(
        title: const Text("ملف الطالب"),
        bottom: _busy
            ? const PreferredSize(
                preferredSize: Size.fromHeight(3),
                child: LinearProgressIndicator(minHeight: 3),
              )
            : null,
      ),
      body: async.when(
        loading: () => const OpsListSkeleton(count: 4),
        error: (e, _) => ErrorState(
          message: e.toString(),
          onRetry: () =>
              ref.invalidate(studentDetailProvider(widget.studentId)),
        ),
        data: (s) => RefreshIndicator(
          onRefresh: () async =>
              ref.invalidate(studentDetailProvider(widget.studentId)),
          child: ListView(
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
                            s.fullName,
                            style: const TextStyle(
                              fontSize: 20,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                        StatusPill.user(s.status, userStatusLabel(s.status)),
                      ],
                    ),
                    const SizedBox(height: 6),
                    OpsInfoRow("البريد", s.email),
                    OpsInfoRow("تاريخ التسجيل", opsDate(s.createdAt)),
                    OpsInfoRow("آخر دخول", opsDate(s.lastLoginAt)),
                  ],
                ),
              ),
              const OpsSectionTitle("إجراءات"),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  _ActionChip(
                    icon: Icons.add_card_rounded,
                    label: "تسجيل في كورس",
                    onTap: _busy || s.status != "ACTIVE"
                        ? null
                        : () => _enroll(s),
                  ),
                  _ActionChip(
                    icon: Icons.workspace_premium_rounded,
                    label: "عرض شهاداته",
                    onTap: () =>
                        context.push("/ops/certificates?studentId=${s.id}"),
                  ),
                  if (s.status == "ACTIVE" || s.status == "SUSPENDED")
                    _ActionChip(
                      icon: s.status == "ACTIVE"
                          ? Icons.block_rounded
                          : Icons.lock_open_rounded,
                      label: s.status == "ACTIVE"
                          ? "إيقاف الحساب"
                          : "إعادة تفعيل الحساب",
                      danger: s.status == "ACTIVE",
                      onTap: _busy ? null : () => _toggleStatus(s),
                    ),
                ],
              ),
              OpsSectionTitle("الكورسات (${s.enrollments.length})"),
              if (s.enrollments.isEmpty)
                const OpsCard(
                  child: Text("لا توجد كورسات مسجّلة لهذا الطالب."),
                ),
              for (final e in s.enrollments) ...[
                _EnrollmentCard(
                  enrollment: e,
                  canManageProgress: isSuper && e.isActive,
                  onProgress: () =>
                      context.push("/ops/student/${s.id}/progress/${e.id}"),
                ),
                const SizedBox(height: 10),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _ActionChip extends StatelessWidget {
  const _ActionChip({
    required this.icon,
    required this.label,
    required this.onTap,
    this.danger = false,
  });

  final IconData icon;
  final String label;
  final VoidCallback? onTap;
  final bool danger;

  @override
  Widget build(BuildContext context) {
    final color = danger ? AppColors.error : AppColors.primary;
    return OutlinedButton.icon(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size(0, 48),
        foregroundColor: color,
        side: BorderSide(color: color.withValues(alpha: 0.5)),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
      onPressed: onTap,
      icon: Icon(icon),
      label: Text(label),
    );
  }
}

class _EnrollmentCard extends StatelessWidget {
  const _EnrollmentCard({
    required this.enrollment,
    required this.canManageProgress,
    required this.onProgress,
  });

  final StudentEnrollment enrollment;
  final bool canManageProgress;
  final VoidCallback onProgress;

  @override
  Widget build(BuildContext context) {
    final e = enrollment;
    return OpsCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  e.course.title,
                  style: const TextStyle(fontWeight: FontWeight.w800),
                ),
              ),
              StatusPill(
                label: e.isActive ? "مفعّل" : "ملغى",
                color: e.isActive ? opsSuccess : AppColors.error,
              ),
            ],
          ),
          const SizedBox(height: 8),
          ClipRRect(
            borderRadius: BorderRadius.circular(8),
            child: LinearProgressIndicator(
              value: (e.progressPercent / 100).clamp(0, 1),
              minHeight: 8,
              backgroundColor: AppColors.surfaceMuted,
              color: AppColors.primary,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            "${e.progressPercent}% · ${e.completedLessons}/${e.totalLessons} درس · ${enrollmentSourceLabel(e.source)}",
            style: const TextStyle(
              fontSize: 12.5,
              color: AppColors.textSecondary,
            ),
          ),
          if (e.completedAt != null)
            Text(
              "مكتمل في ${opsDate(e.completedAt)}",
              style: const TextStyle(fontSize: 12.5, color: opsSuccess),
            ),
          if (canManageProgress) ...[
            const SizedBox(height: 8),
            Align(
              alignment: AlignmentDirectional.centerEnd,
              child: TextButton.icon(
                onPressed: onProgress,
                icon: const Icon(Icons.tune_rounded),
                label: const Text("إدارة التقدم والاختبار النهائي"),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _CoursePickerSheet extends StatefulWidget {
  const _CoursePickerSheet({required this.courses});

  final List<CourseRef> courses;

  @override
  State<_CoursePickerSheet> createState() => _CoursePickerSheetState();
}

class _CoursePickerSheetState extends State<_CoursePickerSheet> {
  String _q = "";

  @override
  Widget build(BuildContext context) {
    final filtered = widget.courses
        .where((c) => c.title.toLowerCase().contains(_q.toLowerCase()))
        .toList();
    return SizedBox(
      height: MediaQuery.sizeOf(context).height * 0.75,
      child: Padding(
        padding: EdgeInsets.fromLTRB(
          16,
          0,
          16,
          MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text(
              "اختر كورساً منشوراً",
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
            ),
            const Text(
              "تظهر فقط الكورسات المنشورة غير المسجّل بها الطالب حالياً.",
              style: TextStyle(color: AppColors.textSecondary, fontSize: 12.5),
            ),
            const SizedBox(height: 10),
            TextField(
              onChanged: (v) => setState(() => _q = v.trim()),
              decoration: InputDecoration(
                hintText: "ابحث باسم الكورس",
                prefixIcon: const Icon(Icons.search_rounded),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
              ),
            ),
            const SizedBox(height: 8),
            Expanded(
              child: filtered.isEmpty
                  ? const Center(child: Text("لا توجد كورسات متاحة للتسجيل."))
                  : ListView.separated(
                      itemCount: filtered.length,
                      separatorBuilder: (_, _) => const Divider(height: 1),
                      itemBuilder: (context, i) {
                        final c = filtered[i];
                        return ListTile(
                          minTileHeight: 56,
                          title: Text(c.title),
                          subtitle: Text(c.isFree ? "مجاني" : "مدفوع"),
                          trailing: const Icon(Icons.chevron_right_rounded),
                          onTap: () => Navigator.of(context).pop(c),
                        );
                      },
                    ),
            ),
          ],
        ),
      ),
    );
  }
}
