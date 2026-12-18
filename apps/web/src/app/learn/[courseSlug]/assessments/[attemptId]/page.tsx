import { AssessmentAttemptClient } from "@/components/learn/assessment-attempt-client";

export default async function AssessmentAttemptPage({
  params,
}: {
  params: Promise<{ courseSlug: string; attemptId: string }>;
}): Promise<React.ReactElement> {
  const { courseSlug, attemptId } = await params;

  return (
    <AssessmentAttemptClient courseSlug={courseSlug} attemptId={attemptId} />
  );
}
