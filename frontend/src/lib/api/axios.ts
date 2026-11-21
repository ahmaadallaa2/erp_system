import axios, { type AxiosError, type InternalAxiosRequestConfig } from "axios";
import { useAuthStore } from "../../app/store/auth-store";
import { API_ENDPOINTS } from "./endpoints";

const DEFAULT_API_BASE_URL = "http://127.0.0.1:9000/api";

function resolveApiBaseUrl() {
  const configured = import.meta.env.VITE_API_BASE_URL?.trim();
  if (!configured || configured === "undefined" || configured === "null") {
    return DEFAULT_API_BASE_URL;
  }
  return configured.replace(/\/+$/, "");
}

export const api = axios.create({
  baseURL: resolveApiBaseUrl(),
});

const refreshClient = axios.create({
  baseURL: resolveApiBaseUrl(),
});

type RetriableRequestConfig = InternalAxiosRequestConfig & {
  _retry?: boolean;
};

let refreshPromise: Promise<string | null> | null = null;

api.interceptors.request.use((config) => {
  const accessToken = useAuthStore.getState().accessToken;

  if (accessToken) {
    setAuthorizationHeader(config, accessToken);
  }

  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as RetriableRequestConfig | undefined;
    const status = error.response?.status;

    if (!originalRequest || status !== 401 || originalRequest._retry) {
      return Promise.reject(error);
    }

    const requestUrl = String(originalRequest.url || "");
    if (isAuthEndpoint(requestUrl)) {
      return Promise.reject(error);
    }

    // No bearer was sent: usually a hydration race or a public call.
    // Refreshing/logging out here clears a valid session incorrectly.
    if (!requestHadAuthorization(originalRequest)) {
      return Promise.reject(error);
    }

    const refreshToken = useAuthStore.getState().refreshToken;
    if (!refreshToken) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;

    const accessToken = await refreshAccessToken();
    if (!accessToken) {
      forceLogoutToLogin();
      return Promise.reject(error);
    }

    setAuthorizationHeader(originalRequest, accessToken);
    return api(originalRequest);
  }
);

function isAuthEndpoint(url: string) {
  return (
    url.includes(API_ENDPOINTS.auth.login) ||
    url.includes(API_ENDPOINTS.auth.refresh)
  );
}

function requestHadAuthorization(config: InternalAxiosRequestConfig) {
  const headers = config.headers;
  if (!headers) return false;

  if (typeof headers.get === "function") {
    return Boolean(headers.get("Authorization") || headers.get("authorization"));
  }

  const record = headers as Record<string, unknown>;
  return Boolean(record.Authorization || record.authorization);
}

function setAuthorizationHeader(config: InternalAxiosRequestConfig, accessToken: string) {
  const value = `Bearer ${accessToken}`;
  if (!config.headers) {
    config.headers = {} as InternalAxiosRequestConfig["headers"];
  }

  if (typeof config.headers.set === "function") {
    config.headers.set("Authorization", value);
    return;
  }

  (config.headers as Record<string, string>).Authorization = value;
}

async function refreshAccessToken(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = doRefreshAccessToken().finally(() => {
      refreshPromise = null;
    });
  }

  return refreshPromise;
}

async function doRefreshAccessToken(): Promise<string | null> {
  const { refreshToken, setAccessToken, logout } = useAuthStore.getState();

  if (!refreshToken) {
    return null;
  }

  try {
    const response = await refreshClient.post<{ access: string }>(
      API_ENDPOINTS.auth.refresh,
      { refresh: refreshToken }
    );
    const access = response.data.access;

    if (!access) {
      logout();
      return null;
    }

    setAccessToken(access);
    return access;
  } catch {
    logout();
    return null;
  }
}

function forceLogoutToLogin() {
  useAuthStore.getState().logout();

  if (typeof window !== "undefined" && window.location.pathname !== "/login") {
    window.location.assign("/login");
  }
}
