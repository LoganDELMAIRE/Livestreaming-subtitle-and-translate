import asyncio
import json
import logging
import urllib.parse
import urllib.request
from typing import Optional

logger = logging.getLogger("livesubtitles.translate")

ARGOS_LANG_MAP: dict[str, str] = {
    "zh": "zh",
    "zh-cn": "zh",
    "zh-tw": "zh",
    "pt-br": "pt",
    "pt-pt": "pt",
}


class Translator:
    def __init__(self) -> None:
        self.ready = False
        self._argos_available = False

    async def load(self) -> None:
        loop = asyncio.get_event_loop()
        await loop.run_in_executor(None, self._load_sync)

    def _load_sync(self) -> None:
        try:
            import argostranslate.package
            import argostranslate.translate

            logger.info("ArgosTranslate Index Update...")
            argostranslate.package.update_package_index()
            self._argos_available = True
            logger.info("ArgosTranslate ready ✅")
        except Exception as e:
            logger.warning(f"ArgosTranslate not available: {e} — fallback MyMemory active")
            self._argos_available = False

        self.ready = True

    async def translate(self, text: str, from_lang: str, to_lang: str) -> str:
        if not text:
            return ""

        from_code = _normalize(from_lang)
        to_code = _normalize(to_lang)

        if from_code == to_code:
            return text

        if to_code == "en":
            return text

        loop = asyncio.get_event_loop()
        return await loop.run_in_executor(
            None, self._translate_sync, text, from_code, to_code
        )

    def _translate_sync(self, text: str, from_code: str, to_code: str) -> str:
        # MyMemory first for pairs without a direct Argos package (e.g. es→fr, es→de)
        if from_code != "en" and to_code != "en":
            result = _mymemory_translate(text, from_code, to_code)
            if result and result != text:
                return result

        if self._argos_available:
            result = _argos_translate(text, from_code, to_code)
            if result and result != text:
                return result

        result = _mymemory_translate(text, from_code, to_code)
        if result and result != text:
            return result

        logger.warning(f"All translations failed for {from_code}→{to_code}")
        return text

    def get_installed_pairs(self) -> list[dict[str, str]]:
        if not self._argos_available:
            return []
        try:
            import argostranslate.package
            installed = argostranslate.package.get_installed_packages()
            return [{"from_lang": p.from_code, "to_lang": p.to_code} for p in installed]
        except Exception:
            return []


def _argos_translate(text: str, from_code: str, to_code: str) -> Optional[str]:
    """Translates via ArgosTranslate with pivot en→english if direct pair is missing."""
    try:
        import argostranslate.translate

        result = _argos_pair(text, from_code, to_code)
        if result:
            return result

        if from_code != "en" and to_code != "en":
            logger.debug(f"Argos: paire directe {from_code}→{to_code} absente, pivot via EN")
            english = _argos_pair(text, from_code, "en")
            if english:
                final = _argos_pair(english, "en", to_code)
                if final:
                    logger.debug(f"Argos pivot {from_code}→en→{to_code}: OK")
                    return final

        return None
    except Exception as e:
        logger.debug(f"ArgosTranslate {from_code}→{to_code} indisponible: {e}")
        return None


def _argos_pair(text: str, from_code: str, to_code: str) -> Optional[str]:
    """Tente une traduction directe sur une paire ArgosTranslate, l'installe si besoin."""
    import argostranslate.package
    import argostranslate.translate

    if not _is_pair_installed(from_code, to_code):
        available = argostranslate.package.get_available_packages()
        pkg = next(
            (p for p in available if p.from_code == from_code and p.to_code == to_code),
            None,
        )
        if pkg is None:
            return None 
        logger.info(f"Téléchargement paire Argos {from_code}→{to_code}...")
        argostranslate.package.install_from_path(pkg.download())

    translated = argostranslate.translate.translate(text, from_code, to_code)
    return translated or None


def _is_pair_installed(from_code: str, to_code: str) -> bool:
    import argostranslate.package
    installed = argostranslate.package.get_installed_packages()
    return any(p.from_code == from_code and p.to_code == to_code for p in installed)


def _mymemory_translate(text: str, from_code: str, to_code: str) -> Optional[str]:
    """Translation via MyMemory API (free, 5000 words/day, no installation required)."""
    try:
        q = urllib.parse.quote(text[:500]) 
        url = f"https://api.mymemory.translated.net/get?q={q}&langpair={from_code}|{to_code}"

        req = urllib.request.Request(url, headers={"User-Agent": "LiveSubtitles/3.0"})
        with urllib.request.urlopen(req, timeout=5) as res:
            data = json.loads(res.read().decode())

        if data.get("responseStatus") == 200:
            translated = data["responseData"]["translatedText"]
            logger.debug(f"MyMemory {from_code}→{to_code}: OK")
            return translated or None

        logger.warning(f"MyMemory erreur: {data.get('responseDetails', 'unknown')}")
        return None
    except Exception as e:
        logger.warning(f"MyMemory {from_code}→{to_code} échoué: {e}")
        return None


def _normalize(lang: str) -> str:
    """Normalizes a BCP-47 language code to a 2-letter code."""
    code = lang.lower().strip()
    return ARGOS_LANG_MAP.get(code, code.split("-")[0])
