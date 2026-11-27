/**
 * Small API client for the EldenOS backend.
 *
 * Web: requests use the relative `/api/v1/ping` path. Nginx serves the static
 * Expo export and proxies `/api/` to the FastAPI container, so the browser
 * only ever talks to one origin.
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

export class ApiConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ApiConfigError";
  }
}

const REQUEST_TIMEOUT_MS = 6000;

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

export async function fetchPing(): Promise<PingResponse> {
  const baseUrl = getApiBaseUrl();

  if (baseUrl === null) {
    throw new ApiConfigError(
      "EXPO_PUBLIC_API_URL is not set. Add it to a local .env file so the Android app can reach the backend."
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${baseUrl}/api/v1/ping`, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`The backend responded with status ${response.status}.`);
    }

    return (await response.json()) as PingResponse;
  } catch (error) {
    if (error instanceof ApiConfigError) {
      throw error;
    }
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("The backend did not respond in time.");
    }
    throw new Error("The backend could not be reached.");
  } finally {
    clearTimeout(timeout);
  }
}
