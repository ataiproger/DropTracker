"use server";

import { deleteStore, getStore } from "@dt/db";
import { addStore } from "@dt/scraper";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { dispatchScrape } from "@/lib/github";

export interface ActionState {
  ok: boolean;
  message: string;
}

// Scraping a store takes minutes, longer than a Vercel function may run, so it always happens in GitHub Actions.
async function scheduleScrape(domain: string): Promise<string> {
  if (await dispatchScrape(domain)) return "Сбор данных запущен в GitHub Actions, обнови страницу через 3–5 минут.";
  return "Данные появятся после ближайшего планового сбора (каждые 6 часов) или запусти workflow scrape в GitHub Actions вручную.";
}

export async function addStoreAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const input = String(formData.get("domain") ?? "").trim();
  if (!input) return { ok: false, message: "Введи домен магазина" };
  try {
    const store = await addStore(input);
    const note = await scheduleScrape(store.domain);
    revalidatePath("/");
    return { ok: true, message: `${store.name} добавлен. ${note}` };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

export async function refreshStoreAction(formData: FormData) {
  const id = Number(formData.get("id"));
  const store = await getStore(id);
  if (!store) return;
  await scheduleScrape(store.domain);
  revalidatePath(`/stores/${id}`);
}

export async function deleteStoreAction(formData: FormData) {
  await deleteStore(Number(formData.get("id")));
  revalidatePath("/");
  redirect("/");
}
