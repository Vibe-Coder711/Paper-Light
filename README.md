# Paperlight

A lightweight PDF reader for Windows 10/11 and Android 10+. Built with Tauri 2 (Rust) + React, PDFium for rendering, SQLite for the library.

## Easiest way to get the .exe (no installs on your PC)

1. Create a free account at github.com and make a **new repository** (any name, set it to Private or Public).
2. On the repository page click **Add file -> Upload files**.
3. Unzip this project on your PC, open the unzipped folder, select **everything inside it** (including the hidden `.github` folder) and drag it into the upload box. Wait for the upload bar to finish.
   - If your browser skips the `.github` folder, create it by hand: **Add file -> Create new file**, type `.github/workflows/build.yml` as the name, and paste in the contents of that file.
4. Click **Commit changes**.
5. Click the **Actions** tab. A job called "Build Paperlight (Windows + Android)" starts by itself. It takes about 15-25 minutes. A green tick means it worked.
6. Click **Releases** (right side of the repository's main page). Windows: download the file ending in **-setup.exe** and run it. Android: download the **.apk**, open it on your phone and install (allow "install unknown apps" if asked).

If the build shows a red X, open it, copy the red error text and send it to Claude.

## Build on your own PC instead
Install Node.js (LTS), Rust (rustup) and "Visual Studio Build Tools" with the "Desktop development with C++" workload, then double-click `build-windows.bat`.

## Making Paperlight your default PDF app
Windows never lets an app do this silently. Right-click any PDF -> Open with -> Choose another app -> Paperlight -> tick "Always".

See `DEVELOPMENT.md` for the architecture, what is finished, what was tested, and known limits.

## Android notes
- Needs Android 10 or newer, 64-bit phone. On first start the app asks for file access (it reads PDFs straight from phone storage). Allow it, then press **Scan now** in Settings if the library is empty.
- Every build is signed with the key in `signing/paperlight.jks`, so new versions install over old ones.
- Not available on Android yet: Open-with from other apps, picking a single file from the system picker.

## Credits
Icons: Hairline Icons (MIT) from https://github.com/Hairline-UI/hairline-icons. License copy: src/HAIRLINE-ICONS-LICENSE.txt
The liquid tabs, dropdown menu, shortcut recorder and icon morph in src/kit.tsx are our own implementations inspired by Hairline UI.

## AI assistant (v0.3.0)
Floating "Ask AI" button in the reader. Uses your own free Gemini key (Settings > AI assistant). Sends only what you choose (page, selection, whole PDF) and only when you ask. Source: src/ai.ts, src/AiChat.tsx.
