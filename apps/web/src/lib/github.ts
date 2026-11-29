/** Triggers a workflow in GitHub Actions. Returns false when not configured. */
export async function dispatchWorkflow(file: string, inputs: Record<string, string>): Promise<boolean> {
  const token = process.env.GH_DISPATCH_TOKEN;
  const repo = process.env.GH_REPO;
  if (!token || !repo) return false;
  const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${file}/dispatches`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
    },
    body: JSON.stringify({ ref: process.env.GH_REF ?? "main", inputs }),
  });
  if (!res.ok) console.error(`workflow ${file} dispatch failed`, res.status, await res.text());
  return res.ok;
}

export function dispatchScrape(domain = ""): Promise<boolean> {
  return dispatchWorkflow("scrape.yml", { domain });
}

export function dispatchDiscover(nicheId: number): Promise<boolean> {
  return dispatchWorkflow("discover.yml", { niche: String(nicheId) });
}
