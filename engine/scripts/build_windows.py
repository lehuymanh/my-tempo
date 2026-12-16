# ruff: noqa: E501  (the Inno Setup template and its long lines are kept verbatim)
"""Build the Windows installer: dist/TOEIC-Speaking-Setup-<version>.exe (docs/luu-tru/PLAN_PACKAGING.md).

Layout of the installed app (also the staging folder build/win/app):

    python/            CPython 3.12 (python-build-standalone, the interpreter uv uses here)
                       with every runtime package from uv.lock installed into it, no venv
    models/            faster-whisper `small` in Hugging Face cache layout
    licenses/          license files of Python and of every package
    LICENSES.md        the project's license notes
    toeic-bundle.json  marker read by toeic_grader.paths.bundle_root()

The app starts with `python\\python.exe -m toeic_grader.cli.app serve`; Claude Desktop starts the
MCP server with `python\\python.exe -m toeic_grader.cli.mcp`.

Usage:
    uv run python scripts/build_windows.py            # stage, check, build the installer
    uv run python scripts/build_windows.py --stage    # stage and check only (no Inno Setup)
    uv run python scripts/build_windows.py --smoke    # also install silently and smoke-test

Needs: uv, Inno Setup 6 (ISCC.exe), the Whisper model already downloaded
(`toeic-app models download`) and Pillow (dev group) for the icon.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import time
import tomllib
from datetime import UTC, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "build" / "win"
STAGE = BUILD / "app"
DIST = ROOT / "dist"
INSTALLER_SRC = ROOT / "scripts" / "installer"

APP_NAME = "TOEIC Speaking"
APP_PUBLISHER = "TOEIC Speaking Grader (dự án cá nhân)"
# Fixed so that a new version upgrades the old one in place. Never change it.
APP_GUID = "{8F3C2A71-5D4E-4B0F-9A6C-2E7D1B9C4F10}"
MODEL = "small"
MODEL_CACHE = "models--Systran--faster-whisper-small"

# Not needed at run time; dropping them saves ~30 MB and the Tk DLLs.
PYTHON_EXCLUDE = {
    "include",
    "libs",
    "tcl",
    "Scripts",
    "Lib/test",
    "Lib/idlelib",
    "Lib/tkinter",
    "Lib/turtledemo",
    "Lib/ensurepip",
    "DLLs/_tkinter.pyd",
    "DLLs/tcl86t.dll",
    "DLLs/tk86t.dll",
}
# Visual C++ runtime DLLs. Windows does not ship them; they come from vc_redist or app-local.
VC_RUNTIME = re.compile(
    r"^(msvcp140(_\d|_atomic_wait|_codecvt_ids)?|vcruntime140(_1)?|concrt140|vcomp140)\.dll$", re.I
)


def log(msg: str) -> None:
    print(f"[build] {msg}", flush=True)


def run(cmd: list[str], **kw: object) -> subprocess.CompletedProcess[str]:
    log(" ".join(str(c) for c in cmd))
    return subprocess.run(cmd, check=True, text=True, encoding="utf-8", **kw)  # type: ignore[call-overload]


def project_version() -> str:
    return tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["project"][
        "version"
    ]


def dir_size(path: Path) -> int:
    return sum(p.stat().st_size for p in path.rglob("*") if p.is_file())


# --- staging ----------------------------------------------------------------------------------


def base_python() -> Path:
    """The interpreter folder behind .venv (uv-managed python-build-standalone)."""
    cfg = (ROOT / ".venv" / "pyvenv.cfg").read_text(encoding="utf-8")
    home = Path(re.search(r"^home\s*=\s*(.+)$", cfg, re.M).group(1).strip())  # type: ignore[union-attr]
    home = home.resolve()  # uv keeps a junction cpython-3.12-... -> cpython-3.12.x-...
    if not (home / "python.exe").is_file():
        raise SystemExit(f"python.exe not found in {home}")
    return home


def copy_python(dest: Path) -> Path:
    src = base_python()
    log(f"copy Python from {src}")

    def ignore(folder: str, names: list[str]) -> set[str]:
        rel = Path(folder).relative_to(src)
        return {n for n in names if (rel / n).as_posix() in PYTHON_EXCLUDE or n == "__pycache__"}

    shutil.copytree(src, dest, ignore=ignore)
    # uv marks its interpreters as externally managed; this private copy is ours to fill.
    (dest / "Lib" / "EXTERNALLY-MANAGED").unlink(missing_ok=True)
    return dest / "python.exe"


def install_packages(python: Path) -> None:
    req = BUILD / "requirements.txt"
    run(
        [
            "uv",
            "export",
            "--frozen",
            "--no-dev",
            "--extra",
            "youtube",
            "--no-emit-project",
            "--format",
            "requirements.txt",
            "--output-file",
            str(req),
        ],
        cwd=ROOT,
        stdout=subprocess.DEVNULL,
    )
    wheel_dir = BUILD / "wheel"
    run(["uv", "build", "--wheel", "--out-dir", str(wheel_dir)], cwd=ROOT)
    wheel = max(wheel_dir.glob("toeic_grader-*.whl"), key=lambda p: p.stat().st_mtime)
    common = ["uv", "pip", "install", "--python", str(python), "--link-mode", "copy", "--no-deps"]
    run([*common, "--require-hashes", "-r", str(req)], cwd=ROOT)
    run([*common, str(wheel)], cwd=ROOT)
    # Console-script launchers embed the build path; the app never uses them. deno.exe is a
    # real binary that yt-dlp needs (found by importer.find_js_runtime).
    for exe in (python.parent / "Scripts").glob("*.exe"):
        if exe.name.lower() != "deno.exe":
            exe.unlink()
    # The Silero VAD model in the faster-whisper wheel is never loaded (vad_filter=False) and its
    # README says CC BY-NC 4.0, so it is not shipped (LICENSES.md).
    site = python.parent / "Lib" / "site-packages"
    for onnx in (site / "faster_whisper" / "assets").glob("silero_vad*.onnx"):
        log(f"drop {onnx.name} (not used, NC licence)")
        onnx.unlink()
    run([str(python), "-m", "compileall", "-q", "-j", "0", str(python.parent / "Lib")])


def copy_model(dest: Path) -> None:
    sys.path.insert(0, str(ROOT / "src"))
    from toeic_grader.config import load_config
    from toeic_grader.pipeline.runner import user_models_dir

    src = user_models_dir(load_config()) / MODEL_CACHE
    if not (src / "snapshots").is_dir():
        raise SystemExit(
            f"Model not found at {src}. Run: uv run toeic-app models download --model {MODEL}"
        )
    log(f"copy model from {src}")
    shutil.copytree(
        src, dest / MODEL_CACHE, ignore=shutil.ignore_patterns(".locks", "*.lock", "*.incomplete")
    )
    copy_phone_model(dest)


def copy_phone_model(dest: Path) -> None:
    """The calibrated phone model (Phase 5-PA), checked against the calibration table."""
    from toeic_grader.config import load_config
    from toeic_grader.pronunciation import gop
    from toeic_grader.pronunciation.engine import (
        MODEL_DIR_NAME,
        MODEL_FILE,
        sha256_file,
        user_model_dir,
    )

    src = user_model_dir(load_config()) / MODEL_FILE
    if not src.is_file():
        raise SystemExit(
            f"Phone model not found at {src}. Install it with: uv run toeic-app models phone "
            "--from <calibrated model.int8.onnx> (README, Phát âm theo âm)"
        )
    if sha256_file(src) != gop.load_calibration()["model_sha256"]:
        raise SystemExit(f"{src} is not the calibrated phone model (SHA-256 differs)")
    log(f"copy phone model from {src}")
    (dest / MODEL_DIR_NAME).mkdir(parents=True)
    shutil.copy2(src, dest / MODEL_DIR_NAME / MODEL_FILE)
    (dest / MODEL_DIR_NAME / "NOTICE-model.txt").write_text(PHONE_MODEL_NOTICE, encoding="utf-8")
    shutil.copy2(INSTALLER_SRC / "LICENSE-Apache-2.0.txt", dest / MODEL_DIR_NAME / "LICENSE.txt")


PHONE_MODEL_NOTICE = """models/phone-xlsr53-int8/model.int8.onnx

INT8 ONNX export (dynamic quantisation of the matrix multiplications) of
facebook/wav2vec2-xlsr-53-espeak-cv-ft, Copyright Meta Platforms, Inc. and affiliates,
licensed under the Apache License, Version 2.0: http://www.apache.org/licenses/LICENSE-2.0
Model card: https://huggingface.co/facebook/wav2vec2-xlsr-53-espeak-cv-ft
Paper: Q. Xu, A. Baevski, M. Auli, "Simple and Effective Zero-shot Cross-lingual Phoneme
Recognition", 2021 (arXiv:2109.11680).

Changes: converted to ONNX and quantised to INT8 by this project (scripts/pa0_export.py).
The full Apache-2.0 text is in LICENSE.txt next to this file.
"""


LICENSE_NAME = re.compile(r"^(licen[cs]e|copying|notice|authors)", re.I)


def collect_licenses(python: Path, dest: Path) -> None:
    dest.mkdir(parents=True)
    shutil.copy2(python.parent / "LICENSE.txt", dest / "python-LICENSE.txt")
    site = python.parent / "Lib" / "site-packages"
    for info in sorted(site.glob("*.dist-info")):
        files = [
            p
            for p in info.rglob("*")
            if p.is_file() and (LICENSE_NAME.match(p.name) or "licenses" in p.parts)
        ]
        if not files:
            continue
        target = dest / info.name.removesuffix(".dist-info")
        for f in files:
            out = target / f.relative_to(info)
            out.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(f, out)
    write_ffmpeg_notice(site, dest)
    shutil.copy2(ROOT / "LICENSES.md", STAGE / "LICENSES.md")


def write_ffmpeg_notice(site: Path, dest: Path) -> None:
    """FFmpeg inside PyAV is built with libx264/libx265, i.e. GPL v3 (decision A1, LICENSES.md)."""
    gpl = None
    for candidate in site.glob("*.dist-info/**/LICENSE*"):
        if not candidate.is_file():
            continue
        text = candidate.read_text(encoding="utf-8", errors="replace")
        start = text.find(
            "                    GNU GENERAL PUBLIC LICENSE\n                       Version 3, 29 June 2007"
        )
        end = text.find("END OF TERMS AND CONDITIONS", start)
        if start >= 0 and end > start:
            gpl = text[start : end + len("END OF TERMS AND CONDITIONS")] + "\n"
            break
    if gpl is None:
        raise SystemExit("GPL-3.0 text not found in any bundled license file")
    (dest / "GPL-3.0.txt").write_text(gpl, encoding="utf-8")
    av_version = next(site.glob("av-*.dist-info")).name.split("-")[1]
    (dest / "FFMPEG-NOTICE.txt").write_text(
        "FFmpeg trong PyAV\n"
        "=================\n\n"
        f"Gói av (PyAV) {av_version} đóng kèm các thư viện FFmpeg (thư mục python\\Lib\\site-packages\\av.libs).\n"
        "Bản FFmpeg này được build với libx264 và libx265 nên được phân phối theo GNU General Public\n"
        "License phiên bản 3 (văn bản đầy đủ: GPL-3.0.txt trong thư mục này).\n\n"
        "Mã nguồn tương ứng:\n"
        "  - Script build FFmpeg cho PyAV: https://github.com/PyAV-Org/pyav-ffmpeg\n"
        "  - FFmpeg: https://ffmpeg.org/download.html#get-sources\n"
        f"  - PyAV {av_version}: https://github.com/PyAV-Org/PyAV\n\n"
        "App chỉ dùng PyAV để đọc âm thanh và khung hình của video đề; không sửa FFmpeg.\n",
        encoding="utf-8",
    )


# --- checks -----------------------------------------------------------------------------------


def pe_imports(path: Path) -> set[str]:
    """DLL names a PE file imports (normal and delay-load import tables)."""
    data = path.read_bytes()
    if data[:2] != b"MZ":
        return set()
    pe = struct.unpack_from("<I", data, 0x3C)[0]
    if data[pe : pe + 4] != b"PE\0\0":
        return set()
    n_sections, opt_size = (
        struct.unpack_from("<H", data, pe + 6)[0],
        struct.unpack_from("<H", data, pe + 20)[0],
    )
    opt = pe + 24
    magic = struct.unpack_from("<H", data, opt)[0]
    dirs = opt + (112 if magic == 0x20B else 96)
    sections = []
    for i in range(n_sections):
        s = opt + opt_size + 40 * i
        vsize, va, rsize, raw = struct.unpack_from("<IIII", data, s + 8)
        sections.append((va, max(vsize, rsize), raw))

    def offset(rva: int) -> int | None:
        for va, size, raw in sections:
            if va <= rva < va + size:
                return rva - va + raw
        return None

    def cstr(rva: int) -> str:
        off = offset(rva)
        if off is None:
            return ""
        return data[off : data.index(b"\0", off)].decode("ascii", "replace")

    names: set[str] = set()
    for index, size_of in ((1, 20), (13, 32)):  # import table, delay-load import table
        rva = struct.unpack_from("<I", data, dirs + 8 * index)[0]
        off = offset(rva) if rva else None
        while off is not None and off + size_of <= len(data):
            name_rva = struct.unpack_from("<I", data, off + (12 if index == 1 else 4))[0]
            if name_rva == 0:
                break
            names.add(cstr(name_rva).lower())
            off += size_of
    return names


def linker_version(path: Path) -> tuple[int, int]:
    """MSVC linker version in the PE optional header, e.g. (14, 44) for VS 2022 17.14."""
    data = path.read_bytes()
    pe = struct.unpack_from("<I", data, 0x3C)[0]
    return data[pe + 26], data[pe + 27]


def check_vc_runtime(app: Path) -> tuple[dict[str, list[str]], int]:
    """VC++ runtime DLLs imported by bundled binaries but not found by the Windows loader.

    Without vc_redist the loader only finds them next to the importing file or next to
    python.exe (the application folder); a copy in some other package's folder does not count.
    Also returns the newest 14.x toolset among those importers: the installed runtime must be at
    least that new, so older runtimes get updated.
    """
    app_dir = {p.name.lower() for p in (app / "python").glob("*.dll")}
    site = app / "python" / "Lib" / "site-packages"
    missing: dict[str, list[str]] = {}
    needed_minor = 0
    for f in app.rglob("*"):
        if f.suffix.lower() not in (".dll", ".pyd", ".exe"):
            continue
        found = {p.name.lower() for p in f.parent.glob("*.dll")} | app_dir
        if f.is_relative_to(site):
            # Packages such as scikit-learn ship their own runtime in <pkg>/.libs and add that
            # folder to the DLL search path when imported.
            top = f.relative_to(site).parts[0]
            for libs in (site / top / ".libs", site / f"{top}.libs"):
                found |= {p.name.lower() for p in libs.glob("*.dll")}
        for dll in pe_imports(f):
            if VC_RUNTIME.match(dll) and dll not in found:
                missing.setdefault(dll, []).append(str(f.relative_to(app)))
                major, minor = linker_version(f)
                if major == 14:
                    needed_minor = max(needed_minor, minor)
    return missing, needed_minor


def import_check(python: Path) -> None:
    """Import every heavy module with a clean environment (no PATH, no venv)."""
    code = (
        "import faster_whisper, ctranslate2, av, librosa, numba, scipy, webrtcvad, yt_dlp, mcp;"
        "import pypdf, anthropic, toeic_grader.grading.api_grader;"
        # the API key lives in Windows Credential Manager; priority raises if win32ctypes is missing
        "from keyring.backends.Windows import WinVaultKeyring; WinVaultKeyring.priority;"
        "import toeic_grader.web.server, toeic_grader.mcp_server.server;"
        "from toeic_grader.exams.importer import find_js_runtime; print('deno', find_js_runtime())"
    )
    out = subprocess.run(
        [str(python), "-I", "-c", code],
        env=clean_env(),
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    if out.returncode != 0:
        raise SystemExit(f"import check failed:\n{out.stderr}")
    if "deno None" in out.stdout:
        raise SystemExit("deno.exe not found by find_js_runtime()")
    log(f"import check ok ({out.stdout.strip()})")


def clean_env(**extra: str) -> dict[str, str]:
    """What a freshly installed Windows has: system folders only, no Python, uv or venv."""
    windir = os.environ.get("SYSTEMROOT", r"C:\Windows")
    keep = (
        "SystemRoot",
        "SystemDrive",
        "windir",
        "TEMP",
        "TMP",
        "USERPROFILE",
        "USERNAME",
        "APPDATA",
        "LOCALAPPDATA",
        "ProgramData",
        "ProgramFiles",
        "COMPUTERNAME",
        "NUMBER_OF_PROCESSORS",
        "PROCESSOR_ARCHITECTURE",
        "OS",
        "PATHEXT",
        "ComSpec",
        "HOMEDRIVE",
        "HOMEPATH",
    )
    env = {k: os.environ[k] for k in keep if k in os.environ}
    env["PATH"] = os.pathsep.join([rf"{windir}\System32", windir, rf"{windir}\System32\Wbem"])
    env.update(extra)
    return env


# --- installer --------------------------------------------------------------------------------


def make_icon(path: Path) -> None:
    from PIL import Image, ImageDraw, ImageFont

    size = 256
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((8, 8, size - 8, size - 8), radius=52, fill=(37, 99, 235, 255))
    d.ellipse((92, 52, 164, 150), fill=(255, 255, 255, 255))  # microphone head
    d.rounded_rectangle((122, 150, 134, 190), radius=4, fill=(255, 255, 255, 255))
    d.rounded_rectangle((88, 186, 168, 198), radius=6, fill=(255, 255, 255, 255))
    d.arc((72, 80, 184, 172), start=20, end=160, fill=(255, 255, 255, 255), width=10)
    font = ImageFont.load_default(size=40)
    d.text((size / 2, 222), "TOEIC", font=font, fill=(255, 255, 255, 255), anchor="mm")
    img.save(path, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])


def find_iscc() -> Path:
    for candidate in (
        Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Inno Setup 6" / "ISCC.exe",
        Path(os.environ.get("PROGRAMFILES(X86)", "")) / "Inno Setup 6" / "ISCC.exe",
        Path(os.environ.get("PROGRAMFILES", "")) / "Inno Setup 6" / "ISCC.exe",
    ):
        if candidate.is_file():
            return candidate
    found = shutil.which("ISCC")
    if found:
        return Path(found)
    raise SystemExit("Inno Setup 6 not found. Install it: winget install JRSoftware.InnoSetup")


ISS = r"""; Generated by scripts/build_windows.py, do not edit by hand.
#define AppName "{app_name}"
#define AppVersion "{version}"

[Setup]
AppId={{{guid}
AppName={{#AppName}}
AppVersion={{#AppVersion}}
AppVerName={{#AppName}} {{#AppVersion}}
AppPublisher={publisher}
DefaultDirName={{localappdata}}\Programs\{{#AppName}}
DefaultGroupName={{#AppName}}
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir={dist}
OutputBaseFilename=TOEIC-Speaking-Setup-{{#AppVersion}}
SetupIconFile={icon}
UninstallDisplayIcon={{app}}\app.ico
UninstallDisplayName={{#AppName}}
Compression=lzma2/ultra64
SolidCompression=yes
LZMAUseSeparateProcess=yes
CloseApplications=yes
RestartApplications=no
WizardStyle=modern
ShowLanguageDialog=no

[Languages]
Name: "vi"; MessagesFile: "compiler:Default.isl,{isl}"

[Tasks]
Name: "desktopicon"; Description: "{{cm:CreateDesktopIcon}}"; GroupDescription: "{{cm:AdditionalIcons}}"

[InstallDelete]
; A new version replaces the whole interpreter folder, so packages removed upstream do not linger.
Type: filesandordirs; Name: "{{app}}\python"

[Files]
Source: "{stage}\*"; DestDir: "{{app}}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{icon}"; DestDir: "{{app}}"; DestName: "app.ico"; Flags: ignoreversion
{redist_file}
[Icons]
Name: "{{group}}\{{#AppName}}"; Filename: "{{app}}\python\python.exe"; Parameters: "-m toeic_grader.cli.app serve"; WorkingDir: "{{app}}"; IconFilename: "{{app}}\app.ico"; Comment: "Luyện thi TOEIC Speaking"; Flags: runminimized
Name: "{{group}}\Gỡ {{#AppName}}"; Filename: "{{uninstallexe}}"
Name: "{{userdesktop}}\{{#AppName}}"; Filename: "{{app}}\python\python.exe"; Parameters: "-m toeic_grader.cli.app serve"; WorkingDir: "{{app}}"; IconFilename: "{{app}}\app.ico"; Comment: "Luyện thi TOEIC Speaking"; Flags: runminimized; Tasks: desktopicon

[Run]
{redist_run}Filename: "{{app}}\python\python.exe"; Parameters: "-m toeic_grader.cli.app serve"; WorkingDir: "{{app}}"; Description: "{{cm:LaunchProgram,{{#AppName}}}}"; Flags: nowait postinstall skipifsilent runminimized

[UninstallDelete]
; Files created at run time (bytecode caches, Hugging Face lock files). Your exams, recordings and
; grades live in %LOCALAPPDATA%\toeic-grader and are kept.
Type: filesandordirs; Name: "{{app}}\python"
Type: filesandordirs; Name: "{{app}}\models"
{redist_code}"""

REDIST_FILE = (
    'Source: "{redist}"; DestDir: "{{tmp}}"; Flags: deleteafterinstall; Check: NeedsVCRedist\n'
)
REDIST_RUN = (
    'Filename: "{{tmp}}\\vc_redist.x64.exe"; Parameters: "/install /quiet /norestart"; '
    'StatusMsg: "Đang cài Microsoft Visual C++ Runtime..."; Flags: waituntilterminated shellexec; '
    "Verb: runas; Check: NeedsVCRedist\n"
)
REDIST_CODE = r"""
[Code]
// Install the bundled runtime when it is missing or older than the newest toolset (14.@MINOR@)
// used by the bundled binaries that need it (build_windows.check_vc_runtime).
function NeedsVCRedist: Boolean;
var
  Installed, Major, Minor: Cardinal;
  Key: String;
begin
  Key := 'SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64';
  // /SKIPVCREDIST=1 is used by scripts/smoke_windows.py (no UAC prompt during the test).
  if ExpandConstant('{param:SKIPVCREDIST|0}') = '1' then
    Result := False
  else if RegQueryDWordValue(HKLM64, Key, 'Installed', Installed) and (Installed = 1)
     and RegQueryDWordValue(HKLM64, Key, 'Major', Major)
     and RegQueryDWordValue(HKLM64, Key, 'Minor', Minor) then
    Result := (Major < 14) or ((Major = 14) and (Minor < @MINOR@))
  else
    Result := True;
end;
"""
# Microsoft's official link to the latest VC++ 2015+ x64 runtime installer (redistributable).
REDIST_URL = "https://aka.ms/vs/18/release/vc_redist.x64.exe"


def powershell(script: str) -> str:
    out = subprocess.run(
        ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script],
        check=True,
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    return out.stdout.strip()


def file_version(path: Path) -> tuple[int, ...]:
    text = powershell(f"(Get-Item -LiteralPath '{path}').VersionInfo.FileVersion")
    return tuple(int(x) for x in text.split("."))


def ensure_vc_redist(path: Path) -> Path:
    """Download the runtime installer once; refuse it unless Microsoft's signature is valid."""
    if not path.is_file():
        log(f"download {REDIST_URL}")
        powershell(f"Invoke-WebRequest -Uri '{REDIST_URL}' -OutFile '{path}' -UseBasicParsing")
    status = powershell(
        f"$s = Get-AuthenticodeSignature -LiteralPath '{path}'; "
        '"$($s.Status)|$($s.SignerCertificate.Subject)"'
    )
    if not status.startswith("Valid|CN=Microsoft Corporation,"):
        path.unlink()
        raise SystemExit(f"vc_redist signature check failed: {status}")
    log(f"VC++ runtime installer {'.'.join(map(str, file_version(path)))}, signature {status}")
    return path


def write_iss(version: str, icon: Path, redist: Path | None, needed_minor: int) -> Path:
    isl = BUILD / "Vietnamese.isl"
    # Inno Setup reads Unicode .isl/.iss files only with a UTF-8 BOM.
    isl.write_text(
        (INSTALLER_SRC / "Vietnamese.isl").read_text(encoding="utf-8"), encoding="utf-8-sig"
    )
    text = ISS.format(
        app_name=APP_NAME,
        version=version,
        guid=APP_GUID,
        publisher=APP_PUBLISHER,
        dist=DIST,
        icon=icon,
        isl=isl,
        stage=STAGE,
        redist_file=REDIST_FILE.format(redist=redist) if redist else "",
        redist_run=REDIST_RUN.format() if redist else "",
        redist_code=REDIST_CODE.replace("@MINOR@", str(needed_minor)) if redist else "",
    )
    iss = BUILD / "toeic-speaking.iss"
    iss.write_text(text, encoding="utf-8-sig")
    return iss


# --- main -------------------------------------------------------------------------------------


def stage(version: str) -> None:
    if BUILD.exists():
        shutil.rmtree(BUILD)
    STAGE.mkdir(parents=True)
    t0 = time.perf_counter()
    python = copy_python(STAGE / "python")
    install_packages(python)
    copy_model(STAGE / "models")
    collect_licenses(python, STAGE / "licenses")
    (STAGE / "toeic-bundle.json").write_text(
        json.dumps(
            {
                "app": "toeic-grader",
                "version": version,
                "model": MODEL,
                "built_at": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    import_check(python)
    leftover = [p for p in STAGE.rglob("*.onnx") if "silero" in p.name.lower()]
    if leftover:
        raise SystemExit(f"NC-licensed Silero VAD files must not ship: {leftover}")
    log(f"staged in {time.perf_counter() - t0:.0f} s, {dir_size(STAGE) / 1e6:.0f} MB")


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--stage", action="store_true", help="stage and check only")
    parser.add_argument("--smoke", action="store_true", help="install silently and smoke-test")
    parser.add_argument(
        "--reuse-stage", action="store_true", help="skip staging, reuse build/win/app"
    )
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[attr-defined]
    version = project_version()

    if not args.reuse_stage:
        stage(version)
    missing, needed_minor = check_vc_runtime(STAGE)
    for dll, users in sorted(missing.items()):
        log(f"needs VC++ runtime {dll}: {', '.join(users[:3])}{' ...' if len(users) > 3 else ''}")
    if args.stage:
        return

    redist = ensure_vc_redist(INSTALLER_SRC / "vc_redist.x64.exe") if missing else None
    if redist:
        bundled = file_version(redist)
        if bundled[:2] < (14, needed_minor):
            raise SystemExit(f"vc_redist {bundled} is older than the needed 14.{needed_minor}")
        log(f"VC++ runtime needed: 14.{needed_minor} or newer")
    icon = BUILD / "app.ico"
    make_icon(icon)
    iss = write_iss(version, icon, redist, needed_minor)
    DIST.mkdir(exist_ok=True)
    t0 = time.perf_counter()
    run([str(find_iscc()), "/Q", str(iss)])
    setup = DIST / f"TOEIC-Speaking-Setup-{version}.exe"
    log(
        f"installer {setup} ({setup.stat().st_size / 1e6:.0f} MB) in {time.perf_counter() - t0:.0f} s"
    )

    if args.smoke:
        from smoke_windows import SmokeError, smoke  # scripts/smoke_windows.py

        try:
            smoke(setup)
        except SmokeError as exc:
            raise SystemExit(f"[smoke] FAILED: {exc}") from exc


if __name__ == "__main__":
    main()
