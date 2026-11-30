/**
 * API client for the EldenOS backend.
 *
 * Web: requests use relative `/api/...` paths. Nginx serves the static Expo
 * export and proxies `/api/` to FastAPI, so the browser only talks to one
 * origin.
 *
 * Android: `localhost` points at the phone itself, so the backend base URL
 * must be supplied explicitly through `EXPO_PUBLIC_API_URL`.
 */

import { Platform } from "react-native";

export type PingResponse = {
  service: string;
  version: string;
  status: string;
  db: string;
};

export type ActionType = "reminder" | "calendar_event" | "whatsapp_message";

export type PlanStatus =
  | "needs_clarification"
  | "pending_confirmation"
  | "confirmed"
  | "executing"
  | "completed"
  | "partially_completed"
  | "failed"
  | "cancelled";

export type ActionStatus =
  | "needs_clarification"
  | "pending_confirmation"
  | "approved"
  | "awaiting_device_execution"
  | "executing"
  | "succeeded"
  | "failed"
  | "skipped";

export type ActionDraft = {
  action_type: ActionType;
  title: string;
  payload: Record<string, unknown>;
  missing_fields: string[];
};

export type PlanDraft = {
  source_text: string;
  summary: string;
  actions: ActionDraft[];
  clarifications: string[];
};

export type ActionRecord = ActionDraft & {
  id: string;
  plan_id: string;
  position: number;
  status: ActionStatus;
  result: Record<string, unknown> | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
};

export type PlanRecord = {
  id: string;
  source_text: string;
  summary: string;
  status: PlanStatus;
  clarifications: string[];
  actions: ActionRecord[];
  created_at: string;
  updated_at: string;
};

export type PlanConfirmResponse = {
  plan: PlanRecord;
  message: string;
};

export type PlanExecutionResponse = {
  plan_id: string;
  status: PlanStatus;
  actions: ActionRecord[];
  message: string;
};

export type ActionResultRequest = {
  status: "succeeded" | "failed";
  result?: Record<string, unknown> | null;
  error_message?: string | null;
};

export class ApiConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ApiConfigError";
  }
}

export class ApiError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

const PING_TIMEOUT_MS = 6000;
const REQUEST_TIMEOUT_MS = 15000;

function normalizeBaseUrl(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

export function getApiBaseUrl(): string | null {
  if (Platform.OS === "web") {
    return "";
  }

  const configured = process.env.EXPO_PUBLIC_API_URL;
  if (!configured || configured.trim().length === 0) {
    return null;
  }

  return normalizeBaseUrl(configured);
}

export function isApiConfigured(): boolean {
  return getApiBaseUrl() !== null;
}

function extractDetail(data: unknown): string | null {
  if (!data || typeof data !== "object") {
    return null;
  }

  const detail = (data as { detail?: unknown }).detail;
  if (typeof detail === "string") {
    return detail;
  }

  if (Array.isArray(detail)) {
    const messages = detail
      .map((item) => {
        if (
          item &&
          typeof item === "object" &&
          typeof (item as { msg?: unknown }).msg === "string"
        ) {
          return (item as { msg: string }).msg;
        }
        return null;
      })
      .filter((message): message is string => Boolean(message));

    if (messages.length > 0) {
      return messages.join(" ");
    }
  }

  return null;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  timeoutMs: number = REQUEST_TIMEOUT_MS
): Promise<T> {
  const baseUrl = getApiBaseUrl();

  if (baseUrl === null) {
    throw new ApiConfigError(
      "EXPO_PUBLIC_API_URL is not set. Add it to a local .env file so the Android app can reach the backend."
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers: {
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.headers ?? {}),
      },
      signal: controller.signal,
    });

    const text = await response.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }

    if (!response.ok) {
      throw new ApiError(
        extractDetail(data) ??
          `The service responded with status ${response.status}.`,
        response.status
      );
    }

    if (data === null) {
      throw new ApiError(
        "The service returned an unexpected response.",
        response.status
      );
    }

    return data as T;
  } catch (error) {
    if (error instanceof ApiError || error instanceof ApiConfigError) {
      throw error;
    }
    if (error instanceof Error && error.name === "AbortError") {
      throw new ApiError(
        "The service took too long to respond. Please try again."
      );
    }
    throw new ApiError(
      "We could not reach the EldenOS service. Please check your connection and try again."
    );
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchPing(): Promise<PingResponse> {
  return request<PingResponse>("/api/v1/ping", { method: "GET" }, PING_TIMEOUT_MS);
}

export async function parseInstruction(sourceText: string): Promise<PlanDraft> {
  return request<PlanDraft>("/api/v1/parse", {
    method: "POST",
    body: JSON.stringify({ source_text: sourceText }),
  });
}

export async function listPlans(limit = 50): Promise<PlanRecord[]> {
  return request<PlanRecord[]>(
    `/api/v1/plans?limit=${encodeURIComponent(String(limit))}`,
    { method: "GET" }
  );
}

export async function createPlan(draft: PlanDraft): Promise<PlanRecord> {
  return request<PlanRecord>("/api/v1/plans", {
    method: "POST",
    body: JSON.stringify(draft),
  });
}

export async function confirmPlan(
  planId: string
): Promise<PlanConfirmResponse> {
  return request<PlanConfirmResponse>(
    `/api/v1/plans/${encodeURIComponent(planId)}/confirm`,
    { method: "POST" }
  );
}

export async function executePlan(
  planId: string
): Promise<PlanExecutionResponse> {
  return request<PlanExecutionResponse>(
    `/api/v1/plans/${encodeURIComponent(planId)}/execute`,
    { method: "POST" }
  );
}

export async function recordActionResult(
  planId: string,
  actionId: string,
  payload: ActionResultRequest
): Promise<PlanExecutionResponse> {
  return request<PlanExecutionResponse>(
    `/api/v1/plans/${encodeURIComponent(planId)}/actions/${encodeURIComponent(
      actionId
    )}/result`,
    { method: "POST", body: JSON.stringify(payload) }
  );
}

export async function updatePlanAction(
  planId: string,
  actionId: string,
  updates: { title?: string; payload?: Record<string, unknown> }
): Promise<PlanRecord> {
  return request<PlanRecord>(
    `/api/v1/plans/${encodeURIComponent(planId)}/actions/${encodeURIComponent(
      actionId
    )}`,
    { method: "PATCH", body: JSON.stringify(updates) }
  );
}

export async function deletePlanAction(
  planId: string,
  actionId: string
): Promise<PlanRecord> {
  return request<PlanRecord>(
    `/api/v1/plans/${encodeURIComponent(planId)}/actions/${encodeURIComponent(
      actionId
    )}`,
    { method: "DELETE" }
  );
}
