export function money(value: number | null | undefined, currency?: string | null): string {
  if (value == null) return "—";
  try {
    return new Intl.NumberFormat("ru-RU", {
      style: "currency",
      currency: currency || "USD",
      maximumFractionDigits: value >= 1000 ? 0 : 2,
    }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency ?? ""}`;
  }
}

export function num(value: number | null | undefined): string {
  return value == null ? "—" : new Intl.NumberFormat("ru-RU").format(value);
}

export function ago(date: Date | string | null | undefined): string {
  if (!date) return "никогда";
  const diff = (Date.now() - new Date(date).getTime()) / 1000;
  if (diff < 60) return "только что";
  if (diff < 3600) return `${Math.floor(diff / 60)} мин назад`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} ч назад`;
  return `${Math.floor(diff / 86400)} дн назад`;
}

export function shortDate(date: Date | string): string {
  return new Date(date).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" });
}

export const EVENT_LABELS: Record<string, { label: string; cls: string }> = {
  new_product: { label: "Новый товар", cls: "bg-sky-500/15 text-sky-300" },
  top10: { label: "Топ-10", cls: "bg-amber-500/15 text-amber-300" },
  price_change: { label: "Цена", cls: "bg-violet-500/15 text-violet-300" },
  sales_spike: { label: "Продажи", cls: "bg-emerald-500/15 text-emerald-300" },
  removed: { label: "Снят", cls: "bg-zinc-700/60 text-zinc-400" },
};
