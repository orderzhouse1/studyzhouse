import "dart:async";

import "package:flutter/material.dart";
import "package:flutter_riverpod/flutter_riverpod.dart";
import "package:go_router/go_router.dart";

import "../../../core/theme/app_colors.dart";
import "../data/ops_models.dart";
import "../data/ops_repository.dart";
import "../widgets/ops_paged_list.dart";
import "../widgets/ops_widgets.dart";

class StudentsScreen extends ConsumerStatefulWidget {
  const StudentsScreen({this.intent, this.autofocus = false, super.key});

  /// Optional hint from the home quick actions: "enroll" | "progress".
  final String? intent;
  final bool autofocus;

  @override
  ConsumerState<StudentsScreen> createState() => _StudentsScreenState();
}

class _StudentsScreenState extends ConsumerState<StudentsScreen> {
  final _listKey = GlobalKey<OpsPagedListState<StudentListItem>>();
  final _search = TextEditingController();
  Timer? _debounce;
  String? _status;
  String _query = "";

  static const _filters = <String?, String>{
    null: "الكل",
    "ACTIVE": "نشط",
    "SUSPENDED": "موقوف",
    "PENDING": "بانتظار التفعيل",
  };

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    super.dispose();
  }

  void _onSearchChanged(String v) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 400), () {
      if (v.trim() == _query) return;
      _query = v.trim();
      _listKey.currentState?.reload();
    });
  }

  String? get _intentBanner => switch (widget.intent) {
    "enroll" => "اختر الطالب ثم اضغط «تسجيل في كورس».",
    "progress" => "اختر الطالب ثم اختر الكورس لإدارة التقدم.",
    _ => null,
  };

  @override
  Widget build(BuildContext context) {
    final repo = ref.watch(opsRepositoryProvider);
    final banner = _intentBanner;
    return Scaffold(
      backgroundColor: AppColors.canvas,
      appBar: AppBar(title: const Text("الطلاب")),
      body: OpsPagedList<StudentListItem>(
        key: _listKey,
        fetch: (page) =>
            repo.listStudents(search: _query, status: _status, page: page),
        emptyTitle: "لا يوجد طلاب مطابقون",
        emptySubtitle: "جرّب اسماً أو بريداً آخر أو غيّر الفلتر.",
        emptyIcon: Icons.person_off_outlined,
        header: Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (banner != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Text(
                    banner,
                    style: const TextStyle(
                      color: AppColors.primary,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              TextField(
                controller: _search,
                autofocus: widget.autofocus,
                textInputAction: TextInputAction.search,
                onChanged: _onSearchChanged,
                decoration: InputDecoration(
                  hintText: "ابحث بالاسم أو البريد الإلكتروني",
                  prefixIcon: const Icon(Icons.search_rounded),
                  suffixIcon: _search.text.isEmpty
                      ? null
                      : IconButton(
                          tooltip: "مسح",
                          icon: const Icon(Icons.close_rounded),
                          onPressed: () {
                            _search.clear();
                            _onSearchChanged("");
                            setState(() {});
                          },
                        ),
                  filled: true,
                  fillColor: AppColors.surface,
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(14),
                  ),
                ),
              ),
              const SizedBox(height: 8),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: [
                    for (final e in _filters.entries)
                      Padding(
                        padding: const EdgeInsetsDirectional.only(end: 8),
                        child: ChoiceChip(
                          label: Text(e.value),
                          selected: _status == e.key,
                          onSelected: (_) {
                            setState(() => _status = e.key);
                            _listKey.currentState?.reload();
                          },
                        ),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
        itemBuilder: (context, s) => OpsCard(
          onTap: () => context.push("/ops/student/${s.id}"),
          child: Row(
            children: [
              CircleAvatar(
                backgroundColor: AppColors.navy,
                child: Text(
                  s.fullName.isEmpty ? "؟" : s.fullName.characters.first,
                  style: const TextStyle(color: Colors.white),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      s.fullName,
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                    Text(
                      s.email,
                      textDirection: TextDirection.ltr,
                      style: const TextStyle(
                        color: AppColors.textSecondary,
                        fontSize: 13,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      "${s.enrollmentsCount} كورس · متوسط التقدم ${s.averageProgressPercent}%",
                      style: const TextStyle(fontSize: 12),
                    ),
                  ],
                ),
              ),
              StatusPill.user(s.status, userStatusLabel(s.status)),
            ],
          ),
        ),
      ),
    );
  }
}
