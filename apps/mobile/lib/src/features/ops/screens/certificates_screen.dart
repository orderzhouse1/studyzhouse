import "package:flutter/material.dart";
import "package:flutter_riverpod/flutter_riverpod.dart";

import "../../../core/theme/app_colors.dart";
import "../data/ops_models.dart";
import "../data/ops_repository.dart";
import "../widgets/ops_paged_list.dart";
import "../widgets/ops_widgets.dart";

/// Certificate verification (public verify endpoint) + admin certificate list,
/// optionally scoped to one student. Read-only on mobile.
class CertificatesScreen extends ConsumerStatefulWidget {
  const CertificatesScreen({this.studentId, super.key});

  final String? studentId;

  @override
  ConsumerState<CertificatesScreen> createState() => _CertificatesScreenState();
}

class _CertificatesScreenState extends ConsumerState<CertificatesScreen> {
  final _code = TextEditingController();
  bool _verifying = false;
  CertificateVerification? _verification;
  String? _verifyError;

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  Future<void> _verify() async {
    final code = _code.text.trim();
    if (code.length < 8 || _verifying) {
      setState(() => _verifyError = "أدخل رمز تحقق صحيحاً (8 أحرف على الأقل).");
      return;
    }
    FocusScope.of(context).unfocus();
    setState(() {
      _verifying = true;
      _verifyError = null;
      _verification = null;
    });
    try {
      final v = await ref.read(opsRepositoryProvider).verifyCertificate(code);
      if (mounted) setState(() => _verification = v);
    } catch (e) {
      if (mounted) setState(() => _verifyError = e.toString());
    } finally {
      if (mounted) setState(() => _verifying = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final repo = ref.watch(opsRepositoryProvider);
    final scoped = widget.studentId != null;
    return Scaffold(
      backgroundColor: AppColors.canvas,
      appBar: AppBar(
        title: Text(scoped ? "شهادات الطالب" : "الشهادات والتحقق"),
      ),
      body: OpsPagedList<CertificateItem>(
        fetch: (page) =>
            repo.listCertificates(studentId: widget.studentId, page: page),
        emptyTitle: scoped ? "لا توجد شهادات لهذا الطالب" : "لا توجد شهادات",
        emptyIcon: Icons.workspace_premium_outlined,
        header: scoped ? null : _verifyPanel(),
        itemBuilder: (context, c) => OpsCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      c.courseTitle,
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                  ),
                  StatusPill(
                    label: c.isActive ? "صالحة" : "ملغاة",
                    color: c.isActive ? opsSuccess : AppColors.error,
                  ),
                ],
              ),
              Text(c.studentName),
              const SizedBox(height: 4),
              OpsInfoRow("رقم الشهادة", c.certificateNumber),
              OpsInfoRow("رمز التحقق", c.verificationCode),
              OpsInfoRow("تاريخ الإصدار", opsDate(c.issuedAt)),
              if (c.finalScore != null)
                OpsInfoRow("الدرجة النهائية", "${c.finalScore}"),
              if (c.revokedReason != null)
                OpsInfoRow("سبب الإلغاء", c.revokedReason!),
            ],
          ),
        ),
      ),
    );
  }

  Widget _verifyPanel() {
    final v = _verification;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _code,
                  textDirection: TextDirection.ltr,
                  textInputAction: TextInputAction.search,
                  onSubmitted: (_) => _verify(),
                  decoration: InputDecoration(
                    hintText: "رمز التحقق من الشهادة",
                    errorText: _verifyError,
                    filled: true,
                    fillColor: AppColors.surface,
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(14),
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              FilledButton(
                style: FilledButton.styleFrom(minimumSize: const Size(80, 56)),
                onPressed: _verifying ? null : _verify,
                child: _verifying
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Text("تحقق"),
              ),
            ],
          ),
          if (v != null) ...[
            const SizedBox(height: 10),
            OpsCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Icon(
                        v.valid
                            ? Icons.verified_rounded
                            : Icons.gpp_bad_rounded,
                        color: v.valid ? opsSuccess : AppColors.error,
                      ),
                      const SizedBox(width: 8),
                      Text(
                        v.valid ? "شهادة صالحة" : "شهادة غير صالحة",
                        style: TextStyle(
                          fontWeight: FontWeight.w800,
                          color: v.valid ? opsSuccess : AppColors.error,
                        ),
                      ),
                    ],
                  ),
                  if (v.message != null) Text(v.message!),
                  if (v.studentName != null)
                    OpsInfoRow("الطالب", v.studentName!),
                  if (v.courseTitle != null)
                    OpsInfoRow("الكورس", v.courseTitle!),
                  if (v.certificateNumber != null)
                    OpsInfoRow("رقم الشهادة", v.certificateNumber!),
                  if (v.issuedAt != null)
                    OpsInfoRow("تاريخ الإصدار", opsDate(v.issuedAt)),
                  if (v.revokedAt != null)
                    OpsInfoRow("تاريخ الإلغاء", opsDate(v.revokedAt)),
                ],
              ),
            ),
          ],
          const OpsSectionTitle("أحدث الشهادات"),
        ],
      ),
    );
  }
}
