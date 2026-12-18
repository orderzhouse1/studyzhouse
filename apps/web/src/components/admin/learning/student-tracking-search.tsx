"use client";

import { Activity, ChevronLeft, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { adminFetchJson } from "@/lib/courses-client-api";
import { fmtDateTime, trackingApi, type StudentSearchItem } from "@/lib/learning-intel-admin-api";

type CourseOpt = { id: string; title: string };

export function StudentTrackingSearch({ root }: { root: "/admin" | "/super-admin" }) {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [courseId, setCourseId] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ total: number; items: StudentSearchItem[] } | null>(null);
  const [courses, setCourses] = useState<CourseOpt[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const pageSize = 20;

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 320);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => setPage(1), [debounced, courseId, status]);

  useEffect(() => {
    void adminFetchJson<{ data: { items: CourseOpt[] } }>("/admin/courses?page=1&pageSize=100")
      .then((r) => setCourses(r.data.items.map((c) => ({ id: c.id, title: c.title }))))
      .catch(() => setCourses([]));
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const p = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (debounced) p.set("q", debounced);
    if (courseId) p.set("courseId", courseId);
    if (status) p.set("enrollmentStatus", status);
    trackingApi
      .search(p)
      .then((r) => !cancelled && (setData(r), setError(null)))
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : "تعذّر البحث."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [debounced, courseId, status, page]);

  const pages = data ? Math.max(1, Math.ceil(data.total / pageSize)) : 1;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-extrabold text-heading">
            <Activity className="h-5 w-5 text-primary" /> مركز متابعة الطلاب
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">ابحث عن طالب لعرض نشاطه التعليمي في جميع كورساته من مكان واحد.</p>
        </div>
      </header>

      <div className="grid gap-2 rounded-2xl border border-border bg-card p-3 shadow-sm sm:grid-cols-[1fr_14rem_10rem]">
        <label className="relative">
          <span className="sr-only">بحث</span>
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="الاسم أو البريد أو رقم الهاتف أو معرّف الطالب"
            className="h-10 w-full rounded-xl border border-border bg-background ps-9 pe-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <select
          value={courseId}
          onChange={(e) => setCourseId(e.target.value)}
          aria-label="تصفية حسب الكورس"
          className="h-10 rounded-xl border border-border bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="">كل الكورسات</option>
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          aria-label="حالة التسجيل"
          className="h-10 rounded-xl border border-border bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="">كل حالات التسجيل</option>
          <option value="ACTIVE">نشط</option>
          <option value="COMPLETED">مكتمل</option>
          <option value="REVOKED">ملغى</option>
        </select>
      </div>

      {error ? <p className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p> : null}

      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[44rem] text-sm">
            <thead className="bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 text-start font-semibold">الطالب</th>
                <th className="px-4 py-2.5 text-start font-semibold">الهاتف</th>
                <th className="px-4 py-2.5 text-start font-semibold">الكورسات</th>
                <th className="px-4 py-2.5 text-start font-semibold">آخر نشاط تعليمي</th>
                <th className="px-4 py-2.5 text-start font-semibold">التسجيل</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody className={loading ? "opacity-60" : undefined}>
              {data === null
                ? Array.from({ length: 6 }).map((_, i) => (
                    <tr key={i} className="border-t border-border/60">
                      <td colSpan={6} className="px-4 py-3">
                        <div className="h-5 animate-pulse rounded bg-muted/50" />
                      </td>
                    </tr>
                  ))
                : data.items.map((s) => (
                    <tr key={s.id} className="border-t border-border/60 hover:bg-muted/30">
                      <td className="px-4 py-2.5">
                        <Link href={`${root}/student-tracking/${s.id}`} className="font-semibold text-heading hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          {s.fullName}
                        </Link>
                        <p className="text-xs text-muted-foreground" dir="ltr">
                          {s.email}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 text-xs" dir="ltr">
                        {s.phone ?? "—"}
                      </td>
                      <td className="px-4 py-2.5 tabular-nums">{s.enrollmentsCount}</td>
                      <td className="px-4 py-2.5 text-xs">{s.lastActivityAt ? fmtDateTime(s.lastActivityAt) : <span className="text-muted-foreground">لا يوجد نشاط مرصود</span>}</td>
                      <td className="px-4 py-2.5 text-xs">{fmtDateTime(s.createdAt)}</td>
                      <td className="px-2">
                        <Link href={`${root}/student-tracking/${s.id}`} aria-label={`فتح ملف ${s.fullName}`}>
                          <ChevronLeft className="h-4 w-4 text-muted-foreground" />
                        </Link>
                      </td>
                    </tr>
                  ))}
              {data && data.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-sm text-muted-foreground">
                    لا يوجد طلاب مطابقون لهذا البحث.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {data ? (
          <div className="flex items-center justify-between border-t border-border/60 px-4 py-2.5 text-xs text-muted-foreground">
            <span>{data.total} طالب</span>
            <div className="flex items-center gap-2">
              <button className="rounded-lg border border-border px-2.5 py-1 disabled:opacity-40" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                السابق
              </button>
              <span className="tabular-nums">
                {page} / {pages}
              </span>
              <button className="rounded-lg border border-border px-2.5 py-1 disabled:opacity-40" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
                التالي
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
