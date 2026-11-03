import { useQuery } from '@tanstack/react-query';
import { env } from '@/config/env';
import { apiFetch, ApiError } from '@shared/api/client';
import type { HealthStatusResponse } from '@/types/health';

export const HEALTH_QUERY_KEY = ['system', 'health'] as const;

export function useHealth() {
  return useQuery<HealthStatusResponse, ApiError>({
    queryKey: HEALTH_QUERY_KEY,
    queryFn: () =>
      apiFetch<HealthStatusResponse>('/health', {
        baseUrl: env.apiUrl,
      }),
    retry: false,
    refetchOnWindowFocus: false,
  });
}
