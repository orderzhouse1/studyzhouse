"use client";

import { useEffect, useState } from "react";

import { adminFetchJson, AdminApiError } from "@/lib/courses-client-api";

type OwnerListItem = {
  profileId: string;
  status: string;
  user: { id: string; fullName: string; email: string; role: string };
  courses: Array<{ id: string; title: string }>;
};

type StudentHit = { id: string; fullName: string; email: string; role: string };
type CourseHit = { id: string; title: string; slug: string; status: string };

type Envelope<T> = { success: true; data: T };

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

export function SuperAdminCourseOwnersPanel(): React.ReactElement {
  const [owners, setOwners] = useState<OwnerListItem[]>([]);
  const [query, setQuery] = useState("");
  const [students, setStudents] = useState<StudentHit[]>([]);
  const [courses, setCourses] = useState<CourseHit[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [reason, setReason] = useState("تعديل تشغيلي موثّق");
  const [companyRate, setCompanyRate] = useState("0.30");
  const [ownerRate, setOwnerRate] = useState("0.50");
  const [courseId, setCourseId] = useState("");
  const [evidence, setEvidence] = useState("");

  async function reload(): Promise<void> {
    const data = await load<OwnerListItem[]>(
      `/super-admin/course-owners${query ? `?q=${encodeURIComponent(query)}` : ""}`,
    );
    setOwners(data);
  }

  useEffect(() => {
    void load<CourseHit[]>("/super-admin/course-owners/courses").then(setCourses).catch(() => undefined);
    void reload().catch((error: unknown) => {
      setMessage(error instanceof AdminApiError ? error.message : "تعذّر التحميل.");
    });
    // Initial load only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function openOwner(userId: string): Promise<void> {
    setSelectedUserId(userId);
    const data = await load<Record<string, unknown>>(`/super-admin/course-owners/${userId}`);
    setDetail(data);
  }

  async function run(action: () => Promise<void>): Promise<void> {
    setMessage(null);
    try {
      await action();
      await reload();
      if (selectedUserId) await openOwner(selectedUserId);
      setMessage("تم الحفظ.");
    } catch (error) {
      setMessage(error instanceof AdminApiError ? error.message : "تعذّر التنفيذ.");
    }
  }

  function confirmFinancial(text: string): boolean {
    return window.confirm(text);
  }

  const agreements = (detail?.agreements as Array<Record<string, string | null>> | undefined) ?? [];
  const allocations = (detail?.allocations as Array<Record<string, string | null | boolean>> | undefined) ?? [];

  return (
    <div dir="rtl" className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-heading">ملاك الدورات</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          الترقية لا تغيّر دور الطالب. تسجيل التسوية دفتري فقط ولا يحوّل أموالًا. تغيير النسبة لا يعيد حساب المبيعات المثبتة.
        </p>
      </header>
      {message ? <p className="rounded-xl border border-border bg-card p-3 text-sm">{message}</p> : null}

      <section className="grid gap-4 rounded-2xl border border-border bg-card p-4 md:grid-cols-2">
        <div className="space-y-2">
          <h2 className="font-bold">ترقية طالب</h2>
          <input
            className="w-full rounded-xl border border-border px-3 py-2"
            placeholder="ابحث بالاسم أو البريد"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <button
            type="button"
            className="rounded-xl bg-muted px-3 py-2 text-sm"
            onClick={() => {
              void load<StudentHit[]>(`/super-admin/course-owners/students?q=${encodeURIComponent(query)}`).then(setStudents);
              void reload();
            }}
          >
            بحث
          </button>
          {students.map((student) => (
            <button
              key={student.id}
              type="button"
              className="block w-full rounded-xl border border-border px-3 py-2 text-start text-sm"
              onClick={() =>
                void run(async () => {
                  if (!confirmFinancial("ترقية هذا الطالب إلى مالك دورة مع النسب الافتراضية 30% و 50%؟")) return;
                  await post("/super-admin/course-owners/promote", { userId: student.id, reason });
                })
              }
            >
              {student.fullName} — {student.email} — {student.role}
            </button>
          ))}
        </div>
        <label className="block text-sm">
          سبب التعديل
          <textarea className="mt-1 w-full rounded-xl border border-border px-3 py-2" value={reason} onChange={(event) => setReason(event.target.value)} />
        </label>
      </section>

      <section className="space-y-2">
        <h2 className="font-bold">المالكون</h2>
        {owners.map((owner) => (
          <button
            key={owner.profileId}
            type="button"
            className="block w-full rounded-2xl border border-border bg-card p-4 text-start"
            onClick={() => void openOwner(owner.user.id)}
          >
            <span className="font-semibold">{owner.user.fullName}</span>
            <span className="mx-2 text-muted-foreground">{owner.user.email}</span>
            <span className="text-xs">{owner.status}</span>
            <span className="mt-1 block text-sm text-muted-foreground">
              {owner.courses.map((course) => course.title).join("، ") || "بدون كورسات"}
            </span>
          </button>
        ))}
      </section>

      {selectedUserId && detail ? (
        <section className="space-y-4 rounded-2xl border border-border bg-card p-4">
          <h2 className="font-bold">إدارة المالك</h2>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="rounded-xl border px-3 py-2 text-sm" onClick={() => void run(() => post(`/super-admin/course-owners/${selectedUserId}/suspend`, { reason }).then(() => undefined))}>إيقاف</button>
            <button type="button" className="rounded-xl border px-3 py-2 text-sm" onClick={() => void run(() => post(`/super-admin/course-owners/${selectedUserId}/reactivate`, { reason }).then(() => undefined))}>إعادة تفعيل</button>
            <button type="button" className="rounded-xl border px-3 py-2 text-sm" onClick={() => void run(async () => { if (!confirmFinancial("سحب صلاحية مالك الدورة؟ سيبقى حساب الطالب.")) return; await post(`/super-admin/course-owners/${selectedUserId}/revoke`, { reason }); })}>سحب الصلاحية</button>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-sm">
              الكورس
              <select className="mt-1 block w-full rounded-xl border px-3 py-2" value={courseId} onChange={(event) => setCourseId(event.target.value)}>
                <option value="">اتفاق افتراضي للمالك</option>
                {courses.map((course) => (
                  <option key={course.id} value={course.id}>{course.title}</option>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap gap-2 text-sm">
              <label>نسبة عميل الشركة
                <input className="mt-1 block w-28 rounded-xl border px-3 py-2" value={companyRate} onChange={(event) => setCompanyRate(event.target.value)} />
              </label>
              <label>نسبة عميل المالك
                <input className="mt-1 block w-28 rounded-xl border px-3 py-2" value={ownerRate} onChange={(event) => setOwnerRate(event.target.value)} />
              </label>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="rounded-xl bg-primary px-3 py-2 text-sm text-primary-foreground" onClick={() => void run(() => post(`/super-admin/course-owners/${selectedUserId}/assignments`, { courseId, reason }).then(() => undefined))} disabled={!courseId}>تعيين الكورس</button>
            <button type="button" className="rounded-xl border px-3 py-2 text-sm" onClick={() => void run(() => post(`/super-admin/course-owners/${selectedUserId}/assignments/${courseId}/unassign`, { reason }).then(() => undefined))} disabled={!courseId}>إلغاء التعيين</button>
            <button
              type="button"
              className="rounded-xl border px-3 py-2 text-sm"
              onClick={() =>
                void run(async () => {
                  if (!confirmFinancial("حفظ نسخة جديدة من الاتفاق؟ المبيعات السابقة تبقى على نسبها المثبتة.")) return;
                  await post(`/super-admin/course-owners/${selectedUserId}/agreements`, {
                    courseId: courseId || null,
                    companySourcedOwnerRate: companyRate,
                    ownerSourcedOwnerRate: ownerRate,
                    reason,
                  });
                })
              }
            >
              حفظ النسب
            </button>
          </div>

          <label className="block text-sm">
            دليل التعديل المالي
            <textarea className="mt-1 w-full rounded-xl border px-3 py-2" value={evidence} onChange={(event) => setEvidence(event.target.value)} />
          </label>

          <h3 className="font-semibold">الاتفاقات</h3>
          <ul className="space-y-1 text-sm">
            {agreements.map((row) => (
              <li key={String(row.id)}>
                {row.courseId ? `كورس ${row.courseId}` : "افتراضي"} — شركة {row.companySourcedOwnerRate} / مالك {row.ownerSourcedOwnerRate}
                {row.supersededAt ? " — مؤرشف" : " — ساري"} — {row.reason}
              </li>
            ))}
          </ul>

          <h3 className="font-semibold">القيود</h3>
          <ul className="space-y-2 text-sm">
            {allocations.map((row) => (
              <li key={String(row.id)} className="rounded-xl border border-border p-2">
                {String(row.kind)} · {String(row.sourceChannel)} · {String(row.ownerAmount ?? "غير محتسب")} · {String(row.ledgerStatus)}
                {row.ledgerStatus === "OUTSTANDING" && row.kind === "SALE" ? (
                  <button
                    type="button"
                    className="mx-2 text-primary"
                    onClick={() =>
                      void run(async () => {
                        const channel = window.prompt("القناة الجديدة: COMPANY_SOURCED أو OWNER_SOURCED", "COMPANY_SOURCED");
                        if (channel !== "COMPANY_SOURCED" && channel !== "OWNER_SOURCED") return;
                        if (!confirmFinancial("تصحيح مصدر هذه العملية باستخدام النسب المثبتة أصلًا؟")) return;
                        await post("/super-admin/course-owners/corrections", {
                          allocationId: row.id,
                          channel,
                          evidence,
                          reason,
                        });
                      })
                    }
                  >
                    تصحيح المصدر
                  </button>
                ) : null}
              </li>
            ))}
          </ul>

          <button
            type="button"
            className="rounded-xl border px-3 py-2 text-sm"
            onClick={() =>
              void run(async () => {
                const amount = window.prompt("مبلغ التسوية الدفترية بالدينار", "0.000");
                if (!amount) return;
                if (!confirmFinancial("تسجيل تسوية دفترية فقط دون تحويل أموال؟")) return;
                await post(`/super-admin/course-owners/${selectedUserId}/settlements`, {
                  amount,
                  note: reason,
                  evidence,
                });
              })
            }
          >
            تسجيل تسوية خارجية
          </button>
        </section>
      ) : null}
    </div>
  );
}
