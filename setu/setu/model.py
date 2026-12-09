"""Model backend: wraps an open-weight IndicTrans2 checkpoint.

We do not treat the checkpoint as the product. This layer exists so the rest
of Setu can stay model-agnostic: it owns device/thread settings, batching,
length control and memory lifetime, and nothing else.
"""

from __future__ import annotations

import gc
import os
import time

try:  # a tight container caps address space and mmap-based loading then fails
    import resource

    _soft, _hard = resource.getrlimit(resource.RLIMIT_AS)
    if _soft != resource.RLIM_INFINITY:
        resource.setrlimit(resource.RLIMIT_AS, (_hard, _hard))
except Exception:
    pass

MODELS = {
    "en-indic": "prajdabre/rotary-indictrans2-en-indic-dist-200M",
    "indic-en": "prajdabre/rotary-indictrans2-indic-en-dist-200M",
}
DEFAULT_CACHE = os.environ.get(
    "SETU_MODEL_DIR", os.path.join(os.path.expanduser("~"), ".cache", "setu")
)
MAX_INPUT_TOKENS = 240


class Backend:
    def __init__(self, model_dir: str = DEFAULT_CACHE, batch_size: int = 8,
                 beams: int = 1, threads: int | None = None, log=None):
        self.model_dir = model_dir
        self.batch_size = batch_size
        self.beams = beams
        self.threads = threads
        self.log = log or (lambda *a: None)
        self._key = None
        self._tok = None
        self._model = None
        self._proc = None

    # ------------------------------------------------------------------
    def _path(self, key: str) -> str:
        local = os.path.join(self.model_dir, MODELS[key].split("/")[1])
        if os.path.exists(os.path.join(local, "config.json")):
            return local
        self.log(f"downloading {MODELS[key]} (one time)")
        from huggingface_hub import snapshot_download

        snapshot_download(MODELS[key], local_dir=local)
        return local

    def _load(self, key: str):
        if self._key == key:
            return
        self.unload()
        import contextlib
        import io

        import torch
        from transformers import AutoModelForSeq2SeqLM, AutoTokenizer
        from IndicTransToolkit import IndicProcessor

        if self.threads:
            torch.set_num_threads(self.threads)
        t0 = time.time()
        self.log(f"loading {key} model")
        path = self._path(key)
        with contextlib.redirect_stdout(io.StringIO()):
            self._tok = AutoTokenizer.from_pretrained(path, trust_remote_code=True)
            self._model = AutoModelForSeq2SeqLM.from_pretrained(
                path, trust_remote_code=True, torch_dtype=torch.float32,
                low_cpu_mem_usage=True,
            )
        self._model.eval()
        self._proc = IndicProcessor(inference=True)
        self._key = key
        self.log(f"model ready in {time.time() - t0:.1f}s")

    def unload(self):
        self._tok = self._model = self._proc = None
        self._key = None
        gc.collect()

    # ------------------------------------------------------------------
    def _run(self, sents: list[str], src_tag: str, tgt_tag: str) -> list[str]:
        import torch

        self._load("en-indic" if src_tag == "eng_Latn" else "indic-en")

        order = sorted(range(len(sents)), key=lambda i: len(sents[i]))
        ordered = [sents[i] for i in order]
        out: list[str] = [""] * len(sents)

        for start in range(0, len(ordered), self.batch_size):
            chunk = ordered[start : start + self.batch_size]
            batch = self._proc.preprocess_batch(chunk, src_lang=src_tag, tgt_lang=tgt_tag)
            enc = self._tok(
                batch, truncation=True, padding="longest",
                return_tensors="pt", max_length=MAX_INPUT_TOKENS,
            )
            width = int(enc["input_ids"].shape[1])
            with torch.no_grad():
                gen = self._model.generate(
                    **enc, use_cache=True, min_length=0,
                    max_length=min(512, max(48, int(width * 2.6) + 16)),
                    num_beams=self.beams, num_return_sequences=1,
                )
            texts = self._proc.postprocess_batch(
                self._tok.batch_decode(gen, skip_special_tokens=True), lang=tgt_tag
            )
            for offset, text in enumerate(texts):
                out[order[start + offset]] = text
        return out

    # ------------------------------------------------------------------
    def translate(self, sents: list[str], src_tag: str, tgt_tag: str) -> list[str]:
        """Translate a list of segments. Indic-to-Indic pivots through English."""
        if not sents:
            return []
        if src_tag == tgt_tag:
            return list(sents)
        if src_tag == "eng_Latn" or tgt_tag == "eng_Latn":
            return self._run(sents, src_tag, tgt_tag)
        mid = self._run(sents, src_tag, "eng_Latn")
        return self._run(mid, "eng_Latn", tgt_tag)
