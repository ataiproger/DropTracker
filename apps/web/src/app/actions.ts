"use server";

import { deleteStore, getStore } from "@dt/db";
import { addStore, scrapeStore } from "@dt/scraper";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { dispatchScrape } from "@/lib/github";

export interface ActionState {
  ok: boolean;
  message: string;
}

async function scrapeNow(storeId: number) {
  const store = await getStore(storeId);
  if (store) await scrapeStore(store);
}

/** Prefer GitHub Actions (no serverless time limit); otherwise scrape in the background of this request. */
async function scheduleScrape(storeId: number, domain: string): Promise<string> {
  if (await dispatchScrape(domain)) return "Сбор данных запущен в GitHub Actions, обнови страницу через пару минут.";
  after(() => scrapeNow(storeId).catch((e) => console.error("scrape failed", domain, e)));
  return "Сбор данных запущен, обнови страницу через минуту.";
}

export async function addStoreAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const input = String(formData.get("domain") ?? "").trim();
  if (!input) return { ok: false, message: "Введи домен магазина" };
  try {
    const store = await addStore(input);
    const note = await scheduleScrape(store.id, store.domain);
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
  await scheduleScrape(store.id, store.domain);
  revalidatePath(`/stores/${id}`);
}

export async function deleteStoreAction(formData: FormData) {
  await deleteStore(Number(formData.get("id")));
  revalidatePath("/");
  redirect("/");
}
