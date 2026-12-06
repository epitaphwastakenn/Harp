# Harp User Guide

Welcome to Harp. This guide explains how Harp works, what you need before starting, what to expect, and where to find documentation for every feature.

## How Harp works

Harp is an open-source control plane for coding agents, built for people who make Roblox games. It gives the coding agents already installed on your computer one fast, unified interface in a desktop app, and it connects them to Roblox Studio through its own plugin.

![The Harp desktop app connects to the Harp server on your computer, which drives the coding agents installed there; agents talk directly to your provider](./images/how-it-works.svg)

### Core concepts

- **Server and app**: A Harp **server** runs on the machine that holds your code and provider CLIs. The desktop app starts it for you and is the client you use.
- **Harp is not a harness on its own**: It drives the agent harnesses you already have: Claude Code, Codex, Grok Build, Google Antigravity, OpenCode, Pi, Muse Code, CommandCode, or any [ACP](./providers-acp.md) agent. You can switch providers or models mid-thread and even let one agent delegate tasks to another.
- **Projects**: A project points to a folder (a single Git repo, a [multi-repo folder](./multi-repo-projects.md), or a plain folder). You can also start scratch threads [without a project](./thread-sidebar.md#start-without-a-project).
- **Threads and worktrees**: Each task gets its own **thread**. Run a thread in the project's main checkout, or choose **New worktree** to give it an isolated Git branch and working directory so multiple agents can work in parallel without stepping on each other.
- **Permission modes**: Control per thread whether an agent asks before acting (**Supervised**), auto-approves file edits (**Auto-accept edits**), uses provider auto-review (**Auto**), or runs without prompts (**Full access**).

## Prerequisites and expectations

- **Bring your own subscription or API keys**: Harp does not resell tokens. You need at least **one installed, authenticated provider** on your machine before starting a thread.
- **Code stays on your machine**: Your code and prompts go directly from your machine to your chosen provider, never through a Harp service.
- **Your computer must stay awake**: If the machine sleeps or shuts down, agents pause until it wakes. Use the [background service](./background-service.md) for always-on hosts.
- **Git is optional but unlocks the best features**: Branching, isolated worktrees, turn diffs, and one-click PRs require a Git repository (and a signed-in host CLI or token for PRs/issues).
- **No local-model focus**: Harp is designed for frontier coding agents (though OpenAI-compatible local endpoints like Ollama can be used for lightweight [text generation](./text-generation.md) like thread titles).

## Quickstart

1. **Install Harp** on the machine where your agents will run ([Install Harp](./install.md)).
2. **Set up at least one agent** via the [Welcome page](./welcome-page.md) or **Settings → Providers** (for example, `claude auth login` or `codex login`).
3. **Open or clone a project** and start a thread ([Working with threads](./thread-sidebar.md)).
4. **Optional: connect Roblox Studio** from **Settings → Roblox Studio** ([Roblox Studio](./roblox-studio.md)).

---

## Documentation index

### Getting started

- [Install Harp](./install.md) - Desktop app, `t3` CLI, WSL, and provider setup.
- [Welcome page](./welcome-page.md) - First-run setup and importing existing Claude, Codex, and Pi sessions.
- [Threads from older Harp versions](./thread-migration.md) - V1 to V2 database migration and recovery backups.

### Everyday workflow

- [Working with threads](./thread-sidebar.md) - Starting threads, scratch threads, pinning, settling, snoozing, archiving, and side chats.
- [Messages and context](./composer.md) - Composer formatting, attachments, queueing/steering, `@` threads/models, `#` PRs, `/goal`, stash, and rewind.
- [Permission modes](./permission-modes.md) - Supervised, Auto-accept edits, Auto, Full access, push-hook prompts, and provider differences.
- [Diffs and workspace files](./diffs.md) - Turn diffs, branch comparisons, commits view, file editor, and inline review comments.
- [Source control](./source-control.md) - GitHub, GitLab, Forgejo/Gitea, Bitbucket, Azure DevOps, PR review guides, stacks, and PR watching.
- [Activity log](./activity-log.md) - Inspecting tool calls, hiding work logs / Zen mode, and screen reader announcements.
- [Subagents and delegation](./subagents.md) - Parallel Harp-delegated and provider-native subagents.
- [Context in portable handoffs](./portable-handoffs.md) - How conversation context transfers across provider switches and forks.
- [Files in question answers](./question-attachments.md) - Attaching files and images when answering agent questions.
- [Terminal](./terminal.md) - Integrated host terminals, scrollback limits, custom shells, and fish config.

### Roblox, workspace tools and media

- [Roblox Studio](./roblox-studio.md) - Harp's own Studio plugin: reading and building in your place, playtesting, screenshots, assets, and the in-Studio panel.
- [Computer use](./computer-use.md) - Letting Claude agents see the screen and use the mouse and keyboard in desktop apps.
- [Built-in browser](./browser.md) - Preview tabs, profiles, viewports, element picker, annotations, recordings, and agent browser access.
- [Import browser sessions](./browser-import.md) - Copying cookies from Chrome, Safari, Firefox, Zen, or Helium into the desktop preview browser.
- [Use Harp as your default browser](./default-browser.md) - Opening links and HTML files in Harp on macOS.
- [Visual replies and MCP apps](./html-renders.md) - Inline HTML charts/diagrams/mockups and interactive MCP Apps.
- [SnapShots](./snap-shot.md) - Desktop window capture with accessibility text attached to drafts.
- [Speech to text](./speech-to-text.md) - Dictating prompts with the microphone button.
- [Prompt links](./prompt-links.md) - Shareable prefilled draft links and thread links.

### Projects, automation and customization

- [Settings and project overrides](./project-settings.md) - Scope inheritance, pinning/archiving projects, worktree cleanup, scheduled tasks, and webhooks.
- [Project configuration (`t3.json`) and actions](./t3-json.md) - Checked-in repo config, setup/dev/settle scripts, and schema reference.
- [Projects with several repositories](./multi-repo-projects.md) - Multi-repo folders, external folders, submodules, and custom worktree layouts.
- [Workflows](./workflows.md) - Durable multi-stage TypeScript workflows (off by default) with schedules, webhooks, and approvals.
- [Text generation models](./text-generation.md) - Fast/cheap API models for titles, commits, PR descriptions, and voice cleanup.
- [MCP servers](./mcp-servers.md) - Connecting MCP servers once for every agent in the environment.
- [MCP servers and skills in settings.json](./tools.md) - Adding MCP servers to agent sessions and hiding skills, in `settings.json`.
- [Appearance and themes](./appearance.md) - Built-in themes, custom palettes/CSS, background images, LaTeX math, and environment themes.
- [Keybindings](./keybindings.md) - Shortcuts, `keybindings.json` syntax, `when` conditions, and hardware keyboards.
- [Keyboard focus](./keyboard-focus.md) - Full keyboard workspace navigation (`F6`, sidebar, and settings).

### Providers

- [Codex](./providers-codex.md) - ChatGPT sign-in, CLI/shadow-home multi-account, image generation, async questions, Daybreak.
- [Claude](./providers-claude.md) - Multi-account `CLAUDE_CONFIG_DIR`, idle compaction, skills, MCP OAuth, Claude in Chrome, OpenRouter.
- [Grok Build](./providers-grok.md) - SDK sign-in, existing threads, MCP/plugins, and permissions.
- [Antigravity](./providers-antigravity.md) - Managed runtime, Google/Vertex sign-in methods, skills, and quotas.
- [OpenCode](./providers-opencode.md) - OpenCode 1.x/2.x, local vs. external servers, compaction, and approvals.
- [Pi](./providers-pi.md) - Pi setup, extensions, thinking/speed tiers, and folder trust.
- [Muse Code](./providers-muse.md) - Muse CLI, `META_API_KEY`, and limitations.
- [CommandCode](./providers-commandcode.md) - CommandCode CLI setup and sign-in.
- [ACP providers](./providers-acp.md) - ACP Registry agents and local ACP commands.

### Integrations and secrets

- [Outside agents](./outside-agents.md) - Connecting Claude Code, Codex, ChatGPT, or bots to Harp over MCP, plus `t3 thread` host scripting.
- [Secrets](./secrets.md) - 1Password CLI references and private in-thread agent secret cards.
- [1Password service account](./secrets-1password-service-account.md) - Headless 1Password setup with a service account token.
- [1Password Connect](./secrets-1password-connect.md) - Headless 1Password setup with a Connect server.

### Operations, monitoring and admin

- [Running Harp in the background](./background-service.md) - Background user service, `service.env`, Linux OOM protection, and `t3 doctor`.
- [Updating Harp](./updating.md) - Updating desktop, servers, and providers, and restart continuation.
- [Usage and limits](./usage.md) - Token/cost tracking, custom model pricing, pooled subscription quotas, CLIProxyAPI hubs, and HTTP quota sources.
- [Maintenance, power, and diagnostics](./diagnostics.md) - Background activity profiles, keep awake, Diagnostics UI, and `t3 trace`.
- [CLI reference (`t3`)](./cli.md) - Complete overview of `t3` subcommands.
- [Exporting diagnostics](./telemetry.md) - Sending traces, metrics, and logs to your own OpenTelemetry receiver.
- [Open source licenses](./open-source-licenses.md) - Viewing third-party license notices in the app.
