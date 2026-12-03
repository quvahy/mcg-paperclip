import { tUI } from "../../../i18n/ui-text";
import { Button } from "@/components/ui/button";
import { InlineBanner } from "@/components/InlineBanner";
import { ConnectionChoiceList } from "../ConnectionChoiceList";

/** Shared presentation for account reuse, including the requested external app. */
export function RemoteMcpAccountChoice({
  providerName,
  upstreamServiceName,
  connections,
  pendingId,
  error,
  onSelect,
  onCancel,
  onConnectNew,
}: {
  providerName: string;
  upstreamServiceName?: string;
  connections: { id: string; name: string }[];
  pendingId?: string | null;
  error?: string | null;
  onSelect: (id: string) => void;
  onCancel?: () => void;
  onConnectNew: () => void;
}) {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold">
          {upstreamServiceName
            ? tUI("Connect {{value0}} through {{value1}}", { value0: (upstreamServiceName), value1: (providerName) })
            : tUI("Connect {{value0}}", { value0: (providerName) })}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{tUI("Use an existing connection or connect a new account. Existing access stays unchanged.")}</p>
      </div>
      {upstreamServiceName && (
        <InlineBanner compact>
          {providerName}{tUI(" is an external service that handles the connection and requests to ")}{upstreamServiceName}{tUI(". Reusing this account does not yet verify app access; the agent will check it and guide any additional authorization.")}</InlineBanner>
      )}
      <ConnectionChoiceList
        choices={connections.map((connection) => ({
          ...connection,
          description: tUI("Provider account available"),
        }))}
        pendingId={pendingId}
        onSelect={onSelect}
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex items-center justify-between gap-3">
        <Button
          variant="ghost"
          disabled={Boolean(pendingId)}
          onClick={onCancel}
        >{tUI("Cancel")}</Button>
        <Button disabled={Boolean(pendingId)} onClick={onConnectNew}>{tUI("Connect new")}</Button>
      </div>
    </div>
  );
}
