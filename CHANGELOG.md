# Changelog

## 1.2.1 - 2026-09-07

- Fixed cancellation so provider subprocess groups are cleaned up reliably.
- Fixed recovery of pending and failed cards after Done then Undo.
- Preserved separate references when pasting multiple URLs or local paths.
- Accepted valid structured provider output when a provider's main result is unusable.
- Kept the Limited label until a native tool actually reads the dropped reference.
- Ignored hidden HTML fallback content and page chrome when inspecting dynamic pages.
