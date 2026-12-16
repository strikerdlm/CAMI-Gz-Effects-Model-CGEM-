/**
 * Typed axios client + React Query hooks for the FastAPI service.
 *
 * Base URL configurable via VITE_API_URL (default
 * http://127.0.0.1:8000). Each hook wraps a queryKey / mutationFn pair
 * so cached responses remain consistent across pages.
 */

import axios, { type AxiosError } from 'axios';
import {
  useMutation,
  useQuery,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import type {
  HealthResponse,
  PredictionRequest,
  PredictionResponse,
  RunCGEMRequest,
  CGEMRunResponse,
  SensitivityResponse,
  SweepRequest,
  SweepResponse,
  VersionResponse,
  TargetName,
} from './types';
import { readUserPrefs } from '../state/useUserPrefs';

// ── HTTP client ──────────────────────────────────────────────────────
// Base URL is read per-request from the user prefs store so the
// Settings page can switch backends without a reload.

export const cgemHttp = axios.create({
  timeout: 60_000,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

cgemHttp.interceptors.request.use((cfg) => {
  cfg.baseURL = readUserPrefs().apiUrl;
  return cfg;
});

export type ApiError = AxiosError<{ detail?: string }>;

// ── Raw client functions ─────────────────────────────────────────────

export async function getHealth(): Promise<HealthResponse> {
  const { data } = await cgemHttp.get<HealthResponse>('/healthz');
  return data;
}

export async function getVersion(): Promise<VersionResponse> {
  const { data } = await cgemHttp.get<VersionResponse>('/version');
  return data;
}

export async function getSensitivity(target: TargetName): Promise<SensitivityResponse> {
  const { data } = await cgemHttp.get<SensitivityResponse>(`/sensitivity/${target}`);
  return data;
}

export async function postPredict(req: PredictionRequest): Promise<PredictionResponse> {
  const { data } = await cgemHttp.post<PredictionResponse>('/predict', req);
  return data;
}

export async function postSweep(req: SweepRequest): Promise<SweepResponse> {
  const { data } = await cgemHttp.post<SweepResponse>('/sweep', req);
  return data;
}

export async function postRunCgem(req: RunCGEMRequest): Promise<CGEMRunResponse> {
  const { mode = 'fortran', ...native } = req;
  const { data } = mode === 'fortran'
    ? await cgemHttp.post<CGEMRunResponse>('/run-cgem', native)
    : await cgemHttp.post<CGEMRunResponse>('/simulate-python', req);
  return data;
}

// ── React Query hooks ────────────────────────────────────────────────

export function useHealth(): UseQueryResult<HealthResponse, ApiError> {
  return useQuery({
    queryKey: ['health'],
    queryFn: getHealth,
    staleTime: 30_000,
    refetchInterval: (query) => (query.state.status === 'error' ? 5_000 : false),
  });
}

export function useVersion(): UseQueryResult<VersionResponse, ApiError> {
  return useQuery({
    queryKey: ['version'],
    queryFn: getVersion,
    refetchInterval: (query) => (query.state.status === 'error' ? 5_000 : false),
  });
}

export function useSensitivity(
  target: TargetName | null,
): UseQueryResult<SensitivityResponse, ApiError> {
  return useQuery({
    queryKey: ['sensitivity', target],
    queryFn: () => getSensitivity(target as TargetName),
    enabled: target !== null,
    retry: 2,
  });
}

/** One-shot prediction. Returns a mutation so the caller controls when
 *  the request fires (matches the form-submission UX of PredictionPage). */
export function usePredict(): UseMutationResult<
  PredictionResponse,
  ApiError,
  PredictionRequest
> {
  return useMutation({
    mutationFn: postPredict,
    retry: false,
  });
}

export function useSweep(): UseMutationResult<SweepResponse, ApiError, SweepRequest> {
  return useMutation({
    mutationFn: postSweep,
    retry: false,
  });
}

export function useRunCgem(): UseMutationResult<
  CGEMRunResponse,
  ApiError,
  RunCGEMRequest
> {
  return useMutation({
    mutationFn: postRunCgem,
    retry: false,
  });
}

/** Helper: render the `detail` error message from a FastAPI 4xx/5xx. */
export function apiErrorMessage(err: unknown): string {
  if (!err) return 'Unknown error';
  if (typeof err === 'object' && err !== null) {
    const e = err as ApiError;
    if (e.response?.data?.detail) return e.response.data.detail;
    if (e.message) return e.message;
  }
  return String(err);
}

/** Reactive accessor — reads the current prefs URL at call time.
 *  Kept as an exported constant string for legacy callers that just want
 *  to log the URL (DashboardPage.ApiStatusBanner uses this). */
export const cgemApiBaseURL: string = readUserPrefs().apiUrl;
