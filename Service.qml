// Q - a sliding edge inbox for references and notes.
//
// The plugin is a `service` rather than a `panel` because it has to be on
// screen *before* it is asked for: the whole gesture is picking a reference up in
// another window and throwing it at the edge, and you cannot summon a panel
// with something already in your hand. One layer-shell surface lives on a screen
// edge for the whole session, and an input mask keeps it out of the way.
//
// That mask is the load-bearing part. A layer surface that claims the whole
// screen eats the mouse press that *starts* a drag in the window underneath.
// The mask never covers more than the panel, and there is deliberately no
// click-outside dismissal overlay.

import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Wayland
import qs.Commons
import "QModel.js" as Model

Scope {
  id: root

  // Injected by shell.qml for service plugins.
  property var shell: null
  property var manifest: null

  // ------------------------------------------------------------- geometry
  //
  // Which side the sidebar lives on: "right" (default) or "left".
  property string edge: "right"
  // True when the shelf hangs off the far side, so "closed" means translating
  // toward higher coordinates rather than toward zero.
  readonly property bool atFarSide: root.edge === "right"

  property int panelWidth: Style.space(380)
  property bool resizing: false
  // This is also the exclusive zone when pinned.
  readonly property int thickness: root.panelWidth

  // The hot edge. Thin enough that it costs nothing to leave armed, wide
  // enough to hit by throwing the cursor at the screen edge without aiming.
  readonly property int edgeWidth: Style.space(8)
  readonly property int rowHeight: Style.space(84)
  readonly property int gap: Style.gapsOut
  readonly property int cornerRadius: Style.cornerRadius
  readonly property string fontFamily: Style.font.family

  // Hovering the hot edge opens the shelf after a short dwell, so brushing
  // past the screen edge on the way somewhere else does not fling it open.
  readonly property int revealDelay: 500
  readonly property int farEdgeRevealDelay: 1000
  readonly property int hideDelay: 420

  // `show` from the IPC has no pointer behind it, so nothing will ever leave
  // the surface and close it again. It lingers this long instead, which is
  // enough to read what is on the shelf. `add` deliberately does not: it has
  // just put something there that you may want to drag straight back out.
  readonly property int lingerDelay: 3000

  // ---------------------------------------------------------------- colors
  readonly property color background: Color.menu.background
  readonly property color foreground: Color.menu.text
  readonly property color borderColor: Color.menu.border
  readonly property color accent: Color.accent
  // NOT Color.muted. That token is decorative - in Tokyo Night it is #414868
  // on a #1a1b26 card, a contrast ratio of 1.9:1, which is invisible at
  // caption size. Secondary text here is the theme foreground held back with
  // alpha instead, which lands near 4.6:1 on the same card and follows any
  // theme's own foreground rather than its idea of "muted".
  readonly property color muted: Util.alpha(Color.foreground, 0.72)
  readonly property color rowFill: Util.alpha(Color.foreground, 0.05)
  readonly property color rowFillHover: Util.alpha(Color.foreground, 0.11)

  // ----------------------------------------------------------------- state
  property var items: []
  property var displayItems: []
  property bool showDone: false
  property bool pinned: false
  property bool opened: false
  // What the surface underneath is doing, mirrored up here because the window
  // is a `Variants` delegate now: its ids are out of scope from the root, and
  // they stop existing at all while there is no screen to put it on. The
  // delegate keeps these in step and clears them on its way out.
  property bool surfaceHovered: false
  property bool dragOverSurface: false
  // Whether the state file has been read yet. Saving before it lands would
  // write an empty shelf over the items still in flight.
  property bool stateLoaded: false
  // True while a row is being reordered, so the DropArea ignores that drag
  // and auto-hide stays out of the way until the drop lands.
  property bool dragOutActive: false
  property bool addDialogOpen: false
  property string manualEditUid: ""
  property string manualEditTitle: ""
  property string manualEditDescription: ""
  property string manualEditPriority: "none"
  property bool reactivateDialogOpen: false
  property string reactivateUid: ""
  property string reactivateTitle: ""
  readonly property string pluginBin: homeDir + "/.config/omarchy/plugins/dc.q/bin/"
  // How the shelf comes out on its own. "hover" rests the pointer on its edge;
  // "click" waits for the handle to be clicked, for anyone who would rather
  // the screen edge stayed inert -- it is also where scrollbars and window
  // edges live. Either way a drag arriving at the edge still opens it, and
  // the handle is always clickable.
  property string reveal: "hover"
  readonly property bool revealsOnHover: root.reveal === "hover"

  // Whether the handle is painted. The hot edge keeps working either way --
  // this hides the marker, not the target -- so a click, a hover or a drag at
  // the edge still opens the shelf with nothing drawn there.
  property bool showHandle: true

  property string flash: ""
  // Set by whichever row has a button under the pointer; the footer reads it.
  property string rowHint: ""
  property Item tooltipTarget: null
  property string tooltipText: ""
  // Provider approvals belong to one live process and are never serialized.
  property string pendingApprovalId: ""
  property string pendingApprovalUid: ""
  property var pendingApprovalBackup: null
  property string cancelledParseUid: ""
  property bool safeModeActive: true
  property int modeGeneration: 0
  property bool modeRefreshPending: false
  property double revealEnteredAt: 0
  property double revealDeadline: 0

  readonly property string homeDir: Quickshell.env("HOME") || ""
  readonly property string pluginRoot: homeDir + "/.config/omarchy/plugins/dc.q"
  readonly property string statePath: Model.stateFile(homeDir, Quickshell.env("XDG_STATE_HOME"))
  readonly property int count: items.length
  readonly property int openCount: Model.activeCount(root.items)
  readonly property int doneCount: root.count - root.openCount

  // ------------------------------------------------------------- behaviour

  function stopTimers() {
    root.cancelReveal()
    hideTimer.stop()
    lingerTimer.stop()
  }

  function cancelReveal() {
    revealTimer.stop()
    root.revealEnteredAt = 0
    root.revealDeadline = 0
  }

  function scheduleReveal(delay) {
    var now = Date.now()
    if (root.revealEnteredAt === 0)
      root.revealEnteredAt = now

    var deadline = root.revealEnteredAt + delay
    if (revealTimer.running && deadline === root.revealDeadline)
      return

    root.revealDeadline = deadline
    var remaining = deadline - now
    if (remaining <= 0) {
      root.show()
      return
    }

    revealTimer.interval = remaining
    revealTimer.restart()
  }

  function revealTimerFired() {
    if (!root.surfaceHovered || !root.revealsOnHover || root.opened) {
      root.cancelReveal()
      return
    }
    var remaining = root.revealDeadline - Date.now()
    if (remaining <= 0) {
      root.show()
      return
    }
    revealTimer.interval = remaining
    revealTimer.restart()
  }

  function show() {
    root.stopTimers()
    root.opened = true
  }

  function hide() {
    if (root.pinned)
      return
    root.stopTimers()
    root.rowHint = ""
    root.hideTooltip()
    root.resetDialogs()
    root.opened = false
  }

  function toggle() {
    if (root.opened && !root.pinned) root.hide()
    else root.show()
  }

  // Pinning is what turns the shelf from a peek into a place: it stays open
  // and reserves its column, so tiled windows shrink beside it instead of
  // sitting underneath.
  function setPinned(value) {
    root.pinned = !!value
    if (root.pinned) root.show()
    else hideTimer.restart()
    root.save()
  }

  function togglePin() { root.setPinned(!root.pinned) }

  function setPanelSize(value) {
    var next = Model.normalizeWidth(value)
    root.panelWidth = next
    return next
  }

  function setEdge(value) {
    var next = String(value).trim().toLowerCase()
    if (next !== "left" && next !== "right")
      return root.edge
    if (next === root.edge)
      return next
    // Closing first would animate the card out toward its old edge while the
    // window is already re-anchored to the new one. Snapping shut is the
    // honest transition here.
    var wasOpen = root.opened
    root.opened = false
    root.edge = next
    root.save()
    if (wasOpen || root.pinned)
      Qt.callLater(function() { root.opened = true })
    root.say("Q moved to the " + next)
    return next
  }

  function setReveal(value) {
    root.reveal = Model.normalizeReveal(value)
    if (!root.revealsOnHover)
      root.cancelReveal()
    root.save()
    root.say(root.revealsOnHover ? "Opens when you rest on the edge"
                                 : "Opens when you click the handle")
    return root.reveal
  }

  function setShowHandle(value) {
    root.showHandle = !!value
    root.save()
    if (root.showHandle)
      root.say("Handle shown")
    else
      root.say(root.revealsOnHover ? "Handle hidden - the edge still opens on hover"
                                   : "Handle hidden - the edge still opens on a click")
    return root.showHandle
  }

  // Auto-hide, with every reason to stay open checked in one place.
  function considerHiding() {
    if (root.pinned || root.addDialogOpen || root.reactivateDialogOpen
        || root.pendingApprovalId !== "" || root.surfaceHovered
        || root.dragOverSurface || root.dragOutActive || root.resizing)
      return
    root.opened = false
  }

  // --------------------------------------------------------------- content

  function mergeItems(existing, incoming) {
    var merged = Model.merge(existing, incoming)
    var activeUid = root.parseUid
    var active = root.itemByUid(activeUid)
    if (!Model.keepsLiveParse(merged.items, activeUid,
                              active ? active.parseStartedAt : 0))
      root.cancelParse(activeUid)
    return merged
  }

  function addEntries(entries) {
    var incoming = Model.itemsFromDrop(entries, Date.now())
    if (!incoming.length)
      return 0
    var merged = root.mergeItems(root.items, incoming)
    root.setItems(merged.items)
    root.save()
    root.kickParse()
    if (merged.retried > 0)
      root.say(merged.retried === 1 ? "Retrying " + incoming[0].title
                                    : "Retrying " + merged.retried + " items")
    else if (merged.added > 0)
      root.say(merged.added === 1 ? "Added " + incoming[0].title
                                  : "Added " + merged.added + " items")
    else
      root.say("Already on Q")
    return merged.added + merged.retried
  }

  // The dialogs are exclusive: opening one clears the other, and closing
  // either hands the shelf back to auto-hide unless something still holds it.
  function resetDialogs() {
    root.addDialogOpen = false
    root.manualEditUid = ""
    root.manualEditTitle = ""
    root.manualEditDescription = ""
    root.manualEditPriority = "none"
    root.reactivateDialogOpen = false
    root.reactivateUid = ""
    root.reactivateTitle = ""
  }

  function closeDialog() {
    root.resetDialogs()
    if (!root.pinned && !root.surfaceHovered)
      hideTimer.restart()
  }

  function itemByUid(uid) {
    var index = Model.itemIndex(root.items, uid)
    return index < 0 ? null : root.items[index]
  }

  function showAddDialog() {
    root.hideTooltip()
    root.resetDialogs()
    root.addDialogOpen = true
    root.show()
  }

  function showEditDialog(uid) {
    var item = root.itemByUid(uid)
    if (!item || item.kind !== "text" || item.link)
      return
    root.hideTooltip()
    root.resetDialogs()
    root.manualEditUid = item.uid
    root.manualEditTitle = item.title || ""
    root.manualEditDescription = item.description || ""
    root.manualEditPriority = Model.normalizePriority(item.priority)
    root.addDialogOpen = true
    root.show()
  }

  function saveManualTask(title, description, priority) {
    if (root.manualEditUid) {
      var edited = Model.editManualItem(root.items, root.manualEditUid, title, description, priority)
      if (!edited.updated)
        return 0
      root.setItems(edited.items)
      root.save()
      root.closeDialog()
      root.say("Task updated")
      return 1
    }
    var item = Model.makeManualItem(title, description, priority, Date.now())
    if (!item)
      return 0
    var merged = root.mergeItems(root.items, [item])
    root.setItems(merged.items)
    root.save()
    root.closeDialog()
    root.say(merged.added > 0 ? "Task added" : "Already on Q")
    return merged.added
  }

  function showReactivateDialog(uid) {
    var item = root.itemByUid(uid)
    if (!item || item.status !== "done")
      return
    root.hideTooltip()
    root.resetDialogs()
    root.reactivateUid = uid
    root.reactivateTitle = Model.displayTitle(item)
    root.reactivateDialogOpen = true
    root.show()
  }

  function confirmReactivate() {
    var uid = root.reactivateUid
    root.closeDialog()
    if (!uid)
      return
    root.setItems(Model.markUndone(root.items, uid))
    root.save()
    root.kickParse()
    root.say("Reactivated")
  }

  function setItems(next) {
    root.items = Model.normalizeItemOrder(next)
    root.displayItems = Model.visibleItems(root.items, root.showDone)
  }

  function showTooltip(target, text) {
    if (!target || !text || root.dragOutActive || root.dragOverSurface)
      return
    root.tooltipTarget = target
    root.tooltipText = String(text)
  }

  function hideTooltip(target) {
    if (target && root.tooltipTarget !== target)
      return
    root.tooltipTarget = null
    root.tooltipText = ""
  }

  function completeUid(uid) {
    root.hideTooltip()
    var current = root.itemByUid(uid)
    root.cancelParse(uid)
    if (current && current.status === "done") {
      root.setItems(Model.markUndone(root.items, uid))
      root.kickParse()
      root.say("Undone")
    } else {
      root.setItems(Model.markDone(root.items, uid))
      root.say("Done")
    }
    root.rowHint = ""
    root.save()
  }

  function trashUid(uid) {
    root.hideTooltip()
    root.cancelParse(uid)
    root.setItems(Model.trashItem(root.items, uid))
    root.rowHint = ""
    root.save()
    root.say("Removed")
  }

  function approveUid(uid) {
    root.answerApproval(uid, "allow")
  }

  function denyApprovalUid(uid) {
    root.answerApproval(uid, "deny")
  }

  function cancelParse(uid) {
    if (uid === "" || uid !== root.parseUid || root.cancelledParseUid === uid)
      return
    root.cancelledParseUid = uid
    if (uid === root.pendingApprovalUid)
      root.answerApproval(uid, "deny", true)
    else if (parseProc.running)
      parseProc.write('{"cancel":true}\n')
    if (parseProc.running)
      parseProc.signal(15)
  }

  function answerApproval(uid, decision, cancelRun) {
    root.hideTooltip()
    if (!parseProc.running || uid !== root.pendingApprovalUid
        || root.pendingApprovalId === "")
      return
    var response = {
      id: root.pendingApprovalId,
      decision: decision === "allow" ? "allow" : "deny"
    }
    if (cancelRun === true)
      response.cancel = true
    parseProc.write(JSON.stringify(response) + "\n")
    var backup = root.pendingApprovalBackup
    root.setItems(root.items.map(function (item) {
      if (item.uid !== uid)
        return item
      var next = backup ? Model.copyItem(backup) : Model.copyItem(item)
      next.status = "pending"
      next.approvalRequired = false
      next.approvalAgent = ""
      return next
    }))
    root.pendingApprovalId = ""
    root.pendingApprovalUid = ""
    root.pendingApprovalBackup = null
    root.rowHint = ""
    root.say(decision === "allow" ? "Allowed once" : "Denied")
  }

  function trashAllDone() {
    root.hideTooltip()
    root.setItems(Model.trashDone(root.items))
    root.save()
    root.say("Done items removed")
  }

  function toggleShowDone() {
    root.hideTooltip()
    root.showDone = !root.showDone
    root.displayItems = Model.visibleItems(root.items, root.showDone)
  }

  function sortByPriority() {
    root.hideTooltip()
    root.setItems(Model.sortActiveByPriority(root.items))
    root.save()
    root.say("Active tasks sorted by priority")
  }

  function clearQueue() {
    root.cancelParse(root.parseUid)
    root.setItems([])
    root.rowHint = ""
    root.hideTooltip()
    root.save()
  }

  function reorder(from, to) {
    var vis = Model.visibleItems(root.items, root.showDone)
    if (from < 0 || to < 0 || from >= vis.length || to >= vis.length)
      return
    var fromUid = vis[from].uid
    var toUid = vis[to].uid
    var outcome = Model.reorderItem(root.items, fromUid, toUid)
    root.setItems(outcome.items)
    root.save()
    if (outcome.promptReactivate)
      root.showReactivateDialog(fromUid)
  }

  function openLink(link) {
    var reference = Model.normalizeReference(link)
    if (!reference)
      return
    Quickshell.execDetached(["gio", "open", reference])
    root.say("Opened")
  }

  function pasteClipboard() {
    if (pasteProc.running)
      return
    pasteProc.command = ["timeout", "--signal=TERM", "--kill-after=1s", "5s",
                         root.pluginBin + "omarchy-q-clipboard"]
    pasteProc.running = true
  }

  function applyClipboard(raw, exitCode) {
    var text = ""
    var html = ""
    var unavailable = Number(exitCode) !== 0
    try {
      var parsed = JSON.parse(String(raw || ""))
      text = parsed && parsed.text ? String(parsed.text) : ""
      html = parsed && parsed.html ? String(parsed.html) : ""
      unavailable = unavailable || !!(parsed && parsed.error)
    } catch (e) {
      text = String(raw || "")
    }
    var entries = Model.entriesFromClipboard(text, html)
    if (!entries.length) {
      root.say(unavailable ? "Clipboard unavailable or too large" : "Clipboard empty")
      return 0
    }
    return root.addEntries(entries)
  }

  // A one-line status in the footer instead of a desktop notification: the
  // shelf is already on screen whenever it has something to say.
  function say(message) {
    root.flash = String(message)
    flashTimer.restart()
  }

  Timer {
    id: flashTimer
    interval: 1800
    onTriggered: root.flash = ""
  }

  function refreshAgentMode() {
    root.safeModeActive = true
    root.modeGeneration++
    modeRefreshTimer.restart()
  }

  function runAgentModeCheck() {
    if (modeProc.running) {
      root.modeRefreshPending = true
      return
    }
    root.modeRefreshPending = false
    modeProc.generation = root.modeGeneration
    modeProc.command = ["timeout", "2", root.pluginBin + "omarchy-q-mode"]
    modeProc.running = true
  }

  Timer {
    id: modeRefreshTimer
    interval: 120
    onTriggered: root.runAgentModeCheck()
  }

  Process {
    id: modeProc
    property int generation: 0
    stdout: StdioCollector {
      id: modeOut
      waitForEnd: true
    }
    onExited: function (exitCode) {
      if (modeProc.generation === root.modeGeneration) {
        var fields = String(modeOut.text || "").trim().split("\t")
        root.safeModeActive = !(Number(exitCode) === 0 && fields.length === 2
                                && /^(claude|codex|grok)$/.test(fields[0])
                                && fields[1] === "unrestricted")
      }
      if (root.modeRefreshPending || modeProc.generation !== root.modeGeneration)
        Qt.callLater(function() { root.runAgentModeCheck() })
    }
  }

  FileView {
    path: root.homeDir + "/.config/omarchy/defaults/agent"
    preload: false
    watchChanges: true
    printErrors: false
    onFileChanged: root.refreshAgentMode()
    onLoadFailed: root.refreshAgentMode()
  }

  FileView {
    path: root.pluginRoot + "/agent/providers/claude/command.sh"
    preload: false
    watchChanges: true
    printErrors: false
    onFileChanged: root.refreshAgentMode()
    onLoadFailed: root.refreshAgentMode()
  }

  FileView {
    path: root.pluginRoot + "/agent/providers/codex/command.sh"
    preload: false
    watchChanges: true
    printErrors: false
    onFileChanged: root.refreshAgentMode()
    onLoadFailed: root.refreshAgentMode()
  }

  FileView {
    path: root.pluginRoot + "/agent/providers/grok/command.sh"
    preload: false
    watchChanges: true
    printErrors: false
    onFileChanged: root.refreshAgentMode()
    onLoadFailed: root.refreshAgentMode()
  }

  // ----------------------------------------------------- persistence + stat

  function save() {
    if (!root.statePath)
      return
    if (!root.stateLoaded) {
      root.savePending = true
      return
    }
    // One write at a time. `save()` serializes whatever the shelf holds now,
    // so a write that arrives mid-flight is not lost by being skipped: the
    // one that runs after it carries the same state and more.
    if (saveProc.running) {
      root.savePending = true
      return
    }
    var text = Model.serialize(root.items, root.pinned, root.reveal, root.edge,
                               root.showHandle, root.screenName, root.panelWidth)
    saveProc.payload = text
    saveProc.command = ["timeout", "2", "python3", root.pluginBin + "omarchy-q-state",
                        "write", root.statePath, String(Model.byteLength(text))]
    saveProc.running = true
  }

  function restore(text) {
    var earlyItems = root.items.slice()
    var state = Model.deserialize(text)
    var merged = root.mergeItems(state.items, earlyItems)
    root.setItems(merged.items)
    root.pinned = state.pinned
    root.reveal = state.reveal
    root.showHandle = state.handle
    root.edge = state.edge
    root.screenName = state.screen
    root.panelWidth = state.width
    root.stateLoaded = true
    root.pickScreen()
    if (root.pinned)
      root.opened = true
    if (root.savePending) {
      root.savePending = false
      Qt.callLater(function() { root.save() })
    }
    root.kickParse()
  }

  // The state file is read and written by bin/omarchy-q-state, which walks
  // the path one descriptor at a time so nothing between a check and a use
  // can be renamed underneath it. A refused read prints nothing, which
  // deserialize answers with an empty shelf; a refused write exits non-zero
  // and changes nothing. See the helper for the full reasoning.
  function loadState() {
    if (!root.statePath)
      return
    loadProc.command = ["timeout", "2", "python3", root.pluginBin + "omarchy-q-state",
                        "read", root.statePath, String(Model.MAX_STATE_BYTES)]
    loadProc.running = true
  }

  Process {
    id: loadProc
    stdout: StdioCollector {
      waitForEnd: true
      // Empty covers every refusal as well as a missing file, and deserialize
      // answers all of them with an empty shelf and defaults.
      onStreamFinished: root.restore(text)
    }
  }

  // The payload goes over stdin rather than argv: /proc/<pid>/cmdline is
  // readable by every account on the machine, and the shelf is a list of the
  // files someone is working on.
  property bool savePending: false

  Process {
    id: saveProc
    property string payload: ""
    property int retries: 0
    stdinEnabled: true
    onStarted: {
      write(payload)
      payload = ""
    }
    onExited: function (exitCode) {
      var retry = Number(exitCode) !== 0 && saveProc.retries < 1
      if (Number(exitCode) === 0)
        saveProc.retries = 0
      else if (retry)
        saveProc.retries++
      else {
        saveProc.retries = 0
        root.say("Could not save queue")
      }
      if (root.savePending || retry) {
        root.savePending = false
        Qt.callLater(function() { root.save() })
      }
    }
  }

  property string parseUid: ""
  readonly property bool hasPending: {
    for (var i = 0; i < root.items.length; i++)
      if (root.items[i].status === "pending") return true
    return false
  }

  function nextPending() {
    for (var i = 0; i < root.items.length; i++) {
      if (root.items[i].status === "pending" && root.items[i].kind === "link" && root.items[i].link)
        return root.items[i]
    }
    return null
  }

  function startParse(item) {
    var started = Date.now()
    root.parseUid = item.uid
    root.setItems(root.items.map(function (entry) {
      if (entry.uid !== item.uid)
        return entry
      var copy = Model.copyItem(entry)
      copy.parseStartedAt = started
      return copy
    }))
    parseProc.command = [root.pluginBin + "omarchy-q-parse", item.link]
    parseProc.running = true
  }

  function kickParse() {
    if (parseProc.running)
      return
    var item = root.nextPending()
    if (!item)
      return
    root.startParse(item)
  }

  function handleParserControl(line) {
    var prefix = "Q_APPROVAL\t"
    var raw = String(line || "")
    if (raw.indexOf(prefix) !== 0 || root.parseUid === ""
        || root.pendingApprovalId !== "")
      return
    var request = null
    try {
      request = JSON.parse(raw.slice(prefix.length))
    } catch (error) {
      return
    }
    var id = String(request.id || "")
    var provider = Model.normalizeAgent(request.provider)
    if (!/^[0-9a-f]{32}$/.test(id) || provider === "")
      return
    if (root.parseUid === root.cancelledParseUid)
      return
    var current = root.itemByUid(root.parseUid)
    if (!current || current.status !== "pending")
      return
    var action = String(request.action || "Permission requested")
    var reason = String(request.reason || "")
    var detail = String(request.detail || "")
    if (action.length > 128 || reason.length > 1024 || detail.length > 4096)
      return
    var description = action
    if (reason !== "")
      description += ": " + reason
    if (detail !== "")
      description += (reason !== "" ? " — " : ": ") + detail
    root.pendingApprovalId = id
    root.pendingApprovalUid = current.uid
    root.pendingApprovalBackup = Model.copyItem(current)
    root.setItems(root.items.map(function (item) {
      if (item.uid !== current.uid)
        return item
      var next = Model.copyItem(item)
      next.status = "approval"
      next.description = description.slice(0, Model.MAX_DESCRIPTION)
      next.approvalRequired = true
      next.approvalAgent = provider
      next.approvalAction = action
      next.approvalReason = reason
      next.approvalDetail = detail
      return next
    }))
    root.show()
    root.say(provider.charAt(0).toUpperCase() + provider.slice(1) + " needs permission")
  }

  function applyParseOutput(text, code) {
    var uid = root.parseUid
    var cancelled = uid !== "" && uid === root.cancelledParseUid
    var now = Date.now()
    root.parseUid = ""
    root.cancelledParseUid = ""
    root.pendingApprovalId = ""
    root.pendingApprovalUid = ""
    root.pendingApprovalBackup = null
    if (cancelled) {
      root.kickParse()
      return
    }
    var parsed = Model.parseAgentOutput(text)
    var reason = parsed ? "" : (code === 0 ? "The default agent did not return usable JSON." : "The default agent could not process this reference.")
    var finished = null
    root.setItems(root.items.map(function (item) {
      if (item.uid !== uid)
        return item
      finished = Model.applyParse(item, parsed, reason, now)
      return finished
    }))
    if (finished)
      console.log("dc.q parse " + (finished.ticketId || finished.title) + " " + (Model.formatParseMs(finished.parseMs) || "0.0s") + " status=" + finished.status)
    root.save()
    if (finished && finished.parseMs)
      root.say(finished.ticketId || finished.title)
    root.kickParse()
  }

  Process {
    id: pasteProc
    stdout: StdioCollector {
      id: pasteOut
      waitForEnd: true
    }
    onExited: function (exitCode) { root.applyClipboard(pasteOut.text, exitCode) }
  }

  Process {
    id: parseProc
    stdinEnabled: true
    stdout: StdioCollector {
      id: parseOut
      waitForEnd: true
    }
    stderr: SplitParser {
      onRead: function (line) { root.handleParserControl(line) }
    }
    onExited: function (exitCode) { root.applyParseOutput(parseOut.text, exitCode) }
  }

  Component.onCompleted: {
    // No `mkdir -p` here any more: creating the directories by pathname is
    // the same unanchored walk the write path exists to avoid, so the helper
    // makes them itself, descriptor by descriptor, on the first save.
    root.loadState()
    root.pickScreen()
    root.refreshAgentMode()
  }

  // ------------------------------------------------------------------- IPC

  IpcHandler {
    target: "q"

    function show(): void { root.show(); lingerTimer.restart() }
    function hide(): void { root.setPinned(false); root.hide() }
    function toggle(): void { root.toggle() }
    function pin(): string { root.setPinned(true); return "pinned" }
    function unpin(): string { root.setPinned(false); return "unpinned" }
    function togglePin(): string { root.togglePin(); return root.pinned ? "pinned" : "unpinned" }

    // "left" | "right"; anything else is rejected and the current side is
    // reported back unchanged.
    function position(value: string): string {
      if (String(value).trim() === "")
        return root.edge
      return root.setEdge(value)
    }

    // "hover" | "click"; empty reports the current mode, anything else
    // toggles between the two.
    function reveal(mode: string): string {
      var text = String(mode).trim().toLowerCase()
      if (text === "") return root.reveal
      if (text === "hover" || text === "click") return root.setReveal(text)
      return root.setReveal(root.revealsOnHover ? "click" : "hover")
    }

    // "on" | "off"; empty reports, anything else toggles.
    function handle(mode: string): string {
      var text = String(mode).trim().toLowerCase()
      if (text === "") return root.showHandle ? "on" : "off"
      if (text === "on" || text === "true") root.setShowHandle(true)
      else if (text === "off" || text === "false") root.setShowHandle(false)
      else root.setShowHandle(!root.showHandle)
      return root.showHandle ? "on" : "off"
    }

    // The spelling this setting had before it grew a second mode.
    // "on" | "off" | anything else toggles.
    function hover(mode: string): string {
      var text = String(mode).trim().toLowerCase()
      if (text === "on" || text === "true") root.setReveal("hover")
      else if (text === "off" || text === "false") root.setReveal("click")
      else root.setReveal(root.revealsOnHover ? "click" : "hover")
      return root.revealsOnHover ? "on" : "off"
    }

    function add(argument: string): string {
      var added = root.addFromArgument(argument)
      root.show()
      lingerTimer.restart()
      return String(added)
    }

    function addQuiet(argument: string): string {
      return String(root.addFromArgument(argument))
    }

    function paste(): string {
      root.pasteClipboard()
      root.show()
      lingerTimer.restart()
      return "paste"
    }

    function newTask(): string {
      root.showAddDialog()
      return "open"
    }

    function remove(argument: string): string {
      var before = root.items.length
      var uids = root.uidsFromArgument(argument)
      for (var i = 0; i < uids.length; i++)
        root.trashUid(uids[i])
      return String(before - root.items.length)
    }

    // A connector name as the compositor spells it, "DP-1" or "eDP-1". Empty
    // reports the screen the shelf is on, which is the chosen one whenever it
    // is connected.
    function monitor(name: string): string {
      if (String(name).trim() === "")
        return root.targetScreen ? root.targetScreen.name : root.screenName
      return root.setScreen(name)
    }

    function list(): string {
      return root.items.map(function (item) {
        return item.uid + "\t" + Model.displayTitle(item)
      }).join("\n")
    }
    function count(): string { return String(root.items.length) }
    function clear(): string {
      root.clearQueue()
      return "0"
    }

    function width(value: string): string {
      if (String(value).trim() === "")
        return String(root.panelWidth)
      var next = root.setPanelSize(value)
      root.save()
      return String(next)
    }

    function nudge(delta: string): string {
      if (!root.opened)
        return "closed"
      var n = Number(delta)
      if (!isFinite(n) || n === 0)
        n = 40
      var current = root.panelWidth
      var next = root.setPanelSize(current + n)
      root.save()
      root.say(next + "px")
      return String(next)
    }
  }

  function entriesFromArgument(argument) {
    var text = String(argument)
    var entries = null
    try {
      var parsed = JSON.parse(text)
      if (Array.isArray(parsed))
        entries = parsed
      else if (parsed && Array.isArray(parsed.entries))
        entries = parsed.entries
      else if (parsed && Array.isArray(parsed.paths))
        entries = parsed.paths
    } catch (e) {
    }
    if (!entries)
      entries = text.split("\n")
    return entries
  }

  function addFromArgument(argument) {
    return root.addEntries(root.entriesFromArgument(argument))
  }

  function dropString(drop, mime) {
    try {
      var value = drop.getDataAsString(mime)
      return value ? String(value) : ""
    } catch (e) {
      return ""
    }
  }

  function dropMimeCanContainEntries(mime) {
    var type = String(mime || "").toLowerCase()
    return type.indexOf("text/") === 0
        || type.indexOf("uri-list") !== -1
        || type.indexOf("url") !== -1
        || type === "x-special/gnome-copied-files"
  }

  function dragHasEntries(drag) {
    if (drag.hasUrls || drag.hasText || drag.hasHtml)
      return true
    var formats = drag.formats || []
    for (var i = 0; i < formats.length; i++)
      if (root.dropMimeCanContainEntries(formats[i]))
        return true
    return false
  }

  function appendDropEntry(entries, seen, value) {
    var decoded = Model.decodeDropText(String(value || "")).trim()
    // URI lists are tiny. Refuse accidental binary-to-string conversions and
    // oversized app payloads before they reach the queue model.
    if (!decoded || decoded.length > 65536 || seen[decoded])
      return
    seen[decoded] = true
    entries.push(decoded)
  }

  function entriesFromDrop(drop) {
    var direct = []
    var uriList = []
    var browserUrl = []
    var plain = []
    var html = []
    var otherText = []
    var seenDirect = {}
    var seenUri = {}
    var seenBrowser = {}
    var seenPlain = {}
    var seenHtml = {}
    var seenOther = {}
    if (drop.hasUrls) {
      for (var i = 0; i < drop.urls.length; i++)
        root.appendDropEntry(direct, seenDirect, drop.urls[i])
    }
    if (drop.hasText && String(drop.text).trim())
      root.appendDropEntry(plain, seenPlain, drop.text)
    if (drop.hasHtml && String(drop.html).trim())
      root.appendDropEntry(html, seenHtml, drop.html)
    var formats = drop.formats || []
    for (var f = 0; f < formats.length; f++) {
      var mime = String(formats[f])
      if (!root.dropMimeCanContainEntries(mime))
        continue
      var type = mime.toLowerCase()
      if (type === "text/plain" || type === "text/html")
        continue
      if (type.indexOf("uri-list") !== -1 || type === "x-special/gnome-copied-files")
        root.appendDropEntry(uriList, seenUri, root.dropString(drop, mime))
      else if (type.indexOf("url") !== -1)
        root.appendDropEntry(browserUrl, seenBrowser, root.dropString(drop, mime))
      else if (type.indexOf("text/") === 0)
        root.appendDropEntry(otherText, seenOther, root.dropString(drop, mime))
    }
    var references = Model.preferredDropReferences([
      { entries: direct, multiple: true },
      { entries: uriList, multiple: true },
      { entries: browserUrl, multiple: false },
      { entries: plain, multiple: true },
      { entries: html, multiple: false },
      { entries: otherText, multiple: false }
    ])
    if (references.length)
      return references
    return plain.length ? [plain[0]] : (otherText.length ? [otherText[0]] : [])
  }

  function uidsFromArgument(argument) {
    return root.entriesFromArgument(argument).map(function (value) { return String(value) })
  }

  // --------------------------------------------------------------- surface

  Timer {
    id: revealTimer
    interval: root.revealDelay
    onTriggered: root.revealTimerFired()
  }

  Timer {
    id: hideTimer
    interval: root.hideDelay
    onTriggered: root.considerHiding()
  }

  // Only `show` from the IPC arms this one - a hover reveal ends when the
  // pointer leaves, and a pinned, hovered or mid-drag shelf is held open by
  // considerHiding().
  Timer {
    id: lingerTimer
    interval: root.lingerDelay
    onTriggered: root.considerHiding()
  }

  // ---------------------------------------------------------------- screen
  //
  // A layer surface belongs to the screen it was created on, and when the
  // compositor destroys that screen the surface goes with it. Nothing brings
  // it back: the service keeps running, the state file is intact and the IPC
  // still answers - `omarchy-shelf show` returns success - but there is no
  // shelf on screen until the shell is restarted. That is not a rare corner.
  // Every DisplayPort link drop, dock unplug and monitor power cycle takes the
  // outputs away for a moment, and Qt hands out a nameless placeholder screen
  // while they are gone.
  //
  // So the window is a `Variants` delegate over a single screen rather than a
  // bare PanelWindow, the way the bar and the background are: screens coming
  // and going destroy and rebuild the surface. One shelf, not one per monitor
  // - it is a place to put things, and two of them would be two places.

  // A screen the compositor will actually put a surface on. The placeholder Qt
  // invents when every output is gone has no name and no size, and a layer
  // surface on it draws nothing and never recovers.
  function isRealScreen(candidate) {
    return !!candidate && !!candidate.name && candidate.width > 0 && candidate.height > 0
  }

  // Which monitor the shelf lives on, held by name rather than by object so
  // that unplugging and replugging one puts the shelf back where it was
  // instead of leaving it wherever the fallback dropped it. The name is
  // learned once, from the first screen the shelf ever gets, and then written
  // to the state file: re-learning it on every change would overwrite the
  // choice with the fallback at exactly the moment the preferred monitor is
  // unplugged, and re-learning it on every start would hand the shelf to
  // whichever screen the compositor happened to list first that time.
  property string screenName: ""
  property var targetScreen: null

  // Assigned rather than bound. A binding that read `screenName` while the
  // handler for it wrote one back is a binding loop as far as QML is
  // concerned, however well it settles, and it says so every time the screens
  // change.
  function pickScreen() {
    var screens = Quickshell.screens || []
    var preferred = null
    var fallback = null

    for (var i = 0; i < screens.length; i++) {
      var candidate = screens[i]
      if (!root.isRealScreen(candidate))
        continue
      if (!preferred && candidate.name === root.screenName)
        preferred = candidate
      if (!fallback)
        fallback = candidate
    }

    var next = preferred || fallback
    if (root.screenName === "" && root.isRealScreen(next)) {
      root.screenName = next.name
      if (root.stateLoaded)
        root.save()
    }
    root.targetScreen = next
  }

  // A monitor that is not connected is still worth accepting: setting the
  // shelf up for a dock you are not currently at is the reason to type this
  // at all. The shelf waits on the fallback until that screen appears.
  function setScreen(value) {
    var next = Model.normalizeScreen(value)
    if (next === "")
      return root.screenName
    root.screenName = next
    root.save()
    root.pickScreen()
    if (root.targetScreen && root.targetScreen.name === next)
      root.say("Q moved to " + next)
    else
      root.say("Q moves to " + next + " once it is connected")
    return next
  }

  // Monitors arriving and leaving. Every output can be gone at once - a
  // display sleep does it - so this fires with nothing to pick as often as it
  // fires with something, and the shelf has to survive both.
  Connections {
    target: Quickshell

    function onScreensChanged() {
      root.pickScreen()
    }
  }

  Variants {
    model: root.targetScreen ? [root.targetScreen] : []

    delegate: Component {
      Scope {
        id: perScreen
        required property var modelData

        ShelfPanel { screen: perScreen.modelData }

        DialogPanel {
          screen: perScreen.modelData
          open: root.addDialogOpen
          layerName: "omarchy-q-add-task"

          QAddDialog {
            anchors.fill: parent
            opened: root.addDialogOpen
            background: root.background
            foreground: root.foreground
            accent: root.accent
            fontFamily: root.fontFamily
            cornerRadius: root.cornerRadius
            editing: root.manualEditUid !== ""
            initialTitle: root.manualEditTitle
            initialDescription: root.manualEditDescription
            initialPriority: root.manualEditPriority
            onCanceled: root.closeDialog()
            onSubmitted: function (title, description, priority) { root.saveManualTask(title, description, priority) }
          }
        }

        DialogPanel {
          screen: perScreen.modelData
          open: root.reactivateDialogOpen
          layerName: "omarchy-q-reactivate-task"

          QReactivateDialog {
            anchors.fill: parent
            opened: root.reactivateDialogOpen
            taskTitle: root.reactivateTitle
            background: root.background
            foreground: root.foreground
            accent: root.accent
            fontFamily: root.fontFamily
            cornerRadius: root.cornerRadius
            onCanceled: root.closeDialog()
            onAccepted: root.confirmReactivate()
          }
        }
      }
    }
  }

  // A full-screen overlay for one modal dialog. It takes the keyboard only
  // while open, so a closed dialog leaves the shell's focus alone.
  component DialogPanel: PanelWindow {
    id: dialogWindow

    property bool open: false
    property string layerName: ""

    visible: open
    color: "transparent"
    exclusionMode: ExclusionMode.Ignore

    WlrLayershell.namespace: layerName
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.keyboardFocus: open ? WlrKeyboardFocus.Exclusive : WlrKeyboardFocus.None

    anchors {
      top: true
      bottom: true
      left: true
      right: true
    }

    mask: Region {
      width: dialogWindow.width
      height: dialogWindow.height
    }
  }

  // Header buttons share the panel palette and open their tooltip below,
  // right-aligned, so the last one in the strip does not hang off the card.
  component HeaderButton: QIconButton {
    fontFamily: root.fontFamily
    foreground: root.foreground
    accent: root.accent
    muted: root.muted
    tooltipEdge: "bottom"
    tooltipAlign: "right"
  }

  component ShelfPanel: PanelWindow {
    id: window

    // A rebuilt window has never been hovered and has nothing over it, and no
    // leave event is coming to correct a stale `true` - the pointer is
    // wherever it was when the monitor went away. Start from nothing, and
    // start closed unless the shelf is pinned, because an unpinned shelf that
    // came back open has no hover to fall out of.
    Component.onCompleted: {
      root.cancelReveal()
      root.surfaceHovered = false
      root.dragOverSurface = false
      if (!root.pinned)
        root.opened = false
    }

    Component.onDestruction: {
      root.cancelReveal()
      root.surfaceHovered = false
      root.dragOverSurface = false
    }

    color: "transparent"
    WlrLayershell.namespace: "omarchy-q"
    // Hyprland applies exclusive zones from lower layers to higher ones. Keep
    // Q on Overlay so the Top-layer Omarchy bar reserves its row first;
    // pinning then takes a side column only from the area below the bar.
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.None

    // Anchored to the selected side and stretched from top to bottom.
    anchors {
      top: true
      bottom: true
      left: root.edge !== "right"
      right: root.edge !== "left"
    }
    implicitWidth: root.panelWidth
    implicitHeight: 0

    // Unpinned the shelf floats over whatever is underneath; pinned it takes
    // its strip out of the tiling area.
    exclusionMode: root.pinned ? ExclusionMode.Normal : ExclusionMode.Ignore
    exclusiveZone: root.pinned ? root.thickness : 0

    // The input region, and the reason drag-in works at all. Closed, it is the
    // hot edge and nothing else, so a press anywhere else on screen still
    // belongs to the window underneath.
    mask: Region {
      x: (root.opened || !root.atFarSide) ? 0 : window.width - root.edgeWidth
      y: 0
      width: root.opened ? window.width : root.edgeWidth
      height: window.height
    }

    function revealDelayAt(pointerY) {
      var top = handle.y
      var bottom = handle.y + handle.height
      if (pointerY >= top && pointerY <= bottom)
        return root.revealDelay

      var distance = pointerY < top ? top - pointerY : pointerY - bottom
      var farthest = Math.max(top, window.height - bottom)
      if (farthest <= 0)
        return root.revealDelay
      var ratio = Math.min(1, distance / farthest)
      return root.revealDelay + Math.round((root.farEdgeRevealDelay - root.revealDelay) * ratio)
    }

    HoverHandler {
      id: surfaceHover
      onHoveredChanged: {
        root.surfaceHovered = hovered
        if (hovered) {
          hideTimer.stop()
          if (!root.opened && root.revealsOnHover)
            root.scheduleReveal(window.revealDelayAt(point.position.y))
        } else {
          root.cancelReveal()
          if (root.opened && !root.pinned)
            hideTimer.restart()
        }
      }
      onPointChanged: {
        if (hovered && !root.opened && root.revealsOnHover)
          root.scheduleReveal(window.revealDelayAt(point.position.y))
      }
    }

    // Fills the whole surface, not just the card: while the shelf is closed
    // the only part of it you can reach is the hot edge, and a drag landing
    // there has to count. Dropping on those few pixels works even if the card
    // never makes it out.
    DropArea {
      id: dropArea
      anchors.fill: parent

      onContainsDragChanged: root.dragOverSurface = dropArea.containsDrag

      onEntered: drag => {
        if (root.dragOutActive)
          return
        if (!root.dragHasEntries(drag))
          return
        drag.accept(Qt.CopyAction)
        hideTimer.stop()
        root.cancelReveal()
        root.opened = true
      }

      onExited: {
        if (root.opened && !root.pinned)
          hideTimer.restart()
      }

      onDropped: drop => {
        if (root.dragOutActive)
          return
        var entries = root.entriesFromDrop(drop)
        console.log("dc.q drop formats=" + JSON.stringify(drop.formats)
                    + " hasUrls=" + drop.hasUrls
                    + " hasText=" + drop.hasText
                    + " hasHtml=" + drop.hasHtml
                    + " entries=" + entries.length)
        if (!entries.length)
          return
        root.addEntries(entries)
        drop.accept(Qt.CopyAction)
      }
    }

    // ------------------------------------------------------------ hot edge
    //
    // Visible only while the shelf is closed, and only just: a hairline pill
    // that says there is something here without being one more thing on
    // screen. It fills in once the shelf has anything on it.
    //
    // Positioned with x/y rather than anchors: anchoring two opposite sides
    // and a size at once is over-constrained, and every one of these has to
    // flip between the two axes.
    Item {
      id: handle
      width: Style.space(9)
      height: Style.space(78)
      x: root.atFarSide ? parent.width - width : 0
      y: (parent.height - height) / 2
      // The Item is the hit target and only tracks whether the shelf is out.
      // How much of it gets *painted* is a separate question -- `showHandle`
      // takes the marker away without taking the target with it, so the edge
      // still answers a click, a hover or a drag with nothing drawn on it.
      opacity: root.opened ? 0 : 1
      visible: opacity > 0

      Behavior on opacity { NumberAnimation { duration: 140 } }

      // In click mode the handle is the only way in, so it stops being a
      // hairline hint and starts being a control.
      readonly property real paint: !root.showHandle ? 0
        : (surfaceHover.hovered ? 1
           : (root.revealsOnHover ? (root.count > 0 ? 0.75 : 0.35) : 0.9))

      // Clicking the handle opens the shelf in either reveal mode, and is the
      // only way in once hover is switched off. It does not latch: the handle
      // is hidden while the shelf is out, so there would be nothing left to
      // click to put it away. Closing stays what it was -- move off it, or
      // pin it from the header if it should stay.
      HoverHandler {
        cursorShape: Qt.PointingHandCursor
      }

      TapHandler {
        acceptedButtons: Qt.LeftButton
        onTapped: root.toggle()
      }

      // A wallpaper can be any colour, and a bare accent hairline disappears
      // into half of them. The backing is what makes the pill legible without
      // making it loud. It runs off the screen edge so only its inner curve
      // shows, like a tab.
      Rectangle {
        anchors.fill: parent
        anchors.leftMargin: !root.atFarSide ? -parent.width : 0
        anchors.rightMargin: root.atFarSide ? -parent.width : 0
        radius: Math.min(width, height) / 2
        color: Util.alpha(root.background, 0.55)
        opacity: handle.paint

        Behavior on opacity { NumberAnimation { duration: 140 } }
      }

      Rectangle {
        id: pill
        readonly property int thin: surfaceHover.hovered ? Style.space(4) : Style.space(3)
        width: thin
        height: parent.height - Style.space(8)
        radius: Math.min(width, height) / 2
        x: root.atFarSide ? parent.width - width - Style.space(2) : Style.space(2)
        y: (parent.height - height) / 2
        color: root.count > 0 ? root.accent : root.foreground
        opacity: handle.paint

        Behavior on opacity { NumberAnimation { duration: 140 } }
        Behavior on width { NumberAnimation { duration: 140 } }
        Behavior on height { NumberAnimation { duration: 140 } }
      }
    }

    // Drag hovering the closed edge: an accent seam the length of that edge,
    // so the throw has something to land on that you can see mid-drag.
    Rectangle {
      width: Style.space(4)
      height: parent.height
      x: root.atFarSide ? parent.width - width : 0
      y: 0
      color: root.accent
      opacity: dropArea.containsDrag && !root.opened ? 0.9 : 0
      Behavior on opacity { NumberAnimation { duration: 120 } }
    }

    // ---------------------------------------------------------------- card

    Rectangle {
      id: card

      width: root.thickness - root.gap
      height: window.height - root.gap * 2

      // Closed, the card sits one full thickness beyond its edge - entirely
      // off screen. Open, it lands flush against the gap.
      x: root.opened ? (root.atFarSide ? window.width - width - root.gap : root.gap)
                     : (root.atFarSide ? window.width : -width)
      y: root.gap
      opacity: root.opened ? 1 : 0
      visible: opacity > 0

      color: root.background
      radius: root.cornerRadius
      border.width: Math.max(1, Style.space(1))
      border.color: dropArea.containsDrag ? root.accent : root.borderColor

      Behavior on x { enabled: !root.resizing; NumberAnimation { duration: 220; easing.type: Easing.OutCubic } }
      Behavior on y { enabled: !root.resizing; NumberAnimation { duration: 220; easing.type: Easing.OutCubic } }
      Behavior on opacity { NumberAnimation { duration: 180 } }
      Behavior on border.color { ColorAnimation { duration: 120 } }

      readonly property int pad: Style.spacing.lg

      // ------------------------------------------------------------ header
      //
      // A full-width strip across the top, with buttons at its right.
      Item {
        id: header
        x: card.pad
        y: card.pad
        width: card.width - card.pad * 2
        height: Style.space(34)
        readonly property bool actionsVisible: root.surfaceHovered
          || root.dragOverSurface

        Item {
          id: brand
          anchors.left: parent.left
          anchors.leftMargin: Style.spacing.sm
          anchors.verticalCenter: parent.verticalCenter
          width: queueMark.implicitWidth + queueName.implicitWidth + Style.space(2)
          height: Math.max(queueMark.implicitHeight, queueName.implicitHeight)

          Text {
            id: queueMark
            anchors.left: parent.left
            anchors.verticalCenter: parent.verticalCenter
            text: "Q"
            color: root.accent
            font.family: "Adwaita Sans"
            font.pixelSize: Style.font.heading + Style.space(2)
            font.weight: Font.Black
          }

          Text {
            id: queueName
            anchors.left: queueMark.right
            anchors.leftMargin: Style.space(2)
            anchors.baseline: queueMark.baseline
            text: "(ueue)"
            color: Util.alpha(root.foreground, 0.58)
            font.family: root.fontFamily
            font.pixelSize: Style.font.title
          }
        }

        Row {
          id: actions
          spacing: Style.spacing.xxs
          anchors.right: parent.right
          anchors.verticalCenter: parent.verticalCenter

          Row {
            id: contextualActions
            spacing: Style.spacing.xxs
            opacity: header.actionsVisible ? 1 : 0
            visible: header.actionsVisible || opacity > 0
            enabled: header.actionsVisible
            z: 1

            Behavior on opacity { NumberAnimation { duration: 120 } }

            HeaderButton {
              id: addTaskButton
              iconSlug: "clipboard-add"
              tooltip: "Add task"
              onClicked: root.showAddDialog()
            }

            HeaderButton {
              id: pasteButton
              iconSlug: "clipboard"
              tooltip: "Paste from clipboard"
              onClicked: root.pasteClipboard()
            }

            HeaderButton {
              id: prioritySortButton
              iconSlug: "sort"
              tooltip: "Sort active by priority"
              onClicked: root.sortByPriority()
            }

            HeaderButton {
              id: doneFilterButton
              iconSlug: root.showDone ? "eye" : "eye-closed"
              tooltip: (root.showDone ? "Hide done" : "Show done")
                       + (root.doneCount > 0 ? " (" + root.doneCount + ")" : "")
              onClicked: root.toggleShowDone()
            }

            HeaderButton {
              id: trashDoneButton
              visible: root.doneCount > 0
              danger: true
              iconSlug: "trash-bin-minimalistic"
              tooltip: "Remove all done"
              onClicked: root.trashAllDone()
            }
          }

          HeaderButton {
            id: pinButton
            active: root.pinned
            activeBackground: false
            iconSlug: root.pinned ? "pin-filled" : "pin"
            tooltip: root.pinned ? "Unpin" : "Pin"
            onClicked: root.togglePin()
          }
        }
      }

      Rectangle {
        id: headerRule
        x: 0
        y: header.y + header.height + Style.spacing.md
        width: card.width
        height: 1
        color: Util.alpha(root.foreground, 0.12)
      }

      ListView {
        id: list
        orientation: ListView.Vertical

        property int dragFrom: -1
        property int dragTo: -1
        property int dragRawTo: -1
        property real dragStride: 1
        readonly property real dropPreviewGap: Style.spacing.md

        function beginReorder(from, extent) {
          list.dragFrom = from
          list.dragTo = from
          list.dragRawTo = from
          list.dragStride = Math.max(1, extent + list.spacing)
        }

        function updateReorder(axisOffset) {
          if (list.dragFrom < 0 || list.count < 1)
            return
          var raw = Math.round(list.dragFrom + axisOffset / list.dragStride)
          raw = Math.max(0, Math.min(list.count - 1, raw))
          list.dragRawTo = raw
          list.dragTo = Model.reorderPreviewIndex(root.displayItems, list.dragFrom, raw)
        }

        function finishReorder() {
          var target = list.dragRawTo
          list.cancelReorder()
          return target
        }

        function cancelReorder() {
          list.dragFrom = -1
          list.dragTo = -1
          list.dragRawTo = -1
        }

        x: card.pad
        y: headerRule.y + headerRule.height + card.pad
        width: card.width - card.pad * 2
        height: Math.max(0, hint.y - Style.spacing.sm - y)

        clip: true
        spacing: Style.spacing.sm
        visible: root.displayItems.length > 0
        model: root.displayItems
        boundsBehavior: Flickable.StopAtBounds
        bottomMargin: list.dragFrom >= 0 ? list.dropPreviewGap : 0

        delegate: QRow {
          id: rowDelegate
          required property var modelData
          required property int index
          listIndex: index
          compact: false
          width: list.width
          height: cardHeight
          listView: list
          previewFrom: list.dragFrom
          previewTo: list.dragTo
          previewCount: list.count
          previewGap: list.dropPreviewGap
          previewSpacing: list.spacing

          fontFamily: root.fontFamily
          foreground: root.foreground
          muted: root.muted
          accent: root.accent
          fill: root.rowFill
          fillHover: root.rowFillHover

          uid: modelData.uid
          ticketId: modelData.ticketId || ""
          title: modelData.title || ""
          description: modelData.description || ""
          link: modelData.link || ""
          priority: modelData.priority || "none"
          status: modelData.status || "ready"
          kind: modelData.kind || "link"
          icon: modelData.icon || ""
          safeModeLimited: modelData.safeModeLimited === true
          approvalRequired: modelData.approvalRequired === true
          approvalAgent: modelData.approvalAgent || ""
          approvalAction: modelData.approvalAction || ""
          approvalReason: modelData.approvalReason || ""
          approvalDetail: modelData.approvalDetail || ""

          onOpenRequested: {
            if (kind === "text" && link === "")
              root.showEditDialog(uid)
            else
              root.openLink(link)
          }
          onCompleteRequested: root.completeUid(uid)
          onTrashRequested: root.trashUid(uid)
          onApprovalGranted: root.approveUid(uid)
          onApprovalDenied: root.denyApprovalUid(uid)
          onReorderRequested: function (from, to) { root.reorder(from, to) }
          onActionHintChanged: root.rowHint = actionHint
          onTooltipShow: function (text) { root.showTooltip(rowDelegate, text) }
          onTooltipHide: root.hideTooltip(rowDelegate)
          onDragStarted: {
            root.dragOutActive = true
            root.hideTooltip()
          }
          onDragFinished: {
            root.dragOutActive = false
            if (!root.pinned)
              hideTimer.restart()
          }
        }
      }

      // ------------------------------------------------- empty state, tall
      Column {
        anchors.centerIn: parent
        anchors.verticalCenterOffset: -Style.space(10)
        width: card.width - Style.spacing.huge * 2
        spacing: Style.spacing.lg
        visible: root.displayItems.length === 0

        Text {
          anchors.horizontalCenter: parent.horizontalCenter
          text: "\u{F0120}"          // nf-md-tray_arrow_down
          font.family: root.fontFamily
          font.pixelSize: Style.font.displayLarge
          color: dropArea.containsDrag ? root.accent : Util.alpha(root.foreground, 0.35)
        }

        Text {
          width: parent.width
          horizontalAlignment: Text.AlignHCenter
          wrapMode: Text.WordWrap
          text: "Drop a link, file, folder or URI, or add a task from the header. Throw references at the " + root.edge + " edge."
          color: root.muted
          font.family: root.fontFamily
          font.pixelSize: Style.font.bodySmall
        }

        // The shelf holds paths, not copies. Worth saying once, up front,
        // where it is read before anything is at stake.
        Text {
          width: parent.width
          horizontalAlignment: Text.AlignHCenter
          wrapMode: Text.WordWrap
          text: "Hover ✓ to mark done or undone. Click opens the reference."
          color: root.muted
          font.family: root.fontFamily
          font.pixelSize: Style.font.caption
        }
      }

      // -------------------------------------------------------------- hint
      Text {
        id: hint
        x: card.pad + Style.spacing.sm
        y: card.height - card.pad - height
        width: Math.max(0, (safeModeBadge.visible ? safeModeBadge.x - Style.spacing.sm
                                                    : card.width - card.pad) - x)
        horizontalAlignment: Text.AlignLeft
        // Carries file names inside its flash messages, so same rule as the
        // row labels.
        textFormat: Text.PlainText
        elide: Text.ElideRight

        text: {
          if (root.flash !== "") return root.flash
          if (resizeGrip.containsMouse)
            return "Drag the inner edge to resize"
          if (root.hasPending)
            return "Processing this with the default agent"
          if (root.rowHint !== "") return root.rowHint
          return root.displayItems.length > 0 ? "Click opens or edits · ✓ done or undone · ✕ remove" : ""
        }
        color: root.flash !== "" ? root.accent : root.muted
        font.family: root.fontFamily
        font.pixelSize: Style.font.caption
      }

      Rectangle {
        id: safeModeBadge
        visible: root.safeModeActive
        x: card.width - card.pad - width
        y: card.height - card.pad - height
        width: safeModeLabel.implicitWidth + Style.spacing.md * 2
        height: safeModeLabel.implicitHeight + Style.spacing.xxs * 2
        radius: height / 2
        color: safeModeHover.hovered ? Util.alpha(root.accent, 0.14)
                                         : Util.alpha(root.foreground, 0.06)
        border.width: Math.max(1, Style.space(1))
        border.color: Util.alpha(safeModeHover.hovered ? root.accent : root.foreground, 0.28)

        Text {
          id: safeModeLabel
          anchors.centerIn: parent
          text: "Safe mode"
          textFormat: Text.PlainText
          color: safeModeHover.hovered ? root.accent : root.muted
          font.family: root.fontFamily
          font.pixelSize: Style.font.caption
        }

        HoverHandler {
          id: safeModeHover
          cursorShape: Qt.WhatsThisCursor
          onHoveredChanged: {
            if (hovered)
              root.showTooltip(safeModeBadge, "While safe mode is active, agents may return less complete results.")
            else
              root.hideTooltip(safeModeBadge)
          }
        }
      }

    }

    PopupWindow {
      id: tooltipWindow

      readonly property Item liveTarget: root.tooltipTarget
      readonly property string liveText: root.tooltipText

      visible: root.opened && !root.dragOutActive && !root.dragOverSurface
               && liveTarget !== null && liveText !== ""
      color: "transparent"
      implicitWidth: Math.ceil(tooltipBubble.implicitWidth)
      implicitHeight: Math.ceil(tooltipBubble.implicitHeight)

      anchor {
        id: tooltipAnchor
        window: window
        adjustment: PopupAdjustment.Slide
        edges: Edges.Top | Edges.Left
        gravity: Edges.Bottom | Edges.Right
        rect.width: 1
        rect.height: 1

        onAnchoring: {
          var target = tooltipWindow.liveTarget
          if (!target)
            return
          var popupWidth = tooltipWindow.implicitWidth
          var popupHeight = tooltipWindow.implicitHeight
          var gap = Style.spacing.sm
          var mid
          try {
            mid = window.contentItem.mapFromItem(target, 0, target.height / 2)
          } catch (e) {
            return
          }
          var x = 0
          var y = 0
          if (root.atFarSide) {
            x = -popupWidth - gap
            y = mid.y - popupHeight / 2
          } else {
            x = window.width + gap
            y = mid.y - popupHeight / 2
          }
          tooltipAnchor.rect.x = Math.round(x)
          tooltipAnchor.rect.y = Math.round(y)
        }
      }

      Rectangle {
        id: tooltipBubble
        implicitWidth: tooltipLabel.width + Style.spacing.lg * 2
        implicitHeight: tooltipLabel.height + Style.spacing.xs * 2
        radius: Style.cornerRadius
        color: Color.tooltip.background
        border.width: Math.max(1, Style.space(1))
        border.color: Util.alpha(Color.tooltip.border, 0.5)

        Text {
          id: tooltipMeasure
          visible: false
          text: tooltipWindow.liveText
          textFormat: Text.PlainText
          font.family: root.fontFamily
          font.pixelSize: Style.font.caption
        }

        Text {
          id: tooltipLabel
          x: Style.spacing.lg
          y: Style.spacing.xs
          width: Math.min(Style.space(280), tooltipMeasure.implicitWidth)
          text: tooltipWindow.liveText
          textFormat: Text.PlainText
          wrapMode: Text.Wrap
          color: Color.tooltip.text
          font.family: root.fontFamily
          font.pixelSize: Style.font.caption
        }
      }
    }

    MouseArea {
      id: resizeGrip
      z: 1000
      visible: root.opened
      width: 16
      height: parent.height
      x: root.atFarSide ? 0 : parent.width - width
      y: 0
      hoverEnabled: true
      preventStealing: true
      cursorShape: Qt.SizeHorCursor

      property int startSize: 0
      property real startPos: 0

      function screenAxis(mx, my) {
        var g = mapToGlobal(mx, my)
        return g.x
      }

      onPressed: mouse => {
        root.resizing = true
        hideTimer.stop()
        startSize = root.panelWidth
        startPos = screenAxis(mouse.x, mouse.y)
        console.log("dc.q resize start size=" + startSize + " pos=" + startPos)
      }

      onPositionChanged: mouse => {
        if (!pressed)
          return
        var delta = screenAxis(mouse.x, mouse.y) - startPos
        if (root.atFarSide)
          delta = -delta
        root.setPanelSize(startSize + delta)
      }

      onReleased: {
        root.resizing = false
        root.save()
        root.say(root.panelWidth + "px")
        console.log("dc.q resize done size=" + root.panelWidth)
      }

    }
  }
}
