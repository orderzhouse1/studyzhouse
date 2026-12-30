import { Link2 } from "lucide-react";

export function LinkingNotice(): React.ReactElement {
  return (
    <p className="flex items-start gap-2 rounded-xl border border-primary/20 bg-primary/5 px-3.5 py-3 text-start text-sm leading-relaxed text-heading" role="status">
      <Link2 className="mt-1 h-4 w-4 shrink-0 text-primary" aria-hidden />
      <span>طلب ربط OrderzHouse محفوظ في هذه الصفحة. بعد الدخول ننقلك مباشرة إلى تأكيد الربط.</span>
    </p>
  );
}
