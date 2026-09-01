# Q(ueue)

![Q(ueue) on an Omarchy desktop](preview.png)

**Pin it. Prioritize it.**

Q(ueue) is a compact working-memory sidebar for Omarchy. Say it as Q; the rest
of the word is only there for anyone who has not heard it out loud. Pin what
matters next and prioritize it in the edge panel. It works like a to-do list, but cards can
also hold links, URIs, local files, folders, and notes. The workflow is
deliberately open-ended.

Drop or paste a reference and Q(ueue) turns it into a compact card with a
title, short summary, priority, and matching icon. Plain text stays a note.

Cards can be completed, reopened, removed, sorted by priority, and reordered by
dragging. Active and completed cards remain in separate sections. The panel can
be resized, placed on the left or right, and pinned open without covering the
rest of the desktop.

## Requirements

- Omarchy with the Quattro shell and plugin support
- for AI-polished reference summaries, Claude as the configured default agent
- Node.js, Python 3, `gio`, and `wl-paste`
- optional: `ffprobe` adds duration, dimensions, and codec metadata to local
  audio/video cards when Bubblewrap is available to isolate the probe

Q(ueue) does not install packages or change system configuration.

## Install

```bash
omarchy plugin add https://github.com/dobrician/omarchy-queue.git --enable
```

The optional command-line client can be linked into your user path:

```bash
ln -s ~/.config/omarchy/plugins/dc.q/bin/omarchy-q ~/.local/bin/omarchy-q
```

## Use

Drop a reference on the panel edge, paste from the header, or add one from the
command line:

```bash
omarchy-q add https://example.com /home/alex/Documents "Review release notes"
omarchy-q position right
omarchy-q pin
```

Click a card to open its reference. Hover a card to see its full title,
description, and reference. Header actions appear while the panel is hovered or
receiving a drag; the pin remains available at all times.

Tasks can also be written by hand: the header's Add task dialog takes a
title, a description, and a priority, and clicking a text card reopens the
same dialog to edit it.

## Reference parsing

Q(ueue) acquires a small, bounded observation before invoking the agent. Local
paths are opened without following symlinks; folders are sampled only at the
top level; ZIP archives are listed without extraction. Public pages are fetched
over HTTPS with private-address, redirect, response-size, and timeout limits.
Private pages are not authenticated, and special URI schemes are never opened
by the parser.

Claude receives that observation plus a small allowed-icon catalog, with no
callable tools. Safe mode turns off user and project skills, hooks, MCP,
subagents, and session persistence; administrator-managed policy remains
authoritative. The parser—not the model—keeps the original link and local
basename. Grok and Codex currently use the deterministic card fallback because
their CLIs do not yet provide an equally verifiable tool-free mode.

Up to 32 KiB from supported local text files may be included in the observation
sent to Claude. Hidden files, common credential filenames, and unsupported
binary formats remain metadata-only. Requests use the user's Claude account
and service retention policy; Q(ueue) does not persist a local Claude session.
Q(ueue) rejects `javascript:`, `vbscript:`, and `data:` references and has no
telemetry.

## Command line

```text
omarchy-q add [--quiet] <reference-or-text>...
omarchy-q new
omarchy-q paste
omarchy-q list
omarchy-q show | hide | toggle
omarchy-q pin | unpin | pin-toggle
omarchy-q position left|right
omarchy-q monitor <name>
omarchy-q reveal hover|click
omarchy-q handle on|off
omarchy-q width <pixels>
```

## Remove

```bash
omarchy plugin remove dc.q
```

Removal leaves the user's queue state in `~/.local/state/omarchy/q.json` so a
later reinstall can pick it up. Older releases may also have left an unused
`~/.local/state/omarchy/q-agent/` directory; current versions never read it.

## Settings

Q(ueue) remembers these settings in `~/.local/state/omarchy/q.json`:

| Setting | Default | Change it with |
| --- | --- | --- |
| `edge` | `right` | `omarchy-q position left\|right` |
| `pinned` | off | pin button or `omarchy-q pin` |
| `reveal` | `hover` | `omarchy-q reveal hover\|click` |
| `handle` | on | `omarchy-q handle on\|off` |
| `screen` | first monitor | `omarchy-q monitor NAME` |

## Development

```bash
node --test tests/model.test.js
omarchy-plugin-validate .
```

The panel behavior is adapted from
[sridhar.shelf](https://github.com/srikat/omarchy-shelf), licensed under MIT.
The vendored Solar Line Duotone icons are by 480 Design and licensed under
CC BY 4.0; see [NOTICE](NOTICE). Q(ueue) itself is licensed under [MIT](LICENSE).
