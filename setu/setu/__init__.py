"""Setu — an Indic translation engine we own.

Setu = bridge. The neural models are open-weight building blocks; everything
around them (text guards, segmentation, glossary, quality gate, cache, eval)
is ours.
"""

from .engine import Engine, TranslationResult
from .langs import LANGS, resolve, script_of

__version__ = "1.0.0"
__all__ = ["Engine", "TranslationResult", "LANGS", "resolve", "script_of", "__version__"]
