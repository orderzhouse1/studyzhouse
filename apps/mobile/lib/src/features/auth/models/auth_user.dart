/// Mirrors API `authUserSchema` — hand-written for Phase 1; migrate to freezed in Phase 2.
class AuthUser {
  const AuthUser({
    required this.id,
    required this.fullName,
    required this.email,
    required this.role,
    required this.status,
    this.avatarUrl,
  });

  final String id;
  final String fullName;
  final String email;
  final String role;
  final String status;
  final String? avatarUrl;

  bool get isStudent => role == "STUDENT";

  /// Staff roles — trusted from `/auth/me` / login response only. Every admin
  /// endpoint is still authorized server-side; this only selects the UI shell.
  bool get isAdmin => role == "ADMIN" || role == "SUPER_ADMIN";

  bool get isSuperAdmin => role == "SUPER_ADMIN";

  /// Roles that may sign in to the mobile app.
  bool get canUseMobileApp => isStudent || isAdmin;

  factory AuthUser.fromJson(Map<String, dynamic> json) {
    return AuthUser(
      id: json["id"] as String,
      fullName: json["fullName"] as String,
      email: json["email"] as String,
      role: json["role"] as String,
      status: json["status"] as String,
      avatarUrl: json["avatarUrl"] as String?,
    );
  }

  Map<String, dynamic> toJson() => {
    "id": id,
    "fullName": fullName,
    "email": email,
    "role": role,
    "status": status,
    "avatarUrl": avatarUrl,
  };
}
