import { T, useGT, useMessages, Var } from "gt-react";
import { FileWarningIcon, GlobeXIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "~/components/ui/collapsible";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";

import { describePreviewError } from "./errorCodeMessages";

interface Props {
  url: string;
  code: number;
  description: string;
  onReload: () => void;
  move?: { readonly label: string; readonly onMove: () => void };
}

export function PreviewFileNotShown({
  url,
  fileName,
  downloadUrl,
  onOpen,
}: {
  url: string;
  fileName: string;
  downloadUrl: string | null;
  onOpen: () => void;
}) {
  const host = safeHost(url) ?? url;
  return (
    <div className="scrollbar-gutter-both relative flex h-full min-h-0 w-full overflow-y-auto bg-background">
      <Empty size="compact">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FileWarningIcon />
          </EmptyMedia>
          <EmptyTitle>
            <T>This file can&rsquo;t be shown here</T>
          </EmptyTitle>
          <EmptyDescription>
            <T>
              <span className="font-medium text-foreground">
                <Var>{fileName}</Var>
              </span>{" "}
              from <Var>{host}</Var> was downloaded instead.
            </T>
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <div className="flex w-full items-center justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onOpen}>
              <T>Open in browser</T>
            </Button>
            {downloadUrl ? (
              <Button type="button" size="sm" render={<a href={downloadUrl} download={fileName} />}>
                <T context="verb">Download</T>
              </Button>
            ) : null}
          </div>
        </EmptyContent>
      </Empty>
    </div>
  );
}

export function PreviewUnreachable({ url, code, description, onReload, move }: Props) {
  const gt = useGT();
  const m = useMessages();
  const [showDetails, setShowDetails] = useState(false);
  const host = safeHost(url) ?? url;
  const friendly = describePreviewError(description, m);
  const errorLabel = description.length > 0 ? description : `ERR_${Math.abs(code) || "FAILED"}`;

  return (
    <div className="scrollbar-gutter-both relative flex h-full min-h-0 w-full overflow-y-auto bg-background">
      <Empty size="compact">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <GlobeXIcon />
          </EmptyMedia>
          <EmptyTitle className="break-words">
            <T>
              Can&rsquo;t reach <Var>{host}</Var>
            </T>
          </EmptyTitle>
          <EmptyDescription>{friendly}.</EmptyDescription>
          <p className="mt-2 text-xs tabular-nums text-muted-foreground">{errorLabel}</p>
        </EmptyHeader>
        <Collapsible open={showDetails} onOpenChange={setShowDetails} className="w-full max-w-sm">
          <CollapsiblePanel>
            <div className="mb-4 rounded-lg border border-border/50 bg-foreground/[0.03] p-3 text-left text-sm">
              <p className="mb-2 font-medium text-foreground">
                <T>Try:</T>
              </p>
              <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                <li>
                  <T>Checking your connection</T>
                </li>
                <li>
                  <T>Confirming the dev server is running</T>
                </li>
                {move ? (
                  <li>
                    <T>Opening it in the environment&rsquo;s browser, which reaches its network</T>
                  </li>
                ) : null}
                <li>
                  <T>Checking the proxy and the firewall</T>
                </li>
              </ul>
            </div>
          </CollapsiblePanel>
          <div className="flex items-center justify-end gap-2">
            <CollapsibleTrigger render={<Button type="button" variant="outline" size="sm" />}>
              {showDetails ? gt`Hide details` : gt`Details`}
            </CollapsibleTrigger>
            {move ? (
              <Button type="button" variant="outline" size="sm" onClick={move.onMove}>
                {move.label}
              </Button>
            ) : null}
            <Button type="button" size="sm" onClick={onReload}>
              <T>Reload</T>
            </Button>
          </div>
        </Collapsible>
      </Empty>
    </div>
  );
}

function safeHost(url: string): string | null {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}
