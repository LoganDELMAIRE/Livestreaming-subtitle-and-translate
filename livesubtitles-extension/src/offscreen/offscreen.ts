import type { ExtensionMessage } from '../types/messages';
import type { Settings } from '../types/settings';
import type { TranscribeResponse } from '../types/api';
import { SERVER_BASE_URL, MIN_AUDIO_BYTES, BACKOFF_DELAYS_MS, MAX_QUEUE_DEPTH } from '../shared/constants';

const SILENCE_RMS_THRESHOLD = 0.008;
const SILENCE_TRIGGER_MS    = 700;
const MIN_CHUNK_MS          = 1500;
const MAX_CHUNK_MS          = 5000;

let currentTabId: number | null = null;
let currentSettings: Settings | null = null;
let isRunning = false;

let playbackCtx: AudioContext | null = null;
let recorder: MediaRecorder | null = null;
let maxChunkTimer: ReturnType<typeof setTimeout> | null = null;
let vadTimer: ReturnType<typeof setInterval> | null = null;
let audioChunks: Blob[] = [];
let chunkStartTime = 0;

let pendingRequest = false;
let chunkQueue: Blob[] = [];
let backoffIndex = 0;
let backoffTimer: ReturnType<typeof setTimeout> | null = null;

let transcriptLog: string[] = [];
let translatedLog: string[] = [];

chrome.runtime.sendMessage({ action: 'OFFSCREEN_READY' } satisfies ExtensionMessage).catch(() => {});

chrome.runtime.onMessage.addListener(
  (message: ExtensionMessage, _sender, sendResponse) => {
    if (message.action === 'OFFSCREEN_START') {
      handleStart(message.streamId, message.settings, message.tabId)
        .then(() => sendResponse({ ok: true }))
        .catch((err: Error) => sendResponse({ ok: false, error: err.message }));
      return true;
    }
    if (message.action === 'OFFSCREEN_STOP') {
      handleStop();
      sendResponse({ ok: true });
      return false;
    }
    if (message.action === 'OFFSCREEN_UPDATE_SETTINGS') {
      if (currentSettings) currentSettings = { ...currentSettings, ...message.settings };
      sendResponse({ ok: true });
      return false;
    }
    return false;
  }
);

async function handleStart(streamId: string, settings: Settings, tabId: number): Promise<void> {
  if (isRunning) handleStop();

  currentSettings = settings;
  currentTabId = tabId;
  isRunning = true;
  backoffIndex = 0;

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        // @ts-expect-error — Chrome-specific constraint
        mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId },
      },
      video: false,
    });
  } catch (err: unknown) {
    sendTranscript('⚠️ Audio capture failed: ' + (err as Error).message, true, false);
    isRunning = false;
    return;
  }

  try {
    playbackCtx = new AudioContext();
    const src = playbackCtx.createMediaStreamSource(stream);
    src.connect(playbackCtx.destination);
    startChunkedRecording(stream, playbackCtx, src);
  } catch (_) {
    startChunkedRecording(stream, null, null);
  }
}

function handleStop(): void {
  isRunning = false;

  if (transcriptLog.length > 0 || translatedLog.length > 0) {
    chrome.runtime.sendMessage({
      action: 'SAVE_LOGS',
      transcriptLines: [...transcriptLog],
      translatedLines: [...translatedLog],
    } satisfies ExtensionMessage).catch(() => {});
  }
  transcriptLog = [];
  translatedLog = [];

  audioChunks = [];
  chunkQueue = [];
  pendingRequest = false;

  if (maxChunkTimer !== null) { clearTimeout(maxChunkTimer); maxChunkTimer = null; }
  if (vadTimer !== null) { clearInterval(vadTimer); vadTimer = null; }
  if (backoffTimer !== null) { clearTimeout(backoffTimer); backoffTimer = null; }

  if (recorder && recorder.state !== 'inactive') {
    try { recorder.stop(); } catch (_) {}
  }
  recorder = null;

  if (playbackCtx) {
    try { playbackCtx.close(); } catch (_) {}
    playbackCtx = null;
  }
  currentTabId = null;
}

function startChunkedRecording(
  stream: MediaStream,
  ctx: AudioContext | null,
  src: MediaStreamAudioSourceNode | null,
): void {
  const mimeType =
    ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/ogg']
      .find((t) => MediaRecorder.isTypeSupported(t)) ?? '';

  if (!mimeType) {
    sendTranscript('⚠️ MediaRecorder not supported', true, false);
    return;
  }

  let analyser: AnalyserNode | null = null;
  let analyserBuffer: Float32Array | null = null;
  if (ctx && src) {
    analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyserBuffer = new Float32Array(analyser.fftSize);
    src.connect(analyser);
  }

  audioChunks = [];

  try {
    recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 16_000 });
  } catch (err: unknown) {
    sendTranscript('⚠️ MediaRecorder error: ' + (err as Error).message, true, false);
    return;
  }

  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 100) audioChunks.push(e.data);
  };

  recorder.onstop = () => {
    const chunks = [...audioChunks];
    audioChunks = [];

    if (!isRunning || chunks.length === 0) return;

    const blob = new Blob(chunks, { type: mimeType });
    if (blob.size >= MIN_AUDIO_BYTES) enqueueChunk(blob);

    restartRecorder();
  };

  recorder.onerror = () => {};

  const beginChunk = () => {
    if (!isRunning || !recorder) return;
    chunkStartTime = Date.now();

    if (maxChunkTimer !== null) clearTimeout(maxChunkTimer);
    maxChunkTimer = setTimeout(() => {
      if (isRunning && recorder?.state === 'recording') recorder.stop();
    }, MAX_CHUNK_MS);
  };

  recorder.start();
  beginChunk();

  if (analyser && analyserBuffer) {
    let silenceStart = 0;
    let hadSpeech = false;

    vadTimer = setInterval(() => {
      if (!isRunning || !analyser || !analyserBuffer) return;

      analyser.getFloatTimeDomainData(analyserBuffer);
      let sum = 0;
      for (let i = 0; i < analyserBuffer.length; i++) {
        sum += analyserBuffer[i]! * analyserBuffer[i]!;
      }
      const rms = Math.sqrt(sum / analyserBuffer.length);
      const elapsed = Date.now() - chunkStartTime;

      if (rms > SILENCE_RMS_THRESHOLD) {
        hadSpeech = true;
        silenceStart = 0;
      } else if (hadSpeech && elapsed >= MIN_CHUNK_MS) {
        if (silenceStart === 0) silenceStart = Date.now();

        if (Date.now() - silenceStart >= SILENCE_TRIGGER_MS) {
          hadSpeech = false;
          silenceStart = 0;
          if (recorder?.state === 'recording') recorder.stop();
        }
      }
    }, 100);
  }
}

function restartRecorder(): void {
  if (!isRunning || !recorder) return;
  if (recorder.state === 'inactive') {
    try {
      recorder.start();
      chunkStartTime = Date.now();

      if (maxChunkTimer !== null) clearTimeout(maxChunkTimer);
      maxChunkTimer = setTimeout(() => {
        if (isRunning && recorder?.state === 'recording') recorder.stop();
      }, MAX_CHUNK_MS);
    } catch (_) {}
  }
}

function enqueueChunk(blob: Blob): void {
  if (chunkQueue.length >= MAX_QUEUE_DEPTH) chunkQueue.shift();
  chunkQueue.push(blob);
  processQueue();
}

async function processQueue(): Promise<void> {
  if (pendingRequest || chunkQueue.length === 0 || !isRunning) return;

  const blob = chunkQueue.shift()!;
  pendingRequest = true;
  try {
    await sendChunkToServer(blob);
    backoffIndex = 0;
  } catch (_) {
  } finally {
    pendingRequest = false;
    if (chunkQueue.length > 0 && isRunning) void processQueue();
  }
}

async function sendChunkToServer(blob: Blob): Promise<void> {
  if (!currentSettings || !isRunning) return;

  const port = currentSettings.serverPort;
  const form = new FormData();
  form.append('audio', blob, 'audio.webm');
  form.append('source_lang', currentSettings.sourceLang);
  form.append('target_lang', currentSettings.targetLang);
  form.append('whisper_model', currentSettings.whisperModel);

  try {
    const res = await fetch(`${SERVER_BASE_URL(port)}/transcribe`, {
      method: 'POST',
      body: form,
    });

    if (res.status === 503) {
      sendTranscript('⏳ Whisper is loading...', false, false);
      scheduleBackoff();
      return;
    }

    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const data = (await res.json()) as TranscribeResponse;
    if (data.is_silence) return;

    const displayText = data.translated || data.transcript;
    if (!displayText) return;

    sendTranscriptFull(data.transcript, data.translated, data.detected_lang, false);
  } catch (err: unknown) {
    const msg = (err as Error).message;
    if (msg.includes('fetch') || msg.includes('refused') || msg.includes('Failed')) {
      sendTranscript('⚠️ Server offline — start run.bat', false, true);
      scheduleBackoff();
    }
  }
}

function scheduleBackoff(): void {
  if (backoffTimer !== null) return;
  const delay = BACKOFF_DELAYS_MS[Math.min(backoffIndex, BACKOFF_DELAYS_MS.length - 1)];
  backoffIndex = Math.min(backoffIndex + 1, BACKOFF_DELAYS_MS.length - 1);
  backoffTimer = setTimeout(() => {
    backoffTimer = null;
    if (isRunning) void processQueue();
  }, delay);
}

function sendTranscript(text: string, isFinal: boolean, isError: boolean): void {
  if (!currentTabId) return;
  chrome.runtime.sendMessage({
    action: 'TRANSCRIPT',
    text,
    translated: '',
    detectedLang: '',
    isFinal,
    isError,
    isSilence: false,
    tabId: currentTabId,
  } satisfies ExtensionMessage).catch(() => {});
}

function sendTranscriptFull(
  transcript: string,
  translated: string,
  detectedLang: string,
  isFinal: boolean,
): void {
  if (!currentTabId) return;

  if (currentSettings?.saveTranscript && transcript) {
    const ts = new Date().toTimeString().slice(0, 8);
    transcriptLog.push(`[${ts}] ${transcript}`);
  }
  if (currentSettings?.saveTranslated && translated) {
    const ts = new Date().toTimeString().slice(0, 8);
    translatedLog.push(`[${ts}] ${translated}`);
  }

  chrome.runtime.sendMessage({
    action: 'TRANSCRIPT',
    text: transcript,
    translated,
    detectedLang,
    isFinal,
    isError: false,
    isSilence: false,
    tabId: currentTabId,
  } satisfies ExtensionMessage).catch(() => {});
}
