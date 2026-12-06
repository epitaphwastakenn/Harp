# Antigravity

Harp runs Google's official Antigravity ACP agent on your selected environment.
Harp manages its own CLI installation and sign-in, separate from your terminal or IDE. Google controls
which models and account access are available through this agent.

## Set up Antigravity

Open **Settings > Providers**, choose the environment that runs
your project, and enable Antigravity. Install its runtime there, then choose
**Sign in** and complete the browser sign-in. Wait for Harp to confirm
account access and load models before starting a thread.

Installation continues if you leave settings or reconnect. Setup requires
permission to operate the environment; update an older server if it does not offer
Antigravity setup.

### Sign in from a remote device

Google returns to a `127.0.0.1` address. It can finish directly when your browser is
on the environment's machine. From another device, the final page will usually
fail to load because the sign-in listener is on the environment.

Copy the full return address, including everything after `?`, into the return URL
field in the client where you started sign-in, then choose
**Continue**. Keep the original address; do not replace it with the server's
hostname. Only that Harp sign-in session can finish the attempt. If it expires,
retry sign-in and use the new link.

The return URL contains a temporary sign-in code. Paste it only into the setup
field. A successful callback page alone does not confirm account access; wait for
Harp's confirmation.

### Other sign-in methods

Choose **Sign-in method** in the Antigravity provider settings:

| Method                     | Credentials                                                                                  |
| -------------------------- | -------------------------------------------------------------------------------------------- |
| Google account             | Personal Google sign-in in the browser                                                       |
| Gemini Enterprise          | Browser sign-in, GCP project, and GCP location                                               |
| Gemini API key             | API key; choose Connect without a browser                                                    |
| Agent Platform / Vertex AI | API key, or GCP project and location with Application Default Credentials on the environment |

The environment stores the Antigravity API key outside its settings file, and
clients only see whether one is saved. The agent uses the method and credentials selected for this instance;
ambient `GEMINI_API_KEY` and Google credential variables do not override them.
Changing the method stops the instance's sessions. Sign out before replacing an
account.

## Runtime installation

Managed installation supports Apple Silicon and Intel macOS, Linux x64 or ARM64
with glibc or musl, and Windows x64 or ARM64. Allow at least 1.25 GiB of free disk
space for downloading and staging an update.

### Use a manual installation

Install [Antigravity CLI](https://antigravity.google/docs/getting-started) on the environment.
Set **Binary path** to its `agy` executable and update it yourself.
Leave the field blank to use the managed runtime, or a compatible executable on
`PATH` if no managed runtime is installed.

## Update the managed runtime

An outdated managed runtime updates with your other providers from the sidebar **Update** button
(see [Updating](./updating.md)), or choose **Update Antigravity** in provider settings when an
update is available. Harp requires Antigravity 1.5.1 or newer; 1.5.22 or newer is recommended. Harp checks Google's CLI release channel while provider update checks
are enabled. Installing or reinstalling also checks that channel. Updates keep
your profile and existing runtime available if the new release fails validation.

Updating an older 1.4.5 installation migrates it to the native CLI. You may need to
sign in again after migration. Threads already running finish with their original
runtime; new sessions use the updated release. Custom binary paths keep using the
executable you selected.

## Models and threads

The model list comes from your Antigravity account and can differ from other
Antigravity apps. A model that Antigravity offers at several reasoning levels
appears once; pick the level with the reasoning slider in the model picker. A
resumed thread keeps its selected model. If access to that model ends, select
another available model before continuing.

Antigravity creates empty `.gemini/skills` and `.agents/skills` folders in the
workspace when a session starts. Git does not track empty folders, so they never
appear in commits.

Use Antigravity's native `/plan` command for planning. Harp's separate Plan mode
is unavailable. Tool approvals follow [Permission modes](./permission-modes.md).
Questions with fixed choices still need one of the offered answers, even in
**Full access**.

Harp keeps conversation history and file diffs, but Antigravity cannot rewind
its own conversation. **Edit from here** starts a fresh Antigravity session with the kept
conversation history.

Send `/compact` to summarize the conversation when your runtime supports it, or `/clear` when you
need a fresh context.

### Skills and attachments

Put project skills in `.agents/skills`. Harp also reads `.gemini/skills` and the
legacy `.agent/skills` directory. Among these project locations, the first copy
wins in this order: `.gemini/skills`, `.agents/skills`, `.agent/skills`. See
[commands and skills](./composer.md#commands-and-skills) for invoking them.

Skills for every project go in `~/.gemini/config/skills` or
`~/.gemini/antigravity-cli/skills`. To include `~/.agents/skills`, list it in
`~/.gemini/config/skills.json` or `.agents/skills.json`.

Servers in `~/.gemini/config/mcp_config.json` are available in Antigravity threads. A new session
waits up to 5 seconds for them to start before the first turn, so a broken server delays it. While
that file lists servers, Antigravity does not write titles or commit messages, so Harp uses another
provider for them when one is ready.

Images and audio go directly to the model; PDFs and text files load as documents. Videos and other
files are passed as a saved file path for the agent to inspect with its tools (supported videos go
natively to Gemini models).

### Subagents

Antigravity groups subagent activity into batches. You cannot open or control
individual subagents, and an idle batch does not confirm that every child
succeeded. See [agent work](./thread-sidebar.md#inspect-agent-work) for where to
inspect activity.

## Accounts and removal

Add an Antigravity provider instance for each Google account in
**Settings > Providers** on web or desktop. Each has its own sign-in; downloaded
runtimes are shared on the environment.

| Action                    | Effect                                                            |
| ------------------------- | ----------------------------------------------------------------- |
| Disable                   | Stops the instance's sessions and keeps its Google sign-in.       |
| Sign out                  | Stops the instance's sessions and removes its saved Google login. |
| Remove downloaded runtime | Removes the shared installation and keeps Google credentials.     |

All three keep thread history and workspace files. Sending `/logout` by itself in
a thread signs out its instance, including stopping that instance's other sessions.
Sign out, then sign in again to replace an account.

Before removing a managed runtime, disable its instances and cancel any active
installation. Clear any explicit binary path pointing into that runtime. Removal
is refused while the runtime is in use.

## Run a native goal

When your Antigravity runtime offers `/goal`, send `/goal` followed by a verifiable
objective. Antigravity keeps working until it completes the goal or you cancel it.
If you still use the older 1.4.5 runtime, update Antigravity in provider settings,
then refresh provider status.

Use Stop to interrupt a running goal, then ask Antigravity to stop pursuing it
before starting more work. Ordinary follow-ups wait until the running turn ends.
Harp does not support Antigravity goal status, pause, resume, or clear commands.

## Check access and troubleshoot

Open **Usage > Limits** to see the remaining Gemini and shared Claude/GPT allowances
for Google sign-ins. Each group has separate five-hour and weekly limits and reset
times. Limits refresh with provider status and include usage outside Harp.

A server restart keeps your Google sign-in. The provider shows the saved account
until a session, a refresh, or a sign-out reports something new.

To check access and reload models, use **Refresh provider status** in provider
settings. If asked to sign in again, use provider settings.

If Google reports `SUBSCRIPTION_REQUIRED`, an account restriction, or a usage limit,
follow the provider's message and any retry time. See [Google's account plans][plans]
for eligibility.

Harp connects Antigravity to Google over IPv4 first and uses IPv6 only when IPv4
fails, so a network with broken IPv6 does not stall it. A proxy set in `HTTPS_PROXY` is
used as is. On Windows, Antigravity also trusts the certificates Windows trusts, so
antivirus HTTPS scanning or a company certificate does not block it.

Antigravity unpacks its files each time it starts. Antivirus scanning can make that take
a minute or more; Harp waits and says so. Once it is running, if sign-in does not
answer within 30 seconds, Harp restarts it once and sign-in retries on its own. A busy
model can take a few minutes to start answering a message: after 30 seconds the turn
notes that Antigravity is still waiting, and only after 3 minutes with no answer does
Harp restart it and ask you to send your message again. When sign-in fails because of the
network, Harp names the cause it finds, such as intercepted HTTPS, a wrong clock or
a DNS failure.

To get a report to send to whoever helps you, choose **Diagnostics** next to the
Antigravity account in **Settings > Providers** on web or desktop, or run
`t3 antigravity diagnose`. It checks DNS, IPv4 and IPv6, HTTPS certificates, the proxy
and the clock, starts Antigravity once with a throwaway profile, and never includes
passwords, tokens or email addresses.

If a turn says Antigravity has sent nothing for 5 minutes, press **Stop**. Stop restarts
Antigravity, and your next message continues the same conversation.

[registry]: https://github.com/agentclientprotocol/registry/blob/main/antigravity-acp/agent.json
[plans]: https://antigravity.google/docs/plans
