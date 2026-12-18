/**
 * Load / concurrency test for Learning Intelligence against the LOCAL isolated stack only.
 * - Seeds N synthetic students enrolled in the QA course (local DB only; refuses otherwise).
 * - Phase 1: N concurrent playback sessions sending telemetry batches (with ~10% duplicate resends).
 * - Phase 2: admin dashboard latency under that data.
 * - Phase 3: concurrent practical submissions graded by the MOCK provider; checks one evaluation per submission.
 * Usage (from apps/api): npx tsx ../../scripts/qa/load-learning-intel.ts <sessions> <seconds>
 */
import { EnrollmentSource, EnrollmentStatus, PrismaClient, UserRole, UserStatus } from "@prisma/client";
import * as jose from "jose";

const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1):/.test(url)) throw new Error("Refusing: DATABASE_URL is not local.");
if (process.env.PRACTICAL_AI_PROVIDER !== "mock") throw new Error("Refusing: load test requires the mock AI provider.");
const API = process.env.LOAD_API ?? "http://localhost:4100/api/v1";
const ORIGIN = process.env.CLIENT_ORIGIN ?? "http://localhost:3100";
const SESSIONS = Number(process.argv[2] ?? 100);
const SECONDS = Number(process.argv[3] ?? 60);
const prisma = new PrismaClient();

async function token(userId: string, role: UserRole) {
  return new jose.SignJWT({ role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime("2h")
    .sign(new TextEncoder().encode(process.env.JWT_ACCESS_SECRET!));
}

function pct(xs: number[], p: number) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] * 10) / 10;
}
function stats(name: string, lat: number[], codes: Map<number, number>, wallMs: number) {
  const total = lat.length;
  const errors = [...codes.entries()].filter(([c]) => c >= 400 || c === 0).reduce((a, [, n]) => a + n, 0);
  return { name, requests: total, rps: Math.round((total / wallMs) * 1000 * 10) / 10, p50: pct(lat, 50), p95: pct(lat, 95), p99: pct(lat, 99), max: pct(lat, 100), errorRate: total ? Math.round((errors / total) * 10000) / 100 : 0, codes: Object.fromEntries(codes) };
}
async function timed(fn: () => Promise<Response>, lat: number[], codes: Map<number, number>) {
  const t = performance.now();
  let code = 0;
  try {
    const r = await fn();
    code = r.status;
    await r.arrayBuffer();
  } catch {
    code = 0;
  }
  lat.push(performance.now() - t);
  codes.set(code, (codes.get(code) ?? 0) + 1);
  return code;
}
async function dbConnections() {
  const r = await prisma.$queryRawUnsafe<{ n: bigint }[]>("select count(*)::bigint as n from pg_stat_activity where datname = current_database()");
  return Number(r[0].n);
}

async function main() {
  const course = await prisma.course.findUniqueOrThrow({ where: { slug: "qa-content-writing" }, include: { lessons: { orderBy: { sortOrder: "asc" } } } });
  const lesson = course.lessons[0];
  const admin = await prisma.user.findUniqueOrThrow({ where: { email: "qa-admin@studyzhouse.local" } });
  console.log(`seeding ${SESSIONS} synthetic students…`);
  const students: { id: string; tok: string }[] = [];
  for (let i = 0; i < SESSIONS; i++) {
    const email = `load-${String(i).padStart(4, "0")}@studyzhouse.local`;
    const u = await prisma.user.upsert({ where: { email }, update: {}, create: { email, fullName: `حمل ${i}`, role: UserRole.STUDENT, status: UserStatus.ACTIVE, passwordHash: "!disabled" } });
    await prisma.enrollment.upsert({ where: { studentId_courseId: { studentId: u.id, courseId: course.id } }, update: {}, create: { studentId: u.id, courseId: course.id, source: EnrollmentSource.FREE, status: EnrollmentStatus.ACTIVE } });
    students.push({ id: u.id, tok: await token(u.id, UserRole.STUDENT) });
  }
  const adminTok = await token(admin.id, UserRole.ADMIN);
  const H = (tok: string) => ({ "content-type": "application/json", authorization: `Bearer ${tok}`, origin: ORIGIN });
  const results: unknown[] = [];

  // Phase 1: telemetry. Each session plays forward, sending a batch every ~1.5 s (accelerated vs the real 10 s).
  const lat: number[] = [];
  const codes = new Map<number, number>();
  let maxConn = 0;
  const run = `${Date.now().toString(36)}`;
  const t0 = performance.now();
  const connPoll = setInterval(() => void dbConnections().then((n) => (maxConn = Math.max(maxConn, n))), 1000);
  await Promise.all(
    students.map(async (s, idx) => {
      await new Promise((r) => setTimeout(r, Math.random() * 1500));
      let pos = 0;
      let seq = 0;
      let last: unknown = null;
      const sessionId = `load_${run}_${idx}`;
      while (performance.now() - t0 < SECONDS * 1000) {
        const resend = last && Math.random() < 0.1;
        const body = resend
          ? last
          : {
              lessonId: lesson.id,
              sessionId,
              videoId: lesson.youtubeVideoId,
              playerDuration: lesson.durationSeconds,
              events: [{ eventId: `ev_${run}_${idx}_${seq}`, seq, type: "VIDEO_HEARTBEAT", position: pos, rate: 1, clientTs: Date.now() }],
              segments: [{ segmentId: `sg_${run}_${idx}_${seq}`, start: pos, end: Math.min(pos + 1.5, 635), rate: 1, wallClockSeconds: 1.5, hidden: false }],
            };
        if (!resend) {
          seq++;
          pos = (pos + 1.5) % 630;
        }
        last = body;
        await timed(() => fetch(`${API}/student/telemetry/playback`, { method: "POST", headers: H(s.tok), body: JSON.stringify(body) }), lat, codes);
        await new Promise((r) => setTimeout(r, 1500));
      }
    }),
  );
  clearInterval(connPoll);
  results.push({ ...stats(`telemetry ${SESSIONS} sessions × ${SECONDS}s`, lat, codes, performance.now() - t0), maxDbConnections: maxConn });

  // Phase 2: admin dashboard under the data just written (search, overview, course detail, PDF).
  for (const [name, path, n] of [
    ["admin search", `/admin/learning/students?q=load-&pageSize=50`, 40],
    ["admin student overview", `/admin/learning/students/${students[0].id}/overview`, 40],
    ["admin course detail", `/admin/learning/students/${students[1].id}/courses/${course.id}`, 40],
    ["admin PDF report", `/admin/learning/students/${students[2].id}/report.pdf`, 10],
  ] as const) {
    const l: number[] = [];
    const c = new Map<number, number>();
    const t = performance.now();
    await Promise.all(Array.from({ length: n }, () => timed(() => fetch(`${API}${path}`, { headers: H(adminTok) }), l, c)));
    results.push(stats(`${name} (${n} concurrent)`, l, c, performance.now() - t));
  }

  // Phase 3: concurrent submissions graded by the mock provider through the durable queue.
  const asg = await prisma.practicalAssignment.findFirst({ where: { courseId: course.id, status: "PUBLISHED" } });
  if (asg) {
    const subs = students.slice(0, Math.min(50, students.length));
    const l: number[] = [];
    const c = new Map<number, number>();
    const t = performance.now();
    const text = `[[MOCK_SCORE:85]] ${"هذا حل اختبار حمل لمقال محتوى احترافي يتضمن مقدمة وعناوين وخاتمة. ".repeat(4)}`;
    const dataUrl = `data:text/plain;base64,${Buffer.from(text).toString("base64")}`;
    await Promise.all(subs.map((s) => timed(() => fetch(`${API}/student/practical-assignments/${asg.id}/submissions`, { method: "POST", headers: H(s.tok), body: JSON.stringify({ fileName: "load.txt", dataUrl }) }), l, c)));
    const submitted = performance.now();
    results.push(stats(`submissions (${subs.length} concurrent uploads)`, l, c, submitted - t));
    const ids = subs.map((s) => s.id);
    let pending = 1;
    while (pending > 0 && performance.now() - submitted < 180_000) {
      await new Promise((r) => setTimeout(r, 1000));
      pending = await prisma.practicalSubmission.count({ where: { assignmentId: asg.id, studentId: { in: ids }, status: { in: ["UPLOADED", "QUEUED", "EVALUATING"] } } });
    }
    const drainMs = performance.now() - submitted;
    const evals = await prisma.practicalEvaluation.groupBy({ by: ["submissionId"], where: { submission: { assignmentId: asg.id, studentId: { in: ids } } }, _count: true });
    results.push({ name: "evaluation queue drain (worker, mock provider)", submissions: evals.length, pendingAfter: pending, drainSeconds: Math.round(drainMs / 100) / 10, duplicateEvaluations: evals.filter((e) => e._count > 1).length });
  } else results.push({ name: "submissions", skipped: "no published QA assignment" });

  console.log(JSON.stringify(results, null, 2));
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
