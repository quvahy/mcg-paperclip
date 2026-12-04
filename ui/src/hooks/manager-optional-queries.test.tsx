// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useEmailThread } from "./useEmailThread";
import { useTaskBrowsers } from "./useTaskBrowsers";
import { useRunnerGoalControl } from "../components/task-chat/RunnerGoalWidget";
import { emailApi } from "@/api/email";
import { browserUseApi } from "@/api/browser-use";
import { issuesApi } from "@/api/issues";
const role = vi.hoisted(() => ({ manager: true }));
vi.mock("./useManagerRole", () => ({ useManagerRole: () => role.manager }));
vi.mock("@/api/email", () => ({ emailApi: { thread: vi.fn(async () => null) } }));
vi.mock("@/api/browser-use", () => ({ browserUseApi: { list: vi.fn(async () => []) } }));
vi.mock("@/api/issues", () => ({ issuesApi: { getRunnerGoal: vi.fn(async () => ({ goal: null })), actOnRunnerGoal: vi.fn() } }));
vi.mock("@/context/LiveUpdatesProvider", () => ({ useCompanyLiveEvent: vi.fn() }));
function Harness() {
  useEmailThread("company", "issue");
  useTaskBrowsers("issue", !role.manager);
  useRunnerGoalControl(role.manager ? null : "issue", "agent", !role.manager);
  return null;
}
afterEach(() => { vi.clearAllMocks(); });
describe("Manager optional query boundaries", () => {
  it.each([true, false])("keeps unavailable polling disabled only for Manager=%s", async manager => {
    role.manager = manager;
    const host = document.createElement("div");
    const root = createRoot(host);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => { root.render(<QueryClientProvider client={client}><Harness /></QueryClientProvider>); });
    if (manager) {
      expect(emailApi.thread).not.toHaveBeenCalled();
      expect(browserUseApi.list).not.toHaveBeenCalled();
      expect(issuesApi.getRunnerGoal).not.toHaveBeenCalled();
    } else {
      await vi.waitFor(() => expect(emailApi.thread).toHaveBeenCalled());
      expect(browserUseApi.list).toHaveBeenCalled();
      expect(issuesApi.getRunnerGoal).toHaveBeenCalled();
    }
    await act(async () => root.unmount());
    client.clear();
  });
});
