# LiveSubtitles v3

Chrome extension that displays real-time translated subtitles on live streams (Twitch, YouTube, Kick, etc.) using **local Whisper** and **ArgosTranslate**.

No API key, no quota, everything runs on your machine.

---

## Features

- Speech recognition via **faster-whisper** (large-v3 by default on GPU)
- Local translation via **ArgosTranslate** (MyMemory fallback if language pair not installed)
- Browser-side silence detection (VAD) — latency ~2-3s instead of 4-8s
- Subtitle overlay directly on the video, draggable
- Configurable color theme, font size, and position
- Server status indicator in the popup

---

## Requirements

- **Python 3.10+**
- **ffmpeg** — required by faster-whisper for audio conversion
  - Windows: `winget install ffmpeg`
  - macOS: `brew install ffmpeg`
- **Node.js** — to build the extension
- **NVIDIA GPU** (optional) — automatic CUDA acceleration, recommended for large-v3

---

## Installation

### 1. Python server

```bash
cd livesubtitles-server

# Windows
install.bat

# Linux / macOS
pip install -r requirements.txt
```

`install.bat` installs dependencies and downloads the Whisper large-v3 model (~3 GB, one time only).

### 2. Chrome extension

```bash
cd livesubtitles-extension
npm install
npm run build
```

Then in Chrome:
1. Go to `chrome://extensions/`
2. Enable **Developer mode**
3. Click **"Load unpacked"**
4. Select the `livesubtitles-extension/dist/` folder

---

## Usage

1. Start the server — `livesubtitles-server/run.bat`
2. Open a live stream on Twitch, YouTube, or Kick
3. Click the LiveSubtitles icon — the popup shows a green "Server connected" indicator
4. Choose the source language (or auto-detect) and the target language
5. Toggle ON → subtitles appear at the bottom of the video

---

## Project structure

```
subtitle-video-extension/
├── livesubtitles-server/          # Local Python server
│   ├── server.py                  # FastAPI — /transcribe /health /models
│   ├── transcribe.py              # faster-whisper + noisereduce
│   ├── translate.py               # ArgosTranslate + MyMemory fallback
│   ├── models.py                  # Pydantic schemas
│   ├── config.py                  # Port, default model
│   ├── requirements.txt
│   ├── run.bat / run.sh
│   └── install.bat
│
└── livesubtitles-extension/       # Chrome extension (TypeScript, MV3)
    ├── src/
    │   ├── background/            # Service worker — tabCapture, message bridge
    │   ├── offscreen/             # MediaRecorder, VAD, sends audio to server
    │   ├── content/               # Subtitle overlay, drag & drop
    │   ├── popup/                 # User interface
    │   ├── types/                 # TypeScript interfaces
    │   └── shared/                # Constants, server health check
    ├── public/
    │   └── manifest.json
    ├── package.json
    ├── tsconfig.json
    └── build.js                   # esbuild config
```

---

## Settings

| Parameter | Description | Default |
|---|---|---|
| Source language | Language spoken by the streamer | Auto-detect |
| Translate to | Subtitle language | French |
| Whisper model | tiny / base / small / medium / large-v3 | large-v3 |
| Color | White / Cyan / Yellow / Green | White |
| Font size | 12px – 48px | 22px |
| Position | Top / Middle / Bottom | Bottom |
| Show original | Display source language in small text | Enabled |
| Auto-activate | Activate on every page load | Disabled |

---

## Architecture

```
Chrome Extension
  └── offscreen.ts          audio capture (tabCapture + MediaRecorder)
        │  VAD — cuts chunk after 500ms of silence
        │  POST /transcribe (multipart audio)
        ▼
  Python Server (localhost:8765)
        │  faster-whisper large-v3
        │  noisereduce (background noise filter)
        │  ArgosTranslate / MyMemory
        │  { transcript, translated, detected_lang }
        ▼
  content.ts                renders overlay on the page
```

The server loads Whisper once at startup and keeps it in memory. Audio chunks are 1–5 seconds long depending on natural speech pauses.

---

## Performance (RTX 4070 Ti)

| Model | Time per chunk | Quality |
|---|---|---|
| tiny | ~100ms | Low |
| small | ~300ms | Good |
| large-v3 | ~800ms | Excellent |

Total displayed latency: ~2-4s (capture + Whisper + translation + render).

---

## Tested platforms

| Platform | Support |
|---|---|
| Twitch | ✅ |
| YouTube Live | ✅ |
| Kick | ✅ |
| Any page with audio | ✅ |

---