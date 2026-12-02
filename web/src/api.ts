import type { Alert, HistoryPoint, MachineSummary } from "./types";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `${init?.method ?? "GET"} ${path} failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  machines: () => request<MachineSummary[]>("/api/machines"),
  openAlerts: () => request<Alert[]>("/api/alerts?status=open"),
  history: (machineId: string, minutes: number) =>
    request<HistoryPoint[]>(`/api/machines/${encodeURIComponent(machineId)}/telemetry?minutes=${minutes}`),
  acknowledge: (alertId: number, by: string) =>
    request<Alert>(`/api/alerts/${alertId}/ack`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ by }),
    }),
};
