import { HOSTED_APP_CHANNEL } from "~/branding";
import { isElectron } from "~/env";
import { isMacPlatform, isWindowsPlatform, normalizeSearchText } from "~/lib/utils";
import { STATIC_KEYBINDING_COMMANDS, type KeybindingCommand } from "@t3tools/contracts";
import type { EnvironmentId } from "@t3tools/contracts";
import type { EnvironmentConnectionPhase } from "@t3tools/client-runtime/connection";
import {
  sourceControlClients,
  type SourceControlDefinition,
} from "@t3tools/client-runtime/source-control-clients";
import { DEFAULT_KEYBINDINGS } from "@t3tools/shared/keybindings";
import * as Schema from "effect/Schema";
import { mFallback, msg, useMessages, type Msg } from "gt-react";
import { TYPOGRAPHY_ADVANCED_STORAGE_KEY } from "../../appearanceFonts";
import { writeLocalStorageValue } from "../../hooks/useLocalStorage";
import type { MessageResolver } from "../../i18n/messages";
import { commandLabel } from "./KeybindingsSettings.logic";
import {
  validateSettingsScopeSearch,
  type ResolvedSettingsScope,
  type SettingsScopeSearch,
} from "./settingsScope";

export type SettingsPath =
  | "/settings/projects"
  | "/settings/general"
  | "/settings/diagnostics"
  | "/settings/appearance"
  | "/settings/keybindings"
  | "/settings/roblox-studio"
  | "/settings/providers"
  | "/settings/integrations"
  | "/settings/scheduled-tasks"
  | "/settings/source-control"
  | "/settings/storage"
  | "/settings/connections"
  | "/settings/archived";

export type SettingsSearchScope =
  | "environment"
  | "environment-defaults"
  | "project-defaults"
  | "project"
  | "checkout"
  | "connections";

export interface SettingsSearchItem {
  readonly id: string;
  readonly title: string | Msg;
  readonly to: SettingsPath;
  readonly targetId?: string;
  readonly searchTerms?: ReadonlyArray<string>;
  readonly scope?: SettingsSearchScope;
  readonly desktopOnly?: boolean;
  readonly macOnly?: boolean;
  readonly windowsOnly?: boolean;
  readonly releaseChannelOnly?: boolean;
  readonly environmentOnly?: boolean;
  readonly providerSettingsOnly?: boolean;
  readonly localBackendManagementOnly?: boolean;
  readonly localEnvironmentOnly?: boolean;
  readonly primaryEnvironmentOnly?: boolean;
  readonly wslAvailableOnly?: boolean;
  readonly fastWorktreeCheckoutOnly?: boolean;
  readonly textGeneratorsOnly?: boolean;
  readonly secondary?: boolean;
  readonly requiresThreadAutoSettlement?: boolean;
}

export interface SettingsSearchAvailability {
  readonly localEnvironmentDisabled?: boolean;
  readonly hasEnvironment: boolean;
  readonly hasProviderSettingsEnvironment: boolean;
  readonly canManageLocalBackend: boolean;
  readonly isWslSettingsRowVisible: boolean;
  readonly hasThreadAutoSettlement: boolean;
  readonly hasFastWorktreeCheckoutEnvironment?: boolean;
  /** An environment without a provider allow-list, which hides text generators. */
  readonly hasTextGeneratorsEnvironment?: boolean;
  readonly hasPrimaryEnvironment?: boolean;
}

export const SETTINGS_SECTION_LABELS: Readonly<Record<SettingsPath, string>> = {
  "/settings/diagnostics": msg("Diagnostics"),
  "/settings/projects": msg("Project"),
  "/settings/general": msg("General"),
  "/settings/appearance": msg("Appearance"),
  "/settings/keybindings": msg("Keybindings"),
  "/settings/roblox-studio": msg("Roblox Studio"),
  "/settings/providers": msg("Providers"),
  "/settings/integrations": msg("Integrations"),
  "/settings/scheduled-tasks": msg("Scheduled tasks"),
  "/settings/source-control": msg("Source control"),
  "/settings/storage": msg("Storage"),
  "/settings/connections": msg("Connections"),
  "/settings/archived": msg("Archive"),
};

/** Sidebar labels; an entry of its own lets a translator shorten one below its page title. */
export const SETTINGS_NAV_LABELS: Readonly<Record<SettingsPath, string | Msg>> = {
  ...SETTINGS_SECTION_LABELS,
};

export function keybindingSearchAnchorId<Command extends KeybindingCommand>(command: Command) {
  return `keybinding-${command}` as const;
}

const untranslated = ((message) => message) as MessageResolver;

const KEYBINDING_SEARCH_ITEMS = STATIC_KEYBINDING_COMMANDS.toSorted((left, right) =>
  commandLabel(left).localeCompare(commandLabel(right)),
).map((command) => {
  const defaultKeys = DEFAULT_KEYBINDINGS.filter((binding) => binding.command === command).map(
    (binding) => binding.key,
  );
  return {
    id: keybindingSearchAnchorId(command),
    title: commandLabel(command, untranslated),
    to: "/settings/keybindings" as const,
    searchTerms: [command, ...defaultKeys],
    secondary: true,
    ...(defaultKeys.length === 0 ? { targetId: "keybindings" } : {}),
  };
});

export function sourceControlHostSettingsSearchId(kind: string) {
  return `source-control-host-${kind}` as const;
}

/** Each host's own settings: its accounts and token, or the fields of its settings form. */
function sourceControlHostSearchItems(
  definitions: ReadonlyArray<SourceControlDefinition>,
): ReadonlyArray<
  SettingsSearchItem & { readonly id: ReturnType<typeof sourceControlHostSettingsSearchId> }
> {
  return definitions.flatMap((definition) => {
    if (!definition.settings) return [];
    const names = [definition.label, ...(definition.searchKeywords ?? [])].join(" ");
    const { credentials } = definition;
    return [
      {
        id: sourceControlHostSettingsSearchId(definition.kind),
        title: credentials
          ? msg`${{ label: definition.label }} accounts and token`
          : msg`${{ label: definition.label }} credentials`,
        to: "/settings/source-control" as const,
        searchTerms: [
          credentials
            ? `${names} ${credentials.cliName} account login user host switch multiple accounts disable sign in token personal access token pat api key credential`
            : `${names} ${Object.keys(definition.settings.fields).join(" ")} token credentials sign in`,
        ],
        environmentOnly: true,
        scope: "environment-defaults" as const,
      },
    ];
  });
}

/** For settings that apply to every host. */
const SOURCE_CONTROL_HOST_LABELS = sourceControlClients.definitions
  .map((definition) => definition.label)
  .join(" ");
const SOURCE_CONTROL_HOST_TERMS = sourceControlClients.definitions
  .flatMap((definition) => [definition.label, ...(definition.searchKeywords ?? [])])
  .join(" ");

const SETTINGS_SEARCH_ITEMS = [
  {
    id: "storage-worktree-keep-when",
    targetId: "storage-worktrees",
    title: msg("Keep worktrees with local changes"),
    to: "/settings/storage",
    scope: "project-defaults",
    searchTerms: [
      msg(
        "any local files uncommitted changes edited tracked files ignored env build output cleanup",
      ),
    ],
  },
  {
    id: "storage-delete-now",
    title: msg("Delete now"),
    to: "/settings/storage",
    scope: "environment-defaults",
    searchTerms: [msg("storage cleanup run now results report removed kept failed")],
  },
  {
    id: "storage-worktrees",
    title: msg("Worktree cleanup"),
    to: "/settings/storage",
    scope: "project-defaults",
    searchTerms: [
      msg(
        "disk storage delete deleted archived threads old inactive merged unchanged worktrees retention days project inherit off custom",
      ),
    ],
  },
  {
    id: "storage-worktrees-location",
    title: msg("Worktree location"),
    to: "/settings/storage",
    scope: "environment-defaults",
    searchTerms: [msg("worktree location folder directory path drive external disk")],
  },
  {
    id: "storage-artifacts",
    title: msg("Artifacts and logs"),
    to: "/settings/storage",
    scope: "environment-defaults",
    searchTerms: [msg("disk storage browser screenshots captures rotated logs cleanup retention")],
  },
  {
    id: "project-roblox-game",
    title: msg("Roblox game"),
    to: "/settings/projects",
    scope: "project",
    searchTerms: [msg("roblox studio project detection tools rules not a game override")],
  },
  {
    id: "project-defaults",
    title: msg("Project defaults and overrides"),
    to: "/settings/general",
    scope: "project-defaults",
    searchTerms: [msg("model workspace environments projects inheritance checkout")],
  },
  {
    id: "project-overview",
    title: msg("Project overview"),
    to: "/settings/projects",
    searchTerms: [
      msg("Pin"),
      msg("Pinned projects come first in project pickers."),
      msg("name icon emoji image checkout remove delete"),
    ],
  },
  {
    id: "default-model",
    title: msg("Default model"),
    to: "/settings/general",
    scope: "project-defaults",
    searchTerms: [msg("new thread project provider reasoning effort")],
  },
  {
    id: "fallback-model",
    title: msg("Fallback model"),
    to: "/settings/general",
    scope: "environment-defaults",
    searchTerms: [msg("fallback agent provider out of usage new threads")],
    environmentOnly: true,
  },
  {
    id: "default-permissions",
    title: msg("Permissions"),
    to: "/settings/general",
    scope: "project-defaults",
    searchTerms: [
      msg("new thread default runtime mode supervised approvals auto accept edits full access"),
    ],
  },
  {
    id: "color-scheme",
    title: msg("Color scheme"),
    to: "/settings/appearance",
    searchTerms: [msg("appearance light dark system mode")],
    targetId: "appearance",
  },
  {
    id: "theme",
    title: msg("Themes"),
    to: "/settings/appearance",
    searchTerms: [msg("appearance colors palette custom import")],
    targetId: "appearance",
  },
  {
    id: "glass-sidebar",
    title: msg("Glass sidebar"),
    to: "/settings/appearance",
    searchTerms: [msg("translucent transparent acrylic blur sidebar")],
  },
  {
    id: "sidebar-header-art",
    title: msg("Sidebar header art"),
    to: "/settings/appearance",
    searchTerms: [
      msg(
        "artwork banner header logo decoration style off blueprint grid night sky stars waves ocean sea ice floe shards dots halftone pixels voxel aurora",
      ),
    ],
  },
  {
    id: "sidebar-header-art-color",
    title: msg("Sidebar header art color"),
    to: "/settings/appearance",
    searchTerms: [msg("artwork banner header logo tint accent custom color picker theme")],
  },
  {
    id: "glass-app",
    title: msg("Glass"),
    to: "/settings/appearance",
    searchTerms: [msg("translucent transparent acrylic whole window panels see through")],
  },
  {
    id: "panel-glass-opacity",
    title: msg("Panel opacity"),
    to: "/settings/appearance",
    searchTerms: [msg("transparency tint panels solid see through glass amount")],
  },
  {
    id: "appearance-presets",
    title: msg("Appearance presets"),
    to: "/settings/appearance",
    searchTerms: [msg("preset look save switch theme glass background wallpaper profile")],
  },
  {
    id: "corner-radius",
    title: msg("Corner roundness"),
    to: "/settings/appearance",
    searchTerms: [msg("rounded radius round corners square boxy shape")],
  },
  {
    id: "smooth-corners",
    title: msg("Smooth corners"),
    to: "/settings/appearance",
    searchTerms: [msg("squircle continuous rounded corners shape")],
  },
  {
    id: "floating-panels",
    title: msg("Floating panels"),
    to: "/settings/appearance",
    searchTerms: [msg("rounded panels cards gap sidebar inset layout")],
  },
  {
    id: "backdrop-image",
    title: msg("Background image"),
    to: "/settings/appearance",
    searchTerms: [
      msg(
        "wallpaper photo gif picture backdrop blur pixel dither grain vignette duotone halftone glitch parallax fade",
      ),
    ],
  },
  {
    // Prefixed because the slider control already owns the `appearance-contrast` id.
    id: "setting-appearance-contrast",
    title: msg("Contrast"),
    to: "/settings/appearance",
    searchTerms: [msg("colors borders interface")],
  },
  {
    // Prefixed because the slider control already owns the `glass-opacity` id.
    id: "setting-glass-opacity",
    title: msg("Menu and dialog opacity"),
    to: "/settings/appearance",
    searchTerms: [msg("glass transparent transparency solid menus dialogs composer")],
  },
  {
    id: "diff-color-scheme",
    title: msg("Diff colors"),
    to: "/settings/appearance",
    searchTerms: [
      msg("red green blue orange additions deletions changes counts palette colorblind"),
    ],
  },
  {
    id: "chat-width",
    title: msg("Chat width"),
    to: "/settings/appearance",
    searchTerms: [msg("wide full width column layout messages composer monitor")],
  },
  {
    id: "html-preview-width",
    title: msg("HTML preview width"),
    to: "/settings/appearance",
    searchTerms: [msg("wide full width inline page render chart dashboard artifact centered")],
  },
  {
    id: "reasoning-slider-style",
    title: msg("Reasoning slider"),
    to: "/settings/appearance",
    searchTerms: [
      msg("effort thinking level slider model picker liquid comet aurora ripple classic style"),
    ],
  },
  {
    id: "scrollbar-size",
    title: msg("Scrollbar size"),
    to: "/settings/appearance",
    searchTerms: [msg("scrollbar scroll bar thickness width wide touchpad trackpad drag arrows")],
  },
  {
    id: "interface-animations",
    title: msg("Interface animations"),
    to: "/settings/appearance",
    searchTerms: [msg("motion transitions navigation tabs menus theme reveal reduce")],
  },
  {
    id: "math-rendering",
    title: msg("Render math"),
    to: "/settings/appearance",
    searchTerms: [msg("latex tex katex equations formulas markdown")],
  },
  {
    id: "panel-animations",
    title: msg("Panel animations"),
    to: "/settings/appearance",
  },
  {
    id: "harness-sound-volume",
    title: msg("Notification sound volume"),
    to: "/settings/general",
    searchTerms: [msg("harness notification sound volume audio")],
  },
  {
    id: "environment-identification",
    title: msg("Environment identification"),
    to: "/settings/appearance",
    searchTerms: [msg("dev nightly artwork pill label hide none")],
    targetId: "appearance-interface",
  },
  {
    id: "interface-font",
    title: msg("Interface font"),
    to: "/settings/appearance",
    searchTerms: [msg("typography family size system sans")],
  },
  {
    id: "prompt-font",
    title: msg("Prompt font"),
    to: "/settings/appearance",
    searchTerms: [msg("typography family size composer input")],
  },
  {
    id: "code-font",
    title: msg("Code font"),
    to: "/settings/appearance",
    searchTerms: [msg("typography family size monospace code blocks diffs file previews")],
  },
  {
    id: "terminal-font",
    title: msg("Terminal font"),
    to: "/settings/appearance",
    searchTerms: [msg("typography family size monospace output")],
  },
  {
    id: "thread-details-items",
    title: msg("Thread details"),
    to: "/settings/appearance",
    searchTerms: [
      msg(
        "customize show hide panel card environment editor scripts branch pull request git changes servers automations lineage usage limits 5 hour weekly quota tokens context window",
      ),
    ],
  },
  {
    id: "separate-fonts",
    title: msg("Separate fonts"),
    to: "/settings/appearance",
    searchTerms: [msg("typography advanced prompt code terminal font family size individually")],
  },
  {
    id: "font-smoothing",
    title: msg("Font smoothing"),
    to: "/settings/appearance",
    searchTerms: [msg("typography text grayscale anti aliasing macos thin")],
    macOnly: true,
  },
  {
    id: "word-wrap",
    title: msg("Word wrap"),
    to: "/settings/appearance",
    searchTerms: [msg("long lines code blocks tables diffs file previews")],
  },
  {
    id: "composer-context",
    title: msg("Composer context"),
    to: "/settings/appearance",
  },
  {
    id: "project-grouping",
    title: msg("Project grouping"),
    to: "/settings/general",
    searchTerms: [msg("combine matching repositories environments sidebar")],
  },
  {
    id: "navigation-entries",
    title: msg("Navigation entries"),
    to: "/settings/general",
    searchTerms: [msg("hide show sidebar tabs pull requests issues usage")],
  },
  {
    id: "project-order",
    title: msg("Project order"),
    to: "/settings/general",
    searchTerms: [msg("sort projects sidebar manual created recent")],
  },
  {
    id: "snooze-options",
    title: msg("Snooze options"),
    to: "/settings/general",
    searchTerms: [msg("snooze presets times later tonight tomorrow next week remind")],
    environmentOnly: true,
    scope: "environment-defaults",
  },
  {
    id: "snooze-limited-threads",
    title: msg("Snooze until limits reset"),
    to: "/settings/general",
    searchTerms: [msg("usage quota rate limit reset wake recover continue")],
  },

  {
    id: "tool-call-visibility",
    title: msg("Tool calls in chat"),
    to: "/settings/general",
    searchTerms: [
      msg(
        "hide tool calls commands edits searches work log activity quiet chat zen final answers only",
      ),
    ],
  },
  {
    id: "screen-reader-announcements",
    title: msg("Screen reader announcements"),
    to: "/settings/general",
    searchTerms: [
      msg(
        "accessibility a11y screen reader nvda jaws voiceover orca narrator speech announce read aloud messages activity steps",
      ),
    ],
  },
  {
    id: "screen-reader-window-title",
    title: msg("Screen reader window title"),
    to: "/settings/general",
    searchTerms: [
      msg(
        "accessibility a11y screen reader nvda jaws voiceover orca narrator window title tab title alt tab taskbar thread status order working approval",
      ),
    ],
  },
  {
    id: "welcome-page",
    title: msg("Welcome page"),
    to: "/settings/general",
    primaryEnvironmentOnly: true,
    searchTerms: [
      msg("onboarding setup first run getting started agents import projects roblox studio"),
    ],
  },
  {
    id: "auto-resume-limited-threads",
    title: msg("Resume after usage limits"),
    to: "/settings/general",
    searchTerms: [msg("usage quota rate limit reset recover continue")],
  },
  {
    id: "auto-settle-inactive-threads",
    title: msg("Auto-settle inactive threads"),
    to: "/settings/general",
    searchTerms: [msg("sidebar inactivity days no activity automatically")],
    requiresThreadAutoSettlement: true,
    scope: "project-defaults",
  },
  {
    id: "compact-idle-threads",
    title: msg("Compact idle threads"),
    to: "/settings/general",
    scope: "environment-defaults",
    searchTerms: [msg("claude context compaction idle cache tokens usage summary resume")],
  },
  {
    id: "auto-settle-merged-threads",
    title: msg("Auto-settle merged threads"),
    to: "/settings/general",
    searchTerms: [msg("pull request merge closed automatically sidebar")],
    requiresThreadAutoSettlement: true,
    scope: "project-defaults",
  },
  {
    id: "keep-threads-with-pull-requests",
    title: msg("Keep threads with a PR"),
    to: "/settings/general",
    targetId: "auto-settle-inactive-threads",
    searchTerms: [msg("pull request inactivity auto-settle merge close sidebar")],
    requiresThreadAutoSettlement: true,
    scope: "project-defaults",
  },
  {
    id: "days-before-auto-settle",
    title: msg("Days of inactivity before auto-settle"),
    to: "/settings/general",
    targetId: "auto-settle-inactive-threads",
    searchTerms: [msg("thread timeout activity sidebar")],
    requiresThreadAutoSettlement: true,
    scope: "project-defaults",
  },
  {
    id: "thread-notifications",
    title: msg("Thread notifications"),
    to: "/settings/general",
    searchTerms: [msg("notification sound alert completion input approval desktop")],
  },
  {
    id: "in-app-notifications",
    title: msg("In-app notifications"),
    to: "/settings/general",
    searchTerms: [msg("notification toast popup completion input approval failure")],
  },
  {
    id: "language",
    title: msg("Language"),
    to: "/settings/general",
    searchTerms: [
      msg(
        "locale translation english deutsch german español spanish français french português portuguese brasil brazilian chinese 中文 japanese 日本語 korean 한국어 russian русский swedish svenska sprache idioma langue 语言 言語 언어 язык",
      ),
    ],
  },
  {
    id: "time-format",
    title: msg("Time format"),
    to: "/settings/general",
    searchTerms: [msg("timestamp clock locale system browser os 12 hour 24 hour")],
  },
  {
    id: "response-streaming",
    title: msg("Response streaming"),
    to: "/settings/general",
    scope: "project-defaults",
    searchTerms: [msg("output token paragraph buffered wait turn legacy")],
  },
  {
    id: "hide-whitespace-changes",
    title: msg("Hide whitespace changes"),
    to: "/settings/general",
    searchTerms: [msg("diff ignore spaces edits default")],
  },
  {
    id: "default-diff-file-state",
    title: msg("Default diff file state"),
    to: "/settings/general",
    searchTerms: [msg("collapsed expanded collapse expand files pull request pr code tab")],
  },
  {
    id: "diff-layout",
    title: msg("Diff layout"),
    to: "/settings/general",
    searchTerms: [msg("stacked split side by side unified inline view")],
  },
  {
    id: "proactive-panels",
    title: msg("Proactive panels"),
    to: "/settings/general",
    searchTerms: [msg("automatically open diff pull request pr right panel agent completion")],
  },
  {
    id: "skills-in-slash-menu",
    title: msg("Show skills in slash menu"),
    to: "/settings/general",
    searchTerms: [msg("command menu dollar $ slash /")],
  },
  {
    id: "composer-rich-text",
    title: msg("Rich text composer"),
    to: "/settings/general",
    searchTerms: [msg("composer rich text tiptap bold italic markdown styled wysiwyg")],
  },
  {
    id: "voice-live-preview",
    title: msg("Live transcription preview"),
    to: "/settings/general",
    searchTerms: [
      msg(
        "voice microphone speech dictation record whisper transcribe words dimmed gpu webgpu model download",
      ),
    ],
  },
  {
    id: "composer-collapse",
    title: msg("Collapse composer on scroll"),
    to: "/settings/general",
    searchTerms: [msg("composer rest resting scroll wheel conversation timeline shrink minimize")],
  },
  {
    id: "send-shortcut",
    title: msg("Send shortcut"),
    to: "/settings/general",
    searchTerms: [msg("enter return command ctrl multiline prompt new line composer")],
  },
  {
    id: "follow-up-behavior",
    title: msg("Follow-up behavior"),
    to: "/settings/general",
    searchTerms: [msg("queue steer running turn send default behavior composer")],
  },
  {
    id: "side-thread-open-target",
    title: msg("Open subagents and side chats in"),
    to: "/settings/general",
    searchTerms: [
      msg(
        "subagent side chat linked thread click right panel side panel main view command ctrl middle click",
      ),
    ],
  },
  {
    id: "suggest-next-prompt",
    title: msg("Suggest the next prompt"),
    to: "/settings/general",
    searchTerms: [msg("autocomplete ghost text tab accept predicted follow-up composer claude")],
    scope: "environment-defaults",
  },
  {
    id: "suggest-next-prompt-other-providers",
    title: msg("Also suggest for other providers"),
    to: "/settings/general",
    searchTerms: [
      msg(
        "next prompt suggestion text generation model codex cursor grok opencode antigravity usage cost",
      ),
    ],
    scope: "environment-defaults",
  },
  {
    id: "diff-presentation",
    title: msg("Diff presentation"),
    to: "/settings/general",
  },
  {
    id: "provider-update-checks",
    title: msg("Provider update checks"),
    to: "/settings/general",
    searchTerms: [msg("installed cli versions newer available codex claude cursor grok opencode")],
    scope: "environment-defaults",
  },
  {
    id: "continue-threads-after-server-update",
    title: msg("Continue threads after restarts"),
    to: "/settings/general",
    scope: "project-defaults",
    searchTerms: [
      msg(
        "resume running active interrupted work restart reboot machine crash desktop update automatically",
      ),
    ],
  },
  {
    id: "keep-awake-while-agents-work",
    title: msg("Keep awake while agents work"),
    to: "/settings/general",
    scope: "environment-defaults",
    searchTerms: [msg("caffeinate sleep prevent stay awake power laptop lid inhibit")],
  },
  {
    id: "background-activity",
    title: msg("Background activity"),
    to: "/settings/general",
    scope: "environment-defaults",
    searchTerms: [
      msg(
        "balanced performance battery saver advanced git fetch provider health refresh host power monitor idle policy",
      ),
    ],
  },
  {
    id: "new-threads",
    title: msg("New threads"),
    to: "/settings/general",
    scope: "project-defaults",
    searchTerms: [msg("default workspace mode draft local worktree")],
  },
  {
    id: "worktree-submodules",
    title: msg("Submodules"),
    to: "/settings/general",
    scope: "project-defaults",
    searchTerms: [msg("git submodule init recursive top-level none worktree t3.json")],
  },
  {
    id: "start-from-origin",
    title: msg("Start from remote"),
    to: "/settings/general",
    scope: "project-defaults",
    searchTerms: [msg("new worktrees start remote origin latest fetched branch local")],
  },
  {
    id: "add-project-starts-in",
    title: msg("Add project starts in"),
    to: "/settings/general",
    scope: "environment-defaults",
    searchTerms: [msg("base directory folder browser path home")],
  },
  {
    id: "ghq-clone-layout",
    title: msg("Clone into host folders"),
    to: "/settings/general",
    scope: "environment-defaults",
    searchTerms: [msg("ghq clone destination host owner repository root layout")],
  },
  {
    id: "unpin-confirmation",
    title: msg("Unpin confirmation"),
    to: "/settings/general",
    searchTerms: [msg("ask before thread pinned section")],
  },
  {
    id: "archive-confirmation",
    title: msg("Archive confirmation"),
    to: "/settings/general",
    searchTerms: [msg("ask before thread second click inline action")],
  },
  {
    id: "delete-confirmation",
    title: msg("Delete confirmation"),
    to: "/settings/general",
    searchTerms: [msg("ask before thread chat history")],
  },
  {
    id: "terminal-close-confirmation",
    title: msg("Terminal close confirmation"),
    to: "/settings/general",
    searchTerms: ["ask before delete stop process shell console history"],
  },
  {
    id: "quit-confirmation",
    title: msg("Quit shortcut"),
    to: "/settings/general",
    searchTerms: [msg("confirmation desktop app exit direct hold double click press twice")],
    desktopOnly: true,
  },
  {
    id: "text-generation-model",
    title: msg("Text generation model"),
    to: "/settings/general",
    scope: "project-defaults",
    searchTerms: [msg("generated thread titles source control content default provider")],
  },
  {
    id: "thread-title-instructions",
    title: msg("Thread title instructions"),
    to: "/settings/general",
    scope: "project-defaults",
    searchTerms: [msg("generated thread titles prompt custom style naming rename regenerate")],
  },
  {
    id: "app-version",
    title: msg("Version"),
    to: "/settings/general",
    searchTerms: [msg("about check for updates download install upgrade release")],
  },
  {
    id: "credits",
    title: msg("Credits"),
    to: "/settings/general",
    searchTerms: [
      msg("about fork upstream t3 code theo browne julius marminge mit license formerly sealcode"),
    ],
  },
  {
    id: "whats-new",
    title: msg("What's new"),
    to: "/settings/general",
    searchTerms: [msg("changelog release notes changes new features updates history")],
  },
  {
    id: "update-track",
    title: msg("Update track"),
    to: "/settings/general",
    searchTerms: [msg("release channel stable latest nightly prerelease")],
    releaseChannelOnly: true,
  },
  {
    id: "cli-command",
    title: msg("Harp command line"),
    to: "/settings/general",
    searchTerms: [msg("cli terminal shell path install command line")],
    desktopOnly: true,
  },
  {
    id: "telemetry-export",
    title: msg("OpenTelemetry export"),
    to: "/settings/diagnostics",
    targetId: "telemetry-export",
    scope: "environment",
    searchTerms: [msg("OTel OTLP telemetry export endpoints logs traces metrics Grafana")],
  },
  {
    id: "image-viewer",
    title: msg("Image viewer"),
    to: "/settings/general",
    searchTerms: [msg("vision images screenshots describe viewer model codex claude")],
  },
  {
    id: "diagnostics",
    title: msg("Diagnostics"),
    to: "/settings/general",
    searchTerms: [
      msg("logs traces processes resource history failures spans cpu memory"),
      msg("Live Processes"),
      msg("Latest Failures"),
      msg("Most Common Failures"),
      msg("Slowest Spans"),
      msg("Top Span Names"),
    ],
  },
  {
    id: "open-source-licenses",
    title: msg("Open source licenses"),
    to: "/settings/general",
    searchTerms: [msg("Third-party notices")],
  },
  {
    id: "keybindings",
    title: msg("Keybindings"),
    to: "/settings/keybindings",
    searchTerms: [msg("keyboard shortcuts hotkeys commands bindings json")],
  },
  ...KEYBINDING_SEARCH_ITEMS,
  {
    id: "snap-shot-enabled",
    title: msg("SnapShots"),
    searchTerms: [msg("window capture screenshot")],
    to: "/settings/general",
  },
  {
    id: "snap-shot-accessibility",
    title: msg("Include app text"),
    to: "/settings/general",
    targetId: "snap-shot-enabled",
    searchTerms: [
      msg("capture accessibility data text UI structure elements privacy omit agent context"),
    ],
  },
  {
    id: "snap-shot-shortcut",
    title: msg("Capture shortcut"),
    to: "/settings/general",
    targetId: "snap-shot-enabled",
  },
  {
    id: "snap-shot-sound",
    title: msg("Capture sound"),
    to: "/settings/general",
    targetId: "snap-shot-enabled",
  },
  {
    id: "snap-shot-flash",
    title: msg("Capture flash"),
    to: "/settings/general",
    targetId: "snap-shot-enabled",
  },
  {
    id: "snap-shot-animations",
    title: msg("Capture animations"),
    to: "/settings/general",
    targetId: "snap-shot-enabled",
  },
  {
    id: "providers",
    title: msg("Providers"),
    to: "/settings/providers",
    searchTerms: [
      msg(
        "agents cli codex claude cursor grok opencode antigravity google sign in sign out install subscription instances authentication api key models configuration binary path config directory endpoint arguments environment variables display name accent color custom favorite hidden auto compact",
      ),
    ],
  },
  {
    id: "usage-providers",
    title: msg("Usage providers"),
    to: "/settings/providers",
    searchTerms: [
      msg(
        "usage sources CLIProxyAPI CLI proxy hub quota subscription limits management key add remove",
      ),
    ],
    providerSettingsOnly: true,
  },
  {
    id: "text-generators",
    title: msg("Text generators"),
    to: "/settings/providers",
    searchTerms: [
      msg(
        "model api api key openai openrouter anthropic ollama lm studio custom endpoint base url thread titles commit messages",
      ),
    ],
    providerSettingsOnly: true,
    textGeneratorsOnly: true,
  },
  {
    id: "provider-health-check-interval",
    title: msg("Health check interval"),
    to: "/settings/providers",
    searchTerms: [
      msg("refresh availability versions auth state models background probes seconds off"),
    ],
    providerSettingsOnly: true,
  },
  {
    id: "scheduled-tasks",
    title: msg("Scheduled tasks"),
    to: "/settings/scheduled-tasks",
  },
  {
    id: "agent-browser-access",
    title: msg("Agent browser access"),
    to: "/settings/integrations",
    scope: "project-defaults",
    searchTerms: [msg("allow disable enable open drive preview tools sessions project override")],
  },
  {
    id: "browser-profiles",
    title: msg("Browser profiles"),
    to: "/settings/integrations",
    targetId: "browser",
  },
  {
    id: "browser-default-profile",
    title: msg("Default browser profile"),
    to: "/settings/integrations",
    targetId: "browser-profiles",
  },
  {
    id: "browser-default-viewport",
    title: msg("Default browser viewport"),
    to: "/settings/integrations",
    searchTerms: [msg("preview size width height device desktop mobile rotate")],
  },
  {
    id: "browser-default-zoom",
    title: msg("Default browser zoom"),
    to: "/settings/integrations",
    searchTerms: [msg("preview page scale tabs percent")],
  },
  {
    id: "browser-default-appearance",
    title: msg("Default browser appearance"),
    to: "/settings/integrations",
    searchTerms: [msg("preview color scheme light dark system os")],
  },
  {
    id: "browser-recording-frame-rate",
    title: msg("Browser recording frame rate"),
    to: "/settings/integrations",
  },
  {
    id: "browser-recording-key-presses",
    title: msg("Show key presses in recordings"),
    to: "/settings/integrations",
    searchTerms: [msg("browser preview keyboard shortcuts keystrokes overlay capture")],
  },
  {
    id: "browser-recording-mouse-presses",
    title: msg("Show mouse presses in recordings"),
    to: "/settings/integrations",
    searchTerms: [msg("browser preview clicks buttons drag overlay capture")],
  },
  {
    id: "browser-link-target",
    title: msg("Open links in"),
    to: "/settings/integrations",
    searchTerms: [msg("links default browser in-app browser external open")],
  },
  {
    id: "browser-search-engine",
    title: msg("Search engine"),
    to: "/settings/integrations",
    searchTerms: [msg("address bar duckduckgo google bing brave kagi ecosia custom")],
  },
  {
    id: "pull-request-links-open-in-app",
    title: msg("Open pull requests in Harp"),
    to: "/settings/integrations",
    searchTerms: [
      `pr links ${SOURCE_CONTROL_HOST_LABELS} browser external click default pull request view panel`,
    ],
  },
  {
    id: "browser-auto-show-floating-preview",
    title: msg("Auto-show floating preview"),
    to: "/settings/integrations",
    searchTerms: [msg("agent opens browser pop into view hide")],
  },
  {
    id: "automatic-pull",
    title: msg("Automatically pull"),
    to: "/settings/source-control",
    scope: "project-defaults",
    searchTerms: [msg("auto pull default branch current checkout fast forward upstream")],
  },
  {
    id: "remove-agent-credits-on-merge",
    title: msg("Remove agent credits when merging"),
    to: "/settings/source-control",
    scope: "project-defaults",
    searchTerms: [
      `pull request ${SOURCE_CONTROL_HOST_LABELS} squash co-authored-by attribution claude codex generated`,
    ],
  },
  {
    id: "pull-request-merge-method",
    title: msg("Default merge method"),
    to: "/settings/source-control",
    scope: "project-defaults",
    searchTerms: [msg("pull request merge squash rebase last selected")],
  },
  {
    id: "source-control",
    title: msg("Source control"),
    to: "/settings/source-control",
    scope: "environment-defaults",
    searchTerms: [
      msg("Version Control"),
      msg("Server environment"),
      `version control git ${SOURCE_CONTROL_HOST_TERMS} hosting integrations credentials scan server environment`,
    ],
  },
  {
    id: "git-fetch-interval",
    title: msg("Git fetch interval"),
    to: "/settings/source-control",
    searchTerms: [
      msg("automatic remote branch refresh background credentials security keys seconds off"),
    ],
    environmentOnly: true,
    scope: "environment-defaults",
  },
  {
    id: "worktree-branch-naming",
    title: msg("Worktree branch naming"),
    to: "/settings/source-control",
    searchTerms: [msg("static semantic prefix custom prompt instructions feat fix refactor chore")],
    environmentOnly: true,
    scope: "project-defaults",
  },
  ...sourceControlHostSearchItems(sourceControlClients.definitions),
  {
    id: "source-control-writing-style",
    title: msg("Commit and pull request writing"),
    to: "/settings/source-control",
    searchTerms: [
      msg(
        "repository conventions conventional commits custom instructions commit messages change pr pull request merge request titles descriptions body style prompt write my own",
      ),
    ],
    environmentOnly: true,
  },
  {
    id: "follow-change-request-templates",
    title: msg("Follow pull request templates"),
    to: "/settings/source-control",
    searchTerms: [
      msg("repository pr pull request merge request change request description structure"),
    ],
    environmentOnly: true,
  },
  {
    id: "source-control-writer-model",
    title: msg("Source control writer model"),
    to: "/settings/source-control",
    searchTerms: [
      msg("override generated commit change request pr titles descriptions branch bookmark"),
    ],
    environmentOnly: true,
    scope: "project-defaults",
  },
  {
    id: "review-guides",
    title: msg("Review guides (beta)"),
    to: "/settings/source-control",
    searchTerms: [msg("pull request pr guided review guide tour beta experimental")],
    environmentOnly: true,
  },
  {
    id: "review-guide-model",
    title: msg("Review guide model"),
    to: "/settings/source-control",
    // Hidden until review guides are on, so a search lands on the switch that shows it.
    targetId: "review-guides",
    searchTerms: [msg("pull request pr guided review guide brief maintainer")],
    environmentOnly: true,
    scope: "project-defaults",
  },
  {
    id: "review-guide-instructions",
    title: msg("Review guide instructions"),
    to: "/settings/source-control",
    targetId: "review-guides",
    searchTerms: [msg("pull request pr guided review guide preferences taste prompt custom")],
    environmentOnly: true,
    scope: "project-defaults",
  },
  {
    id: "project-actions",
    title: msg("Actions"),
    to: "/settings/projects",
    scope: "project-defaults",
    searchTerms: [msg("commands scripts setup run dev server checkout worktree t3.json import")],
  },
  {
    id: "project-repositories",
    title: msg("Repositories"),
    to: "/settings/projects",
    searchTerms: [msg("tracked folders multi repo workspace code-workspace rescan add folder")],
  },
  {
    id: "environment-icon",
    title: msg("Environment icon"),
    to: "/settings/connections",
    targetId: "connections-environment",
    searchTerms: [msg("machine glyph sidebar mac mini studio laptop desktop server cloud vm")],
  },
  {
    id: "local-environment",
    title: msg("Local environment"),
    to: "/settings/connections",
    targetId: "connections-environment",
    searchTerms: [msg("turn off on disable enable local server agents remote only restart")],
    desktopOnly: true,
  },
  {
    id: "wsl-backend",
    title: msg("WSL backend"),
    to: "/settings/connections",
    searchTerms: [
      msg("windows subsystem linux distro second server projects stop windows backend restart"),
    ],
    desktopOnly: true,
    windowsOnly: true,
    localBackendManagementOnly: true,
    wslAvailableOnly: true,
  },
  {
    id: "connections-environment",
    title: msg("This machine"),
    to: "/settings/connections",
    searchTerms: [
      msg(
        "connections server backend local remote access administrative permissions scope endpoint",
      ),
    ],
  },
  {
    id: "pull-request-routing",
    title: msg("Pull request sharing"),
    to: "/settings/connections",
    searchTerms: [
      `pull request routing trusted environments shared credentials permissions read actions source control ${SOURCE_CONTROL_HOST_LABELS}`,
    ],
  },
  {
    id: "roblox-studio",
    title: msg("Roblox Studio"),
    to: "/settings/roblox-studio",
    searchTerms: [
      msg(
        "roblox studio sealcode plugin mcp bridge blender skills rojo open cloud playtest luau screenshot camera creator store panel switch tool safety pause agent read-only",
      ),
    ],
  },
  {
    id: "computer-use",
    title: msg("Computer use"),
    to: "/settings/integrations",
    searchTerms: [
      msg(
        "computer use mouse keyboard screen screenshot overlay desktop apps paint permission browsers view only terminals ides clicks esc stops new agent sessions",
      ),
    ],
    desktopOnly: true,
    windowsOnly: true,
    localBackendManagementOnly: true,
  },
  {
    id: "global-mcp-servers",
    title: msg("Global MCP servers"),
    to: "/settings/integrations",
    searchTerms: [
      msg(
        "model context protocol tools stdio http sse providers external servers authenticated gateway local process configuration",
      ),
    ],
  },
  {
    id: "archive",
    title: msg("Archived threads"),
    to: "/settings/archived",
    searchTerms: [msg("restore reopen deleted history projects")],
  },
] as const satisfies ReadonlyArray<SettingsSearchItem>;

export type SettingsSearchItemId = (typeof SETTINGS_SEARCH_ITEMS)[number]["id"];

const SEARCH_ITEMS_BY_ID = new Map(SETTINGS_SEARCH_ITEMS.map((item) => [item.id, item] as const));

const SETTINGS_CATEGORY_SCOPES: Readonly<Record<SettingsPath, SettingsSearchScope | null>> = {
  "/settings/diagnostics": "environment",
  "/settings/projects": "project",
  "/settings/general": null,
  "/settings/appearance": null,
  "/settings/roblox-studio": null,
  "/settings/keybindings": null,
  "/settings/providers": null,
  "/settings/integrations": null,
  "/settings/source-control": "environment-defaults",
  "/settings/storage": "project-defaults",
  "/settings/connections": "connections",
  "/settings/scheduled-tasks": null,
  "/settings/archived": "project-defaults",
};

export function getSettingsSearchTargetScope(targetId: string) {
  const items: readonly SettingsSearchItem[] = SETTINGS_SEARCH_ITEMS;
  const item =
    items.find((candidate) => candidate.id === targetId) ??
    items.find((candidate) => candidate.targetId === targetId);
  return item
    ? {
        title: item.title,
        scope: item.scope ?? SETTINGS_CATEGORY_SCOPES[item.to],
        ...(item.requiresThreadAutoSettlement ? { requiresThreadAutoSettlement: true } : {}),
      }
    : null;
}

interface AutoSettlementSearchEnvironment {
  readonly environmentId: EnvironmentId;
  readonly connection: { readonly phase: EnvironmentConnectionPhase };
  readonly serverConfig: object | null;
}

export function getThreadAutoSettlementSearchAvailability(
  environments: readonly AutoSettlementSearchEnvironment[],
  scope?: Pick<ResolvedSettingsScope, "kind" | "environmentIds">,
) {
  const connected = environments.filter(
    (environment) =>
      environment.connection.phase === "connected" && environment.serverConfig !== null,
  );
  const eligibleEnvironmentIds = connected.map((environment) => environment.environmentId);
  const selected = connected.filter((environment) =>
    scope?.environmentIds.includes(environment.environmentId),
  );
  return {
    eligibleEnvironmentIds,
    isTargetAvailable:
      scope !== undefined &&
      scope.kind !== "unavailable" &&
      selected.length > 0 &&
      selected.every((environment) => eligibleEnvironmentIds.includes(environment.environmentId)),
  };
}

export function isSettingsSearchScopeAvailable(
  requiredScope: SettingsSearchScope | null,
  scopeKind: ResolvedSettingsScope["kind"],
): boolean {
  switch (requiredScope) {
    case null:
    case "connections":
      return true;
    case "environment":
    case "checkout":
      return requiredScope === scopeKind;
    case "project":
      return scopeKind === "project" || scopeKind === "checkout";
    case "environment-defaults":
      return scopeKind === "environment" || scopeKind === "all";
    case "project-defaults":
      return (
        scopeKind === "environment" ||
        scopeKind === "all" ||
        scopeKind === "project" ||
        scopeKind === "checkout"
      );
  }
}

function settingsScopeKindFromSearch(search: SettingsScopeSearch): ResolvedSettingsScope["kind"] {
  const target = validateSettingsScopeSearch({ ...search });
  if (target.checkout && !target.project) return "unavailable";
  if (target.project) return target.checkout ? "checkout" : "project";
  return target.machine ? "environment" : "all";
}

export function isSettingsOverviewVisible(search: SettingsScopeSearch): boolean {
  const kind = settingsScopeKindFromSearch(search);
  return kind === "project" || kind === "checkout";
}

/** The row anchor and its English title, for rows that are not translated yet. */
export function searchableSetting(id: SettingsSearchItemId): {
  readonly id: string;
  readonly title: string;
} {
  const { id: anchorId, title } = SEARCH_ITEMS_BY_ID.get(id)!;
  return { id: anchorId, title: mFallback(title) };
}

/** `searchableSetting` with its title in the active language, for spreading onto a row. */
export function useSearchableSetting() {
  const m = useMessages();
  return (id: SettingsSearchItemId) => {
    const { id: anchorId, title } = SEARCH_ITEMS_BY_ID.get(id)!;
    return { id: anchorId, title: m(title) };
  };
}

export function filterAvailableSettingsSearchItems(
  availability: SettingsSearchAvailability,
): ReadonlyArray<SettingsSearchItem> {
  const items: ReadonlyArray<SettingsSearchItem> = SETTINGS_SEARCH_ITEMS;
  return items.filter(
    (item) =>
      (!item.environmentOnly || availability.hasEnvironment) &&
      (!item.providerSettingsOnly || availability.hasProviderSettingsEnvironment) &&
      (!item.localBackendManagementOnly || availability.canManageLocalBackend) &&
      (!item.localEnvironmentOnly || !availability.localEnvironmentDisabled) &&
      (!item.primaryEnvironmentOnly || availability.hasPrimaryEnvironment === true) &&
      (!item.wslAvailableOnly || availability.isWslSettingsRowVisible) &&
      (!item.requiresThreadAutoSettlement || availability.hasThreadAutoSettlement) &&
      (!item.fastWorktreeCheckoutOnly ||
        availability.hasFastWorktreeCheckoutEnvironment === true) &&
      (!item.textGeneratorsOnly || availability.hasTextGeneratorsEnvironment === true),
  );
}

/** The settings that exist on this platform and app channel. */
export function settingsForThisPlatform(
  items: ReadonlyArray<SettingsSearchItem>,
): ReadonlyArray<SettingsSearchItem> {
  const platform = typeof navigator === "undefined" ? "" : navigator.platform;
  return items.filter(
    (item) =>
      (isElectron || item.desktopOnly !== true) &&
      (!item.releaseChannelOnly || isElectron || HOSTED_APP_CHANNEL !== null) &&
      (!item.macOnly || isMacPlatform(platform)) &&
      (!item.windowsOnly || isWindowsPlatform(platform)),
  );
}

function titleMatchRank(title: string, query: string, queryTokens: ReadonlyArray<string>): number {
  if (title === query) return 5;
  if (title.startsWith(query)) return 4;
  if (title.includes(query)) return 3;
  return queryTokens.every((token) => title.includes(token)) ? 2 : 0;
}

export function searchSettings(
  query: string,
  items: ReadonlyArray<SettingsSearchItem> = SETTINGS_SEARCH_ITEMS,
  translate: (message: string | Msg) => string = mFallback,
): ReadonlyArray<SettingsSearchItem> {
  const normalizedQuery = normalizeSearchText(query);
  if (normalizedQuery.length === 0) return [];
  const queryTokens = normalizedQuery.split(" ");

  return settingsForThisPlatform(items)
    .flatMap((item, index) => {
      const title = normalizeSearchText(mFallback(item.title));
      // The title as displayed, so search also works in the active language.
      const displayedTitle = normalizeSearchText(translate(item.title));
      const navLabel = SETTINGS_NAV_LABELS[item.to];
      const displayedNavLabel = translate(navLabel);
      const fields = [
        title,
        normalizeSearchText(SETTINGS_SECTION_LABELS[item.to]),
        displayedTitle,
        normalizeSearchText(translate(SETTINGS_SECTION_LABELS[item.to])),
        normalizeSearchText(displayedNavLabel),
        ...(item.searchTerms ?? []).map(normalizeSearchText),
        ...(item.searchTerms ?? []).map((term) => normalizeSearchText(translate(term))),
      ];
      if (!queryTokens.every((token) => fields.some((field) => field.includes(token)))) return [];

      const rank = Math.max(
        titleMatchRank(title, normalizedQuery, queryTokens),
        titleMatchRank(displayedTitle, normalizedQuery, queryTokens),
        fields.some((field) => field.includes(normalizedQuery)) ? 1 : 0,
      );
      return [{ item, index, rank }];
    })
    .toSorted(
      (left, right) =>
        Number(left.item.secondary ?? false) - Number(right.item.secondary ?? false) ||
        right.rank - left.rank ||
        left.index - right.index,
    )
    .map(({ item }) => item);
}

// These rows only exist with separate fonts on, so a search jump to one turns them on.
const ADVANCED_TYPOGRAPHY_TARGET_IDS: ReadonlySet<string> = new Set([
  "prompt-font",
  "terminal-font",
]);

export function isAdvancedTypographyTarget(targetId: string): boolean {
  return ADVANCED_TYPOGRAPHY_TARGET_IDS.has(targetId);
}

/**
 * Opens the persisted section a search result lives in before jumping to it, so
 * its row is mounted to scroll to. The terminal reads the same flag, so it must
 * stay on after the jump.
 */
export function revealSettingsSearchTarget(targetId: string): void {
  if (isAdvancedTypographyTarget(targetId)) {
    writeLocalStorageValue(TYPOGRAPHY_ADVANCED_STORAGE_KEY, true, false, Schema.Boolean);
  }
}
