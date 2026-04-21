import asyncio
import logging
import os
import subprocess
import tempfile
import time
from typing import Optional

from faster_whisper import WhisperModel
from models import TranscribeResponse

logger = logging.getLogger("livesubtitles.transcribe")

SILENCE_PATTERNS = {
    "[blank_audio]", "[BLANK_AUDIO]", "(blank audio)", "[ Silence ]",
    "[silence]", "[Music]", "[music]", "(Music)", "(music)",
    "[Noise]", "[noise]", "(noise)", "[MUSIC]",
}


class Transcriber:
    def __init__(self, model_size: str) -> None:
        self.model_size = model_size
        self.model: Optional[WhisperModel] = None
        self.ready = False
        self._noisereduce_available = False

    async def load(self) -> None:
        loop = asyncio.get_event_loop()
        await loop.run_in_executor(None, self._load_sync)

    def _load_sync(self) -> None:
        import torch

        device = "cuda" if torch.cuda.is_available() else "cpu"
        compute_type = "float16" if device == "cuda" else "int8"

        logger.info(f"Chargement Whisper {self.model_size} sur {device} ({compute_type})...")
        self.model = WhisperModel(
            self.model_size,
            device=device,
            compute_type=compute_type,
        )

        try:
            import noisereduce
            import soundfile
            self._noisereduce_available = True
            logger.info("noisereduce available ✅")
        except ImportError:
            logger.info("noisereduce not installed — preprocessing disabled")

        self.ready = True
        logger.info(f"Whisper {self.model_size} ready ✅")

    async def transcribe(
        self,
        audio_data: bytes,
        source_lang: str,
        target_lang: str,
    ) -> TranscribeResponse:
        loop = asyncio.get_event_loop()
        return await loop.run_in_executor(
            None, self._transcribe_sync, audio_data, source_lang, target_lang
        )

    def _transcribe_sync(
        self,
        audio_data: bytes,
        source_lang: str,
        target_lang: str,
    ) -> TranscribeResponse:
        start = time.time()

        with tempfile.NamedTemporaryFile(suffix=".webm", delete=False) as tmp:
            tmp.write(audio_data)
            webm_path = tmp.name

        wav_path: Optional[str] = None

        try:
            audio_input = webm_path

            if self._noisereduce_available:
                wav_path = webm_path.replace(".webm", "_denoised.wav")
                converted = _ffmpeg_to_wav(webm_path, wav_path)
                if converted:
                    try:
                        _apply_noisereduce(wav_path)
                        audio_input = wav_path
                    except Exception as e:
                        logger.warning(f"noisereduce failed: {e} — using raw audio")
                        audio_input = webm_path

            lang = None if source_lang == "auto" else source_lang
            task = "translate" if target_lang == "en" else "transcribe"

            assert self.model is not None
            segments, info = self.model.transcribe(
                audio_input,
                language=lang,
                task=task,
                beam_size=5,
                vad_filter=True,
                vad_parameters={"min_silence_duration_ms": 500},
            )

            text = " ".join(seg.text.strip() for seg in segments).strip()

            if not text or text in SILENCE_PATTERNS:
                return TranscribeResponse(
                    transcript="",
                    translated="",
                    detected_lang=info.language or "",
                    lang_confidence=float(info.language_probability),
                    is_silence=True,
                    duration_ms=int((time.time() - start) * 1000),
                    model_used=self.model_size,
                )

            if task == "translate":
                transcript = ""
                translated = text
            else:
                transcript = text
                translated = ""

            return TranscribeResponse(
                transcript=transcript,
                translated=translated,
                detected_lang=info.language or "",
                lang_confidence=float(info.language_probability),
                is_silence=False,
                duration_ms=int((time.time() - start) * 1000),
                model_used=self.model_size,
            )

        finally:
            _safe_remove(webm_path)
            if wav_path:
                _safe_remove(wav_path)


def _ffmpeg_to_wav(src: str, dst: str) -> bool:
    """Converts an audio file to 16 kHz mono WAV using FFmpeg."""
    try:
        result = subprocess.run(
            ["ffmpeg", "-y", "-i", src, "-ar", "16000", "-ac", "1", dst],
            capture_output=True,
            timeout=15,
        )
        return result.returncode == 0 and os.path.exists(dst)
    except Exception as e:
        logger.warning(f"ffmpeg conversion failed: {e}")
        return False


def _apply_noisereduce(wav_path: str) -> None:
    """Applies noisereduce to the WAV file (in-place)."""
    import noisereduce as nr
    import soundfile as sf

    audio, sr = sf.read(wav_path)
    denoised = nr.reduce_noise(y=audio, sr=sr)
    sf.write(wav_path, denoised, sr)


def _safe_remove(path: str) -> None:
    try:
        os.unlink(path)
    except Exception:
        pass
