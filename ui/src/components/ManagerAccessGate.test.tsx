import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ManagerAccessGate } from "./ManagerAccessGate";

const state = vi.hoisted(() => ({ role: "manager", pathname: "/MCG/tasks", admin: false, loading: false }));
vi.mock("@/lib/router", () => ({
  useLocation: () => ({ pathname: state.pathname }), useNavigate: () => vi.fn(),
  Outlet: () => <div>Full application</div>, Navigate: ({ to }: { to: string }) => <div>Redirect: {to}</div>,
}));
vi.mock("@/context/CompanyContext", () => ({ useCompany: () => ({ companies: [{ id: "company", name: "MCG", issuePrefix: "MCG" }], selectedCompanyId: "company", setSelectedCompanyId: vi.fn(), loading: false }) }));
vi.mock("@/context/LiveUpdatesProvider", () => ({ useCompanyLiveEvent: vi.fn() }));
vi.mock("./IssueChatThread", () => ({ IssueChatThread: () => <div>Native chat</div> }));
vi.mock("./AnimatedPaperclipIcon", () => ({ PaperclipLoading: () => <div>Loading access</div> }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn(), clear: vi.fn() }),
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useQuery: ({ queryKey }: { queryKey: string[] }) => queryKey[0] === "access"
    ? { isPending: state.loading, data: { userId: "user", isInstanceAdmin: state.admin, memberships: [{ companyId: "company", membershipRole: state.role, status: "active" }] } }
    : { data: queryKey[0] === "issues" || queryKey[0] === "manager-participants" ? [] : undefined, isPending: false },
}));

describe("Manager application boundary", () => {
  beforeEach(() => { state.role = "manager"; state.pathname = "/MCG/tasks"; state.admin = false; state.loading = false; });
  it("shows company tasks and chat controls without administrative navigation", () => {
    const html = renderToStaticMarkup(<ManagerAccessGate />);
    expect(html).toContain("Новая задача");
    expect(html).toContain("Задачи компании");
    expect(html).not.toContain("Full application");
    expect(html).not.toContain("Настройки");
    expect(html).not.toContain("Промпты");
  });
  it.each(["/MCG/settings", "/MCG/agents/new", "/MCG/skills", "/settings", "/MCG/projects"])("redirects protected direct URL %s", pathname => {
    state.pathname = pathname;
    expect(renderToStaticMarkup(<ManagerAccessGate />)).toContain("Redirect: /MCG/tasks");
  });
  it.each(["owner", "admin", "operator", "viewer"])("preserves the native application for %s", role => {
    state.role = role;
    expect(renderToStaticMarkup(<ManagerAccessGate />)).toContain("Full application");
  });
  it("preserves native instance administrator authority", () => {
    state.admin = true;
    expect(renderToStaticMarkup(<ManagerAccessGate />)).toContain("Full application");
  });
  it("waits for verified role data before rendering the application", () => {
    state.loading = true;
    expect(renderToStaticMarkup(<ManagerAccessGate />)).toContain("Loading access");
  });
});
