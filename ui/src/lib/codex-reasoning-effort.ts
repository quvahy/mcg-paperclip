import { tUI } from "../i18n/ui-text";
import {
  codexLocalReasoningEffortsForModel,
  type CodexLocalReasoningEffort,
} from "@paperclipai/adapter-codex-local";

const CODEX_REASONING_EFFORT_LABELS: Record<CodexLocalReasoningEffort, string> = {
  minimal: tUI("Minimal"),
  low: tUI("Low"),
  medium: tUI("Medium"),
  high: tUI("High"),
  xhigh: tUI("X-High"),
  max: tUI("Max"),
  ultra: tUI("Ultra"),
};

export function codexReasoningEffortOptions(
  model: string | null | undefined,
  defaultLabel = "Default",
) {
  return [
    { value: "", label: defaultLabel },
    ...codexLocalReasoningEffortsForModel(model).map((value) => ({
      value,
      label: CODEX_REASONING_EFFORT_LABELS[value],
    })),
  ];
}
