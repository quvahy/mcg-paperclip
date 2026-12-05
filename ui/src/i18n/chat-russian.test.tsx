// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { i18n } from "./index";
import { tErrorUI, tSystemUI, tUI } from "./ui-text";
import { MemoryRouter } from "@/lib/router";
import { ThemeProvider } from "@/context/ThemeContext";
import { TaskChatProtocolActivityRow } from "../components/task-chat/TaskChatProtocolActivityRow";
import { TaskChatStatusPill } from "../components/task-chat/TaskChatStatusPill";
import { TaskChatToolCard } from "../components/task-chat/TaskChatToolCard";
import { toolActivityPresentation } from "../components/task-chat/tool-taxonomy";
import { formatActivityVerb } from "../lib/activity-format";
import { StatusBadge } from "../components/StatusBadge";
import type { TaskChatProviderActivityItem } from "../components/task-chat/task-chat-model";

let root: Root;
let host: HTMLDivElement;
beforeEach(async () => {
  await i18n.changeLanguage("ru");
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  await i18n.changeLanguage("en");
});
function render(node: React.ReactNode) {
  act(() => root.render(<MemoryRouter><ThemeProvider>{node}</ThemeProvider></MemoryRouter>));
}
const activity = (overrides: Partial<TaskChatProviderActivityItem> = {}): TaskChatProviderActivityItem => ({
  id: "read-1", kind: "protocol", surface: "provider_activity", family: "tool_execution",
  eventType: "tool.completed", status: "completed", title: "Tool execution", summary: "operation: read",
  details: [{ label: "Operation", value: "read", mono: true }], steps: [], links: [], children: [], ...overrides,
});

describe("Russian chat and dashboard copy", () => {
  it.each(["Running", "Running...", "Running…", " Running…"])("uses Works for every running label: %s", label => {
    expect(tUI(label)).toContain("Работает");
  });
  it("uses Working in Russian instead of English rotating filler and time units", () => {
    render(<TaskChatStatusPill item={{ id: "live", kind: "status", status: "running", label: "Running", startedAtMs: Date.now() - 1500 }} />);
    expect(host.textContent).toContain("Работает");
    expect(host.textContent).not.toMatch(/[a-z]/i);
  });

  it("localizes the screenshot tool row and its operation metadata", () => {
    render(<TaskChatProtocolActivityRow item={activity()} />);
    expect(host.textContent).toContain("Данные прочитаны");
    expect(host.textContent).toContain("операция: чтение");
    expect(host.textContent).not.toContain("Read data");
    expect(host.textContent).not.toContain("operation: read");
  });
  it("localizes provider failures without modifying the stored diagnostic", () => {
    const item = activity({ family: "provider_notice", status: "failed", summary: "New upstream diagnostic xyz", details: [] });
    render(<TaskChatProtocolActivityRow item={item} />);
    expect(host.textContent).toContain("Не удалось выполнить действие");
    expect(host.textContent).not.toContain("New upstream");
    expect(item.summary).toBe("New upstream diagnostic xyz");
  });
  it("keeps command text and output exactly as supplied", () => {
    render(<TaskChatToolCard item={{ id: "cmd", kind: "tool", name: "Ran a command", rawName: "exec_command", status: "failed", target: "printf 'hello'", detail: "Permission denied: unchanged command output" }} />);
    expect(host.textContent).toContain("Команда выполнена");
    expect(host.textContent).toContain("printf 'hello'");
    act(() => host.querySelector("button")!.click());
    expect(host.textContent).toContain("Permission denied: unchanged command output");
  });
  it.each(["read", "execute", "write", "search", "list", "fetch", "delete", "other"])("localizes canonical operation %s", operation => {
    expect(tSystemUI("operation: " + operation)).not.toMatch(/[a-z]/i);
  });
  it.each(["read", "exec_command", "task_get", "task_create", "tool_search", "unknown_custom_operation"])("localizes tool lifecycle and summary labels for %s", name => {
    const copy = toolActivityPresentation({ name });
    for (const value of [copy.runningLabel, copy.completedLabel, copy.failedLabel, copy.interruptedLabel, copy.summaryGroup.singular, copy.summaryGroup.plural]) {
      expect(value).toMatch(/[а-яё]/i);
      expect(value).not.toMatch(/[a-z]/i);
    }
    expect(copy.technicalName).toBe(name);
  });
  it.each(["Native session failed", "ACP agent reported a terminal service failure.", "Request timed out", "HTTP 429 rate limit", "Authentication required", "Permission denied", "Failed to fetch", "Item not found", "A previously unknown failure"])("localizes error prose: %s", message => {
    expect(tErrorUI(message)).toMatch(/[а-яё]/i);
    expect(tErrorUI(message)).not.toMatch(/[a-z]/i);
  });
  it("localizes failed-attempt previews and preserves the English contract", async () => {
    const copy = "Couldn’t finish this attempt. Your message is saved.";
    expect(tErrorUI(copy)).toBe("Не удалось завершить попытку. Ваше сообщение сохранено.");
    await i18n.changeLanguage("en");
    expect(tErrorUI(copy)).toBe(copy);
  });
  it("uses working terminology, Russian counters, timestamps and activity", () => {
    expect(tUI("Working: {{count}}", { count: 0 })).toBe("Работает: 0");
    expect(tUI("Finished {{time}}", { time: "15 мин. назад" })).toBe("Завершено 15 мин. назад");
    expect(tUI("{{count}} more active or recent runs", { count: 46 })).toBe("Ещё запусков: 46");
    expect(formatActivityVerb("instance.task_drain.started")).toBe("включил ожидание завершения задач");
    expect(formatActivityVerb("instance.task_drain.stopped")).toBe("отключил ожидание завершения задач");
    render(<StatusBadge status="done" />);
    expect(host.textContent).toBe("Выполнено");
  });
});
