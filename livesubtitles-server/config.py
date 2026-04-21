import os
import torch

def _default_model() -> str:
    """large-v3 if CUDA available, otherwise small."""
    if torch.cuda.is_available():
        return "large-v3"
    return "small"

class Config:
    port: int = int(os.getenv("LS_PORT", "8765"))
    whisper_model: str = os.getenv("LS_WHISPER_MODEL", _default_model())
    host: str = "127.0.0.1"
    version: str = "3.0.0"

config = Config()
