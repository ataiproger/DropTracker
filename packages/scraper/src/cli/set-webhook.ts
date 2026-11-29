const token = process.env.TELEGRAM_BOT_TOKEN;
const publicUrl = process.env.PUBLIC_URL?.replace(/\/$/, "");
const secret = process.env.TELEGRAM_WEBHOOK_SECRET;

if (!token || !publicUrl || !secret) {
  console.error("Set TELEGRAM_BOT_TOKEN, PUBLIC_URL and TELEGRAM_WEBHOOK_SECRET in .env");
  process.exit(1);
}

const api = (method: string, body: unknown) =>
  fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).then((r) => r.json());

console.log(
  await api("setWebhook", {
    url: `${publicUrl}/api/telegram`,
    secret_token: secret,
    allowed_updates: ["message"],
  }),
);
console.log(
  await api("setMyCommands", {
    commands: [
      { command: "list", description: "Отслеживаемые магазины" },
      { command: "add", description: "Добавить магазин: /add store.com" },
      { command: "top", description: "Бестселлеры: /top store.com" },
      { command: "report", description: "Сводка за сутки" },
      { command: "remove", description: "Удалить магазин: /remove store.com" },
    ],
  }),
);

export {};
