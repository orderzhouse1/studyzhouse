"use client";

import { ClipboardList, Loader2, Settings2 } from "lucide-react";
import { useEffect, useState } from "react";

import { CourseFinalAssessmentSettings } from "@/components/admin/assessments/course-final-assessment-settings";
import { AssessmentAuditorPromptEditor } from "@/components/admin/assessments/assessment-auditor-prompt-editor";
import { LessonQuizSettingsDrawer } from "@/components/admin/assessments/lesson-quiz-settings-drawer";
import { Button } from "@/components/ui/button";
import { adminFetchJson } from "@/lib/courses-client-api";

type StructureLesson = {
  id: string;
  title: string;
  order: number;
};

type StructureSection = {
  id: string;
  title: string;
  order: number;
  lessons: StructureLesson[];
};

type StructurePayload = {
  course: {
    id: string;
    sections: StructureSection[];
  };
};

export function AdminAssessmentTab({
  courseId,
}: {
  courseId: string;
}): React.ReactElement {
  const [sections, setSections] = useState<StructureSection[]>([]);
  const [loadingStructure, setLoadingStructure] = useState(true);
  const [structureError, setStructureError] = useState<string | null>(null);
  const [quizLesson, setQuizLesson] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const [promptOpen, setPromptOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load(): Promise<void> {
      setLoadingStructure(true);
      setStructureError(null);
      try {
        const json = await adminFetchJson<{
          success: true;
          data: StructurePayload;
        }>(`/admin/courses/${courseId}/structure`);
        if (!cancelled) {
          setSections(json.data.course.sections ?? []);
        }
      } catch (e) {
        if (!cancelled) {
          setStructureError(
            e instanceof Error ? e.message : "تعذّر تحميل قائمة الدروس.",
          );
        }
      } finally {
        if (!cancelled) setLoadingStructure(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [courseId]);

  const lessons = sections.flatMap((s) =>
    s.lessons.map((l) => ({
      ...l,
      sectionTitle: s.title,
    })),
  );

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-4 shadow-sm ring-1 ring-border/60 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-bold text-heading">
            برومت المدقق العام
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            هذا البرومت مشترك بين جميع اختبارات PDF.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="rounded-xl"
          onClick={() => setPromptOpen(true)}
        >
          <Settings2 className="h-3.5 w-3.5" />
          تعديل البرومت
        </Button>
      </section>

      <CourseFinalAssessmentSettings courseId={courseId} />

      <section className="space-y-3 rounded-2xl border border-border/70 bg-card p-4 shadow-sm ring-1 ring-border/60 md:p-5">
        <div>
          <h2 className="text-base font-bold text-heading">اختبارات الدروس PDF</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            ارفع ملف PDF لكل درس عند الحاجة. لا توجد أسئلة داخل المنصة.
          </p>
        </div>

        {loadingStructure ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            جارٍ تحميل الدروس…
          </p>
        ) : null}

        {structureError ? (
          <p className="text-xs text-destructive">{structureError}</p>
        ) : null}

        {!loadingStructure && lessons.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border/80 px-3 py-5 text-center text-xs text-muted-foreground">
            أضف دروساً أولاً حتى تتمكن من إعداد اختبارات الدروس.
          </p>
        ) : null}

        <ul className="space-y-2">
          {lessons.map((lesson) => (
            <li
              key={lesson.id}
              className="flex flex-col gap-2 rounded-xl border border-border/70 bg-muted/20 p-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-heading">
                  {lesson.title}
                </p>
                <p className="text-[0.6875rem] text-muted-foreground">
                  {lesson.sectionTitle}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="rounded-xl"
                onClick={() =>
                  setQuizLesson({ id: lesson.id, title: lesson.title })
                }
              >
                <ClipboardList className="h-3.5 w-3.5" aria-hidden />
                اختبار PDF
              </Button>
            </li>
          ))}
        </ul>
      </section>

      {quizLesson ? (
        <LessonQuizSettingsDrawer
          open
          lessonId={quizLesson.id}
          lessonTitle={quizLesson.title}
          onClose={() => setQuizLesson(null)}
        />
      ) : null}
      <AssessmentAuditorPromptEditor
        open={promptOpen}
        onClose={() => setPromptOpen(false)}
      />
    </div>
  );
}
