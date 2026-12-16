import assert from "node:assert/strict";
import { test } from "node:test";
import { simulateReadableStream, stepCountIs, streamText, tool } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";
import { createPythonSandboxTool, pythonSandboxEnabled, runPythonSandbox } from "./python-sandbox";

const runtimeTest = { skip: process.env.COACH_PYTHON_SANDBOX_TEST !== "1" };
const fixture = `<user_context><recent_activities>
<activity id="a"><telemetry>{"type":"Run","distance_m":5000}</telemetry></activity>
<activity id="b"><telemetry>{"type":"Run","distance_m":7500}</telemetry></activity>
<activity id="c"><telemetry>{"type":"Run"}</telemetry></activity>
</recent_activities></user_context>`;
const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 10, text: 10, reasoning: undefined },
};

test("ordinary training question can receive multiple verified metrics from one Python call", runtimeTest, async () => {
  const signal = AbortSignal.timeout(15_000);
  const sandbox = createPythonSandboxTool(fixture, signal);
  const code = `import json, statistics
import xml.etree.ElementTree as ET

root = ET.parse("/input/context.xml")
runs = [json.loads(node.text) for node in root.findall("./recent_activities/activity/telemetry")]
distances = [run["distance_m"] for run in runs if "distance_m" in run]
with open("/input/tool-results.json") as handle:
    data = json.load(handle)
hr = data["requestActivityDetails"][0]["telemetry"]["hr_stream"]["data"]
print(json.dumps({"total_m": sum(distances), "median_m": statistics.median(distances),
                  "runs_with_distance": len(distances), "runs_seen": len(runs),
                  "mean_hr": statistics.mean(x for x in hr if x is not None)}))`;
  const model = new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      const toolParts = prompt.flatMap((message) => message.role === "tool" ? message.content : []);
      const pythonResult = toolParts.find((part) => part.type === "tool-result" && part.toolName === "runPython");
      if (pythonResult?.type === "tool-result") {
        assert.equal(pythonResult.output.type, "json");
        const value = pythonResult.output.value;
        assert.deepEqual(value, {
          status: "ok",
          stdout: '{"total_m": 12500, "median_m": 6250.0, "runs_with_distance": 2, "runs_seen": 3, "mean_hr": 145}\n',
          stderr: "",
          truncated: false,
        });
        const metrics = JSON.parse(value.stdout);
        return { stream: simulateReadableStream({ chunks: [
          { type: "text-start", id: "answer" },
          { type: "text-delta", id: "answer", delta: `${metrics.total_m / 1000} km łącznie, mediana ${metrics.median_m / 1000} km (${metrics.runs_with_distance}/${metrics.runs_seen} biegów), średnie tętno ${metrics.mean_hr} bpm.` },
          { type: "text-end", id: "answer" },
          { type: "finish", usage, finishReason: { unified: "stop", raw: "stop" } },
        ] }) };
      }
      const gotDetails = toolParts.some((part) => part.type === "tool-result" && part.toolName === "requestActivityDetails");
      return { stream: simulateReadableStream({ chunks: [
        {
          type: "tool-call",
          toolCallId: gotDetails ? "compute" : "fetch",
          toolName: gotDetails ? "runPython" : "requestActivityDetails",
          input: JSON.stringify(gotDetails ? { code } : {}),
        },
        { type: "finish", usage, finishReason: { unified: "tool-calls", raw: "tool-calls" } },
      ] }) };
    },
  });
  const result = streamText({
    model,
    prompt: "Jaki był mój typowy dystans biegu, ile łącznie przebiegłem i jakie było średnie tętno w analizowanym biegu?",
    tools: {
      requestActivityDetails: tool({
        inputSchema: z.object({}),
        execute: () => sandbox.record("requestActivityDetails", {
          status: "partial",
          telemetry: { hr_stream: { data: [140, null, 150] } },
        }),
      }),
      runPython: sandbox.runPython,
    },
    abortSignal: signal,
    maxRetries: 0,
    stopWhen: stepCountIs(5),
  });
  assert.equal(await result.text, "12.5 km łącznie, mediana 6.25 km (2/3 biegów), średnie tętno 145 bpm.");
  assert.equal(model.doStreamCalls.length, 3);
});

test("Python cannot edit inputs or open sockets and truncates large output", runtimeTest, async () => {
  const result = await runPythonSandbox(`import os
import sys

assert dict(os.environ) == {"PYTHONHOME": "/python"}
try:
    os.close(os.open("/input/context.xml", os.O_WRONLY))
except OSError:
    pass
else:
    raise AssertionError("input file is writable")
try:
    import socket
    socket.socket().close()
except (ImportError, OSError):
    pass
else:
    raise AssertionError("socket is available")
print("x" * 7000)
print("y" * 3000, file=sys.stderr)
`, fixture, {}, AbortSignal.timeout(15_000));
  assert.deepEqual(result, {
    status: "ok",
    stdout: "x".repeat(6000),
    stderr: "y".repeat(2000),
    truncated: true,
  });
});

test("Python reports script failures without inventing output", runtimeTest, async () => {
  const result = await runPythonSandbox("print(", fixture, {}, AbortSignal.timeout(15_000));
  assert.equal(result.status, "script_error");
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /SyntaxError/);
});

test("sandbox logs an exception category without leaking the script or traceback", runtimeTest, async (t) => {
  const info = t.mock.method(console, "info", () => {});
  const signal = AbortSignal.timeout(15_000);
  const sandbox = createPythonSandboxTool(fixture, signal);
  const result = await sandbox.runPython.execute({ code: 'raise ValueError("private payload")' }, {
    abortSignal: signal, toolCallId: "failed-script", messages: [], context: {},
  });
  assert.ok("stderr" in result);
  assert.equal(result.status, "script_error");
  assert.match(result.stderr, /private payload/);
  assert.equal(info.mock.callCount(), 1);
  const [event, details] = info.mock.calls[0]!.arguments;
  assert.equal(event, "chat_python_sandbox_finished");
  assert.ok(details && typeof details === "object");
  assert.equal(typeof details.elapsedMs, "number");
  assert.deepEqual(details, {
    status: "script_error", elapsedMs: details.elapsedMs, errorKind: "ValueError",
  });
});

test("unbounded guest work terminates with the execution limit", runtimeTest, async () => {
  const result = await runPythonSandbox("while True: pass", fixture, {}, AbortSignal.timeout(15_000));
  assert.deepEqual(result, { status: "execution_limit", stdout: "", stderr: "", truncated: false });
});

test("cancelling the caller interrupts pending Python execution", runtimeTest, async () => {
  const abort = new AbortController();
  const reason = new Error("cancel test");
  const running = runPythonSandbox("while True: pass", fixture, {}, abort.signal);
  const timer = setTimeout(() => abort.abort(reason), 100);
  try {
    await assert.rejects(running, reason);
  } finally {
    clearTimeout(timer);
  }
});

test("Python is available by default once installed and can be disabled explicitly", runtimeTest, () => {
  const previous = process.env.COACH_PYTHON_SANDBOX;
  try {
    delete process.env.COACH_PYTHON_SANDBOX;
    assert.equal(pythonSandboxEnabled(), true);
    process.env.COACH_PYTHON_SANDBOX = "0";
    assert.equal(pythonSandboxEnabled(), false);
  } finally {
    if (previous === undefined) delete process.env.COACH_PYTHON_SANDBOX;
    else process.env.COACH_PYTHON_SANDBOX = previous;
  }
});
