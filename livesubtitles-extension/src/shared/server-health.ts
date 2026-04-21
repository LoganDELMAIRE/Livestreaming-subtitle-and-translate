import type { HealthResponse } from '../types/api';
import { HEALTH_CHECK_TIMEOUT_MS, SERVER_BASE_URL } from './constants';

export interface HealthStatus {
  reachable: boolean;
  whisperReady: boolean;
  modelLoaded: string | null;
  reason?: string;
}

export async function checkServerHealth(port: number): Promise<HealthStatus> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HEALTH_CHECK_TIMEOUT_MS);

  try {
    const res = await fetch(`${SERVER_BASE_URL(port)}/health`, {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      return { reachable: false, whisperReady: false, modelLoaded: null, reason: `HTTP ${res.status}` };
    }

    const data = (await res.json()) as HealthResponse;
    return {
      reachable: true,
      whisperReady: data.whisper_ready,
      modelLoaded: data.model_loaded,
    };
  } catch (err: unknown) {
    clearTimeout(timer);
    const reason = (err as Error).name === 'AbortError' ? 'timeout' : 'refused';
    return { reachable: false, whisperReady: false, modelLoaded: null, reason };
  }
}
