"use client";

import { Loader2, ShieldAlert, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";

import { practicalApi } from "@/lib/learning-intel-admin-api";
import { cn } from "@/lib/utils";

type State = Awaited<ReturnType<typeof practicalApi.activation>>;

/** Real AI grading ON/OFF switch. SUPER_ADMIN can change it (no deployment needed); ADMIN sees it read-only. */
export function AiActivationCard({ canEdit, onChanged }: { canEdit: boolean; onChanged?: () => void }) {
  const [s, setS] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function load() {
    setS(await practicalApi.activation());
  }
  useEffect(() => {
    void load().catch(() => setMsg({ ok: false, text: "تعذّر تحميل حالة التقييم الآلي." }));
  }, []);

  async function toggle() {
    if (!s || !canEdit || busy) return;
    const next = !s.enabled;
    setBusy(true);
    setMsg(null);
    try {
      await practicalApi.setActivation(next);
      await load();
      onChanged?.();
      setMsg({ ok: true, text: next ? "تم تشغيل التقييم الآلي. يستطيع الطلاب الآن رفع حلولهم." : "تم إيقاف التقييم الآلي. لن تُرسل حلول جديدة للتقييم." });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "تعذّر الحفظ." });
    } finally {
      setBusy(false);
    }
  }

  if (!s) {
    return msg ? <p className="text-xs text-destructive">{msg.text}</p> : <div className="h-16 animate-pulse rounded-2xl bg-muted" aria-busy="true" />;
  }
  const on = s.enabled;

  return (
    <section className={cn("rounded-2xl border p-4", on ? "border-emerald-300 bg-emerald-50/50" : "border-amber-300 bg-amber-50/60")} dir="rtl">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-bold text-heading">
            {on ? <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-700" /> : <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" />}
            التقييم الآلي لحلول الطلاب (Gemini)
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {on ? "مُشغّل: تُقيَّم الحلول المرفوعة آليًا من 100." : "متوقف: لا يستطيع الطلاب رفع حلول المهام المقيّمة آليًا، ولا تُحتسب أي محاولة."}
            <span className="ms-1">
              النموذج: <span className="font-mono" dir="ltr">{s.model ?? "—"}</span>
              {s.updatedAt ? ` · آخر تغيير: ${new Date(s.updatedAt).toLocaleString("ar")}` : ""}
            </span>
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="تشغيل التقييم الآلي"
          disabled={!canEdit || busy}
          onClick={() => void toggle()}
          className={cn(
            "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed",
            on ? "bg-emerald-600" : "bg-muted-foreground/40",
            !canEdit && "opacity-60",
          )}
        >
          <span className={cn("inline-block h-5 w-5 rounded-full bg-white shadow transition-transform", on ? "-translate-x-6" : "-translate-x-1")} />
          {busy ? <Loader2 className="absolute inset-0 m-auto h-3.5 w-3.5 animate-spin text-white" /> : null}
        </button>
      </div>
      {!canEdit ? <p className="mt-2 text-[0.6875rem] text-muted-foreground">التشغيل والإيقاف متاحان لمدير النظام (SUPER_ADMIN) فقط.</p> : null}
      {msg ? <p className={cn("mt-2 text-xs", msg.ok ? "text-emerald-700" : "text-destructive")}>{msg.text}</p> : null}
    </section>
  );
}
