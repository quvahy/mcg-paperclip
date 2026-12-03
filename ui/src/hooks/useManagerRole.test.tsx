import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { queryKeys } from "@/lib/queryKeys";
import { useManagerRole } from "./useManagerRole";

function Probe({ companyId }: { companyId?: string }) { return <span>{String(useManagerRole(companyId))}</span>; }
describe("cached Manager role", () => {
  it.each([
    ["manager", false, undefined, true], ["operator", false, undefined, false],
    ["manager", true, "a", false], ["manager", false, "a", true], ["manager", false, "b", false],
  ] as const)("observes %s (admin=%s, company=%s)", (role, admin, companyId, expected) => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.access.currentBoardAccess, { isInstanceAdmin: admin, memberships: [{ companyId: "a", membershipRole: role, status: "active" }] });
    expect(renderToStaticMarkup(<QueryClientProvider client={client}><Probe companyId={companyId} /></QueryClientProvider>)).toContain(String(expected));
    expect(client.isFetching()).toBe(0);
    client.clear();
  });
});
