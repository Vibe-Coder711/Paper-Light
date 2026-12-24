<a id="top"></a>

<p align="center">
  <img src="docs/images/icon.png" width="96" height="96" alt="Paperlight logo">
</p>

<h1 align="center">Paperlight</h1>

<p align="center">
  <b>PDFs, without the weight.</b><br>
  A fast, native PDF reader for <b>Windows</b> and <b>Android</b>.
</p>

<p align="center">
  <a href="https://github.com/Vibe-Coder711/Paper-Light/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/Vibe-Coder711/Paper-Light?style=for-the-badge&labelColor=000000&color=FFC000"></a>
  <a href="https://github.com/Vibe-Coder711/Paper-Light/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/Vibe-Coder711/Paper-Light/total?style=for-the-badge&labelColor=000000&color=202020"></a>
  <a href="https://github.com/Vibe-Coder711/Paper-Light/actions/workflows/build.yml"><img alt="Build" src="https://img.shields.io/github/actions/workflow/status/Vibe-Coder711/Paper-Light/build.yml?style=for-the-badge&labelColor=000000&color=202020&label=build"></a>
</p>
<p align="center">
  <img alt="Windows 10 and 11" src="https://img.shields.io/badge/Windows-10%20%7C%2011-000000?style=flat-square&logo=windows11&logoColor=white">
  <img alt="Android 10+" src="https://img.shields.io/badge/Android-10%2B-000000?style=flat-square&logo=android&logoColor=white">
  <img alt="Built with Tauri" src="https://img.shields.io/badge/Tauri-2-000000?style=flat-square&logo=tauri&logoColor=white">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-engine-000000?style=flat-square&logo=rust&logoColor=white">
  <img alt="React" src="https://img.shields.io/badge/React-interface-000000?style=flat-square&logo=react&logoColor=white">
  <a href="https://github.com/Vibe-Coder711/Paper-Light/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/Vibe-Coder711/Paper-Light?style=flat-square&labelColor=000000&color=202020"></a>
  <a href="https://github.com/Vibe-Coder711/Paper-Light/issues"><img alt="Issues" src="https://img.shields.io/github/issues/Vibe-Coder711/Paper-Light?style=flat-square&labelColor=000000&color=202020"></a>
  <img alt="Last commit" src="https://img.shields.io/github/last-commit/Vibe-Coder711/Paper-Light?style=flat-square&labelColor=000000&color=202020">
</p>

<p align="center">
  <a href="https://vibe-coder711.github.io/Paper-Light/"><b>🌐 Website</b></a> &nbsp;·&nbsp;
  <a href="#-download"><b>⬇️ Download</b></a> &nbsp;·&nbsp;
  <a href="#-features">Features</a> &nbsp;·&nbsp;
  <a href="#-install">Install</a> &nbsp;·&nbsp;
  <a href="#-faq">FAQ</a>
</p>

<p align="center">
  <img src="docs/images/hero-fallback.webp" alt="Paperlight on a laptop and a phone" width="720">
</p>

---

## ⬇️ Download

Direct downloads. One click, no extra pages.

| | File | For | |
| :-- | :-- | :-- | :-- |
| 🪟 | **Setup (.exe)** <sup>recommended</sup> | Windows 10 / 11, 64-bit. Installs for you only, no admin rights. | [![Download .exe](https://img.shields.io/badge/Download-.exe-FFC000?style=for-the-badge&labelColor=000000)](https://github.com/Vibe-Coder711/Paper-Light/releases/latest/download/Paperlight-Windows-Setup.exe) |
| 🏢 | **Installer (.msi)** | IT teams and shared PCs. Installs for all users, silent install supported. | [![Download .msi](https://img.shields.io/badge/Download-.msi-202020?style=for-the-badge&labelColor=000000)](https://github.com/Vibe-Coder711/Paper-Light/releases/latest/download/Paperlight-Windows.msi) |
| 🤖 | **Android app (.apk)** | Android 10 or newer, 64-bit ARM phones and tablets. | [![Download .apk](https://img.shields.io/badge/Download-.apk-FFC000?style=for-the-badge&labelColor=000000)](https://github.com/Vibe-Coder711/Paper-Light/releases/latest/download/Paperlight-Android.apk) |

Checksums: [`SHA256SUMS.txt`](https://github.com/Vibe-Coder711/Paper-Light/releases/latest/download/SHA256SUMS.txt) · [All versions](https://github.com/Vibe-Coder711/Paper-Light/releases)

> [!TIP]
> On a phone? Open the [website](https://vibe-coder711.github.io/Paper-Light/) and tap **Android**. It downloads straight to your phone.

<details>
<summary><b>📑 Table of contents</b></summary>

- [Download](#-download)
- [Why Paperlight](#-why-paperlight)
- [Screenshots](#-screenshots)
- [Features](#-features)
- [AI assistant (optional)](#-ai-assistant-optional)
- [Compatibility](#-compatibility)
- [Install](#-install)
- [Keyboard shortcuts](#-keyboard-shortcuts)
- [How it works](#-how-it-works)
- [Build from source](#-build-from-source)
- [Release pipeline](#-release-pipeline)
- [Roadmap](#-roadmap)
- [FAQ](#-faq)
- [Contributing](#-contributing)
- [Credits](#-credits)

</details>

## ✨ Why Paperlight

- **Light and quick.** A native Rust engine draws pages with PDFium, the engine behind Chrome's PDF viewer.[^pdfium]
- **Your library, found for you.** It scans your drives (Windows) or phone storage (Android) and keeps covers, progress and favorites.
- **Marks stay in the file.** Highlights, underlines and notes are saved *inside* the PDF, so other readers show them too.
- **No account to read. Offline by default.** Reading, searching and annotating never need the internet. Only the optional [AI assistant](#-ai-assistant-optional) does, and it sends something only when you ask.

## 🖼️ Screenshots

<table>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: light)" srcset="docs/images/library-light.webp">
        <img src="docs/images/library.webp" alt="Library with cover thumbnails">
      </picture>
      <sub><b>Library</b>: covers, progress, favorites, folders</sub>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: light)" srcset="docs/images/reader-light.webp">
        <img src="docs/images/reader.webp" alt="Reader with highlights and stars">
      </picture>
      <sub><b>Reader</b>: soft highlights, underline and star marks</sub>
    </td>
  </tr>
  <tr>
    <td>
      <picture>
        <source media="(prefers-color-scheme: light)" srcset="docs/images/stars-light.webp">
        <img src="docs/images/stars.webp" alt="Star list for one PDF">
      </picture>
      <sub><b>Star list</b>: one short list per PDF, tap to jump</sub>
    </td>
    <td>
      <img src="docs/images/book-turn.webp" alt="Book mode mid page turn">
      <sub><b>Book mode</b>: drag a page edge to turn the page</sub>
    </td>
  </tr>
</table>

<details>
<summary><b>📱 Android screenshots</b></summary>
<br>
<p align="center">
  <img src="docs/images/android-library.webp" width="230" alt="Android library">
  &nbsp;
  <img src="docs/images/android-drawer.webp" width="230" alt="Android menu">
  &nbsp;
  <img src="docs/images/android-reader.webp" width="230" alt="Android reader">
  &nbsp;
  <img src="docs/images/android-ai.webp" width="230" alt="Android AI assistant">
</p>
</details>

## 🧰 Features

| | Feature | What you get |
| :-: | :-- | :-- |
| ⚡ | **Instant rendering** | Pages appear as you scroll and stay sharp at any zoom |
| 📚 | **Smart library** | Recent, favorites, continue reading, bookmarks, folders, annotated PDFs |
| 🖍️ | **Markup tools** | Highlight, underline, strikethrough, star, sticky note, pen, rectangle, circle |
| ⭐ | **Star list per PDF** | Star a line like a flag. Each PDF keeps its own list. Tap to jump to the spot |
| 📖 | **Four reading modes** | Continuous, single page, book (drag-to-turn) and a thumbnail grid |
| 🔎 | **Search** | Find text in the open PDF and move between matches |
| 🛟 | **Crash recovery** | Changes are journaled. After a crash, Paperlight offers to restore them |
| 🎛️ | **Customizable** | Light and dark themes, zoom modes, distraction-free mode, remappable shortcuts |
| 🤖 | **AI assistant** <sup>optional</sup> | Ask about the page, a selection or the whole PDF with your own free Gemini key: summaries, explanations, maths step by step |
| 🔒 | **Protected PDFs and printing** | Opens password-protected files and prints from the reader |
| 🗂️ | **Tabs and drag and drop** | Several PDFs open at once on Windows. Drop a file onto the window |

<details>
<summary><b>🎨 Details for the curious</b></summary>

- Highlights and stars are drawn as a **soft tint** (the color is mixed 58 % toward white), so text stays readable.
- Pages are rendered at widths snapped to multiples of 128 px, so the image cache is reused when you zoom slightly:

  $$w = \left\lceil \frac{\text{cssWidth} \times \text{devicePixelRatio}}{128} \right\rceil \times 128$$

- Selecting a star you already made removes it again, so the star works like a toggle.
- Windows moves deleted files to the **Recycle Bin**. Android deletes them permanently (it asks first).

</details>

## 🤖 AI assistant (optional)

Ask your PDF anything. Summarize a page, explain a paragraph or solve a maths problem step by step. It uses **Google Gemini** with **your own free key**, and it **only runs when you ask**.

<p align="center">
  <img src="docs/images/ai-math.webp" alt="The AI assistant solving a maths problem with formulas and a table" width="860">
</p>

- 🎯 **You choose what it sees:** the current **page**, your **selection**, or the **whole PDF**.
- ➗ **Maths with proper formulas**, shown step by step. A calculator mode is available for extra accuracy.
- 📊 **Tables, lists and code blocks** are drawn properly, with a copy button.
- 🖼️ **Scanned pages work too.** With no selectable text, Paperlight sends a picture of the page.
- ⚡ **Fast or Deep.** Fast answers quickly. Deep thinks longer and shows its thinking notes.
- 🔁 **Pick your model** from the name at the top of the chat. Models named "Lite" answer faster.

### Turn it on in one minute

<p align="center">
  <img src="docs/images/ai-setup.gif" alt="Setup video: open the Google page, create a key, paste it, start asking" width="640"><br>
  <sub>The whole setup. <a href="https://vibe-coder711.github.io/Paper-Light/#ai">Watch the full-quality video on the website</a>.</sub>
</p>

1. Open a PDF and tap the **AI** button (top right).
2. Press **Open the Google page**. Sign in, press **Create API key**, pick any project and **copy** the key. It is free.
3. Come back and press **Paste my key**. Paperlight checks it and picks a fast model for you.
4. Press **Start asking**, choose *Page*, *Selection* or *Whole PDF*, and ask.

| Step 1: get a key | Step 2: paste it | Step 3: all set |
| :-: | :-: | :-: |
| <img src="docs/images/ai-setup-1.webp" width="240" alt="Setup step 1"> | <img src="docs/images/ai-setup-2.webp" width="240" alt="Setup step 2"> | <img src="docs/images/ai-setup-3.webp" width="240" alt="Setup step 3"> |

> [!IMPORTANT]
> **Privacy.** When you ask, the text (or a picture of the page) you chose is sent to Google. On the free plan Google may use it to improve its products, so **avoid private documents**. Your key is stored only on your device, and nothing is sent until you press send.

> [!TIP]
> Answers feel slow? Tap the **Fast / Deep** button and choose **Fast**, or pick a *Lite* model from the name at the top of the chat.

<details>
<summary><b>🧯 Troubleshooting the AI assistant</b></summary>

| Problem | What to do |
| :-- | :-- |
| "Google did not accept this key" | Copy the whole key again. It usually starts with `AIza`. Make a new key if needed. |
| "The free limit is used up" | Wait a while, or pick another model from the name at the top of the chat. Google sets the limits. |
| "Not available in your country" | The free key depends on where you are. This is a Google rule that Paperlight cannot change. |
| It takes very long | Use **Fast**, send **Page** or **Selection** instead of **Whole PDF**, or pick a *Lite* model. |
| The Paste button does nothing | Press and hold in the box below it and choose **Paste**. Some systems block clipboard access. |
| Remove my key | **Settings → AI assistant → Remove key.** |

</details>

## 🧩 Compatibility

| | Windows | Android |
| :-- | :-- | :-- |
| **System** | Windows 10 or 11 | Android 10 (API 29) or newer |
| **Processor** | 64-bit (x64) | 64-bit ARM (arm64-v8a) |
| **Package** | `.exe` (per user) · `.msi` (per machine) | `.apk` (installed directly) |
| **Needs** | Microsoft WebView2 (the `.exe` installs it if missing) | "All files access" so it can find your PDFs |
| **Updates** | Install the new version over the old one | Install the new `.apk` over the old one |
| **Internet** | Only for the optional AI assistant | Only for the optional AI assistant |

> [!NOTE]
> Not available yet: macOS, Linux, iOS, 32-bit Windows, 32-bit-only Android phones. Opening a PDF from another Android app ("Open with") is not supported yet. Use the library instead.

## 🚀 Install

<details open>
<summary><b>🪟 Windows (.exe)</b></summary>

1. [Download the setup file](https://github.com/Vibe-Coder711/Paper-Light/releases/latest/download/Paperlight-Windows-Setup.exe) and double-click it.
2. If Windows shows **"Windows protected your PC"**, click **More info → Run anyway**.
3. Follow the installer. It installs for your user only, so no administrator rights are needed.
4. Make it your PDF app: right-click a PDF → **Open with** → **Choose another app** → **Paperlight** → tick **Always**.

> [!IMPORTANT]
> The SmartScreen warning appears because the app is **not code-signed yet**. You can compare your download with the published checksum (see [Verify your download](#-verify-your-download)).

</details>

<details>
<summary><b>🏢 Windows (.msi) for IT teams</b></summary>

Silent install from an elevated terminal:

```powershell
msiexec /i Paperlight-Windows.msi /qn
```

Remove it from **Settings → Apps → Installed apps**.

> [!NOTE]
> On Windows 10 without WebView2, use the `.exe` installer. It fetches the missing component for you.

</details>

<details>
<summary><b>🤖 Android (.apk)</b></summary>

1. Download the `.apk` **on your phone**.
2. Tap the file. If asked, allow your browser to **Install unknown apps** (one-time switch).
3. If Play Protect warns you, tap **More details → Install anyway**. The app is not on Google Play, so Google has not scanned it.
4. Open Paperlight, allow **file access**, choose **Phone storage** and scan.

> [!WARNING]
> Only install `.apk` files from this repository's [Releases](https://github.com/Vibe-Coder711/Paper-Light/releases) or the [website](https://vibe-coder711.github.io/Paper-Light/).

</details>

### 🛡️ Verify your download

Every release includes `SHA256SUMS.txt`. Compare it with your file:

```powershell
# Windows (PowerShell)
Get-FileHash .\Paperlight-Windows-Setup.exe -Algorithm SHA256
```

```bash
# Linux / macOS / Android terminal
sha256sum Paperlight-Android.apk
```

## ⌨️ Keyboard shortcuts

Windows. Click a shortcut in **Settings** to change it.

| Action | Default |
| :-- | :-- |
| Search in PDF | <kbd>Ctrl</kbd> + <kbd>F</kbd> |
| Print | <kbd>Ctrl</kbd> + <kbd>P</kbd> |
| Save pending changes now | <kbd>Ctrl</kbd> + <kbd>S</kbd> |
| Bookmark this page | <kbd>Ctrl</kbd> + <kbd>D</kbd> |
| Zoom in / out / fit page | <kbd>Ctrl</kbd> + <kbd>+</kbd> / <kbd>Ctrl</kbd> + <kbd>-</kbd> / <kbd>Ctrl</kbd> + <kbd>0</kbd> |
| Next / previous page | <kbd>→</kbd> / <kbd>←</kbd> |
| Show or hide the tools | <kbd>T</kbd> |
| Show or hide the star list | <kbd>S</kbd> |
| Open a PDF | <kbd>Ctrl</kbd> + <kbd>O</kbd> |
| Undo / redo | <kbd>Ctrl</kbd> + <kbd>Z</kbd> / <kbd>Ctrl</kbd> + <kbd>Y</kbd> |
| Full screen | <kbd>F11</kbd> |

## 🧠 How it works

```mermaid
flowchart LR
  UI["React interface<br/>TypeScript"] -- "invoke()" --> CMD["Tauri commands"]
  CMD --> ENG["PDF engine<br/>PDFium"]
  CMD --> DB[("Library<br/>SQLite")]
  CMD --> SCAN["Scanner<br/>and file watcher"]
  ENG --> FILES[/"Your PDF files"/]
  SCAN --> FILES
  ENG -- "page images" --> UI
  UI -. "only when you ask" .-> GEM["Google Gemini<br/>optional"]
```

What happens when you highlight a line:

```mermaid
sequenceDiagram
  actor You
  participant UI as Interface
  participant E as Engine (Rust)
  participant F as PDF file
  You->>UI: Select text, tap Highlight
  UI->>UI: Draw a preview instantly
  UI->>E: add_annot(page, quads, color)
  E->>F: Write the annotation (journaled)
  E-->>UI: New page version
  UI->>E: Ask for the fresh page image
  E-->>UI: Page with the highlight
```

## 🛠️ Build from source

```bash
git clone https://github.com/Vibe-Coder711/Paper-Light.git
cd Paper-Light
npm ci
```

```powershell
# Windows: run with hot reload
npm run tauri dev

# Windows: build the installers (.exe and .msi)
npm run tauri build
```

<details>
<summary><b>Android build</b></summary>

The Android project is generated in CI by `android/patch-android.sh`. See `.github/workflows/build.yml` for the exact steps: `tauri android init`, patch, then `tauri android build --apk --target aarch64`.

</details>

> [!NOTE]
> PDFium is downloaded by the workflow. For local builds, place `pdfium.dll` in `src-tauri/resources/`.

## 📦 Release pipeline

Pushing to `main` builds everything and updates the website:

```mermaid
flowchart TD
  A[Push to main] --> B["Build Windows<br/>.exe + .msi"]
  A --> C["Build Android<br/>.apk"]
  B --> D[(GitHub Release)]
  C --> D
  D --> E["SHA256SUMS.txt"]
  A --> F["Deploy website<br/>GitHub Pages"]
  F -. "direct download links" .-> D
```

## 🗺️ Roadmap

- [x] Windows app with library, annotations and four reading modes
- [x] Star list per PDF
- [x] Android app (Android 10+)
- [x] Remappable shortcuts
- [x] Optional AI assistant (bring your own free Gemini key)
- [ ] "Open with" from other Android apps
- [ ] Code-signed Windows installer (no SmartScreen warning)
- [ ] macOS and Linux builds

## ❓ FAQ

<details>
<summary><b>Does it need the internet?</b></summary>
No. Reading, searching and annotating work fully offline. Only the optional AI assistant needs the internet.
</details>

<details>
<summary><b>Where are my highlights saved?</b></summary>
Inside the PDF file, as standard annotations. Other PDF readers show them too.
</details>

<details>
<summary><b>How do I turn on the AI assistant?</b></summary>
Tap the <b>AI</b> button in the reader and follow the three-step guide. See <a href="#-ai-assistant-optional">AI assistant</a>.
</details>

<details>
<summary><b>Is the AI free? Is my PDF sent to Google?</b></summary>
Paperlight does not charge for it. It uses your own free Google key, and Google sets the limits. Only the part you choose is sent, and only when you press send. On the free plan Google may use it to improve its products, so avoid private files.
</details>

<details>
<summary><b>How do I update?</b></summary>
Download the new version and install it over the old one. Your library, settings and annotations stay.
</details>

<details>
<summary><b>I found a bug.</b></summary>
Please <a href="https://github.com/Vibe-Coder711/Paper-Light/issues/new/choose">open an issue</a> with your version and what happened.
</details>

## 🤝 Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first, and use the issue forms for bugs and ideas. Security problems: see [SECURITY.md](SECURITY.md).

<a href="https://github.com/Vibe-Coder711/Paper-Light/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=Vibe-Coder711/Paper-Light" alt="Contributors">
</a>

<a href="https://star-history.com/#Vibe-Coder711/Paper-Light&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=Vibe-Coder711/Paper-Light&type=Date&theme=dark">
    <img alt="Star history" src="https://api.star-history.com/svg?repos=Vibe-Coder711/Paper-Light&type=Date">
  </picture>
</a>

## 🙏 Credits

Built with [Tauri](https://tauri.app), [Rust](https://www.rust-lang.org), [React](https://react.dev) and [PDFium](https://pdfium.googlesource.com/pdfium/)[^pdfium] (binaries by [bblanchon/pdfium-binaries](https://github.com/bblanchon/pdfium-binaries)). Icons by [Hairline Icons](https://github.com/Hairline-UI/hairline-icons) (MIT). The optional AI assistant uses the [Gemini API](https://ai.google.dev/) from Google, with [marked](https://github.com/markedjs/marked), [KaTeX](https://katex.org) and [DOMPurify](https://github.com/cure53/DOMPurify) to show answers safely. The website follows the Lamborghini design notes from [awesome-design-md](https://github.com/VoltAgent/awesome-design-md).

<p align="right"><a href="#top">⬆ back to top</a></p>

[^pdfium]: PDFium is the open-source PDF engine used by Chromium. Paperlight uses prebuilt PDFium libraries.
