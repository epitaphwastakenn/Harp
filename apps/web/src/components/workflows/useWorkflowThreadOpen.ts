import {
  type LinkedThreadOpen,
  resolveLinkedThreadOpen,
} from "@t3tools/client-runtime/linked-thread";
import type { EnvironmentId } from "@t3tools/contracts";

import { useConnectedEnvironmentIds, useEnvironment } from "../../state/environments";

/**
 * How this client opens an agent's thread on `environmentId` from a run on `viaEnvironmentId`:
 * through its own connection.
 */
export function useWorkflowThreadOpen(
  viaEnvironmentId: EnvironmentId,
  environmentId: EnvironmentId,
): { readonly open: LinkedThreadOpen; readonly label: string | null } {
  const own = useEnvironment(environmentId);
  const connected = useConnectedEnvironmentIds().includes(environmentId);
  const open = resolveLinkedThreadOpen({
    environmentId,
    viaEnvironmentId,
    own: own === null ? undefined : { connected },
    linked: false,
  });
  return { open, label: own?.label ?? null };
}
