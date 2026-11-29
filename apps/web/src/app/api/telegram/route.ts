import { webhookCallback } from "grammy";
import { getBot } from "@/lib/bot";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!process.env.TELEGRAM_WEBHOOK_SECRET) {
    return new Response("TELEGRAM_WEBHOOK_SECRET is not set", { status: 500 });
  }
  const handler = webhookCallback(getBot(), "std/http", {
    secretToken: process.env.TELEGRAM_WEBHOOK_SECRET,
    timeoutMilliseconds: 55_000,
  });
  return handler(req);
}
