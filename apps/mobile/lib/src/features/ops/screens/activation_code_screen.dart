import "package:flutter/material.dart";
import "package:flutter/services.dart";
import "package:flutter_riverpod/flutter_riverpod.dart";
import "package:share_plus/share_plus.dart";

import "../../../core/network/api_exception.dart";
import "../../../core/theme/app_colors.dart";
import "../../../core/widgets/error_state.dart";
import "../data/ops_models.dart";
import "../data/ops_repository.dart";
import "../widgets/ops_widgets.dart";

final _publishedCoursesProvider = FutureProvider.autoDispose<List<CourseRef>>(
  (ref) => ref.watch(opsRepositoryProvider).listPublishedCourses(),
);

/// Issues ONE activation code through the existing server endpoint. The code
/// is generated server-side; redeeming it grants a free (no payment) enrollment
/// with source ACTIVATION_CODE.
class ActivationCodeScreen extends ConsumerStatefulWidget {
  const ActivationCodeScreen({super.key});

  @override
  ConsumerState<ActivationCodeScreen> createState() =>
      _ActivationCodeScreenState();
}

class _ActivationCodeScreenState extends ConsumerState<ActivationCodeScreen> {
  CourseRef? _course;
  int _uses = 1;
  DateTime? _expires;
  final _note = TextEditingController();
  bool _busy = false;
  GeneratedCodes? _result;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _pickCourse(List<CourseRef> courses) async {
    final picked = await showModalBottomSheet<CourseRef>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => _CourseSearchSheet(courses: courses),
    );
    if (picked != null) setState(() => _course = picked);
  }

  Future<void> _pickExpiry() async {
    final now = DateTime.now();
    final d = await showDatePicker(
      context: context,
      initialDate: _expires ?? now.add(const Duration(days: 30)),
      firstDate: now.add(const Duration(days: 1)),
      lastDate: now.add(const Duration(days: 365 * 3)),
    );
    if (d != null) {
      setState(() => _expires = DateTime(d.year, d.month, d.day, 23, 59));
    }
  }

  Future<void> _create() async {
    final course = _course;
    if (course == null || _busy) return;
    final ok = await confirmOpsAction(
      context,
      title: "إصدار كود تفعيل",
      message:
          "سيُصدر كود لكورس «${course.title}» صالح لـ $_uses استخدام"
          "${_expires == null ? " بدون تاريخ انتهاء" : " حتى ${opsDate(_expires!.toIso8601String())}"}.\n\n"
          "كل استخدام يمنح الطالب وصولاً مجانياً للكورس.",
      confirmLabel: "إصدار",
    );
    if (!ok) return;
    setState(() => _busy = true);
    try {
      final r = await ref
          .read(opsRepositoryProvider)
          .createActivationCode(
            courseId: course.id,
            usageLimit: _uses,
            expiresAt: _expires,
            note: _note.text.trim().isEmpty
                ? "صادر من تطبيق الجوال"
                : _note.text,
          );
      if (!mounted) return;
      setState(() => _result = r);
    } catch (e) {
      if (mounted) {
        final unknown =
            e is ApiException && e.code == OpsRepository.outcomeUnknown;
        showOpsSnack(
          context,
          unknown
              ? "انقطع الاتصال وقد يكون الكود أُصدر فعلاً. راجع أكواد التفعيل في لوحة الويب قبل إصدار كود آخر."
              : e.toString(),
          error: true,
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final result = _result;
    return Scaffold(
      backgroundColor: AppColors.canvas,
      appBar: AppBar(title: const Text("إصدار كود تفعيل")),
      body: result != null ? _buildResult(result) : _buildForm(),
    );
  }

  Widget _buildResult(GeneratedCodes r) {
    final code = r.codes.isEmpty ? "" : r.codes.first;
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        const Icon(Icons.check_circle_rounded, color: opsSuccess, size: 64),
        const SizedBox(height: 12),
        Text(
          "تم إصدار الكود لكورس «${r.course.title}»",
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 20),
        OpsCard(
          child: SelectableText(
            code,
            textAlign: TextAlign.center,
            textDirection: TextDirection.ltr,
            style: const TextStyle(
              fontSize: 26,
              letterSpacing: 2,
              fontWeight: FontWeight.w800,
              fontFamily: "monospace",
            ),
          ),
        ),
        const SizedBox(height: 8),
        const Text(
          "هذا الكود يظهر مرة واحدة فقط. انسخه أو شاركه الآن.",
          textAlign: TextAlign.center,
          style: TextStyle(color: opsWarning, fontWeight: FontWeight.w700),
        ),
        const SizedBox(height: 20),
        FilledButton.icon(
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
          onPressed: () async {
            await Clipboard.setData(ClipboardData(text: code));
            if (mounted) showOpsSnack(context, "تم نسخ الكود.");
          },
          icon: const Icon(Icons.copy_rounded),
          label: const Text("نسخ الكود"),
        ),
        const SizedBox(height: 10),
        OutlinedButton.icon(
          style: OutlinedButton.styleFrom(
            minimumSize: const Size.fromHeight(52),
          ),
          onPressed: () => SharePlus.instance.share(
            ShareParams(
              text:
                  "كود تفعيل كورس «${r.course.title}» على StudyzHouse:\n$code",
            ),
          ),
          icon: const Icon(Icons.share_rounded),
          label: const Text("مشاركة الكود"),
        ),
        const SizedBox(height: 10),
        TextButton(
          onPressed: () => setState(() {
            _result = null;
            _note.clear();
          }),
          child: const Text("إصدار كود آخر"),
        ),
      ],
    );
  }

  Widget _buildForm() {
    final courses = ref.watch(_publishedCoursesProvider);
    return courses.when(
      loading: () => const OpsListSkeleton(count: 3),
      error: (e, _) => ErrorState(
        message: e.toString(),
        onRetry: () => ref.invalidate(_publishedCoursesProvider),
      ),
      data: (list) => ListView(
        padding: const EdgeInsets.all(16),
        children: [
          const OpsSectionTitle("الكورس"),
          OpsCard(
            onTap: () => _pickCourse(list),
            child: Row(
              children: [
                const Icon(Icons.menu_book_rounded, color: AppColors.primary),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(
                    _course?.title ?? "اختر كورساً منشوراً",
                    style: TextStyle(
                      fontWeight: FontWeight.w700,
                      color: _course == null
                          ? AppColors.textSecondary
                          : AppColors.textPrimary,
                    ),
                  ),
                ),
                const Icon(Icons.chevron_right_rounded),
              ],
            ),
          ),
          const OpsSectionTitle("عدد مرات الاستخدام"),
          OpsCard(
            child: Row(
              children: [
                IconButton.filledTonal(
                  tooltip: "إنقاص",
                  onPressed: _uses > 1 ? () => setState(() => _uses--) : null,
                  icon: const Icon(Icons.remove_rounded),
                ),
                Expanded(
                  child: Text(
                    "$_uses",
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                      fontSize: 22,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
                IconButton.filledTonal(
                  tooltip: "زيادة",
                  onPressed: _uses < 1000
                      ? () => setState(() => _uses++)
                      : null,
                  icon: const Icon(Icons.add_rounded),
                ),
              ],
            ),
          ),
          const OpsSectionTitle("تاريخ الانتهاء (اختياري)"),
          OpsCard(
            onTap: _pickExpiry,
            child: Row(
              children: [
                const Icon(Icons.event_rounded, color: AppColors.primary),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(
                    _expires == null
                        ? "بدون تاريخ انتهاء"
                        : opsDate(_expires!.toIso8601String()),
                  ),
                ),
                if (_expires != null)
                  IconButton(
                    tooltip: "إزالة التاريخ",
                    onPressed: () => setState(() => _expires = null),
                    icon: const Icon(Icons.close_rounded),
                  ),
              ],
            ),
          ),
          const OpsSectionTitle("ملاحظة داخلية (اختياري)"),
          TextField(
            controller: _note,
            maxLength: 300,
            decoration: const InputDecoration(
              hintText: "مثال: منحة لطالب متفوق",
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 12),
          FilledButton.icon(
            style: FilledButton.styleFrom(
              minimumSize: const Size.fromHeight(52),
            ),
            onPressed: _course == null || _busy ? null : _create,
            icon: _busy
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: Colors.white,
                    ),
                  )
                : const Icon(Icons.vpn_key_rounded),
            label: const Text("إصدار الكود"),
          ),
        ],
      ),
    );
  }
}

class _CourseSearchSheet extends StatefulWidget {
  const _CourseSearchSheet({required this.courses});
  final List<CourseRef> courses;

  @override
  State<_CourseSearchSheet> createState() => _CourseSearchSheetState();
}

class _CourseSearchSheetState extends State<_CourseSearchSheet> {
  String _q = "";

  @override
  Widget build(BuildContext context) {
    final list = widget.courses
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
          children: [
            TextField(
              autofocus: true,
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
              child: list.isEmpty
                  ? const Center(child: Text("لا توجد نتائج"))
                  : ListView.separated(
                      itemCount: list.length,
                      separatorBuilder: (_, _) => const Divider(height: 1),
                      itemBuilder: (context, i) => ListTile(
                        minTileHeight: 56,
                        title: Text(list[i].title),
                        subtitle: Text(list[i].isFree ? "مجاني" : "مدفوع"),
                        onTap: () => Navigator.of(context).pop(list[i]),
                      ),
                    ),
            ),
          ],
        ),
      ),
    );
  }
}
