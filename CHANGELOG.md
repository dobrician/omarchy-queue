# Changelog

## 1.2.2 - 2026-12-09

- The panel opens after 500 ms over the handle. The hover delay increases linearly to 1 second at the farthest point on the edge.
- Moving along the edge adjusts the wait while keeping the time already spent hovering. Leaving the edge cancels the pending reveal.

## 1.2.1 - 2026-09-07

- Fixed cancellation so provider subprocess groups are cleaned up reliably.
- Fixed recovery of pending and failed cards after Done then Undo.
- Preserved separate references when pasting multiple URLs or local paths.
- Accepted valid structured provider output when a provider's main result is unusable.
- Kept the Limited label until a native tool actually reads the dropped reference.
- Ignored hidden HTML fallback content and page chrome when inspecting dynamic pages.
