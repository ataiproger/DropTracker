const USER_AGENTS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
];

const DELAY_MS = Number(process.env.REQUEST_DELAY_MS ?? 700);

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let lastRequestAt = 0;

async function throttle() {
  const wait = lastRequestAt + DELAY_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequestAt = Date.now();
}

export class RateLimitedError extends Error {
  constructor(url: string) {
    super(`Shopify rate limit (429) for ${new URL(url).host}: IP временно ограничен, попробуй позже или с другого IP`);
  }
}

const MAX_RETRY_WAIT_MS = 30_000;

export interface FetchResult {
  status: number;
  url: string;
  text: string;
  headers: Headers;
}

export async function request(
  url: string,
  init: RequestInit = {},
  retries = 3,
): Promise<FetchResult> {
  for (let attempt = 0; ; attempt++) {
    await throttle();
    try {
      const res = await fetch(url, {
        ...init,
        redirect: "follow",
        signal: AbortSignal.timeout(20_000),
        headers: {
          "user-agent": USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)],
          "accept-language": "en-US,en;q=0.9",
          ...(init.headers ?? {}),
        },
      });
      if (res.status === 429 || res.status >= 500) {
        const retryAfterMs = (Number(res.headers.get("retry-after")) || 0) * 1000;
        if (attempt < retries && retryAfterMs <= MAX_RETRY_WAIT_MS) {
          await sleep(Math.max(retryAfterMs, 2000 * 2 ** attempt));
          continue;
        }
        if (res.status === 429) throw new RateLimitedError(url);
      }
      return { status: res.status, url: res.url, text: await res.text(), headers: res.headers };
    } catch (err) {
      if (err instanceof RateLimitedError || attempt >= retries) throw err;
      await sleep(2000 * 2 ** attempt);
    }
  }
}

export async function getJson<T>(url: string): Promise<T | null> {
  const res = await request(url, { headers: { accept: "application/json" } });
  if (res.status !== 200) return null;
  try {
    return JSON.parse(res.text) as T;
  } catch {
    return null;
  }
}
