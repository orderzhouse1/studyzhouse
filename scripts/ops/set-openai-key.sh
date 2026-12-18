#!/usr/bin/env bash
# Owner-run: stores the OpenAI project key for practical grading without echoing it,
# without shell history, and without passing it on any command line.
#   ssh root@SERVER 'bash /root/studyzhouse/scripts/ops/set-openai-key.sh'   (then paste when asked)
set -euo pipefail
ENV_FILE="${ENV_FILE:-/root/studyzhouse/.env}"
umask 077
read -r -s -p "Paste the OpenAI project API key (input hidden): " KEY; echo
[[ "$KEY" =~ ^sk-[A-Za-z0-9_-]{20,}$ ]] || { echo "That does not look like an OpenAI key. Nothing changed."; exit 1; }
# Verify the key works (lists models; the key is sent only to api.openai.com via a header file).
HDR=$(mktemp); trap 'rm -f "$HDR"' EXIT
printf 'Authorization: Bearer %s\n' "$KEY" > "$HDR"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -H @"$HDR" https://api.openai.com/v1/models)
[[ "$CODE" == "200" ]] || { echo "OpenAI rejected the key (HTTP $CODE). Nothing changed."; exit 1; }
cp "$ENV_FILE" "/root/backups/env.before-openai-$(date -u +%Y%m%dT%H%M%SZ)"
chmod 600 /root/backups/env.before-openai-*
tmp=$(mktemp)
grep -v '^OPENAI_API_KEY=' "$ENV_FILE" > "$tmp" || true
printf 'OPENAI_API_KEY=%s\n' "$KEY" >> "$tmp"
cat "$tmp" > "$ENV_FILE"; rm -f "$tmp"; chmod 600 "$ENV_FILE"
unset KEY
echo "Key stored in $ENV_FILE (not shown). Model selection and restart are done separately."
