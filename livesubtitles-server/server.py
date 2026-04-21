import logging
from contextlib import asynccontextmanager
from typing import Optional

import uvicorn
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from config import config
from models import ArgosPair, HealthResponse, ModelsResponse, TranscribeResponse
from transcribe import Transcriber
from translate import Translator

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(name)s] %(levelname)s — %(message)s",
)
logger = logging.getLogger("livesubtitles.server")

transcriber: Optional[Transcriber] = None
translator: Optional[Translator] = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global transcriber, translator

    logger.info(f"Starting LiveSubtitles Server v{config.version}")
    logger.info(f"Port: {config.port} | Model: {config.whisper_model}")

    transcriber = Transcriber(config.whisper_model)
    translator = Translator()

    import asyncio
    await asyncio.gather(transcriber.load(), translator.load())

    logger.info("Server ready ✅  →  http://localhost:" + str(config.port))
    yield

    logger.info("Server stopped.")


app = FastAPI(
    title="LiveSubtitles Local Server",
    version=config.version,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


@app.get("/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    w_ready = transcriber is not None and transcriber.ready
    a_ready = translator is not None and translator.ready
    return HealthResponse(
        status="ok" if w_ready else "loading",
        whisper_ready=w_ready,
        argos_ready=a_ready,
        model_loaded=config.whisper_model if w_ready else None,
        version=config.version,
    )


@app.get("/models", response_model=ModelsResponse)
async def models() -> ModelsResponse:
    pairs = translator.get_installed_pairs() if translator else []
    return ModelsResponse(
        whisper_models=["tiny", "base", "small", "medium", "large-v3"],
        argos_pairs=[ArgosPair(from_lang=p["from_lang"], to_lang=p["to_lang"]) for p in pairs],
    )


@app.post("/transcribe", response_model=TranscribeResponse)
async def transcribe(
    audio: UploadFile = File(...),
    source_lang: str = Form("auto"),
    target_lang: str = Form("fr"),
    whisper_model: str = Form(""),
) -> TranscribeResponse:
    if transcriber is None or not transcriber.ready:
        raise HTTPException(status_code=503, detail="Model is loading, retry in 2s")

    audio_data = await audio.read()
    if len(audio_data) < 1000:
        raise HTTPException(status_code=422, detail="Audio too short (< 1KB)")

    logger.debug(f"Transcription: {len(audio_data)} bytes | src={source_lang} tgt={target_lang}")

    result = await transcriber.transcribe(
        audio_data=audio_data,
        source_lang=source_lang,
        target_lang=target_lang,
    )

    if result.is_silence:
        return result

    if result.transcript and target_lang != "en":
        from_lang = result.detected_lang if source_lang == "auto" else source_lang
        result.translated = await translator.translate(
            text=result.transcript,
            from_lang=from_lang,
            to_lang=target_lang,
        )
    elif result.transcript and target_lang == "en":
        pass

    logger.info(
        f"✅ [{result.duration_ms}ms] "
        f"{result.detected_lang}({result.lang_confidence:.0%}) "
        f"→ \"{result.transcript or result.translated}\""
    )
    return result


if __name__ == "__main__":
    uvicorn.run(
        "server:app",
        host=config.host,
        port=config.port,
        reload=False,
        log_level="info",
    )
