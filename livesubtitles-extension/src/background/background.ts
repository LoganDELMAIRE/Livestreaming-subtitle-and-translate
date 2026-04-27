import type { ExtensionMessage } from '../types/messages';
import type { Settings } from '../types/settings';
import { DEFAULT_SETTINGS } from '../types/settings';
import { checkServerHealth } from '../shared/server-health';
import { HEALTH_CHECK_INTERVAL_MS, OFFSCREEN_URL } from '../shared/constants';

let captureTabId: number | null = null;
let healthCheckTimer: ReturnType<typeof setInterval> | null = null;

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.sync.set(DEFAULT_SETTINGS);
});

async function ensureOffscreenDocument(): Promise<void> {
  const existing = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT' as chrome.runtime.ContextType],
    documentUrls: [chrome.runtime.getURL(OFFSCREEN_URL)],
  });
  if (existing.length > 0) return;

  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: ['USER_MEDIA', 'AUDIO_PLAYBACK'] as chrome.offscreen.Reason[],
    justification: 'Tab audio capture and Whisper transcription',
  });
}

async function closeOffscreenDocument(): Promise<void> {
  const existing = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT' as chrome.runtime.ContextType],
  });
  if (existing.length > 0) {
    await chrome.offscreen.closeDocument();
  }
}

async function startCapture(tabId: number, settings: Settings): Promise<void> {
  captureTabId = tabId;

  await ensureOffscreenDocument();

  const streamId = await new Promise<string>((resolve, reject) => {
    chrome.tabCapture.getMediaStreamId({ targetTabId: tabId }, (id) => {
      const err = chrome.runtime.lastError;
      if (err) { reject(new Error(err.message)); return; }
      if (!id) { reject(new Error('empty streamId')); return; }
      resolve(id);
    });
  });

  await chrome.runtime.sendMessage({
    action: 'OFFSCREEN_START',
    streamId,
    settings,
    tabId,
  } satisfies ExtensionMessage);

  startHealthCheck(settings.serverPort);
}

async function stopCapture(tabId: number): Promise<void> {
  captureTabId = null;
  stopHealthCheck();

  chrome.runtime.sendMessage({ action: 'OFFSCREEN_STOP' } satisfies ExtensionMessage).catch(() => {});
  setTimeout(() => closeOffscreenDocument(), 500);

  chrome.tabs.sendMessage(tabId, { action: 'STOP' } satisfies ExtensionMessage).catch(() => {});
}

function startHealthCheck(port: number): void {
  stopHealthCheck();
  healthCheckTimer = setInterval(async () => {
    const status = await checkServerHealth(port);
    const tabId = captureTabId;
    if (tabId) {
      chrome.tabs.sendMessage(tabId, {
        action: 'SERVER_STATUS',
        reachable: status.reachable,
        modelLoaded: status.modelLoaded,
      } satisfies ExtensionMessage).catch(() => {});
    }
  }, HEALTH_CHECK_INTERVAL_MS);
}

function stopHealthCheck(): void {
  if (healthCheckTimer !== null) {
    clearInterval(healthCheckTimer);
    healthCheckTimer = null;
  }
}

chrome.runtime.onMessage.addListener(
  (message: ExtensionMessage, sender, sendResponse) => {
    if (message.action === 'START_CAPTURE') {
      const tabId = message.tabId ?? sender.tab?.id;
      if (!tabId) {
        sendResponse({ success: false, error: 'tabId not found' });
        return false;
      }
      startCapture(tabId, message.settings)
        .then(() => sendResponse({ success: true }))
        .catch((err: Error) => sendResponse({ success: false, error: err.message }));
      return true;
    }

    if (message.action === 'STOP_CAPTURE') {
      const tabId = message.tabId ?? captureTabId;
      if (tabId) {
        stopCapture(tabId)
          .then(() => sendResponse({ success: true }))
          .catch(() => sendResponse({ success: true }));
      } else {
        sendResponse({ success: true });
      }
      return true;
    }

    if (message.action === 'GET_ACTIVE_TAB') {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        sendResponse({ tabId: tabs[0]?.id ?? null });
      });
      return true;
    }

    if (message.action === 'OFFSCREEN_READY') {
      sendResponse({ ok: true });
      return false;
    }

    if (message.action === 'TRANSCRIPT') {
      const targetTabId = message.tabId ?? captureTabId;
      if (targetTabId) {
        chrome.tabs.sendMessage(targetTabId, message).catch(() => {});
      }
      sendResponse({ received: true });
      return false;
    }

    if (message.action === 'UPDATE_SETTINGS') {
      chrome.runtime.sendMessage({
        action: 'OFFSCREEN_UPDATE_SETTINGS',
        settings: message.settings,
      } satisfies ExtensionMessage).catch(() => {});
      sendResponse({ ok: true });
      return false;
    }

    if (message.action === 'SAVE_LOGS') {
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      if (message.transcriptLines.length > 0) {
        const content = message.transcriptLines.join('\n');
        const dataUrl = 'data:text/plain;charset=utf-8,' + encodeURIComponent(content);
        chrome.downloads.download({
          url: dataUrl,
          filename: `livesubtitles-original-${timestamp}.txt`,
          saveAs: false,
        });
      }
      if (message.translatedLines.length > 0) {
        const content = message.translatedLines.join('\n');
        const dataUrl = 'data:text/plain;charset=utf-8,' + encodeURIComponent(content);
        chrome.downloads.download({
          url: dataUrl,
          filename: `livesubtitles-traduit-${timestamp}.txt`,
          saveAs: false,
        });
      }
      sendResponse({ ok: true });
      return false;
    }

    return false;
  }
);
