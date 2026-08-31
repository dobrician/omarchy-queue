# Q(ueue)

![Q(ueue) on an Omarchy desktop](preview.png)

**Pin it. Prioritize it.**

Q(ueue) is a compact working-memory sidebar for Omarchy. Say it as Q; the rest
of the word is only there for anyone who has not heard it out loud. Pin what
matters next and prioritize it in the edge panel. It works like a to-do list, but cards can
also hold links, URIs, local files, folders, and notes. The workflow is
deliberately open-ended.

Drop or paste a reference and the default agent turns it into a compact card
with a title, short summary, priority, and matching icon. Plain text stays a
note.

Cards can be completed, reopened, removed, sorted by priority, and reordered by
dragging. Active and completed cards remain in separate sections. The panel can
be resized, placed on the left or right, and pinned open without covering the
rest of the desktop.

## Requirements

- Omarchy with the Quattro shell and plugin support
- for automatic reference summaries, a configured default agent (`claude`,
  `codex`, and `grok` are currently supported)
- Node.js, Python 3, `gio`, and `wl-paste`
- optional: `ffprobe` adds duration, dimensions, and codec metadata to the
  local audio/video card when the agent is unavailable or cannot process a file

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

The agent runs without any MCP servers. It reaches data sources through
public pages, `curl`, and the command-line tools you allow: one command name
per line in `~/.local/state/omarchy/q-agent/allowed-tools` (seeded with
`curl`; add, for example, an Atlassian CLI to give every agent Jira access).
What works for a host is remembered in
`~/.local/state/omarchy/q-agent/url-tools.md`, so the next drop from that
host skips discovery. When a parse fails, the card names the agent and the
cause, and the agent's last output is kept in `q-agent/last-parse.log`.

Local files and folders are inspected read-only and with a bounded scan. Q(ueue)
rejects script-bearing pseudo-URIs such as `javascript:`, `vbscript:`, and
`data:`. It sends reference metadata or local content to the default agent the
user has configured; access and retention then follow that agent's settings.
Q(ueue) has no telemetry.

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

Removal leaves the user's queue state in `~/.local/state/omarchy/q.json` and
agent memory in `~/.local/state/omarchy/q-agent/` so a later reinstall can pick
them up. They can be deleted separately if no longer needed.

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
