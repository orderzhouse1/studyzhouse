import "../core/platform/ios_course_policy.dart";
import "../features/auth/models/auth_user.dart";

const _publicPrefixes = ["/splash", "/login", "/signup", "/forgot-password"];

bool _isPublic(String path) => _publicPrefixes.any(
  (p) => path == p || path.startsWith("$p/") || path.startsWith("$p?"),
);

bool isOpsPath(String path) => path == "/ops" || path.startsWith("/ops/");

/// Keeps each role inside its own experience. [user] is the server-validated
/// session user (from login / `/auth/me`), never an editable local flag; the
/// API still authorizes every request independently.
///
/// - No session + /ops deep link → splash (which re-validates the session).
/// - Non-staff + /ops → student landing.
/// - Staff + student-only routes → /ops (student APIs are STUDENT-only).
String? roleRedirect(String path, AuthUser? user) {
  if (_isPublic(path)) return null;
  if (isOpsPath(path)) {
    if (user == null) return "/splash";
    if (!user.isAdmin) return IosCoursePolicy.postLoginLocation;
    return null;
  }
  if (user != null && user.isAdmin) return "/ops";
  return null;
}
