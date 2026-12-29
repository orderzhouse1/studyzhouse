"use client";

import { Link2, Search } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { adminFetchJson } from "@/lib/courses-client-api";
import { fmtDateTime } from "@/lib/learning-intel-admin-api";

type SupportLink = {
  linkId: string;
  status: "PENDING" | "ACTIVE" | "ENDED";
  policyVersion: number;
  createdAt: string;
  confirmedAt: string | null;
  endedAt: string | null;
  endReasonCode: string | null;
  endedBy: string | null;
  student: { id: string; fullName: string; email: string } | null;
  courseTitle: string | null;
  lastEvent: { revision: number; delivery: "PENDING" | "DELIVERED" | "DEAD"; attempts: number; lastError: string | null; qualificationStatus: string | null } | null;
};
type Overview = { enabled: boolean; delivery: { PENDING: number; DELIVERED: number; DEAD: number; oldestUndeliveredAt: string | null }; links: SupportLink[] };

const LINK_STATUS = { PENDING: "بانتظار الإكمال", ACTIVE: "نشط", ENDED: "منتهٍ" } as const;
const DELIVERY = { PENDING: "بانتظار الإرسال", DELIVERED: "وصل", DEAD: "توقف الإرسال" } as const;
const QUALIFICATION: Record<string, string> = { NOT_CONFIGURED: "غير مهيأ", NOT_STARTED: "لم يبدأ", IN_PROGRESS: "قيد التقدم", REVISION_REQUIRED: "يحتاج إعادة", QUALIFIED: "مؤهل", REVOKED: "ملغى" };
const REASONS = { USER_REQUEST: "طلب المستخدم", WRONG_ACCOUNT: "حساب خاطئ", SECURITY: "سبب أمني", ACCOUNT_CLOSED: "إغلاق الحساب", OTHER_AUTHORIZED: "سبب آخر معتمد" } as const;
const field = "h-10 rounded-xl border border-border bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const messageOf = (e: unknown) => (e instanceof Error ? e.message : "تعذّر إكمال الطلب.");

export function OrderzhouseLinksSupport(): React.ReactElement {
  const [q, setQ] = useState("");
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ending, setEnding] = useState<string | null>(null);

  const load = useCallback(async (query: string) => {
    try {
      const r = await adminFetchJson<{ data: Overview }>(`/super-admin/orderzhouse/links?q=${encodeURIComponent(query.trim())}`);
      setData(r.data);
      setError(null);
    } catch (e) {
      setError(messageOf(e));
    }
  }, []);
  useEffect(() => void load(""), [load]);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="flex items-center gap-2 text-xl font-extrabold text-heading">
          <Link2 className="h-5 w-5 text-primary" aria-hidden /> ربط OrderzHouse
        </h1>
      </header>
      {error ? <p role="alert" className="rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</p> : null}
      {data ? (
        <p className="text-sm text-muted-foreground">
          {data.enabled ? "التكامل مفعّل." : "التكامل متوقف."} أحداث وصلت: {data.delivery.DELIVERED}، بانتظار الإرسال: {data.delivery.PENDING}، توقف إرسالها:{" "}
          <span className={data.delivery.DEAD ? "font-bold text-destructive" : ""}>{data.delivery.DEAD}</span>
          {data.delivery.oldestUndeliveredAt ? `، أقدم حدث لم يصل: ${fmtDateTime(data.delivery.oldestUndeliveredAt)}` : ""}
        </p>
      ) : null}

      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void load(q);
        }}
      >
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="بريد الطالب أو معرّفه أو رقم الربط الكامل" aria-label="بحث" className={`${field} min-w-0 flex-1`} />
        <Button type="submit" variant="outline" className="gap-1">
          <Search className="h-4 w-4" aria-hidden /> بحث
        </Button>
      </form>

      {!data ? (
        error ? null : <div className="h-40 animate-pulse rounded-2xl bg-muted/30" aria-label="جارٍ التحميل" />
      ) : data.links.length === 0 ? (
        <p className="rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">لا توجد روابط مطابقة.</p>
      ) : (
        <ul className="space-y-3">
          {data.links.map((l) => (
            <li key={l.linkId} className="space-y-3 rounded-2xl border border-border bg-card p-4 text-sm shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <p className="font-bold text-heading">{l.student ? `${l.student.fullName} (${l.student.email})` : "لم يؤكد أي طالب بعد"}</p>
                  <p className="text-muted-foreground">{l.courseTitle ?? "كورس محذوف"}، الإصدار {l.policyVersion}</p>
                  <p dir="ltr" className="break-all text-end font-mono text-xs text-muted-foreground">{l.linkId}</p>
                </div>
                <div className="space-y-1 text-end">
                  <p className="font-semibold">{LINK_STATUS[l.status]}</p>
                  <p className="text-xs text-muted-foreground">{fmtDateTime(l.endedAt ?? l.confirmedAt ?? l.createdAt)}</p>
                </div>
              </div>
              {l.lastEvent ? (
                <p className="text-xs text-muted-foreground">
                  آخر حالة أُرسلت: {QUALIFICATION[l.lastEvent.qualificationStatus ?? ""] ?? "غير معروفة"} (مراجعة {l.lastEvent.revision}، {DELIVERY[l.lastEvent.delivery]}
                  {l.lastEvent.delivery !== "DELIVERED" && l.lastEvent.lastError ? `، آخر خطأ: ${l.lastEvent.lastError}` : ""})
                </p>
              ) : null}
              {l.status === "ENDED" ? (
                <p className="text-xs text-muted-foreground">
                  أنهاه {l.endedBy === "ORDERZHOUSE" ? "OrderzHouse" : "StudyzHouse"}، السبب: {REASONS[l.endReasonCode as keyof typeof REASONS] ?? "غير مذكور"}
                </p>
              ) : ending === l.linkId ? (
                <EndForm linkId={l.linkId} onCancel={() => setEnding(null)} onDone={() => (setEnding(null), void load(q))} />
              ) : (
                <Button size="sm" variant="outline" onClick={() => setEnding(l.linkId)}>
                  إنهاء الربط
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function EndForm({ linkId, onDone, onCancel }: { linkId: string; onDone: () => void; onCancel: () => void }) {
  const [reasonCode, setReason] = useState<keyof typeof REASONS>("USER_REQUEST");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function end() {
    setBusy(true);
    setError(null);
    try {
      await adminFetchJson(`/super-admin/orderzhouse/links/${linkId}/end`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reasonCode, note }) });
      onDone();
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3 rounded-xl border border-destructive/25 p-3">
      <p>إنهاء الربط نهائي ويلغي التأهيل لدى OrderzHouse. يبقى الكورس والدرجات للطالب، وأي ربط جديد يبدأ التأهيل من الصفر.</p>
      <div className="flex flex-wrap gap-2">
        <select value={reasonCode} onChange={(e) => setReason(e.target.value as keyof typeof REASONS)} aria-label="السبب" className={field}>
          {Object.entries(REASONS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="ملاحظة داخلية (لا تُرسل إلى OrderzHouse)" aria-label="ملاحظة داخلية" className={`${field} min-w-0 flex-1`} />
      </div>
      {error ? <p role="alert" className="text-destructive">{error}</p> : null}
      <div className="flex gap-2">
        <Button size="sm" variant="destructive" disabled={busy || note.trim().length < 5} onClick={() => void end()}>
          إنهاء الربط
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={onCancel}>
          إلغاء
        </Button>
      </div>
    </div>
  );
}
