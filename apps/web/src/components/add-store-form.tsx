"use client";

import { useActionState } from "react";
import { addStoreAction, type ActionState } from "@/app/actions";

export function AddStoreForm({
  niches = [],
  fixedNicheId,
}: {
  niches?: { id: number; name: string }[];
  /** add straight into this niche without showing the selector */
  fixedNicheId?: number;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(addStoreAction, { ok: true, message: "" });
  return (
    <form action={action} className="flex flex-col gap-2">
      <div className="flex gap-2">
        <input name="domain" placeholder="competitor-store.com" className="input flex-1" required />
        {fixedNicheId != null ? (
          <input type="hidden" name="nicheId" value={fixedNicheId} />
        ) : (
          niches.length > 0 && (
            <select name="nicheId" defaultValue="" className="input w-40">
              <option value="">Без ниши</option>
              {niches.map((n) => (
                <option key={n.id} value={n.id}>{n.name}</option>
              ))}
            </select>
          )
        )}
        <button className="btn" disabled={pending}>
          {pending ? "Проверяю..." : "Отслеживать"}
        </button>
      </div>
      {state.message && (
        <p className={`text-sm ${state.ok ? "text-emerald-400" : "text-rose-400"}`}>{state.message}</p>
      )}
    </form>
  );
}
