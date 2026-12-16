import json
import os
import sys
from importlib.metadata import version
from pathlib import Path

import wasmtime


class BoundedOutput:
    def __init__(self, limit: int):
        self.limit = limit
        self.data = bytearray()
        self.truncated = False

    def __call__(self, chunk: bytes) -> int:
        remaining = self.limit - len(self.data)
        self.data.extend(chunk[:remaining])
        self.truncated |= len(chunk) > remaining
        return len(chunk)

    def text(self) -> str:
        return self.data.decode("utf-8", errors="replace")


def load_module(engine: wasmtime.Engine, runtime: Path) -> wasmtime.Module:
    cache = runtime.parent / f"python-{version('wasmtime')}.cwasm"
    if cache.is_file():
        try:
            return wasmtime.Module.deserialize_file(engine, str(cache))
        except wasmtime.WasmtimeError:
            cache.unlink(missing_ok=True)
    module = wasmtime.Module.from_file(engine, str(runtime / "python.wasm"))
    staging = cache.with_suffix(f".{os.getpid()}.tmp")
    try:
        descriptor = os.open(staging, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(descriptor, "wb") as handle:
            handle.write(module.serialize())
        os.replace(staging, cache)
    except OSError:
        staging.unlink(missing_ok=True)
    return module


def run(runtime: Path, inputs: str) -> dict:
    config = wasmtime.Config()
    config.consume_fuel = True
    config.parallel_compilation = False
    engine = wasmtime.Engine(config)
    module = load_module(engine, runtime)
    store = wasmtime.Store(engine)
    store.set_limits(memory_size=96 * 1024 * 1024)
    store.set_fuel(5_000_000_000)

    stdout, stderr = BoundedOutput(6000), BoundedOutput(2000)
    wasi = wasmtime.WasiConfig()
    wasi.argv = ["python", "-B", "-P", "-S", "-u", "-X", "utf8", "/input/analysis.py"]
    wasi.env = [("PYTHONHOME", "/python")]
    wasi.preopen_dir(str(runtime / "lib"), "/python/lib", fs_mutable=False)
    wasi.preopen_dir(inputs, "/input", fs_mutable=False)
    wasi.stdout_custom = stdout
    wasi.stderr_custom = stderr
    store.set_wasi(wasi)
    linker = wasmtime.Linker(engine)
    linker.define_wasi()
    instance = linker.instantiate(store, module)
    start = instance.exports(store)["_start"]
    if not isinstance(start, wasmtime.Func):
        raise TypeError("Invalid CPython WASI entry point")

    status = "ok"
    try:
        start(store)
    except wasmtime.ExitTrap as error:
        if error.code != 0:
            status = "script_error"
    except wasmtime.Trap as error:
        status = "execution_limit" if error.trap_code == wasmtime.TrapCode.OUT_OF_FUEL else "script_error"
    return {
        "status": status,
        "stdout": stdout.text(),
        "stderr": stderr.text(),
        "truncated": stdout.truncated or stderr.truncated,
    }


if __name__ == "__main__":
    print(json.dumps(run(Path(sys.argv[1]), sys.argv[2])))
