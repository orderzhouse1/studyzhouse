import "package:flutter/material.dart";
import "package:flutter_riverpod/flutter_riverpod.dart";
import "package:go_router/go_router.dart";

import "../../../core/auth/current_user_provider.dart";
import "../../../core/theme/app_colors.dart";
import "../../auth/auth_repository.dart";
import "../widgets/ops_widgets.dart";

class OpsMoreScreen extends ConsumerWidget {
  const OpsMoreScreen({super.key});

  Future<void> _logout(BuildContext context, WidgetRef ref) async {
    final ok = await confirmOpsAction(
      context,
      title: "تسجيل الخروج",
      message: "سيتم إنهاء الجلسة وحذف بيانات الدخول من هذا الجهاز.",
      confirmLabel: "خروج",
      destructive: true,
    );
    if (!ok) return;
    await ref.read(authRepositoryProvider).logout();
    if (context.mounted) context.go("/login");
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final user = ref.watch(currentUserProvider);
    final isSuper = user?.isSuperAdmin ?? false;
    return Scaffold(
      backgroundColor: AppColors.canvas,
      appBar: AppBar(title: const Text("المزيد")),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          OpsCard(
            child: Row(
              children: [
                const CircleAvatar(
                  radius: 26,
                  backgroundColor: AppColors.navy,
                  child: Icon(
                    Icons.admin_panel_settings_rounded,
                    color: Colors.white,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        user?.fullName ?? "",
                        style: const TextStyle(fontWeight: FontWeight.w800),
                      ),
                      Text(
                        user?.email ?? "",
                        textDirection: TextDirection.ltr,
                        style: const TextStyle(color: AppColors.textSecondary),
                      ),
                    ],
                  ),
                ),
                StatusPill(
                  label: isSuper ? "مشرف عام" : "مشرف",
                  color: AppColors.orange,
                ),
              ],
            ),
          ),
          const OpsSectionTitle("أدوات"),
          _Tile(
            icon: Icons.vpn_key_rounded,
            label: "إصدار كود تفعيل",
            onTap: () => context.push("/ops/activation-code"),
          ),
          _Tile(
            icon: Icons.verified_rounded,
            label: "التحقق من شهادة",
            onTap: () => context.push("/ops/certificates"),
          ),
          _Tile(
            icon: Icons.person_search_rounded,
            label: "إيقاف أو إعادة تفعيل حساب طالب",
            subtitle: "من ملف الطالب",
            onTap: () => context.go("/ops/students"),
          ),
          const OpsSectionTitle("الصلاحيات"),
          OpsCard(
            child: Text(
              isSuper
                  ? "لديك صلاحيات المشرف العام: تشمل إدارة تقدم الطلاب وإتاحة الاختبار النهائي."
                  : "صلاحيات المشرف: الطلاب، التسجيل، أكواد التفعيل، طلبات الدفع، والشهادات. إدارة التقدم متاحة للمشرف العام فقط.",
              style: const TextStyle(height: 1.6),
            ),
          ),
          const SizedBox(height: 8),
          const Text(
            "الإدارة المتقدمة (الإعدادات، التقارير، المحتوى) متاحة من لوحة الويب.",
            style: TextStyle(fontSize: 12, color: AppColors.textSecondary),
          ),
          const SizedBox(height: 24),
          OutlinedButton.icon(
            style: OutlinedButton.styleFrom(
              minimumSize: const Size.fromHeight(52),
              foregroundColor: AppColors.error,
            ),
            onPressed: () => _logout(context, ref),
            icon: const Icon(Icons.logout_rounded),
            label: const Text("تسجيل الخروج"),
          ),
        ],
      ),
    );
  }
}

class _Tile extends StatelessWidget {
  const _Tile({
    required this.icon,
    required this.label,
    required this.onTap,
    this.subtitle,
  });

  final IconData icon;
  final String label;
  final String? subtitle;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: OpsCard(
        padding: EdgeInsets.zero,
        onTap: onTap,
        child: ListTile(
          minTileHeight: 60,
          leading: Icon(icon, color: AppColors.primary),
          title: Text(
            label,
            style: const TextStyle(fontWeight: FontWeight.w700),
          ),
          subtitle: subtitle == null ? null : Text(subtitle!),
          trailing: const Icon(Icons.chevron_right_rounded),
        ),
      ),
    );
  }
}
