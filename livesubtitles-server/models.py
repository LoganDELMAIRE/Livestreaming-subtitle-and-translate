from pydantic import BaseModel
from typing import Optional


class TranscribeResponse(BaseModel):
    transcript: str
    translated: str
    detected_lang: str
    lang_confidence: float
    is_silence: bool
    duration_ms: int
    model_used: str


class HealthResponse(BaseModel):
    status: str
    whisper_ready: bool
    argos_ready: bool
    model_loaded: Optional[str]
    version: str


class ArgosPair(BaseModel):
    from_lang: str
    to_lang: str


class ModelsResponse(BaseModel):
    whisper_models: list[str]
    argos_pairs: list[ArgosPair]
