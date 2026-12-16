import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { tool } from "ai";
import { z } from "zod";

const executeFile = promisify(execFile);
const inputSchema = z.object({ code: z.string().trim().min(1).max(8000) }).strict();
const resultSchema = z.object({
  status: z.enum(["ok", "script_error", "execution_limit"]),
  stdout: z.string(),
  stderr: z.string(),
  truncated: z.boolean(),
});
let activeRuns = 0;

function scriptErrorKind(stderr: string) {
  const lastLine = stderr.trimEnd().split("\n").at(-1);
  return lastLine?.match(/^(SyntaxError|IndentationError|TabError|ModuleNotFoundError|ImportError|NameError|AttributeError|KeyError|IndexError|TypeError|ValueError|ZeroDivisionError|FileNotFoundError|JSONDecodeError|ParseError)(?=:|$)/)?.[1]
    ?? "unknown";
}

export function pythonSandboxEnabled() {
  if (process.env.COACH_PYTHON_SANDBOX === "0") return false;
  const runtime = join(process.cwd(), ".coach-python");
  return existsSync(join(runtime, "venv", "bin", "python")) && existsSync(join(runtime, "cpython", "python.wasm"));
}

export async function runPythonSandbox(
  code: string,
  contextXml: string,
  toolResults: Readonly<Record<string, readonly unknown[]>>,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  if (!code.trim() || Buffer.byteLength(code, "utf8") > 8000) return { status: "invalid_code" as const };
  const serializedResults = JSON.stringify(toolResults);
  if (Buffer.byteLength(contextXml, "utf8") + Buffer.byteLength(serializedResults, "utf8") > 256 * 1024)
    return { status: "input_too_large" as const };
  if (activeRuns >= 2) return { status: "busy" as const };

  activeRuns += 1;
  let directory: string | undefined;
  try {
    directory = await mkdtemp(join(tmpdir(), "ai-trainer-python-"));
    const files = {
      "analysis.py": code,
      "context.xml": contextXml,
      "tool-results.json": serializedResults,
    };
    for (const [name, data] of Object.entries(files))
      await writeFile(join(directory, name), data, { mode: 0o600 });
    signal.throwIfAborted();
    const workspace = process.cwd();
    const runtime = join(workspace, ".coach-python");
    const { stdout } = await executeFile(join(runtime, "venv", "bin", "python"), [
      "-I", "-B", join(workspace, "backend", "ai", "python-sandbox.py"), join(runtime, "cpython"), directory,
    ], {
      env: { NODE_ENV: "development" }, signal, timeout: 10_000, killSignal: "SIGKILL", maxBuffer: 64 * 1024,
    });
    return resultSchema.parse(JSON.parse(stdout));
  } catch (error) {
    signal.throwIfAborted();
    if (typeof error === "object" && error !== null && "killed" in error && error.killed === true) {
      console.warn("chat_python_sandbox_execution_limited");
      return { status: "execution_limit" as const };
    }
    console.warn("chat_python_sandbox_failed", { type: error instanceof Error ? error.name : "UnknownError" });
    return { status: "unavailable" as const };
  } finally {
    try {
      if (directory) await rm(directory, { recursive: true, force: true });
    } finally {
      activeRuns -= 1;
    }
  }
}

export function createPythonSandboxTool(contextXml: string, signal: AbortSignal) {
  const toolResults = new Map<string, unknown[]>();
  let calls = 0;
  let running = false;
  return {
    record<T extends { status: string }>(name: string, result: T) {
      if (result.status === "ok" || result.status === "partial") {
        const results = toolResults.get(name) ?? [];
        if (results.length < 4 && !results.includes(result)) {
          results.push(result);
          toolResults.set(name, results);
        }
      }
      return result;
    },
    runPython: tool({
      description: "Domyślne narzędzie do obliczania nowych miar na danych treningowych; nie wymaga polecenia użycia Pythona. Policz powiązane miary w jednym skrypcie, używając /input/context.xml i /input/tool-results.json. Wypisz wyniki i pokrycie danych przez print(). Tylko biblioteka standardowa, bez sieci i zapisu plików.",
      inputSchema,
      execute: async ({ code }, { abortSignal }) => {
        if (running) return { status: "busy" as const };
        if (calls >= 3) return { status: "call_limit" as const };
        calls += 1;
        running = true;
        try {
          const runSignal = abortSignal ? AbortSignal.any([signal, abortSignal]) : signal;
          const startedAt = performance.now();
          const result = await runPythonSandbox(code, contextXml, Object.fromEntries(toolResults), runSignal);
          console.info("chat_python_sandbox_finished", {
            status: result.status,
            elapsedMs: Math.round(performance.now() - startedAt),
            ...(result.status === "script_error" ? { errorKind: scriptErrorKind(result.stderr) } : {}),
          });
          return result;
        } finally {
          running = false;
        }
      },
    }),
  };
}
