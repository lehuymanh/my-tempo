"""The saved optimized Kokoro graph: made once on this machine, reused, rebuilt or skipped."""

from __future__ import annotations

import struct
from pathlib import Path

import numpy as np
import pytest

from toeic_grader.config import AppConfig, PathsConfig
from toeic_grader.tts.kokoro import (
    OPTIMIZED_DIR_NAME,
    ModelArtifact,
    TtsEngine,
    load_session_with_optimized_cache,
    optimized_model_name,
)

ort = pytest.importorskip("onnxruntime")


# --- a tiny ONNX model written by hand (the onnx package is not a dependency) ---------------


def _varint(n: int) -> bytes:
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        out.append(b | (0x80 if n else 0))
        if not n:
            return bytes(out)


def _f(num: int, value: int | bytes | str) -> bytes:
    if isinstance(value, int):
        return _varint(num << 3) + _varint(value)
    data = value.encode() if isinstance(value, str) else value
    return _varint((num << 3) | 2) + _varint(len(data)) + data


def _tensor(name: str, values: np.ndarray) -> bytes:
    dims = b"".join(_f(1, d) for d in values.shape)
    return dims + _f(2, 1) + _f(8, name) + _f(9, values.astype("<f4").tobytes())


def _value_info(name: str, shape: tuple[int, ...]) -> bytes:
    dims = b"".join(_f(1, _f(1, d)) for d in shape)
    tensor_type = _f(1, 1) + _f(2, dims)
    return _f(1, name) + _f(2, _f(1, tensor_type))


def _node(op: str, inputs: list[str], outputs: list[str]) -> bytes:
    return b"".join(_f(1, i) for i in inputs) + b"".join(_f(2, o) for o in outputs) + _f(4, op)


def _write_model(path: Path) -> None:
    rng = np.random.default_rng(7)
    w = rng.standard_normal((4, 4)).astype(np.float32)
    b = rng.standard_normal(4).astype(np.float32)
    graph = (
        _f(1, _node("MatMul", ["x", "w"], ["h"]))
        + _f(1, _node("Add", ["h", "b"], ["z"]))
        + _f(1, _node("Relu", ["z"], ["y"]))
        + _f(2, "g")
        + _f(5, _tensor("w", w))
        + _f(5, _tensor("b", b))
        + _f(11, _value_info("x", (1, 4)))
        + _f(12, _value_info("y", (1, 4)))
    )
    model = _f(1, 8) + _f(2, "test") + _f(7, graph) + _f(8, _f(1, "") + _f(2, 17))
    path.write_bytes(model)


ART = ModelArtifact(
    variant="fp16",
    label="test",
    filename="model_fp16.onnx",
    repo_path="onnx/model_fp16.onnx",
    size=0,
    sha256="ab" * 32,
)
X = np.array([[0.5, -1.0, 2.0, 0.25]], dtype=np.float32)


def _run(sess) -> np.ndarray:
    return sess.run(None, {"x": X})[0]


@pytest.fixture
def model(tmp_path: Path) -> Path:
    p = tmp_path / "model.onnx"
    _write_model(p)
    return p


def _plain(model: Path) -> np.ndarray:
    return _run(ort.InferenceSession(str(model), providers=["CPUExecutionProvider"]))


def test_builds_once_then_reuses_with_same_output(tmp_path: Path, model: Path) -> None:
    folder = tmp_path / "opt"
    sess, source = load_session_with_optimized_cache(model, ART, folder)
    assert source == "optimized-new"
    saved = folder / optimized_model_name(ART, ort.__version__)
    assert saved.is_file() and saved.stat().st_size > 0
    assert not list(folder.glob("*.tmp"))
    # Saved in ORT format (flatbuffer with the "ORTM" identifier), not as an .onnx protobuf.
    assert saved.read_bytes()[4:8] == b"ORTM"
    np.testing.assert_allclose(_run(sess), _plain(model), rtol=1e-6, atol=1e-6)

    sess2, source2 = load_session_with_optimized_cache(model, ART, folder)
    assert source2 == "optimized"
    np.testing.assert_allclose(_run(sess2), _plain(model), rtol=1e-6, atol=1e-6)


def test_name_ties_file_to_model_runtime_and_machine() -> None:
    name = optimized_model_name(ART, "1.2.3")
    assert name.startswith("fp16-" + "ab" * 8 + "-ort1.2.3-")
    assert name.endswith(".ort")
    other = ModelArtifact(**{**ART.__dict__, "sha256": "cd" * 32})
    assert optimized_model_name(other, "1.2.3") != name
    assert optimized_model_name(ART, "1.2.4") != name


def test_broken_saved_graph_is_rebuilt(tmp_path: Path, model: Path) -> None:
    folder = tmp_path / "opt"
    folder.mkdir()
    saved = folder / optimized_model_name(ART, ort.__version__)
    saved.write_bytes(b"not an onnx model")
    sess, source = load_session_with_optimized_cache(model, ART, folder)
    assert source == "optimized-new"
    assert saved.stat().st_size > len(b"not an onnx model")
    np.testing.assert_allclose(_run(sess), _plain(model), rtol=1e-6, atol=1e-6)


def test_older_saved_graphs_of_the_variant_are_removed(tmp_path: Path, model: Path) -> None:
    folder = tmp_path / "opt"
    folder.mkdir()
    old = folder / optimized_model_name(ART, "0.0.1")
    old.write_bytes(b"old")
    leftover = folder / f"{optimized_model_name(ART, ort.__version__)}.999.tmp"
    leftover.write_bytes(b"half")
    other_variant = folder / "int8-0000-ort0.0.1-x-y.ort"
    other_variant.write_bytes(b"keep")
    load_session_with_optimized_cache(model, ART, folder)
    assert not old.exists() and not leftover.exists()
    assert other_variant.exists()


def test_unwritable_folder_falls_back_to_the_original_model(tmp_path: Path, model: Path) -> None:
    folder = tmp_path / "opt"
    folder.write_text("a file, not a folder")
    sess, source = load_session_with_optimized_cache(model, ART, folder)
    assert source == "original"
    np.testing.assert_allclose(_run(sess), _plain(model), rtol=1e-6, atol=1e-6)


def test_delete_model_removes_saved_graphs(tmp_path: Path) -> None:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    eng = TtsEngine(cfg, session_factory=lambda _p: None)
    folder = eng.optimized_dir
    assert folder == cfg.paths.data_dir / OPTIMIZED_DIR_NAME
    folder.mkdir(parents=True)
    (folder / "fp16-x.ort").write_bytes(b"x")
    eng.delete_model()
    assert not list(folder.iterdir())
    assert eng.status()["optimized"] is False


def test_protobuf_helper_matches_float_layout() -> None:
    # Guards the hand-written encoder: raw_data is little-endian float32.
    assert _tensor("t", np.array([1.0], dtype=np.float32)).endswith(struct.pack("<f", 1.0))
