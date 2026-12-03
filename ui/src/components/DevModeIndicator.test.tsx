// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { DevModeIndicator } from "./DevModeIndicator";

describe("DevModeIndicator", () => {
  it.each([
    ["development", true, true],
    ["development", false, false],
    ["production", true, false],
    ["production", false, false],
  ] as const)("frontend %s, backend dev %s", (mode, backendDev, visible) => {
    vi.stubEnv("MODE", mode);
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      act(() => root.render(<DevModeIndicator backendDev={backendDev} />));
      expect(container.textContent.includes("DEV")).toBe(visible);
    } finally {
      act(() => root.unmount());
      vi.unstubAllEnvs();
    }
  });
});
