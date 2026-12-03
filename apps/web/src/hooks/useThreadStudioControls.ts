import type {
  EnvironmentId,
  OrchestrationV2StudioControls,
  ProjectId,
  RobloxStudioPlace,
  RobloxStudioSelectionSummary,
  RobloxStudioStatus,
  ThreadId,
} from "@t3tools/contracts";
import {
  applyStudioControlsChange,
  type StudioControlsChange,
} from "@t3tools/shared/studioControls";
import { AsyncResult } from "effect/reactivity";

import { type ComposerThreadTarget, useComposerDraftStore } from "../composerDraftStore";
import { useServerConfigs } from "../state/entities";
import { useEnvironmentQuerySelector } from "../state/query";
import { serverEnvironment } from "../state/server";
import { threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";

const studioServerId = "studio";

type McpStatusesResult = AsyncResult.AsyncResult<
  ReadonlyArray<{ readonly id: string; readonly state: string }>,
  unknown
>;
type StudioStatusResult = AsyncResult.AsyncResult<RobloxStudioStatus, unknown>;

const selectStudioServerEnabled = (result: McpStatusesResult) =>
  (AsyncResult.getOrElse(result, () => null) ?? []).some(
    (status) => status.id === studioServerId && status.state !== "disabled",
  );
const selectStudioPlaces = (result: StudioStatusResult) =>
  AsyncResult.getOrElse(result, () => null)?.bridge?.places;
const selectStudioSelections = (result: StudioStatusResult) =>
  AsyncResult.getOrElse(result, () => null)?.bridge?.selections;

function useStudioControlsSupported(environmentId: EnvironmentId | null): boolean {
  const configs = useServerConfigs();
  return (
    environmentId !== null &&
    configs.get(environmentId)?.environment.capabilities.threadStudioControls === true
  );
}

export function useStudioControlsApply(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId?: ThreadId | undefined;
  readonly projectId?: ProjectId | undefined;
  readonly enabled: boolean;
}): boolean {
  const supported = useStudioControlsSupported(input.environmentId);
  const scope =
    input.threadId !== undefined
      ? { threadId: input.threadId }
      : input.projectId !== undefined
        ? { projectId: input.projectId }
        : null;
  const studioServerEnabled = useEnvironmentQuerySelector(
    input.enabled && supported && scope !== null
      ? serverEnvironment.mcpStatuses({ environmentId: input.environmentId, input: scope })
      : null,
    selectStudioServerEnabled,
  );
  return input.enabled && supported && studioServerEnabled;
}

export function useStudioPlaces(
  environmentId: EnvironmentId,
  enabled: boolean,
): ReadonlyArray<RobloxStudioPlace> | undefined {
  return useEnvironmentQuerySelector(
    enabled ? serverEnvironment.robloxStudioStatus({ environmentId, input: {} }) : null,
    selectStudioPlaces,
  );
}

export function useStudioSelections(
  environmentId: EnvironmentId,
  enabled: boolean,
): ReadonlyArray<RobloxStudioSelectionSummary> | undefined {
  return useEnvironmentQuerySelector(
    enabled ? serverEnvironment.robloxStudioStatus({ environmentId, input: {} }) : null,
    selectStudioSelections,
  );
}

export function useThreadStudioControls(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly composerDraftTarget: ComposerThreadTarget;
  readonly isDraft: boolean;
  readonly serverControls: OrchestrationV2StudioControls | undefined;
}): {
  readonly controls: OrchestrationV2StudioControls | undefined;
  readonly change: (change: StudioControlsChange) => void;
} {
  const draftControls = useComposerDraftStore(
    (store) => store.getComposerDraft(input.composerDraftTarget)?.studioControls ?? null,
  );
  const setDraftControls = useComposerDraftStore((store) => store.setStudioControls);
  const setServerControls = useOrchestrationCommand(
    threadEnvironment.setStudioControls,
    "update Studio controls",
  );
  const controls = input.isDraft ? (draftControls ?? undefined) : input.serverControls;
  const change = (next: StudioControlsChange) => {
    if (input.isDraft) {
      setDraftControls(input.composerDraftTarget, applyStudioControlsChange(draftControls, next));
      return;
    }
    void setServerControls({
      environmentId: input.environmentId,
      input: { threadId: input.threadId, ...next },
    });
  };
  return { controls, change };
}
