import { describe, expect, it, vi } from "vite-plus/test";
import type { EnvironmentId, ProjectId, RuntimeMode } from "@t3tools/contracts";

const testState = vi.hoisted(() => {
  type ProjectFile = { readonly defaultThreadEnvMode?: "local" | "worktree" } | null;
  let completeProjectFileRead: (value: ProjectFile) => void = () => undefined;
  let projectFileRead = Promise.resolve<ProjectFile>(null);
  let draftSession = {
    environmentId: "environment-ssh",
    projectId: "project-remote",
    envMode: "local",
    worktreePath: null,
    branch: null as string | null,
    environmentSelection: undefined as "manual" | undefined,
  };
  let connectedEnvironmentIds = ["environment-primary", "environment-ssh"];
  let targetSettings = {
    defaultThreadEnvMode: "local" as "local" | "worktree" | null,
    newWorktreesStartFromOrigin: false,
    defaultModelSelection: null,
    defaultRuntimeMode: "full-access" as RuntimeMode,
  };
  let threadShells: ReadonlyArray<Record<string, unknown>> = [];
  let routeTarget: unknown = null;
  let runtimeModeSource: "environment" | "project" = "environment";
  let storedDraft: {
    readonly draftId: string;
    readonly environmentId: string;
    readonly promotedTo: null;
    readonly threadId: string;
  } | null = null;
  let openDraftRoute: { readonly kind: "draft"; readonly draftId: string } | null = null;
  let draftHasExplicitModelPick = false;
  const router = {
    state: {
      location: { href: "/" },
      matches: [{ params: {} }],
    },
    navigate: vi.fn(async (request: { readonly params: { readonly draftId: string } }) => {
      router.state.location.href = `/draft/${request.params.draftId}`;
    }),
    buildLocation: (request: { readonly params: { readonly draftId: string } }) => ({
      href: `/draft/${request.params.draftId}`,
    }),
  };
  const draftStore = {
    getComposerDraft: vi.fn((_draftId: string): Record<string, unknown> => ({})),
    getDraftSessionByLogicalProjectKey: vi.fn(() => storedDraft),
    getDraftSession: vi.fn(() =>
      openDraftRoute === null
        ? { ...draftSession, promotedTo: null, startFromOrigin: false }
        : {
            logicalProjectKey: "remote-project",
            promotedTo: null,
            threadId: "thread-open",
            createdAt: "2026-01-01T00:00:00.000Z",
            runtimeMode: "full-access",
            interactionMode: "default",
          },
    ),
    getDraftThread: vi.fn(() => null),
    applyStickyState: vi.fn(),
    setDraftThreadContext: vi.fn(),
    setLogicalProjectDraftThreadId: vi.fn(),
    setModelSelection: vi.fn(),
    setRuntimeMode: vi.fn(),
    setPrompt: vi.fn(),
  };

  return {
    completeProjectFileRead: (value: ProjectFile) => completeProjectFileRead(value),
    discoverBranch(branch: string) {
      draftSession = { ...draftSession, branch };
    },
    keepEarlierManualChoice() {
      draftSession = { ...draftSession, environmentSelection: "manual" };
    },
    pickBranch(branch: string) {
      draftSession = { ...draftSession, branch, environmentSelection: "manual" };
    },
    switchMachine() {
      draftSession = { ...draftSession, environmentId: "environment-primary" };
    },
    draftStore,
    get projectFileRead() {
      return projectFileRead;
    },
    get threadShells() {
      return threadShells;
    },
    get routeTarget() {
      return routeTarget;
    },
    get runtimeModeSource() {
      return runtimeModeSource;
    },
    configureProjectRuntimeMode(mode: RuntimeMode) {
      targetSettings = { ...targetSettings, defaultRuntimeMode: mode };
      runtimeModeSource = "project";
    },
    viewing(nextRouteTarget: unknown, nextThreadShells: ReadonlyArray<Record<string, unknown>>) {
      routeTarget = nextRouteTarget;
      threadShells = nextThreadShells;
    },
    get connectedEnvironmentIds() {
      return connectedEnvironmentIds;
    },
    disconnect(environmentId: string) {
      connectedEnvironmentIds = connectedEnvironmentIds.filter((id) => id !== environmentId);
    },
    get draftHasExplicitModelPick() {
      return draftHasExplicitModelPick;
    },
    pickModelInDraft() {
      draftHasExplicitModelPick = true;
    },
    get openDraftRoute() {
      return openDraftRoute;
    },
    openEmptyDraft(draftId: string) {
      openDraftRoute = { kind: "draft", draftId };
    },
    get targetSettings() {
      return targetSettings;
    },
    reset(
      nextStoredDraft: typeof storedDraft,
      workspaceDefaults = {
        envMode: "local" as "local" | "worktree" | null,
        startFromOrigin: false,
      },
    ) {
      storedDraft = nextStoredDraft;
      openDraftRoute = null;
      threadShells = [];
      routeTarget = null;
      runtimeModeSource = "environment";
      draftHasExplicitModelPick = false;
      draftSession = {
        environmentId: "environment-ssh",
        projectId: "project-remote",
        envMode: "local",
        worktreePath: null,
        branch: null,
        environmentSelection: undefined,
      };
      connectedEnvironmentIds = ["environment-primary", "environment-ssh"];
      targetSettings = {
        defaultThreadEnvMode: workspaceDefaults.envMode,
        newWorktreesStartFromOrigin: workspaceDefaults.startFromOrigin,
        defaultModelSelection: null,
        defaultRuntimeMode: "full-access",
      };
      router.state.location.href = "/";
      router.navigate.mockClear();
      draftStore.setDraftThreadContext.mockClear();
      draftStore.setLogicalProjectDraftThreadId.mockClear();
      draftStore.setModelSelection.mockClear();
      draftStore.setRuntimeMode.mockClear();
      draftStore.getComposerDraft.mockReset();
      draftStore.getComposerDraft.mockReturnValue({});
      draftStore.setPrompt.mockClear();
      draftStore.applyStickyState.mockClear();
      draftStore.setModelSelection.mockClear();
      projectFileRead = new Promise<ProjectFile>((resolve) => {
        completeProjectFileRead = resolve;
      });
    },
    router,
  };
});

const testServerConfigs = () =>
  new Map([
    [
      "environment-primary",
      {
        settings: {
          ...testState.targetSettings,
          newWorktreesStartFromOrigin: !testState.targetSettings.newWorktreesStartFromOrigin,
        },
      },
    ],
    ["environment-ssh", { settings: testState.targetSettings }],
  ]);

vi.mock("../rpc/atomRegistry", () => ({
  appAtomRegistry: {
    get: (atom: unknown) =>
      atom === "connected-environment-ids"
        ? testState.connectedEnvironmentIds
        : testServerConfigs(),
  },
}));

vi.mock("@effect/atom-react", () => ({
  useAtomValue: (atom: unknown) =>
    atom === "primary-settings"
      ? { newWorktreesStartFromOrigin: !testState.targetSettings.newWorktreesStartFromOrigin }
      : testServerConfigs(),
}));
vi.mock("@t3tools/client-runtime/environment", () => ({
  scopedProjectKey: (ref: { environmentId: string; projectId: string }) =>
    `${ref.environmentId}:${ref.projectId}`,
  scopeProjectRef: (environmentId: string, projectId: string) => ({ environmentId, projectId }),
  scopeThreadRef: (environmentId: string, threadId: string) => ({ environmentId, threadId }),
}));
vi.mock("@t3tools/contracts", () => ({
  DEFAULT_RUNTIME_MODE: "default",
  DEFAULT_SERVER_SETTINGS: {},
}));
vi.mock("@t3tools/shared/projectSettings", () => ({
  resolveProjectSettings: (
    settings: Record<string, unknown>,
    _projectId: unknown,
    _project: unknown,
    projectFile?: { defaultThreadEnvMode?: "local" | "worktree" } | null,
  ) => ({
    settings:
      projectFile === undefined
        ? settings
        : {
            ...settings,
            defaultThreadEnvMode:
              settings.defaultThreadEnvMode ?? projectFile?.defaultThreadEnvMode ?? "local",
          },
    sources: {
      defaultModelSelection: "environment",
      defaultThreadEnvMode: "environment",
      defaultRuntimeMode: testState.runtimeModeSource,
    },
    overrides: {},
  }),
  resolveNewThreadEnvMode: (input: {
    projectSettings: { settings: { defaultThreadEnvMode: "local" | "worktree" } };
  }) => input.projectSettings.settings.defaultThreadEnvMode,
}));
vi.mock("@tanstack/react-router", () => ({
  useParams: () => null,
  useRouter: () => testState.router,
}));
vi.mock("react-dom", () => ({ flushSync: (update: () => void) => update() }));
vi.mock("react", () => ({
  useCallback: <T>(callback: T) => callback,
  useMemo: <T>(factory: () => T) => factory(),
}));
vi.mock("../components/Sidebar.logic", () => ({
  orderItemsByPreferredIds: ({ items }: { items: unknown[] }) => items,
}));
vi.mock("../composerDraftStore", () => {
  const useComposerDraftStore = Object.assign(() => null, {
    getState: () => testState.draftStore,
  });
  return {
    composerDraftHasUserContent: () => false,
    markPromotedDraftThreadByRef: vi.fn(),
    useComposerDraftStore,
  };
});
vi.mock("../lib/chatThreadActions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/chatThreadActions")>()),
  hasExplicitComposerModelSelection: () => testState.draftHasExplicitModelPick,
}));
vi.mock("../providerInstances", () => ({ resolveDefaultProviderModelSelection: () => null }));
vi.mock("../lib/t3ProjectFileDefaults", () => ({
  readT3ProjectFile: () => testState.projectFileRead,
  peekT3ProjectFile: () => undefined,
}));
vi.mock("../lib/utils", () => ({
  newDraftId: () => "draft-delayed",
  newThreadId: () => "thread-delayed",
}));
vi.mock("@t3tools/client-runtime/state/project-grouping", () => ({
  deriveLogicalProjectKeyFromSettings: () => "remote-project",
  getProjectOrderKey: () => "remote-project",
  selectProjectGroupingSettings: () => ({}),
}));
vi.mock("../state/entities", () => {
  const project = {
    id: "project-remote",
    environmentId: "environment-ssh",
    workspaceRoot: "/remote/project",
    defaultThreadEnvMode: null,
    defaultModelSelection: null,
  };
  return {
    readProjects: () => [project],
    readThreadShell: (ref: { readonly threadId: string }) =>
      testState.threadShells.find((thread) => thread.id === ref.threadId) ?? null,
    readThreadShells: () => testState.threadShells,
    useProjects: () => [],
    useThread: () => null,
  };
});
vi.mock("../state/projects", () => ({ defaultProjectFallbackReadyAtom: () => true }));
vi.mock("../state/olderSettledShelf", () => ({ readUnloadedThreadCount: () => 0 }));
vi.mock("../state/presentation", () => ({
  environmentSummaries: { connectedEnvironmentIdsAtom: "connected-environment-ids" },
}));
vi.mock("../state/server", () => ({
  environmentServerConfigsAtom: {},
  primaryServerSettingsAtom: "primary-settings",
}));
vi.mock("../threadRoutes", () => ({
  resolveThreadRouteTarget: () => testState.routeTarget ?? testState.openDraftRoute,
}));
vi.mock("../uiStateStore", () => ({
  legacyProjectCwdPreferenceKey: () => "remote-project",
  useUiStateStore: () => [],
}));
vi.mock("./useSettings", () => ({ getClientSettings: () => ({}) }));

import { readPendingWorkspaceDefault } from "../lib/draftWorkspaceDefaults";
import { resolveDefaultProjectRef, useNewThreadHandler } from "./useHandleNewThread";

describe.each([
  ["new", null],
  [
    "reusable",
    {
      draftId: "draft-existing",
      environmentId: "environment-ssh",
      promotedTo: null,
      threadId: "thread-existing",
    },
  ],
])("useNewThreadHandler with a %s draft", (_, draft) => {
  it("opens the draft before the project file is read, then applies its workspace default", async () => {
    testState.reset(draft, { envMode: null, startFromOrigin: false });
    const opened = await useNewThreadHandler()({
      environmentId: "environment-ssh",
      projectId: "project-remote",
    } as never);

    expect(testState.router.navigate).toHaveBeenCalledOnce();
    expect(testState.draftStore.setLogicalProjectDraftThreadId).toHaveBeenCalledWith(
      "remote-project",
      expect.anything(),
      opened?.draftId,
      expect.objectContaining({ envMode: "local" }),
    );
    testState.draftStore.setDraftThreadContext.mockClear();

    testState.discoverBranch("main");
    const pendingDefault = readPendingWorkspaceDefault(opened!.draftId);
    expect(pendingDefault).not.toBeNull();
    testState.completeProjectFileRead({ defaultThreadEnvMode: "worktree" });
    await pendingDefault;

    expect(readPendingWorkspaceDefault(opened!.draftId)).toBeNull();

    expect(testState.draftStore.setDraftThreadContext).toHaveBeenCalledWith(opened?.draftId, {
      envMode: "worktree",
      startFromOrigin: false,
    });
  });

  it("seeds the draft with the target project's last-used settings, not its workspace", async () => {
    testState.reset(draft);
    const lastUsedSelection = {
      instanceId: "codex",
      model: "gpt-6.1-sol",
      options: [{ id: "reasoningEffort", value: "high" }],
    };
    testState.viewing(null, [
      {
        id: "thread-last-used",
        environmentId: "environment-ssh",
        projectId: "project-remote",
        modelSelection: lastUsedSelection,
        runtimeMode: "auto",
        interactionMode: "plan",
        branch: "feature/last-used",
        worktreePath: "/remote/project/.worktrees/last-used",
        updatedAt: "2026-10-21T10:00:00.000Z",
      },
    ]);
    const pendingOpen = useNewThreadHandler()({
      environmentId: "environment-ssh",
      projectId: "project-remote",
    } as never);
    testState.completeProjectFileRead(null);
    await pendingOpen;

    expect(testState.draftStore.setLogicalProjectDraftThreadId).toHaveBeenLastCalledWith(
      "remote-project",
      expect.anything(),
      expect.any(String),
      expect.objectContaining({
        runtimeMode: "auto",
        interactionMode: "plan",
        branch: null,
        worktreePath: null,
        envMode: "local",
      }),
    );
    expect(testState.draftStore.setModelSelection).toHaveBeenLastCalledWith(
      expect.any(String),
      lastUsedSelection,
      expect.anything(),
    );
  });

  it("does not carry the viewed thread's settings into a different project", async () => {
    testState.reset(draft);
    testState.viewing(
      {
        kind: "server",
        threadRef: { environmentId: "environment-primary", threadId: "thread-other-project" },
      },
      [
        {
          id: "thread-other-project",
          environmentId: "environment-primary",
          projectId: "project-other",
          modelSelection: { instanceId: "claudeAgent", model: "claude-opus-5-5", options: [] },
          runtimeMode: "approval-required",
          interactionMode: "plan",
          branch: null,
          worktreePath: null,
          updatedAt: "2026-10-21T10:00:00.000Z",
        },
      ],
    );
    const pendingOpen = useNewThreadHandler()({
      environmentId: "environment-ssh",
      projectId: "project-remote",
    } as never);
    testState.completeProjectFileRead(null);
    await pendingOpen;

    expect(testState.draftStore.setModelSelection).not.toHaveBeenCalled();
    expect(testState.draftStore.setLogicalProjectDraftThreadId).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ interactionMode: "plan" }),
    );
  });
  it("prefers the project's last user-used thread over the viewed one", async () => {
    testState.reset(draft);
    const sameProjectThread = {
      environmentId: "environment-ssh",
      projectId: "project-remote",
      interactionMode: "default",
      branch: null,
      worktreePath: null,
    };
    const userSelection = { instanceId: "codex", model: "gpt-6.1-sol", options: [] };
    const viewed = (threadId: string) => ({
      kind: "server",
      threadRef: { environmentId: "environment-ssh", threadId },
    });
    const threads = [
      {
        ...sameProjectThread,
        id: "thread-subagent",
        modelSelection: { instanceId: "codex", model: "gpt-6.1-mini", options: [] },
        runtimeMode: "full-access",
        lineage: { relationshipToParent: "subagent" },
        updatedAt: "2026-10-21T12:00:00.000Z",
        latestUserAuthoredMessageAt: null,
      },
      {
        ...sameProjectThread,
        id: "thread-older",
        modelSelection: { instanceId: "claudeAgent", model: "claude-opus-5-5", options: [] },
        runtimeMode: "approval-required",
        updatedAt: "2026-10-20T10:00:00.000Z",
        latestUserAuthoredMessageAt: "2026-10-20T10:00:00.000Z",
      },
      {
        ...sameProjectThread,
        id: "thread-user",
        modelSelection: userSelection,
        runtimeMode: "auto",
        updatedAt: "2026-10-21T10:00:00.000Z",
        latestUserAuthoredMessageAt: "2026-10-21T10:00:00.000Z",
      },
    ];

    for (const threadId of ["thread-subagent", "thread-older"]) {
      testState.reset(draft);
      testState.viewing(viewed(threadId), threads);
      const pendingOpen = useNewThreadHandler()({
        environmentId: "environment-ssh",
        projectId: "project-remote",
      } as never);
      testState.completeProjectFileRead(null);
      await pendingOpen;

      expect(testState.draftStore.setLogicalProjectDraftThreadId).toHaveBeenLastCalledWith(
        "remote-project",
        expect.anything(),
        expect.any(String),
        expect.objectContaining({ runtimeMode: "auto" }),
      );
      expect(testState.draftStore.setModelSelection).toHaveBeenLastCalledWith(
        expect.any(String),
        userSelection,
        expect.anything(),
      );
    }
  });
});

describe("useNewThreadHandler runtime mode precedence", () => {
  const lastUsedThread = {
    id: "thread-last-used",
    environmentId: "environment-ssh",
    projectId: "project-remote",
    modelSelection: { instanceId: "codex", model: "gpt-6.1-sol", options: [] },
    runtimeMode: "auto",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    updatedAt: "2026-10-21T10:00:00.000Z",
  };
  const openTarget = async () => {
    const pendingOpen = useNewThreadHandler()({
      environmentId: "environment-ssh",
      projectId: "project-remote",
    } as never);
    testState.completeProjectFileRead(null);
    await pendingOpen;
  };

  const reusableDraft = {
    draftId: "draft-existing",
    environmentId: "environment-ssh",
    promotedTo: null,
    threadId: "thread-existing",
  };
  // Composer state holds only modes the user picked; an inherited one written
  // there would outrank every later default.
  const lastSessionRuntimeMode = () => {
    expect(testState.draftStore.setRuntimeMode).not.toHaveBeenCalled();
    return testState.draftStore.setLogicalProjectDraftThreadId.mock.lastCall?.[3]?.runtimeMode;
  };

  it("lets a project-configured runtime mode win over the last used one", async () => {
    testState.reset(null);
    testState.configureProjectRuntimeMode("approval-required");
    testState.viewing(null, [lastUsedThread]);
    await openTarget();

    expect(lastSessionRuntimeMode()).toBe("approval-required");
  });

  // The composer shows the draft session's mode until the user picks one, so
  // reopening an untouched draft must refresh it rather than keep the mode it
  // inherited the first time.
  it.each([
    ["from elsewhere", null],
    ["while it is open", { kind: "draft", draftId: "draft-existing" }],
  ])("refreshes a reused draft's inherited runtime mode when opened %s", async (_, route) => {
    testState.reset(reusableDraft);
    testState.viewing(route, [lastUsedThread]);
    await openTarget();
    expect(lastSessionRuntimeMode()).toBe("auto");

    testState.reset(reusableDraft);
    testState.viewing(route, [
      lastUsedThread,
      {
        ...lastUsedThread,
        id: "thread-newer",
        runtimeMode: "approval-required",
        updatedAt: "2026-10-22T10:00:00.000Z",
      },
    ]);
    await openTarget();
    expect(lastSessionRuntimeMode()).toBe("approval-required");

    testState.reset(reusableDraft);
    testState.configureProjectRuntimeMode("full-access");
    testState.viewing(route, [lastUsedThread]);
    await openTarget();
    expect(lastSessionRuntimeMode()).toBe("full-access");
  });

  // The store keeps a session's interaction mode when none is passed, so a
  // reused draft must be told the default to drop a Plan it inherited.
  it("resets a reused draft's inherited Plan when the project has no history", async () => {
    testState.reset(reusableDraft);
    testState.viewing(null, []);
    await openTarget();

    expect(testState.draftStore.setLogicalProjectDraftThreadId.mock.lastCall?.[3]).toMatchObject({
      interactionMode: "default",
    });
  });

  it("leaves a runtime mode the user picked in a reused draft's composer alone", async () => {
    testState.reset(reusableDraft);
    testState.draftStore.getComposerDraft.mockReturnValue({ runtimeMode: "approval-required" });
    testState.viewing(null, [lastUsedThread]);
    await openTarget();

    expect(testState.draftStore.setRuntimeMode).not.toHaveBeenCalled();
  });
});

describe("useNewThreadHandler", () => {
  it("seeds the prompt into the empty draft that is already open", async () => {
    testState.reset(null);
    testState.openEmptyDraft("draft-open");

    const opened = await useNewThreadHandler()(
      { environmentId: "environment-ssh", projectId: "project-remote" } as never,
      { prompt: "Read the playbook. " },
    );

    expect(opened?.draftId).toBe("draft-open");
    expect(testState.draftStore.setPrompt).toHaveBeenCalledWith(
      "draft-open",
      "Read the playbook. ",
    );
  });
});

describe("default project selection", () => {
  it("prefers the last used project in its environment and falls back when unavailable", () => {
    const projects = [
      { id: "project", environmentId: "first", workspaceRoot: "/first" },
      { id: "project", environmentId: "last-used", workspaceRoot: "/last-used" },
    ].map((project) => ({
      ...project,
      id: project.id as ProjectId,
      environmentId: project.environmentId as EnvironmentId,
      title: project.environmentId,
      defaultModelSelection: null,
      scripts: [],
      createdAt: "2026-11-09T00:00:00.000Z",
      updatedAt: "2026-11-09T00:00:00.000Z",
    }));
    expect(resolveDefaultProjectRef(projects, [], "last-used:project")).toEqual({
      environmentId: "last-used",
      projectId: "project",
    });
    expect(
      resolveDefaultProjectRef(projects.slice(0, 1), [], "last-used:project", false),
    ).toBeNull();
    expect(resolveDefaultProjectRef(projects.slice(0, 1), [], "last-used:project")).toEqual({
      environmentId: "first",
      projectId: "project",
    });
    expect(
      resolveDefaultProjectRef(
        [projects[0]!, { ...projects[1]!, archivedAt: "2026-11-09T00:00:00.000Z" }],
        [],
        "last-used:project",
      ),
    ).toEqual({ environmentId: "first", projectId: "project" });
  });
});
