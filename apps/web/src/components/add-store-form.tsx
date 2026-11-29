"use client";

import { useActionState } from "react";
import { addStoreAction, type ActionState } from "@/app/actions";

export function AddStoreForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(addStoreAction, { ok: true, message: "" });
  return (
    <form action={action} className="flex flex-col gap-2">
      <div className="flex gap-2">
        <input name="domain" placeholder="competitor-store.com" className="input flex-1" required />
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
