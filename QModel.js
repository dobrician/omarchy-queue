// Q - pure helpers over the inbox list. Qt-free so node can test it.

var STATE_VERSION = 1
var MAX_ITEMS = 500
var MAX_TITLE = 70
var MAX_DESCRIPTION = 200
var MAX_PATH = 4096
var MAX_STATE_BYTES = 16 * 1024 * 1024
var MAX_SCREEN = 64
var MAX_ICON_SLUG = 80
var EDGES = ["right", "left"]
var REVEALS = ["hover", "click"]
var PRIORITIES = ["none", "low", "medium", "high"]
var AGENTS = ["claude", "codex", "grok"]

// Priority is a semantic that has to read the same in every theme, so the
// three live levels use fixed hues; "none" stays theme-derived in the UI.
var PRIORITY_COLORS = { high: "#e3342f", medium: "#e8913a", low: "#5f6f2a" }

function priorityColor(value) {
  return PRIORITY_COLORS[normalizePriority(value)] || ""
}
var DEFAULT_WIDTH = 380
var MIN_WIDTH = 280
var MAX_WIDTH = 720
var STATUSES = ["ready", "pending", "approval", "failed", "done"]

function str(value) {
  return String(value === undefined || value === null ? "" : value)
}

function truncate(text, limit) {
  var s = str(text)
  return s.length > limit ? s.slice(0, limit) : s
}

function collapseSpace(text) {
  return str(text).replace(/\s+/g, " ").trim()
}

function stripSafeModePrefix(text) {
  return collapseSpace(text).replace(/^(?:Safe mode|Mod sigur)\s*:\s*/i, "")
}

function newUid(now) {
  var value = Number(now)
  var stamp = isFinite(value) && value >= 0 && value <= 9007199254740991
            ? Math.floor(value) : Date.now()
  return String(stamp) + "-" + Math.floor(Math.random() * 1e9).toString(36)
}

function restoredUid(value, addedAt, seen) {
  var uid = typeof value === "string" ? value : ""
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/.test(uid) || seen["uid:" + uid]) {
    do {
      uid = newUid(addedAt)
    } while (seen["uid:" + uid])
  }
  seen["uid:" + uid] = true
  return uid
}

function rawUriScheme(text) {
  var match = String(text || "").trim().match(/^([A-Za-z][A-Za-z0-9+.-]*):/)
  return match ? match[1].toLowerCase() : ""
}

function uriScheme(text) {
  var value = String(text || "").trim()
  var scheme = rawUriScheme(value)
  if (!scheme)
    return ""
  var rest = value.slice(scheme.length + 1)
  // Rejecting whitespace in registered and custom schemes keeps notes such as
  // "Meeting: review" as text. Local file URIs are handled separately and may
  // contain spaces. Scheme-only references remain valid for compatibility.
  if (/^\s/.test(rest) || (scheme !== "file" && /\s/.test(rest)))
    return ""
  return scheme
}

function blockedReferenceScheme(text) {
  var scheme = rawUriScheme(text)
  return scheme === "javascript" || scheme === "vbscript" || scheme === "data"
}

function fileUriFromPath(path) {
  var text = String(path || "").trim()
  if (text.charAt(0) !== "/")
    return ""
  return "file://" + text.split("/").map(function (part) {
    return encodeURIComponent(part)
  }).join("/")
}

function canonicalLocalFileUri(value) {
  var match = String(value || "").match(/^file:(?:\/\/([^/]*))?(\/.*)$/i)
  if (!match)
    return ""
  var host = String(match[1] || "").toLowerCase()
  if (host && host !== "localhost")
    return String(value)
  var parts = match[2].split("/")
  for (var i = 0; i < parts.length; i++) {
    try { parts[i] = decodeURIComponent(parts[i]) } catch (e) {}
    parts[i] = encodeURIComponent(parts[i])
  }
  return "file://" + parts.join("/")
}

// Q accepts external references, not only web URLs. Registered URI schemes
// stay intact, while absolute paths use one canonical file:// representation.
// Script-bearing pseudo-URIs are deliberately not handed to gio or an agent.
function normalizeReference(text) {
  var value = str(text).trim()
  if (!value || value.length > MAX_PATH || /[\u0000-\u001f\u007f]/.test(value))
    return ""
  if (value.charAt(0) === "/")
    return fileUriFromPath(value)
  var scheme = rawUriScheme(value)
  if (!scheme || blockedReferenceScheme(value))
    return ""
  if (scheme === "file")
    return canonicalLocalFileUri(value)
  if (!uriScheme(value))
    return ""
  return value
}

function looksLikeReference(text) {
  return !!normalizeReference(text)
}

function jiraKeyFrom(url) {
  var match = String(url || "").toUpperCase().match(/\/(?:browse\/)?([A-Z][A-Z0-9]+-\d+)/)
  return match ? match[1] : ""
}

function hostLabel(url) {
  var text = normalizeReference(url) || String(url || "")
  var match = text.match(/^https?:\/\/([^\/\?#]+)/i)
  if (match) {
    var host = match[1].replace(/^www\./i, "")
    var path = text.slice(match[0].length).split(/[?#]/)[0]
    if (!path || path === "/")
      return truncate(host, MAX_TITLE)
    return truncate(host + path, MAX_TITLE)
  }

  if (/^file:\/\//i.test(text)) {
    var filePath = text.replace(/^file:\/\/[^/]*/i, "").split(/[?#]/)[0]
    try { filePath = decodeURIComponent(filePath) } catch (e) {}
    filePath = filePath.replace(/\/+$/, "") || "/"
    var name = filePath.slice(filePath.lastIndexOf("/") + 1)
    return truncate(name || filePath, MAX_TITLE)
  }

  var scheme = uriScheme(text)
  if (scheme) {
    var body = text.slice(scheme.length + 1).replace(/^\/\//, "")
    try { body = decodeURIComponent(body) } catch (e2) {}
    return truncate(body ? scheme + ": " + body : scheme + ":", MAX_TITLE)
  }
  return truncate(text, MAX_TITLE)
}

function normalizePriority(value) {
  var text = str(value).trim().toLowerCase()
  if (text === "urgent" || text === "highest" || text === "critical")
    return "high"
  if (PRIORITIES.indexOf(text) === -1)
    return "none"
  return text
}

function normalizeAgent(value) {
  var text = str(value).trim().toLowerCase()
  return AGENTS.indexOf(text) === -1 ? "" : text
}

function normalizeReveal(value) {
  var text = str(value).trim().toLowerCase()
  return REVEALS.indexOf(text) === -1 ? "hover" : text
}

function normalizeStatus(value) {
  return STATUSES.indexOf(value) === -1 ? "ready" : value
}

function normalizeEdge(value) {
  var text = str(value).trim().toLowerCase()
  return EDGES.indexOf(text) === -1 ? "right" : text
}

function clampInt(value, min, max, fallback) {
  var n = Number(value)
  if (!isFinite(n))
    return fallback
  n = Math.round(n)
  if (n < min)
    return min
  if (n > max)
    return max
  return n
}

function normalizeWidth(value) {
  return clampInt(value, MIN_WIDTH, MAX_WIDTH, DEFAULT_WIDTH)
}

function normalizeScreen(value) {
  var text = str(value).trim()
  if (!text || text.length > MAX_SCREEN)
    return ""
  return /^[A-Za-z0-9._-]+$/.test(text) ? text : ""
}

function stripTicketPrefix(title, ticketId) {
  var text = collapseSpace(title)
  var id = collapseSpace(ticketId)
  if (!id || !text)
    return text
  var escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  var re = new RegExp("^" + escaped + "(?:\\s*[:\\-–—]\\s*|\\s+)+", "i")
  var next = text
  var guard = 0
  while (guard < 4 && re.test(next)) {
    next = collapseSpace(next.replace(re, ""))
    guard++
  }
  if (next.toUpperCase() === id.toUpperCase())
    return ""
  return next
}

function displayTitle(item) {
  var ticket = item && item.ticketId ? String(item.ticketId) : ""
  var title = stripTicketPrefix(item && item.title, ticket)
  if (ticket && title)
    return ticket + "  " + title
  return ticket || title
}

function makeLinkItem(url, titleHint, addedAt) {
  var link = normalizeReference(url)
  var ticketId = jiraKeyFrom(link)
  var hinted = collapseSpace(titleHint)
  var title = hinted || (ticketId ? ticketId : hostLabel(link))
  return {
    uid: newUid(addedAt),
    kind: "link",
    status: "pending",
    ticketId: ticketId,
    title: truncate(title, MAX_TITLE),
    description: "Processing this...",
    link: truncate(link, MAX_PATH),
    priority: "none",
    icon: defaultIcon("link", link),
    safeModeLimited: false,
    approvalRequired: false,
    approvalAgent: "",
    addedAt: addedAt ? addedAt : 0
  }
}

function makeTextItem(text, addedAt) {
  var title = collapseSpace(text)
  return {
    uid: newUid(addedAt),
    kind: "text",
    status: "ready",
    ticketId: "",
    title: truncate(title, MAX_TITLE),
    description: "",
    link: "",
    priority: "none",
    icon: defaultIcon("text", ""),
    safeModeLimited: false,
    approvalRequired: false,
    approvalAgent: "",
    addedAt: addedAt ? addedAt : 0
  }
}

function makeManualItem(title, description, priority, addedAt) {
  var cleanTitle = collapseSpace(title)
  if (!cleanTitle)
    return null
  var item = makeTextItem(cleanTitle, addedAt)
  item.description = truncate(collapseSpace(description), MAX_DESCRIPTION)
  item.priority = normalizePriority(priority)
  return item
}

function looksLikeUtf16Le(text) {
  var s = String(text || "")
  if (s.length < 8)
    return false
  var nuls = 0
  var odd = 0
  var limit = Math.min(s.length, 64)
  for (var i = 1; i < limit; i += 2) {
    odd++
    if (s.charCodeAt(i) === 0)
      nuls++
  }
  return odd > 0 && nuls / odd >= 0.8
}

function decodeUtf16Le(text) {
  var s = String(text || "")
  var out = ""
  for (var i = 0; i + 1 < s.length; i += 2) {
    var code = (s.charCodeAt(i) & 0xff) | ((s.charCodeAt(i + 1) & 0xff) << 8)
    if (code === 0)
      continue
    out += String.fromCharCode(code)
  }
  return out
}

function decodeDropText(text) {
  var s = str(text)
  if (looksLikeUtf16Le(s))
    return decodeUtf16Le(s)
  if (s.indexOf("\u0000") !== -1)
    return s.replace(/\u0000/g, "")
  return s
}

function looksLikeHtml(raw) {
  var s = String(raw || "").trim()
  return s.charAt(0) === "<" || /<a[\s>]/i.test(s) || /href\s*=/i.test(s)
}

function decodeHref(href) {
  var text = String(href || "").replace(/&amp;/g, "&").replace(/&quot;/g, "\"").trim()
  try {
    return decodeURI(text)
  } catch (e) {
    return text
  }
}

function stripTags(html) {
  return collapseSpace(String(html || "").replace(/<[^>]+>/g, " "))
}

function urlsFromHtml(html) {
  var text = String(html || "")
  var found = []
  var seen = {}
  var re = /href\s*=\s*["']([^"']+)["']/gi
  var match
  while ((match = re.exec(text))) {
    var href = normalizeReference(decodeHref(match[1]))
    if (!href || seen[href])
      continue
    seen[href] = true
    found.push(href)
  }
  return found
}

function titleFromHtml(html, url) {
  var text = String(html || "")
  var escaped = String(url || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  var re = new RegExp("<a\\s[^>]*href\\s*=\\s*[\"']" + escaped + "[\"'][^>]*>([\\s\\S]*?)</a>", "i")
  var match = text.match(re)
  if (match)
    return stripTags(match[1])
  return ""
}

function referencesFromText(raw) {
  var lines = String(raw || "").split(/\r?\n/)
  var references = []
  var candidates = []
  var sawRejectedUri = false
  var sawContent = false
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].trim()
    if (!line || line.indexOf("#") === 0)
      continue
    sawContent = true
    var reference = normalizeReference(line)
    if (reference) {
      references.push({ reference: reference, line: i })
      continue
    }
    if (blockedReferenceScheme(line))
      sawRejectedUri = true
    else
      candidates.push({ text: line, line: i })
  }
  if (references.length) {
    var title = ""
    if (references.length === 1) {
      for (var c = 0; c < candidates.length; c++) {
        if (candidates[c].line > references[0].line && !/^(copy|cut)$/i.test(candidates[c].text)) {
          title = candidates[c].text
          break
        }
      }
    }
    return { references: references.map(function (entry) { return entry.reference }), title: title, text: "" }
  }
  return { references: [], title: "", text: sawRejectedUri || !sawContent ? "" : collapseSpace(raw) }
}

function entriesFromClipboard(text, html) {
  var raw = decodeDropText(text).trim()
  var parsed = referencesFromText(raw)
  if (parsed.references.length)
    return parsed.references
  var markup = str(html).trim()
  if (markup && urlsFromHtml(markup).length)
    return [markup]
  var plain = parsed.text
  if (plain)
    return [plain]
  return []
}

// A browser drop carries the same link in several formats, plus side data
// such as Firefox's `text/x-moz-url-desc` (the link text) and
// `text/_moz_htmlinfo` ("0,0"). Once any entry yields a reference, entries
// that yield none are that side data, not notes the user meant to keep.
function entryHasReference(entry) {
  var raw = decodeDropText(entry).trim()
  if (!raw)
    return false
  if (looksLikeHtml(raw))
    return urlsFromHtml(raw).length > 0
  return referencesFromText(raw).references.length > 0
}

function preferReferences(entries) {
  var list = Array.isArray(entries) ? entries : [entries]
  var withReference = list.filter(entryHasReference)
  return withReference.length ? withReference : list
}

function referencesFromEntries(entries) {
  return itemsFromDrop(entries, 0).filter(function (item) {
    return item.kind === "link" && item.link
  }).map(function (item) {
    return item.link
  })
}

// A drag source may advertise one payload through several MIME carriers.
// The first carrier with references owns the gesture; later carriers are
// alternate encodings, not additional queue items.
function preferredDropReferences(groups) {
  var list = Array.isArray(groups) ? groups : []
  for (var i = 0; i < list.length; i++) {
    var group = list[i] || {}
    var references = referencesFromEntries(group.entries || [])
    if (references.length)
      return group.multiple === false ? references.slice(0, 1) : references
  }
  return []
}

function itemsFromDrop(entries, addedAt) {
  var seen = {}
  var items = []
  var list = Array.isArray(entries) ? entries : [entries]
  for (var i = 0; i < list.length; i++) {
    var raw = decodeDropText(list[i]).trim()
    if (!raw)
      continue
    if (looksLikeHtml(raw)) {
      var hrefs = urlsFromHtml(raw)
      for (var h = 0; h < hrefs.length; h++) {
        if (seen[hrefs[h]] || hrefs[h].length > MAX_PATH)
          continue
        seen[hrefs[h]] = true
        items.push(makeLinkItem(hrefs[h], titleFromHtml(raw, hrefs[h]), addedAt))
        if (items.length >= MAX_ITEMS)
          break
      }
      continue
    }
    var parsed = referencesFromText(raw)
    if (parsed.references.length) {
      for (var r = 0; r < parsed.references.length; r++) {
        var reference = parsed.references[r]
        if (seen[reference])
          continue
        seen[reference] = true
        items.push(makeLinkItem(reference, parsed.references.length === 1 ? parsed.title : "", addedAt))
        if (items.length >= MAX_ITEMS)
          break
      }
    } else {
      var text = parsed.text
      if (!text)
        continue
      var key = "text:" + text
      if (seen[key])
        continue
      seen[key] = true
      items.push(makeTextItem(text, addedAt))
    }
    if (items.length >= MAX_ITEMS)
      break
  }
  return items
}

function merge(existing, incoming) {
  var have = {}
  var list = Array.isArray(existing) ? existing.slice() : []
  for (var i = 0; i < list.length; i++) {
    if (list[i].link)
      have["link:" + list[i].link] = i
    else if (list[i].title)
      have["text:" + list[i].title] = i
  }
  var fresh = []
  var retried = 0
  var add = Array.isArray(incoming) ? incoming : []
  for (var j = 0; j < add.length; j++) {
    var item = add[j]
    var key = item.link ? "link:" + item.link : "text:" + item.title
    if (have[key] !== undefined) {
      var existingIndex = have[key]
      if (existingIndex < list.length && item.link &&
          (list[existingIndex].status === "failed"
           || list[existingIndex].safeModeLimited === true
           || /^file:\/\//i.test(item.link))) {
        var retry = copyItem(item)
        retry.uid = list[existingIndex].uid
        retry.addedAt = list[existingIndex].addedAt
        list[existingIndex] = retry
        retried++
      }
      continue
    }
    have[key] = list.length + fresh.length
    fresh.push(item)
  }
  var merged = normalizeItemOrder(fresh.concat(list))
  return {
    items: merged.length > MAX_ITEMS ? merged.slice(0, MAX_ITEMS) : merged,
    added: fresh.length,
    retried: retried
  }
}

function keepsLiveParse(items, uid, startedAt) {
  var stamp = Number(startedAt)
  if (!uid)
    return true
  if (!isFinite(stamp) || stamp <= 0)
    return false
  var list = Array.isArray(items) ? items : []
  for (var i = 0; i < list.length; i++) {
    if (list[i].uid === uid && Number(list[i].parseStartedAt) === stamp)
      return true
  }
  return false
}

function formatParseMs(ms) {
  var n = Number(ms)
  if (!isFinite(n) || n <= 0)
    return ""
  if (n < 10000)
    return (Math.round(n / 100) / 10).toFixed(1) + "s"
  return Math.round(n / 1000) + "s"
}

function applyParse(item, parsed, reason, nowMs) {
  var started = item && item.parseStartedAt ? Number(item.parseStartedAt) : 0
  var now = nowMs || Date.now()
  var next = {
    uid: item.uid,
    kind: item.kind,
    status: item.status,
    ticketId: item.ticketId || "",
    title: item.title || "",
    description: item.description || "",
    link: item.link || "",
    priority: item.priority || "none",
    icon: catalogIcon(item.icon, item.kind, item.link),
    safeModeLimited: false,
    approvalRequired: false,
    approvalAgent: "",
    addedAt: item.addedAt || 0,
    parseStartedAt: 0,
    parseMs: started && isFinite(now) ? Math.max(0, now - started) : (item.parseMs || 0)
  }
  if (!parsed || typeof parsed !== "object") {
    next.status = "failed"
    next.title = truncate(next.title || hostLabel(next.link), MAX_TITLE)
    next.description = truncate(collapseSpace(reason || "Could not process this reference."), MAX_DESCRIPTION)
    return next
  }
  if (parsed.id)
    next.ticketId = truncate(collapseSpace(parsed.id), 32)
  if (parsed.title)
    next.title = truncate(stripTicketPrefix(parsed.title, next.ticketId), MAX_TITLE)
  if (parsed.description)
    next.description = truncate(stripSafeModePrefix(parsed.description), MAX_DESCRIPTION)
  next.priority = normalizePriority(parsed.priority)
  if (parsed.icon)
    next.icon = catalogIcon(parsed.icon, next.kind, next.link) || next.icon
  else
    next.icon = catalogIcon(next.icon, next.kind, next.link)
  // Local identity is visual structure, not optional agent prose. Enforce the
  // basename from the canonical reference so older cards remain consistent.
  if (/^file:\/\//i.test(next.link)) {
    next.ticketId = truncate(collapseSpace(hostLabel(next.link)), 32)
    next.title = truncate(stripTicketPrefix(next.title, next.ticketId), MAX_TITLE)
  }
  // Approval state is accepted only from the live provider protocol in QML,
  // never from model-authored card JSON.
  next.safeModeLimited = parsed.safeModeLimited === true
  next.approvalAgent = ""
  next.approvalRequired = false
  next.status = item.status === "done" ? "done"
              : (parsed.failed ? "failed" : "ready")
  if (!next.title)
    next.title = truncate(hostLabel(next.link), MAX_TITLE)
  return next
}

function extractJsonObject(text) {
  var raw = String(text || "").trim()
  if (!raw)
    return null
  try {
    return JSON.parse(raw)
  } catch (e) {
    var start = raw.indexOf("{")
    var end = raw.lastIndexOf("}")
    if (start === -1 || end <= start)
      return null
    try {
      return JSON.parse(raw.slice(start, end + 1))
    } catch (e2) {
      return null
    }
  }
}

function looksLikeItem(obj) {
  return !!(obj && typeof obj === "object" && !Array.isArray(obj) &&
            (obj.title !== undefined || obj.link !== undefined || obj.description !== undefined))
}

function itemFromOutputValue(value) {
  var candidate = typeof value === "string" ? extractJsonObject(value) : value
  return looksLikeItem(candidate) ? candidate : null
}

function parseAgentOutput(text) {
  var obj = extractJsonObject(text)
  if (!obj)
    return null
  if (looksLikeItem(obj))
    return obj
  var result = itemFromOutputValue(obj.result)
  if (result)
    return result
  var structured = itemFromOutputValue(obj.structuredOutput)
  if (structured)
    return structured
  structured = itemFromOutputValue(obj.structured_output)
  if (structured)
    return structured
  return null
}

function moveItem(items, from, to) {
  var list = Array.isArray(items) ? items.slice() : []
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length)
    return list
  var taken = list.splice(from, 1)[0]
  list.splice(to, 0, taken)
  return list
}

function isDone(item) {
  return !!(item && item.status === "done")
}

// The queue is always two stable segments: work first, completed items last.
// Keeping this rule in the model also repairs older state files whose items
// were saved in a mixed order.
function normalizeItemOrder(items) {
  var list = Array.isArray(items) ? items : []
  var active = []
  var done = []
  for (var i = 0; i < list.length; i++) {
    if (isDone(list[i]))
      done.push(list[i])
    else
      active.push(list[i])
  }
  return active.concat(done)
}

function itemIndex(items, uid) {
  for (var i = 0; i < items.length; i++)
    if (items[i].uid === uid)
      return i
  return -1
}

function activeCount(items) {
  var count = 0
  for (var i = 0; i < items.length; i++)
    if (!isDone(items[i]))
      count++
  return count
}

function reorderPreviewIndex(items, from, to) {
  var list = normalizeItemOrder(items)
  if (from < 0 || to < 0 || from >= list.length || to >= list.length)
    return from
  var sourceDone = isDone(list[from])
  var targetDone = isDone(list[to])
  if (!sourceDone && targetDone)
    return Math.max(0, activeCount(list) - 1)
  if (sourceDone && !targetDone)
    return Math.min(list.length - 1, activeCount(list))
  return to
}

// Reorder within a segment. Crossing the boundary clamps the item to that
// boundary; dropping a completed item over active work also asks the UI to
// offer reactivation.
function reorderItem(items, fromUid, toUid) {
  var list = normalizeItemOrder(items)
  var from = itemIndex(list, fromUid)
  var to = itemIndex(list, toUid)
  var result = { items: list, promptReactivate: false }
  if (from < 0 || to < 0 || from === to)
    return result

  var sourceDone = isDone(list[from])
  var targetDone = isDone(list[to])
  if (sourceDone === targetDone) {
    result.items = moveItem(list, from, to)
    return result
  }

  var taken = list.splice(from, 1)[0]
  var boundary = activeCount(list)
  list.splice(boundary, 0, taken)
  result.items = list
  result.promptReactivate = sourceDone && !targetDone
  return result
}

function copyItem(item) {
  var copy = {}
  for (var k in item)
    copy[k] = item[k]
  return copy
}

function editManualItem(items, uid, title, description, priority) {
  var list = Array.isArray(items) ? items.slice() : []
  var index = itemIndex(list, uid)
  var cleanTitle = collapseSpace(title)
  if (index < 0 || !cleanTitle || list[index].kind !== "text" || list[index].link)
    return { items: list, updated: false }
  var item = copyItem(list[index])
  item.title = truncate(cleanTitle, MAX_TITLE)
  item.description = truncate(collapseSpace(description), MAX_DESCRIPTION)
  item.priority = normalizePriority(priority)
  list[index] = item
  return { items: list, updated: true }
}

function markDone(items, uid) {
  var list = normalizeItemOrder(items)
  var index = itemIndex(list, uid)
  if (index < 0)
    return list
  var copy = copyItem(list[index])
  // A completed card can be put back exactly where its work left off. Only
  // parseable work needs that memory: ready cards and notes must stay ready.
  var resumeStatus = normalizeStatus(copy.status)
  if (resumeStatus === "approval")
    resumeStatus = "pending"
  if (resumeStatus === "pending" || resumeStatus === "failed")
    copy.resumeStatus = resumeStatus
  else
    delete copy.resumeStatus
  copy.status = "done"
  copy.approvalRequired = false
  copy.approvalAgent = ""
  delete copy.approvalAction
  delete copy.approvalReason
  delete copy.approvalDetail
  list.splice(index, 1)
  list.splice(activeCount(list), 0, copy)
  return list
}

function markUndone(items, uid) {
  var list = normalizeItemOrder(items)
  var index = itemIndex(list, uid)
  if (index < 0)
    return list
  var copy = copyItem(list[index])
  var resumeStatus = normalizeStatus(copy.resumeStatus)
  copy.status = resumeStatus === "pending" || resumeStatus === "failed"
              ? resumeStatus : "ready"
  delete copy.resumeStatus
  list.splice(index, 1)
  list.unshift(copy)
  return list
}

function priorityRank(value) {
  var priority = normalizePriority(value)
  if (priority === "high") return 3
  if (priority === "medium") return 2
  if (priority === "low") return 1
  return 0
}

// Explicit priority sorting affects only active work. Completed items keep
// their completion chronology, newest first, as promised by markDone().
function sortActiveByPriority(items) {
  var list = normalizeItemOrder(items)
  var boundary = activeCount(list)
  var decorated = list.slice(0, boundary).map(function (item, index) {
    return { item: item, index: index }
  })
  decorated.sort(function (a, b) {
    var rank = priorityRank(b.item.priority) - priorityRank(a.item.priority)
    return rank !== 0 ? rank : a.index - b.index
  })
  return decorated.map(function (entry) { return entry.item }).concat(list.slice(boundary))
}

function trashItem(items, uid) {
  var list = Array.isArray(items) ? items : []
  return list.filter(function (item) { return item.uid !== uid })
}

function trashDone(items) {
  var list = Array.isArray(items) ? items : []
  return list.filter(function (item) { return item.status !== "done" })
}

function visibleItems(items, showDone) {
  var list = normalizeItemOrder(items)
  if (showDone)
    return list.slice()
  return list.filter(function (item) { return item.status !== "done" })
}

function normalizeIcon(value) {
  var raw = str(value).trim().toLowerCase()
  if (!raw || raw.length > MAX_ICON_SLUG || /[\\/.]/.test(raw))
    return ""
  var s = raw.replace(/[\s_]+/g, "-").replace(/-+/g, "-")
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s))
    return ""
  return s
}

function defaultIcon(kind, link) {
  var url = String(link || "").toLowerCase()
  if (/atlassian\.net|\/browse\//.test(url))
    return "clipboard-list"
  if (/mail\.google|mailto:|gmail\.com/.test(url))
    return "letter"
  if (/calendar\.google/.test(url))
    return "calendar-minimalistic"
  if (/^file:\/\//.test(url))
    return "file"
  if (url)
    return "global"
  return "document-text"
}

function catalogIcon(icon, kind, link) {
  var raw = str(icon).trim()
  if (raw === "♯" || raw === "#" || raw === "☐" || raw === "📋" || raw.indexOf("🎫") === 0)
    return "clipboard-list"
  if (raw === "@" || raw.indexOf("✉") === 0)
    return "letter"
  if (raw === "☰" || raw.indexOf("📅") === 0)
    return "calendar-minimalistic"
  if (raw === "∞" || raw.indexOf("🔗") === 0)
    return "global"
  if (raw === "✓" || raw === "📝")
    return "document-text"
  var n = normalizeIcon(raw)
  var fallback = defaultIcon(kind, link)
  if (n === "hashtag" && fallback === "clipboard-list")
    return "clipboard-list"
  if (n === "mention-circle" && fallback === "letter")
    return "letter"
  if (n === "infinity" && String(link || "").trim())
    return "global"
  if (n === "check-circle" && fallback === "document-text")
    return "document-text"
  if (n === "calendar" && fallback === "calendar-minimalistic")
    return "calendar-minimalistic"
  return n || fallback
}

function parseCsvLine(line) {
  var fields = []
  var field = ""
  var quoted = false
  var text = String(line || "")
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i)
    if (quoted) {
      if (ch === '"' && text.charAt(i + 1) === '"') {
        field += '"'
        i++
      } else if (ch === '"') {
        quoted = false
      } else {
        field += ch
      }
    } else if (ch === '"') {
      quoted = true
    } else if (ch === ",") {
      fields.push(field)
      field = ""
    } else {
      field += ch
    }
  }
  fields.push(field)
  return fields
}

function parseCatalogCsv(csv) {
  var lines = String(csv || "").split(/\r?\n/)
  var rows = []
  for (var i = 1; i < lines.length; i++) {
    if (!lines[i].trim())
      continue
    var fields = parseCsvLine(lines[i])
    var slug = normalizeIcon(fields[0])
    if (!slug)
      continue
    rows.push({
      slug: slug,
      category: collapseSpace(fields[1]).toLowerCase(),
      keywords: collapseSpace(fields[2]).toLowerCase(),
      defaultKind: collapseSpace(fields[3]).toLowerCase()
    })
  }
  return rows
}

function catalogUrlTokens(url) {
  var text = String(url || "").toLowerCase()
  try {
    text = decodeURIComponent(text)
  } catch (e) {
  }
  var ignored = {
    http: true, https: true, www: true, com: true, net: true, org: true,
    app: true, html: true, htm: true, php: true, example: true, test: true
  }
  var bits = text.split(/[^a-z0-9]+/)
  var tokens = []
  var seen = {}
  for (var i = 0; i < bits.length; i++) {
    var bit = bits[i]
    if (bit.length < 3 || ignored[bit] || seen[bit])
      continue
    seen[bit] = true
    tokens.push(bit)
  }
  return tokens
}

function catalogRowScore(row, tokens) {
  var haystack = (row.slug + " " + row.category + " " + row.keywords).split(/[^a-z0-9]+/)
  var score = 0
  for (var i = 0; i < tokens.length; i++) {
    for (var j = 0; j < haystack.length; j++) {
      if (tokens[i] === haystack[j]) {
        score += 10
        break
      }
      if (tokens[i].length >= 4 && haystack[j].length >= 4 &&
          (tokens[i].indexOf(haystack[j]) !== -1 || haystack[j].indexOf(tokens[i]) !== -1)) {
        score += 3
        break
      }
    }
  }
  return score
}

function selectCatalogRows(csv, url, limit) {
  var rows = parseCatalogCsv(csv)
  var cap = clampInt(limit, 5, 20, 15)
  var coreKinds = { ticket: true, mail: true, link: true, note: true, calendar: true }
  var defaults = rows.filter(function (row) { return !!coreKinds[row.defaultKind] })
  var normalized = normalizeReference(url)
  var local = /^file:\/\//i.test(normalized)
  var localPath = ""
  var localExtension = ""
  if (local) {
    try {
      localPath = decodeURIComponent(normalized.replace(/^file:\/\/(?:localhost)?/i, ""))
    } catch (e) {
      localPath = normalized.replace(/^file:\/\/(?:localhost)?/i, "")
    }
    var base = localPath.split("/").pop() || ""
    var extensionMatch = base.toLowerCase().match(/\.([a-z0-9]{1,10})$/)
    localExtension = extensionMatch ? extensionMatch[1] : ""
    rows.forEach(function (row) {
      if (row.slug === "file" || row.slug === "folder")
        defaults.push(row)
      if (/^(mp4|m4v|mov|mkv|webm|avi)$/.test(localExtension) &&
          (row.slug === "video-frame-play-horizontal" || row.slug === "videocamera"))
        defaults.push(row)
    })
  }
  var tokens = catalogUrlTokens(local ? (localPath.split("/").pop() || localPath) : url)
  if (/^(mp4|m4v|mov|mkv|webm|avi)$/.test(localExtension))
    tokens = tokens.concat(["video", "recording", "media"])
  var scored = rows.map(function (row, index) {
    return { row: row, score: catalogRowScore(row, tokens), index: index }
  }).filter(function (entry) { return entry.score > 0 })
  if (!scored.length)
    return defaults.slice(0, cap)
  scored.sort(function (a, b) {
    if (a.score !== b.score)
      return b.score - a.score
    return a.index - b.index
  })
  var selected = []
  var selectedSlugs = {}
  function add(row) {
    if (!row || selectedSlugs[row.slug] || selected.length >= cap)
      return
    selectedSlugs[row.slug] = true
    selected.push(row)
  }
  for (var d = 0; d < defaults.length; d++)
    add(defaults[d])
  for (var s = 0; s < scored.length; s++)
    add(scored[s].row)
  var categories = {}
  for (var c = 0; c < scored.length; c++)
    categories[scored[c].row.category] = true
  for (var r = 0; r < rows.length && selected.length < Math.min(10, cap); r++)
    if (categories[rows[r].category])
      add(rows[r])
  return selected
}

function quoteCsv(value) {
  var text = str(value)
  return '"' + text.replace(/"/g, '""') + '"'
}

function formatCatalogRows(rows) {
  var list = Array.isArray(rows) ? rows : []
  var lines = ["slug,category,keywords,default"]
  for (var i = 0; i < list.length; i++) {
    lines.push([
      list[i].slug,
      list[i].category,
      quoteCsv(list[i].keywords),
      list[i].defaultKind || ""
    ].join(","))
  }
  return lines.join("\n")
}

function byteLength(text) {
  var s = String(text)
  var bytes = 0
  for (var i = 0; i < s.length; i++) {
    var code = s.charCodeAt(i)
    if (code < 0x80)
      bytes += 1
    else if (code < 0x800)
      bytes += 2
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4
      i++
    } else
      bytes += 3
  }
  return bytes
}

function serialize(items, pinned, reveal, edge, handle, screen, width) {
  var plain = normalizeItemOrder(items).map(function (item) {
    return {
      uid: item.uid,
      kind: item.kind,
      status: normalizeStatus(item.status),
      ticketId: item.ticketId || "",
      title: item.title || "",
      description: item.description || "",
      link: item.link || "",
      priority: normalizePriority(item.priority),
      icon: catalogIcon(item.icon, item.kind, item.link),
      safeModeLimited: item.safeModeLimited === true,
      resumeStatus: item.status === "done" &&
                    (item.resumeStatus === "pending" || item.resumeStatus === "failed")
                    ? item.resumeStatus : "",
      addedAt: item.addedAt || 0,
      parseMs: typeof item.parseMs === "number" && isFinite(item.parseMs) ? Math.max(0, Math.round(item.parseMs)) : 0
    }
  })
  return JSON.stringify({
    version: STATE_VERSION,
    pinned: pinned === true,
    reveal: normalizeReveal(reveal),
    handle: handle !== false,
    edge: normalizeEdge(edge),
    screen: normalizeScreen(screen),
    width: normalizeWidth(width),
    items: plain
  }, null, 2) + "\n"
}

function deserialize(text) {
  var empty = { items: [], pinned: false, reveal: "hover", edge: "right", handle: true, screen: "", width: DEFAULT_WIDTH }
  if (!text || !String(text).trim())
    return empty
  var parsed
  try {
    parsed = JSON.parse(text)
  } catch (e) {
    return empty
  }
  var list = parsed && Array.isArray(parsed.items) ? parsed.items : []
  var items = []
  var seenLinks = {}
  var seenUids = {}
  for (var i = 0; i < list.length && items.length < MAX_ITEMS; i++) {
    var entry = list[i] || {}
    var link = typeof entry.link === "string" ? normalizeReference(entry.link) : ""
    if (link && seenLinks["link:" + link])
      continue
    var ticketId = truncate(collapseSpace(entry.ticketId || entry.id), 32)
    if (/^file:\/\//i.test(link))
      ticketId = truncate(collapseSpace(hostLabel(link)), 32)
    var title = stripTicketPrefix(entry.title, ticketId)
    if (!title && !link)
      continue
    if (link)
      seenLinks["link:" + link] = true
    var restoredStatus = normalizeStatus(entry.status)
    // An approval request may survive in the inert state file, but an
    // authorization never does. Re-run the safe pass after a shell restart so
    // the current reference and provider have to earn a fresh request.
    if (restoredStatus === "approval")
      restoredStatus = "pending"
    var rawDescription = collapseSpace(entry.description)
    var hadLegacySafePrefix = /^(?:Safe mode|Mod sigur)\s*:/i.test(rawDescription)
    items.push({
      uid: restoredUid(entry.uid, entry.addedAt, seenUids),
      kind: link ? "link" : "text",
      status: restoredStatus,
      ticketId: ticketId,
      title: truncate(title || hostLabel(link), MAX_TITLE),
      description: truncate(stripSafeModePrefix(rawDescription), MAX_DESCRIPTION),
      link: truncate(link, MAX_PATH),
      priority: normalizePriority(entry.priority),
      icon: catalogIcon(entry.icon, link ? "link" : "text", link),
      safeModeLimited: entry.safeModeLimited === true
                       && !(hadLegacySafePrefix && restoredStatus === "ready"),
      resumeStatus: restoredStatus === "done"
                    && (entry.resumeStatus === "pending" || entry.resumeStatus === "failed")
                    ? entry.resumeStatus : "",
      approvalRequired: false,
      approvalAgent: "",
      addedAt: typeof entry.addedAt === "number" && isFinite(entry.addedAt) ? entry.addedAt : 0,
      parseStartedAt: 0,
      parseMs: typeof entry.parseMs === "number" && isFinite(entry.parseMs) ? Math.max(0, Math.round(entry.parseMs)) : 0
    })
  }
  return {
    items: normalizeItemOrder(items),
    pinned: !!(parsed && parsed.pinned === true),
    reveal: (parsed && parsed.reveal !== undefined)
      ? normalizeReveal(parsed.reveal)
      : ((parsed && parsed.hoverReveal === false) ? "click" : "hover"),
    edge: normalizeEdge(parsed && parsed.edge),
    handle: !(parsed && parsed.handle === false),
    screen: normalizeScreen(parsed && parsed.screen),
    width: parsed && parsed.width !== undefined ? normalizeWidth(parsed.width) : DEFAULT_WIDTH
  }
}

function stateFile(home, stateHome) {
  var base = stateHome ? String(stateHome)
                       : (home ? String(home) + "/.local/state" : "")
  return base ? base + "/omarchy/q.json" : ""
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    MAX_TITLE: MAX_TITLE,
    MAX_DESCRIPTION: MAX_DESCRIPTION,
    MAX_STATE_BYTES: MAX_STATE_BYTES,
    DEFAULT_WIDTH: DEFAULT_WIDTH,
    MIN_WIDTH: MIN_WIDTH,
    MAX_WIDTH: MAX_WIDTH,
    MAX_ICON_SLUG: MAX_ICON_SLUG,
    itemsFromDrop: itemsFromDrop,
    preferReferences: preferReferences,
    preferredDropReferences: preferredDropReferences,
    makeManualItem: makeManualItem,
    merge: merge,
    keepsLiveParse: keepsLiveParse,
    applyParse: applyParse,
    parseAgentOutput: parseAgentOutput,
    formatParseMs: formatParseMs,
    displayTitle: displayTitle,
    stripTicketPrefix: stripTicketPrefix,
    stripSafeModePrefix: stripSafeModePrefix,
    defaultIcon: defaultIcon,
    catalogIcon: catalogIcon,
    moveItem: moveItem,
    editManualItem: editManualItem,
    normalizeItemOrder: normalizeItemOrder,
    reorderPreviewIndex: reorderPreviewIndex,
    reorderItem: reorderItem,
    markDone: markDone,
    markUndone: markUndone,
    sortActiveByPriority: sortActiveByPriority,
    trashItem: trashItem,
    trashDone: trashDone,
    visibleItems: visibleItems,
    normalizeIcon: normalizeIcon,
    parseCatalogCsv: parseCatalogCsv,
    selectCatalogRows: selectCatalogRows,
    formatCatalogRows: formatCatalogRows,
    serialize: serialize,
    deserialize: deserialize,
    normalizePriority: normalizePriority,
    normalizeAgent: normalizeAgent,
    priorityColor: priorityColor,
    normalizeReveal: normalizeReveal,
    normalizeEdge: normalizeEdge,
    normalizeScreen: normalizeScreen,
    normalizeWidth: normalizeWidth,
    byteLength: byteLength,
    stateFile: stateFile,
    hostLabel: hostLabel,
    uriScheme: uriScheme,
    normalizeReference: normalizeReference,
    looksLikeReference: looksLikeReference,
    urlsFromHtml: urlsFromHtml,
    entriesFromClipboard: entriesFromClipboard,
    decodeDropText: decodeDropText
  }
}
