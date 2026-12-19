# Apple IAP key rotation (App Store Server API)

Status: **prepared, not executed.** The existing key must not be revoked without explicit owner authorization.

## Why

The production `APPLE_IAP_PRIVATE_KEY` (.p8 contents) was displayed once in an internal tooling session
(not committed to GitHub: the repository history contains only the `\n...\n` placeholder in
`docs/APPLE_IAP_IMPLEMENTATION.md`). Treat it as exposed and rotate it.

## What uses the key

- Only the API server: `apps/api/src/lib/appleAppStoreServer.ts` signs ES256 JWTs with
  `APPLE_IAP_ISSUER_ID`, `APPLE_IAP_KEY_ID`, `APPLE_IAP_PRIVATE_KEY` to call
  `GET /inApps/v1/transactions/{transactionId}` on the App Store Server API.
- The iOS app does **not** embed this key. Rotation needs no app release and does not affect
  existing purchases, receipts, entitlements or StoreKit on devices.
- `APPLE_IAP_ISSUER_ID` and `APPLE_IAP_ENVIRONMENT` do not change.

## Procedure (owner + operator, ~15 minutes)

1. **Owner — create the new key.** App Store Connect → Users and Access → Integrations →
   In-App Purchase → Generate In-App Purchase Key. Name it e.g. `studyzhouse-server-2026-12`.
   Note the new **Key ID**. Download the `.p8` file (it can be downloaded only once). Do not
   revoke the old key yet.
2. **Operator — install the new key without exposing it.** Use the one-time localhost entry
   page approach used for the OpenAI/Gemini keys (127.0.0.1 only, one-time token, key sent over
   SSH stdin, never printed or logged). It must:
   - back up `/root/studyzhouse/.env` (mode 600),
   - replace `APPLE_IAP_KEY_ID` and the multiline quoted `APPLE_IAP_PRIVATE_KEY` value while
     preserving every other variable (including other multiline values),
   - keep `.env` at mode 600.
3. **Operator — apply.** `docker compose up -d --no-deps api` (uploads and private files are host
   bind mounts under `/srv/studyzhouse`, so recreation is safe). Check `/api/v1/health` = 200.
4. **Operator — verify with a real lookup.** Inside the API container, call the transaction
   lookup for one known production transaction id (from `ApplePurchase`/purchases table) using
   the app's own client; expect HTTP 200 and the expected `productId`. An `APPLE_IAP_AUTH_FAILED`
   (401) means the Key ID / key pair is wrong: restore the `.env` backup and recreate the API.
5. **Owner — revoke the old key** in App Store Connect only after step 4 succeeds. This is
   irreversible.
6. **Operator — re-verify** step 4 after revocation, then delete the downloaded `.p8` from the
   owner's machine (or move it into the password manager) and record the rotation date.

## Rollback

Until step 5, rollback is restoring the `.env` backup and recreating the API container. After
step 5 the old key no longer works, so step 4 must pass first.
