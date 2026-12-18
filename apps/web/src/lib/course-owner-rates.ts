/** Display percents are 0–100. Stored agreement rates stay 0–1. */

export function ownerPercentToRate(percent: number): string {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
    throw new Error("PERCENT_RANGE");
  }
  const millis = Math.round(percent * 1000);
  return (millis / 100000).toFixed(6);
}

export function rateToOwnerPercent(rate: string | null | undefined): number | null {
  if (rate == null || rate === "") return null;
  const value = Number(rate);
  if (!Number.isFinite(value)) return null;
  return Math.round(value * 1000) / 10;
}

export function formatOwnerPercent(rate: string | null | undefined): string {
  const percent = rateToOwnerPercent(rate);
  if (percent == null) return "—";
  return Number.isInteger(percent) ? `${percent}%` : `${percent.toFixed(1)}%`;
}

export function hypotheticalSplit(ownerPercent: number, saleJod = 100): { owner: string; company: string } {
  const rate = Number(ownerPercentToRate(ownerPercent));
  const owner = Math.round(saleJod * rate * 1000) / 1000;
  const company = Math.round((saleJod - owner) * 1000) / 1000;
  return { owner: owner.toFixed(3), company: company.toFixed(3) };
}
