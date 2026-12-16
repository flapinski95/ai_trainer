import hashlib
import subprocess
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path

CPYTHON_URL = "https://github.com/brettcannon/cpython-wasi-build/releases/download/v3.15.2/python-3.15.2-wasi_sdk-33.zip"
CPYTHON_SHA256 = "b8a63559c56760bbdc310dedb74fd69d10bcbafae26b705bea0ad353ad256888"


def main() -> None:
    source = Path(__file__).resolve().parent
    runtime = source.parents[1] / ".coach-python"
    runtime.mkdir(mode=0o700, exist_ok=True)
    cpython = runtime / "cpython"
    if not cpython.exists():
        with tempfile.TemporaryDirectory(dir=runtime) as staging:
            archive = Path(staging) / "python.zip"
            with urllib.request.urlopen(CPYTHON_URL, timeout=30) as response:
                data = response.read(16 * 1024 * 1024 + 1)
            if hashlib.sha256(data).hexdigest() != CPYTHON_SHA256:
                raise ValueError("CPython WASI archive checksum mismatch")
            archive.write_bytes(data)
            extracted = Path(staging) / "cpython"
            with zipfile.ZipFile(archive) as package:
                package.extractall(extracted)
            if not (extracted / "python.wasm").is_file() or not (extracted / "lib").is_dir():
                raise ValueError("CPython WASI archive has an unexpected layout")
            extracted.rename(cpython)

    venv = runtime / "venv"
    subprocess.run([sys.executable, "-m", "venv", str(venv)], check=True)
    subprocess.run([
        str(venv / "bin" / "python"), "-m", "pip", "install", "--only-binary=:all:", "-r",
        str(source / "python-sandbox.requirements.txt"),
    ], check=True)
    print("Python sandbox runtime installed.")


if __name__ == "__main__":
    main()
