import "package:flutter_riverpod/flutter_riverpod.dart";

import "../../features/auth/models/auth_user.dart";
import "../notifications/push_bootstrap.dart";
import "../platform/ios_course_policy.dart";

/// Landing route after login / session restore, chosen from the server role.
String postLoginLocationFor(AuthUser? user) {
  if (user != null && user.isAdmin) return "/ops";
  return IosCoursePolicy.postLoginLocation;
}

/// Mobile push registration is a STUDENT-only API; skip it for staff so a 403
/// never interferes with the staff session.
Future<void> bootstrapAfterLogin(WidgetRef ref, AuthUser? user) async {
  if (user == null || !user.isStudent) return;
  await bootstrapMobilePush(ref);
}
