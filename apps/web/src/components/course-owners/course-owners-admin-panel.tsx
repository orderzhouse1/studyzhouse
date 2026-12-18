"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AdminApiError, adminFetchJson } from "@/lib/courses-client-api";
import {
  formatOwnerPercent,
  hypotheticalSplit,
  ownerPercentToRate,
  rateToOwnerPercent,
} from "@/lib/course-owner-rates";

const API = "/admin/course-owners";

type OwnerStatus = "ACTIVE" | "SUSPENDED" | "REVOKED";
type OwnerListItem = {
  profileId: string;
  status: OwnerStatus;
  user: { id: string; fullName: string; email: string; role: string };
  courses: Array<{ id: string; title: string }>;
};
type StudentHit = { id: string; fullName: string; email: string };
type CourseHit = { id: string; title: string; slug: string; status: string };
type Agreement = {
  id: string;
  courseId: string | null;
  companySourcedOwnerRate: string;
  ownerSourcedOwnerRate: string;
  effectiveFrom: string;
  supersededAt: string | null;
  reason: string;
  createdById: string;
};
type Assignment = {
  courseId: string;
  title: string;
  slug: string;
  courseStatus: string;
  active: boolean;
  referralUrl: string | null;
};
type Allocation = {
  id: string;
  courseId: string;
  kind: string;
  ownerAmount: string | null;
  ledgerStatus: string;
  sourceChannel: string;
};
type Correction = {
  id: string;
  reason: string;
  evidence: string;
  actorId: string;
  createdAt: string;
  previousChannel: string;
  nextChannel: string;
};
type OwnerDetail = {
  profile: {
    id: string;
    status: OwnerStatus;
    statusReason: string | null;
    user: { id: string; fullName: string; email: string; role: string };
  };
  assignments: Assignment[];
  agreements: Agreement[];
  allocations: Allocation[];
  corrections: Correction[];
};

type Envelope<T> = { success: true; data: T };

const OWNER_LABEL: Record<OwnerStatus, string> = {
  ACTIVE: "نشط",
  SUSPENDED: "موقوف",
  REVOKED: "مسحوب",
};
const COURSE_LABEL: Record<string, string> = {
  PUBLISHED: "منشور",
  DRAFT: "مسودة",
  ARCHIVED: "مؤرشف",
};

function currentAgreement(agreements: Agreement[], courseId: string | null): Agreement | null {
  return agreements.find((row) => row.courseId === courseId && !row.supersededAt) ?? null;
}

async function load<T>(path: string): Promise<T> {
  const json = await adminFetchJson<Envelope<T>>(path);
  return json.data;
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const json = await adminFetchJson<Envelope<T>>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return json.data;
}

export function CourseOwnersAdminPanel(): React.ReactElement {
  const [owners, setOwners] = useState<OwnerListItem[]>([]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"ALL" | OwnerStatus>("ALL");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<OwnerDetail | null>(null);
  const [courses, setCourses] = useState<CourseHit[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [promoteOpen, setPromoteOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [rateTarget, setRateTarget] = useState<string | null | undefined>(undefined);
  const [auditOpen, setAuditOpen] = useState(false);

  const queryRef = useRef(query);
  queryRef.current = query;
  const refreshOwners = useCallback(async (search = queryRef.current) => {
    const data = await load<OwnerListItem[]>(`${API}${search.trim() ? `?q=${encodeURIComponent(search.trim())}` : ""}`);
    setOwners(data);
  }, []);

  const openOwner = useCallback(async (userId: string) => {
    setSelectedId(userId);
    const data = await load<OwnerDetail>(`${API}/${userId}`);
    setDetail(data);
  }, []);

  useEffect(() => {
    void refreshOwners("").catch((err: unknown) => {
      setError(err instanceof AdminApiError ? err.message : "تعذّر تحميل المالكين.");
    });
    void load<CourseHit[]>(`${API}/courses`).then(setCourses).catch(() => undefined);
  }, [refreshOwners]);

  async function run(action: () => Promise<void>, success: string): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
      await refreshOwners();
      if (selectedId) await openOwner(selectedId);
      setNotice(success);
    } catch (err) {
      if (err instanceof AdminApiError) setError(err.message);
      else if (err instanceof Error && err.message !== "CANCELLED") setError("تعذّر التنفيذ.");
    } finally {
      setBusy(false);
    }
  }

  const visible = owners.filter((owner) => status === "ALL" || owner.status === status);
  const activeAssignments = detail?.assignments.filter((row) => row.active) ?? [];
  const defaultAgreement = detail ? currentAgreement(detail.agreements, null) : null;

  return (
    <div dir="rtl" className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-heading">إدارة أصحاب الدورات</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            عيّن الدورات واضبط نسب المشاركة. التغيير يسري على المبيعات الجديدة فقط.
          </p>
        </div>
        <button type="button" className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground" onClick={() => setPromoteOpen(true)}>
          إضافة صاحب دورة
        </button>
      </header>

      {notice ? <p className="rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-sm">{notice}</p> : null}
      {error ? <p className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">{error}</p> : null}

      <div className="grid items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
        <section className="rounded-2xl border border-border bg-card p-3">
          <label className="block text-sm font-medium" htmlFor="owner-search">بحث بالاسم أو البريد</label>
          <input
            id="owner-search"
            className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
            value={query}
            onChange={(event) => {
              const value = event.target.value;
              setQuery(value);
              void refreshOwners(value).catch(() => undefined);
            }}
          />
          <div className="mt-3 flex flex-wrap gap-1" role="tablist" aria-label="حالة المالك">
            {([
              ["ALL", "الكل"],
              ["ACTIVE", "نشط"],
              ["SUSPENDED", "موقوف"],
              ["REVOKED", "مسحوب"],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`rounded-full px-3 py-1 text-xs font-semibold ${status === value ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}
                onClick={() => setStatus(value)}
              >
                {label}
              </button>
            ))}
          </div>
          {visible.length > 0 ? <p className="mt-3 text-xs text-muted-foreground">{visible.length} مالك</p> : null}
          <ul className="mt-2 max-h-[70vh] space-y-2 overflow-auto">
            {visible.map((owner) => (
              <li key={owner.profileId}>
                <button
                  type="button"
                  className={`w-full rounded-xl border px-3 py-2 text-start ${selectedId === owner.user.id ? "border-primary bg-primary/5" : "border-border"}`}
                  onClick={() => void openOwner(owner.user.id).catch((err: unknown) => setError(err instanceof AdminApiError ? err.message : "تعذّر فتح المالك."))}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{owner.user.fullName}</span>
                    <StatusPill status={owner.status} />
                  </span>
                  <span className="mt-1 block truncate text-xs text-muted-foreground" dir="ltr">{owner.user.email}</span>
                  <span className="mt-1 block text-xs">{owner.courses.length} دورة مرتبطة</span>
                </button>
              </li>
            ))}
            {visible.length === 0 ? <li className="px-2 py-6 text-center text-sm text-muted-foreground">لا يوجد مالكون مطابقون.</li> : null}
          </ul>
        </section>

        <section className="min-w-0 space-y-4">
          {!detail || !selectedId ? (
            <div className="rounded-2xl border border-dashed border-border px-4 py-16 text-center text-sm text-muted-foreground">
              اختر مالكًا من القائمة لإدارة دوراته ونسبه.
            </div>
          ) : (
            <>
              <article className="rounded-2xl border border-border bg-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-bold">{detail.profile.user.fullName}</h2>
                    <p className="text-sm text-muted-foreground" dir="ltr">{detail.profile.user.email}</p>
                    <p className="mt-2 text-sm">الدورات المرتبطة: {activeAssignments.length}</p>
                    <p className="mt-1 text-sm">
                      النسب الافتراضية: عميل الشركة {formatOwnerPercent(defaultAgreement?.companySourcedOwnerRate)} للمالك
                      {" · "}
                      عميل المالك {formatOwnerPercent(defaultAgreement?.ownerSourcedOwnerRate)} للمالك
                    </p>
                  </div>
                  <StatusPill status={detail.profile.status} />
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" className="rounded-xl border border-border px-3 py-2 text-sm" disabled={busy} onClick={() => setRateTarget(null)}>تعديل النسب الافتراضية</button>
                  {detail.profile.status !== "ACTIVE" ? (
                    <button type="button" className="rounded-xl border border-border px-3 py-2 text-sm" disabled={busy} onClick={() => void run(() => withReason((reason) => post(`${API}/${selectedId}/reactivate`, { reason }).then(() => undefined)), "تمت إعادة التفعيل.")}>إعادة التفعيل</button>
                  ) : (
                    <button type="button" className="rounded-xl border border-border px-3 py-2 text-sm" disabled={busy} onClick={() => void run(() => withReason((reason) => post(`${API}/${selectedId}/suspend`, { reason }).then(() => undefined)), "تم إيقاف صلاحية المالك.")}>إيقاف</button>
                  )}
                  <button type="button" className="rounded-xl border border-destructive/40 px-3 py-2 text-sm text-destructive" disabled={busy} onClick={() => void run(async () => { if (!window.confirm("سحب صلاحية مالك الدورة؟ سيبقى حسابه طالبًا.")) throw new Error("CANCELLED"); await withReason((reason) => post(`${API}/${selectedId}/revoke`, { reason }).then(() => undefined)); }, "تم سحب الصلاحية.")}>سحب الصلاحية</button>
                </div>
              </article>

              <article className="rounded-2xl border border-border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-lg font-bold">الدورات المرتبطة بهذا المالك</h3>
                  <button type="button" className="rounded-xl bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground" onClick={() => setAssignOpen(true)}>ربط دورة جديدة</button>
                </div>
                {activeAssignments.length === 0 ? (
                  <p className="mt-6 text-sm text-muted-foreground">لا توجد دورات مرتبطة بهذا المالك</p>
                ) : (
                  <ul className="mt-4 grid gap-3">
                    {activeAssignments.map((course) => {
                      const override = currentAgreement(detail.agreements, course.courseId);
                      const applied = override ?? defaultAgreement;
                      const specific = Boolean(override);
                      const sales = detail.allocations.filter((row) => row.courseId === course.courseId && row.kind === "SALE" && row.ledgerStatus !== "VOID");
                      const earned = sales.reduce((sum, row) => sum + Number(row.ownerAmount ?? 0), 0);
                      return (
                        <li key={course.courseId} className="rounded-xl border border-border p-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <p className="font-bold">{course.title}</p>
                              <p className="text-xs text-muted-foreground">{COURSE_LABEL[course.courseStatus] ?? course.courseStatus} · {course.courseId}</p>
                            </div>
                            <span className="rounded-full bg-muted px-2 py-1 text-xs">{specific ? "نسب خاصة بالدورة" : "النسب الافتراضية"}</span>
                          </div>
                          <p className="mt-2 text-sm">عميل من طرف الشركة: المالك {formatOwnerPercent(applied?.companySourcedOwnerRate)} / المنصة {complement(applied?.companySourcedOwnerRate)}</p>
                          <p className="text-sm">عميل من طرف صاحب الدورة: المالك {formatOwnerPercent(applied?.ownerSourcedOwnerRate)} / المنصة {complement(applied?.ownerSourcedOwnerRate)}</p>
                          <p className="mt-1 text-xs text-muted-foreground">مبيعات مسجّلة: {sales.length} · حصة محتسبة: {earned.toFixed(3)} JOD</p>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button type="button" className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold" onClick={() => setRateTarget(course.courseId)}>إدارة النسب</button>
                            <button type="button" className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold" disabled={!course.referralUrl} onClick={() => void navigator.clipboard.writeText(course.referralUrl ?? "").then(() => setNotice("تم نسخ رابط المالك."))}>نسخ رابط المالك</button>
                            <button type="button" className="rounded-lg border border-destructive/40 px-3 py-1.5 text-xs font-semibold text-destructive" disabled={busy} onClick={() => void run(async () => { if (!window.confirm(`إلغاء ربط «${course.title}»؟`)) throw new Error("CANCELLED"); await withReason((reason) => post(`${API}/${selectedId}/assignments/${course.courseId}/unassign`, { reason }).then(() => undefined)); }, "تم إلغاء الربط.")}>إلغاء الربط</button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </article>

              <article className="rounded-2xl border border-border bg-card">
                <button type="button" className="flex w-full items-center justify-between px-4 py-3 text-sm font-bold" aria-expanded={auditOpen} onClick={() => setAuditOpen((open) => !open)}>
                  سجل التعديلات
                  <span className="text-muted-foreground">{auditOpen ? "إخفاء" : "عرض"}</span>
                </button>
                {auditOpen ? (
                  <ul className="space-y-2 border-t border-border px-4 py-3 text-sm">
                    {detail.agreements.slice(0, 8).map((row) => (
                      <li key={row.id}>
                        {row.courseId ? "نسب دورة" : "نسب افتراضية"} · شركة {formatOwnerPercent(row.companySourcedOwnerRate)} · مالك {formatOwnerPercent(row.ownerSourcedOwnerRate)} · {row.reason} · {row.effectiveFrom.slice(0, 10)}
                        {row.supersededAt ? " · مؤرشفة" : " · سارية"}
                      </li>
                    ))}
                    {detail.corrections.slice(0, 6).map((row) => (
                      <li key={row.id}>{row.createdAt.slice(0, 10)} · {row.previousChannel} → {row.nextChannel} · {row.reason}</li>
                    ))}
                    {detail.agreements.length === 0 && detail.corrections.length === 0 ? <li className="text-muted-foreground">لا توجد تعديلات بعد.</li> : null}
                  </ul>
                ) : null}
              </article>
            </>
          )}
        </section>
      </div>

      {promoteOpen ? (
        <PromoteDialog
          busy={busy}
          onClose={() => setPromoteOpen(false)}
          onSubmit={(userId, reason) => void run(async () => { await post(`${API}/promote`, { userId, reason }); setPromoteOpen(false); }, "تمت إضافة صاحب الدورة.")}
        />
      ) : null}
      {assignOpen && selectedId ? (
        <AssignDialog
          courses={courses}
          assignedIds={new Set(activeAssignments.map((row) => row.courseId))}
          busy={busy}
          onClose={() => setAssignOpen(false)}
          onSubmit={(courseId, reason) => void run(async () => { await post(`${API}/${selectedId}/assignments`, { courseId, reason }); setAssignOpen(false); }, "تم ربط الدورة وظهرَت في القائمة.")}
        />
      ) : null}
      {rateTarget !== undefined && selectedId && detail ? (
        <RateDialog
          courseTitle={rateTarget ? activeAssignments.find((row) => row.courseId === rateTarget)?.title ?? "" : null}
          initial={rateTarget ? currentAgreement(detail.agreements, rateTarget) ?? defaultAgreement : defaultAgreement}
          busy={busy}
          onClose={() => setRateTarget(undefined)}
          onSubmit={(companyPercent, ownerPercent, reason) => void run(async () => {
            await post(`${API}/${selectedId}/agreements`, {
              courseId: rateTarget,
              companySourcedOwnerRate: ownerPercentToRate(companyPercent),
              ownerSourcedOwnerRate: ownerPercentToRate(ownerPercent),
              reason,
            });
            setRateTarget(undefined);
          }, "حُفظت النسب الجديدة للمبيعات القادمة.")}
        />
      ) : null}
    </div>
  );
}

function StatusPill({ status }: { status: OwnerStatus }): React.ReactElement {
  const tone = status === "ACTIVE" ? "bg-primary/15 text-primary" : status === "SUSPENDED" ? "bg-amber-100 text-amber-800" : "bg-muted text-muted-foreground";
  return <span className={`rounded-full px-2 py-1 text-xs font-bold ${tone}`}>{OWNER_LABEL[status]}</span>;
}

function complement(rate: string | null | undefined): string {
  const percent = rateToOwnerPercent(rate);
  if (percent == null) return "—";
  const company = Math.round((100 - percent) * 10) / 10;
  return Number.isInteger(company) ? `${company}%` : `${company.toFixed(1)}%`;
}

async function withReason(action: (reason: string) => Promise<void>): Promise<void> {
  const reason = window.prompt("سبب التعديل", "");
  if (!reason || reason.trim().length < 3) throw new Error("CANCELLED");
  if (!window.confirm("تأكيد حفظ هذا التعديل؟ المبيعات السابقة تبقى على نسبها المثبتة.")) throw new Error("CANCELLED");
  await action(reason.trim());
}

function PromoteDialog({ busy, onClose, onSubmit }: { busy: boolean; onClose: () => void; onSubmit: (userId: string, reason: string) => void }): React.ReactElement {
  const [q, setQ] = useState("");
  const [students, setStudents] = useState<StudentHit[]>([]);
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (q.trim().length < 2) { setStudents([]); return; }
    const timer = setTimeout(() => { void load<StudentHit[]>(`${API}/students?q=${encodeURIComponent(q.trim())}`).then(setStudents).catch(() => undefined); }, 250);
    return () => clearTimeout(timer);
  }, [q]);
  return (
    <Modal title="إضافة صاحب دورة" onClose={onClose}>
      <label className="text-sm font-medium" htmlFor="student-search">طالب موجود</label>
      <input id="student-search" className="mt-1 w-full rounded-xl border border-border px-3 py-2" value={q} onChange={(event) => setQ(event.target.value)} placeholder="الاسم أو البريد" />
      <label className="mt-3 block text-sm font-medium" htmlFor="promote-reason">سبب الترقية</label>
      <input id="promote-reason" className="mt-1 w-full rounded-xl border border-border px-3 py-2" value={reason} onChange={(event) => setReason(event.target.value)} />
      <ul className="mt-3 max-h-64 space-y-2 overflow-auto">
        {students.map((student) => (
          <li key={student.id}>
            <button type="button" className="w-full rounded-xl border border-border px-3 py-2 text-start text-sm" disabled={busy || reason.trim().length < 3} onClick={() => { if (window.confirm(`ترقية ${student.fullName} إلى صاحب دورة؟ سيبقى طالبًا.`)) onSubmit(student.id, reason.trim()); }}>
              <span className="font-semibold">{student.fullName}</span>
              <span className="mt-1 block text-xs text-muted-foreground" dir="ltr">{student.email}</span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function AssignDialog({ courses, assignedIds, busy, onClose, onSubmit }: { courses: CourseHit[]; assignedIds: Set<string>; busy: boolean; onClose: () => void; onSubmit: (courseId: string, reason: string) => void }): React.ReactElement {
  const [q, setQ] = useState("");
  const [reason, setReason] = useState("ربط تشغيلي");
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (needle.length < 2) return [];
    return courses.filter((course) => course.title.toLowerCase().includes(needle) || course.id.toLowerCase().includes(needle)).slice(0, 20);
  }, [courses, q]);
  return (
    <Modal title="ربط دورة جديدة" onClose={onClose}>
      <label className="text-sm font-medium" htmlFor="course-search">ابحث بالاسم أو المعرّف</label>
      <input id="course-search" className="mt-1 w-full rounded-xl border border-border px-3 py-2" value={q} onChange={(event) => setQ(event.target.value)} />
      <ul className="mt-3 max-h-80 space-y-2 overflow-auto">
        {filtered.map((course) => {
          const taken = assignedIds.has(course.id);
          return (
            <li key={course.id} className="rounded-xl border border-border p-3 text-sm">
              <p className="font-semibold">{course.title}</p>
              <p className="text-xs text-muted-foreground">{COURSE_LABEL[course.status] ?? course.status} · {taken ? "مرتبطة بهذا المالك" : "متاحة للربط"} · {course.id}</p>
              <button type="button" className="mt-2 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50" disabled={busy || taken || reason.trim().length < 3} onClick={() => { if (window.confirm(`ربط «${course.title}» بهذا المالك؟`)) onSubmit(course.id, reason.trim()); }}>تأكيد الربط</button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}

function RateDialog({ courseTitle, initial, busy, onClose, onSubmit }: { courseTitle: string | null; initial: Agreement | null; busy: boolean; onClose: () => void; onSubmit: (companyPercent: number, ownerPercent: number, reason: string) => void }): React.ReactElement {
  const [companyPercent, setCompanyPercent] = useState(rateToOwnerPercent(initial?.companySourcedOwnerRate) ?? 30);
  const [ownerPercent, setOwnerPercent] = useState(rateToOwnerPercent(initial?.ownerSourcedOwnerRate) ?? 50);
  const [reason, setReason] = useState("");
  const companyExample = safeSplit(companyPercent);
  const ownerExample = safeSplit(ownerPercent);
  return (
    <Modal title={courseTitle ? `نسب دورة: ${courseTitle}` : "النسب الافتراضية للمالك"} onClose={onClose}>
      <p className="text-xs text-muted-foreground">{courseTitle ? "هذه نسب خاصة بهذه الدورة وتتجاوز الافتراضي." : "تُستخدم لكل دورة بلا نسب خاصة."}</p>
      <PercentField id="company-client" label="عميل من طرف الشركة — حصة المالك" value={companyPercent} onChange={setCompanyPercent} />
      <p className="text-sm">حصة المنصة: {companyShare(companyPercent)}%</p>
      {companyExample ? <p className="text-xs text-muted-foreground">مثال على بيع افتراضي بقيمة 100 دينار: المالك {companyExample.owner} والمنصة {companyExample.company}</p> : null}
      <PercentField id="owner-client" label="عميل من طرف صاحب الدورة — حصة المالك" value={ownerPercent} onChange={setOwnerPercent} />
      <p className="text-sm">حصة المنصة: {companyShare(ownerPercent)}%</p>
      {ownerExample ? <p className="text-xs text-muted-foreground">مثال على بيع افتراضي بقيمة 100 دينار: المالك {ownerExample.owner} والمنصة {ownerExample.company}</p> : null}
      <label className="mt-3 block text-sm font-medium" htmlFor="rate-reason">سبب التغيير</label>
      <input id="rate-reason" className="mt-1 w-full rounded-xl border border-border px-3 py-2" value={reason} onChange={(event) => setReason(event.target.value)} />
      <button
        type="button"
        className="mt-4 w-full rounded-xl bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
        disabled={busy || reason.trim().length < 3}
        onClick={() => {
          if (!window.confirm("حفظ النسب؟ المبيعات المثبتة سابقًا لن تتغير.")) return;
          onSubmit(companyPercent, ownerPercent, reason.trim());
        }}
      >
        حفظ النسب
      </button>
    </Modal>
  );
}

function PercentField({ id, label, value, onChange }: { id: string; label: string; value: number; onChange: (value: number) => void }): React.ReactElement {
  return (
    <label className="mt-3 block text-sm font-medium" htmlFor={id}>
      {label}
      <input id={id} type="number" min={0} max={100} step={1} className="mt-1 w-28 rounded-xl border border-border px-3 py-2" value={Number.isFinite(value) ? value : 0} onChange={(event) => onChange(Number(event.target.value))} />
      <span className="ms-2">%</span>
    </label>
  );
}

function companyShare(percent: number): string {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) return "—";
  const share = Math.round((100 - percent) * 10) / 10;
  return Number.isInteger(share) ? String(share) : share.toFixed(1);
}

function safeSplit(percent: number): { owner: string; company: string } | null {
  try { return hypotheticalSplit(percent); } catch { return null; }
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }): React.ReactElement {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center" role="presentation" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="max-h-[85vh] w-full max-w-lg overflow-auto rounded-2xl bg-card p-4 shadow-xl" onClick={(event) => event.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">{title}</h2>
          <button type="button" className="rounded-lg px-2 py-1 text-sm" onClick={onClose}>إغلاق</button>
        </div>
        {children}
      </div>
    </div>
  );
}
