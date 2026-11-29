import { execFile } from "node:child_process";

const USER_AGENTS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
];

const DELAY_MS = Number(process.env.REQUEST_DELAY_MS ?? 1500);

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
  retryAfter: number;
}

export interface RequestOptions {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  /** Longest Retry-After we are willing to sleep through before giving up with RateLimitedError. */
  maxRetryWaitMs?: number;
}

async function viaFetch(url: string, opts: RequestOptions, headers: Record<string, string>): Promise<FetchResult> {
  const res = await fetch(url, {
    method: opts.method ?? "GET",
    body: opts.body,
    headers,
    redirect: "follow",
    signal: AbortSignal.timeout(25_000),
  });
  return {
    status: res.status,
    url: res.url,
    text: await res.text(),
    retryAfter: Number(res.headers.get("retry-after")) || 0,
  };
}

const CURL_MARK = "\n__DT_CURL__";

// Shopify answers Node's built-in fetch with 429 based on its TLS fingerprint, while curl gets through.
function viaCurl(url: string, opts: RequestOptions, headers: Record<string, string>): Promise<FetchResult> {
  const args = ["-sS", "-L", "--compressed", "--max-time", "25", "-X", opts.method ?? "GET"];
  for (const [k, v] of Object.entries(headers)) args.push("-H", `${k}: ${v}`);
  if (opts.body != null) args.push("--data-raw", opts.body);
  args.push("-w", `${CURL_MARK}%{http_code}|%header{retry-after}|%{url_effective}`, url);

  return new Promise((resolve, reject) => {
    execFile(
      process.platform === "win32" ? "curl.exe" : "curl",
      args,
      { encoding: "buffer", maxBuffer: 64 * 1024 * 1024, windowsHide: true },
      (err, stdout) => {
        if (err) return reject(err);
        const out = stdout.toString("utf8");
        const at = out.lastIndexOf(CURL_MARK);
        if (at < 0) return reject(new Error(`unexpected curl output for ${url}`));
        const [code, retryAfter, effectiveUrl] = out.slice(at + CURL_MARK.length).split("|");
        resolve({
          status: Number(code),
          url: effectiveUrl || url,
          text: out.slice(0, at),
          retryAfter: Number(retryAfter) || 0,
        });
      },
    );
  });
}

export async function request(url: string, opts: RequestOptions = {}, retries = 3): Promise<FetchResult> {
  const transport = process.env.HTTP_CLIENT === "fetch" ? viaFetch : viaCurl;
  for (let attempt = 0; ; attempt++) {
    await throttle();
    try {
      const res = await transport(url, opts, {
        "user-agent": USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)],
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "accept-language": "en-US,en;q=0.9",
        ...(opts.headers ?? {}),
      });
      if (res.status === 429 || res.status >= 500) {
        const retryAfterMs = res.retryAfter * 1000;
        if (attempt < retries && retryAfterMs <= (opts.maxRetryWaitMs ?? MAX_RETRY_WAIT_MS)) {
          await sleep(Math.max(retryAfterMs, 2000 * 2 ** attempt));
          continue;
        }
        if (res.status === 429) throw new RateLimitedError(url);
      }
      return res;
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
