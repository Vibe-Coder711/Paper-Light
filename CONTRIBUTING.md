# Contributing to Paperlight

Thank you for your interest! Small fixes and big ideas are both welcome.

## Quick start

```bash
git clone https://github.com/Vibe-Coder711/Paper-Light.git
cd Paper-Light
npm ci
npm run tauri dev      # Windows: runs the desktop app with hot reload
```

You need [Node.js 22+](https://nodejs.org), [Rust](https://rustup.rs) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/). PDFium (`pdfium.dll`) is downloaded by the build workflow, or place it in `src-tauri/resources/`.

## Before you open a pull request

1. `npm run build` must pass (TypeScript check and bundle).
2. `cargo check` must pass inside `src-tauri`.
3. If the interface changed, add a screenshot.
4. Keep the Tauri **npm** and **Rust** plugin versions on the same minor release, or `tauri build` will refuse to run.

## Project layout

| Folder | What lives there |
| :-- | :-- |
| `src/` | React + TypeScript interface |
| `src-tauri/` | Rust engine (PDFium, SQLite, file scanner) |
| `android/` | Script that prepares the Android project in CI |
| `website/` | The download website (plain HTML, CSS, JS) |
| `.github/` | Workflows, issue forms, Dependabot |
