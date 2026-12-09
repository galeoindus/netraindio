"""Language registry: tags, ISO codes, names and the script each one uses."""

from __future__ import annotations

# tag -> (English name, ISO code, native name)
LANGS: dict[str, tuple[str, str, str]] = {
    "eng_Latn": ("English", "en", "English"),
    "asm_Beng": ("Assamese", "as", "অসমীয়া"),
    "ben_Beng": ("Bengali", "bn", "বাংলা"),
    "brx_Deva": ("Bodo", "brx", "बड़ो"),
    "doi_Deva": ("Dogri", "doi", "डोगरी"),
    "gom_Deva": ("Konkani", "kok", "कोंकणी"),
    "guj_Gujr": ("Gujarati", "gu", "ગુજરાતી"),
    "hin_Deva": ("Hindi", "hi", "हिन्दी"),
    "kan_Knda": ("Kannada", "kn", "ಕನ್ನಡ"),
    "kas_Arab": ("Kashmiri (Arabic)", "ks-arab", "کٲشُر"),
    "kas_Deva": ("Kashmiri (Devanagari)", "ks-deva", "कॉशुर"),
    "mai_Deva": ("Maithili", "mai", "मैथिली"),
    "mal_Mlym": ("Malayalam", "ml", "മലയാളം"),
    "mar_Deva": ("Marathi", "mr", "मराठी"),
    "mni_Beng": ("Manipuri (Bengali)", "mni-beng", "মৈতৈলোন্"),
    "mni_Mtei": ("Manipuri (Meitei)", "mni", "ꯃꯤꯇꯩꯂꯣꯟ"),
    "npi_Deva": ("Nepali", "ne", "नेपाली"),
    "ory_Orya": ("Odia", "or", "ଓଡ଼ିଆ"),
    "pan_Guru": ("Punjabi", "pa", "ਪੰਜਾਬੀ"),
    "san_Deva": ("Sanskrit", "sa", "संस्कृतम्"),
    "sat_Olck": ("Santali", "sat", "ᱥᱟᱱᱛᱟᱲᱤ"),
    "snd_Arab": ("Sindhi (Arabic)", "sd-arab", "سنڌي"),
    "snd_Deva": ("Sindhi (Devanagari)", "sd-deva", "सिन्धी"),
    "tam_Taml": ("Tamil", "ta", "தமிழ்"),
    "tel_Telu": ("Telugu", "te", "తెలుగు"),
    "urd_Arab": ("Urdu", "ur", "اردو"),
}

# Unicode block per script suffix used in the tags above
SCRIPT_RANGES = {
    "Latn": [(0x0041, 0x005A), (0x0061, 0x007A), (0x00C0, 0x024F)],
    "Deva": [(0x0900, 0x097F), (0xA8E0, 0xA8FF)],
    "Beng": [(0x0980, 0x09FF)],
    "Guru": [(0x0A00, 0x0A7F)],
    "Gujr": [(0x0A80, 0x0AFF)],
    "Orya": [(0x0B00, 0x0B7F)],
    "Taml": [(0x0B80, 0x0BFF)],
    "Telu": [(0x0C00, 0x0C7F)],
    "Knda": [(0x0C80, 0x0CFF)],
    "Mlym": [(0x0D00, 0x0D7F)],
    "Olck": [(0x1C50, 0x1C7F)],
    "Mtei": [(0xABC0, 0xABFF), (0xAAE0, 0xAAFF)],
    "Arab": [(0x0600, 0x06FF), (0x0750, 0x077F), (0xFB50, 0xFDFF), (0xFE70, 0xFEFF)],
}

_ALIAS: dict[str, str] = {}
for _tag, (_name, _iso, _native) in LANGS.items():
    for _key in (_tag, _iso, _name, _native):
        _ALIAS[_key.lower()] = _tag
# friendly extras
_ALIAS.update({
    "or": "ory_Orya", "odia": "ory_Orya", "oriya": "ory_Orya",
    "kok": "gom_Deva", "konkani": "gom_Deva",
    "maithili": "mai_Deva", "nepali": "npi_Deva",
    "bodo": "brx_Deva", "santali": "sat_Olck",
    "kashmiri": "kas_Arab", "sindhi": "snd_Arab", "manipuri": "mni_Mtei",
    "english": "eng_Latn",
})


def resolve(value: str) -> str:
    """Turn 'hi', 'Hindi', 'hin', 'hin_Deva' into the model tag."""
    key = str(value).strip().lower()
    if key in _ALIAS:
        return _ALIAS[key]
    raise ValueError(
        f"unknown language {value!r}; use one of: "
        + ", ".join(sorted(t[1] for t in LANGS.values()))
    )


def script_of(tag: str) -> str:
    """'hin_Deva' -> 'Deva'."""
    return tag.split("_", 1)[1]


def in_script(ch: str, script: str) -> bool:
    cp = ord(ch)
    return any(lo <= cp <= hi for lo, hi in SCRIPT_RANGES.get(script, []))
