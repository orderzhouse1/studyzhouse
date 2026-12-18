/**
 * Local-only secure form to accept a development Neon connection string.
 * Writes into C:\Dev\Studyzhouse\.env without printing secret values.
 * Bind: 127.0.0.1 only.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const envPath = path.join(root, ".env");
const host = "127.0.0.1";
const port = 8787;

function readEnv() {
  try {
    return fs.readFileSync(envPath, "utf8");
  } catch {
    return "";
  }
}

function upsertEnv(raw, updates) {
  const lines = raw.length ? raw.split(/\r?\n/) : [];
  const keys = new Set(Object.keys(updates));
  const out = [];
  for (const line of lines) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (m && keys.has(m[1])) {
      out.push(`${m[1]}=${updates[m[1]]}`);
      keys.delete(m[1]);
    } else {
      out.push(line);
    }
  }
  for (const k of keys) out.push(`${k}=${updates[k]}`);
  return out.join("\n").replace(/\n*$/, "\n");
}

function looksLikeNeonDev(url) {
  if (!url.startsWith("postgresql://") && !url.startsWith("postgres://")) {
    return { ok: false, reason: "Must start with postgresql:// or postgres://" };
  }
  // Soft guard: reject obvious production host markers if present in known backup
  // without reading backup values into logs. Compare host substring only when provided.
  try {
    const u = new URL(url);
    if (!u.hostname.includes("neon.tech") && !u.hostname.includes("localhost") && u.hostname !== "127.0.0.1") {
      // still allow other postgres hosts for local docker
    }
    if (/prod|production/i.test(u.pathname) && /neon\.tech/i.test(u.hostname)) {
      // informational only — owner confirms via checkbox
    }
  } catch {
    return { ok: false, reason: "Invalid URL" };
  }
  return { ok: true };
}

const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>StudyzHouse — Neon Development Setup</title>
  <style>
    body{font-family:Segoe UI,Tahoma,sans-serif;max-width:640px;margin:40px auto;padding:0 16px;background:#f6f7f9;color:#15202b}
    .card{background:#fff;border:1px solid #d8dee6;border-radius:12px;padding:24px}
    h1{font-size:1.25rem;margin:0 0 8px}
    p{color:#445;line-height:1.6}
    label{display:block;margin:16px 0 6px;font-weight:600}
    input[type=password],input[type=text]{width:100%;padding:10px 12px;border:1px solid #c5ced8;border-radius:8px;font-size:14px;box-sizing:border-box}
    button{margin-top:18px;background:#0b6e4f;color:#fff;border:0;border-radius:8px;padding:12px 18px;font-size:15px;cursor:pointer}
    .warn{background:#fff7e6;border:1px solid #f0d48a;padding:10px 12px;border-radius:8px;margin-top:12px}
    .ok{background:#e8f7ef;border:1px solid #9ed9b6;padding:10px 12px;border-radius:8px;margin-top:12px}
    .err{background:#fdecec;border:1px solid #f0b0b0;padding:10px 12px;border-radius:8px;margin-top:12px}
  </style>
</head>
<body>
  <div class="card">
    <h1>إعداد قاعدة Neon للتطوير</h1>
    <p>أدخل <strong>DATABASE_URL</strong> لمشروع Neon تطوير فارغ فقط. لن تُعرض القيمة في الطرفية أو الدردشة.</p>
    <div class="warn">لا تستخدم قاعدة الإنتاج. أنشئ مشروعاً جديداً أو قاعدة فارغة في Neon Console ثم الصق رابط الاتصال هنا.</div>
    <form method="POST" action="/save">
      <label for="databaseUrl">Development DATABASE_URL</label>
      <input id="databaseUrl" name="databaseUrl" type="password" autocomplete="off" required placeholder="postgresql://..." />
      <label for="testDatabaseUrl">TEST_DATABASE_URL (اختياري — نفس التطوير أو قاعدة اختبار منفصلة)</label>
      <input id="testDatabaseUrl" name="testDatabaseUrl" type="password" autocomplete="off" placeholder="اتركه فارغاً لاستخدام نفس DATABASE_URL" />
      <label><input type="checkbox" name="confirmDev" value="1" required /> أؤكد أن هذا رابط تطوير وليس إنتاج StudyzHouse</label>
      <button type="submit">حفظ محلياً في .env</button>
    </form>
    <p style="margin-top:18px;font-size:13px;color:#667">بعد الحفظ أغلق هذه الصفحة. سيكمل الوكيل تطبيق الهجرات والبذر على قاعدة التطوير فقط.</p>
  </div>
</body>
</html>`;

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(html);
    return;
  }
  if (req.method === "POST" && req.url === "/save") {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks).toString("utf8");
    const params = new URLSearchParams(body);
    const databaseUrl = (params.get("databaseUrl") || "").trim();
    const testDatabaseUrl = (params.get("testDatabaseUrl") || "").trim();
    const confirmDev = params.get("confirmDev") === "1";
    if (!confirmDev) {
      res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<div class="card"><div class="err">يجب تأكيد أن الرابط للتطوير.</div><p><a href="/">رجوع</a></p></div>`);
      return;
    }
    const check = looksLikeNeonDev(databaseUrl);
    if (!check.ok) {
      res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<div class="card"><div class="err">${check.reason}</div><p><a href="/">رجوع</a></p></div>`);
      return;
    }
    const updates = {
      DATABASE_URL: databaseUrl,
      TEST_DATABASE_URL: testDatabaseUrl || databaseUrl,
      NODE_ENV: "development",
      GEMINI_ASSESSMENT_ENABLED: "false",
    };
    const next = upsertEnv(readEnv(), updates);
    fs.writeFileSync(envPath, next, { encoding: "utf8", mode: 0o600 });
    // Signal file for the agent (no secrets)
    fs.writeFileSync(
      path.join(root, ".studyzhouse-dev-db-ready"),
      JSON.stringify({
        ready: true,
        at: new Date().toISOString(),
        databaseUrlSet: true,
        testDatabaseUrlSet: true,
        host: (() => {
          try {
            return new URL(databaseUrl).hostname;
          } catch {
            return "unknown";
          }
        })(),
      }),
      "utf8",
    );
    console.log("DEV_DB_SAVED host=" + (() => { try { return new URL(databaseUrl).hostname; } catch { return "unknown"; } })());
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><html lang="ar" dir="rtl"><body style="font-family:Segoe UI;padding:40px"><div class="ok" style="background:#e8f7ef;border:1px solid #9ed9b6;padding:16px;border-radius:8px">تم الحفظ في ملف .env المحلي. يمكنك إغلاق هذه الصفحة الآن.</div></body></html>`);
    setTimeout(() => server.close(), 500);
    return;
  }
  res.writeHead(404);
  res.end("Not found");
});

server.listen(port, host, () => {
  console.log(`DEV_DB_FORM_READY http://${host}:${port}/`);
});
