#!/usr/bin/env sh
# Blocks commits that add likely secrets or private files. Install once:
#   git config core.hooksPath scripts/security/hooks
# Never prints the matched value, only the file and rule name.
set -eu
fail=0
files=$(git diff --cached --name-only --diff-filter=ACMR)
for f in $files; do
  case "$f" in
    *.env|*.env.*) case "$f" in *.env.example) ;; *) echo "blocked: env file $f"; fail=1;; esac;;
    *.pem|*.p8|*.p12|*.jks|*.keystore|*.dump|*key.properties|*google-services.json|*GoogleService-Info.plist) echo "blocked: key/dump file $f"; fail=1;;
    apps/api/private/*|apps/api/uploads/payment-proofs/*|apps/api/uploads/assessment-submissions/*) echo "blocked: private upload $f"; fail=1;;
  esac
done
check() { rule=$1; re=$2
  if git diff --cached -U0 | grep -E '^\+' | grep -qE -- "$re"; then echo "blocked: possible $rule in staged changes"; fail=1; fi; }
check "private key" '-----BEGIN [A-Z ]*PRIVATE KEY-----'
check "OpenAI key" 'sk-(proj-)?[A-Za-z0-9_-]{30,}'
check "Google key" 'AIza[0-9A-Za-z_-]{35}'
check "GitHub token" 'gh[pousr]_[A-Za-z0-9]{36}'
check "AWS key" 'AKIA[0-9A-Z]{16}'
check "database URL with password" 'postgres(ql)?://[^:@/ ]+:[^@/ $<{]{6,}@'
check "plaintext password" '"password" *: *"[^"<$]{6,}"'
check "personal email" '[A-Za-z0-9._%+-]+@(gmail|hotmail|yahoo|outlook|icloud)\.com'
[ $fail -eq 0 ] || { echo "Commit refused. Remove the material, or use placeholders."; exit 1; }
