import { ThreadId } from "@t3tools/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  markThreadUnread,
  markThreadVisited,
  parsePersistedState,
  PERSISTED_STATE_KEY,
  type PersistedUiState,
  persistState,
  reorderProjects,
  setLastOpenThreadRoute,
  setProjectPinned,
  setTimelineGalleryCollapsed,
  type UiState,
} from "./uiStateStore";

function makeUiState(overrides: Partial<UiState> = {}): UiState {
  return {
    projectExpandedById: {},
    projectOrder: [],
    pinnedProjectKeys: [],
    sidebarProjectScopeKeys: [],
    threadOrderByGroup: {},
    threadLastVisitedAtById: {},
    threadChangedFilesExpandedById: {},
    timelineExpandedTurnIdsByThread: {},
    timelineCollapsedGalleryRunIdsByThread: {},
    defaultAdvertisedEndpointKey: null,
    pullRequestMergeMethod: "merge",
    lastOpenThreadRoute: null,
    ...overrides,
  };
}

describe("uiStateStore pure functions", () => {
  it("stores server timestamps without moving visit state backwards", () => {
    const threadId = ThreadId.make("thread-1");
    const initialState = makeUiState();
    const visited = markThreadVisited(initialState, threadId, "2026-02-25T12:30:00.700Z");

    expect(visited.threadLastVisitedAtById[threadId]).toBe("2026-02-25T12:30:00.700Z");
    expect(markThreadVisited(visited, threadId, "2026-02-25T12:30:00.000Z")).toBe(visited);
    expect(markThreadVisited(visited, threadId, "not-a-date")).toBe(visited);
  });

  it("marks a completed thread unread using the server completion timestamp", () => {
    const threadId = ThreadId.make("thread-1");
    const initialState = makeUiState({
      threadLastVisitedAtById: {
        [threadId]: "2026-02-25T12:35:00.000Z",
      },
    });

    const next = markThreadUnread(initialState, threadId, "2026-02-25T12:30:00.000Z");

    expect(next.threadLastVisitedAtById[threadId]).toBe("2026-02-25T12:29:59.999Z");
    expect(markThreadUnread(next, threadId, null)).toBe(next);
  });

  it("moves grouped project members together", () => {
    const keyALocal = "env-local:proj-a";
    const keyARemote = "env-remote:proj-a";
    const keyB = "env-local:proj-b";
    const keyC = "env-local:proj-c";
    const currentOrder = [keyALocal, keyARemote, keyB, keyC];

    const next = reorderProjects(makeUiState(), currentOrder, [keyALocal, keyARemote], [keyC]);

    expect(next.projectOrder).toEqual([keyB, keyC, keyALocal, keyARemote]);
  });
});

describe("parsePersistedState", () => {
  it("hydrates raw UI-owned state without server entities", () => {
    const parsed = parsePersistedState({
      projectExpandedById: {
        logical: false,
        invalid: "no" as unknown as boolean,
      },
      projectOrder: ["physical-b", "", "physical-a", "physical-b"],
      threadLastVisitedAtById: {
        "environment:thread-1": "2026-02-25T12:35:00.000Z",
        invalid: "not-a-date",
      },
      defaultAdvertisedEndpointKey: "desktop-core:lan:http",
    });

    expect(parsed).toEqual({
      projectExpandedById: {
        logical: false,
      },
      projectOrder: ["physical-b", "physical-a"],
      pinnedProjectKeys: [],
      threadOrderByGroup: {},
      threadLastVisitedAtById: {
        "environment:thread-1": "2026-02-25T12:35:00.000Z",
      },
      threadChangedFilesExpandedById: {},
      timelineExpandedTurnIdsByThread: {},
      timelineCollapsedGalleryRunIdsByThread: {},
      lastOpenThreadRoute: null,
      defaultAdvertisedEndpointKey: "desktop-core:lan:http",
      sidebarProjectScopeKeys: [],
      pullRequestMergeMethod: "merge",
    });
  });

  it("collapses and restores a thread's screenshot galleries per run", () => {
    const initialState = makeUiState();
    const collapsed = setTimelineGalleryCollapsed(initialState, "thread-1", "run-1", true);

    expect(collapsed.timelineCollapsedGalleryRunIdsByThread).toEqual({ "thread-1": ["run-1"] });
    expect(setTimelineGalleryCollapsed(collapsed, "thread-1", "run-1", true)).toBe(collapsed);
    expect(setTimelineGalleryCollapsed(initialState, "thread-1", "run-1", false)).toBe(
      initialState,
    );
    expect(
      setTimelineGalleryCollapsed(collapsed, "thread-1", "run-1", false)
        .timelineCollapsedGalleryRunIdsByThread,
    ).toEqual({});
  });

  it("stores the last open thread route without rewriting equal values", () => {
    const initialState = makeUiState();
    const route = {
      kind: "server" as const,
      environmentId: "environment-local",
      threadId: "thread-1",
    };
    const next = setLastOpenThreadRoute(initialState, route);

    expect(next.lastOpenThreadRoute).toEqual(route);
    expect(setLastOpenThreadRoute(next, route)).toBe(next);
    expect(setLastOpenThreadRoute(next, { kind: "draft", draftId: "draft-1" })).toEqual({
      ...next,
      lastOpenThreadRoute: { kind: "draft", draftId: "draft-1" },
    });
  });
});

function createLocalStorageStub(): Storage {
  const store = new Map<string, string>();
  return {
    clear: () => {
      store.clear();
    },
    getItem: (key) => store.get(key) ?? null,
    key: (index) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
    removeItem: (key) => {
      store.delete(key);
    },
    setItem: (key, value) => {
      store.set(key, value);
    },
  };
}

describe("uiStateStore persistence", () => {
  let localStorageStub: Storage;

  beforeEach(() => {
    localStorageStub = createLocalStorageStub();
    vi.stubGlobal("window", { localStorage: localStorageStub });
    vi.stubGlobal("localStorage", localStorageStub);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("persists raw UI preferences including thread visit markers", () => {
    const state = makeUiState({
      projectExpandedById: {
        logical: false,
      },
      projectOrder: ["physical-b", "physical-a"],
      pinnedProjectKeys: ["logical-b"],
      threadOrderByGroup: {},
      timelineExpandedTurnIdsByThread: {
        "environment:thread-1": ["turn-1", "turn-2"],
      },
      timelineCollapsedGalleryRunIdsByThread: {
        "environment:thread-1": ["run-1"],
      },
      threadLastVisitedAtById: {
        "environment:thread-1": "2026-02-25T12:35:00.000Z",
      },
      defaultAdvertisedEndpointKey: "desktop-core:lan:http",
    });

    persistState(state);

    const persisted = JSON.parse(
      localStorageStub.getItem(PERSISTED_STATE_KEY) ?? "{}",
    ) as PersistedUiState;
    expect(persisted).toEqual({
      projectExpandedById: {
        logical: false,
      },
      projectOrder: ["physical-b", "physical-a"],
      pinnedProjectKeys: ["logical-b"],
      threadOrderByGroup: {},
      threadLastVisitedAtById: {
        "environment:thread-1": "2026-02-25T12:35:00.000Z",
      },
      timelineExpandedTurnIdsByThread: {
        "environment:thread-1": ["turn-1", "turn-2"],
      },
      timelineCollapsedGalleryRunIdsByThread: {
        "environment:thread-1": ["run-1"],
      },
      defaultAdvertisedEndpointKey: "desktop-core:lan:http",
      sidebarProjectScopeKeys: [],
      sidebarProjectScopeKey: null,
      threadChangedFilesExpansionVersion: 2,
      threadChangedFilesExpandedById: {},
      pullRequestMergeMethod: "merge",
      lastOpenThreadRoute: null,
    });
    expect(parsePersistedState(persisted)).toEqual({
      ...state,
    });
  });
});

describe("setProjectPinned", () => {
  it("pins projects in the order they were pinned and unpins without reordering", () => {
    const pinned = setProjectPinned(
      setProjectPinned(makeUiState(), "project-b", true),
      "project-a",
      true,
    );
    expect(pinned.pinnedProjectKeys).toEqual(["project-b", "project-a"]);
    expect(setProjectPinned(pinned, "project-b", true)).toBe(pinned);
    expect(setProjectPinned(pinned, "project-b", false).pinnedProjectKeys).toEqual(["project-a"]);
  });
});
