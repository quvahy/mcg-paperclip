import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  acpxBootstrapBlockedError,
  acpxSidecarErrorCode,
  enqueueAcpxSidecarInput,
  recordAcpxBootstrapFailure,
  recordAcpxSessionOpenError,
} from "./acpx-sidecar-input.js";

describe("ACPX session diagnostics", () => {
  const roots: string[] = [];
  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
  });

  async function diagnosticPath() {
    const root = await mkdtemp(join(tmpdir(), "paperclip-acpx-diagnostic-"));
    roots.push(root);
    vi.stubEnv("PAPERCLIP_HOME", root);
    vi.stubEnv("PAPERCLIP_INSTANCE_ID", "test-instance");
    const directory = join(root, "instances", "test-instance", "runtime", "paperclip-runner");
    await mkdir(directory, { recursive: true });
    return join(directory, "acpx-session-errors.ndjson");
  }

  it("retains the failure category and redacts credentials in a private append-only log", async () => {
    const file = await diagnosticPath();
    const cause = Object.assign(new Error("sk-ant-private-fixture"), {
      code: "ACPX_SESSION_ENSURE_FAILED", stderrSummary: "Bearer private-stderr",
    });
    const failure = new Error("Bearer private-message", { cause });
    recordAcpxSessionOpenError("session-1", failure);
    recordAcpxSessionOpenError("session-2", failure);
    const contents = await readFile(file, "utf8");
    const rows = contents.trim().split("\n").map(line => JSON.parse(line));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ sessionId: "session-1", code: "ACPX_SESSION_ENSURE_FAILED" });
    expect(contents).not.toMatch(/private-fixture|private-stderr|private-message/);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
  });

  it("does not follow a log symlink or prevent the original command error from being returned", async () => {
    const file = await diagnosticPath();
    const target = join(roots[0], "protected.txt");
    await writeFile(target, "unchanged");
    await symlink(target, file);
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    expect(() => recordAcpxSessionOpenError("session", new Error("original failure"))).not.toThrow();
    expect(await readFile(target, "utf8")).toBe("unchanged");
    expect(stderr).toHaveBeenCalledOnce();
  });
});

describe("ACPX sidecar input sequencing", () => {
  it("classifies a retired tool callback without copying provider text into its identity", () => {
    const error = Object.assign(new Error("private-token-canary"), { code: "ACPX_TOOL_CALL_STALE" });
    expect(acpxSidecarErrorCode(error)).toBe("ACPX_TOOL_CALL_STALE");
    error.code = "ACPX_TOOL_CALL_STALE_EXTRA";
    expect(acpxSidecarErrorCode(error)).toBe("acpx_sidecar_command_failed");
  });
  it("drains initialize, session.open, and suspend in input order", async () => {
    const events: string[] = [];
    let pending = Promise.resolve();
    for (const command of ["initialize", "session.open", "session.suspend"]) {
      pending = enqueueAcpxSidecarInput(
        pending,
        async () => {
          events.push(command);
        },
        () => events.push(`${command}:error`),
      );
    }
    const shutdown = pending.then(() => events.push("shutdown"));

    await shutdown;
    expect(events).toEqual([
      "initialize",
      "session.open",
      "session.suspend",
      "shutdown",
    ]);
  });

  it("keeps the queue live after operation and diagnostic failures", async () => {
    const events: string[] = [];
    const failed = enqueueAcpxSidecarInput(
      Promise.resolve(),
      async () => {
        events.push("failed");
        throw new Error("bad frame");
      },
      async () => {
        events.push("diagnostic");
        await Promise.resolve();
        throw new Error("diagnostic transport failed");
      },
    );
    const recovered = enqueueAcpxSidecarInput(
      failed,
      async () => {
        events.push("recovered");
      },
      () => events.push("unexpected"),
    );

    await recovered;
    expect(events).toEqual(["failed", "diagnostic", "recovered"]);
  });

  it("does not let an unbounded diagnostic block later input or shutdown", async () => {
    const events: string[] = [];
    const neverSettles = new Promise<void>(() => undefined);
    const failed = enqueueAcpxSidecarInput(
      Promise.resolve(),
      async () => {
        events.push("failed");
        throw new Error("bad frame");
      },
      () => {
        events.push("diagnostic");
        return neverSettles;
      },
    );
    const recovered = enqueueAcpxSidecarInput(
      failed,
      async () => {
        events.push("recovered");
      },
      () => events.push("unexpected"),
    );

    await expect(
      Promise.race([
        recovered.then(() => "drained"),
        new Promise<string>((resolve) => {
          setTimeout(() => resolve("blocked"), 50);
        }),
      ]),
    ).resolves.toBe("drained");
    expect(events).toEqual(["failed", "diagnostic", "recovered"]);
  });

  it("preserves the first bootstrap failure and blocks dependent commands", () => {
    const rootCause = new Error("agent initialize exited");
    const failure = recordAcpxBootstrapFailure(null, "session.open", rootCause);

    expect(failure).toBe(rootCause);
    expect(acpxBootstrapBlockedError(failure, "session.suspend")?.message).toBe(
      "ACPX provider bootstrap failed before session.suspend: agent initialize exited",
    );
    expect(
      recordAcpxBootstrapFailure(
        failure,
        "session.suspend",
        new Error("secondary"),
      ),
    ).toBe(rootCause);
  });

  it("does not make an ordinary command failure a sticky bootstrap error", () => {
    expect(
      recordAcpxBootstrapFailure(null, "turn.start", new Error("turn failed")),
    ).toBeNull();
    expect(acpxBootstrapBlockedError(null, "turn.start")).toBeNull();
  });

  it.each(["COPILOT_POLICY_VIOLATION", "COPILOT_DETACHED_WORK_UNSUPPORTED"])("preserves Copilot policy identity %s", code => {
    const error = Object.assign(new Error("safe fixed policy message"), { code });
    expect(acpxSidecarErrorCode(error)).toBe(code);
    expect(acpxSidecarErrorCode(new Error("wrapped", { cause: error }))).toBe(code);
  });

  it("preserves stable ACPX error identities without copying startup stderr", () => {
    const missingModule = Object.assign(new Error("provider exited"), {
      detailCode: "AGENT_STARTUP_FAILED",
      stderrSummary:
        "Error [ERR_MODULE_NOT_FOUND]: violet-circuit-4821 was not found",
      exitCode: 1,
    });
    const opaqueExit = Object.assign(new Error("provider exited"), {
      detailCode: "AGENT_STARTUP_FAILED",
      stderrSummary: "violet-circuit-4821",
      exitCode: 1,
    });
    const model = Object.assign(new Error("model rejected"), {
      code: "ACP_MODEL_UNSUPPORTED",
      detailCode: "AGENT_STARTUP_FAILED",
    });
    const genericStartup = Object.assign(new Error("provider exited"), {
      outputCode: "RUNTIME",
      detailCode: "AGENT_STARTUP_FAILED",
      stderrSummary: "Error [ERR_MODULE_NOT_FOUND]: package was not found",
      exitCode: 1,
    });
    const genericRuntime = Object.assign(new Error("provider rejected"), {
      outputCode: "RUNTIME",
    });
    const nestedHandshake = new AggregateError(
      [
        Object.assign(new Error("admission deadline"), {
          name: "AcpxSessionHandshakeTimeoutError",
        }),
      ],
      "runtime initialization cleanup failed",
    );
    const codedWrapper = Object.assign(new Error("opaque wrapper"), {
      code: "ERR_UNCLASSIFIED_WRAPPER",
      cause: missingModule,
    });

    expect(acpxSidecarErrorCode(missingModule)).toBe(
      "AGENT_STARTUP_FAILED.MODULE_NOT_FOUND",
    );
    expect(acpxSidecarErrorCode(opaqueExit)).toBe(
      "AGENT_STARTUP_FAILED.EXIT_NONZERO",
    );
    expect(acpxSidecarErrorCode(opaqueExit)).not.toContain(
      "violet-circuit-4821",
    );
    expect(acpxSidecarErrorCode(model)).toBe("ACP_MODEL_UNSUPPORTED");
    expect(acpxSidecarErrorCode(genericStartup)).toBe(
      "AGENT_STARTUP_FAILED.MODULE_NOT_FOUND",
    );
    expect(acpxSidecarErrorCode(genericRuntime)).toBe("RUNTIME");
    expect(acpxSidecarErrorCode(codedWrapper)).toBe(
      "AGENT_STARTUP_FAILED.MODULE_NOT_FOUND",
    );
    expect(acpxSidecarErrorCode(nestedHandshake)).toBe(
      "ACPX_SESSION_HANDSHAKE_TIMEOUT",
    );
  });
});

it("preserves a missing runtime package category across wrapped bootstrap errors", () => {
  const error = Object.assign(new Error("private resolver stack"), { code: "ACPX_RUNTIME_PACKAGE_MISSING" });
  expect(acpxSidecarErrorCode(new Error("bootstrap failed", { cause: error }))).toBe("ACPX_RUNTIME_PACKAGE_MISSING");
  expect(acpxSidecarErrorCode(acpxBootstrapBlockedError(error, "session.read")!)).toBe("ACPX_RUNTIME_PACKAGE_MISSING");
});
