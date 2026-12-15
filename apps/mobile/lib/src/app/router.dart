import "package:flutter/material.dart";
import "package:flutter_riverpod/flutter_riverpod.dart";
import "package:go_router/go_router.dart";

import "../features/auth/forgot_password_screen.dart";
import "../features/auth/login_screen.dart";
import "../features/auth/signup_screen.dart";
import "../features/courses/course_detail_screen.dart";
import "../features/courses/explore_courses_screen.dart";
import "../features/learn/learn_screen.dart";
import "../features/my_courses/my_courses_tab_screen.dart";
import "../features/courses/saved_courses_screen.dart";
import "../features/home/home_screen.dart";
import "../features/profile/profile_screen.dart";
import "../features/splash/splash_screen.dart";
import "../features/utilities/help_screen.dart";
import "../features/utilities/notifications_screen.dart";
import "../features/utilities/profile_edit_screen.dart";
import "../features/utilities/purchases_screen.dart";
import "../features/utilities/redeem_screen.dart";
import "../features/utilities/settings_screen.dart";
import "../features/utilities/push_diagnostics_screen.dart";
import "../core/auth/current_user_provider.dart";
import "../features/ops/ops_shell.dart";
import "../features/ops/screens/activation_code_screen.dart";
import "../features/ops/screens/certificates_screen.dart";
import "../features/ops/screens/ops_home_screen.dart";
import "../features/ops/screens/ops_more_screen.dart";
import "../features/ops/screens/payments_screen.dart";
import "../features/ops/screens/progress_control_screen.dart";
import "../features/ops/screens/student_detail_screen.dart";
import "../features/ops/screens/students_screen.dart";
import "route_guard.dart";
import "student_shell.dart";

final _rootNavigatorKey = GlobalKey<NavigatorState>();

final routerProvider = Provider<GoRouter>((ref) {
  return GoRouter(
    navigatorKey: _rootNavigatorKey,
    initialLocation: "/splash",
    redirect: (context, state) =>
        roleRedirect(state.uri.path, ref.read(currentUserProvider)),
    routes: [
      // ---------------- Staff Operations Center ----------------
      GoRoute(
        path: "/ops/student/:id",
        parentNavigatorKey: _rootNavigatorKey,
        builder: (context, state) =>
            StudentDetailScreen(studentId: state.pathParameters["id"]!),
      ),
      GoRoute(
        path: "/ops/student/:id/progress/:enrollmentId",
        parentNavigatorKey: _rootNavigatorKey,
        builder: (context, state) => ProgressControlScreen(
          studentId: state.pathParameters["id"]!,
          enrollmentId: state.pathParameters["enrollmentId"]!,
        ),
      ),
      GoRoute(
        path: "/ops/payment/:id",
        parentNavigatorKey: _rootNavigatorKey,
        builder: (context, state) =>
            PaymentDetailScreen(id: state.pathParameters["id"]!),
      ),
      GoRoute(
        path: "/ops/activation-code",
        parentNavigatorKey: _rootNavigatorKey,
        builder: (context, state) => const ActivationCodeScreen(),
      ),
      GoRoute(
        path: "/ops/certificates",
        parentNavigatorKey: _rootNavigatorKey,
        builder: (context, state) => CertificatesScreen(
          studentId: state.uri.queryParameters["studentId"],
        ),
      ),
      StatefulShellRoute.indexedStack(
        builder: (context, state, navigationShell) =>
            OpsShell(navigationShell: navigationShell),
        branches: [
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: "/ops",
                builder: (context, state) => const OpsHomeScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: "/ops/students",
                builder: (context, state) => StudentsScreen(
                  key: ValueKey(state.uri.toString()),
                  intent: state.uri.queryParameters["intent"],
                  autofocus: state.uri.queryParameters["focus"] == "1",
                ),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: "/ops/payments",
                builder: (context, state) => const PaymentsScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: "/ops/more",
                builder: (context, state) => const OpsMoreScreen(),
              ),
            ],
          ),
        ],
      ),
      // ---------------- Student experience (unchanged) ----------------
      GoRoute(
        path: "/splash",
        builder: (context, state) => const SplashScreen(),
      ),
      GoRoute(
        path: "/login",
        builder: (context, state) =>
            LoginScreen(flashMessage: state.uri.queryParameters["message"]),
      ),
      GoRoute(
        path: "/signup",
        builder: (context, state) => const SignupScreen(),
      ),
      GoRoute(
        path: "/forgot-password",
        builder: (context, state) => const ForgotPasswordScreen(),
      ),
      GoRoute(
        path: "/saved",
        parentNavigatorKey: _rootNavigatorKey,
        builder: (context, state) => const SavedCoursesScreen(),
      ),
      GoRoute(
        path: "/learn/:slug",
        parentNavigatorKey: _rootNavigatorKey,
        builder: (context, state) => LearnScreen(
          courseSlug: state.pathParameters["slug"]!,
          initialLessonId: state.uri.queryParameters["lessonId"],
        ),
      ),
      GoRoute(
        path: "/redeem",
        parentNavigatorKey: _rootNavigatorKey,
        builder: (context, state) => const RedeemScreen(),
      ),
      GoRoute(
        path: "/purchases",
        parentNavigatorKey: _rootNavigatorKey,
        builder: (context, state) => PurchasesScreen(
          initialCourseId: state.uri.queryParameters["courseId"],
        ),
      ),
      GoRoute(
        path: "/notifications",
        parentNavigatorKey: _rootNavigatorKey,
        builder: (context, state) => const NotificationsScreen(),
      ),
      GoRoute(
        path: "/profile/edit",
        parentNavigatorKey: _rootNavigatorKey,
        builder: (context, state) => const ProfileEditScreen(),
      ),
      GoRoute(
        path: "/settings",
        parentNavigatorKey: _rootNavigatorKey,
        builder: (context, state) => const SettingsScreen(),
      ),
      GoRoute(
        path: "/settings/push-diagnostics",
        parentNavigatorKey: _rootNavigatorKey,
        builder: (context, state) => const PushDiagnosticsScreen(),
      ),
      GoRoute(
        path: "/help",
        parentNavigatorKey: _rootNavigatorKey,
        builder: (context, state) => const HelpScreen(),
      ),
      StatefulShellRoute.indexedStack(
        builder: (context, state, navigationShell) {
          return StudentShell(navigationShell: navigationShell);
        },
        branches: [
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: "/home",
                builder: (context, state) => const HomeScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: "/my-courses",
                builder: (context, state) => const MyCoursesTabScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: "/courses",
                builder: (context, state) => ExploreCoursesScreen(
                  initialCategorySlug:
                      state.uri.queryParameters["categorySlug"],
                ),
                routes: [
                  GoRoute(
                    path: ":slug",
                    builder: (context, state) =>
                        CourseDetailScreen(slug: state.pathParameters["slug"]!),
                  ),
                ],
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: "/profile",
                builder: (context, state) => const ProfileScreen(),
              ),
            ],
          ),
        ],
      ),
    ],
  );
});
