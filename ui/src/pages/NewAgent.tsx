import { tUI } from "../i18n/ui-text";
import { useEffect } from "react";
import { useBreadcrumbs } from "../context/BreadcrumbContext";
import { NewAgentSetup } from "../components/new-agent/NewAgentSetup";

export function NewAgent() {
  const { setBreadcrumbs } = useBreadcrumbs();
  useEffect(() => {
    setBreadcrumbs([
      { label: tUI("Agents"), href: "/agents" },
      { label: tUI("New agent") },
    ]);
  }, [setBreadcrumbs]);
  return <NewAgentSetup />;
}
