/** Triggers the scrape workflow in GitHub Actions. Returns false when not configured. */
export async function dispatchScrape(domain = ""): Promise<boolean> {
  const token = process.env.GH_DISPATCH_TOKEN;
  const repo = process.env.GH_REPO;
  if (!token || !repo) return false;
  const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/scrape.yml/dispatches`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
    },
    body: JSON.stringify({ ref: process.env.GH_REF ?? "main", inputs: { domain } }),
  });
  if (!res.ok) console.error("workflow dispatch failed", res.status, await res.text());
  return res.ok;
}
