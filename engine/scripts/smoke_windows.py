"""Smoke-test the Windows installer as a fresh machine would see it
(docs/luu-tru/PLAN_PACKAGING.md §8).

    uv run python scripts/smoke_windows.py dist/TOEIC-Speaking-Setup-<version>.exe

Steps: silent install into a folder whose path has spaces and Vietnamese letters; with a clean
environment (no uv, no Python on PATH, data and Claude folders redirected to the test folder):
start the app, start it a second time, record two answers made with Windows text-to-speech,
analyse them with the bundled Whisper model, call the MCP server over stdio, register it in a
fake Claude Desktop folder, then uninstall and check that the data folder is kept.

Your real data folder and Claude Desktop config are never touched. It refuses to run when the
app is already installed for this Windows user (uninstalling would remove your install).
"""

from __future__ import annotations

import json
import shutil
import socket
import subprocess
import sys
import time
import urllib.request
import uuid
import wave
import winreg
from pathlib import Path
from typing import Any

import anyio

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_windows import APP_GUID, BUILD, clean_env

UNINSTALL_KEY = rf"Software\Microsoft\Windows\CurrentVersion\Uninstall\{APP_GUID}_is1"
ANSWERS = {
    # q: (text, response window in seconds)
    1: (
        "Welcome to the city library. Our new reading room is open every day from nine in the "
        "morning until eight in the evening. Please keep your phone on silent.",
        45,
    ),
    5: ("I usually read the news on my phone every morning before I go to work.", 15),
}


class SmokeError(Exception):
    pass


def step(msg: str) -> None:
    print(f"[smoke] {msg}", flush=True)


def already_installed() -> bool:
    try:
        winreg.CloseKey(winreg.OpenKey(winreg.HKEY_CURRENT_USER, UNINSTALL_KEY))
    except OSError:
        return False
    return True


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def tts_wav(text: str, seconds: float, out: Path) -> None:
    """16 kHz mono speech from Windows' own synthesiser, padded with silence to the window."""
    raw = out.with_suffix(".tts.wav")
    script = (
        "Add-Type -AssemblyName System.Speech;"
        "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;"
        "$f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, "
        "[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, "
        "[System.Speech.AudioFormat.AudioChannel]::Mono);"
        f"$s.SetOutputToWaveFile('{raw}', $f); $s.Speak('{text}'); $s.Dispose()"
    )
    subprocess.run(["powershell.exe", "-NoProfile", "-Command", script], check=True)
    with wave.open(str(raw), "rb") as src:
        frames = src.readframes(src.getnframes())
    lead = b"\0\0" * 16000  # one second before speaking, like a real answer
    total = int(seconds * 16000) * 2
    body = (lead + frames)[:total]
    body += b"\0" * (total - len(body))
    with wave.open(str(out), "wb") as dst:
        dst.setnchannels(1)
        dst.setsampwidth(2)
        dst.setframerate(16000)
        dst.writeframes(body)
    raw.unlink()


def http(
    method: str, url: str, base: str, body: bytes | None = None, ctype: str | None = None
) -> Any:
    req = urllib.request.Request(url, data=body, method=method)
    req.add_header("Origin", base)
    if ctype:
        req.add_header("Content-Type", ctype)
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read() or b"null")


def multipart(fields: dict[str, tuple[str, bytes, str] | str]) -> tuple[bytes, str]:
    boundary = uuid.uuid4().hex
    parts: list[bytes] = []
    for name, value in fields.items():
        if isinstance(value, tuple):
            filename, data, ctype = value
            head = (
                f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"; '
                f'filename="{filename}"\r\nContent-Type: {ctype}\r\n\r\n'
            )
            parts.append(head.encode() + data + b"\r\n")
        else:
            head = f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n'
            parts.append(head.encode() + value.encode() + b"\r\n")
    parts.append(f"--{boundary}--\r\n".encode())
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


def wait_health(base: str, timeout: float) -> float:
    t0 = time.perf_counter()
    while time.perf_counter() - t0 < timeout:
        try:
            if http("GET", f"{base}/api/health", base)["app"] == "toeic-grader":
                return time.perf_counter() - t0
        except OSError:
            time.sleep(0.5)
    raise SmokeError(f"app did not answer on {base} within {timeout:.0f} s")


async def mcp_check(python: Path, env: dict[str, str], session_id: str) -> str:
    from mcp import Client, StdioServerParameters

    params = StdioServerParameters(
        command=str(python), args=["-m", "toeic_grader.cli.mcp"], env=env
    )
    async with Client(params) as client:
        tools = await client.list_tools()
        listing = await client.call_tool("list_sessions", {})
        text = "".join(getattr(c, "text", "") for c in listing.content)
        if session_id not in text:
            raise SmokeError(f"list_sessions does not show {session_id}: {text[:300]}")
        ev = await client.call_tool("get_item_evidence", {"session_id": session_id, "q": 1})
        if ev.is_error:
            raise SmokeError(f"get_item_evidence failed: {ev.content}")
        return f"{len(tools.tools)} tools, list_sessions and get_item_evidence ok"


def smoke(setup: Path) -> None:
    if already_installed():
        raise SystemExit(
            "TOEIC Speaking is installed for this Windows user; the smoke test would uninstall "
            "it. Uninstall it first or test on another account."
        )
    root = BUILD / "smoke" / "Thử nghiệm Nguyễn Văn A"
    if root.parent.exists():
        shutil.rmtree(root.parent)
    app_dir = root / "Cài đặt" / "TOEIC Speaking"
    data_dir = root / "Dữ liệu"
    (root / "Roaming" / "Claude").mkdir(parents=True)  # a fake Claude Desktop folder
    (root / "Local").mkdir()
    port = free_port()
    config = root / "config.toml"
    config.write_text(f"[server]\nport = {port}\n", encoding="utf-8")
    env = clean_env(
        TOEIC_DATA_DIR=str(data_dir),
        TOEIC_CONFIG=str(config),
        APPDATA=str(root / "Roaming"),
        LOCALAPPDATA=str(root / "Local"),
        PYTHONIOENCODING="utf-8",
    )
    base = f"http://127.0.0.1:{port}"
    server: subprocess.Popen[bytes] | None = None
    installed = False
    try:
        t0 = time.perf_counter()
        step(f"install into {app_dir}")
        subprocess.run(
            [
                str(setup),
                "/VERYSILENT",
                "/SUPPRESSMSGBOXES",
                "/NORESTART",
                "/SKIPVCREDIST=1",
                f"/DIR={app_dir}",
                f"/LOG={root / 'install.log'}",
            ],
            check=True,
        )
        installed = True
        python = app_dir / "python" / "python.exe"
        if not python.is_file():
            raise SmokeError(f"{python} missing after install")
        step(f"installed in {time.perf_counter() - t0:.0f} s")

        out = subprocess.run(
            [str(python), "-m", "toeic_grader.cli.app", "--version"],
            env=env,
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=True,
        )
        step(f"version: {out.stdout.strip()}")

        log_file = (root / "serve.log").open("wb")
        server = subprocess.Popen(
            [str(python), "-m", "toeic_grader.cli.app", "serve", "--no-browser"],
            env=env,
            stdout=log_file,
            stderr=subprocess.STDOUT,
        )
        step(f"app answered after {wait_health(base, 120):.1f} s")
        if "Luyện TOEIC Speaking" not in urllib.request.urlopen(f"{base}/").read().decode():
            raise SmokeError("home page did not load")

        second = subprocess.run(
            [str(python), "-m", "toeic_grader.cli.app", "serve", "--no-browser"],
            env=env,
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=60,
        )
        if second.returncode != 0 or "đang chạy" not in second.stdout:
            raise SmokeError(f"second start: {second.returncode} {second.stdout} {second.stderr}")
        step("second start recognised the running app")

        exams = http("GET", f"{base}/api/exams", base)
        exam_id = next(e["id"] for e in exams if e["id"] == "pack:mock-001")
        sid = http(
            "POST",
            f"{base}/api/sessions",
            base,
            json.dumps({"exam_id": exam_id}).encode(),
            "application/json",
        )["session_id"]
        for q, (text, seconds) in ANSWERS.items():
            wav = root / f"q{q}.wav"
            tts_wav(text, seconds, wav)
            body, ctype = multipart(
                {
                    "main": (wav.name, wav.read_bytes(), "audio/wav"),
                    "meta": json.dumps({"smoke": True}),
                }
            )
            http("POST", f"{base}/api/sessions/{sid}/items/{q}", base, body, ctype)
        http("POST", f"{base}/api/sessions/{sid}/analyze", base)
        t0 = time.perf_counter()
        while True:
            items = {
                i["q"]: i for i in http("GET", f"{base}/api/sessions/{sid}/analysis", base)["items"]
            }
            done = [items[q] for q in ANSWERS if items[q]["summary"] or items[q]["error"]]
            if len(done) == len(ANSWERS):
                break
            if time.perf_counter() - t0 > 600:
                raise SmokeError(f"analysis did not finish: {items}")
            time.sleep(2)
        for q in ANSWERS:
            item = items[q]
            if item["error"] or not item["summary"]:
                raise SmokeError(f"q{q} analysis failed: {item['error']}")
            transcript = (item["summary"]["transcript"] or "").lower()
            if q == 1 and "library" not in transcript:
                raise SmokeError(f"q1 transcript looks wrong: {transcript!r}")
            step(f"q{q}: {transcript[:70]!r}")
        step(f"analysis of {len(ANSWERS)} answers took {time.perf_counter() - t0:.0f} s")
        for q in ANSWERS:  # Phase 5-PA: the bundled phone model ran and was accepted
            ev_file = data_dir / "sessions" / sid / "evidence" / f"q{q}.json"
            level = json.loads(ev_file.read_text("utf-8"))["pronunciation"]["phone_level"]
            if level["status"] != "ok":
                raise SmokeError(f"q{q} phone-level evidence: {level}")
            step(
                f"q{q} phone level: {level['phones_scored']} phones, {len(level['flags'])} flagged"
            )

        step("MCP: " + anyio.run(mcp_check, python, env, sid))

        out = subprocess.run(
            [str(python), "-m", "toeic_grader.cli.app", "connect-claude", "--yes"],
            env=env,
            capture_output=True,
            text=True,
            encoding="utf-8",
        )
        cfg_file = root / "Roaming" / "Claude" / "claude_desktop_config.json"
        if out.returncode != 0 or not cfg_file.is_file():
            raise SmokeError(f"connect-claude failed: {out.stdout} {out.stderr}")
        entry = json.loads(cfg_file.read_text(encoding="utf-8"))["mcpServers"]["toeic-speaking"]
        if Path(entry["command"]) != python:
            raise SmokeError(f"connect-claude wrote {entry}")
        step("connect-claude registered the installed Python")
    finally:
        if server is not None:
            server.terminate()
            server.wait(timeout=30)
        if installed:
            uninstaller = app_dir / "unins000.exe"
            subprocess.run(
                [str(uninstaller), "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"], check=False
            )
            # The uninstaller copies itself to %TEMP% and returns at once; wait for it.
            for _ in range(120):
                if not (app_dir / "python").exists() and not already_installed():
                    break
                time.sleep(1)
            else:
                print("[smoke] WARNING: uninstall did not finish within 120 s", flush=True)
    if (app_dir / "python").exists():
        raise SmokeError("python folder still present after uninstall")
    if not (data_dir / "toeic.sqlite3").is_file():
        raise SmokeError("data folder was not kept after uninstall")
    step("uninstalled; data folder kept")
    step("ALL OK")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[attr-defined]
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    try:
        smoke(Path(sys.argv[1]).resolve())
    except SmokeError as exc:
        raise SystemExit(f"[smoke] FAILED: {exc}") from exc
