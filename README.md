<p align="center">
  <a href="https://github.com/ahmeterdgn/uzterm/releases/latest"><img src="docs/banner.png" alt="UzTerm: the terminal that never loses a session. Run Claude Code, Codex, Gemini CLI and OpenCode side by side, on all your accounts, with every limit in view."></a>
</p>

<p align="center">
  <a href="../../releases/latest"><img src="https://img.shields.io/github/v/release/ahmeterdgn/uzterm?label=release&color=7CB4FF" alt="Release"></a>
  <img src="https://img.shields.io/badge/macOS-13%2B-black?logo=apple" alt="macOS 13+">
  <img src="https://img.shields.io/badge/Linux-preview-FCC624?logo=linux&logoColor=black" alt="Linux (preview)">
  <img src="https://img.shields.io/badge/Windows-preview-0078D4" alt="Windows (preview)">
  <img src="https://img.shields.io/badge/license-MIT-3DDC97" alt="MIT">
  <img src="https://img.shields.io/badge/language-EN%20%7C%20TR-FFBE7D" alt="EN | TR">
</p>

<p align="center">
  <a href="https://github.com/ahmeterdgn/uzterm/releases/latest/download/UzTerm-arm64.dmg"><img src="https://img.shields.io/badge/Download-Apple%20Silicon-7CB4FF?style=for-the-badge&logo=apple&logoColor=white" alt="Download for Apple Silicon"></a>
  &nbsp;
  <a href="https://github.com/ahmeterdgn/uzterm/releases/latest/download/UzTerm-x64.dmg"><img src="https://img.shields.io/badge/Download-Intel-8FD0FF?style=for-the-badge&logo=apple&logoColor=white" alt="Download for Intel"></a>
  <br>
  <a href="https://github.com/ahmeterdgn/uzterm/releases/latest/download/UzTerm-Setup-x64.exe"><img src="https://img.shields.io/badge/Download-Windows-0078D4?style=for-the-badge" alt="Download for Windows"></a>
  &nbsp;
  <a href="https://github.com/ahmeterdgn/uzterm/releases/latest/download/UzTerm-x86_64.AppImage"><img src="https://img.shields.io/badge/Download-Linux-FCC624?style=for-the-badge&logo=linux&logoColor=black" alt="Download for Linux"></a>
</p>

<p align="center"><a href="https://ahmeterdgn.github.io/uzterm/"><b>Website</b></a> · <a href="https://ahmeterdgn.github.io/uzterm/docs/index.html"><b>Docs</b></a> · <a href="#türkçe">Türkçe ↓</a></p>

---

## Why UzTerm?

You have three agents running, a dev server in a fourth pane, and two Claude accounts because one hits its limit by Wednesday. Then the terminal window closes, or the Mac restarts for an update, and everything is gone: the scrollback, the panes, and which conversation was running where.

In UzTerm the shells don't belong to the window. A small background service owns them, and the window only shows them. Close it and open it again, and every tab is where you left it. After a reboot, each pane comes back with its output, and agents pick up their conversations again.

And when you step away, they can still reach you: UzTerm tells your phone when an agent finishes or asks something, and you answer from there.

## Features

- **Sessions that outlive the window.** Close the window, quit, crash, update or reboot: tabs, splits, scrollback and working folders come back. Agents that were running are resumed with their conversation id (`claude --resume …`, `codex resume …`).
- **Eight agents.** Claude Code, Codex, Gemini CLI, OpenCode, Antigravity CLI (`agy`), Grok Build, GitHub Copilot CLI and Cursor CLI. UzTerm recognizes each in a pane, shows whether it is working or waiting for you, resumes its conversation after a restart (`gemini --resume …`, `opencode --session …`, `copilot --resume …`) and gives it the agent tools below. They show up in *New agent* as soon as they are installed; OpenCode panes also show what their conversation cost.
- **Waiting for you.** Every agent that stopped for a permission, a question or because it finished is listed at the top of the sidebar, longest waiting first. `⌘J` jumps to the next one.
- **Hand the work to another agent.** A Claude Code or Codex conversation can move to Codex, Gemini, Copilot or any other agent: UzTerm writes a brief (the task, later requests, the last summary, what was done, the last replies) and the new agent starts from it in the same pane.
- **A separate branch for each agent.** Tick *Work on a separate branch* in *New agent* and the agent works in its own git worktree. `⇧⌘E` shows what it changed as a diff; commit, merge it back or delete the branch from there.
- **Every account, side by side.** Each Claude Code account is its own config folder, so you can run Personal, Work and Client next to each other in the same window. Codex (ChatGPT) accounts, plain shells and custom commands too. *Add account* creates the folder, opens a tab to log in and, if you like, adds a shell command such as `claude-work` to `~/.zshrc`.
- **Move a conversation to another account, any time.** One click on a pane's account (or `⇧⌘S`) and the conversation stops there and picks up on the account you choose, with all its history, in the same pane. No need to wait for a limit. Turn on **auto switch** and a Claude Code conversation that stops on an account past the usage you set moves to the account with the most room by itself; if the limit cut it off mid-task, it is told to carry on.
- **Agents can use the terminal.** Claude Code, Codex, Gemini CLI and OpenCode running in a pane get UzTerm's own tools: list the panes, read another pane's screen, type into it, open a pane beside them for a dev server or a second agent, wait until it is ready and close what they opened. Ask *"start the dev server beside you and fix the errors it prints"* or *"ask Codex in pane 3 to review this diff and wait for its answer"*. UzTerm adds itself to every account as an MCP server; turn it off in **Settings → Agents**.
- **Answer your agents from your phone.** Connect a Telegram bot (made with @BotFather in a minute) and pair it with a code from **Settings → Notifications**. When an agent finishes or stops to ask something while you are away, the message shows its screen with **1 / 2 / 3 / Esc** buttons; reply to the message and your text is typed into that pane. `/list`, `/screen 2`, `/send 2 run the tests too`, `/stop 2` and `/limit` work from the chat. Only the paired chat is listened to.
- **What each conversation costs.** Every agent pane shows what its conversation has spent so far, at API prices, with input, output and cache tokens, subagents, the model and how full the context is on hover. Read from Claude Code's, Codex's and OpenCode's own records.
- **Fork a conversation.** `⇧⌘K` opens a copy of a Claude Code conversation beside it, on the same or another account, to try another approach while the original goes on.
- **Limits at a glance.** The 5-hour and weekly limits of every account, live: in the sidebar, in the status bar and on the Usage page, with reset times and the tokens used on this Mac. At the current pace UzTerm tells you when a window will fill (*"full at 16:40"*) and warns you before it does. If a limit stops an agent and no other account has room, the pane waits for the reset and then tells the agent to carry on.
- **Notifications from any program.** Programs that send OSC 9, 777 or 99 notifications (a build script, `printf '\e]9;done\a'`) get a desktop notification. With **ntfy** turned on, finished and waiting agents also reach your phone through the ntfy app, no account needed.
- **Session vault.** Every conversation of every account in one searchable list (titles, prompts, folders). Read it, then **Resume**, **Resume in split**, **Fork** or export it as Markdown.
- **Agent-aware.** Each pane knows which account and agent runs in it and whether it is working or waiting for you. You get a notification when an agent finishes, and when it stops to ask for a permission or an answer (its dot turns red). The sidebar groups sessions by project.
- **Folders in the sidebar.** Drag a session onto another to group them, drag folders into folders, reorder anything. Sessions that close stay in their folder: the folder's play button starts them again, resumes their conversations and opens the whole folder in one tab. `⇧⌘F` searches sessions by name, folder, account or conversation.
- **Images for Claude.** Drop images or files on a terminal, paste files copied in Finder or a screenshot from the clipboard: they go in as a paste, so Claude Code and Codex attach them.
- **Splits that stay out of your way.** Split right or down, or pick a 2, 3, 4 or 6 pane layout. Drag a pane by its header to move or swap it, or drop it on another tab. Double-click a pane header to give it the whole tab. Send a pane back to a tab of its own with its header button or by dropping it on the tab bar; click a tab's pane count to give every pane its own tab. Double-click any tab, pane or folder to rename it.
- **A calm screen by default.** The sidebar lists the sessions and the title bar names the open one; the status bar shows who is working, the folder, and only what needs a look (a heavy process, a long conversation, a limit past your warning level). Every other figure is on hover. Turn on tabs and the detailed view in Settings → General.
- **Click paths and links.** `⌘`-click a file path in any output (`Read(/tmp/shot.png)`, `src/app.ts:12`) to open it in its app, a folder in Finder; web links open in the browser. Programs and scripts are only shown in Finder, never run.
- **Find in the terminal.** Live match count, match case, whole word and regex, with `⌘G` / `⇧⌘G` to step through.
- **Updates itself.** New versions download in the background and go in when you quit or while UzTerm is in the background; your sessions keep running through it.
- **Themes with a sky behind them.** 20 themes: 8 Uzmoon space themes, each with its own scene (moon, aurora, nebula, orbit, comet…), quiet originals and well-known classics (Dracula, Nord, Tokyo Night, Catppuccin, Gruvbox…). Follow the system's light and dark mode, or set your own background picture with strength, blur and opacity.
- **Type the way you like.** Font picker with the fonts you have installed, weight, line height, letter spacing, cursor style, padding, dimmed inactive panes. WebGL rendering.
- **macOS, Linux and Windows.** Linux (AppImage, deb) and Windows builds are a preview: shortcuts move to Ctrl+Shift there and updates are announced rather than installed.
- **Settings in six plain groups:** General, Appearance, Terminal, Agents, Notifications, System.
- **English and Turkish**, following your system's language or set by hand.

<p align="center">
  <img src="docs/screenshots/agents.png" alt="Claude Code, Codex, Gemini CLI and OpenCode working side by side in one tab">
  <br><sub>Four agents in one tab: Claude Code, Codex, Gemini CLI (waiting for a permission) and OpenCode</sub>
</p>

<table>
  <tr>
    <td><img src="docs/screenshots/usage.png" alt="Usage and limits of every account"></td>
    <td><img src="docs/screenshots/vault.png" alt="Session vault"></td>
  </tr>
  <tr>
    <td align="center"><sub>Usage & limits of every account</sub></td>
    <td align="center"><sub>Session vault: search, read, resume</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/settings.png" alt="Appearance settings with themes and live preview, in six groups">
  <br><sub>Appearance: 20 themes, scenes, your own background, live preview</sub>
</p>

## Install

1. Download the DMG for your Mac: **[Apple Silicon (M1–M5)](https://github.com/ahmeterdgn/uzterm/releases/latest/download/UzTerm-arm64.dmg)** or **[Intel](https://github.com/ahmeterdgn/uzterm/releases/latest/download/UzTerm-x64.dmg)**.
2. Open it and drag **UzTerm** to **Applications**.
3. The app is not notarized by Apple, so the first time you open it macOS stops it. Open **System Settings → Privacy & Security**, scroll down and click **Open Anyway**. Or run this once in a terminal:

   ```sh
   xattr -dr com.apple.quarantine /Applications/UzTerm.app
   ```

From then on UzTerm updates itself. It looks for a new version every hour and downloads it in the background. The update goes in when you quit, or after UzTerm has been in the background for 15 minutes (the new version opens without taking the focus), and your sessions keep running through it. To install sooner, click **Restart to update** at the bottom of the sidebar. Turn automatic updates off in **Settings → System** and UzTerm only tells you a new version is out; you download it and restart when you like.

### Linux and Windows (preview)

- **Windows:** run **[UzTerm-Setup-x64.exe](https://github.com/ahmeterdgn/uzterm/releases/latest/download/UzTerm-Setup-x64.exe)**. It is not signed, so SmartScreen may warn: **More info → Run anyway**. The default shell is PowerShell.
- **Linux:** **[UzTerm-x86_64.AppImage](https://github.com/ahmeterdgn/uzterm/releases/latest/download/UzTerm-x86_64.AppImage)** (`chmod +x` and run it) or **[UzTerm-amd64.deb](https://github.com/ahmeterdgn/uzterm/releases/latest/download/UzTerm-amd64.deb)** (`sudo apt install ./UzTerm-amd64.deb`).
- App shortcuts use **Ctrl+Shift** there, so plain Ctrl keys stay with the terminal: ⌘D → Ctrl+Shift+D, ⇧⌘D → Ctrl+Alt+Shift+D, copy and paste are Ctrl+Shift+C / V. The 2·3·4·6 layouts are in the tab bar's layout menu.
- These builds don't update themselves yet: UzTerm tells you when a new version is out and opens its page.

UzTerm finds the Claude Code and Codex accounts already on your Mac on first launch. To run agents you need at least one of [Claude Code](https://docs.anthropic.com/en/docs/claude-code), the [Codex CLI](https://github.com/openai/codex), [Gemini CLI](https://github.com/google-gemini/gemini-cli), [OpenCode](https://opencode.ai), Antigravity CLI, Grok Build, [GitHub Copilot CLI](https://github.com/github/copilot-cli) or [Cursor CLI](https://cursor.com/cli) installed. Without them, UzTerm is a regular terminal that keeps its sessions.

## Keyboard shortcuts

| Action | Keys | Action | Keys |
| --- | --- | --- | --- |
| New agent | `⌘N` | Command palette | `⌘P` |
| New tab | `⌘T` | Toggle sidebar | `⌘B` |
| Split right | `⌘D` | Vault | `⇧⌘O` |
| Split down | `⇧⌘D` | Usage | `⇧⌘U` |
| Layout: 2 · 3 · 4 · 6 panes | `⌥⌘2` `⌥⌘3` `⌥⌘4` `⌥⌘6` | Accounts | `⇧⌘A` |
| Next pane | `⌘]` | Settings | `⌘,` |
| Next / previous tab | `⇧⌘]` `⇧⌘[` | Find | `⌘F` |
| Rename pane | `⇧⌘R` | Clear | `⌘K` |
| Maximize pane | `⇧⌘↩` | Find next / previous | `⌘G` `⇧⌘G` |
| Close pane | `⌘W` | Font size | `⌘=` `⌘-` `⌘0` |
| Switch account | `⇧⌘S` | Fork conversation | `⇧⌘K` |
| Search sessions | `⇧⌘F` | Pane to its own tab | `⇧⌘T` |
| Each pane its own tab | `⌥⇧⌘T` | Agent waiting for you | `⌘J` |
| Show changes (diff) | `⇧⌘E` | | |

On Linux and Windows: ⌘ → Ctrl+Shift, ⇧⌘ → Ctrl+Alt+Shift; tab numbers, font size and settings stay on plain Ctrl.

## How it works

- The window is an Electron app with [xterm.js](https://xtermjs.org) (WebGL) on screen. The shells run in **`uzterm-daemon`**, a small background process that holds every pty ([node-pty](https://github.com/microsoft/node-pty)) and talks to the window over a Unix socket (a named pipe on Windows).
- Closing or crashing the window doesn't touch the daemon. The next window attaches to it and gets each screen back exactly as it was.
- The daemon writes each session's scrollback to disk. After a reboot, sessions come back with their output, and the agents that were running are started again with `--resume` and the conversation id they had.
- Agents are recognized by process, and their conversation id and working/waiting state come from each agent's own files (Claude Code's session registry, for example) or from what the agent reports to the terminal (Gemini's window title, OSC 7501 from Antigravity, Copilot and Grok), so nothing is injected into your shell.
- Separate branches are git worktrees in `~/.uzterm/worktrees/<repo>/<name>` on branch `uz/<name>`; handover briefs are Markdown files in `~/.uzterm/handovers`.
- Quitting UzTerm with `⌘Q` leaves your sessions running in the background. To stop them all, use **Settings → System → Stop all sessions and quit**.
- The agent tools are a small MCP server that UzTerm's own binary runs. UzTerm registers it with every Claude Code account (`claude mcp add -s user uzterm`) every Codex home (`[mcp_servers.uzterm]` in `config.toml`), Gemini CLI (`mcpServers` in `~/.gemini/settings.json`), OpenCode (`mcp` in `~/.config/opencode/opencode.json`), Antigravity (`~/.gemini/config/mcp_config.json`), Grok Build (`[mcp_servers.uzterm]` in `~/.grok/config.toml`), Copilot CLI (`~/.copilot/mcp-config.json`) and Cursor CLI (`~/.cursor/mcp.json`, only when the CLI is installed, since the Cursor editor reads it too). Gemini CLI only starts it in folders you trust. It finds the pane it runs in from its parent processes and passes each call to the app over a socket only you can open. Started outside UzTerm, it offers no tools.
- Everything UzTerm keeps is in `~/.uzterm`.

## Privacy

No account, no telemetry, no analytics. UzTerm makes two kinds of requests on its own, and more only if you turn on Telegram or ntfy. One is the update check: it asks GitHub for the latest UzTerm release every hour, without sending anything about you or your Mac. The other is the limits check for Claude accounts. It goes straight from your Mac to Anthropic with that account's own login, which is read from the macOS keychain and never stored or sent anywhere else. Codex limits are read from local session files. Your conversations stay where each agent keeps them, and UzTerm only reads them. Moving or forking a conversation to another account copies its file between the two accounts' folders on your Mac.

The **agent tools** never leave your computer: the agents talk to UzTerm over a local socket only your user can open.

**Telegram** is off until you turn it on. Then UzTerm talks only to Telegram's API with your bot's token, and only to the chat you paired. Its messages carry the pane's name, project, account and (unless you turn it off) the last lines of its screen, so they pass through Telegram's servers. The token stays in UzTerm's settings on your computer.

**ntfy** is off until you turn it on. Then notifications (the pane's name, project and the notification's text) are posted to the ntfy server you set, `ntfy.sh` unless you change it, on a topic UzTerm makes up at random. Anyone who knows the topic name can read it, so keep it to yourself, or run your own ntfy server.

## Build from source

Requires Node.js 22 or later. On Linux, node-pty compiles during install, so you need `python3`, `make` and `g++`.

```sh
git clone https://github.com/ahmeterdgn/uzterm.git
cd uzterm
npm install        # also fixes node-pty permissions and patches xterm's WebGL renderer
npm run dev        # run with hot reload
npm test           # unit tests plus end-to-end daemon tests with real shells
npm run dist       # DMGs for Apple Silicon and Intel in dist/ (on macOS)
npm run dist:linux # AppImage and deb (on Linux)
npm run dist:win   # installer (on Windows)
```

## License

[MIT](LICENSE) © [Uzmoon](https://uzmoon.com)

UzTerm is an independent project and is not affiliated with Anthropic, OpenAI, Google, xAI, GitHub, Anysphere (Cursor) or the OpenCode project. Claude, Claude Code, ChatGPT, Codex, Gemini, Antigravity, Grok, GitHub Copilot, Cursor and OpenCode are trademarks of their owners.

---

<a name="türkçe"></a>
<p align="center">
  <a href="https://github.com/ahmeterdgn/uzterm/releases/latest"><img src="docs/banner-tr.png" alt="UzTerm: oturumlarını asla kaybetmeyen terminal. Claude Code, Codex, Gemini CLI ve OpenCode ajanlarını tüm hesaplarında yan yana çalıştır, her limit gözünün önünde."></a>
</p>

<p align="center">
  <a href="https://github.com/ahmeterdgn/uzterm/releases/latest/download/UzTerm-arm64.dmg"><img src="https://img.shields.io/badge/%C4%B0ndir-Apple%20Silicon-7CB4FF?style=for-the-badge&logo=apple&logoColor=white" alt="Apple Silicon için indir"></a>
  &nbsp;
  <a href="https://github.com/ahmeterdgn/uzterm/releases/latest/download/UzTerm-x64.dmg"><img src="https://img.shields.io/badge/%C4%B0ndir-Intel-8FD0FF?style=for-the-badge&logo=apple&logoColor=white" alt="Intel için indir"></a>
  <br>
  <a href="https://github.com/ahmeterdgn/uzterm/releases/latest/download/UzTerm-Setup-x64.exe"><img src="https://img.shields.io/badge/%C4%B0ndir-Windows-0078D4?style=for-the-badge" alt="Windows için indir"></a>
  &nbsp;
  <a href="https://github.com/ahmeterdgn/uzterm/releases/latest/download/UzTerm-x86_64.AppImage"><img src="https://img.shields.io/badge/%C4%B0ndir-Linux-FCC624?style=for-the-badge&logo=linux&logoColor=black" alt="Linux için indir"></a>
</p>

<p align="center"><a href="https://ahmeterdgn.github.io/uzterm/tr/index.html"><b>Web sitesi</b></a> · <a href="https://ahmeterdgn.github.io/uzterm/tr/docs/index.html"><b>Belgeler</b></a></p>

## Neden UzTerm?

Üç ajan çalışıyor, dördüncü panelde geliştirme sunucusu açık; iki Claude hesabın var çünkü biri çarşambaya limite dayanıyor. Sonra terminal penceresi kapanıyor ya da Mac güncelleme için yeniden başlıyor ve her şey gidiyor: çıktılar, paneller, hangi sohbetin nerede çalıştığı.

UzTerm'de kabuklar pencereye ait değil. Onları küçük bir arka plan servisi tutar, pencere yalnızca gösterir. Kapatıp yeniden aç, her sekme bıraktığın yerde. Bilgisayar yeniden başladıktan sonra her panel çıktısıyla geri gelir, ajanlar sohbetlerine kaldıkları yerden devam eder.

Bilgisayardan kalktığında da sana ulaşırlar: bir ajan işini bitirince ya da bir şey sorunca UzTerm telefonuna haber verir, cevabı oradan verirsin.

## Özellikler

- **Pencereden uzun yaşayan oturumlar.** Pencereyi kapat, uygulamadan çık, çöksün, güncelle ya da yeniden başlat: sekmeler, bölünmüş paneller, çıktılar ve çalışma klasörleri geri gelir. Çalışan ajanlar sohbet kimlikleriyle devam ettirilir (`claude --resume …`, `codex resume …`).
- **Sekiz ajan.** Claude Code, Codex, Gemini CLI, OpenCode, Antigravity CLI (`agy`), Grok Build, GitHub Copilot CLI ve Cursor CLI. UzTerm her birini panelde tanır, çalıştığını ya da seni beklediğini gösterir, yeniden başlatmadan sonra konuşmasına devam eder (`gemini --resume …`, `opencode --session …`, `copilot --resume …`) ve ona aşağıdaki ajan araçlarını verir. Kurulur kurulmaz *Yeni ajan*'da görünürler; OpenCode panelleri konuşmanın maliyetini de gösterir.
- **Seni bekleyenler.** İzin, soru ya da işini bitirdiği için duran her ajan kenar çubuğunun en üstünde, en uzun bekleyen önce listelenir. `⌘J` sıradakine götürür.
- **İşi başka bir ajana devret.** Bir Claude Code ya da Codex konuşması Codex'e, Gemini'ye, Copilot'a ya da başka bir ajana geçebilir: UzTerm bir özet yazar (görev, sonraki istekler, son özet, yapılanlar, son cevaplar) ve yeni ajan aynı panelde oradan başlar.
- **Her ajana ayrı dal.** *Yeni ajan*'da *Ayrı bir dalda çalışsın*'ı işaretle, ajan kendi git worktree'sinde çalışsın. `⇧⌘E` ne değiştirdiğini diff olarak gösterir; oradan commit et, ana dala birleştir ya da dalı sil.
- **Tüm hesapların yan yana.** Her Claude Code hesabı kendi ayar klasörüdür; Kişisel, İş ve Müşteri hesaplarını aynı pencerede yan yana çalıştırırsın. Codex (ChatGPT) hesapları, düz kabuklar ve özel komutlar da olur. *Hesap ekle* klasörü oluşturur, giriş yapman için bir sekme açar, istersen `~/.zshrc`'ye `claude-is` gibi bir komut ekler.
- **Konuşmayı her an başka bir hesaba taşı.** Paneldeki hesap adına tek tık (ya da `⇧⌘S`): konuşma orada durur ve seçtiğin hesapta tüm geçmişiyle, aynı panelde devam eder. Limitin dolmasını beklemen gerekmez. **Otomatik geçişi** açarsan, belirlediğin dolulukları geçmiş bir hesapta duran Claude Code konuşması en çok yeri kalan hesaba kendiliğinden geçer; limit işi yarıda kestiyse devam etmesi söylenir.
- **Ajanlar terminali kullanabilir.** Bir panelde çalışan Claude Code, Codex, Gemini CLI ve OpenCode, UzTerm'in kendi araçlarını alır: panelleri listeler, başka bir panelin ekranını okur, ona yazar, geliştirme sunucusu ya da ikinci bir ajan için yanına panel açar, hazır olmasını bekler ve açtığını kapatır. *"Geliştirme sunucusunu yanında başlat, çıkan hataları düzelt"* ya da *"3. paneldeki Codex'e bu değişikliği incelet, cevabını bekle"* demen yeter. UzTerm kendini her hesaba MCP sunucusu olarak ekler; **Ayarlar → Ajanlar**'dan kapatabilirsin.
- **Ajanlarına telefondan cevap ver.** Bir Telegram botu bağla (@BotFather ile bir dakikada yapılır) ve **Ayarlar → Bildirimler**'deki kodla eşleştir. Sen yokken bir ajan işini bitirince ya da bir şey sormak için durunca, ekranıyla birlikte **1 / 2 / 3 / Esc** butonlu bir mesaj gelir; mesaja yanıt yazarsan yazdığın o panele girilir. Sohbetten `/liste`, `/ekran 2`, `/yaz 2 testleri de çalıştır`, `/dur 2` ve `/limit` çalışır. Yalnızca eşleşen sohbet dinlenir.
- **Her konuşmanın maliyeti.** Her ajan paneli konuşmasının şimdiye kadar API fiyatlarıyla ne tuttuğunu gösterir; üzerine gelince girdi, çıktı ve önbellek token'ları, alt ajanlar, model ve bağlamın ne kadar dolu olduğu. Claude Code, Codex ve OpenCode'un kendi kayıtlarından okunur.
- **Konuşmayı çatalla.** `⇧⌘K` bir Claude Code konuşmasının kopyasını aynı ya da başka bir hesapta yanında açar; asıl konuşma sürerken başka bir yol dene.
- **Limitler tek bakışta.** Her hesabın 5 saatlik ve haftalık limiti, canlı: kenar çubuğunda, durum çubuğunda ve Kullanım sayfasında; sıfırlanma zamanları ve bu Mac'te harcanan token'larla. UzTerm bu hızla ne zaman dolacağını söyler (*"16:40'ta dolar"*) ve dolmadan uyarır. Limit bir ajanı durdurur ve başka hesapta yer yoksa panel sıfırlanmayı bekler, sonra ajana devam etmesini söyler.
- **Her programdan bildirim.** OSC 9, 777 ya da 99 bildirimi gönderen programlar (bir derleme betiği, `printf '\e]9;bitti\a'`) masaüstü bildirimi alır. **ntfy** açıksa biten ve bekleyen ajanlar ntfy uygulamasıyla telefonuna da gelir, hesap gerekmez.
- **Oturum kasası.** Tüm hesapların tüm sohbetleri tek, aranabilir bir listede (başlık, istem, klasör). Oku, sonra **Devam et**, **Bölünmüş panelde devam et**, **Kopyasını başlat** ya da Markdown olarak dışa aktar.
- **Ajanları tanır.** Her panel içinde hangi hesabın ve ajanın çalıştığını, çalışıyor mu yoksa seni mi bekliyor bilir. Bir ajan işini bitirince ve izin ya da cevap istemek için durunca bildirim gelir (noktası kırmızı olur). Kenar çubuğu oturumları projeye göre gruplar.
- **Kenar çubuğunda klasörler.** Gruplamak için bir oturumu diğerinin üstüne sürükle, klasörleri klasörlerin içine at, her şeyi sırala. Kapanan oturumlar klasöründe kalır: klasörün oynat butonu onları yeniden başlatır, konuşmalarını devam ettirir ve tüm klasörü tek sekmede açar. `⇧⌘F` oturumlarda ada, klasöre, hesaba ya da konuşmaya göre arar.
- **Claude için görseller.** Görselleri ya da dosyaları terminale bırak, Finder'da kopyaladığın dosyaları ya da panodaki ekran görüntüsünü yapıştır: yapıştırma olarak gider, Claude Code ve Codex onları ek olarak alır.
- **Ayak altında dolaşmayan bölmeler.** Sağa ya da aşağı böl, ya da 2, 3, 4, 6 panelli bir yerleşim seç. Paneli başlığından sürükleyip taşı, yer değiştir ya da başka bir sekmeye bırak. Panel başlığına çift tıkla, sekmenin tamamını kaplasın. Bir paneli başlığındaki butonla ya da sekme çubuğuna bırakarak kendi sekmesine geri al; sekmedeki panel sayısına tıklarsan her panel ayrı sekmeye geçer. Sekmeye, panele ya da klasöre çift tıkla, adını değiştir.
- **Varsayılan olarak sade ekran.** Oturumlar soldaki listede, açık olanın adı üst çubukta. Durum çubuğunda kimin çalıştığı, klasör ve yalnızca dikkat isteyenler var (yoğun süreç, uzamış konuşma, uyarı seviyeni geçen limit). Diğer bilgiler üzerine gelince görünür. Sekmeleri ve ayrıntılı görünümü Ayarlar → Genel'den açabilirsin.
- **Yollara ve linklere tıkla.** Herhangi bir çıktıdaki dosya yoluna (`Read(/tmp/shot.png)`, `src/app.ts:12`) `⌘`+tıkla, kendi uygulamasında açılsın; klasör Finder'da açılır, web linkleri tarayıcıda. Programlar ve betikler yalnızca Finder'da gösterilir, asla çalıştırılmaz.
- **Terminalde arama.** Canlı eşleşme sayısı, büyük/küçük harf, tam kelime ve regex; `⌘G` / `⇧⌘G` ile sonrakine, öncekine geç.
- **Kendini günceller.** Yeni sürümler arka planda iner, uygulamadan çıkınca ya da UzTerm arka plandayken kurulur; oturumların bu sırada çalışmaya devam eder.
- **Arkasında gökyüzü olan temalar.** 20 tema: her biri kendi sahnesiyle 8 Uzmoon uzay teması (ay, kutup ışıkları, bulutsu, yörünge, kuyruklu yıldız…), sakin özgün temalar ve bilinen klasikler (Dracula, Nord, Tokyo Night, Catppuccin, Gruvbox…). Sistemin açık/koyu moduna uyar; istersen kendi arka plan resmini koy, gücünü, bulanıklığını ve saydamlığını ayarla.
- **İstediğin gibi yaz.** Kurulu yazı tiplerinden seçim, kalınlık, satır yüksekliği, harf aralığı, imleç biçimi, kenar boşluğu, etkin olmayan panelleri soluklaştırma. WebGL ile çizim.
- **macOS, Linux ve Windows.** Linux (AppImage, deb) ve Windows sürümleri önizleme: kısayollar orada Ctrl+Shift'e geçer, güncellemeler kurulmaz, haber verilir.
- **Altı sade grupta ayarlar:** Genel, Görünüm, Terminal, Ajanlar, Bildirimler, Sistem.
- **Türkçe ve İngilizce**; sisteminin diline uyar ya da elle seçersin.

<p align="center">
  <img src="docs/screenshots/agents-tr.png" alt="Claude Code, Codex, Gemini CLI ve OpenCode tek sekmede yan yana çalışıyor">
  <br><sub>Tek sekmede dört ajan: Claude Code, Codex, Gemini CLI (izin bekliyor) ve OpenCode</sub>
</p>

<table>
  <tr>
    <td><img src="docs/screenshots/usage-tr.png" alt="Tüm hesapların kullanımı ve limitleri"></td>
    <td><img src="docs/screenshots/vault-tr.png" alt="Oturum kasası"></td>
  </tr>
  <tr>
    <td align="center"><sub>Tüm hesapların kullanımı ve limitleri</sub></td>
    <td align="center"><sub>Oturum kasası: ara, oku, devam et</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/settings-tr.png" alt="Görünüm ayarları: temalar ve canlı önizleme">
  <br><sub>Görünüm: 20 tema, sahneler, kendi arka planın, canlı önizleme</sub>
</p>

## Kurulum

1. Mac'ine uygun DMG'yi indir: **[Apple Silicon (M1–M5)](https://github.com/ahmeterdgn/uzterm/releases/latest/download/UzTerm-arm64.dmg)** ya da **[Intel](https://github.com/ahmeterdgn/uzterm/releases/latest/download/UzTerm-x64.dmg)**.
2. Aç ve **UzTerm**'i **Uygulamalar** klasörüne sürükle.
3. Uygulama Apple tarafından onaylanmadığı (notarize edilmediği) için macOS ilk açılışta durdurur. **Sistem Ayarları → Gizlilik ve Güvenlik**'i aç, aşağı kaydır ve **Yine de Aç**'a tıkla. Ya da terminalde bir kez şunu çalıştır:

   ```sh
   xattr -dr com.apple.quarantine /Applications/UzTerm.app
   ```

Bundan sonra UzTerm kendini günceller. Saatte bir yeni sürüm var mı diye bakar ve arka planda indirir. Güncelleme uygulamadan çıkınca ya da UzTerm 15 dakika arka planda kalınca kurulur (yeni sürüm öne fırlamadan açılır); oturumların bu sırada çalışmaya devam eder. Daha erken kurmak için kenar çubuğunun altındaki **Yeniden başlat ve güncelle**'ye bas. Otomatik güncellemeyi **Ayarlar → Sistem**'den kapatırsan UzTerm yalnızca yeni sürüm çıktığını haber verir; indirmeyi ve yeniden başlatmayı sen yaparsın.

UzTerm ilk açılışta Mac'indeki Claude Code ve Codex hesaplarını kendisi bulur. Ajan çalıştırmak için [Claude Code](https://docs.anthropic.com/en/docs/claude-code), [Codex CLI](https://github.com/openai/codex), [Gemini CLI](https://github.com/google-gemini/gemini-cli), [OpenCode](https://opencode.ai), Antigravity CLI, Grok Build, [GitHub Copilot CLI](https://github.com/github/copilot-cli) ya da [Cursor CLI](https://cursor.com/cli)'dan en az biri kurulu olmalı. Onlar olmadan da UzTerm, oturumlarını kaybetmeyen normal bir terminaldir.

### Linux ve Windows (önizleme)

- **Windows:** **[UzTerm-Setup-x64.exe](https://github.com/ahmeterdgn/uzterm/releases/latest/download/UzTerm-Setup-x64.exe)** dosyasını çalıştır. İmzalı olmadığı için SmartScreen uyarabilir: **Ek bilgi → Yine de çalıştır**. Varsayılan kabuk PowerShell.
- **Linux:** **[UzTerm-x86_64.AppImage](https://github.com/ahmeterdgn/uzterm/releases/latest/download/UzTerm-x86_64.AppImage)** (`chmod +x` yapıp çalıştır) ya da **[UzTerm-amd64.deb](https://github.com/ahmeterdgn/uzterm/releases/latest/download/UzTerm-amd64.deb)** (`sudo apt install ./UzTerm-amd64.deb`).
- Uygulama kısayolları orada **Ctrl+Shift** ile çalışır, düz Ctrl tuşları terminalde kalır: ⌘D → Ctrl+Shift+D, ⇧⌘D → Ctrl+Alt+Shift+D, kopyala/yapıştır Ctrl+Shift+C / V. 2·3·4·6 yerleşimleri sekme çubuğundaki yerleşim menüsünde.
- Bu sürümler henüz kendini güncellemez: yeni sürüm çıkınca UzTerm haber verir ve sayfasını açar.

## Klavye kısayolları

| İşlem | Tuşlar | İşlem | Tuşlar |
| --- | --- | --- | --- |
| Yeni ajan | `⌘N` | Komut paleti | `⌘P` |
| Yeni sekme | `⌘T` | Kenar çubuğunu aç/kapat | `⌘B` |
| Sağa böl | `⌘D` | Kasa | `⇧⌘O` |
| Aşağı böl | `⇧⌘D` | Kullanım | `⇧⌘U` |
| Yerleşim: 2 · 3 · 4 · 6 panel | `⌥⌘2` `⌥⌘3` `⌥⌘4` `⌥⌘6` | Hesaplar | `⇧⌘A` |
| Sonraki panel | `⌘]` | Ayarlar | `⌘,` |
| Sonraki / önceki sekme | `⇧⌘]` `⇧⌘[` | Bul | `⌘F` |
| Paneli yeniden adlandır | `⇧⌘R` | Temizle | `⌘K` |
| Paneli büyüt | `⇧⌘↩` | Sonrakini / öncekini bul | `⌘G` `⇧⌘G` |
| Paneli kapat | `⌘W` | Yazı boyutu | `⌘=` `⌘-` `⌘0` |
| Hesap değiştir | `⇧⌘S` | Konuşmayı çatalla | `⇧⌘K` |
| Oturumlarda ara | `⇧⌘F` | Paneli kendi sekmesine taşı | `⇧⌘T` |
| Her paneli ayrı sekmeye ayır | `⌥⇧⌘T` | Seni bekleyen ajana git | `⌘J` |
| Değişiklikleri göster (diff) | `⇧⌘E` | | |

Linux ve Windows'ta: ⌘ → Ctrl+Shift, ⇧⌘ → Ctrl+Alt+Shift; sekme numaraları, yazı boyutu ve ayarlar düz Ctrl'de kalır.

## Nasıl çalışır?

- Pencere, ekranda [xterm.js](https://xtermjs.org) (WebGL) kullanan bir Electron uygulamasıdır. Kabuklar ise **`uzterm-daemon`** içinde çalışır: tüm pty'leri ([node-pty](https://github.com/microsoft/node-pty)) tutan ve pencereyle bir Unix soketi (Windows'ta adlandırılmış kanal) üzerinden konuşan küçük bir arka plan süreci.
- Pencereyi kapatmak ya da çökmesi daemon'a dokunmaz. Sonraki pencere ona bağlanır ve her ekranı tam bıraktığın gibi geri alır.
- Daemon her oturumun çıktısını diske yazar. Bilgisayar yeniden başladıktan sonra oturumlar çıktılarıyla geri gelir; çalışan ajanlar sahip oldukları sohbet kimliğiyle `--resume` ile yeniden başlatılır.
- Ajanlar süreç adından tanınır; sohbet kimliği ve çalışıyor/bekliyor durumu her ajanın kendi dosyalarından (örneğin Claude Code'un oturum kaydından) ya da ajanın terminale bildirdiğinden (Gemini'nin pencere başlığı, Antigravity, Copilot ve Grok'un OSC 7501'i) okunur. Kabuğuna hiçbir şey eklenmez.
- Ayrı dallar, `~/.uzterm/worktrees/<repo>/<ad>` altında `uz/<ad>` dalındaki git worktree'leridir; devir özetleri `~/.uzterm/handovers` içindeki Markdown dosyalarıdır.
- `⌘Q` ile çıkınca oturumların arka planda çalışmaya devam eder. Hepsini durdurmak için **Ayarlar → Sistem → Tüm oturumları durdur ve çık**.
- Ajan araçları, UzTerm'in kendi programının çalıştırdığı küçük bir MCP sunucusudur. UzTerm onu her Claude Code hesabına (`claude mcp add -s user uzterm`) her Codex klasörüne (`config.toml` içinde `[mcp_servers.uzterm]`), Gemini CLI'a (`~/.gemini/settings.json` içinde `mcpServers`), OpenCode'a (`~/.config/opencode/opencode.json` içinde `mcp`), Antigravity'ye (`~/.gemini/config/mcp_config.json`), Grok Build'e (`~/.grok/config.toml` içinde `[mcp_servers.uzterm]`), Copilot CLI'a (`~/.copilot/mcp-config.json`) ve Cursor CLI'a (`~/.cursor/mcp.json`; Cursor editörü de bu dosyayı okuduğu için yalnızca CLI kuruluysa) kaydeder. Gemini CLI onu yalnızca güvendiğin klasörlerde başlatır. Hangi panelde çalıştığını üst süreçlerinden bulur ve her isteği uygulamaya yalnızca senin açabildiğin bir soket üzerinden iletir. UzTerm dışında başlatılırsa hiç araç sunmaz.
- UzTerm'in sakladığı her şey `~/.uzterm` klasöründedir.

## Gizlilik

Hesap yok, telemetri yok, analitik yok. UzTerm kendi başına iki tür istek yapar; Telegram'ı ya da ntfy'ı açarsan fazlası. Biri güncelleme denetimidir: saatte bir GitHub'a en son UzTerm sürümünü sorar, senin ya da Mac'in hakkında hiçbir şey göndermez. Diğeri Claude hesaplarının limit sorgusudur: doğrudan Mac'inden Anthropic'e, o hesabın kendi girişiyle gider. Giriş bilgisi macOS anahtar zincirinden okunur, hiçbir yerde saklanmaz ve başka hiçbir yere gönderilmez. Codex limitleri yerel oturum dosyalarından okunur. Sohbetlerin her ajanın tuttuğu yerde kalır, UzTerm onları yalnızca okur. Bir konuşmayı başka bir hesaba taşımak ya da orada çatallamak, dosyasını Mac'indeki iki hesap klasörü arasında kopyalar.

**Ajan araçları** bilgisayarından hiç çıkmaz: ajanlar UzTerm'le yalnızca senin kullanıcının açabildiği yerel bir soket üzerinden konuşur.

**Telegram** sen açana kadar kapalıdır. Açınca UzTerm yalnızca botunun token'ıyla Telegram'ın API'sine ve yalnızca eşleştirdiğin sohbete konuşur. Mesajlarda panelin adı, projesi, hesabı ve (kapatmadıysan) ekranının son satırları olur; yani Telegram'ın sunucularından geçerler. Token bilgisayarındaki UzTerm ayarlarında kalır.

**ntfy** sen açana kadar kapalıdır. Açınca bildirimler (panelin adı, projesi ve bildirimin metni) ayarladığın ntfy sunucusuna (değiştirmezsen `ntfy.sh`), UzTerm'in rastgele uydurduğu bir kanala gönderilir. Kanal adını bilen herkes okuyabilir; o yüzden kendine sakla ya da kendi ntfy sunucunu kur.

## Kaynaktan derleme

Node.js 22 ya da üstü gerekir. Linux'ta node-pty kurulum sırasında derlenir, bu yüzden `python3`, `make` ve `g++` lazım.

```sh
git clone https://github.com/ahmeterdgn/uzterm.git
cd uzterm
npm install        # node-pty izinlerini düzeltir ve xterm'in WebGL çizicisini yamalar
npm run dev        # anlık yenilemeyle çalıştır
npm test           # birim testleri ve gerçek kabuklarla uçtan uca daemon testleri
npm run dist       # Apple Silicon ve Intel DMG'leri dist/ klasörüne (macOS'ta)
npm run dist:linux # AppImage ve deb (Linux'ta)
npm run dist:win   # kurulum dosyası (Windows'ta)
```

## Lisans

[MIT](LICENSE) © [Uzmoon](https://uzmoon.com)

UzTerm bağımsız bir projedir; Anthropic, OpenAI, Google, xAI, GitHub, Anysphere (Cursor) ya da OpenCode projesiyle bağlantısı yoktur. Claude, Claude Code, ChatGPT, Codex, Gemini, Antigravity, Grok, GitHub Copilot, Cursor ve OpenCode sahiplerinin ticari markalarıdır.
