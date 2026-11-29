"use client";

import { unitEconomics, type EconomicsDefaults } from "@dt/db/economics";
import { useActionState, useState } from "react";
import { saveProductCostAction, type ActionState } from "@/app/actions";
import { money } from "@/lib/format";

const toNum = (v: string) => {
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};

export function UnitEconomics({
  price,
  cogs,
  shipping,
  defaults,
  currency,
  productId,
  nicheId,
}: {
  price: number;
  cogs: number | null;
  shipping: number | null;
  defaults: EconomicsDefaults;
  currency: string | null;
  /** when set, the purchase cost can be saved for this product */
  productId?: number;
  nicheId?: number | null;
}) {
  const [v, setV] = useState({
    price: String(price),
    cogs: cogs != null ? String(cogs) : "",
    shipping: shipping != null ? String(shipping) : "",
    cac: String(defaults.cac),
    paymentFeePct: String(defaults.paymentFeePct),
    paymentFeeFixed: String(defaults.paymentFeeFixed),
    returnsPct: String(defaults.returnsPct),
  });
  const [state, action, pending] = useActionState<ActionState, FormData>(saveProductCostAction, { ok: true, message: "" });

  const r = unitEconomics({
    price: toNum(v.price),
    cogs: toNum(v.cogs),
    shipping: toNum(v.shipping),
    cac: toNum(v.cac),
    paymentFeePct: toNum(v.paymentFeePct),
    paymentFeeFixed: toNum(v.paymentFeeFixed),
    returnsPct: toNum(v.returnsPct),
  });
  const hasCost = v.cogs !== "";

  const field = (key: keyof typeof v, label: string, name?: string) => (
    <label className="flex flex-col gap-1 text-xs text-zinc-400">
      {label}
      <input
        name={name}
        value={v[key]}
        onChange={(e) => setV({ ...v, [key]: e.target.value })}
        inputMode="decimal"
        className="input w-28"
      />
    </label>
  );

  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-wrap items-end gap-3">
        {productId != null && <input type="hidden" name="productId" value={productId} />}
        {nicheId != null && <input type="hidden" name="nicheId" value={nicheId} />}
        {field("price", "Цена продажи")}
        {field("cogs", "Закупка", "cogs")}
        {field("shipping", "Доставка", "shipping")}
        {field("cac", "CAC (реклама на заказ)")}
        {field("paymentFeePct", "Комиссия, %")}
        {field("paymentFeeFixed", "Комиссия, фикс")}
        {field("returnsPct", "Возвраты, %")}
        {productId != null && (
          <button className="btn" disabled={pending}>
            {pending ? "Сохраняю..." : "Сохранить закупку"}
          </button>
        )}
      </form>
      {state.message && <p className={`text-sm ${state.ok ? "text-emerald-400" : "text-rose-400"}`}>{state.message}</p>}

      {!hasCost ? (
        <p className="text-sm text-zinc-500">Введи закупочную цену (например, с AliExpress или CJ), чтобы посчитать маржу.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Metric label="Прибыль с заказа" value={money(r.profit, currency)} good={r.profit > 0} />
          <Metric label="Маржа" value={`${(r.margin * 100).toFixed(1)}%`} good={r.margin >= 0.15} />
          <Metric label="Макс. CAC" value={money(r.maxCac, currency)} hint="до рекламы с заказа остаётся" good={r.maxCac > 0} />
          <Metric
            label="ROAS безубыточности"
            value={r.breakEvenRoas != null ? r.breakEvenRoas.toFixed(2) : "∞"}
            hint="ниже этого реклама в минус"
            good={r.breakEvenRoas != null && r.breakEvenRoas <= 2.5}
          />
          <Metric label="Комиссии + возвраты" value={money(r.fees + r.returns, currency)} />
        </div>
      )}
    </div>
  );
}

function Metric({ label, value, hint, good }: { label: string; value: string; hint?: string; good?: boolean }) {
  const color = good == null ? "" : good ? "text-emerald-400" : "text-rose-400";
  return (
    <div className="rounded-lg border border-zinc-800 p-3">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`mt-1 text-lg font-semibold ${color}`}>{value}</div>
      {hint && <div className="text-xs text-zinc-500">{hint}</div>}
    </div>
  );
}
