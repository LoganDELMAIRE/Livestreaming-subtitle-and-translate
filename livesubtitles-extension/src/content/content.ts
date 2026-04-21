import type { ExtensionMessage } from '../types/messages';
import type { Settings } from '../types/settings';
import { DEFAULT_SETTINGS } from '../types/settings';

if ((window as unknown as Record<string, unknown>).__livesubtitles_v3) {
  throw new Error('already injected');
}
(window as unknown as Record<string, unknown>).__livesubtitles_v3 = true;

const STATE = {
  active: false,
  settings: { ...DEFAULT_SETTINGS } as Settings,
  lastTranscript: '',
  hideTimeout: null as ReturnType<typeof setTimeout> | null,
};

function createOverlay(): void {
  removeOverlay();
  if (!document.body) {
    setTimeout(createOverlay, 200);
    return;
  }

  const handle = document.createElement('div');
  handle.id = 'livesubtitles-drag-handle';
  handle.title = 'Drag to reposition';
  makeDraggable(handle);
  document.body.appendChild(handle);

  const container = document.createElement('div');
  container.id = 'livesubtitles-container';
  container.setAttribute('data-theme', STATE.settings.subtitleTheme);
  applyPosition(container, STATE.settings.subtitlePosition);
  document.body.appendChild(container);

  const status = document.createElement('div');
  status.id = 'livesubtitles-status';
  status.innerHTML = `
    <span class="ls-status-dot idle" id="ls-dot"></span>
    <span id="ls-status-text">LiveSubtitles — Starting...</span>
  `;
  document.body.appendChild(status);
}

function removeOverlay(): void {
  if (STATE.hideTimeout !== null) clearTimeout(STATE.hideTimeout);
  ['livesubtitles-container', 'livesubtitles-status', 'livesubtitles-drag-handle'].forEach((id) => {
    document.getElementById(id)?.remove();
  });
}

function applyPosition(container: HTMLElement, position: string): void {
  container.style.top = 'auto';
  container.style.bottom = 'auto';
  container.style.transform = 'translateX(-50%)';

  if (position === 'top') {
    container.style.top = '80px';
  } else if (position === 'middle') {
    container.style.top = '50%';
    container.style.transform = 'translate(-50%, -50%)';
  } else {
    container.style.bottom = '80px';
  }
}

function setStatus(type: 'idle' | 'listening' | 'error', text: string): void {
  const dot = document.getElementById('ls-dot');
  const label = document.getElementById('ls-status-text');
  if (dot) dot.className = `ls-status-dot ${type}`;
  if (label) label.textContent = text;
}

function showSubtitle(transcript: string, translated: string): void {
  const container = document.getElementById('livesubtitles-container');
  if (!container) return;

  container.innerHTML = '';
  const box = document.createElement('div');
  box.className = 'ls-subtitle-box';

  if (STATE.settings.showOriginal && transcript && transcript !== translated) {
    const orig = document.createElement('div');
    orig.className = 'ls-subtitle-original';
    orig.textContent = transcript;
    box.appendChild(orig);
  }

  const main = document.createElement('div');
  main.className = 'ls-subtitle-translated';
  main.style.fontSize = STATE.settings.fontSize + 'px';
  main.textContent = translated || transcript;
  box.appendChild(main);

  container.appendChild(box);

  if (STATE.hideTimeout !== null) clearTimeout(STATE.hideTimeout);
  STATE.hideTimeout = setTimeout(() => {
    document.getElementById('livesubtitles-container')?.replaceChildren();
  }, 6000);
}

function showError(msg: string): void {
  const container = document.getElementById('livesubtitles-container');
  if (!container) return;
  container.innerHTML = '';
  const box = document.createElement('div');
  box.className = 'ls-subtitle-box';
  box.style.borderColor = 'rgba(255,82,82,0.4)';
  const txt = document.createElement('div');
  txt.className = 'ls-subtitle-translated';
  txt.style.color = '#ff5252';
  txt.style.fontSize = '14px';
  txt.textContent = msg;
  box.appendChild(txt);
  container.appendChild(box);
}

function makeDraggable(handle: HTMLElement): void {
  let dragging = false;
  let startY = 0;
  let startBottom = 80;

  handle.addEventListener('mousedown', (e) => {
    dragging = true;
    startY = e.clientY;
    const c = document.getElementById('livesubtitles-container');
    startBottom = parseInt(c?.style.bottom ?? '80', 10);
    e.preventDefault();
  });

  document.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const c = document.getElementById('livesubtitles-container');
    const h = document.getElementById('livesubtitles-drag-handle');
    if (c) {
      const nb = Math.max(10, Math.min(window.innerHeight - 100, startBottom + startY - e.clientY));
      c.style.bottom = nb + 'px';
      c.style.top = 'auto';
      if (h) h.style.bottom = nb + 50 + 'px';
    }
  });

  document.addEventListener('mouseup', () => { dragging = false; });
}

function handleTranscript(text: string, translated: string, isError: boolean): void {
  if (!STATE.active) return;

  if (isError) {
    showError(text);
    setStatus('error', text.substring(0, 60));
    return;
  }

  if (!text && !translated) return;

  const key = translated || text;
  if (key === STATE.lastTranscript) return;
  STATE.lastTranscript = key;

  showSubtitle(text, translated);
  setStatus('listening', '🎙️ Listening...');
}

function activate(): void {
  if (STATE.active) return;
  STATE.active = true;
  STATE.lastTranscript = '';
  chrome.storage.local.set({ lsActive: true });
  createOverlay();
  setStatus('idle', '🔄 Connecting to server...');

  chrome.runtime.sendMessage({
    action: 'START_CAPTURE',
    settings: STATE.settings,
  } satisfies ExtensionMessage, (response: unknown) => {
    if (chrome.runtime.lastError) {
      setStatus('error', '❌ ' + chrome.runtime.lastError.message);
      return;
    }
    const res = response as { success: boolean };
    if (res?.success) {
      setStatus('listening', '🎙️ Listening...');
    }
  });
}

function deactivate(): void {
  STATE.active = false;
  chrome.storage.local.set({ lsActive: false });
  chrome.runtime.sendMessage({ action: 'STOP_CAPTURE' } satisfies ExtensionMessage).catch(() => {});
  removeOverlay();
}

function loadSettings(cb?: (s: Settings) => void): void {
  chrome.storage.sync.get(DEFAULT_SETTINGS, (s) => {
    STATE.settings = s as Settings;
    cb?.(s as Settings);
  });
}

chrome.runtime.onMessage.addListener(
  (message: ExtensionMessage, _sender, sendResponse) => {
    switch (message.action) {
      case 'START':
        loadSettings(() => {
          activate();
          sendResponse({ success: true, active: true });
        });
        return true;

      case 'STOP':
        deactivate();
        sendResponse({ success: true, active: false });
        break;

      case 'GET_STATUS':
        sendResponse({ active: STATE.active });
        break;

      case 'UPDATE_SETTINGS': {
        STATE.settings = { ...STATE.settings, ...message.settings };
        const c = document.getElementById('livesubtitles-container');
        if (c) {
          c.setAttribute('data-theme', STATE.settings.subtitleTheme);
          applyPosition(c, STATE.settings.subtitlePosition);
        }
        if (STATE.active) {
          chrome.runtime.sendMessage({
            action: 'UPDATE_SETTINGS',
            settings: message.settings,
          } satisfies ExtensionMessage).catch(() => {});
        }
        sendResponse({ success: true });
        break;
      }

      case 'TRANSCRIPT':
        handleTranscript(message.text, message.translated, message.isError);
        sendResponse({ received: true });
        break;

      case 'SERVER_STATUS':
        if (!message.reachable && STATE.active) {
          setStatus('error', '⚠️ Server offline');
        } else if (message.reachable && STATE.active) {
          setStatus('listening', '🎙️ Listening...');
        }
        break;
    }
    return false;
  }
);

loadSettings((settings) => {
  chrome.storage.local.get({ lsActive: false }, (local) => {
    if (settings.autoActivate || (local as { lsActive: boolean }).lsActive) {
      const doActivate = () => activate();
      if (document.readyState === 'complete') {
        doActivate();
      } else {
        window.addEventListener('load', doActivate, { once: true });
      }
    }
  });
});
