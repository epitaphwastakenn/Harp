import { describe, expect, it } from "@effect/vitest";

import { pluginTarget } from "./pluginPanels.ts";
import {
  clientPoint,
  matchByTitle,
  matchByToggle,
  panelScale,
  type StudioWindow,
} from "./studioWindows.ts";

const window = (hwnd: number, overrides: Partial<StudioWindow> = {}): StudioWindow => ({
  hwnd: BigInt(hwnd),
  parent: 0n,
  pid: 10,
  className: "Qt5159QWindowIcon",
  text: "RobloxStudio",
  visible: true,
  x: 0,
  y: 0,
  width: 298,
  height: 575,
  ...overrides,
});

const panel = { width: 298, height: 575 };

describe("plugin panel windows", () => {
  it("finds the one window that appears when the panel opens", () => {
    const frame = window(1, { width: 302, height: 602 });
    const content = window(2);
    const docked = window(3, { width: 574, height: 283 });
    const closed = [{ ...frame, visible: false }, { ...content, visible: false }, docked];
    const opened = [frame, content, docked];
    expect(matchByToggle(closed, opened, panel)).toEqual({
      kind: "found",
      window: content,
      via: "toggle",
    });
  });

  it("does not pick a window that was already visible, even with the panel's size", () => {
    const twin = window(4);
    const content = window(2);
    expect(matchByToggle([twin, { ...content, visible: false }], [twin, content], panel)).toEqual({
      kind: "found",
      window: content,
      via: "toggle",
    });
    expect(matchByToggle([twin, content], [twin, content], panel)).toEqual({
      kind: "candidates",
      windows: [],
    });
  });

  it("reports every candidate when two new windows fit the panel", () => {
    const a = window(5);
    const b = window(6, { width: 447, height: 862 });
    expect(matchByToggle([], [a, b], panel)).toEqual({ kind: "candidates", windows: [a, b] });
  });

  it("matches a window by title only when exactly one fits in a single Studio", () => {
    const titled = window(7, { text: "Photobooth - Auto Capture" });
    expect(matchByTitle([titled, window(8)], "Photobooth - Auto Capture", panel)).toBe(titled);
    expect(
      matchByTitle([titled, { ...titled, hwnd: 9n }], "Photobooth - Auto Capture", panel),
    ).toBe(undefined);
    expect(matchByTitle([window(8)], "", panel)).toBe(undefined);
    expect(matchByTitle([titled, window(8, { pid: 11 })], "Photobooth - Auto Capture", panel)).toBe(
      undefined,
    );
  });

  it("derives the scale from the window width and maps panel points into it", () => {
    const scaled = window(10, { width: 447, height: 863 });
    expect(panelScale(scaled, panel)).toBe(1.5);
    expect(clientPoint(scaled, panel, [223, 555.5])).toEqual([335, 833]);
    expect(clientPoint(scaled, panel, [400, 10])).toBe(undefined);
    expect(panelScale(window(11, { width: 300, height: 601 }), panel)).toBe(undefined);
  });

  it("reads plugin targets", () => {
    expect(pluginTarget("plugin:Photobooth Auto Capture")).toBe("Photobooth Auto Capture");
    expect(pluginTarget("plugin: ")).toBe(undefined);
    expect(pluginTarget("client-1")).toBe(undefined);
  });
});
