import * as NodeModule from "node:module";

export interface StudioWindow {
  readonly hwnd: bigint;
  readonly parent: bigint;
  readonly pid: number;
  readonly className: string;
  readonly text: string;
  readonly visible: boolean;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface PanelSize {
  readonly width: number;
  readonly height: number;
}

export interface StudioWindowsApi {
  readonly snapshot: () => ReadonlyArray<StudioWindow>;
  readonly describe: (hwnd: bigint) => StudioWindow | undefined;
  readonly isMinimized: (hwnd: bigint) => boolean;
  readonly windowAt: (x: number, y: number) => bigint;
  readonly postClick: (hwnd: bigint, x: number, y: number) => boolean;
  readonly postText: (hwnd: bigint, text: string, enter: boolean) => boolean;
  readonly cursor: () => { readonly x: number; readonly y: number };
  readonly setCursor: (x: number, y: number) => boolean;
}

const wmMouseMove = 0x0200;
const wmLButtonDown = 0x0201;
const wmLButtonUp = 0x0202;
const wmKeyDown = 0x0100;
const wmKeyUp = 0x0101;
const wmChar = 0x0102;
const mkLButton = 1n;
const vkReturn = 0x0d;
const gaRoot = 2;
const perMonitorAwareV2 = -4n;
const processQueryLimitedInformation = 0x1000;

const isQtWindow = (window: StudioWindow) => window.className.startsWith("Qt");

export const panelScale = (window: StudioWindow, panel: PanelSize): number | undefined => {
  if (panel.width <= 0 || panel.height <= 0 || window.width <= 0 || window.height <= 0) {
    return undefined;
  }
  const scale = window.width / panel.width;
  if (scale < 0.5 || scale > 4) return undefined;
  return Math.abs(window.height - panel.height * scale) <= 2 ? scale : undefined;
};

const fits = (window: StudioWindow, panel: PanelSize) =>
  window.visible && isQtWindow(window) && panelScale(window, panel) !== undefined;

export type PanelMatch =
  | { readonly kind: "found"; readonly window: StudioWindow; readonly via: "title" | "toggle" }
  | { readonly kind: "candidates"; readonly windows: ReadonlyArray<StudioWindow> };

export const matchByTitle = (
  windows: ReadonlyArray<StudioWindow>,
  title: string,
  panel: PanelSize,
): StudioWindow | undefined => {
  if (title.trim() === "" || new Set(windows.map((window) => window.pid)).size > 1)
    return undefined;
  const hits = windows.filter((window) => window.text === title && fits(window, panel));
  return hits.length === 1 ? hits[0] : undefined;
};

export const matchByToggle = (
  closed: ReadonlyArray<StudioWindow>,
  opened: ReadonlyArray<StudioWindow>,
  panel: PanelSize,
): PanelMatch => {
  const hiddenBefore = new Set(
    closed.filter((window) => window.visible).map((window) => window.hwnd),
  );
  const appeared = opened.filter((window) => !hiddenBefore.has(window.hwnd) && fits(window, panel));
  return appeared.length === 1
    ? { kind: "found", window: appeared[0]!, via: "toggle" }
    : { kind: "candidates", windows: appeared };
};

export const sizeCandidates = (windows: ReadonlyArray<StudioWindow>, panel: PanelSize) =>
  windows.filter((window) => fits(window, panel));

export const clientPoint = (
  window: StudioWindow,
  panel: PanelSize,
  point: readonly [number, number],
): readonly [number, number] | undefined => {
  const scale = panelScale(window, panel);
  if (scale === undefined) return undefined;
  const x = Math.round(point[0] * scale);
  const y = Math.round(point[1] * scale);
  return x >= 0 && y >= 0 && x < window.width && y < window.height ? [x, y] : undefined;
};

const lParam = (x: number, y: number) => BigInt(((y & 0xffff) << 16) | (x & 0xffff));

const requireForFfi = NodeModule.createRequire(import.meta.url);

export const loadStudioWindowsApi = (): StudioWindowsApi => {
  const { DataType, load, open } = requireForFfi("ffi-rs") as typeof import("ffi-rs");
  const user32 = "harp-studio-user32";
  const kernel32 = "harp-studio-kernel32";
  open({ library: user32, path: "user32.dll" });
  open({ library: kernel32, path: "kernel32.dll" });

  const handle = (funcName: string, values: ReadonlyArray<bigint>): bigint =>
    load({
      library: user32,
      funcName,
      retType: DataType.BigInt,
      paramsType: values.map(() => DataType.BigInt),
      paramsValue: [...values],
    }) as bigint;
  const flag = (funcName: string, hwnd: bigint): boolean =>
    load({
      library: user32,
      funcName,
      retType: DataType.Boolean,
      paramsType: [DataType.BigInt],
      paramsValue: [hwnd],
    });
  const text = (funcName: string, hwnd: bigint): string => {
    const buffer = Buffer.alloc(512);
    const length = load({
      library: user32,
      funcName,
      retType: DataType.I32,
      paramsType: [DataType.BigInt, DataType.U8Array, DataType.I32],
      paramsValue: [hwnd, buffer, buffer.byteLength / 2],
    });
    return length > 0 ? buffer.subarray(0, length * 2).toString("utf16le") : "";
  };
  const processOf = (hwnd: bigint): number => {
    const out = Buffer.alloc(4);
    load({
      library: user32,
      funcName: "GetWindowThreadProcessId",
      retType: DataType.U32,
      paramsType: [DataType.BigInt, DataType.U8Array],
      paramsValue: [hwnd, out],
    });
    return out.readUInt32LE(0);
  };
  const rectOf = (hwnd: bigint) => {
    const rect = Buffer.alloc(16);
    const ok = load({
      library: user32,
      funcName: "GetWindowRect",
      retType: DataType.Boolean,
      paramsType: [DataType.BigInt, DataType.U8Array],
      paramsValue: [hwnd, rect],
    });
    if (!ok) return { x: 0, y: 0, width: 0, height: 0 };
    const left = rect.readInt32LE(0);
    const top = rect.readInt32LE(4);
    return {
      x: left,
      y: top,
      width: rect.readInt32LE(8) - left,
      height: rect.readInt32LE(12) - top,
    };
  };
  const imageName = (pid: number): string => {
    const process = load({
      library: kernel32,
      funcName: "OpenProcess",
      retType: DataType.BigInt,
      paramsType: [DataType.U32, DataType.Boolean, DataType.U32],
      paramsValue: [processQueryLimitedInformation, false, pid],
    }) as bigint;
    if (process === 0n) return "";
    try {
      const buffer = Buffer.alloc(2 * 1024);
      const size = Buffer.alloc(4);
      size.writeUInt32LE(buffer.byteLength / 2, 0);
      const ok = load({
        library: kernel32,
        funcName: "QueryFullProcessImageNameW",
        retType: DataType.Boolean,
        paramsType: [DataType.BigInt, DataType.U32, DataType.U8Array, DataType.U8Array],
        paramsValue: [process, 0, buffer, size],
      });
      return ok ? buffer.subarray(0, size.readUInt32LE(0) * 2).toString("utf16le") : "";
    } finally {
      load({
        library: kernel32,
        funcName: "CloseHandle",
        retType: DataType.Boolean,
        paramsType: [DataType.BigInt],
        paramsValue: [process],
      });
    }
  };
  const awareContext = (context: bigint): bigint =>
    load({
      library: user32,
      funcName: "SetThreadDpiAwarenessContext",
      retType: DataType.BigInt,
      paramsType: [DataType.BigInt],
      paramsValue: [context],
    }) as bigint;
  const physical = <A>(run: () => A): A => {
    const previous = awareContext(perMonitorAwareV2);
    try {
      return run();
    } finally {
      if (previous !== 0n) awareContext(previous);
    }
  };
  const describeRaw = (hwnd: bigint, pid: number): StudioWindow => ({
    hwnd,
    parent: handle("GetParent", [hwnd]),
    pid,
    className: text("GetClassNameW", hwnd),
    text: text("GetWindowTextW", hwnd),
    visible: flag("IsWindowVisible", hwnd),
    ...rectOf(hwnd),
  });
  const post = (hwnd: bigint, message: number, wParam: bigint, l: bigint): boolean =>
    load({
      library: user32,
      funcName: "PostMessageW",
      retType: DataType.Boolean,
      paramsType: [DataType.BigInt, DataType.U32, DataType.BigInt, DataType.BigInt],
      paramsValue: [hwnd, message, wParam, l],
    });
  const studioProcess = new Map<number, boolean>();
  const isStudio = (pid: number) => {
    let known = studioProcess.get(pid);
    if (known === undefined) {
      const exe = imageName(pid).split(/[\\/]/u).pop()?.toLowerCase() ?? "";
      known = exe.startsWith("robloxstudio");
      studioProcess.set(pid, known);
    }
    return known;
  };

  return {
    snapshot: () =>
      physical(() => {
        const windows: StudioWindow[] = [];
        const walk = (parent: bigint, pid: number) => {
          let child = handle("FindWindowExW", [parent, 0n, 0n, 0n]);
          while (child !== 0n) {
            windows.push(describeRaw(child, pid));
            walk(child, pid);
            child = handle("FindWindowExW", [parent, child, 0n, 0n]);
          }
        };
        let top = handle("FindWindowExW", [0n, 0n, 0n, 0n]);
        while (top !== 0n) {
          const pid = processOf(top);
          if (pid !== 0 && isStudio(pid)) {
            windows.push(describeRaw(top, pid));
            walk(top, pid);
          }
          top = handle("FindWindowExW", [0n, top, 0n, 0n]);
        }
        return windows;
      }),
    describe: (hwnd) =>
      physical(() => {
        if (!flag("IsWindow", hwnd)) return undefined;
        const pid = processOf(hwnd);
        return isStudio(pid) ? describeRaw(hwnd, pid) : undefined;
      }),
    isMinimized: (hwnd) => {
      const root = load({
        library: user32,
        funcName: "GetAncestor",
        retType: DataType.BigInt,
        paramsType: [DataType.BigInt, DataType.U32],
        paramsValue: [hwnd, gaRoot],
      }) as bigint;
      return flag("IsIconic", root === 0n ? hwnd : root);
    },
    windowAt: (x, y) =>
      physical(() => handle("WindowFromPoint", [(BigInt(y) << 32n) | BigInt(x >>> 0)])),
    postClick: (hwnd, x, y) => {
      const at = lParam(x, y);
      return (
        post(hwnd, wmMouseMove, 0n, at) &&
        post(hwnd, wmLButtonDown, mkLButton, at) &&
        post(hwnd, wmLButtonUp, 0n, at)
      );
    },
    postText: (hwnd, value, enter) => {
      for (let index = 0; index < value.length; index++) {
        if (!post(hwnd, wmChar, BigInt(value.charCodeAt(index)), 1n)) return false;
      }
      if (!enter) return true;
      return (
        post(hwnd, wmKeyDown, BigInt(vkReturn), 0x001c0001n) &&
        post(hwnd, wmChar, BigInt(vkReturn), 0x001c0001n) &&
        post(hwnd, wmKeyUp, BigInt(vkReturn), 0xc01c0001n)
      );
    },
    cursor: () =>
      physical(() => {
        const point = Buffer.alloc(8);
        load({
          library: user32,
          funcName: "GetCursorPos",
          retType: DataType.Boolean,
          paramsType: [DataType.U8Array],
          paramsValue: [point],
        });
        return { x: point.readInt32LE(0), y: point.readInt32LE(4) };
      }),
    setCursor: (x, y) =>
      physical(() =>
        load({
          library: user32,
          funcName: "SetCursorPos",
          retType: DataType.Boolean,
          paramsType: [DataType.I32, DataType.I32],
          paramsValue: [x, y],
        }),
      ),
  };
};
