"use client";

import { useActionState } from "react";
import { discoverAction, type ActionState } from "@/app/actions";

export function DiscoverButton({ nicheId, disabled }: { nicheId: number; disabled?: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(discoverAction, { ok: true, message: "" });
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name="nicheId" value={nicheId} />
      <button className="btn" disabled={pending || disabled} title={disabled ? "Сначала добавь ключевые слова ниши" : undefined}>
        {pending ? "Запускаю..." : "Найти конкурентов"}
      </button>
      {state.message && <p className={`max-w-sm text-right text-xs ${state.ok ? "text-emerald-400" : "text-rose-400"}`}>{state.message}</p>}
    </form>
  );
}
