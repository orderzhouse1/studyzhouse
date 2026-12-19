"use client";

import { Loader2, Power, ShieldAlert, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { practicalApi, type AiActivation } from "@/lib/learning-intel-admin-api";
import { cn } from "@/lib/utils";

type State = Awaited<ReturnType<typeof practicalApi.activation>>;

const CHECKS: { key: keyof AiActivation["attestations"]; label: string; hint: string }[] = [
  {
    key: "dataProcessingTermsConfirmed",
    label: "شروط معالجة البيانات تسمح بإرسال حلول الطلاب",
    hint: "مثلًا: مشروع Gemini على الخطة المدفوعة حيث لا يُستخدم المحتوى لتحسين منتجات Google. الخطة المجانية تسمح باستخدامه.",
  },
  {
    key: "ageAndRegionConfirmed",
    label: "أعمار الطلاب ومناطقهم ضمن الأهلية المسموح بها في شروط المزوّد",
    hint: "راجع الحد الأدنى للعمر والدول المدعومة في شروط Gemini API.",
  },
  {
    key: "spendingAuthorized",
    label: "مالك مشروع الـ API يوافق على الإنفاق حتى السقف الشهري أدناه",
    hint: "السقف يُطبّق داخل التطبيق ولا يغني عن حدود الإنفاق لدى المزوّد.",
  },
];

/** Real AI grading switch. SUPER_ADMIN can change it (no deployment needed); ADMIN sees it read-only. */
export function AiActivationCard({ canEdit, onChanged }: { canEdit: boolean; onChanged?: () => void }) {
  const [s, setS] = useState<State | null>(null);
  const [form, setForm] = useState<{ attestations: AiActivation["attestations"]; budget: string; note: string }>({
    attestations: { dataProcessingTermsConfirmed: false, ageAndRegionConfirmed: false, spendingAuthorized: false },
    budget: "",
    note: "",
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function load() {
    const r = await practicalApi.activation();
    setS(r);
    setForm({ attestations: r.attestations, budget: r.monthlyBudgetUsd != null ? String(r.monthlyBudgetUsd) : "", note: r.note ?? "" });
  }
  useEffect(() => {
    void load().catch(() => setMsg({ ok: false, text: "تعذّر تحميل حالة التفعيل." }));
  }, []);

  async function save(enabled: boolean) {
    setBusy(true);
    setMsg(null);
    try {
      await practicalApi.setActivation({
        enabled,
        attestations: form.attestations,
        monthlyBudgetUsd: form.budget.trim() ? Number(form.budget) : null,
        note: form.note.trim() || null,
      });
      await load();
      onChanged?.();
      setMsg({ ok: true, text: enabled ? "تم تفعيل التقييم الحقيقي ضمن السقف الشهري." : "تم إيقاف التقييم الحقيقي. لن تُرسل حلول جديدة لأي مزوّد." });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "تعذّر الحفظ." });
    } finally {
      setBusy(false);
    }
  }

  if (!s) return <div className="h-20 animate-pulse rounded-xl bg-muted/30" />;
  const allChecked = Object.values(form.attestations).every(Boolean);
  const budgetOk = Number(form.budget) > 0;

  return (
    <section className={cn("space-y-3 rounded-2xl border p-4", s.active ? "border-emerald-300 bg-emerald-50/50" : "border-amber-300 bg-amber-50/60")} dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-bold text-heading">
          {s.active ? <ShieldCheck className="h-4 w-4 text-emerald-700" /> : <ShieldAlert className="h-4 w-4 text-amber-700" />}
          تفعيل التقييم الآلي الحقيقي لحلول الطلاب
        </h2>
        <span className={cn("rounded-full px-2 py-0.5 text-xs font-bold", s.active ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900")}>
          {s.active ? "مُفعّل" : "متوقف"}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        النموذج: <span className="font-mono">{s.model ?? "—"}</span> · السقف الشهري الأعلى المسموح من الخادم: {s.envCeilingUsd != null ? `$${s.envCeilingUsd}` : "غير مضبوط"}
        {s.updatedAt ? ` · آخر تغيير: ${new Date(s.updatedAt).toLocaleString("ar")}` : ""}
      </p>
      {!s.active ? (
        <p className="text-xs text-amber-900">
          ما دام التقييم متوقفًا: لا يستطيع الطلاب رفع حلول للمهام المقيّمة آليًا، ويرون رسالة توضيحية، ولا تُحتسب أي محاولة ولا تُصدر أي درجة.
        </p>
      ) : null}

      <fieldset disabled={!canEdit || busy} className="space-y-2">
        {CHECKS.map((c) => (
          <label key={c.key} className="flex items-start gap-2 text-xs">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={form.attestations[c.key]}
              onChange={(e) => setForm({ ...form, attestations: { ...form.attestations, [c.key]: e.target.checked } })}
            />
            <span>
              <span className="font-semibold text-heading">{c.label}</span>
              <span className="block text-[0.6875rem] text-muted-foreground">{c.hint}</span>
            </span>
          </label>
        ))}
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs">
            <span className="block font-semibold">السقف الشهري (دولار)</span>
            <input type="number" min="0.01" step="0.01" value={form.budget} onChange={(e) => setForm({ ...form, budget: e.target.value })} className="mt-1 h-8 w-28 rounded-lg border border-border bg-background px-2 text-sm" />
          </label>
          <label className="min-w-[16rem] flex-1 text-xs">
            <span className="block font-semibold">ملاحظة (من وافق ولماذا)</span>
            <input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={1000} className="mt-1 h-8 w-full rounded-lg border border-border bg-background px-2 text-sm" />
          </label>
        </div>
      </fieldset>

      {canEdit ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={busy || !allChecked || !budgetOk} onClick={() => void save(true)}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Power className="h-3.5 w-3.5" />} تفعيل
          </Button>
          {s.enabled ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void save(false)}>
              إيقاف
            </Button>
          ) : null}
        </div>
      ) : (
        <p className="text-[0.6875rem] text-muted-foreground">التفعيل والإيقاف متاحان لمدير النظام (SUPER_ADMIN) فقط.</p>
      )}
      {msg ? <p className={cn("text-xs", msg.ok ? "text-emerald-700" : "text-destructive")}>{msg.text}</p> : null}
    </section>
  );
}
