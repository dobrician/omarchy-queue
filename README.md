# Q(ueue)

![Q(ueue) on an Omarchy desktop](preview.png)

**Pin it. Prioritize it.**

Q(ueue) is a compact working-memory sidebar for Omarchy. Say it as Q; the rest
of the word is only there for anyone who has not heard it out loud. Pin what
matters next and prioritize it in the edge panel. It works like a to-do list, but cards can
also hold links, URIs, local files, folders, and notes. The workflow is
deliberately open-ended.

[Changelog](CHANGELOG.md)

Drop or paste a reference and Q(ueue) turns it into a compact card with a
title, short summary, priority, and matching icon. Plain text stays a note.
Clipboard reads have strict time and size limits.

Cards can be completed, reopened, removed, sorted by priority, and reordered by
dragging. Active and completed cards remain in separate sections. The panel can
be resized, placed on the left or right, and pinned open without covering the
rest of the desktop.

## Requirements

- Omarchy with the Quattro shell and plugin support
- Claude, Codex, or Grok as the configured default agent
- Node.js, Python 3, `gio`, and `wl-paste`
- optional: `ffprobe` with Bubblewrap adds duration, dimensions, and codec
  metadata to local audio and video cards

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

Hover over the panel handle for half a second to open the panel. The wait grows
to one second as you move farther from the handle along the edge. Click the
handle to open the panel immediately.

Click a card to open its reference. Hover a card to see its full title,
description, and reference. Header actions appear while the panel is hovered or
receiving a drag; the pin remains available at all times.

Tasks can also be written by hand: the header's Add task dialog takes a
title, a description, and a priority, and clicking a text card reopens the
same dialog to edit it.

## Reference parsing

Q(ueue) inspects the dropped reference before invoking the agent. Local paths
are opened component by component without following symlinks. Folder trees,
text samples, ZIP listings and eligible ZIP text previews are bounded; archives
are never extracted. Hidden files, common credential names, keys and special
file types are not read. Public HTTPS pages have private-address, redirect,
content-type, response-size and timeout limits.

Safe mode is the default. Q invokes the selected agent with its normal
environment and configuration, including the MCP servers, plugins, skills and
model settings chosen by the user. Q neither replaces that configuration nor
adds its own tools. The bounded observation, original reference, local basename,
field limits and icon allowlist stay outside model control.

Q never pre-approves tools. When a limited web observation needs one more read,
the agent may select a suitable tool, skill, or MCP server from the user's normal
provider configuration. The provider's native permission request is shown on
the card with the exact action and reason. Allow grants that action once; Deny
keeps the bounded limited result. The same provider run pauses and resumes,
and Q never creates a persistent permission or approval rule. A site login or
HTTP authentication challenge is page state, not an agent permission request,
so Q reports it instead of showing a meaningless approval button.

Requests use the configured agent account and its service retention policy.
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
later reinstall can pick it up.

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
node --test tests/*.test.js
omarchy-plugin-validate .
```

Agent instructions live in `agent/policy.json`. Shared provider setup lives in
`agent/providers.sh`; the editable commands are in
`agent/providers/{claude,codex,grok}/command.sh`.

The panel behavior is adapted from
[sridhar.shelf](https://github.com/srikat/omarchy-shelf), licensed under MIT.
The vendored Solar Line Duotone icons are by 480 Design and licensed under
CC BY 4.0; see [NOTICE](NOTICE). Q(ueue) itself is licensed under [MIT](LICENSE).
