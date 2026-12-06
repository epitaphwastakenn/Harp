# Outside agents

Agents that Harp did not start can work with an environment through its MCP
server. They can read projects and threads, start and message threads, and
check which providers and models are available. This covers Claude Code or
Codex in your own terminal and other agents that support MCP on this computer. Each agent signs
in once, and you choose what it may do.

## Get the MCP URL

Harp's server only listens on this computer, so outside agents must run here
too. The MCP URL is the local server's address followed by `/mcp`, for example:

```text
http://localhost:3773/mcp
```

The port is the one the running Harp server uses. Agents only send their
credentials to `localhost` or an `https` address, so `localhost` is the address
to use.

## Approve a sign-in

The first time an agent connects, it opens a sign-in page on the environment.
The page names the agent and where its access goes:

- Approval returns to a `localhost` address on this computer.

Only approve a sign-in you just started. To approve, enter a pairing code from
`t3 auth pairing create --scope orchestration:read --scope orchestration:operate` run on this computer. A
browser already signed in to the environment with permission to manage access
can approve without a code.

Then choose what the agent may do:

- **Read only** is the default. The agent can read projects and threads and see
  the available providers and models. It cannot change anything.
- **Supervised** through **Full access** also let it start, message and stop
  threads in every project. A thread it starts or steers cannot run with more
  permissions than the mode you chose. Managing [workflow runs](./workflows.md) or using
  approval-skipping agent modes requires **Full access**.

## What outside agents can call

Some tools only work for an agent running inside a Harp thread, because they act
as that thread: subagents, secret requests, rendered HTML, the browser preview,
devices, and worktree handoff. They still appear in an outside agent's tool
list, but calling one returns an error saying it needs an agent running inside
Harp.

- To hand off work, start a thread with `t3_thread_launch`, then follow it with
  `t3_thread_wait` or `t3_thread_read`, instead of `create_threads` or
  `delegate_task`.
- Tools that default to the caller's own project or thread need an explicit
  `projectId` or `threadId`.
- To list threads across projects, call `t3_thread_list` with
  `allProjects: true`, or use `t3_thread_search`.

## Claude Code

```sh
claude mcp add --transport http t3 http://localhost:3773/mcp
claude mcp login t3
```

`claude mcp login` opens the sign-in page in your browser. On a machine
without a browser, add `--no-browser`, open the printed URL elsewhere, and
paste the final URL back when asked. `claude mcp list` shows `t3` as connected
once you approve.

## Codex

```sh
codex mcp add t3 --url http://localhost:3773/mcp
codex mcp login t3
```

`codex mcp login --no-browser` prints the sign-in URL instead of opening it.
`codex mcp list` shows `t3` with OAuth once you approve.

## Other agents and bots

Any agent on this computer that supports MCP servers over HTTP with OAuth can connect. Give
it the MCP URL and choose OAuth, and the agent finds the sign-in settings itself.
Agents without OAuth support cannot connect.

## Scripts on the host

On the machine that runs the environment, `t3 thread` uses the same tools
without a sign-in:

```sh
id=$(t3 thread start . "Find why the tests are slow")
t3 thread send "$id" "Now fix it" --wait
t3 thread show "$id"
t3 thread list
```

`.` means the project that contains the current folder, or a git worktree of
its repository; a project id also works. A new thread uses the project's
default model and permission mode, and runs in the project folder unless you
pass `--worktree <base-branch>`. `send` never interrupts: a busy thread gets
the message as its next turn. Pass `-` as the message to read it from stdin.
You can also pass `--title` or `--generate-title`, `--provider <id> --model <slug>`, and
`--option id=value` (for example `reasoningEffort=high` for Codex or `effort=high` for Claude).

`--wait` prints the agent's reply. It exits 1 when the run fails or stops, and
2 when the agent waits for an answer you give in the app. Add `--json` for a
result that always includes the thread id.

## Remove an agent

Approved agents are signed-in sessions; list them with `t3 auth session list` and revoke one to cut off
its access immediately. A sign-in lasts 30 days;
after that the agent asks you to approve it again.
