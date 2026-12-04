import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import {
  forgetPanelWindows,
  interactPluginPanel,
  openPluginPanel,
  type PluginPanelDeps,
} from "./pluginPanels.ts";
import { StudioEndpoints } from "./protocol.ts";
import type { StudioWindow, StudioWindowsApi } from "./studioWindows.ts";

const setup = (options: {
  readonly open: boolean;
  readonly allowed: boolean;
  readonly input?: Record<string, unknown>;
  readonly failReopen?: boolean;
  readonly noWindow?: boolean;
}) => {
  forgetPanelWindows();
  const state = { open: options.open, allowed: options.allowed, failReopen: options.failReopen };
  const calls: Array<{ readonly endpoint: string; readonly data: Record<string, unknown> }> = [];
  const posted: Array<readonly [bigint, number, number]> = [];
  const typed: Array<readonly [string, boolean]> = [];
  const decoy: StudioWindow = {
    hwnd: 1n,
    parent: 0n,
    pid: 7,
    className: "Qt5159QWindowIcon",
    text: "RobloxStudio",
    visible: true,
    x: 0,
    y: 0,
    width: 447,
    height: 863,
  };
  const content: StudioWindow = { ...decoy, hwnd: 2n, x: 100, y: 50 };
  const windows = () => [decoy, { ...content, visible: state.open && !options.noWindow }];
  const api: StudioWindowsApi = {
    snapshot: windows,
    describe: (hwnd) => windows().find((window) => window.hwnd === hwnd),
    isMinimized: () => false,
    windowAt: () => 0n,
    postClick: (hwnd, x, y) => {
      posted.push([hwnd, x, y]);
      return true;
    },
    postText: (_, text, enter) => {
      typed.push([text, enter]);
      return true;
    },
    cursor: () => ({ x: 0, y: 0 }),
    setCursor: () => true,
  };
  const describePanel = () => ({
    success: true,
    panel: "Photobooth Auto Capture",
    title: "Photobooth - Auto Capture",
    open: state.open,
    allowed: state.allowed,
    size: [298, 575],
  });
  const deps: PluginPanelDeps<string> = {
    place: "place-1",
    windows: () => api,
    sleep: () => Effect.void,
    ask: (endpoint, data) =>
      Effect.suspend(() => {
        calls.push({ endpoint, data });
        if (
          endpoint === StudioEndpoints.pluginPanelOpen &&
          data.open === true &&
          state.failReopen
        ) {
          state.failReopen = false;
          return Effect.fail("bridge timeout");
        }
        return Effect.sync(() => {
          if (endpoint === StudioEndpoints.pluginPanelOpen) {
            state.open = data.open === true;
            return describePanel();
          }
          if (endpoint === StudioEndpoints.pluginPanels) {
            return data.op === "probe"
              ? { success: true, events: ["MouseButton1Down", "Activated"] }
              : describePanel();
          }
          if (!state.allowed) {
            return { success: false, error: "plugin_panel_not_allowed", message: "Not allowed." };
          }
          return {
            success: true,
            action: "click",
            window_input: options.input ?? {
              kind: "click",
              point: [223, 555.5],
              panel_size: [298, 575],
            },
            probe: "token-1",
          };
        });
      }),
  };
  const toggles = () =>
    calls.filter((call) => call.endpoint === StudioEndpoints.pluginPanelOpen).length;
  return { deps, calls, posted, typed, toggles };
};

const click = { action: "click", selector: { text: "Capture" } };

describe("plugin panel input", () => {
  it.effect("passes the plugin's refusal through without touching the panel", () =>
    Effect.gen(function* () {
      const test = setup({ open: true, allowed: false });
      const result = yield* interactPluginPanel(test.deps, "Photobooth Auto Capture", click);
      expect(result.isError).toBe(true);
      expect(result.structuredContent?.error).toBe("plugin_panel_not_allowed");
      expect(test.toggles()).toBe(0);
      expect(test.posted).toEqual([]);
    }),
  );

  it.effect("finds the window when the agent opens the panel and clicks without reopening it", () =>
    Effect.gen(function* () {
      const test = setup({ open: false, allowed: true });
      yield* openPluginPanel(test.deps, "Photobooth Auto Capture", true);
      const result = yield* interactPluginPanel(test.deps, "Photobooth Auto Capture", click);
      expect(test.toggles()).toBe(1);
      expect(test.posted).toEqual([[2n, 335, 833]]);
      expect(result.structuredContent?.delivered).toBe(true);
      expect(result.structuredContent?.reset_warning).toBeUndefined();
    }),
  );

  it.effect("reopens a panel the user opened once, before acting, and says so", () =>
    Effect.gen(function* () {
      const test = setup({ open: true, allowed: true });
      const first = yield* interactPluginPanel(test.deps, "Photobooth Auto Capture", click);
      yield* interactPluginPanel(test.deps, "Photobooth Auto Capture", click);
      const order = test.calls.map((call) => call.endpoint);
      expect(order.indexOf(StudioEndpoints.pluginPanelOpen)).toBeLessThan(
        order.indexOf(StudioEndpoints.interactUi),
      );
      expect(test.toggles()).toBe(2);
      expect(first.structuredContent?.reset_warning).toBeTypeOf("string");
      expect(test.posted).toEqual([
        [2n, 335, 833],
        [2n, 335, 833],
      ]);
    }),
  );

  it.effect("sends Enter apart from the characters so Studio applies them first", () =>
    Effect.gen(function* () {
      const test = setup({
        open: false,
        allowed: true,
        input: {
          kind: "keys",
          text: "1920, 1080",
          enter: true,
          point: [223, 174],
          panel_size: [298, 575],
        },
      });
      yield* openPluginPanel(test.deps, "Photobooth Auto Capture", true);
      yield* interactPluginPanel(test.deps, "Photobooth Auto Capture", {
        action: "type",
        text: "1920, 1080",
      });
      expect(test.typed).toEqual([
        ["1920, 1080", false],
        ["", true],
      ]);
    }),
  );

  it.effect("reopens the panel when finding its window fails halfway", () =>
    Effect.gen(function* () {
      const test = setup({ open: true, allowed: true, failReopen: true });
      const exit = yield* Effect.exit(
        interactPluginPanel(test.deps, "Photobooth Auto Capture", click),
      );
      expect(exit._tag).toBe("Failure");
      const opens = test.calls
        .filter((call) => call.endpoint === StudioEndpoints.pluginPanelOpen)
        .map((call) => call.data.open);
      expect(opens).toEqual([false, true, true]);
    }),
  );

  it.effect("refuses a click before the plugin acts when the panel window is missing", () =>
    Effect.gen(function* () {
      const test = setup({ open: true, allowed: true, noWindow: true });
      const result = yield* interactPluginPanel(test.deps, "Photobooth Auto Capture", click);
      expect(result.structuredContent?.error).toBe("panel_window_not_found");
      expect(test.calls.some((call) => call.endpoint === StudioEndpoints.interactUi)).toBe(false);
      expect(test.posted).toEqual([]);
    }),
  );
});
