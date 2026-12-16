# Paperlight - development notes

## Architecture
- **Shell:** Tauri 2 (Rust). Custom title bar, one window, single-instance (second launch hands its file to the first).
- **PDF engine (`src-tauri/src/engine.rs`):** PDFium via `pdfium-render`. Documents stay open and are read from disk on demand (not loaded fully into RAM). Pages are rendered to JPEG and served to the UI through a custom `pl://` protocol, so there is no web server and no base64 overhead.
- **Annotations:** written as standard PDF objects (Highlight, Underline, StrikeOut, Ink, Text). Star = soft gold Highlight with a "★" note, stored inside that PDF only (the per-PDF star list in the reader is built from these; there is no library-wide star list). Highlights/stars are written in a lightened color. Pen, rectangle and circle = Ink annotations with their own appearance stream.
- **Saving:** edits show instantly, then a background writer saves ~1.2 s after the last edit: write temp file -> verify (page + annotation counts) -> atomic rename -> reload. A backup of the original is made once per session (last 3 kept). A journal file protects edits not yet written (offered back as "Recover" after a crash). Failures (locked file, read-only, disk full) keep a recovery copy and show a Retry button. Closing the app flushes everything first.
- **Library (`db.rs`, `scanner.rs`):** SQLite. Background scanner only reads file names/sizes. Unchanged files are skipped on rescans. File changes are watched with OS events (no polling). New drives are detected when the window gains focus.
- **UI (`src/`):** React + TypeScript + plain CSS (Apple liquid-glass style). Blur is only used on small floating surfaces, never behind the PDF page, and can be turned off in Settings.
- **Data folder:** `%LOCALAPPDATA%\Paperlight\{database,cache\thumbnails,backups\annotation-recovery,settings}`.

## Tested (automated, on Linux with real PDFium)
- Add highlight/underline/strike/star/pen/rect/circle/note, save, reload, delete, save again, reopen: all persisted.
- Saved file opens cleanly in poppler and passes `qpdf --check`; marks are visible.
- Crash recovery from the journal, read-only refusal, multi-thread use, in-PDF search.
- `tsc` strict type-check and production `vite build` pass; `cargo check` passes.

## NOT yet tested (needs a Windows run)
- Everything visual and interactive in the real window (drag/select, pen, book flip, drag-and-drop, file association, installer).
- Memory/CPU measurements on the target laptop.

## Known limits / pending
- Text selection works on one page at a time and is disabled on rotated pages.
- Library-wide full-text indexing: not implemented (toggle is disabled). Ctrl+F searches the open PDF.
- Keyboard shortcuts are listed but cannot be remapped.
- Password-protected PDFs open read-only (PDFium would drop the protection on save).
- Pen strokes have no /InkList entry, so strict editors may show them but not re-edit them.
- Printing renders pages as images through the web view (first 400 pages).
- Removable-drive detection happens on window focus, not instantly.

## Build
GitHub: push the repo, the workflow in `.github/workflows/build.yml` builds the installer and publishes a Release. Local: run `build-windows.bat` (needs Node 20+, Rust, VS Build Tools).
PDFium: `src-tauri/resources/pdfium.dll` (chromium/8165, win-x64). Dev on Linux: set `PDFIUM_PATH`.

## Next steps
1. Run on Windows, fix the first bugs found.
2. Measure idle/reading memory and CPU.
3. Multi-page text selection, optional full-text index, shortcut remapping.

## v0.2.0 changes
- Lighter highlighter (color mixed 58% toward white before it is written to the PDF).
- Star list per PDF (bottom-right star button), toolbar on the left; both collapse when you click outside.
- Glass "grow" animation (`useMorph` in `ui.tsx` + `.morph-in/.morph-out` in `styles.css`).
- New book turn (`BookView` in `Views.tsx`): drag a page edge or tap it; shading and shadow follow the turn.
- Android build: `android/patch-android.sh` runs after `tauri android init` in CI. NOT tested on a real phone yet.
