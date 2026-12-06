import { shouldPreserveAssistantLineBreaks } from "@t3tools/shared/assistantInsights";
import { type EnvironmentId, MessageId, type RunId, type TurnItemId } from "@t3tools/contracts";
import { canForkProjectedAssistantItem } from "@t3tools/client-runtime/state/thread-workflows";
import { agentWorkingDirectories } from "@t3tools/client-runtime/workspace-basename-lookup";
import { T, useGT, useMessages } from "gt-react";
import { memo, use, useState } from "react";
import { type ChatMessage, type TurnDiffSummary } from "../../types";
import ChatMarkdown from "../ChatMarkdown";
import { ChatMarkdownAssetImage } from "./ChatMarkdownMedia";
import { GitForkIcon, ReplyIcon, TriangleAlertIcon } from "lucide-react";
import { captureAssistantMessageOpening } from "~/lib/assistantTextSelection";
import { responseContextRecord } from "~/lib/composerContextRecords";
import { Alert, AlertAction, AlertDescription } from "../ui/alert";
import { Badge } from "../ui/badge";
import { Spinner } from "../ui/spinner";
import { useAssetUrlState } from "../../assets/assetUrls";
import {
  buildTurnImageTiles,
  type TurnImageTile as ImageTile,
} from "./modelViewer/modelPreviewVersions";
import { ModelCardBody } from "./modelViewer/ModelCardBody";
import { buildTurnImagesPreview, turnImageTileCounts } from "./turnImagesPreview";
import { Button } from "../ui/button";
import { DisclosureChevron } from "../ui/disclosure-chevron";
import { ProposedPlanCard } from "./ProposedPlanCard";
import { HtmlRenderFrame } from "./HtmlRenderFrame";
import { McpAppFrame } from "./McpAppFrame";
import { turnChanges } from "@t3tools/client-runtime/state/thread-repositories";
import { ChangedFilesCard } from "./ChangedFilesTree";
import { FileDiff } from "@pierre/diffs/react";
import { shouldRenderUnattributedDiffFallback } from "../../lib/checkpointAttribution";
import { useCheckpointDiff } from "../../lib/checkpointDiffState";
import {
  getRenderablePatch,
  resolveDiffThemeName,
  resolveFileDiffPath,
} from "../../lib/diffRendering";
import { useFileContextMenuHandler } from "../../fileContextMenu";
import {
  readResponseSubagents,
  useAssistantMessageText,
  useProject,
  useThreadShell,
} from "../../state/entities";
import { MessageCopyButton } from "./MessageCopyButton";
import { StudioEvidenceBadge } from "./StudioEvidenceBadge";
import { ResultsButton } from "./results/ResultsButton";
import { AssistantCitationSource } from "./AssistantCitationSource";
import { resolveAssistantMessageCopyState } from "./MessagesTimeline.logic";
import { cn } from "~/lib/utils";
import { useUiStateStore } from "~/uiStateStore";
import { readThreadTurnItems } from "../../state/entities";
import { useV2ItemSupport } from "../../state/v2ItemSupport";
import { TimelineRowCtx, TimelineRowActivityCtx, type TimelineRow } from "./timelineRowContext";
import {
  MESSAGE_HEADING_LEVEL,
  MessageAuthorHeading,
  TimelineRowTimestamp,
} from "./TimelineRowParts";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export function AssistantTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "message" }> }) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  // The timeline holds a streaming message's row while only its text grows.
  const liveText = useAssistantMessageText(
    row.message.streaming ? ctx.threadRef : null,
    row.projectedItem?.item.id,
  );
  const text = liveText ?? row.message.text;
  const messageText =
    !row.message.streaming && !row.suppressEmptyResponse && text.trim().length === 0
      ? gt`(empty response)`
      : text;

  return (
    <>
      <div className="relative min-w-0 px-1 py-0.5">
        <MessageAuthorHeading>Harp</MessageAuthorHeading>
        <div data-thread-find-text="true">
          <AssistantCitationSource
            messageId={row.message.id}
            {...(ctx.threadRef ? { threadRef: ctx.threadRef } : {})}
            itemKey={row.id}
            request={ctx.citationRequest}
            listRef={ctx.listRef}
          >
            <ChatMarkdown
              text={messageText}
              renderInsights
              previewMarkdownFences
              cwd={ctx.markdownCwd}
              agentDirectories={() =>
                ctx.threadRef && row.projectedItem
                  ? agentWorkingDirectories(readThreadTurnItems(ctx.threadRef), row.projectedItem)
                  : []
              }
              threadRef={ctx.threadRef ?? undefined}
              isStreaming={Boolean(row.message.streaming)}
              streamingId={row.message.id}
              lineBreaks={shouldPreserveAssistantLineBreaks(messageText)}
              skills={ctx.skills}
              headingLevelOffset={MESSAGE_HEADING_LEVEL}
              onUseArtifactTemplate={ctx.onUseArtifactTemplate}
              onRunShellCommand={ctx.onRunShellCommand}
              onImageExpand={ctx.onImageExpand}
            />
          </AssistantCitationSource>
        </div>
        {ctx.onOpenTurnDiff ? (
          <AssistantChangedFilesSection
            turnSummary={row.assistantTurnDiffSummary}
            routeThreadKey={ctx.routeThreadKey}
            resolvedTheme={ctx.resolvedTheme}
            onOpenTurnDiff={ctx.onOpenTurnDiff}
          />
        ) : null}
        {!row.showAssistantMeta && row.projectedItem?.item.status === "interrupted" ? (
          <div className="mt-1.5 flex">
            <AssistantStatusBadge status="interrupted" />
          </div>
        ) : null}
        {row.showAssistantMeta ? (
          <AssistantMessageMeta
            className="mt-1.5"
            projectedItem={row.projectedItem}
            message={row.message}
            showCopyButton={row.showAssistantCopyButton}
            copyStreaming={row.assistantCopyStreaming}
          />
        ) : null}
      </div>
    </>
  );
}

/** Text an agent sent with `send_to_user`, shown as its own words. */
export function SentMessageTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "sent-message" }>;
}) {
  const ctx = use(TimelineRowCtx);

  return (
    <div className="min-w-0 px-1 py-0.5">
      <MessageAuthorHeading>Harp</MessageAuthorHeading>
      {/* Sent messages have no message id; citations name their turn item instead. */}
      <AssistantCitationSource
        messageId={MessageId.make(row.id)}
        {...(ctx.threadRef ? { threadRef: ctx.threadRef } : {})}
        itemKey={row.id}
        request={ctx.citationRequest}
        listRef={ctx.listRef}
      >
        <ChatMarkdown
          text={row.text}
          previewMarkdownFences
          cwd={ctx.markdownCwd}
          threadRef={ctx.threadRef ?? undefined}
          lineBreaks={shouldPreserveAssistantLineBreaks(row.text)}
          skills={ctx.skills}
          headingLevelOffset={MESSAGE_HEADING_LEVEL}
          onUseArtifactTemplate={ctx.onUseArtifactTemplate}
          onRunShellCommand={ctx.onRunShellCommand}
          onImageExpand={ctx.onImageExpand}
        />
      </AssistantCitationSource>
    </div>
  );
}

function AssistantForkButton({
  projectedItem,
}: {
  readonly projectedItem: NonNullable<Extract<TimelineRow, { kind: "message" }>["projectedItem"]>;
}) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const [busy, setBusy] = useState(false);
  const support = useV2ItemSupport({
    environmentId: ctx.activeThreadEnvironmentId,
    sourceThreadId: projectedItem.sourceThreadId,
    sourceItemId: projectedItem.sourceItemId,
  });
  const canFork = canForkProjectedAssistantItem({
    projectedItem,
    capabilities: support.providerSession?.capabilities,
  });

  const onForkFromRun = ctx.onForkFromRun;
  if (!canFork || onForkFromRun === undefined || projectedItem.item.runId === null) return null;
  const runId = projectedItem.item.runId;

  return (
    <SharedTooltipTrigger
      render={
        <Button
          type="button"
          size="icon-xs"
          variant="ghost-muted"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void onForkFromRun({ sourceThreadId: projectedItem.sourceThreadId, runId }).finally(
              () => setBusy(false),
            );
          }}
          aria-label={gt`Fork from this response`}
        />
      }
      label={
        <>
          <T>Fork from this response</T>
        </>
      }
    >
      {busy ? <Spinner /> : <GitForkIcon />}
    </SharedTooltipTrigger>
  );
}

export function AssistantMetaTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "assistant-meta" }>;
}) {
  return (
    <div className="px-1">
      <AssistantMessageMeta
        className="mt-0.5"
        projectedItem={row.projectedItem}
        message={row.message}
        showCopyButton={row.showAssistantCopyButton}
        copyStreaming={row.assistantCopyStreaming}
        alwaysVisible
      />
    </div>
  );
}

function AssistantMessageMeta({
  className,
  projectedItem,
  message,
  showCopyButton,
  copyStreaming,
  alwaysVisible = false,
}: {
  className?: string;
  projectedItem?: Extract<TimelineRow, { kind: "message" }>["projectedItem"];
  message: ChatMessage;
  showCopyButton: boolean;
  copyStreaming: boolean;
  alwaysVisible?: boolean;
}) {
  const ctx = use(TimelineRowCtx);
  const m = useMessages();

  const { isWorking, latestRunId } = use(TimelineRowActivityCtx);

  const itemRunId = projectedItem?.item.runId ?? null;
  const evidenceRunId = isWorking && itemRunId === latestRunId ? null : itemRunId;
  const runFlags = evidenceRunId === null ? undefined : ctx.resultRunFlags?.get(evidenceRunId);

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div
        className={cn(
          "flex items-center gap-2 text-xs tabular-nums transition-opacity duration-200",
          alwaysVisible
            ? "opacity-100"
            : "opacity-0 pointer-coarse:opacity-100 focus-within:opacity-100 group-hover/assistant:opacity-100",
        )}
      >
        {projectedItem?.item.status === "failed" || projectedItem?.item.status === "interrupted" ? (
          <AssistantStatusBadge status={projectedItem.item.status} />
        ) : null}
        <AssistantCopyButton
          message={message}
          showCopyButton={showCopyButton}
          streaming={copyStreaming}
        />
        {projectedItem?.item.type === "assistant_message" ? (
          <AssistantForkButton projectedItem={projectedItem} />
        ) : null}
        {!message.streaming && projectedItem ? (
          <AssistantReplyButton message={message} itemId={projectedItem.sourceItemId} />
        ) : null}
        {!message.streaming && (
          <TimelineRowTimestamp
            createdAt={message.updatedAt}
            timestampFormat={ctx.timestampFormat}
            alwaysVisible
          />
        )}
      </div>
      {projectedItem !== undefined &&
      evidenceRunId !== null &&
      !message.streaming &&
      runFlags?.hasStudioTools === true ? (
        <StudioEvidenceBadge
          environmentId={ctx.activeThreadEnvironmentId}
          threadId={projectedItem.sourceThreadId}
          runId={evidenceRunId}
        />
      ) : null}
      {projectedItem !== undefined &&
      evidenceRunId !== null &&
      !message.streaming &&
      ctx.onOpenResults !== undefined &&
      ctx.threadRef !== null &&
      runFlags !== undefined ? (
        <ResultsButton
          environmentId={ctx.activeThreadEnvironmentId}
          threadRef={ctx.threadRef}
          runId={evidenceRunId}
          hasImages={runFlags.hasImages}
          hasStudioTools={runFlags.hasStudioTools}
          onOpen={ctx.onOpenResults}
        />
      ) : null}
    </div>
  );
}

function AssistantReplyButton({ message, itemId }: { message: ChatMessage; itemId: TurnItemId }) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const { threadRef, onReplyToResponse } = ctx;
  if (!threadRef || !onReplyToResponse || !message.text.trim()) return null;

  const reply = () => {
    // The meta row can sit below trailing tool rows, so the message may be virtualized away.
    const source = [
      ...document.querySelectorAll<HTMLElement>("[data-assistant-citation-source]"),
    ].find(
      (element) =>
        element.dataset.assistantCitationSource === message.id &&
        element.dataset.assistantCitationThread === threadRef.threadId &&
        element.dataset.assistantCitationEnvironment === threadRef.environmentId,
    );
    const opening = captureAssistantMessageOpening(source ?? null, message.text);
    if (!opening) return;
    onReplyToResponse(
      responseContextRecord({
        citation: { version: 1, ...threadRef, messageId: message.id, ...opening },
        itemId,
        subagents: readResponseSubagents(threadRef, itemId),
      }),
    );
  };

  return (
    <SharedTooltipTrigger
      render={
        <Button
          type="button"
          size="xs"
          variant="ghost-muted"
          onClick={reply}
          aria-label={gt`Reply to this response`}
        />
      }
      label={
        <>
          <T>Reply to this response</T>
        </>
      }
    >
      <ReplyIcon className="size-3" />
    </SharedTooltipTrigger>
  );
}

function AssistantStatusBadge({ status }: { status: string }) {
  return status === "failed" ? (
    <Badge variant="error" size="sm">
      Failed
    </Badge>
  ) : status === "interrupted" ? (
    <Badge variant="warning" size="sm">
      Interrupted
    </Badge>
  ) : (
    <Badge variant="outline" size="sm">
      {status}
    </Badge>
  );
}

function AssistantCopyButton({
  message,
  showCopyButton,
  streaming,
}: {
  message: ChatMessage;
  showCopyButton: boolean;
  streaming: boolean;
}) {
  const assistantCopyState = resolveAssistantMessageCopyState({
    text: message.text ?? null,
    showCopyButton,
    streaming,
  });

  if (!assistantCopyState.visible) {
    return null;
  }

  return <MessageCopyButton text={assistantCopyState.text ?? ""} variant="ghost" />;
}

export function ProposedPlanTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "proposed-plan" }>;
}) {
  const ctx = use(TimelineRowCtx);

  return (
    <div className="min-w-0 px-1 py-0.5">
      <ProposedPlanCard
        planMarkdown={row.proposedPlan.planMarkdown}
        environmentId={ctx.activeThreadEnvironmentId}
        threadRef={ctx.threadRef ?? undefined}
        cwd={ctx.markdownCwd}
        workspaceRoot={ctx.workspaceRoot}
        findActive={ctx.findActive}
        citationSource={{
          messageId: MessageId.make(row.id),
          ...(ctx.threadRef ? { threadRef: ctx.threadRef } : {}),
          itemKey: row.id,
          request: ctx.citationRequest,
          listRef: ctx.listRef,
        }}
      />
    </div>
  );
}

/**
 * Screenshots an agent's tool took (Studio captures, browser shots), shown in the conversation
 * itself so the user follows what the agent sees without opening the work log.
 */
export function ToolImagesTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "tool-images" }>;
}) {
  const ctx = use(TimelineRowCtx);
  const tiles = buildTurnImageTiles(row.images, row.models);
  return (
    <div className="flex min-w-0 flex-wrap gap-2 px-1">
      {row.images.map((resource) => (
        <ChatMarkdownAssetImage
          key={`${resource.itemId}:${String(resource.index)}`}
          environmentId={ctx.activeThreadEnvironmentId}
          resource={resource}
          alt="Screenshot from the agent's tool"
          maxHeightRem={row.images.length === 1 ? 20 : 12}
          onImageExpand={ctx.onImageExpand}
        />
      ))}
      {tiles.map((tile) =>
        tile.resource === undefined ? (
          <TurnImageTile
            key={tile.itemId}
            environmentId={ctx.activeThreadEnvironmentId}
            tile={tile}
            label="Open 3D model"
            single={false}
            overflow={0}
            onOpen={() =>
              ctx.onImageExpand(buildTurnImagesPreview(ctx.activeThreadEnvironmentId, [tile], 0))
            }
          />
        ) : null,
      )}
    </div>
  );
}

export function TurnImagesTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "turn-images" }>;
}) {
  const ctx = use(TimelineRowCtx);
  const collapsed = useUiStateStore(
    (store) =>
      store.timelineCollapsedGalleryRunIdsByThread[ctx.routeThreadKey]?.includes(row.runId) ??
      false,
  );
  const setCollapsed = useUiStateStore((store) => store.setTimelineGalleryCollapsed);
  const tiles = buildTurnImageTiles(row.images, row.models);
  const { shown, hidden } = turnImageTileCounts(tiles.length);
  const openViewer = (index: number) =>
    ctx.onImageExpand(buildTurnImagesPreview(ctx.activeThreadEnvironmentId, tiles, index));

  return (
    <div className="min-w-0 px-1">
      <Button
        type="button"
        size="xs"
        variant="ghost-muted"
        aria-expanded={!collapsed}
        data-scroll-anchor-ignore
        onClick={() => setCollapsed(ctx.routeThreadKey, row.runId, !collapsed)}
      >
        <DisclosureChevron open={!collapsed} />
        {tiles.every((tile) => tile.resource === undefined) ? "3D models" : "Screenshots"}
        <span className="text-2xs tabular-nums">{tiles.length}</span>
      </Button>
      {collapsed ? null : (
        <div className="mt-1.5 flex flex-wrap gap-2">
          {tiles.slice(0, shown).map((tile, index) => (
            <TurnImageTile
              key={`${tile.itemId}:${String(tile.resource?.index ?? "model")}`}
              environmentId={ctx.activeThreadEnvironmentId}
              tile={tile}
              label={`Open ${tile.versions === undefined ? "screenshot" : "3D model"} ${index + 1} of ${tiles.length}`}
              single={tiles.length === 1}
              overflow={index === shown - 1 ? hidden : 0}
              onOpen={() => openViewer(index)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function TurnImageTile({
  environmentId,
  tile,
  label,
  single,
  overflow,
  onOpen,
}: {
  environmentId: EnvironmentId;
  tile: ImageTile;
  label: string;
  single: boolean;
  overflow: number;
  onOpen: () => void;
}) {
  const { resource, versions } = tile;
  const modelOnly = resource === undefined ? versions?.at(-1)?.preview : undefined;
  const assetUrl = useAssetUrlState(environmentId, resource ?? null);
  const [failed, setFailed] = useState(false);
  const unavailable = assetUrl._tag === "Failure" || failed;

  return (
    <button
      type="button"
      aria-label={label}
      onClick={onOpen}
      className={cn(
        "relative shrink-0 cursor-zoom-in overflow-hidden rounded-lg border border-border bg-muted transition-colors hover:border-brand/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
        modelOnly !== undefined ? "h-20 w-56 px-3" : single ? "h-44 w-72" : "h-20 w-32",
      )}
    >
      {modelOnly !== undefined ? (
        <ModelCardBody preview={modelOnly} />
      ) : unavailable ? (
        <span className="flex size-full items-center justify-center p-2 text-center text-xs text-muted-foreground">
          Image unavailable
        </span>
      ) : assetUrl._tag === "Success" ? (
        <img
          src={assetUrl.url}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          className="size-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : null}
      {versions !== undefined && modelOnly === undefined ? (
        <span className="absolute left-1 top-1 rounded bg-black/70 px-1 text-2xs font-semibold leading-4 text-white">
          3D
        </span>
      ) : null}
      {overflow > 0 ? (
        <span className="absolute inset-0 flex items-center justify-center bg-background/70 text-sm font-medium tabular-nums text-foreground">
          +{overflow}
        </span>
      ) : null}
    </button>
  );
}

export function HtmlRenderTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "html-render" }>;
}) {
  const ctx = use(TimelineRowCtx);
  const { onAppFullscreenChange } = ctx;
  const onFullscreenChange = (fullscreen: boolean) => onAppFullscreenChange(row.id, fullscreen);

  if (ctx.renderHtmlRender) {
    return <div className="min-w-0 px-1">{ctx.renderHtmlRender(row)}</div>;
  }
  return (
    <div className="html-preview-lane min-w-0 px-1">
      <HtmlRenderFrame
        key={row.htmlRender.attachmentId}
        environmentId={ctx.activeThreadEnvironmentId}
        htmlRender={row.htmlRender}
        threadRef={ctx.threadRef ?? undefined}
        onFullscreenChange={onFullscreenChange}
      />
    </div>
  );
}

export function McpAppTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "mcp-app" }> }) {
  const ctx = use(TimelineRowCtx);
  const { awaitingUser } = use(TimelineRowActivityCtx);

  return (
    <div className="min-w-0 px-1">
      <McpAppFrame
        key={row.mcpApp.attachmentId}
        environmentId={ctx.activeThreadEnvironmentId}
        threadId={row.sourceThreadId}
        conversationThreadId={ctx.threadRef?.threadId ?? row.sourceThreadId}
        itemId={row.itemId}
        revision={row.revision}
        app={row.mcpApp}
        onSendMessage={ctx.onSendAppMessage}
        awaitingUser={awaitingUser}
        onFullscreenChange={(fullscreen) => ctx.onAppFullscreenChange(row.id, fullscreen)}
      />
    </div>
  );
}

/** Subscribes directly to the UI state store for expand/collapse state,
 *  so toggling re-renders only this component — not the entire list. */
const AssistantChangedFilesSection = memo(function AssistantChangedFilesSection({
  turnSummary,
  routeThreadKey,
  resolvedTheme,
  onOpenTurnDiff,
}: {
  turnSummary: TurnDiffSummary | undefined;
  routeThreadKey: string;
  resolvedTheme: "light" | "dark";
  displayThreadKey?: string;
  onOpenTurnDiff: (runId: RunId, filePath?: string) => void;
}) {
  if (!turnSummary) return null;
  const checkpointFiles = turnSummary.files;
  if (shouldRenderUnattributedDiffFallback(turnSummary)) {
    return (
      <Alert variant="warning" className="mt-2">
        <TriangleAlertIcon />
        <AlertDescription>
          Changed files could not be attributed safely to this turn.
        </AlertDescription>
        <AlertAction>
          <Button size="xs" variant="ghost-muted" onClick={() => onOpenTurnDiff(turnSummary.runId)}>
            Open raw diff
          </Button>
        </AlertAction>
      </Alert>
    );
  }
  if (checkpointFiles.length === 0) return null;

  return (
    <AssistantChangedFilesSectionInner
      turnSummary={turnSummary}
      checkpointFiles={checkpointFiles}
      routeThreadKey={routeThreadKey}
      resolvedTheme={resolvedTheme}
      onOpenTurnDiff={onOpenTurnDiff}
    />
  );
});

function AssistantChangedFilesSectionInner({
  turnSummary,
  checkpointFiles,
  routeThreadKey,
  resolvedTheme,
  onOpenTurnDiff,
}: {
  turnSummary: TurnDiffSummary;
  checkpointFiles: TurnDiffSummary["files"];
  routeThreadKey: string;
  resolvedTheme: "light" | "dark";
  displayThreadKey?: string;
  onOpenTurnDiff: (runId: RunId, filePath?: string) => void;
}) {
  const ctx = use(TimelineRowCtx);
  const activity = use(TimelineRowActivityCtx);
  const persistedExpanded = useUiStateStore(
    (store) => store.threadChangedFilesExpandedById[routeThreadKey]?.[turnSummary.runId],
  );
  const setExpanded = useUiStateStore((store) => store.setThreadChangedFilesExpanded);
  const allDirectoriesExpanded = persistedExpanded ?? false;

  const thread = useThreadShell(ctx.threadRef);
  const activeProject = useProject(
    thread && thread.projectId
      ? { environmentId: thread.environmentId, projectId: thread.projectId }
      : null,
  );
  const onFileContextMenu = useFileContextMenuHandler(ctx.activeThreadEnvironmentId);

  const showInlineDiff = ctx.diffPresentation === "inline";
  const checkpointDiff = useCheckpointDiff(
    {
      environmentId: ctx.threadRef?.environmentId ?? null,
      threadId: ctx.threadRef?.threadId ?? null,
      fromTurnCount: Math.max(0, turnSummary.checkpointTurnCount - 1),
      toTurnCount: turnSummary.checkpointTurnCount,
      ignoreWhitespace: ctx.diffIgnoreWhitespace,
      cacheScope: `chat-turn:${turnSummary.runId}`,
    },
    { enabled: showInlineDiff },
  );
  const inlinePatch = getRenderablePatch(
    checkpointDiff.data?.diff,
    `chat-turn:${turnSummary.runId}`,
  );

  if (showInlineDiff) {
    return (
      <>
        {checkpointDiff.isPending ? (
          <p className="px-3 py-2 text-xs text-muted-foreground">Loading inline diff…</p>
        ) : null}
        {inlinePatch?.kind === "files" ? (
          <div className="mt-2 max-h-[32rem] space-y-2 overflow-auto rounded-xl border border-border bg-code p-1">
            {inlinePatch.files.map((fileDiff) => (
              <FileDiff
                key={resolveFileDiffPath(fileDiff)}
                fileDiff={fileDiff}
                options={{
                  collapsed: false,
                  diffStyle: "unified",
                  theme: resolveDiffThemeName(resolvedTheme),
                }}
              />
            ))}
          </div>
        ) : null}
        {inlinePatch?.kind === "raw" ? (
          <pre className="mt-2 max-h-80 overflow-auto rounded-xl bg-code p-3 text-xs text-code-foreground">
            {inlinePatch.text}
          </pre>
        ) : null}
      </>
    );
  }

  return (
    <ChangedFilesCard
      runId={turnSummary.runId}
      files={checkpointFiles}
      totals={turnChanges(turnSummary).totals}
      allDirectoriesExpanded={allDirectoriesExpanded}
      resolvedTheme={resolvedTheme}
      onToggleAllDirectories={() =>
        setExpanded(routeThreadKey, turnSummary.runId, !allDirectoriesExpanded)
      }
      onOpenTurnDiff={onOpenTurnDiff}
      onReviewTurnDiff={ctx.onReviewTurnDiff}
      reviewDisabled={activity.isWorking}
      onFileContextMenu={(filePath, event) =>
        onFileContextMenu(
          {
            environmentId: ctx.activeThreadEnvironmentId,
            filePath,
            workspaceRoot: ctx.workspaceRoot,
            repositoryRoot:
              thread?.worktreePath == null
                ? activeProject?.repositoryIdentity?.rootPath
                : undefined,
          },
          event,
        )
      }
    />
  );
}
