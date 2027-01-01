"""Whisper medium / large-v3-turbo, one encoder pass per window, and the model routes."""

from __future__ import annotations

import threading
import time
import tomllib
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import numpy as np
import pytest
from fastapi.testclient import TestClient
from faster_whisper import WhisperModel
from faster_whisper.feature_extractor import FeatureExtractor
from pydantic import ValidationError

from toeic_grader.config import AsrConfig, ConfigError, load_config, save_asr_model
from toeic_grader.pipeline import asr as asr_mod
from toeic_grader.pipeline.asr import MODEL_MB, MODEL_REPOS, AsrEngine, _reuse_encoder
from toeic_grader.web.server import create_app

BASE = "http://127.0.0.1:8800"  # the port in OTHER
ORIGIN = {"Origin": BASE}
REAL_LOAD = AsrEngine._load  # conftest replaces it in every test
NEW_MODELS = {
    "medium": "Systran/faster-whisper-medium",
    "large-v3-turbo": "dropbox-dash/faster-whisper-large-v3-turbo",
}


def _cache(models: Path, repo: str) -> Path:
    return models / ("models--" + repo.replace("/", "--"))


def _put_model(models: Path, repo: str) -> None:
    snap = _cache(models, repo) / "snapshots" / "x"
    snap.mkdir(parents=True)
    (snap / "model.bin").write_bytes(b"1")


def test_config_accepts_the_larger_models_only() -> None:
    for name in NEW_MODELS:
        assert AsrConfig(model=name).model == name
    assert AsrConfig().model == "small"
    for bad in ("large-v3", "turbo", "../small"):
        with pytest.raises(ValidationError):
            AsrConfig(model=bad)


@pytest.mark.parametrize(("name", "repo"), NEW_MODELS.items())
def test_repo_cache_dir_and_loader_use_the_same_repository(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, name: str, repo: str
) -> None:
    import faster_whisper

    seen: list[str] = []
    monkeypatch.setattr(faster_whisper, "WhisperModel", lambda model, **_k: seen.append(model))
    engine = AsrEngine(AsrConfig(model=name), tmp_path, 0)
    assert MODEL_REPOS[name] == repo
    assert engine._cache_dir() == _cache(tmp_path, repo)
    assert MODEL_MB[name] == {"medium": 1528, "large-v3-turbo": 1618}[name]
    REAL_LOAD(engine)
    assert seen == [repo]


class _HfTokenizer:
    def token_to_id(self, _token: str) -> int:
        return 50000

    def encode(self, _text: str, add_special_tokens: bool = False) -> Any:
        return SimpleNamespace(ids=[1])

    def decode(self, _tokens: list[int]) -> str:
        return " x"


class _Whisper(WhisperModel):
    """The installed faster-whisper with only CTranslate2, the tokenizer and alignment faked."""

    def __init__(self, ghost_readings: int = 0) -> None:
        self.encoded = 0  # real encoder runs
        self.readings = 0
        self.ghost_readings = ghost_readings
        self.feature_extractor = FeatureExtractor()
        self.hf_tokenizer = _HfTokenizer()
        self.frames_per_second = 100
        self.tokens_per_second = 50
        self.time_precision = 0.02
        self.input_stride = 2
        self.max_length = 448
        self.logger = SimpleNamespace(
            info=lambda *_a: None, debug=lambda *_a: None, isEnabledFor=lambda _l: False
        )
        self.model = SimpleNamespace(
            is_multilingual=True,
            device="cpu",
            device_index=[0],
            encode=self._ct2_encode,
            detect_language=lambda _out: [[("<|en|>", 0.9), ("<|vi|>", 0.05)]],
        )

    def _ct2_encode(self, _features: Any, to_cpu: bool = False) -> object:
        self.encoded += 1
        return object()

    def transcribe(self, *args: Any, **kwargs: Any) -> Any:
        self.readings += 1
        return super().transcribe(*args, **kwargs)

    def generate_with_fallback(self, *_a: Any) -> tuple[Any, float, float, float]:
        return SimpleNamespace(sequences_ids=[[100]], no_speech_prob=0.0), -0.1, 0.0, 1.0

    def add_word_timestamps(
        self, segments: list[list[dict[str, Any]]], *_a: Any, **_k: Any
    ) -> None:
        ghosts = 3 if self.readings <= self.ghost_readings else 0
        for seg in segments[0]:
            start, end = seg["start"], seg["end"]
            words = [{"word": " g", "start": start, "end": start, "probability": 0.3}] * ghosts
            words.append({"word": " x", "start": start, "end": end, "probability": 0.9})
            seg["words"] = words


def _engine(tmp_path: Path, model: Any) -> AsrEngine:
    engine = AsrEngine(AsrConfig(), tmp_path, 0)
    engine._model = model
    return engine


@pytest.mark.parametrize(("seconds", "windows"), [(5, 1), (30, 1), (45, 2)])
def test_language_id_reading_and_retry_share_one_encoder_pass_per_window(
    tmp_path: Path, seconds: int, windows: int
) -> None:
    model = _Whisper(ghost_readings=1)
    audio = (np.random.default_rng(1).standard_normal(seconds * 16000) * 0.1).astype(np.float32)
    res = _engine(tmp_path, model).transcribe(audio)
    assert model.readings == 2, "the answer is read again without the prompt"
    assert model.encoded == windows
    assert res.language == "en"
    assert res.language_probabilities == {"en": 0.9, "vi": 0.05}
    assert [w["w"] for w in res.words] == ["x"] * windows
    assert "encode" not in vars(model), "the class method is back"


def test_the_encoder_is_restored_and_the_cache_dropped_on_failure(tmp_path: Path) -> None:
    class Broken(_Whisper):
        kept: Any = None

        def generate_with_fallback(self, *_a: Any) -> tuple[Any, float, float, float]:
            self.kept = self.encode
            raise RuntimeError("decoder failed")

    model = Broken()
    with pytest.raises(RuntimeError, match="decoder failed"):
        _engine(tmp_path, model).transcribe(np.zeros(16000, np.float32))
    assert "encode" not in vars(model)
    assert model.encode.__func__ is WhisperModel.encode
    before = model.encoded
    features = model.feature_extractor(np.zeros(16000, np.float32))[..., :-1]
    model.kept(np.pad(features, ((0, 0), (0, 3000 - features.shape[-1]))))
    assert model.encoded == before + 1, "nothing is left in the cache"


def test_an_encode_set_on_the_instance_is_put_back() -> None:
    calls: list[int] = []

    def own(features: np.ndarray) -> int:
        calls.append(1)
        return len(calls)

    model = SimpleNamespace(encode=own)
    a = np.zeros((2, 3), np.float32)
    with pytest.raises(KeyError), _reuse_encoder(model):
        assert model.encode(a) == model.encode(a.copy()) == 1
        assert model.encode(a.astype(np.float64)) == 2
        assert model.encode(a.T.copy()) == 3
        assert model.encode(a + 1) == 4
        raise KeyError
    assert model.encode is own


def test_a_model_without_encode_still_transcribes(tmp_path: Path) -> None:
    word = SimpleNamespace(word=" Hi.", start=0.0, end=0.5, probability=0.9)
    seg = SimpleNamespace(
        words=[word],
        text=" Hi.",
        start=0.0,
        end=0.5,
        avg_logprob=-0.1,
        no_speech_prob=0.0,
        compression_ratio=1.0,
    )
    model = SimpleNamespace(
        detect_language=lambda _audio: ("en", 0.9, [("en", 0.9)]),
        transcribe=lambda _audio, **_k: ([seg], None),
    )
    assert _engine(tmp_path, model).transcribe(np.zeros(16000, np.float32)).text == "Hi."


# --- config.toml ---------------------------------------------------------------------------

OTHER = '[server]\nport = 8800  # giữ\n\n[tts]\nenabled = false\n\n[grading]\nmode = "api"\n'


@pytest.mark.parametrize(
    "text",
    [
        None,
        "",
        OTHER,
        OTHER.rstrip("\n"),
        "[asr]",
        "[asr]\nbeam_size = 3\n\n" + OTHER,
        "# đầu\n[asr]  # nghe\nmodel = 'base'  # ghi chú\nbeam_size = 3\n" + OTHER,
        ('[asr]\nmodel = "base"\n' + OTHER).replace("\n", "\r\n"),
    ],
)
def test_saving_the_model_keeps_everything_else(tmp_path: Path, text: str | None) -> None:
    path = tmp_path / "config.toml"
    if text is not None:
        path.write_bytes(text.encode("utf-8"))
    save_asr_model(path, "medium")
    new = path.read_bytes().decode("utf-8")
    expected = tomllib.loads(text or "")
    expected["asr"] = {**expected.get("asr", {}), "model": "medium"}
    assert tomllib.loads(new) == expected
    assert load_config(path).asr.model == "medium"
    for line in (text or "").splitlines():
        if not line.startswith("model"):
            assert line in new.splitlines()
    if "ghi chú" in new:
        assert 'model = "medium"  # ghi chú' in new
    if "\r\n" in (text or ""):
        assert "\n" not in new.replace("\r\n", "")
    assert list(tmp_path.glob("*.tmp")) == []


@pytest.mark.parametrize(
    "text",
    [
        "[asr\nbroken",
        'asr.model = "base"\n',
        '[asr]\ninitial_prompt = """\nmodel = "x"\n"""\n',
    ],
)
def test_a_file_that_cannot_be_edited_safely_is_left_alone(tmp_path: Path, text: str) -> None:
    path = tmp_path / "config.toml"
    path.write_text(text, "utf-8", newline="")
    with pytest.raises(ConfigError, match="Không tự sửa được"):
        save_asr_model(path, "medium")
    assert path.read_bytes() == text.encode("utf-8")


# --- routes ---------------------------------------------------------------------------------


@pytest.fixture
def config_file(tmp_path: Path) -> Path:
    path = tmp_path / "config.toml"
    data = (tmp_path / "data").as_posix()
    path.write_text(f"[paths]\ndata_dir = '{data}'\n\n" + OTHER, "utf-8")
    return path


@pytest.fixture
def client(config_file: Path) -> TestClient:
    app = create_app(load_config(config_file), config_file=config_file)
    return TestClient(app, base_url=BASE, headers=ORIGIN)


def _asr(client: TestClient) -> AsrEngine:
    engine: AsrEngine = client.app.state.analysis.analyzer.engine
    return engine


def test_asr_status_lists_the_models(client: TestClient, tmp_path: Path) -> None:
    _put_model(tmp_path / "data" / "models", NEW_MODELS["medium"])
    body = client.get("/api/asr").json()
    assert (body["model"], body["ready"], body["downloading"]) == ("small", False, False)
    assert (body["total_mb"], body["done_mb"], body["download_error"]) == (484, 0, None)
    models = {m["id"]: m for m in body["available_models"]}
    assert set(models) == set(MODEL_REPOS)
    assert models["medium"]["ready"] is True and models["large-v3-turbo"]["ready"] is False
    assert models["large-v3-turbo"]["mb"] == 1618 and models["medium"]["label"]
    assert models["small"]["multilingual"] is True and models["small.en"]["multilingual"] is False


def test_choosing_a_model_saves_it_and_reaches_every_service(
    client: TestClient, config_file: Path
) -> None:
    engine = _asr(client)
    engine._model = object()
    res = client.post("/api/asr/model", json={"model": "large-v3-turbo"})
    assert res.status_code == 200, res.text
    assert res.json()["model"] == "large-v3-turbo" and res.json()["total_mb"] == 1618
    assert engine._model is None, "the old model is unloaded"
    state = client.app.state
    assert state.config.asr.model == state.analysis.analyzer.cfg.asr.model == "large-v3-turbo"
    saved = load_config(config_file)
    assert saved.asr.model == "large-v3-turbo"
    assert (saved.server.port, saved.tts.enabled, saved.grading.mode) == (8800, False, "api")


@pytest.mark.parametrize(
    "body",
    [
        {"model": "large-v3"},
        {"model": "../../etc"},
        {"model": "small", "path": "C:/x"},
        {},
    ],
)
def test_a_bad_model_request_is_refused(
    client: TestClient, config_file: Path, body: dict[str, str]
) -> None:
    before = config_file.read_bytes()
    assert client.post("/api/asr/model", json=body).status_code == 422
    assert config_file.read_bytes() == before


def test_model_routes_need_the_apps_own_origin(client: TestClient) -> None:
    evil = {"Origin": "https://evil.example"}
    assert client.post("/api/asr/model", json={"model": "base"}, headers=evil).status_code == 403
    assert client.post("/api/asr/download", headers=evil).status_code == 403


def test_the_model_is_not_changed_while_work_runs(client: TestClient, config_file: Path) -> None:
    before = config_file.read_bytes()
    state = client.app.state
    state.analysis._pending.add(("s1", 1))
    assert client.post("/api/asr/model", json={"model": "base"}).status_code == 409
    assert client.post("/api/asr/download").status_code == 409
    state.analysis._pending.clear()
    engine = _asr(client)
    with engine._lock:  # a transcription is running
        assert client.post("/api/asr/model", json={"model": "base"}).status_code == 409
    engine._fetching = True  # first use is downloading
    assert client.post("/api/asr/model", json={"model": "base"}).status_code == 409
    assert client.post("/api/asr/download").status_code == 409
    engine._fetching = False
    assert config_file.read_bytes() == before
    assert engine.cfg.model == state.config.asr.model == "small"


@pytest.mark.parametrize("service", ["imports", "splits"])
def test_no_model_change_or_download_between_the_jobs_of_an_import_or_split(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, service: str
) -> None:
    started: list[bool] = []
    monkeypatch.setattr(AsrEngine, "start_download", lambda _self: started.append(True) or True)
    monkeypatch.setattr(getattr(client.app.state, service), "busy", lambda: True)
    assert client.post("/api/asr/model", json={"model": "base"}).status_code == 409
    assert client.post("/api/asr/download").status_code == 409
    assert started == []


def test_an_unwritable_config_changes_nothing(client: TestClient, config_file: Path) -> None:
    config_file.write_text("[asr\nbroken", "utf-8")
    res = client.post("/api/asr/model", json={"model": "base"})
    assert res.status_code == 409 and "Không tự sửa được" in res.json()["detail"]
    assert _asr(client).cfg.model == client.app.state.config.asr.model == "small"


def _wait(check: Any) -> None:
    end = time.monotonic() + 5
    while not check():
        assert time.monotonic() < end
        time.sleep(0.01)


def test_download_runs_in_the_background(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    release = threading.Event()
    loads: list[str] = []

    def load(self: AsrEngine, local_only: bool = False) -> object:
        loads.append(self.cfg.model)
        assert release.wait(5)
        return object()

    monkeypatch.setattr(asr_mod.AsrEngine, "_load", load)
    res = client.post("/api/asr/download")
    assert res.status_code == 200 and res.json()["downloading"] is True
    assert client.get("/api/health").json()["busy"] is True
    assert client.post("/api/asr/download").status_code == 409
    assert client.post("/api/asr/model", json={"model": "base"}).status_code == 409
    release.set()
    _wait(lambda: not _asr(client).downloading)
    assert loads == ["small"]
    assert client.get("/api/health").json()["busy"] is False
    assert client.get("/api/asr").json()["ready"] is True


def test_a_failed_download_is_reported(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    def load(self: AsrEngine, local_only: bool = False) -> object:
        raise asr_mod.ModelUnavailable(self.cfg.model)

    monkeypatch.setattr(asr_mod.AsrEngine, "_load", load)
    assert client.post("/api/asr/download").status_code == 200
    _wait(lambda: not _asr(client).downloading)
    assert "Internet" in client.get("/api/asr").json()["download_error"]
    assert client.post("/api/asr/model", json={"model": "base"}).json()["download_error"] is None


def test_the_bundled_folder_is_left_when_another_model_is_chosen(
    client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    root = tmp_path / "install"
    _put_model(root / "models", MODEL_REPOS["small"])
    monkeypatch.setattr("toeic_grader.pipeline.runner.bundle_root", lambda: root)
    engine = _asr(client)
    client.post("/api/asr/model", json={"model": "small"})
    assert engine.models_dir == root / "models"
    client.post("/api/asr/model", json={"model": "medium"})
    assert engine.models_dir == tmp_path / "data" / "models"
