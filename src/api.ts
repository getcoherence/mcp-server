/**
 * Lightweight HTTP client for the Coherence platform API.
 * Avoids importing @brightyard/sdk to keep the MCP server dependency-free.
 */

export interface ApiConfig {
  baseUrl: string;
  token: string;
}

let config: ApiConfig | null = null;

export function configure(cfg: ApiConfig) {
  config = cfg;
}

export function getConfig(): ApiConfig {
  if (!config) {
    throw new Error(
      "API not configured. Set COHERENCE_API_URL and COHERENCE_API_TOKEN environment variables."
    );
  }
  return config;
}

/**
 * Get the origin (scheme + host) from the configured base URL.
 * Useful for calling sibling services (e.g. outreach) on the same host.
 */
export function getOrigin(): string {
  const { baseUrl } = getConfig();
  const url = new URL(baseUrl);
  return url.origin;
}

export async function api<T = unknown>(
  method: string,
  path: string,
  body?: unknown,
  query?: Record<string, string | number | boolean | undefined>
): Promise<T> {
  const { baseUrl, token } = getConfig();

  // If path is already an absolute URL, use it directly; otherwise concatenate with base
  let url: URL;
  if (path.startsWith("http://") || path.startsWith("https://")) {
    url = new URL(path);
  } else {
    const trimmedBase = baseUrl.replace(/\/+$/, "");
    const trimmedPath = path.startsWith("/") ? path : `/${path}`;
    url = new URL(`${trimmedBase}${trimmedPath}`);
  }
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v != null) url.searchParams.set(k, String(v));
    }
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
    Authorization: `Bearer ${token}`,
  };

  const init: RequestInit = { method, headers };

  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }

  const res = await fetch(url.toString(), init);

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`API ${method} ${path} → ${res.status}: ${text}`);
  }

  if (res.status === 204) return undefined as T;

  return (await res.json()) as T;
}
