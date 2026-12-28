export type User = { id: string; email: string; name: string };
export type ProjectSummary = {
  id: string; name: string; status: "draft" | "published";
  publishedUrl: string | null; version: number; updatedAt: string;
};

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined
  }).catch(() => {
    throw new ApiError("Can't reach the server. Check your connection.", 0);
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new ApiError(data.error ?? "Request failed", response.status);
  return data;
}
