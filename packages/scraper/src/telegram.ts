import { getDb, tgChats } from "@dt/db";

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function allowedChatIds(): number[] {
  return (process.env.TELEGRAM_ALLOWED_IDS ?? "")
    .split(/[,\s]+/)
    .filter(Boolean)
    .map(Number)
    .filter(Number.isFinite);
}

async function recipients(): Promise<number[]> {
  const rows = await getDb().select({ chatId: tgChats.chatId }).from(tgChats);
  const allowed = allowedChatIds();
  const fromDb = rows.map((r) => r.chatId).filter((id) => !allowed.length || allowed.includes(id));
  return [...new Set([...allowed, ...fromDb])];
}

export async function sendTelegram(text: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return;
  const chunks: string[] = [];
  for (let rest = text; rest.length; ) {
    let cut = rest.length > 3900 ? rest.lastIndexOf("\n", 3900) : rest.length;
    if (cut <= 0) cut = Math.min(3900, rest.length);
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n/, "");
  }
  for (const chatId of await recipients()) {
    for (const chunk of chunks) {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: chunk,
          parse_mode: "HTML",
          disable_web_page_preview: true,
        }),
      });
      if (!res.ok) console.warn(`telegram send to ${chatId} failed: ${res.status} ${await res.text()}`);
    }
  }
}
