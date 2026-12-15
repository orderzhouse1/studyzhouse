import "package:flutter/material.dart";
import "package:flutter_riverpod/flutter_riverpod.dart";
import "package:go_router/go_router.dart";

import "../../../core/auth/current_user_provider.dart";
import "../../../core/theme/app_colors.dart";
import "../../../core/theme/app_gradients.dart";
import "../ops_providers.dart";
import "../widgets/ops_widgets.dart";

class OpsHomeScreen extends ConsumerWidget {
  const OpsHomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final user = ref.watch(currentUserProvider);
    final isSuper = user?.isSuperAdmin ?? false;
    final pending = ref.watch(pendingPaymentsCountProvider);

    final actions = <_QuickAction>[
      _QuickAction(
        "البحث عن طالب",
        Icons.person_search_rounded,
        () => context.go("/ops/students"),
      ),
      _QuickAction(
        "تسجيل طالب في كورس",
        Icons.how_to_reg_rounded,
        () => context.go("/ops/students?intent=enroll"),
      ),
      _QuickAction(
        "إصدار كود تفعيل",
        Icons.vpn_key_rounded,
        () => context.push("/ops/activation-code"),
      ),
      _QuickAction(
        "طلبات الدفع",
        Icons.receipt_long_rounded,
        () => context.go("/ops/payments"),
      ),
      if (isSuper)
        _QuickAction(
          "تقدم الطالب",
          Icons.insights_rounded,
          () => context.go("/ops/students?intent=progress"),
        ),
      _QuickAction(
        "التحقق من شهادة",
        Icons.verified_rounded,
        () => context.push("/ops/certificates"),
      ),
    ];

    return Scaffold(
      backgroundColor: AppColors.canvas,
      body: RefreshIndicator(
        onRefresh: () async => ref.invalidate(pendingPaymentsCountProvider),
        child: ListView(
          padding: EdgeInsets.zero,
          children: [
            Container(
              decoration: const BoxDecoration(
                gradient: AppGradients.dashboardHero,
              ),
              padding: EdgeInsets.fromLTRB(
                20,
                MediaQuery.paddingOf(context).top + 20,
                20,
                24,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Expanded(
                        child: Text(
                          "مرحباً، لوحة العمليات",
                          style: TextStyle(
                            color: AppColors.textOnDark,
                            fontSize: 22,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                      StatusPill(
                        label: isSuper ? "مشرف عام" : "مشرف",
                        color: AppColors.orange,
                      ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    user?.fullName ?? "",
                    style: const TextStyle(color: AppColors.textOnDarkMuted),
                  ),
                  const SizedBox(height: 18),
                  Semantics(
                    button: true,
                    label: "ابحث عن طالب",
                    child: Material(
                      color: AppColors.surface,
                      borderRadius: BorderRadius.circular(14),
                      child: InkWell(
                        borderRadius: BorderRadius.circular(14),
                        onTap: () => context.go("/ops/students?focus=1"),
                        child: const Padding(
                          padding: EdgeInsets.symmetric(
                            horizontal: 16,
                            vertical: 16,
                          ),
                          child: Row(
                            children: [
                              Icon(
                                Icons.search_rounded,
                                color: AppColors.textSecondary,
                              ),
                              SizedBox(width: 10),
                              Expanded(
                                child: Text(
                                  "ابحث عن طالب بالاسم أو البريد",
                                  style: TextStyle(
                                    color: AppColors.textSecondary,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const OpsSectionTitle("إجراءات سريعة"),
                  GridView.count(
                    shrinkWrap: true,
                    padding: EdgeInsets.zero,
                    physics: const NeverScrollableScrollPhysics(),
                    crossAxisCount: 3,
                    mainAxisSpacing: 10,
                    crossAxisSpacing: 10,
                    childAspectRatio: 0.95,
                    children: [for (final a in actions) _ActionTile(a)],
                  ),
                  const OpsSectionTitle("بانتظار الإجراء"),
                  OpsCard(
                    onTap: () => context.go("/ops/payments"),
                    child: Row(
                      children: [
                        const Icon(
                          Icons.pending_actions_rounded,
                          color: opsWarning,
                          size: 32,
                        ),
                        const SizedBox(width: 14),
                        const Expanded(
                          child: Text(
                            "طلبات دفع بانتظار المراجعة",
                            style: TextStyle(fontWeight: FontWeight.w700),
                          ),
                        ),
                        pending.when(
                          data: (n) => Text(
                            "$n",
                            style: const TextStyle(
                              fontSize: 22,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                          loading: () => const SizedBox(
                            width: 20,
                            height: 20,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          ),
                          error: (_, _) => IconButton(
                            tooltip: "إعادة المحاولة",
                            icon: const Icon(Icons.refresh_rounded),
                            onPressed: () =>
                                ref.invalidate(pendingPaymentsCountProvider),
                          ),
                        ),
                        const Icon(Icons.chevron_right_rounded),
                      ],
                    ),
                  ),
                  const SizedBox(height: 24),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _QuickAction {
  const _QuickAction(this.label, this.icon, this.onTap);
  final String label;
  final IconData icon;
  final VoidCallback onTap;
}

class _ActionTile extends StatelessWidget {
  const _ActionTile(this.action);
  final _QuickAction action;

  @override
  Widget build(BuildContext context) {
    return OpsCard(
      padding: const EdgeInsets.all(10),
      onTap: action.onTap,
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          CircleAvatar(
            radius: 22,
            backgroundColor: AppColors.primary.withValues(alpha: 0.12),
            child: Icon(action.icon, color: AppColors.primary),
          ),
          const SizedBox(height: 8),
          Text(
            action.label,
            textAlign: TextAlign.center,
            maxLines: 2,
            style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700),
          ),
        ],
      ),
    );
  }
}
