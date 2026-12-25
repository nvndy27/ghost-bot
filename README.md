<p align="center">
  <img src="apps/desktop/build/icon.svg" alt="Ghost Bot logo" width="88" height="88" />
</p>

<h1 align="center">Ghost Bot</h1>

<p align="center"><b>A local-first desktop workspace for AI conversations and project work.</b><br />
Claude Code, Codex, Antigravity and your own shell, side by side in your own projects.</p>

<p align="center">
  <a href="#windows"><img src="docs/badges/windows.svg" alt="Platform: Windows" height="28" /></a>
  <a href="#linux"><img src="docs/badges/linux.svg" alt="Platform: Linux" height="28" /></a>
  <img src="docs/badges/electron.svg" alt="Electron: 45" height="28" />
  <img src="docs/badges/typescript.svg" alt="TypeScript: Strict" height="28" />
  <br />
  <img src="docs/badges/node.svg" alt="Node.js: 24+" height="28" />
  <a href="docs/ARCHITECTURE.md"><img src="docs/badges/architecture.svg" alt="Architecture: Local-first" height="28" /></a>
  <a href="docs/PROGRESS.md"><img src="docs/badges/status.svg" alt="Status: In development" height="28" /></a>
  <a href="LICENSE-MIT"><img src="docs/badges/mit.svg" alt="License: MIT" height="28" /></a>
  <a href="LICENSE"><img src="docs/badges/apache.svg" alt="License: Apache 2.0" height="28" /></a>
</p>

<p align="center">
  <a href="#windows"><b>Cài trên Windows</b></a> ·
  <a href="#linux"><b>Cài trên Linux</b></a> ·
  <a href="https://github.com/nvndy27/ghost-bot/releases"><b>Releases</b></a> ·
  <a href="docs/KNOWN_ISSUES.md"><b>Known issues</b></a>
</p>

> [!NOTE]
> Every build is an early **pre-release** and is **not signed**. Newest builds are on [GitHub Releases](https://github.com/nvndy27/ghost-bot/releases).

## Cài đặt nhanh

### Windows

Mở **PowerShell** (không cần quyền Administrator) và chạy:

```powershell
irm https://raw.githubusercontent.com/nvndy27/ghost-bot/main/scripts/install.ps1 | iex
```

Lệnh này tải bản Windows x64 mới nhất từ Releases, kiểm tra SHA-256 với `SHA256SUMS` của cùng bản phát hành, rồi mở installer. Script nằm ở [scripts/install.ps1](scripts/install.ps1), đọc trước khi chạy nếu bạn muốn.

<details>
<summary>Từ Command Prompt (cmd), hoặc tải bằng tay</summary>

```bat
powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/nvndy27/ghost-bot/main/scripts/install.ps1 | iex"
```

Hoặc tải `GhostBot-Windows-<phiên bản>-x64-Setup.exe` và `SHA256SUMS` từ [Releases](https://github.com/nvndy27/ghost-bot/releases), so mã với `Get-FileHash .\GhostBot-Windows-*-x64-Setup.exe`, rồi chạy file `.exe`.

</details>

Cần [Git for Windows](https://git-scm.com/download/win) để dùng Git, và Claude Code đã đăng nhập để chat bằng gói Claude. The installer is per user; the Windows lane of the [CI workflow](https://github.com/nvndy27/ghost-bot/actions/workflows/ci.yml) builds and tests it. Do not disable SmartScreen. [What works on Windows and what does not](docs/WINDOWS.md).

### Linux

Fedora x86_64 only; other distributions and ARM are not verified. Trong terminal:

```bash
v=0.2.56
curl -fLO https://github.com/nvndy27/ghost-bot/releases/download/v$v/ghost-bot-v02-dev-$v-1.x86_64.rpm
curl -fLO https://github.com/nvndy27/ghost-bot/releases/download/v$v/SHA256SUMS
sha256sum --check --ignore-missing SHA256SUMS
sudo dnf install ./ghost-bot-v02-dev-$v-1.x86_64.rpm
```

Then open **Ghost Bot v0.2 Development** from the application menu. Đổi `v=` sang số trên [Releases](https://github.com/nvndy27/ghost-bot/releases) nếu có bản mới hơn.

<details>
<summary>What the RPM installs</summary>

The RPM installs as `ghost-bot-v02-dev` under `/opt/GhostBotV02Development`, beside any v0.1 install. It requires `bubblewrap`, a `/usr/bin/node` (Fedora `nodejs` or NodeSource), `git-core` and `util-linux`, and recommends `poppler-utils` (PDF preview), `gh` (Git push sign-in), `libsecret` (credential store) and `xdg-dbus-proxy` (Antigravity sandbox); `dnf` pulls them in unless `--setopt=install_weak_deps=False`. Run the app as a normal user with Electron's sandbox enabled.

</details>

Gặp lỗi khi cài? [Report an installation problem](https://github.com/nvndy27/ghost-bot/issues/new) with your OS, architecture and the exact error; do not attach credentials.

## Two workspaces, one app

| | |
| --- | --- |
| 💬 **Ghost Chat** | Talk to AI, organize conversations by project, and review results and permission requests. Switch provider or model without starting a new chat; available models and effort levels depend on the runtime. Queue another prompt while a response is streaming. |
| 🖥️ **Ghost Terminal** | Hands-on work. The project tree is on the left, the editor and terminal panes are in the center, and Git and output are on the right. Inspect registered projects and linked worktrees, browse recent commits, and edit supported text files with explicit confirmation. [Stage, unstage and commit](docs/V02_GIT_ACTIONS.md) in a supported primary checkout; guarded GitHub push works for eligible feature branches. |
| 🌐 **Browser** | Manual navigation to supported sites and local previews, with isolated sessions, not the cookies or signed-in profile of your usual browser. |

## What you can try today

| Build | Available | Not qualified |
| --- | --- | --- |
| **Windows x64** | Projects, Files, Git and Browser; PowerShell, Command Prompt, Git Bash and agent CLIs in split panes; Claude plan and Antigravity chat; API keys. Driven after installation in hosted Windows CI | Replies from a real account on Windows. Codex in Ghost Chat, Computer Use and Antigravity Workspace Auto are off. Git runs without a sandbox. |
| **Fedora x64 RPM** | Ghost Chat with ChatGPT (Codex) or Google AI (Antigravity) subscriptions, or API keys; Claude plan chat through your signed-in Claude Code; project Files, Git and Browser; **Claude Code, Codex, Antigravity, Bash and Fish in split panes in your own projects** | A Claude plan works only in Claude Code itself, not as chat bubbles. Programs stop when Ghost Bot closes. The terminal code has had no independent security review. |

See [tested scope and open issues](docs/KNOWN_ISSUES.md), [CI runs and test artifacts](https://github.com/nvndy27/ghost-bot/actions/workflows/ci.yml), and the [friends alpha checklist](docs/V02_FRIENDS_ALPHA.md).

## Providers and privacy

Ghost Bot has no central account or backend. Chats, project settings and local context stay on the machine; an external provider receives the prompt and context required for the request. Provider login and billing belong to the selected official provider. A Ghost Bot build does not include a subscription or API credits.

- **OpenAI Codex:** use the supported ChatGPT sign-in/runtime in **Settings → Accounts & usage**. Existing Fedora account and discovery were checked; on Windows, Codex runs in Ghost Terminal but not in Ghost Chat.
- **Google Antigravity:** the local official `agy` ACP path has been checked for subscription metadata and model discovery. After one successful connection, Ghost Bot revalidates the officially signed-in CLI on later launches. This does not remember Workspace Auto folder permissions. Available effort and permission levels depend on what the runtime actually supports.
- **Claude:** sign in once to Claude Code (`claude`) with your Claude Pro or Max plan. Then choose **Claude** in the Ghost Chat provider menu to chat in bubbles on that plan (text only, tools off), or press **Claude Code** in Ghost Terminal for the full CLI. Anthropic's terms for third-party apps are unclear; the risk is to your own account. **Claude API** in the same menu uses an API key instead. Ghost Bot is developed for Codex, Claude and Antigravity only; see the [provider matrix](docs/PROVIDER_MATRIX.md).

Your decision to trust a project for a human-operated shell does not give AI access. File edits and AI execution have separate permission and approval paths. See [security](docs/SECURITY.md) and [architecture](docs/ARCHITECTURE.md).

## Run from source

Install Git, Node.js 24+, and Corepack (or the pnpm version pinned in [package.json](package.json)). Use a normal user account; on Fedora GNOME/Wayland, keep Electron's sandbox enabled.

```bash
git clone --branch main https://github.com/nvndy27/ghost-bot.git
cd ghost-bot
corepack pnpm install --frozen-lockfile
corepack pnpm build
corepack pnpm --filter @ghost-bot/desktop exec electron dist-electron/main.js
```

<details>
<summary>Build the RPM yourself (needs <code>rpm-build</code>)</summary>

```bash
corepack pnpm package:rpm
sudo dnf install ./apps/desktop/release/v02-development/ghost-bot-v02-dev-*.x86_64.rpm
```

</details>

<details>
<summary>Try a real terminal without touching a real project (Linux)</summary>

```bash
./scripts/v02-platform workspace-fixture
```

Open **Ghost Terminal**, select the disposable checkout under **Register folder**, choose **Start embedded shell**, then select **Allow for This Session** or **Remember This Folder** in the native confirmation. Pick **System shell**, **Fish**, or **Bash** beside **New terminal**. Your choice applies to new panes only. **System shell** uses the Linux login shell when supported (Bash or Fish); otherwise it uses Bash. Ghostty is a separate terminal app, not an embedded shell. Type `pwd` and `echo ghost-ok` in the pane; then right-click it and choose **Split right**. The shell is real; the checkout and app profile are test-only. A window labelled **Offline terminal test** cannot connect to Codex or Antigravity. Do not register a personal directory in this walkthrough. See the [installed native-terminal gate](docs/NATIVE_TERMINAL_ACTIVATION.md) for the separate regular-project path.

</details>

## Develop and contribute

```bash
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm test
corepack pnpm -r --if-present test
```

[Roadmap](docs/ROADMAP.md) · [Progress and verification](docs/PROGRESS.md) · [Contributing](CONTRIBUTING.md) · [Report an issue](https://github.com/nvndy27/ghost-bot/issues/new)

Original code and documentation are dual-licensed under [MIT](LICENSE-MIT) or [Apache 2.0](LICENSE), at your option. Third-party content retains its own terms; see [NOTICE](NOTICE).
