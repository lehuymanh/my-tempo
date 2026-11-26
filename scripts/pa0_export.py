"""Phase 5-PA, step PA0: export the wav2vec2 phone models to ONNX (fp32) and INT8.

INT8 is dynamic quantisation of the matrix multiplications only; the convolutional feature encoder
stays fp32 (PLAN_NEXT_PHASES §3.5). Needs the `pa` dependency group (torch, transformers, onnx).
Run: uv run --no-sync python scripts/pa0_export.py [--cache DIR]
"""

from __future__ import annotations

import argparse
import json
import shutil
from pathlib import Path

import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from pa0_download import WAV2VEC2, default_cache
from transformers import Wav2Vec2ForCTC


class _Logits(torch.nn.Module):
    def __init__(self, model: Wav2Vec2ForCTC) -> None:
        super().__init__()
        self.model = model

    def forward(self, input_values: torch.Tensor) -> torch.Tensor:
        return self.model(input_values).logits


def export(repo: str, cache: Path) -> None:
    # The snapshot lacks README/.gitattributes (not downloaded), so find the folder directly.
    org, name = repo.split("/")
    src = next((cache / "hf" / f"models--{org}--{name}" / "snapshots").iterdir())
    out = cache / "onnx" / repo.split("/")[1]
    out.mkdir(parents=True, exist_ok=True)
    fp32, int8 = out / "model.onnx", out / "model.int8.onnx"
    for name in ("vocab.json", "config.json", "preprocessor_config.json"):
        shutil.copy(src / name, out / name)
    if not fp32.is_file():
        model = Wav2Vec2ForCTC.from_pretrained(src).eval()
        dummy = torch.zeros(1, 16000 * 4)
        with torch.no_grad():
            torch.onnx.export(
                _Logits(model),
                (dummy,),
                str(fp32),
                input_names=["input_values"],
                output_names=["logits"],
                dynamic_axes={"input_values": {1: "samples"}, "logits": {1: "frames"}},
                opset_version=17,
                dynamo=False,
            )
        del model
    if not int8.is_file():
        quantize_dynamic(
            str(fp32), str(int8), op_types_to_quantize=["MatMul"], weight_type=QuantType.QInt8
        )
    sizes = {p.name: round(p.stat().st_size / 1e6, 1) for p in (fp32, int8)}
    print(json.dumps({"model": repo, "dir": str(out), "size_mb": sizes}), flush=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", type=Path, default=default_cache())
    args = ap.parse_args()
    for repo in WAV2VEC2:
        export(repo, args.cache)


if __name__ == "__main__":
    main()
