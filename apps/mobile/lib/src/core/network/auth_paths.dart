/// Public auth endpoints — no Bearer token attached; 401 does not clear session.
bool isPublicAuthPath(String path) {
  const public = [
    "/auth/login",
    "/auth/signup/request-otp",
    "/auth/signup/verify-otp",
    "/auth/signup/resend-otp",
    "/auth/forgot-password/request-otp",
    "/auth/forgot-password/verify-otp",
    "/auth/forgot-password/resend-otp",
  ];
  for (final p in public) {
    if (path.contains(p)) return true;
  }
  return false;
}

bool shouldHandleUnauthorized401(String path, int? statusCode) {
  return shouldClearSessionOnAuthError(path, statusCode);
}

/// Clears local session when a protected route returns 401/403.
bool shouldClearSessionOnAuthError(String path, int? statusCode) {
  if (statusCode != 401 && statusCode != 403) return false;
  if (isPublicAuthPath(path)) return false;
  // A 403 from a staff endpoint means "this role lacks permission" (e.g. ADMIN
  // calling a SUPER_ADMIN-only route) — the session itself is still valid.
  if (statusCode == 403 && isStaffPath(path)) return false;
  return true;
}

/// Admin / super-admin API paths.
bool isStaffPath(String path) {
  return path.contains("/admin/") ||
      path.endsWith("/admin") ||
      path.contains("/super-admin");
}
