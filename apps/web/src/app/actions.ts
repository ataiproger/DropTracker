"use server";

import {
  createNiche,
  deleteNiche,
  deleteStore,
  getCandidate,
  getStore,
  setCandidateStatus,
  setProductCost,
  setStoreNiche,
  updateNiche,
} from "@dt/db";
import { addStore } from "@dt/scraper";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { dispatchDiscover, dispatchScrape } from "@/lib/github";

export interface ActionState {
  ok: boolean;
  message: string;
}

// Scraping a store takes minutes, longer than a Vercel function may run, so it always happens in GitHub Actions.
async function scheduleScrape(domain: string): Promise<string> {
  if (await dispatchScrape(domain)) return "Сбор данных запущен в GitHub Actions, обнови страницу через 3–5 минут.";
  return "Данные появятся после ближайшего планового сбора (каждые 6 часов) или запусти workflow scrape в GitHub Actions вручную.";
}

function optId(v: FormDataEntryValue | null): number | null {
  const n = Number(v);
  return v != null && v !== "" && Number.isFinite(n) ? n : null;
}

function numField(formData: FormData, key: string, fallback: number): number {
  const v = String(formData.get(key) ?? "").replace(",", ".").trim();
  const n = Number(v);
  return v !== "" && Number.isFinite(n) && n >= 0 ? n : fallback;
}

function parseKeywords(raw: FormDataEntryValue | null): string[] {
  const words = String(raw ?? "")
    .split(/[,\n]/)
    .map((w) => w.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set(words)];
}

export async function addStoreAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const input = String(formData.get("domain") ?? "").trim();
  if (!input) return { ok: false, message: "Введи домен магазина" };
  try {
    const store = await addStore(input);
    const nicheId = optId(formData.get("nicheId"));
    if (nicheId != null) await setStoreNiche(store.id, nicheId);
    const note = await scheduleScrape(store.domain);
    revalidatePath("/");
    if (nicheId != null) revalidatePath(`/niches/${nicheId}`);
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

export async function setStoreNicheAction(formData: FormData) {
  const storeId = Number(formData.get("storeId"));
  await setStoreNiche(storeId, optId(formData.get("nicheId")));
  revalidatePath(`/stores/${storeId}`);
  revalidatePath("/niches");
}

// --- niches ---

export async function createNicheAction(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return;
  const niche = await createNiche({ name, keywords: parseKeywords(formData.get("keywords")) });
  revalidatePath("/niches");
  redirect(`/niches/${niche.id}`);
}

export async function updateNicheAction(formData: FormData) {
  const id = Number(formData.get("id"));
  const name = String(formData.get("name") ?? "").trim();
  await updateNiche(id, {
    ...(name ? { name } : {}),
    keywords: parseKeywords(formData.get("keywords")),
    cac: numField(formData, "cac", 15),
    paymentFeePct: numField(formData, "paymentFeePct", 2.9),
    paymentFeeFixed: numField(formData, "paymentFeeFixed", 0.3),
    returnsPct: numField(formData, "returnsPct", 3),
  });
  revalidatePath(`/niches/${id}`);
  revalidatePath("/niches");
}

export async function deleteNicheAction(formData: FormData) {
  await deleteNiche(Number(formData.get("id")));
  revalidatePath("/niches");
  redirect("/niches");
}

// --- unit economics ---

export async function saveProductCostAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const productId = Number(formData.get("productId"));
  if (!Number.isFinite(productId)) return { ok: false, message: "Нет товара" };
  await setProductCost(productId, numField(formData, "cogs", 0), numField(formData, "shipping", 0));
  revalidatePath(`/products/${productId}`);
  const nicheId = optId(formData.get("nicheId"));
  if (nicheId != null) revalidatePath(`/niches/${nicheId}`);
  return { ok: true, message: "Закупка сохранена" };
}

// --- competitor discovery ---

export async function discoverAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const nicheId = Number(formData.get("nicheId"));
  if (!process.env.GH_DISPATCH_TOKEN) {
    return { ok: false, message: `GH_DISPATCH_TOKEN не задан: запусти локально npm run discover -- ${nicheId} или workflow discover в GitHub Actions.` };
  }
  if (await dispatchDiscover(nicheId)) {
    return { ok: true, message: "Поиск запущен в GitHub Actions, кандидаты появятся через 5–10 минут." };
  }
  return { ok: false, message: "Не удалось запустить workflow discover, проверь GH_REPO и права токена." };
}

export async function addCandidateAction(formData: FormData) {
  const candidate = await getCandidate(Number(formData.get("id")));
  if (!candidate) return;
  const store = await addStore(candidate.domain);
  await setStoreNiche(store.id, candidate.nicheId);
  await setCandidateStatus(candidate.id, "added");
  await scheduleScrape(store.domain);
  revalidatePath(`/niches/${candidate.nicheId}`);
  revalidatePath("/");
}

export async function ignoreCandidateAction(formData: FormData) {
  const candidate = await getCandidate(Number(formData.get("id")));
  if (!candidate) return;
  await setCandidateStatus(candidate.id, "ignored");
  revalidatePath(`/niches/${candidate.nicheId}`);
}
