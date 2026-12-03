// @vitest-environment jsdom
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { i18n } from "./index";
import { tEnum, tUI } from "./ui-text";
import { formatDate, formatNumber } from "../lib/utils";
import { ThemeProvider } from "../context/ThemeContext";
import { TaskChatThreadView } from "../components/task-chat/TaskChatThreadView";
import { TaskChatPlanView } from "../components/task-chat/TaskChatPlanView";
import { TASK_CHAT_STATES } from "../components/task-chat/task-chat-states";
import { buildScenario } from "../components/task-chat/task-chat-fixtures";
import { compactAdjacentErrors } from "../components/task-chat/adjacent-errors";
import type { TaskChatItem } from "../components/task-chat/task-chat-model";

beforeEach(async () => { await i18n.changeLanguage("ru"); });
afterEach(async () => { await i18n.changeLanguage("en"); document.body.innerHTML = ""; });

function render(node: React.ReactNode) {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  flushSync(() => root.render(<ThemeProvider>{node}</ThemeProvider>));
  return { host, close: () => flushSync(() => root.unmount()) };
}

describe("Russian interface boundaries", () => {
  it("localizes system enums without changing their values or custom content", () => {
    expect(tEnum("manager")).toBe("Менеджер");
    expect(tEnum("engineer")).toBe("Инженер");
    expect(tEnum("in_progress")).toBe("В работе");
    expect(tEnum("my_custom_status")).toBe("my_custom_status");
    expect(tEnum(3)).toBe(3);
  });
  it("uses Russian date and numeric presentation", () => {
    expect(formatNumber(1234.5)).toMatch(/1\s234,5/);
    expect(formatDate("2026-12-03T12:00:00Z")).toContain("дек");
  });
  it("keeps retry attribution and saved notice data independent of locale", () => {
    const items: TaskChatItem[] = [
      { id: "failure", kind: "marker", variant: "interrupted", label: "Run failed", runId: "run-1" },
      { id: "recovery", kind: "message", author: "system", text: "Paperclip retried continuation, but it still has no live execution path.", presentation: { kind: "system_notice", title: "No live execution path", tone: "danger", detailsDefaultOpen: false } },
    ];
    const result = compactAdjacentErrors(items);
    expect(result.items.map(item => item.id)).toEqual(["recovery"]);
    expect(result.retryMarkers.get("recovery")?.runId).toBe("run-1");
    expect(items[0]).toMatchObject({ label: "Run failed" });
  });
  it("keeps user messages verbatim", () => {
    const result = render(<TaskChatThreadView items={[{ id: "user", kind: "message", author: "human", text: "Settings", timestamp: "10:00" }]} scroll={false} />);
    expect(result.host.textContent).toContain("Settings");
    result.close();
  });
  it.each(TASK_CHAT_STATES)("renders the native chat state %s in Russian", id => {
    const scenario = buildScenario(id);
    const result = render(scenario.surface === "plan" && scenario.plan ? <TaskChatPlanView plan={scenario.plan} /> : <TaskChatThreadView items={scenario.items} scroll={false} />);
    expect(result.host.textContent?.length).toBeGreaterThan(0);
    if (id === "plan-todo") expect(result.host.textContent).toContain(tUI("Plan"));
    result.close();
  });
});
