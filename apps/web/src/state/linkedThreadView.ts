import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { SideThreadOpenIntent } from "@t3tools/client-runtime/side-thread";
import {
  type LinkedThreadOpen,
  resolveLinkedThreadOpen,
} from "@t3tools/client-runtime/linked-thread";
import type { EnvironmentId, ScopedThreadRef, ThreadId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";

import { buildThreadRouteParams } from "../threadRoutes";
import { useEnvironment } from "./environments";

/**
 * How a click opens a thread `panelRef` says is on another environment: in place when this client
 * is connected there. Without that connection it does not open.
 */
export function useLinkedThreadOpener(
  panelRef: ScopedThreadRef,
  thread:
    | {
        readonly environmentId: EnvironmentId;
        readonly threadId: ThreadId;
        readonly label: string;
      }
    | undefined,
): {
  readonly mode: Exclude<LinkedThreadOpen, "unavailable">;
  readonly open: (intent: SideThreadOpenIntent) => void;
} | null {
  const navigate = useNavigate();
  const own = useEnvironment(thread?.environmentId ?? null);
  if (thread === undefined) return null;
  const resolved = resolveLinkedThreadOpen({
    environmentId: thread.environmentId,
    viaEnvironmentId: panelRef.environmentId,
    own: own === null ? undefined : { connected: own.connection.phase === "connected" },
    linked: false,
  });
  if (resolved !== "direct") return null;
  return {
    mode: "direct",
    open: () =>
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(scopeThreadRef(thread.environmentId, thread.threadId)),
      }),
  };
}
