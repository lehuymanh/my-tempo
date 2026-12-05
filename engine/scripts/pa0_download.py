"""Phase 5-PA, step PA0: fetch the models and the speechocean762 set for measurements.

Everything goes to <dev cache> (default %LOCALAPPDATA%/toeic-grader/dev-cache), never into the repo.
Run: uv run --no-sync python scripts/pa0_download.py [--cache DIR]
Set HF_HUB_DISABLE_XET=1 if the chunked (xet) download stalls, as it did on this machine.
"""

from __future__ import annotations

import argparse
import os
import tarfile
import urllib.request
from pathlib import Path

from huggingface_hub import hf_hub_download, snapshot_download

WAV2VEC2 = ["facebook/wav2vec2-xlsr-53-espeak-cv-ft", "facebook/wav2vec2-lv-60-espeak-cv-ft"]
ZIPA = "anyspeech/zipa-small-crctc-500k"
ZIPA_FILES = ["model.int8.onnx", "model.onnx", "tokens.txt"]
SPEECHOCEAN = "https://www.openslr.org/resources/101/speechocean762.tar.gz"


def default_cache() -> Path:
    return Path(os.environ.get("LOCALAPPDATA", Path.home())) / "toeic-grader" / "dev-cache"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", type=Path, default=default_cache())
    args = ap.parse_args()
    cache: Path = args.cache
    hub = cache / "hf"
    data = cache / "speechocean762"
    tar = cache / "speechocean762.tar.gz"
    if not (data / "WAVE").is_dir():
        if not tar.is_file():
            part = tar.with_suffix(".part")
            urllib.request.urlretrieve(SPEECHOCEAN, part)
            part.replace(tar)
        cache.mkdir(parents=True, exist_ok=True)
        with tarfile.open(tar) as tf:
            tf.extractall(cache, filter="data")  # data filter: no links or paths outside
        print("ok speechocean762", data, flush=True)
    else:
        print("ok speechocean762 (already there)", flush=True)
    # Smallest first, so ZIPA can be measured while the two wav2vec2 models still download.
    for name in ZIPA_FILES:
        print("ok", hf_hub_download(ZIPA, name, cache_dir=hub), flush=True)
    for repo in WAV2VEC2:
        path = snapshot_download(repo, cache_dir=hub, allow_patterns=["*.json", "*.bin", "*.txt"])
        print("ok", repo, path, flush=True)


if __name__ == "__main__":
    main()
