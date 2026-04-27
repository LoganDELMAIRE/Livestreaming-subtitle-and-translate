import type { Settings } from './settings';

export type ExtensionMessage =
  | { action: 'START'; tabId?: number }
  | { action: 'STOP'; tabId?: number }
  | { action: 'START_CAPTURE'; tabId?: number; settings: Settings }
  | { action: 'STOP_CAPTURE'; tabId?: number }
  | { action: 'OFFSCREEN_START'; streamId: string; settings: Settings; tabId: number }
  | { action: 'OFFSCREEN_STOP' }
  | { action: 'OFFSCREEN_UPDATE_SETTINGS'; settings: Partial<Settings> }
  | { action: 'OFFSCREEN_READY' }
  | {
      action: 'TRANSCRIPT';
      text: string;
      translated: string;
      detectedLang: string;
      isFinal: boolean;
      isError: boolean;
      isSilence: boolean;
      tabId: number;
    }
  | { action: 'SERVER_STATUS'; reachable: boolean; modelLoaded: string | null }
  | { action: 'GET_STATUS' }
  | { action: 'GET_ACTIVE_TAB' }
  | { action: 'UPDATE_SETTINGS'; settings: Partial<Settings> }
  | { action: 'SAVE_LOGS'; transcriptLines: string[]; translatedLines: string[] };
