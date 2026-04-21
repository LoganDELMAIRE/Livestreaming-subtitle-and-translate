export const DEFAULT_PORT = 8765;
export const SERVER_BASE_URL = (port: number) => `http://localhost:${port}`;
export const HEALTH_CHECK_INTERVAL_MS = 15_000;
export const HEALTH_CHECK_TIMEOUT_MS = 2_000;
export const MIN_AUDIO_BYTES = 1_000;
export const MAX_QUEUE_DEPTH = 2;
export const BACKOFF_DELAYS_MS = [2_000, 4_000, 8_000, 15_000, 30_000];
export const OFFSCREEN_URL = 'offscreen.html';
