"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  applyCourseDiscount,
  courseDiscountPercentSchema,
} from "@studyhouse/shared";

/** Message to show before saving, or null when the discount can be saved. */
export function discountInputError(
  enabled: boolean,
  percent: string,
  price: string,
): string | null {
  if (!percent.trim()) return enabled ? "أدخل نسبة الخصم قبل تفعيله." : null;
  const parsed = courseDiscountPercentSchema.safeParse(percent);
  if (!parsed.success) {
    return parsed.error.issues[0]?.message ?? "نسبة الخصم غير صالحة.";
  }
  if (enabled && Number(price) > 0 && !applyCourseDiscount(price, percent)) {
    return "يجب أن يبقى السعر النهائي أكبر من صفر.";
  }
  return null;
}

/** «الخصم» section with a live preview. The server recomputes the price on save. */
export function CourseDiscountFields({
  idPrefix,
  price,
  currency,
  enabled,
  percent,
  onChange,
  compact = false,
  disabled = false,
}: {
  idPrefix: string;
  price: string;
  currency: string;
  enabled: boolean;
  percent: string;
  onChange: (next: { discountEnabled?: boolean; discountPercent?: string }) => void;
  compact?: boolean;
  disabled?: boolean;
}): React.ReactElement {
  const error = discountInputError(enabled, percent, price);
  const result = error ? null : applyCourseDiscount(price || null, percent || null);
  const hasPrice = Number(price) > 0;
  const money = (amount: string) => `${amount} ${currency}`;
  const label = compact ? "text-[0.625rem]" : "text-xs";
  const value = compact ? "text-xs" : "text-sm";

  return (
    <fieldset
      disabled={disabled}
      className={cn(
        "min-w-0 rounded-xl border transition-colors",
        compact ? "space-y-2 p-2.5" : "space-y-4 p-4",
        enabled ? "border-primary/40 bg-primary/[0.04]" : "border-border/70 bg-muted/20",
      )}
    >
      <legend className="sr-only">الخصم</legend>
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className={cn("font-bold text-heading", compact ? "text-xs" : "text-base")}>
            الخصم
          </p>
          <p className={cn("text-muted-foreground", label)}>
            {enabled ? "مفعّل بعد الحفظ" : "متوقف — يُعرض السعر الأصلي"}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="تفعيل الخصم"
          onClick={() => onChange({ discountEnabled: !enabled })}
          className={cn(
            "relative h-6 w-11 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-60",
            enabled ? "bg-primary" : "bg-slate-300",
          )}
        >
          <span
            aria-hidden
            className={cn(
              "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all",
              enabled ? "start-[1.375rem]" : "start-0.5",
            )}
          />
        </button>
      </div>

      <div className={cn("grid grid-cols-2", compact ? "gap-2 sm:grid-cols-4" : "gap-4")}>
        <div className="space-y-1">
          <p className={cn("text-muted-foreground", label)}>السعر الأصلي</p>
          <p dir="ltr" className={cn("text-end font-semibold tabular-nums text-heading", value)}>
            {hasPrice ? money(price) : "—"}
          </p>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-discount`} className={label}>
            نسبة الخصم (%)
          </Label>
          <Input
            id={`${idPrefix}-discount`}
            type="number"
            inputMode="decimal"
            min="0.01"
            max="99.99"
            step="0.01"
            dir="ltr"
            placeholder="50"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `${idPrefix}-discount-error` : undefined}
            className={cn(
              "text-left",
              compact ? "h-8 rounded-md px-2.5 py-1 text-[0.6875rem]" : "rounded-xl",
            )}
            value={percent}
            onChange={(e) => onChange({ discountPercent: e.target.value })}
          />
        </div>
        <div className="space-y-1" aria-live="polite">
          <p className={cn("text-muted-foreground", label)}>السعر النهائي</p>
          <p
            dir="ltr"
            data-testid="discount-final"
            className={cn(
              "text-end font-extrabold tabular-nums",
              enabled ? "text-primary" : "text-muted-foreground",
              compact ? "text-sm" : "text-xl",
            )}
          >
            {result ? money(result.finalPriceAmount) : "—"}
          </p>
        </div>
        <div className="space-y-1">
          <p className={cn("text-muted-foreground", label)}>توفير الطالب</p>
          <p
            dir="ltr"
            data-testid="discount-saving"
            className={cn("text-end font-semibold tabular-nums text-emerald-700", value)}
          >
            {result ? money(result.discountAmount) : "—"}
          </p>
        </div>
      </div>

      {error ? (
        <p id={`${idPrefix}-discount-error`} role="alert" className={cn("text-destructive", label)}>
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
