export type WhisperModel = 'tiny' | 'base' | 'small' | 'medium' | 'large-v3';
export type SubtitleTheme = 'white' | 'cyan' | 'yellow' | 'green';
export type SubtitlePosition = 'top' | 'middle' | 'bottom';

export interface Settings {
  sourceLang: string;
  targetLang: string;
  whisperModel: WhisperModel;
  showOriginal: boolean;
  subtitleTheme: SubtitleTheme;
  fontSize: number;
  subtitlePosition: SubtitlePosition;
  autoActivate: boolean;
  serverPort: number;
  chunkDurationMs: number;
  saveTranscript: boolean;
  saveTranslated: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  sourceLang: 'auto',
  targetLang: 'fr',
  whisperModel: 'large-v3',
  showOriginal: true,
  subtitleTheme: 'white',
  fontSize: 22,
  subtitlePosition: 'bottom',
  autoActivate: false,
  serverPort: 8765,
  chunkDurationMs: 4000,
  saveTranscript: false,
  saveTranslated: false,
};
