export interface TranscribeResponse {
  transcript: string;
  translated: string;
  detected_lang: string;
  lang_confidence: number;
  is_silence: boolean;
  duration_ms: number;
  model_used: string;
}

export interface HealthResponse {
  status: 'ok' | 'loading';
  whisper_ready: boolean;
  argos_ready: boolean;
  model_loaded: string | null;
  version: string;
}

export interface ModelsResponse {
  whisper_models: string[];
  argos_pairs: Array<{ from_lang: string; to_lang: string }>;
}
