"""توحيد النصوص العربية من أجل البحث ومنع التكرار."""
import re
import unicodedata

_DIGITS = {ord(a): str(i) for s in ("٠١٢٣٤٥٦٧٨٩", "۰۱۲۳۴۵۶۷۸۹") for i, a in enumerate(s)}
_LETTERS = str.maketrans({"أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ى": "ي", "ئ": "ي", "ؤ": "و", "ة": "ه", "ـ": None})


def digits(text):
    return (text or "").translate(_DIGITS)


def normalize(text):
    text = unicodedata.normalize("NFKC", digits(text)).translate(_LETTERS)
    text = "".join(c for c in unicodedata.normalize("NFD", text) if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", text).strip().lower()


def normalize_ref(text):
    """الرقم المرجعي: «12 / 2026» و«١٢/٢٠٢٦» رقم واحد."""
    return re.sub(r"\s*([/\\\-_.])\s*", r"\1", normalize(text)).replace("\\", "/")
