import type { ExtensionMessage } from '../types/messages';
import type { Settings } from '../types/settings';
import { DEFAULT_SETTINGS } from '../types/settings';
import { checkServerHealth } from '../shared/server-health';

let isActive = false;
let currentTabId: number | null = null;
let settings: Settings = { ...DEFAULT_SETTINGS };

const mainToggle     = document.getElementById('mainToggle')     as HTMLInputElement;
const toggleLabel    = document.getElementById('toggleLabel')    as HTMLSpanElement;
const toggleSublabel = document.getElementById('toggleSublabel') as HTMLSpanElement;
const toggleCard     = document.getElementById('toggleCard')     as HTMLDivElement;
const statusDot      = document.getElementById('statusDot')      as HTMLDivElement;
const pulseRing      = document.getElementById('pulseRing')      as HTMLDivElement;
const serverDot      = document.getElementById('serverDot')      as HTMLSpanElement;
const serverText     = document.getElementById('serverText')     as HTMLSpanElement;

const sourceLang    = document.getElementById('sourceLang')    as HTMLSelectElement;
const targetLang    = document.getElementById('targetLang')    as HTMLSelectElement;
const whisperModel  = document.getElementById('whisperModel')  as HTMLSelectElement;
const fontSize      = document.getElementById('fontSize')      as HTMLInputElement;
const fontSizeValue = document.getElementById('fontSizeValue') as HTMLSpanElement;
const showOriginal    = document.getElementById('showOriginal')    as HTMLInputElement;
const autoActivate    = document.getElementById('autoActivate')    as HTMLInputElement;
const saveTranscript  = document.getElementById('saveTranscript')  as HTMLInputElement;
const saveTranslated  = document.getElementById('saveTranslated')  as HTMLInputElement;

async function checkServer(): Promise<void> {
  serverText.textContent = 'Checking...';
  serverDot.className = 'server-dot checking';

  const status = await checkServerHealth(settings.serverPort);

  if (status.reachable && status.whisperReady) {
    serverDot.className = 'server-dot online';
    serverText.textContent = `Server connected — ${status.modelLoaded ?? 'Whisper'}`;
    mainToggle.disabled = false;
    toggleCard.classList.remove('disabled');
  } else if (status.reachable && !status.whisperReady) {
    serverDot.className = 'server-dot loading';
    serverText.textContent = 'Server started — loading model...';
    mainToggle.disabled = true;
    toggleCard.classList.add('disabled');
  } else {
    serverDot.className = 'server-dot offline';
    serverText.textContent = 'Server offline — start run.bat';
    mainToggle.disabled = true;
    toggleCard.classList.add('disabled');
  }
}

function setActiveUI(active: boolean): void {
  isActive = active;
  mainToggle.checked = active;

  if (active) {
    toggleLabel.textContent = 'Subtitles active';
    toggleSublabel.textContent = 'Click to disable';
    statusDot.classList.add('active');
    pulseRing.classList.add('active');
    toggleCard.classList.add('active');
  } else {
    toggleLabel.textContent = 'Subtitles disabled';
    toggleSublabel.textContent = 'Click to enable';
    statusDot.classList.remove('active');
    pulseRing.classList.remove('active');
    toggleCard.classList.remove('active');
  }
}

mainToggle.addEventListener('change', async () => {
  if (!currentTabId) return;

  if (mainToggle.checked) {
    chrome.tabs.sendMessage(currentTabId, { action: 'START' } satisfies ExtensionMessage, (res: unknown) => {
      if (chrome.runtime.lastError) { mainToggle.checked = false; return; }
      setActiveUI(true);
    });
  } else {
    chrome.tabs.sendMessage(currentTabId, { action: 'STOP' } satisfies ExtensionMessage);
    setActiveUI(false);
  }
});

function saveAndApply(partial: Partial<Settings>): void {
  settings = { ...settings, ...partial };
  chrome.storage.sync.set(partial);

  if (isActive && currentTabId) {
    chrome.tabs.sendMessage(currentTabId, {
      action: 'UPDATE_SETTINGS',
      settings: partial,
    } satisfies ExtensionMessage).catch(() => {});
  }
}

sourceLang.addEventListener('change', () => saveAndApply({ sourceLang: sourceLang.value }));
targetLang.addEventListener('change', () => saveAndApply({ targetLang: targetLang.value }));
whisperModel.addEventListener('change', () => saveAndApply({ whisperModel: whisperModel.value as Settings['whisperModel'] }));

fontSize.addEventListener('input', () => {
  fontSizeValue.textContent = fontSize.value;
  saveAndApply({ fontSize: Number(fontSize.value) });
});

showOriginal.addEventListener('change', () => saveAndApply({ showOriginal: showOriginal.checked }));
autoActivate.addEventListener('change', () => saveAndApply({ autoActivate: autoActivate.checked }));
saveTranscript.addEventListener('change', () => saveAndApply({ saveTranscript: saveTranscript.checked }));
saveTranslated.addEventListener('change', () => saveAndApply({ saveTranslated: saveTranslated.checked }));

document.getElementById('colorPicker')?.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('[data-theme]') as HTMLElement | null;
  if (!btn) return;
  document.querySelectorAll('.color-btn').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  saveAndApply({ subtitleTheme: btn.dataset['theme'] as Settings['subtitleTheme'] });
});

document.getElementById('positionPicker')?.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('[data-pos]') as HTMLElement | null;
  if (!btn) return;
  document.querySelectorAll('.pos-btn').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  saveAndApply({ subtitlePosition: btn.dataset['pos'] as Settings['subtitlePosition'] });
});

function applySettingsToUI(s: Settings): void {
  sourceLang.value   = s.sourceLang;
  targetLang.value   = s.targetLang;
  whisperModel.value = s.whisperModel;
  fontSize.value     = String(s.fontSize);
  fontSizeValue.textContent = String(s.fontSize);
  showOriginal.checked   = s.showOriginal;
  autoActivate.checked   = s.autoActivate;
  saveTranscript.checked = s.saveTranscript;
  saveTranslated.checked = s.saveTranslated;

  document.querySelectorAll('.color-btn').forEach((b) => {
    const el = b as HTMLElement;
    el.classList.toggle('active', el.dataset['theme'] === s.subtitleTheme);
  });
  document.querySelectorAll('.pos-btn').forEach((b) => {
    const el = b as HTMLElement;
    el.classList.toggle('active', el.dataset['pos'] === s.subtitlePosition);
  });
}

async function init(): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTabId = tab?.id ?? null;

  chrome.storage.sync.get(DEFAULT_SETTINGS, (s) => {
    settings = s as Settings;
    applySettingsToUI(settings);
  });

  if (currentTabId) {
    chrome.tabs.sendMessage(
      currentTabId,
      { action: 'GET_STATUS' } satisfies ExtensionMessage,
      (res: unknown) => {
        if (chrome.runtime.lastError) return;
        const r = res as { active: boolean };
        setActiveUI(r?.active ?? false);
      }
    );
  }

  await checkServer();
}

void init();
