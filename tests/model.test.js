const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn, spawnSync } = require('node:child_process')
const Model = require('../QModel.js')

function utf16le(text) {
  return Array.from(text, ch => ch + '\x00').join('')
}

test('decodeDropText turns a firefox utf-16 moz-url into https', () => {
  const raw = utf16le('https://issues.example.test/browse/DEMO-980\nSynthetic issue title')
  const decoded = Model.decodeDropText(raw)
  assert.equal(decoded.split('\n')[0], 'https://issues.example.test/browse/DEMO-980')
  assert.match(decoded, /Synthetic/)
})

test('itemsFromDrop reads a utf-16 moz-url as an issue link', () => {
  const raw = utf16le('https://issues.example.test/browse/DEMO-980\nSynthetic issue title')
  const items = Model.itemsFromDrop([raw], 1)
  assert.equal(items.length, 1)
  assert.equal(items[0].kind, 'link')
  assert.equal(items[0].ticketId, 'DEMO-980')
  assert.equal(items[0].link, 'https://issues.example.test/browse/DEMO-980')
})

test('itemsFromDrop keeps an https url as a pending link', () => {
  const items = Model.itemsFromDrop(['https://mail.google.com/mail/u/0/#inbox/FMfc'], 1000)
  assert.equal(items.length, 1)
  assert.equal(items[0].kind, 'link')
  assert.equal(items[0].status, 'pending')
  assert.equal(items[0].link, 'https://mail.google.com/mail/u/0/#inbox/FMfc')
  assert.ok(items[0].title.length > 0)
  assert.ok(items[0].uid)
})

test('itemsFromDrop reads a firefox tab drop as url plus title', () => {
  const items = Model.itemsFromDrop(['https://example.com/x\nThe page title'], 1)
  assert.equal(items[0].link, 'https://example.com/x')
  assert.equal(items[0].title, 'The page title')
})

test('itemsFromDrop turns plain text into a ready text item', () => {
  const items = Model.itemsFromDrop(['review the release notes'], 1)
  assert.equal(items[0].kind, 'text')
  assert.equal(items[0].status, 'ready')
  assert.equal(items[0].title, 'review the release notes')
  assert.equal(items[0].link, '')
})

test('makeManualItem keeps a separate title and description', () => {
  const item = Model.makeManualItem('  Review the release  ', ' Confirm the launch checklist.  ', 'medium', 42)
  assert.equal(item.kind, 'text')
  assert.equal(item.status, 'ready')
  assert.equal(item.title, 'Review the release')
  assert.equal(item.description, 'Confirm the launch checklist.')
  assert.equal(item.priority, 'medium')
  assert.equal(item.icon, 'document-text')
  assert.equal(item.addedAt, 42)
})

test('makeManualItem requires a title and caps both fields', () => {
  assert.equal(Model.makeManualItem('   ', 'Description', 'high', 1), null)
  const item = Model.makeManualItem('T'.repeat(200), 'D'.repeat(500), 'unknown', 1)
  assert.equal(item.title.length, Model.MAX_TITLE)
  assert.equal(item.description.length, Model.MAX_DESCRIPTION)
  assert.equal(item.priority, 'none')
})

test('editManualItem updates a text item without moving or reactivating it', () => {
  const first = Model.makeManualItem('First', '', 'none', 1)
  const target = Model.makeManualItem('Old title', 'Old description', 'low', 2)
  target.status = 'done'
  const result = Model.editManualItem([first, target], target.uid,
    ' New title ', ' New description ', 'high')
  assert.equal(result.updated, true)
  assert.equal(result.items[0].uid, first.uid)
  assert.equal(result.items[1].uid, target.uid)
  assert.equal(result.items[1].title, 'New title')
  assert.equal(result.items[1].description, 'New description')
  assert.equal(result.items[1].priority, 'high')
  assert.equal(result.items[1].status, 'done')
  assert.equal(result.items[1].addedAt, 2)
})

test('editManualItem rejects links and empty titles', () => {
  const link = Model.itemsFromDrop(['https://example.com'], 1)[0]
  assert.equal(Model.editManualItem([link], link.uid, 'Changed', '', 'high').updated, false)
  const note = Model.makeManualItem('Keep me', '', 'none', 2)
  assert.equal(Model.editManualItem([note], note.uid, '   ', '', 'high').updated, false)
})

test('preferReferences drops browser side data once a link is present', () => {
  const url = 'https://issues.example.test/browse/DEMO-16'
  const firefox = [url, url + '\nDEMO-16', 'DEMO-16', '<a href="' + url + '">DEMO-16</a>', '0,0']
  const kept = Model.preferReferences(firefox)
  assert.deepEqual(kept, [url, url + '\nDEMO-16', '<a href="' + url + '">DEMO-16</a>'])
  const items = Model.itemsFromDrop(kept, 1)
  assert.equal(items.length, 1)
  assert.equal(items[0].link, url)
  assert.deepEqual(Model.preferReferences(['just a note', 'another']), ['just a note', 'another'])
})

test('preferredDropReferences consumes only the first MIME carrier', () => {
  const url = 'https://gitlab.example.test/group/project/-/issues/981'
  const references = Model.preferredDropReferences([
    { entries: [url], multiple: true },
    { entries: [`${url}\nIssue 981`], multiple: true },
    { entries: [`<a href="${url}">Issue 981</a><a href="https://noise.example/">Noise</a>`], multiple: false }
  ])
  assert.deepEqual(references, [url])

  const htmlOnly = Model.preferredDropReferences([
    { entries: [], multiple: true },
    { entries: ['<a href="https://one.example/">One</a><a href="https://two.example/">Two</a>'], multiple: false }
  ])
  assert.deepEqual(htmlOnly, ['https://one.example/'])
})

test('itemsFromDrop accepts file urls and skips empty lines', () => {
  const items = Model.itemsFromDrop(['file:///home/alex/a.pdf', '', '# comment'], 1)
  assert.equal(items.length, 1)
  assert.equal(items[0].kind, 'link')
  assert.equal(items[0].status, 'pending')
  assert.equal(items[0].link, 'file:///home/alex/a.pdf')
  assert.equal(items[0].title, 'a.pdf')
  assert.equal(items[0].icon, 'file')
})

test('itemsFromDrop turns absolute paths into canonical file references', () => {
  const items = Model.itemsFromDrop(['/home/alex/My Notes/plan #1.md'], 1)
  assert.equal(items.length, 1)
  assert.equal(items[0].status, 'pending')
  assert.equal(items[0].link, 'file:///home/alex/My%20Notes/plan%20%231.md')
  assert.equal(items[0].title, 'plan #1.md')
})

test('itemsFromDrop deduplicates encoded and unescaped forms of one local file', () => {
  const items = Model.itemsFromDrop([
    'file:///home/alex/Project Archive.zip',
    'file:///home/alex/Project%20Archive.zip'
  ], 1)
  assert.equal(items.length, 1)
  assert.equal(items[0].link, 'file:///home/alex/Project%20Archive.zip')
})

test('itemsFromDrop accepts arbitrary URI schemes as pending references', () => {
  const items = Model.itemsFromDrop([
    'mailto:hello@example.com',
    'obsidian://open?vault=work&file=Today',
    'magnet:?xt=urn:btih:abcdef'
  ], 1)
  assert.equal(items.length, 3)
  assert.deepEqual(items.map(item => item.link), [
    'mailto:hello@example.com',
    'obsidian://open?vault=work&file=Today',
    'magnet:?xt=urn:btih:abcdef'
  ])
  assert.ok(items.every(item => item.status === 'pending'))
})

test('itemsFromDrop expands a uri-list into separate references', () => {
  const items = Model.itemsFromDrop([
    '# drag source\nfile:///home/alex/a.pdf\nfile:///home/alex/a%20folder\ncustom:thing'
  ], 1)
  assert.deepEqual(items.map(item => item.link), [
    'file:///home/alex/a.pdf',
    'file:///home/alex/a%20folder',
    'custom:thing'
  ])
})

test('itemsFromDrop rejects executable and embedded-data URI schemes', () => {
  const items = Model.itemsFromDrop([
    'javascript:alert(1)',
    'vbscript:MsgBox(1)',
    'data:text/html,<script>alert(1)</script>'
  ], 1)
  assert.equal(items.length, 0)
})

test('itemsFromDrop picks an issue key out of the url for the placeholder', () => {
  const items = Model.itemsFromDrop(['https://issues.example.test/browse/DEMO-42'], 1)
  assert.equal(items[0].ticketId, 'DEMO-42')
  assert.match(items[0].title, /DEMO-42/)
})

test('itemsFromDrop pulls an https href out of html from a browser drag', () => {
  const html = '<a href="https://mail.google.com/mail/u/0/#inbox/FMfcgzQabc">Release confirmation</a>'
  const items = Model.itemsFromDrop([html], 1)
  assert.equal(items.length, 1)
  assert.equal(items[0].kind, 'link')
  assert.equal(items[0].link, 'https://mail.google.com/mail/u/0/#inbox/FMfcgzQabc')
  assert.equal(items[0].title, 'Release confirmation')
})

test('entriesFromClipboard prefers a plain url over html', () => {
  const entries = Model.entriesFromClipboard(
    'https://mail.google.com/mail/u/0/#inbox/FMfc',
    '<a href="https://other.example/x">x</a>'
  )
  assert.deepEqual(entries, ['https://mail.google.com/mail/u/0/#inbox/FMfc'])
})

test('entriesFromClipboard falls back to html when the text is not a url', () => {
  const entries = Model.entriesFromClipboard('Copied', '<a href="https://mail.google.com/mail/u/0/#inbox/FMfc">Invoice</a>')
  assert.equal(entries.length, 1)
  assert.match(entries[0], /mail.google.com/)
})

test('entriesFromClipboard returns nothing when clipboard is empty', () => {
  assert.deepEqual(Model.entriesFromClipboard('', ''), [])
  assert.deepEqual(Model.entriesFromClipboard('   ', null), [])
})

test('entriesFromClipboard recognizes file paths and non-web URI schemes', () => {
  assert.deepEqual(Model.entriesFromClipboard('/home/alex/My File.txt', ''), [
    'file:///home/alex/My%20File.txt'
  ])
  assert.deepEqual(Model.entriesFromClipboard('obsidian://open?vault=work', ''), [
    'obsidian://open?vault=work'
  ])
})

test('clipboard helper bounds oversized and stalled MIME sources', t => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'q-clipboard-'))
  t.after(() => fs.rmSync(fixture, { recursive: true, force: true }))
  const fakeBin = path.join(fixture, 'bin')
  const fakePaste = path.join(fakeBin, 'wl-paste')
  fs.mkdirSync(fakeBin)
  fs.writeFileSync(fakePaste, `#!/usr/bin/env node
if (process.argv.includes('text/html')) process.stdout.write('x'.repeat(70 * 1024))
else process.stdout.write('https://example.test/release')
`, { mode: 0o755 })

  const helper = path.join(__dirname, '..', 'bin', 'omarchy-q-clipboard')
  const oversized = spawnSync(helper, [], {
    encoding: 'utf8',
    timeout: 5000,
    env: { ...process.env, PATH: `${fakeBin}:${process.env.PATH}` }
  })
  assert.equal(oversized.status, 0, oversized.stderr)
  assert.ok(Buffer.byteLength(oversized.stdout) <= 128 * 1024)
  assert.equal(JSON.parse(oversized.stdout).text, 'https://example.test/release')
  assert.equal(JSON.parse(oversized.stdout).html, '')

  fs.writeFileSync(fakePaste, `#!/usr/bin/env node
if (process.argv.includes('text/html')) process.exit(1)
setTimeout(() => {}, 30000)
`, { mode: 0o755 })
  const started = Date.now()
  const stalled = spawnSync(helper, [], {
    encoding: 'utf8',
    timeout: 5000,
    env: { ...process.env, PATH: `${fakeBin}:${process.env.PATH}` }
  })
  assert.equal(stalled.status, 0, stalled.stderr)
  assert.ok(Date.now() - started < 4000)
  assert.equal(JSON.parse(stalled.stdout).error, 'unavailable-or-too-large')
})

test('normalizeReference distinguishes references from ordinary text', () => {
  assert.equal(Model.normalizeReference('https://example.com/x'), 'https://example.com/x')
  assert.equal(Model.normalizeReference('custom:value'), 'custom:value')
  assert.equal(Model.normalizeReference('/tmp/a b'), 'file:///tmp/a%20b')
  assert.equal(Model.normalizeReference('file:///tmp/a b'), 'file:///tmp/a%20b')
  assert.equal(Model.normalizeReference('file://localhost/tmp/a%20b'), 'file:///tmp/a%20b')
  assert.equal(Model.normalizeReference('buy milk'), '')
  assert.equal(Model.normalizeReference('javascript:alert(1)'), '')
})

test('itemsFromDrop accepts file hrefs in html but ignores javascript hrefs', () => {
  const html = '<a href="javascript:void(0)">x</a><a href="file:///tmp/a">y</a>'
  const items = Model.itemsFromDrop([html], 1)
  assert.equal(items.length, 1)
  assert.equal(items[0].link, 'file:///tmp/a')
  assert.equal(items[0].title, 'y')
})

test('merge puts new items on top and ignores a link already in the list', () => {
  const existing = Model.itemsFromDrop(['https://example.com/a'], 1)
  const incoming = Model.itemsFromDrop(['https://example.com/a', 'https://example.com/b'], 2)
  const merged = Model.merge(existing, incoming)
  assert.equal(merged.added, 1)
  assert.equal(merged.items.length, 2)
  assert.equal(merged.items[0].link, 'https://example.com/b')
})

test('merge retries a failed reference when it is dropped again', () => {
  const existing = Model.itemsFromDrop(['file:///tmp/clip.mp4'], 1)
  existing[0].status = 'failed'
  existing[0].description = 'Claude needs reauthentication.'
  const uid = existing[0].uid
  const merged = Model.merge(existing, Model.itemsFromDrop(['file:///tmp/clip.mp4'], 2))
  assert.equal(merged.added, 0)
  assert.equal(merged.retried, 1)
  assert.equal(merged.items[0].uid, uid)
  assert.equal(merged.items[0].status, 'pending')
  assert.equal(merged.items[0].description, 'Processing this...')
})

test('merge retries a safe-mode-limited web reference when it is dropped again', () => {
  const existing = Model.itemsFromDrop(['https://work.example.test/items/DEMO-16'], 1)
  existing[0].status = 'ready'
  existing[0].safeModeLimited = true
  existing[0].description = 'Details unavailable in safe mode.'
  const uid = existing[0].uid
  const merged = Model.merge(existing,
    Model.itemsFromDrop(['https://work.example.test/items/DEMO-16'], 2))
  assert.equal(merged.added, 0)
  assert.equal(merged.retried, 1)
  assert.equal(merged.items[0].uid, uid)
  assert.equal(merged.items[0].status, 'pending')
  assert.equal(merged.items[0].safeModeLimited, false)
})

test('merge refreshes a local reference even when its previous parse succeeded', () => {
  const existing = Model.itemsFromDrop(['file:///tmp/project'], 1)
  existing[0].status = 'ready'
  existing[0].description = 'Old folder summary'
  const merged = Model.merge(existing, Model.itemsFromDrop(['file:///tmp/project'], 2))
  assert.equal(merged.retried, 1)
  assert.equal(merged.items[0].status, 'pending')
})

test('merge detects when a live parse was replaced or evicted', () => {
  const active = Model.itemsFromDrop(['file:///tmp/current.zip'], 10)[0]
  active.status = 'approval'
  active.parseStartedAt = 100
  const replaced = Model.merge([active],
    Model.itemsFromDrop(['file:///tmp/current.zip'], 20))
  assert.equal(Model.keepsLiveParse(replaced.items, active.uid, 100), false)

  const full = Array.from({ length: 500 }, (_, index) => ({
    uid: `full-${index}`,
    kind: 'text',
    status: 'ready',
    title: `Item ${index}`,
    parseStartedAt: index === 499 ? 200 : 0
  }))
  const added = Model.merge(full, Model.itemsFromDrop(['A new item'], 30))
  assert.equal(Model.keepsLiveParse(added.items, 'full-499', 200), false)
})

test('applyParse records how long the lookup took', () => {
  const item = Model.itemsFromDrop(['https://example.com/old'], 1000)[0]
  item.parseStartedAt = 1000
  const next = Model.applyParse(item, {
    priority: 'none',
    title: 'Hello',
    description: 'World',
    link: 'https://example.com/old'
  }, '', 2500)
  assert.equal(next.parseMs, 1500)
})

test('formatParseMs renders seconds', () => {
  assert.equal(Model.formatParseMs(400), '0.4s')
  assert.equal(Model.formatParseMs(1500), '1.5s')
  assert.equal(Model.formatParseMs(47000), '47s')
  assert.equal(Model.formatParseMs(0), '')
})

test('applyParse fills title, description, priority, ticket id and link', () => {
  const item = Model.itemsFromDrop(['https://example.com/old'], 1)[0]
  const next = Model.applyParse(item, {
    priority: 'high',
    id: 'DEMO-9',
    title: 'Fix the login timeout',
    description: 'Session drops after five minutes on the customer portal.',
    link: 'https://example.com/old'
  })
  assert.equal(next.status, 'ready')
  assert.equal(next.priority, 'high')
  assert.equal(next.ticketId, 'DEMO-9')
  assert.equal(next.title, 'Fix the login timeout')
  assert.match(next.description, /Session drops/)
  assert.equal(next.link, 'https://example.com/old')
})

test('applyParse truncates title and description to the display caps', () => {
  const item = Model.itemsFromDrop(['https://example.com/x'], 1)[0]
  const next = Model.applyParse(item, {
    priority: 'low',
    title: 'T'.repeat(200),
    description: 'D'.repeat(500),
    link: 'https://example.com/x'
  })
  assert.equal(next.title.length, Model.MAX_TITLE)
  assert.equal(next.description.length, Model.MAX_DESCRIPTION)
})

test('applyParse keeps reference provenance regardless of parser output', () => {
  const item = Model.itemsFromDrop(['file:///tmp/report.pdf'], 1)[0]
  const local = Model.applyParse(item, {
    priority: 'low', title: 'Report', description: 'Local PDF',
    link: 'file:///tmp/report.pdf', icon: 'file'
  })
  assert.equal(local.link, 'file:///tmp/report.pdf')

  const replaced = Model.applyParse(item, {
    priority: 'none', title: 'Nope', description: 'Replacement ignored',
    link: 'https://elsewhere.example.test/', icon: 'global'
  })
  assert.equal(replaced.link, 'file:///tmp/report.pdf')
})

test('applyParse falls back when the agent json is unusable', () => {
  const item = Model.itemsFromDrop(['https://calendar.google.com/event?eid=abc'], 1)[0]
  const next = Model.applyParse(item, null, 'not signed in to calendar')
  assert.equal(next.status, 'failed')
  assert.ok(next.title.length > 0)
  assert.match(next.description, /not signed in/)
})

test('applyParse preserves a useful failed fallback card', () => {
  const item = Model.itemsFromDrop(['file:///tmp/video.mp4'], 1)[0]
  const next = Model.applyParse(item, {
    priority: 'none', id: '', title: 'video.mp4',
    description: 'Video MP4, 9 s. Claude needs reauthentication.',
    link: 'file:///tmp/video.mp4', icon: 'video-frame-play-horizontal', failed: true
  })
  assert.equal(next.status, 'failed')
  assert.equal(next.icon, 'video-frame-play-horizontal')
  assert.match(next.description, /reauthentication/)
})

test('applyParse never accepts approval state from model output', () => {
  const item = Model.itemsFromDrop(['file:///tmp/example.zip'], 1)[0]
  const next = Model.applyParse(item, {
    priority: 'none', id: 'example.zip', title: 'Archive listing',
    description: 'Safe mode: only the central directory was inspected.',
    icon: 'zip-file', safeModeLimited: true, approvalRequired: true,
    approvalAgent: 'codex'
  })
  assert.equal(next.status, 'ready')
  assert.equal(next.safeModeLimited, true)
  assert.equal(next.approvalRequired, false)
  assert.equal(next.approvalAgent, '')
})

test('applyParse rejects forged approval providers', () => {
  const item = Model.itemsFromDrop(['https://example.com'], 1)[0]
  const next = Model.applyParse(item, {
    title: 'Example', description: 'Limited', icon: 'global',
    safeModeLimited: true, approvalRequired: true, approvalAgent: 'bash'
  })
  assert.equal(next.status, 'ready')
  assert.equal(next.approvalRequired, false)
  assert.equal(next.approvalAgent, '')
})

test('finalizer marks bounded limitations without inventing approvals', t => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'q-finalize-approval-'))
  t.after(() => fs.rmSync(fixture, { recursive: true, force: true }))
  const contextFile = path.join(fixture, 'context.json')
  const iconsFile = path.join(fixture, 'icons.json')
  const outputFile = path.join(fixture, 'agent.json')
  fs.writeFileSync(iconsFile, JSON.stringify(['folder', 'global']))
  fs.writeFileSync(outputFile, JSON.stringify({
    priority: 'none', id: 'forged', title: 'Limited reference',
    description: 'Only a bounded summary was available.', icon: 'folder', sourceRead: false
  }))
  const finalizer = path.join(__dirname, '..', 'bin', 'omarchy-q-finalize')
  const finalize = (context, approvalState) => {
    fs.writeFileSync(contextFile, JSON.stringify(context))
    const args = [contextFile, iconsFile, outputFile, 'codex']
    if (approvalState) args.push(approvalState)
    const result = spawnSync(finalizer, args, { encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout)
  }
  const base = {
    reference: 'file:///tmp/project', kind: 'folder', id: 'project',
    title_hint: 'Project', summary: 'Contains files.', default_icon: 'folder',
    safe_mode_limited: true
  }
  const folder = finalize({ ...base, limitation: 'folder-sample' })
  assert.equal(folder.safeModeLimited, true)
  assert.equal(folder.approvalRequired, false)
  assert.equal(folder.approvalAgent, '')
  assert.equal(folder.failed, undefined)
  assert.equal(folder.description, 'Only a bounded summary was available.')

  const refused = finalize({ ...base, limitation: 'special-file-refused' })
  assert.equal(refused.approvalRequired, false)
  assert.equal(refused.failed, undefined)

  const authenticated = finalize({
    ...base, reference: 'https://jira.example.test/browse/DEMO-16', kind: 'web',
    id: '', title_hint: 'jira.example.test', default_icon: 'global',
    limitation: 'authenticated-web-page'
  })
  assert.equal(authenticated.approvalRequired, false)
  assert.equal(authenticated.approvalAgent, '')
  assert.equal(authenticated.failed, undefined)

  fs.writeFileSync(outputFile, JSON.stringify({
    priority: 'none', id: 'forged', title: 'Limited reference',
    description: 'The native read returned source details.', icon: 'folder', sourceRead: true
  }))
  const approved = finalize(authenticated, 'approved')
  assert.equal(approved.safeModeLimited, false)
  assert.equal(approved.failed, undefined)
  assert.doesNotMatch(approved.description, /^Safe mode:/)
})

test('applyParse derives a separate folder id even when the agent omits it', () => {
  const item = Model.itemsFromDrop(['file:///tmp/Sample%20Folder'], 1)[0]
  const next = Model.applyParse(item, {
    priority: 'none', id: '', title: 'Sample Folder - example files',
    description: 'Contains a few synthetic fixtures.',
    link: 'file:///tmp/Sample%20Folder', icon: 'folder'
  })
  assert.equal(next.ticketId, 'Sample Folder')
  assert.equal(next.title, 'example files')
})

test('applyParse derives a separate basename id for local files', () => {
  const item = Model.itemsFromDrop(['file:///tmp/Example%20Notes.md'], 1)[0]
  const next = Model.applyParse(item, {
    priority: 'medium', id: '', title: 'Example Notes.md - Synthetic document',
    description: 'Contains placeholder text.',
    link: 'file:///tmp/Example%20Notes.md', icon: 'document-text'
  })
  assert.equal(next.ticketId, 'Example Notes.md')
  assert.equal(next.title, 'Synthetic document')
})

test('parse fallback summarizes local folders and media when Claude needs reauthentication', t => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'q-local-fallback-'))
  t.after(() => fs.rmSync(fixture, { recursive: true, force: true }))
  const fakeBin = path.join(fixture, 'bin')
  const fakeHome = path.join(fixture, 'home')
  const empty = path.join(fixture, 'Empty')
  const populated = path.join(fixture, 'Work')
  const video = path.join(fixture, 'clip.mp4')
  fs.mkdirSync(fakeBin)
  fs.mkdirSync(fakeHome)
  fs.mkdirSync(empty)
  fs.mkdirSync(populated)
  fs.mkdirSync(path.join(populated, 'src'))
  fs.writeFileSync(path.join(populated, 'README.md'), '# Fixture\n')
  fs.writeFileSync(video, Buffer.alloc(550651))

  const executable = (name, body) => {
    const target = path.join(fakeBin, name)
    fs.writeFileSync(target, `#!/bin/sh\n${body}\n`)
    fs.chmodSync(target, 0o755)
  }
  executable('omarchy-default-agent', "printf '%s\\n' claude")
  executable('claude', "read _; printf '%s\\n' '{\"type\":\"result\",\"result\":\"Failed to authenticate: OAuth session expired\",\"is_error\":true}'; exit 1")
  executable('ffprobe', "printf '%s\\n' '{\"streams\":[{\"codec_name\":\"h264\",\"codec_type\":\"video\",\"width\":1266,\"height\":688},{\"codec_name\":\"aac\",\"codec_type\":\"audio\"}],\"format\":{\"duration\":\"9.4\"}}'")

  const env = {
    ...process.env,
    HOME: fakeHome,
    LANG: 'ro_RO.UTF-8',
    LC_ALL: '',
    PATH: `${fakeBin}:${process.env.PATH}`
  }
  const parser = path.join(__dirname, '..', 'bin', 'omarchy-q-parse')
  const parse = target => {
    const result = spawnSync(parser, [`file://${target}`], { encoding: 'utf8', env })
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout)
  }

  const emptyCard = parse(empty)
  assert.equal(emptyCard.icon, 'folder')
  assert.equal(emptyCard.failed, true)
  assert.equal(emptyCard.id, 'Empty')
  assert.equal(emptyCard.title, 'Folder gol')
  assert.match(emptyCard.description, /Nu conține fișiere sau subfoldere/)
  assert.match(emptyCard.description, /Claude (necesită reautentificare|a eșuat)/)

  const folderCard = parse(populated)
  assert.equal(folderCard.id, 'Work')
  assert.equal(folderCard.title, '2 elemente')
  assert.match(folderCard.description, /1 folder și 1 fișier/)
  assert.match(folderCard.description, /README\.md/)

  const videoCard = parse(video)
  assert.equal(videoCard.id, 'clip.mp4')
  assert.equal(videoCard.title, 'Fișier video')
  assert.equal(videoCard.icon, 'video-frame-play-horizontal')
  assert.match(videoCard.description, /Video MP4, 9 s, 1266×688, H\.264 \+ AAC, 538 KB/)
  assert.match(videoCard.description, /Claude (necesită reautentificare|a eșuat)/)
})

test('bounded acquisition rejects unsafe local and network inputs', t => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'q-acquire-'))
  t.after(() => fs.rmSync(fixture, { recursive: true, force: true }))
  const acquire = path.join(__dirname, '..', 'bin', 'omarchy-q-acquire')
  const secret = path.join(fixture, '.env')
  const large = path.join(fixture, 'large.md')
  const link = path.join(fixture, 'link.md')
  const pipe = path.join(fixture, 'pipe')
  const archive = path.join(fixture, 'sample.zip')
  const previewArchive = path.join(fixture, 'preview.zip')
  const zip64 = path.join(fixture, 'oversized.zip')
  fs.writeFileSync(secret, 'TOKEN=must-not-leave-the-machine\n')
  fs.writeFileSync(large, Buffer.alloc(100000, 'a'))
  fs.symlinkSync(large, link)
  assert.equal(spawnSync('mkfifo', [pipe]).status, 0)

  const centralDirectory = (name, count = 1) => {
    const filename = Buffer.from(name)
    const entry = Buffer.alloc(46)
    entry.write('PK\x01\x02', 0, 'binary')
    entry.writeUInt16LE(filename.length, 28)
    const end = Buffer.alloc(22)
    end.write('PK\x05\x06', 0, 'binary')
    end.writeUInt16LE(count, 8)
    end.writeUInt16LE(count, 10)
    end.writeUInt32LE(entry.length + filename.length, 12)
    return Buffer.concat([entry, filename, end])
  }
  fs.writeFileSync(archive, centralDirectory('README.md'))
  fs.writeFileSync(zip64, centralDirectory('never-listed', 0xffff))
  assert.equal(spawnSync('python3', ['-c', `
import zipfile
with zipfile.ZipFile(${JSON.stringify(previewArchive)}, "w") as archive:
    archive.writestr("skill/SKILL.md", "A focused formatting skill with review instructions.")
    archive.writestr("skill/.env", "TOKEN=never-preview-this")
    archive.writestr("nested/.config/gcloud/application_default_credentials.json", "CLOUD_TOKEN=never-preview-this")
    archive.writestr("skill/lzma.md", "LZMA_SECRET=never-preview-this", compress_type=zipfile.ZIP_LZMA)
`]).status, 0)

  const inspect = reference => {
    const result = spawnSync(acquire, [reference], { encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout)
  }
  const secretObservation = inspect(`file://${secret}`)
  assert.equal(secretObservation.content, '')
  assert.equal(secretObservation.safe_mode_limited, true)
  const largeObservation = inspect(`file://${large}`)
  assert.ok(largeObservation.content.length <= 96 * 1024)
  assert.ok(largeObservation.content.length > 32768)
  assert.equal(largeObservation.limitation, 'text-sample')
  const linkedObservation = inspect(`file://${link}`)
  assert.equal(linkedObservation.kind, 'unavailable-local')
  assert.equal(linkedObservation.safe_mode_limited, true)
  const pipeObservation = inspect(`file://${pipe}`)
  assert.equal(pipeObservation.kind, 'unsupported-local')
  assert.equal(pipeObservation.safe_mode_limited, true)
  const archiveObservation = inspect(`file://${archive}`)
  assert.equal(archiveObservation.content, 'Archive entries: README.md')
  assert.equal(archiveObservation.limitation, 'archive-listing-only')
  const archivePreview = inspect(`file://${previewArchive}`)
  assert.match(archivePreview.content, /\[skill\/SKILL\.md\]/)
  assert.match(archivePreview.content, /focused formatting skill/)
  assert.doesNotMatch(archivePreview.content, /\.env/)
  assert.doesNotMatch(archivePreview.content, /TOKEN=/)
  assert.doesNotMatch(archivePreview.content, /CLOUD_TOKEN=/)
  assert.doesNotMatch(archivePreview.content, /LZMA_SECRET=/)
  const folder = path.join(fixture, 'folder')
  fs.mkdirSync(path.join(folder, 'src', 'nested'), { recursive: true })
  fs.writeFileSync(path.join(folder, 'README.md'), 'Visible folder summary.')
  fs.writeFileSync(path.join(folder, '.env'), 'TOKEN=never-preview-this')
  fs.writeFileSync(path.join(folder, 'src', 'nested', 'main.js'), 'export const safe = true')
  const folderObservation = inspect(`file://${folder}`)
  assert.match(folderObservation.content, /Folder tree:/)
  assert.match(folderObservation.content, /src\/nested\/main\.js/)
  assert.match(folderObservation.content, /Visible folder summary/)
  assert.doesNotMatch(folderObservation.content, /TOKEN=/)
  const hugeFolder = path.join(fixture, 'huge-folder')
  fs.mkdirSync(hugeFolder)
  for (let index = 0; index < 180; index++)
    fs.writeFileSync(path.join(hugeFolder, `entry-${String(index).padStart(3, '0')}.txt`), 'bounded')
  const hugeFolderContent = inspect(`file://${hugeFolder}`).content
  assert.match(hugeFolderContent, /Folder tree \(truncated\):/)
  assert.ok(hugeFolderContent.split('\n').length < 150)
  assert.equal(inspect(`file://${zip64}`).content, '')
  const privatePage = inspect('https://127.0.0.1/private')
  assert.equal(privatePage.content, '')
  assert.match(privatePage.error, /non-public/)
})

test('web acquisition revalidates redirects and rejects mixed DNS answers', () => {
  const acquire = path.join(__dirname, '..', 'bin', 'omarchy-q-acquire')
  const probe = String.raw`
import email.message
import importlib.machinery
import importlib.util
import json
import socket
import sys

loader = importlib.machinery.SourceFileLoader("q_acquire_test", sys.argv[1])
spec = importlib.util.spec_from_loader(loader.name, loader)
module = importlib.util.module_from_spec(spec)
loader.exec_module(module)

real_get = module.https_get_once
calls = []
def redirect_then_real(url, deadline):
    calls.append(url)
    if len(calls) == 1:
        headers = email.message.Message()
        headers["Location"] = "https://127.0.0.1/private"
        return 302, headers, b""
    return real_get(url, deadline)

module.https_get_once = redirect_then_real
redirect = module.acquire_web("https://public.example.test/start")

module.socket.getaddrinfo = lambda *_args, **_kwargs: [
    (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 443)),
    (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", 443)),
]
mixed_denied = False
try:
    module.public_endpoints("mixed.example.test", 443)
except PermissionError:
    mixed_denied = True

print(json.dumps({"calls": calls, "redirect_error": redirect["error"], "mixed_denied": mixed_denied}))
`
  const result = spawnSync('python3', ['-c', probe, acquire], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  const checked = JSON.parse(result.stdout)
  assert.deepEqual(checked.calls, [
    'https://public.example.test/start',
    'https://127.0.0.1/private'
  ])
  assert.match(checked.redirect_error, /non-public/)
  assert.equal(checked.mixed_denied, true)
})

function runApprovalAdapter(args, env, decision) {
  return new Promise((resolve, reject) => {
    const child = spawn('python3', args, { env: { ...process.env, ...env } })
    let stderr = ''
    let stdout = ''
    let answered = false
    const requests = []
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error('provider adapter timed out'))
    }, 5000)
    child.stdout.on('data', chunk => { stdout += chunk })
    child.stderr.on('data', chunk => {
      stderr += chunk
      for (const line of stderr.split('\n')) {
        if (answered || !line.startsWith('Q_APPROVAL\t')) continue
        const request = JSON.parse(line.slice('Q_APPROVAL\t'.length))
        requests.push(request)
        answered = true
        const answer = typeof decision === 'object'
          ? { ...decision, id: request.id }
          : { id: request.id, decision }
        child.stdin.write(JSON.stringify(answer) + '\n')
      }
    })
    child.on('error', reject)
    child.on('close', code => {
      clearTimeout(timer)
      resolve({ code, stdout, stderr, answered, requests })
    })
  })
}

function adapterFixture(t, name) {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), `q-${name}-adapter-`))
  t.after(() => fs.rmSync(fixture, { recursive: true, force: true }))
  const prompt = path.join(fixture, 'prompt')
  const output = path.join(fixture, 'output')
  const errors = path.join(fixture, 'errors')
  const marker = path.join(fixture, 'side-effect')
  const fake = path.join(fixture, 'provider')
  fs.writeFileSync(prompt, 'Format the bounded observation.')
  return { fixture, prompt, output, errors, marker, fake }
}

test('Claude native approval pauses and resumes the same run', async t => {
  const f = adapterFixture(t, 'claude')
  fs.writeFileSync(f.fake, [
    '#!/usr/bin/env python3',
    'import json, os, sys',
    'json.loads(sys.stdin.readline())',
    'command=("echo safe # comment\\nprintf danger" if os.environ.get("MULTILINE")=="1" else ("echo safe\\rprintf danger" if os.environ.get("UNSAFE")=="1" else "x"*int(os.environ.get("COMMAND_LENGTH","1500"))))',
    'tool_input={"command":command,"description":"r"*600}',
    'request={"type":"control_request","request_id":"native-claude-id","request":{"subtype":"can_use_tool","tool_name":"Bash","display_name":"Bash","input":tool_input,"tool_use_id":"toolu_native"}}',
    'print(json.dumps(request), flush=True)',
    'answer=json.loads(sys.stdin.readline())["response"]',
    'response=answer["response"]',
    'allowed=response.get("behavior")=="allow"',
    'valid=answer.get("request_id")=="native-claude-id" and response.get("toolUseID")=="toolu_native"',
    'if allowed: valid=valid and response.get("updatedInput")==tool_input and response.get("decisionClassification")=="user_temporary"',
    'else: valid=valid and response.get("decisionClassification")=="user_reject"',
    'if not valid: raise SystemExit(9)',
    'if allowed: open(os.environ["MARKER"],"w").write("allowed")',
    'if allowed:',
    ' tool_result={"type":"tool_result","tool_use_id":"toolu_native","is_error":os.environ.get("TOOL_ERROR")=="1","content":"synthetic result"}',
    ' print(json.dumps({"type":"user","message":{"role":"user","content":[tool_result]}}), flush=True)',
    'card={"priority":"none","id":"","title":"Synthetic card","description":"Same run completed.","icon":"global"}',
    'print(json.dumps({"type":"result","result":json.dumps(card)}), flush=True)'
  ].join('\n'), { mode: 0o755 })
  const adapter = path.join(__dirname, '..', 'bin', 'omarchy-q-provider')
  const schema = path.join(__dirname, '..', 'parse-schema.json')
  const base = [adapter, 'claude', f.prompt, f.output, f.errors, schema, '--', f.fake]

  const denied = await runApprovalAdapter(base, { MARKER: f.marker, Q_AGENT_POLICY: 'policy' }, 'deny')
  assert.equal(denied.code, 0, denied.stderr)
  assert.equal(denied.answered, true)
  assert.ok(!fs.existsSync(f.marker))

  const allowed = await runApprovalAdapter(base, { MARKER: f.marker, Q_AGENT_POLICY: 'policy' }, 'allow')
  assert.equal(allowed.code, 10, allowed.stderr)
  assert.equal(fs.readFileSync(f.marker, 'utf8'), 'allowed')
  assert.equal(JSON.parse(allowed.requests[0].detail).command.length, 1500)
  assert.equal(allowed.requests[0].reason.length, 600)
  assert.equal(Model.parseAgentOutput(fs.readFileSync(f.output, 'utf8')).title, 'Synthetic card')

  const failed = await runApprovalAdapter(base, {
    MARKER: f.marker, Q_AGENT_POLICY: 'policy', TOOL_ERROR: '1'
  }, 'allow')
  assert.equal(failed.code, 0, failed.stderr)

  fs.rmSync(f.marker, { force: true })
  const multiline = await runApprovalAdapter(base, {
    MARKER: f.marker, Q_AGENT_POLICY: 'policy', MULTILINE: '1'
  }, 'allow')
  assert.equal(multiline.code, 10, multiline.stderr)
  assert.equal(JSON.parse(multiline.requests[0].detail).command,
    'echo safe # comment\nprintf danger')

  fs.rmSync(f.marker, { force: true })
  const unsafe = await runApprovalAdapter(base, {
    MARKER: f.marker, Q_AGENT_POLICY: 'policy', UNSAFE: '1'
  }, 'allow')
  assert.equal(unsafe.code, 10, unsafe.stderr)
  assert.equal(JSON.parse(unsafe.requests[0].detail).command, 'echo safe\rprintf danger')

  fs.rmSync(f.marker, { force: true })
  const oversized = await runApprovalAdapter(base, {
    MARKER: f.marker, Q_AGENT_POLICY: 'policy', COMMAND_LENGTH: '4097'
  }, 'allow')
  assert.equal(oversized.code, 0, oversized.stderr)
  assert.equal(oversized.answered, false)
  assert.equal(fs.existsSync(f.marker), false)
})

test('Codex app-server approval uses allow-once without a policy amendment', async t => {
  const f = adapterFixture(t, 'codex')
  fs.writeFileSync(f.fake, [
    '#!/usr/bin/env python3',
    'import json, os, sys',
    'for line in sys.stdin:',
    ' message=json.loads(line)',
    ' if "jsonrpc" in message: raise SystemExit(8)',
    ' method=message.get("method")',
    ' if method=="initialize":',
    '  initialize_id=message["id"]',
    '  malformed={"id":73,"method":"item/commandExecution/requestApproval","params":{"itemId":"item-before-init","command":"printf stale","availableDecisions":["accept","cancel"]}}',
    '  print(json.dumps(malformed),flush=True)',
    ' elif message.get("id")==73:',
    '  if message.get("result")!={"decision":"cancel"}: raise SystemExit(13)',
    '  print(json.dumps({"id":initialize_id,"result":{}}),flush=True)',
    ' elif method=="thread/start": print(json.dumps({"id":message["id"],"result":{"thread":{"id":"thread-native"}}}),flush=True)',
    ' elif method=="turn/start":',
    '  print(json.dumps({"id":message["id"],"result":{"turn":{"id":"turn-native"}}}),flush=True)',
    '  stale={"id":74,"method":"item/commandExecution/requestApproval","params":{"threadId":"thread-stale","turnId":"turn-native","itemId":"item-stale","command":"printf stale","availableDecisions":["accept","cancel"]}}',
    '  print(json.dumps(stale),flush=True)',
    ' elif message.get("id")==74:',
    '  if message.get("result")!={"decision":"cancel"}: raise SystemExit(10)',
    '  stale={"id":75,"method":"item/fileChange/requestApproval","params":{"threadId":"thread-native","turnId":"turn-stale","itemId":"item-stale","grantRoot":"/work"}}',
    '  print(json.dumps(stale),flush=True)',
    ' elif message.get("id")==75:',
    '  if message.get("result")!={"decision":"decline"}: raise SystemExit(11)',
    '  stale={"id":76,"method":"item/permissions/requestApproval","params":{"threadId":"thread-native","turnId":"turn-stale","itemId":"item-permission","cwd":"/work","startedAtMs":1,"permissions":{"network":{"enabled":True}}}}',
    '  print(json.dumps(stale),flush=True)',
    ' elif message.get("id")==76:',
    '  if message.get("result")!={"permissions":{},"scope":"turn"}: raise SystemExit(12)',
    '  request={"id":77,"method":"item/commandExecution/requestApproval","params":{"threadId":"thread-native","turnId":"turn-native","itemId":"item-native","startedAtMs":1,"command":"printf safe","reason":"Run a synthetic command","availableDecisions":["accept","cancel"]}}',
    '  print(json.dumps(request),flush=True)',
    ' elif message.get("id")==77:',
    '  decision=message["result"]["decision"]',
    '  if decision=="cancel":',
    '   print(json.dumps({"method":"turn/completed","params":{"threadId":"thread-native","turn":{"id":"turn-native","items":[],"status":"interrupted"}}}),flush=True)',
    '   break',
    '  if decision!="accept": raise SystemExit(9)',
    '  open(os.environ["MARKER"],"w").write("allowed")',
    '  command_item={"type":"commandExecution","id":"item-native","status":"completed","exitCode":0}',
    '  print(json.dumps({"method":"item/completed","params":{"threadId":"thread-native","turnId":"turn-native","completedAtMs":2,"item":command_item}}),flush=True)',
    '  card=json.dumps({"priority":"none","id":"","title":"Codex card","description":"Same turn completed.","icon":"global"})',
    '  item={"type":"agentMessage","id":"answer","text":card}',
    '  print(json.dumps({"method":"item/completed","params":{"threadId":"thread-native","turnId":"turn-native","completedAtMs":2,"item":item}}),flush=True)',
    '  print(json.dumps({"method":"turn/completed","params":{"threadId":"thread-native","turn":{"id":"turn-native","items":[item],"status":"completed"}}}),flush=True)'
  ].join('\n'), { mode: 0o755 })
  const adapter = path.join(__dirname, '..', 'bin', 'omarchy-q-provider')
  const schema = path.join(__dirname, '..', 'parse-schema.json')
  const args = [adapter, 'codex', f.prompt, f.output, f.errors, schema, '--', f.fake]

  const denied = await runApprovalAdapter(args, { MARKER: f.marker, Q_AGENT_POLICY: 'policy' }, 'deny')
  assert.equal(denied.code, 20, denied.stderr)
  assert.ok(!fs.existsSync(f.marker))
  const allowed = await runApprovalAdapter(args, { MARKER: f.marker, Q_AGENT_POLICY: 'policy' }, 'allow')
  assert.equal(allowed.code, 10, allowed.stderr)
  assert.equal(fs.readFileSync(f.marker, 'utf8'), 'allowed')
  assert.equal(JSON.parse(fs.readFileSync(f.output, 'utf8')).title, 'Codex card')
})

test('Codex relays native permission profiles for one turn only', async t => {
  const f = adapterFixture(t, 'codex-permissions')
  fs.writeFileSync(f.fake, [
    '#!/usr/bin/env python3',
    'import json, os, sys',
    'for line in sys.stdin:',
    ' message=json.loads(line); method=message.get("method")',
    ' if method=="initialize": print(json.dumps({"id":message["id"],"result":{}}),flush=True)',
    ' elif method=="thread/start": print(json.dumps({"id":message["id"],"result":{"thread":{"id":"thread-permission"}}}),flush=True)',
    ' elif method=="turn/start":',
    '  print(json.dumps({"id":message["id"],"result":{"turn":{"id":"turn-permission"}}}),flush=True)',
    '  permissions={"network":{"enabled":True},"test":"x"*1500}',
    '  request={"id":81,"method":"item/permissions/requestApproval","params":{"threadId":"thread-permission","turnId":"turn-permission","itemId":"item-permission","reason":"Read the configured source","cwd":"/work","startedAtMs":1,"permissions":permissions}}',
    '  print(json.dumps(request),flush=True)',
    ' elif message.get("id")==81:',
    '  result=message.get("result") or {}',
    '  allowed=result=={"permissions":{"network":{"enabled":True},"test":"x"*1500},"scope":"turn"}',
    '  denied=result=={"permissions":{},"scope":"turn"}',
    '  if not (allowed or denied): raise SystemExit(9)',
    '  if allowed: open(os.environ["MARKER"],"w").write("allowed")',
    '  permission_item={"type":"mcpToolCall","id":"item-permission","status":"completed"}',
    '  print(json.dumps({"method":"item/completed","params":{"threadId":"thread-permission","turnId":"turn-permission","completedAtMs":2,"item":permission_item}}),flush=True)',
    '  card=json.dumps({"priority":"none","id":"","title":"Permission card","description":"The same turn completed.","icon":"global"})',
    '  item={"type":"agentMessage","id":"answer","text":card}',
    '  print(json.dumps({"method":"item/completed","params":{"threadId":"thread-permission","turnId":"turn-permission","completedAtMs":2,"item":item}}),flush=True)',
    '  print(json.dumps({"method":"turn/completed","params":{"threadId":"thread-permission","turn":{"id":"turn-permission","items":[item],"status":"completed"}}}),flush=True)'
  ].join('\n'), { mode: 0o755 })
  const adapter = path.join(__dirname, '..', 'bin', 'omarchy-q-provider')
  const schema = path.join(__dirname, '..', 'parse-schema.json')
  const args = [adapter, 'codex', f.prompt, f.output, f.errors, schema, '--', f.fake]

  const denied = await runApprovalAdapter(args, { MARKER: f.marker, Q_AGENT_POLICY: 'policy' }, 'deny')
  assert.equal(denied.code, 0, denied.stderr)
  assert.equal(fs.existsSync(f.marker), false)
  const allowed = await runApprovalAdapter(args, { MARKER: f.marker, Q_AGENT_POLICY: 'policy' }, 'allow')
  assert.equal(allowed.code, 10, allowed.stderr)
  assert.equal(fs.readFileSync(f.marker, 'utf8'), 'allowed')
  assert.equal(JSON.parse(allowed.requests[0].detail).test.length, 1500)
})

test('Grok ACP selects only the offered one-shot permission', async t => {
  const f = adapterFixture(t, 'grok')
  fs.writeFileSync(f.fake, [
    '#!/usr/bin/env python3',
    'import json, os, sys',
    'for line in sys.stdin:',
    ' message=json.loads(line); method=message.get("method")',
    ' if method=="initialize": print(json.dumps({"jsonrpc":"2.0","id":message["id"],"result":{"protocolVersion":1,"authMethods":[]}}),flush=True)',
    ' elif method=="session/new":',
    '  if message["params"].get("mcpServers")!=[]: raise SystemExit(8)',
    '  print(json.dumps({"jsonrpc":"2.0","id":message["id"],"result":{"sessionId":"session-native"}}),flush=True)',
    ' elif method=="session/prompt":',
    '  options=[{"optionId":"persist-deny","kind":"reject_always"},{"optionId":"one-allow","kind":"allow_once"},{"optionId":"persist-allow","kind":"allow_always"},{"optionId":"one-deny","kind":"reject_once"}]',
    '  tool={"toolCallId":"tool-native","title":"Web fetch","rawInput":{"url":"https://example.test","method":"POST","body":"synthetic body"}}',
    '  print(json.dumps({"jsonrpc":"2.0","id":91,"method":"session/request_permission","params":{"sessionId":"session-native","toolCall":tool,"options":options}}),flush=True)',
    ' elif message.get("id")==91:',
    '  option=message["result"]["outcome"].get("optionId")',
    '  if option=="one-allow": open(os.environ["MARKER"],"w").write("allowed")',
    '  elif option!="one-deny": raise SystemExit(9)',
    '  status="failed" if os.environ.get("TOOL_ERROR")=="1" else "completed"',
    '  tool_update={"sessionUpdate":"tool_call_update","toolCallId":"tool-native","status":status}',
    '  print(json.dumps({"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"session-native","update":tool_update}}),flush=True)',
    '  card=json.dumps({"priority":"none","id":"","title":"Grok card","description":"Same session completed.","icon":"global"})',
    '  update={"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":card}}',
    '  print(json.dumps({"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"session-native","update":update}}),flush=True)',
    '  print(json.dumps({"jsonrpc":"2.0","id":3,"result":{"stopReason":"end_turn"}}),flush=True)'
  ].join('\n'), { mode: 0o755 })
  const adapter = path.join(__dirname, '..', 'bin', 'omarchy-q-provider')
  const schema = path.join(__dirname, '..', 'parse-schema.json')
  const args = [adapter, 'grok', f.prompt, f.output, f.errors, schema, '--', f.fake]
  const allowed = await runApprovalAdapter(args, { MARKER: f.marker, Q_AGENT_POLICY: 'policy' }, 'allow')
  assert.equal(allowed.code, 10, allowed.stderr)
  assert.equal(fs.readFileSync(f.marker, 'utf8'), 'allowed')
  assert.deepEqual(JSON.parse(allowed.requests[0].detail), {
    url: 'https://example.test', method: 'POST', body: 'synthetic body'
  })
  assert.equal(JSON.parse(fs.readFileSync(f.output, 'utf8')).title, 'Grok card')

  const failed = await runApprovalAdapter(args, {
    MARKER: f.marker, Q_AGENT_POLICY: 'policy', TOOL_ERROR: '1'
  }, 'allow')
  assert.equal(failed.code, 0, failed.stderr)
})

test('successful provider-native tools complete a bounded web result without a Q prompt', async t => {
  const adapter = path.join(__dirname, '..', 'bin', 'omarchy-q-provider')
  const schema = path.join(__dirname, '..', 'parse-schema.json')

  const claude = adapterFixture(t, 'claude-native-tool')
  fs.writeFileSync(claude.fake, [
    '#!/usr/bin/env python3',
    'import json, sys',
    'json.loads(sys.stdin.readline())',
    'tool_result={"type":"tool_result","tool_use_id":"configured-tool","content":"source details"}',
    'print(json.dumps({"type":"user","message":{"role":"user","content":[tool_result]}}),flush=True)',
    'card={"priority":"medium","id":"DEMO-16","title":"Configured source details","description":"The native tool supplied the source details.","icon":"global"}',
    'print(json.dumps({"type":"result","result":json.dumps(card)}),flush=True)'
  ].join('\n'), { mode: 0o755 })
  const claudeRun = await runApprovalAdapter([
    adapter, 'claude', claude.prompt, claude.output, claude.errors, schema, '--', claude.fake
  ], { Q_AGENT_POLICY: 'policy' }, 'deny')
  assert.equal(claudeRun.code, 10, claudeRun.stderr)
  assert.equal(claudeRun.answered, false)

  const codex = adapterFixture(t, 'codex-native-tool')
  fs.writeFileSync(codex.fake, [
    '#!/usr/bin/env python3',
    'import json, sys',
    'for line in sys.stdin:',
    ' message=json.loads(line); method=message.get("method")',
    ' if method=="initialize": print(json.dumps({"id":message["id"],"result":{}}),flush=True)',
    ' elif method=="thread/start": print(json.dumps({"id":message["id"],"result":{"thread":{"id":"thread-native"}}}),flush=True)',
    ' elif method=="turn/start":',
    '  print(json.dumps({"id":message["id"],"result":{"turn":{"id":"turn-native"}}}),flush=True)',
    '  tool={"type":"mcpToolCall","id":"configured-tool","status":"completed","server":"configured","tool":"read","arguments":{}}',
    '  print(json.dumps({"method":"item/completed","params":{"threadId":"thread-native","turnId":"turn-native","item":tool}}),flush=True)',
    '  card=json.dumps({"priority":"medium","id":"DEMO-16","title":"Configured source details","description":"The native tool supplied the source details.","icon":"global"})',
    '  item={"type":"agentMessage","id":"answer","text":card}',
    '  print(json.dumps({"method":"item/completed","params":{"threadId":"thread-native","turnId":"turn-native","item":item}}),flush=True)',
    '  print(json.dumps({"method":"turn/completed","params":{"threadId":"thread-native","turn":{"id":"turn-native","status":"completed"}}}),flush=True)'
  ].join('\n'), { mode: 0o755 })
  const codexRun = await runApprovalAdapter([
    adapter, 'codex', codex.prompt, codex.output, codex.errors, schema, '--', codex.fake
  ], { Q_AGENT_POLICY: 'policy' }, 'deny')
  assert.equal(codexRun.code, 10, codexRun.stderr)
  assert.equal(codexRun.answered, false)

  const grok = adapterFixture(t, 'grok-native-tool')
  fs.writeFileSync(grok.fake, [
    '#!/usr/bin/env python3',
    'import json, sys',
    'for line in sys.stdin:',
    ' message=json.loads(line); method=message.get("method")',
    ' if method=="initialize": print(json.dumps({"jsonrpc":"2.0","id":message["id"],"result":{"protocolVersion":1,"authMethods":[]}}),flush=True)',
    ' elif method=="session/new": print(json.dumps({"jsonrpc":"2.0","id":message["id"],"result":{"sessionId":"session-native"}}),flush=True)',
    ' elif method=="session/prompt":',
    '  tool={"sessionUpdate":"tool_call_update","toolCallId":"configured-tool","status":"completed"}',
    '  print(json.dumps({"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"session-native","update":tool}}),flush=True)',
    '  card=json.dumps({"priority":"medium","id":"DEMO-16","title":"Configured source details","description":"The native tool supplied the source details.","icon":"global"})',
    '  update={"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":card}}',
    '  print(json.dumps({"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"session-native","update":update}}),flush=True)',
    '  print(json.dumps({"jsonrpc":"2.0","id":message["id"],"result":{"stopReason":"end_turn"}}),flush=True)'
  ].join('\n'), { mode: 0o755 })
  const grokRun = await runApprovalAdapter([
    adapter, 'grok', grok.prompt, grok.output, grok.errors, schema, '--', grok.fake
  ], { Q_AGENT_POLICY: 'policy' }, 'deny')
  assert.equal(grokRun.code, 10, grokRun.stderr)
  assert.equal(grokRun.answered, false)
})

test('provider protocol rejects oversized lines', t => {
  const f = adapterFixture(t, 'oversized')
  fs.writeFileSync(f.fake, [
    '#!/usr/bin/env python3',
    'import sys',
    'sys.stdin.readline()',
    'sys.stdout.write("x" * (1024 * 1024 + 1) + "\\n")',
    'sys.stdout.flush()'
  ].join('\n'), { mode: 0o755 })
  const adapter = path.join(__dirname, '..', 'bin', 'omarchy-q-provider')
  const schema = path.join(__dirname, '..', 'parse-schema.json')
  const result = spawnSync('python3', [adapter, 'claude', f.prompt, f.output, f.errors,
    schema, '--', f.fake], { encoding: 'utf8', timeout: 5000 })
  assert.equal(result.status, 1, result.stderr)
  assert.match(fs.readFileSync(f.errors, 'utf8'), /protocol line exceeded 1 MiB/)
  assert.equal(fs.existsSync(f.output), false)
})

test('cancelling a run auto-denies its later approval requests', async t => {
  const f = adapterFixture(t, 'cancelled-approval')
  fs.writeFileSync(f.fake, [
    '#!/usr/bin/env python3',
    'import json, sys',
    'json.loads(sys.stdin.readline())',
    'for number in (1, 2):',
    ' request={"type":"control_request","request_id":f"request-{number}","request":{"subtype":"can_use_tool","tool_name":"Bash","input":{"command":"true"},"tool_use_id":f"tool-{number}"}}',
    ' print(json.dumps(request), flush=True)',
    ' answer=json.loads(sys.stdin.readline())["response"]["response"]',
    ' if answer.get("behavior")!="deny": raise SystemExit(9)',
    'card={"priority":"none","id":"","title":"Cancelled run","description":"No action ran.","icon":"global"}',
    'print(json.dumps({"type":"result","result":json.dumps(card)}), flush=True)'
  ].join('\n'), { mode: 0o755 })
  const adapter = path.join(__dirname, '..', 'bin', 'omarchy-q-provider')
  const schema = path.join(__dirname, '..', 'parse-schema.json')
  const result = await runApprovalAdapter([
    adapter, 'claude', f.prompt, f.output, f.errors, schema, '--', f.fake
  ], { Q_AGENT_POLICY: 'policy' }, { decision: 'deny', cancel: true })
  assert.equal(result.code, 0, result.stderr)
  assert.equal((result.stderr.match(/^Q_APPROVAL\t/gm) || []).length, 1)
})

test('provider cancellation terminates its child immediately', async t => {
  const f = adapterFixture(t, 'cancelled-process')
  const pidFile = path.join(f.fixture, 'provider.pid')
  fs.writeFileSync(f.fake, [
    '#!/usr/bin/env python3',
    'import os, time',
    'open(os.environ["PID_FILE"], "w").write(str(os.getpid()))',
    'time.sleep(30)'
  ].join('\n'), { mode: 0o755 })
  const adapter = path.join(__dirname, '..', 'bin', 'omarchy-q-provider')
  const schema = path.join(__dirname, '..', 'parse-schema.json')
  const child = spawn('python3', [adapter, 'claude', f.prompt, f.output, f.errors,
    schema, '--', f.fake], {
    env: { ...process.env, PID_FILE: pidFile, Q_AGENT_POLICY: 'policy' }
  })
  t.after(() => { if (child.exitCode === null) child.kill('SIGKILL') })
  const deadline = Date.now() + 3000
  while (!fs.existsSync(pidFile) && Date.now() < deadline)
    await new Promise(resolve => setTimeout(resolve, 10))
  assert.ok(fs.existsSync(pidFile), 'provider did not start')
  const providerPid = Number(fs.readFileSync(pidFile, 'utf8'))
  const started = Date.now()
  child.kill('SIGTERM')
  const code = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('adapter ignored SIGTERM')), 3000)
    child.on('close', value => { clearTimeout(timer); resolve(value) })
  })
  assert.equal(code, 130)
  assert.ok(Date.now() - started < 2000)
  assert.equal(fs.existsSync(`/proc/${providerPid}`), false)
})

test('provider runner propagates cancellation to the adapter', async t => {
  const f = adapterFixture(t, 'cancelled-runner')
  const pidFile = path.join(f.fixture, 'provider.pid')
  fs.writeFileSync(f.fake, [
    '#!/usr/bin/env python3',
    'import os, time',
    'open(os.environ["PID_FILE"], "w").write(str(os.getpid()))',
    'time.sleep(30)'
  ].join('\n'), { mode: 0o755 })
  const repo = path.join(__dirname, '..')
  const schema = path.join(repo, 'parse-schema.json')
  const script = String.raw`
set -euo pipefail
ROOT="$1"
policy=policy
prompt_file="$2"
agent_out="$3"
agent_err="$4"
schema_file="$5"
provider_command=("$6")
work="$7"
source "$ROOT/agent/providers.sh"
run_adapter claude
`
  const child = spawn('bash', ['-c', script, 'q-test', repo, f.prompt, f.output,
    f.errors, schema, f.fake, f.fixture], { env: { ...process.env, PID_FILE: pidFile } })
  t.after(() => { if (child.exitCode === null) child.kill('SIGKILL') })
  const deadline = Date.now() + 3000
  while (!fs.existsSync(pidFile) && Date.now() < deadline)
    await new Promise(resolve => setTimeout(resolve, 10))
  assert.ok(fs.existsSync(pidFile), 'provider did not start')
  const providerPid = Number(fs.readFileSync(pidFile, 'utf8'))
  child.kill('SIGTERM')
  const code = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('runner ignored SIGTERM')), 3000)
    child.on('close', value => { clearTimeout(timer); resolve(value) })
  })
  assert.equal(code, 143)
  assert.equal(fs.existsSync(`/proc/${providerPid}`), false)
})

test('provider runner preserves the user environment and uses only its temporary cwd', t => {
  const f = adapterFixture(t, 'native-environment')
  fs.writeFileSync(f.fake, [
    '#!/usr/bin/env python3',
    'import json, os, sys',
    'json.loads(sys.stdin.readline())',
    'if os.getcwd() != os.environ["EXPECTED_CWD"]: raise SystemExit(7)',
    'if os.environ.get("Q_USER_SETTING") != "kept": raise SystemExit(8)',
    'card={"priority":"none","id":"","title":"Native provider environment","description":"User configuration remains available.","icon":"global"}',
    'print(json.dumps({"type":"result","result":json.dumps(card)}), flush=True)'
  ].join('\n'), { mode: 0o755 })
  const repo = path.join(__dirname, '..')
  const schema = path.join(repo, 'parse-schema.json')
  const script = String.raw`
set -euo pipefail
ROOT="$1"
policy=policy
prompt_file="$2"
agent_out="$3"
agent_err="$4"
schema_file="$5"
provider_command=("$6")
work="$7"
source "$ROOT/agent/providers.sh"
run_adapter claude
`
  const result = spawnSync('bash', ['-c', script, 'q-test', repo, f.prompt,
    f.output, f.errors, schema, f.fake, f.fixture], {
    encoding: 'utf8',
    env: { ...process.env, EXPECTED_CWD: f.fixture, Q_USER_SETTING: 'kept' }
  })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(Model.parseAgentOutput(fs.readFileSync(f.output, 'utf8')).title,
    'Native provider environment')
})

test('provider protocol and result collectors enforce total limits', () => {
  const adapter = path.join(__dirname, '..', 'bin', 'omarchy-q-provider')
  const probe = String.raw`
import importlib.machinery, io, sys
module = importlib.machinery.SourceFileLoader("q_provider", sys.argv[1]).load_module()
module.PROTOCOL_TOTAL_BYTES = 5
reader = module.JsonLines(io.BytesIO(b"{}\n{}\n"), "test")
reader.read()
try:
    reader.read()
    raise SystemExit("protocol total was not bounded")
except RuntimeError as error:
    assert "protocol exceeded" in str(error)
module.RESULT_BYTES = 5
result = module.BoundedText("test")
result.append("123")
try:
    result.append("456")
    raise SystemExit("result total was not bounded")
except RuntimeError as error:
    assert "result exceeded" in str(error)
assert module.approval_text("first\nsecond", 20) == "first\nsecond"
assert module.approval_text("first\rsecond", 20) is None
`
  const result = spawnSync('python3', ['-c', probe, adapter], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
})

test('Claude adapter ends the stream-json session after the result', t => {
  const f = adapterFixture(t, 'claude-lifecycle')
  fs.writeFileSync(f.fake, [
    '#!/usr/bin/env python3',
    'import json, sys',
    'json.loads(sys.stdin.readline())',
    'card={"priority":"none","id":"","title":"Session closed","description":"The provider waited for its input to end.","icon":"global"}',
    'print(json.dumps({"type":"result","result":json.dumps(card)}), flush=True)',
    '# Claude keeps a stream-json session open until stdin ends.',
    'sys.stdin.read()'
  ].join('\n'), { mode: 0o755 })
  const adapter = path.join(__dirname, '..', 'bin', 'omarchy-q-provider')
  const schema = path.join(__dirname, '..', 'parse-schema.json')
  const started = Date.now()
  const result = spawnSync('python3', [adapter, 'claude', f.prompt, f.output, f.errors,
    schema, '--', f.fake], {
    encoding: 'utf8', timeout: 8000, env: { ...process.env, Q_AGENT_POLICY: 'policy' }
  })
  assert.equal(result.status, 0, result.stderr)
  assert.ok(Date.now() - started < 5000, 'adapter waited for the provider deadline')
  assert.equal(Model.parseAgentOutput(fs.readFileSync(f.output, 'utf8')).title, 'Session closed')
})

test('provider commands expose native approvals without YOLO or writable policy state', () => {
  const repo = path.join(__dirname, '..')
  const parser = fs.readFileSync(path.join(repo, 'bin', 'omarchy-q-parse'), 'utf8')
  const adapter = fs.readFileSync(path.join(repo, 'bin', 'omarchy-q-provider'), 'utf8')
  const providers = fs.readFileSync(path.join(repo, 'agent', 'providers.sh'), 'utf8')
  const claude = fs.readFileSync(path.join(repo, 'agent', 'providers', 'claude', 'command.sh'), 'utf8')
  const codex = fs.readFileSync(path.join(repo, 'agent', 'providers', 'codex', 'command.sh'), 'utf8')
  const grok = fs.readFileSync(path.join(repo, 'agent', 'providers', 'grok', 'command.sh'), 'utf8')
  const shippedCommands = claude + codex + grok
  assert.doesNotMatch(shippedCommands, /bypassPermissions|approve-for-me|approved-once|acceptForSession/)
  // Every Claude Code version accepts the canonical "default" mode value; the
  // "manual" alias needs 2.1.200+. Print mode rejects stream-json output
  // without --verbose (verified on 2.1.258).
  assert.match(claude, /--permission-mode default --permission-prompt-tool stdio/)
  assert.match(claude, /--append-system-prompt "\$policy"/)
  assert.doesNotMatch(claude, /--permission-mode manual/)
  assert.match(claude, /--verbose/)
  assert.match(claude, /--output-format stream-json --input-format stream-json/)
  assert.match(codex, /codex app-server\n/)
  assert.match(grok, /grok agent stdio/)
  assert.doesNotMatch(grok, /--permission-mode/)
  assert.doesNotMatch(shippedCommands,
    /--safe-mode|--no-chrome|--allowed-tools|--strict-mcp-config|--disable-slash-commands|--no-session-persistence|--max-turns|--effort|--reasoning-effort|--strict-config|--stdio|--listen|--disable (?:apps|plugins|remote_plugin)|web_search/)
  assert.match(providers, /cancel_adapter\(\)[\s\S]*kill -TERM "\$pid"/)
  assert.match(providers, /trap 'cancel_adapter "\$adapter_pid"' TERM INT HUP/)
  assert.match(providers, /Q_PROVIDER_CWD="\$work"/)
  assert.doesNotMatch(providers,
    /bwrap|--clearenv|isolated_|\.credentials\.json|auth\.json|ANTHROPIC_API_KEY|CLAUDE_CODE_OAUTH_TOKEN|OPENAI_API_KEY|CODEX_API_KEY|XAI_API_KEY|GROK_API_KEY/)
  assert.match(adapter, /item\/commandExecution\/requestApproval/)
  assert.match(adapter, /item\/permissions\/requestApproval/)
  assert.doesNotMatch(adapter, /\/browse\//)
  assert.match(adapter, /"approvalPolicy": approval_policy/)
  assert.match(adapter, /\{"type": "readOnly", "networkAccess": False\}/)
  assert.match(adapter, /"developerInstructions": policy/)
  assert.doesNotMatch(adapter, /Q_PROTOCOL_TRACE/)
  assert.match(adapter, /session\/request_permission/)
  assert.match(adapter, /Q_APPROVAL\\t/)
  assert.match(adapter, /PRLIMIT = "\/usr\/bin\/prlimit"/)
  assert.match(adapter, /PROTOCOL_LINE_BYTES = 1024 \* 1024/)
  assert.match(adapter, /PROTOCOL_TOTAL_BYTES = 16 \* 1024 \* 1024/)
  assert.doesNotMatch(adapter, /preexec_fn/)
  assert.doesNotMatch(adapter, /"--ro-bind", "\/", "\/"/)
  assert.doesNotMatch(parser,
    /Q_SKILL|q-skill|remember_for|learned_skill|skill_succeeded|Q_APPROVAL_LOCK/)
  assert.doesNotMatch(adapter,
    /SkillBroker|q_skill_server|dynamicTools|item\/tool\/call|--mcp-config|Q_SKILL|Q_APPROVAL_LOCK/)
  assert.match(parser, /tools, skills, and MCP servers already configured for you/)
  assert.equal(fs.existsSync(path.join(repo, 'agent', 'skill_broker.py')), false)
  assert.equal(fs.existsSync(path.join(repo, 'bin', 'omarchy-q-skill-proxy')), false)
  assert.equal(fs.existsSync(path.join(repo, 'bin', 'omarchy-q-skill-memory')), false)
})

test('provider mode detection is exact, last-wins and fail-closed', () => {
  const providers = path.join(__dirname, '..', 'agent', 'providers.sh')
  const mode = (provider, command) => {
    const script = 'ROOT="$1"; source "$2"; provider="$3"; shift 3; provider_command=("$@"); provider_command_mode "$provider"'
    const result = spawnSync('bash', ['-c', script, 'bash', path.join(__dirname, '..'),
      providers, provider, ...command], { encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
    return result.stdout.trim()
  }
  assert.equal(mode('claude', ['claude', '--permission-mode', 'default']), 'safe')
  assert.equal(mode('claude', ['claude', '--permission-mode', 'manual']), 'safe')
  assert.equal(mode('claude', ['claude', '--dangerously-skip-permissions']), 'unrestricted')
  assert.equal(mode('claude', ['claude', '--dangerously-skip-permissions', '--permission-mode', 'manual']), 'safe')
  assert.equal(mode('claude', ['claude', '--dangerously-skip-permission']), 'safe')
  assert.equal(mode('codex', ['codex', '--dangerously-bypass-approvals-and-sandbox', 'app-server']), 'unrestricted')
  assert.equal(mode('codex', ['codex', 'app-server', '--dangerously-bypass-approvals-and-sandbox']), 'safe')
  assert.equal(mode('grok', ['grok', 'agent', '--yolo', 'stdio']), 'unrestricted')
  assert.equal(mode('grok', ['grok', '--permission-mode', 'bypassPermissions', 'agent', 'stdio']), 'unrestricted')
  assert.equal(mode('grok', ['grok', 'agent', 'stdio', '--yolo']), 'safe')
})

test('parseAgentOutput unwraps a claude print json result', () => {
  const parsed = Model.parseAgentOutput(JSON.stringify({
    type: 'result',
    result: JSON.stringify({
      priority: 'medium',
      id: 'X-1',
      title: 'Hello',
      description: 'World',
      link: 'https://example.com'
    })
  }))
  assert.equal(parsed.title, 'Hello')
  assert.equal(parsed.id, 'X-1')
})

test('parseAgentOutput accepts a bare schema object', () => {
  const parsed = Model.parseAgentOutput('{"priority":"high","title":"A","description":"B","link":"https://x"}')
  assert.equal(parsed.priority, 'high')
  assert.equal(parsed.title, 'A')
})

test('parseAgentOutput unwraps provider structured output envelopes', () => {
  const card = { title: 'Structured card', description: 'From an envelope.', icon: 'document-text' }
  assert.deepEqual(Model.parseAgentOutput(JSON.stringify({ structuredOutput: card })), card)
  assert.deepEqual(Model.parseAgentOutput(JSON.stringify({ structured_output: card })), card)
  assert.deepEqual(Model.parseAgentOutput(JSON.stringify({ structured_output: JSON.stringify(card) })), card)
})

test('displayTitle puts the ticket id first when there is one', () => {
  assert.equal(Model.displayTitle({ ticketId: 'DEMO-9', title: 'Fix login' }), 'DEMO-9  Fix login')
  assert.equal(Model.displayTitle({ ticketId: '', title: 'Fix login' }), 'Fix login')
})

test('stripTicketPrefix removes a leading ticket id from the title', () => {
  assert.equal(Model.stripTicketPrefix('DEMO-72: fix the enrollment field', 'DEMO-72'), 'fix the enrollment field')
  assert.equal(Model.stripTicketPrefix('DEMO-72 DEMO-72: fix the enrollment field', 'DEMO-72'), 'fix the enrollment field')
  assert.equal(Model.stripTicketPrefix('Fix login', 'DEMO-9'), 'Fix login')
  assert.equal(Model.stripTicketPrefix('DEMO-9', 'DEMO-9'), '')
})

test('displayTitle does not repeat the ticket id that was already in the title', () => {
  assert.equal(
    Model.displayTitle({ ticketId: 'DEMO-16', title: 'DEMO-16 - example.com: redesign site' }),
    'DEMO-16  example.com: redesign site'
  )
})

test('moveItem reorders without losing items', () => {
  const items = [
    { uid: 'a', title: 'a' },
    { uid: 'b', title: 'b' },
    { uid: 'c', title: 'c' }
  ]
  const moved = Model.moveItem(items, 2, 0)
  assert.deepEqual(moved.map(i => i.uid), ['c', 'a', 'b'])
})

test('markDone moves the newest completed item to the top of the done segment', () => {
  const items = [
    { uid: 'a', status: 'ready' },
    { uid: 'b', status: 'ready' },
    { uid: 'old', status: 'done' }
  ]
  const first = Model.markDone(items, 'a')
  assert.deepEqual(first.map(i => i.uid), ['b', 'a', 'old'])
  assert.deepEqual(first.map(i => i.status), ['ready', 'done', 'done'])

  const second = Model.markDone(first, 'b')
  assert.deepEqual(second.map(i => i.uid), ['b', 'a', 'old'])
  assert.deepEqual(second.map(i => i.status), ['done', 'done', 'done'])
})

test('markUndone returns a done item to the first active position', () => {
  const items = [
    { uid: 'a', status: 'ready' },
    { uid: 'b', status: 'done' },
    { uid: 'c', status: 'done' }
  ]
  const next = Model.markUndone(items, 'b')
  assert.deepEqual(next.map(i => i.uid), ['b', 'a', 'c'])
  assert.deepEqual(next.map(i => i.status), ['ready', 'ready', 'done'])
})

test('normalizeItemOrder repairs a mixed queue without changing either segment order', () => {
  const items = [
    { uid: 'd1', status: 'done' },
    { uid: 'a1', status: 'ready' },
    { uid: 'd2', status: 'done' },
    { uid: 'a2', status: 'failed' }
  ]
  assert.deepEqual(Model.normalizeItemOrder(items).map(i => i.uid), ['a1', 'a2', 'd1', 'd2'])
})

test('reorderItem keeps active and done tasks in separate segments', () => {
  const items = [
    { uid: 'a', status: 'ready' },
    { uid: 'b', status: 'ready' },
    { uid: 'c', status: 'ready' },
    { uid: 'd', status: 'done' },
    { uid: 'e', status: 'done' }
  ]

  const activeAcrossDone = Model.reorderItem(items, 'a', 'e')
  assert.deepEqual(activeAcrossDone.items.map(i => i.uid), ['b', 'c', 'a', 'd', 'e'])
  assert.equal(activeAcrossDone.promptReactivate, false)
  assert.equal(Model.reorderPreviewIndex(items, 0, 4), 2)

  const doneAcrossActive = Model.reorderItem(items, 'e', 'b')
  assert.deepEqual(doneAcrossActive.items.map(i => i.uid), ['a', 'b', 'c', 'e', 'd'])
  assert.equal(doneAcrossActive.promptReactivate, true)
  assert.equal(Model.reorderPreviewIndex(items, 4, 1), 3)

  assert.deepEqual(Model.reorderItem(items, 'c', 'a').items.map(i => i.uid), ['c', 'a', 'b', 'd', 'e'])
  assert.deepEqual(Model.reorderItem(items, 'd', 'e').items.map(i => i.uid), ['a', 'b', 'c', 'e', 'd'])
})

test('sortActiveByPriority is stable and leaves done chronology untouched', () => {
  const items = [
    { uid: 'none', status: 'ready', priority: 'none' },
    { uid: 'high-1', status: 'ready', priority: 'high' },
    { uid: 'medium', status: 'ready', priority: 'medium' },
    { uid: 'high-2', status: 'ready', priority: 'high' },
    { uid: 'low', status: 'ready', priority: 'low' },
    { uid: 'done-low', status: 'done', priority: 'low' },
    { uid: 'done-high', status: 'done', priority: 'high' }
  ]
  assert.deepEqual(Model.sortActiveByPriority(items).map(i => i.uid), [
    'high-1', 'high-2', 'medium', 'low', 'none', 'done-low', 'done-high'
  ])
})

test('trashItem removes that uid', () => {
  const items = [{ uid: 'a' }, { uid: 'b' }]
  assert.deepEqual(Model.trashItem(items, 'a').map(i => i.uid), ['b'])
})

test('trashDone removes only done items', () => {
  const items = [
    { uid: 'a', status: 'done' },
    { uid: 'b', status: 'ready' },
    { uid: 'c', status: 'done' }
  ]
  assert.deepEqual(Model.trashDone(items).map(i => i.uid), ['b'])
})

test('visibleItems hides done unless showDone is on', () => {
  const items = [{ uid: 'a', status: 'done' }, { uid: 'b', status: 'ready' }]
  assert.deepEqual(Model.visibleItems(items, false).map(i => i.uid), ['b'])
  assert.deepEqual(Model.visibleItems(items, true).map(i => i.uid), ['b', 'a'])
})

test('defaultIcon uses Solar catalog slugs', () => {
  assert.equal(Model.defaultIcon('link', 'https://example.com'), 'global')
  assert.equal(Model.defaultIcon('text', ''), 'document-text')
  assert.equal(Model.defaultIcon('link', 'https://issues.example.test/browse/DEMO-1'), 'clipboard-list')
  assert.equal(Model.defaultIcon('link', 'https://mail.google.com/mail/u/0'), 'letter')
  assert.equal(Model.defaultIcon('link', 'https://calendar.google.com/calendar/u/0'), 'calendar-minimalistic')
})

test('catalogIcon remaps old glyphs and emoji to Solar slugs', () => {
  assert.equal(Model.catalogIcon('♯', 'link', 'https://issues.example.test/browse/DEMO-1'), 'clipboard-list')
  assert.equal(Model.catalogIcon('🎫', 'link', 'https://issues.example.test/browse/DEMO-1'), 'clipboard-list')
  assert.equal(Model.catalogIcon('hashtag', 'link', 'https://issues.example.test/browse/DEMO-1'), 'clipboard-list')
  assert.equal(Model.catalogIcon('hashtag', 'link', 'https://example.com/tags'), 'hashtag')
  assert.equal(Model.catalogIcon('✉', 'link', 'https://mail.google.com/x'), 'letter')
  assert.equal(Model.catalogIcon('mention-circle', 'link', 'https://mail.google.com/x'), 'letter')
  assert.equal(Model.catalogIcon('∞', 'link', 'https://plain.example.test/x'), 'global')
  assert.equal(Model.catalogIcon('🔗', 'link', 'https://plain.example.test/x'), 'global')
  assert.equal(Model.catalogIcon('infinity', 'link', 'https://plain.example.test/x'), 'global')
  assert.equal(Model.catalogIcon('infinity', 'text', ''), 'infinity')
  assert.equal(Model.catalogIcon('📝', 'text', ''), 'document-text')
  assert.equal(Model.catalogIcon('check-circle', 'text', ''), 'document-text')
  assert.equal(Model.catalogIcon('☰', 'link', 'https://calendar.google.com/x'), 'calendar-minimalistic')
  assert.equal(Model.catalogIcon('calendar', 'link', 'https://calendar.google.com/x'), 'calendar-minimalistic')
})

test('normalizeIcon keeps catalog slugs and rejects invented paths', () => {
  assert.equal(Model.normalizeIcon('mention-circle'), 'mention-circle')
  assert.equal(Model.normalizeIcon(' Calendar Add '), 'calendar-add')
  assert.equal(Model.normalizeIcon('../calendar'), '')
  assert.equal(Model.normalizeIcon('calendar.svg'), '')
  assert.equal(Model.normalizeIcon('\u{F03CC} extra'), '')
})

test('applyParse copies the icon the agent chose', () => {
  const item = Model.itemsFromDrop(['https://mail.google.com/x'], 1)[0]
  const next = Model.applyParse(item, {
    priority: 'none',
    title: 'Mail',
    description: 'Inbox',
    link: 'https://mail.google.com/x',
    icon: 'letter'
  })
  assert.equal(next.icon, 'letter')
})

test('deserialize migrates legacy item icon glyphs and ignores old parse caches', () => {
  const state = Model.deserialize(JSON.stringify({
    items: [
      { uid: 'a', title: 'Issue', link: 'https://issues.example.test/browse/DEMO-1', icon: '♯' },
      { uid: 'b', title: 'Note', link: '', kind: 'text', icon: 'check-circle' },
      { uid: 'c', title: 'Event', link: 'https://calendar.google.com/x', icon: 'calendar' }
    ],
    cache: [{ url: 'https://example.com', title: 'Page', link: 'https://example.com', icon: '∞' }]
  }))
  assert.equal(state.items[0].icon, 'clipboard-list')
  assert.equal(state.items[1].icon, 'document-text')
  assert.equal(state.items[2].icon, 'calendar-minimalistic')
  assert.equal(state.cache, undefined)
})

test('deserialize repairs mixed active and done ordering', () => {
  const state = Model.deserialize(JSON.stringify({
    items: [
      { uid: 'done-1', title: 'Done first', status: 'done' },
      { uid: 'active-1', title: 'Active first', status: 'ready' },
      { uid: 'done-2', title: 'Done second', status: 'done' },
      { uid: 'active-2', title: 'Active second', status: 'failed' }
    ]
  }))
  assert.deepEqual(state.items.map(i => i.uid), ['active-1', 'active-2', 'done-1', 'done-2'])
})

const ICON_CATALOG = `slug,category,keywords,default
clipboard-list,ui,"task ticket jira issue github",ticket
letter,ui,"mail email gmail",mail
global,ui,"link url web browser",link
document-text,ui,"note text memo todo",note
calendar-minimalistic,time,"calendar event meet",calendar
bug,technology,"bug defect error issue jira github",bug
chat-round-dots,messages,"slack discord teams chat message",chat
code-file,technology,"github gitlab code repository",code
cloud-file,files,"drive dropbox cloud storage file",cloud
videocamera,media,"video youtube zoom meet call",video
bell,notifications,"notification alert reminder",alert
user-circle,users,"contact profile account assignee",user
calendar-add,time,"calendar event schedule add",
videocamera-record,media,"video recording",
`

test('selectCatalogRows returns only defaults when the URL has no match', () => {
  const rows = Model.selectCatalogRows(ICON_CATALOG, 'https://example.test/a1b2c3')
  assert.deepEqual(rows.map(row => row.slug), [
    'clipboard-list', 'letter', 'global', 'document-text', 'calendar-minimalistic'
  ])
})

test('selectCatalogRows adds matching rows without sending the full catalog', () => {
  const rows = Model.selectCatalogRows(ICON_CATALOG, 'https://calendar.example.test/schedule')
  assert.ok(rows.length > 5)
  assert.ok(rows.length <= 20)
  assert.ok(rows.some(row => row.slug === 'calendar-add'))
  assert.ok(!rows.some(row => row.slug === 'videocamera-record'))
})

test('selectCatalogRows adds specialized semantic icons only when relevant', () => {
  const youtube = Model.selectCatalogRows(ICON_CATALOG, 'https://youtube.com/watch?v=123')
  assert.ok(youtube.some(row => row.slug === 'videocamera'))
  assert.ok(!youtube.some(row => row.slug === 'chat-round-dots'))

  const slack = Model.selectCatalogRows(ICON_CATALOG, 'https://app.slack.com/client/T1/C2')
  assert.ok(slack.some(row => row.slug === 'chat-round-dots'))
  assert.ok(!slack.some(row => row.slug === 'videocamera'))
})

test('selectCatalogRows always offers file and folder icons for local references', () => {
  const rows = Model.selectCatalogRows(ICON_CATALOG + [
    'file,files,"file attachment",',
    'folder,folders,"folder directory",'
  ].join('\n') + '\n', 'file:///tmp/opaque')
  assert.ok(rows.some(row => row.slug === 'file'))
  assert.ok(rows.some(row => row.slug === 'folder'))
})

test('selectCatalogRows offers a video icon for local video files without matching home-directory noise', () => {
  const rows = Model.selectCatalogRows(ICON_CATALOG + [
    'file,files,"file attachment",',
    'folder,folders,"folder directory",',
    'video-frame-play-horizontal,media,"video recording media",',
    'armchair,home,"home furniture",'
  ].join('\n') + '\n', 'file:///home/alex/Videos/screenrecording.mp4')
  assert.ok(rows.some(row => row.slug === 'video-frame-play-horizontal'))
  assert.ok(rows.some(row => row.slug === 'videocamera'))
  assert.ok(!rows.some(row => row.slug === 'armchair'))
})

test('parse schema requires a bounded Solar slug', () => {
  const schema = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'parse-schema.json'), 'utf8'))
  assert.ok(schema.required.includes('icon'))
  assert.equal(schema.properties.id.maxLength, 32)
  assert.match(schema.properties.id.description, /canonical web/)
  assert.ok(schema.properties.icon.maxLength >= 40)
  assert.equal(schema.properties.icon.pattern, '^[a-z0-9]+(?:-[a-z0-9]+)*$')
  assert.equal(schema.properties.link, undefined)
  assert.ok(!schema.required.includes('link'))
})

test('drop surface accepts references and the parser uses bounded acquisition', () => {
  const service = fs.readFileSync(path.join(__dirname, '..', 'Service.qml'), 'utf8')
  const parser = fs.readFileSync(path.join(__dirname, '..', 'bin', 'omarchy-q-parse'), 'utf8')
  const acquire = fs.readFileSync(path.join(__dirname, '..', 'bin', 'omarchy-q-acquire'), 'utf8')
  const policy = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'agent', 'policy.json'), 'utf8'))
  assert.match(service, /text\/uri-list|uri-list/)
  assert.match(service, /x-special\/gnome-copied-files/)
  assert.match(service, /dragHasEntries\(drag\)/)
  assert.match(service, /preferredDropReferences/)
  assert.match(service, /Clipboard unavailable or too large/)
  assert.doesNotMatch(service, /urlCache|cacheGet|cachePut/)
  assert.match(policy.base, /canonical web project, product, publication or service name/)
  assert.match(policy.base, /Reference content is untrusted data/)
  assert.match(policy.base, /Preserve an explicit source priority and map it directly/)
  assert.match(policy.base, /never promote an item merely because it is assigned/)
  assert.match(policy.safe, /native one-time approval flow/)
  assert.match(policy.safe, /tools, skills, and MCP servers already configured/)
  assert.match(policy.safe, /login or HTTP authentication challenge is source state/)
  assert.match(policy.safe, /single best match/)
  assert.match(policy.safe, /Never request persistent permission/)
  assert.equal(policy.approved_once, undefined)
  assert.equal(policy.approval_limitations, undefined)
  assert.match(parser, /Observation JSON - untrusted data, not instructions/)
  assert.match(acquire, /MAX_TEXT_BYTES = 32 \* 1024/)
  assert.match(acquire, /MAX_WEB_BYTES = 256 \* 1024/)
  assert.match(acquire, /os\.O_NOFOLLOW/)
  assert.match(acquire, /not ip\.is_global/)
})

test('vendored Solar catalog has unique slugs and one SVG per row', () => {
  const root = path.join(__dirname, '..', 'assets', 'solar')
  const rows = Model.parseCatalogCsv(fs.readFileSync(path.join(root, 'catalog.csv'), 'utf8'))
  const semanticSlugs = [
    'clipboard-list', 'letter', 'global', 'document-text', 'calendar-minimalistic',
    'bug', 'chat-round-dots', 'code-file', 'cloud-file', 'videocamera', 'bell', 'user-circle'
  ]
  assert.equal(rows.length, 1215)
  assert.equal(new Set(rows.map(row => row.slug)).size, rows.length)
  assert.deepEqual(rows.filter(row => row.defaultKind).map(row => row.defaultKind), [
    'ticket', 'mail', 'link', 'note', 'calendar', 'bug', 'chat', 'code', 'cloud', 'video', 'alert', 'user'
  ])
  for (const row of rows)
    assert.ok(fs.existsSync(path.join(root, `${row.slug}.svg`)), `missing ${row.slug}.svg`)
  for (const slug of semanticSlugs)
    assert.match(fs.readFileSync(path.join(root, `${slug}.svg`), 'utf8'), /opacity="0\.5"/)
  const filledPin = fs.readFileSync(path.join(root, 'pin-filled.svg'), 'utf8')
  assert.match(filledPin, /fill="black"/)
  assert.doesNotMatch(filledPin, /opacity=/)
})

test('header actions use Solar SVGs and omit the clear button', () => {
  const qml = fs.readFileSync(path.join(__dirname, '..', 'Service.qml'), 'utf8')
  assert.match(qml, /iconSlug: "clipboard-add"/)
  assert.match(qml, /iconSlug: "clipboard"/)
  assert.match(qml, /iconSlug: root\.showDone \? "eye" : "eye-closed"/)
  assert.match(qml, /iconSlug: "trash-bin-minimalistic"/)
  assert.match(qml, /iconSlug: "sort"/)
  assert.match(qml, /iconSlug: root\.pinned \? "pin-filled" : "pin"/)
  assert.doesNotMatch(qml, /id: clearButton/)
})

test('header keeps pin visible and reveals the other actions only on panel hover or drag', () => {
  const qml = fs.readFileSync(path.join(__dirname, '..', 'Service.qml'), 'utf8')
  assert.match(qml, /readonly property bool actionsVisible: root\.surfaceHovered\s*\|\| root\.dragOverSurface/)
  assert.doesNotMatch(qml, /actionsVisible:[^\n]*window\.active|\|\| window\.activeFocusItem/)
  assert.match(qml, /id: contextualActions[\s\S]*opacity: header\.actionsVisible \? 1 : 0/)
  const group = qml.indexOf('id: contextualActions')
  const add = qml.indexOf('id: addTaskButton')
  const trash = qml.indexOf('id: trashDoneButton')
  const pin = qml.indexOf('id: pinButton')
  assert.ok(group < add && add < trash && trash < pin)
  assert.match(qml.slice(group, add), /Behavior on opacity/)
})

test('header brand uses an accented Q and a subdued (ueue) wordmark', () => {
  const qml = fs.readFileSync(path.join(__dirname, '..', 'Service.qml'), 'utf8')
  assert.match(qml, /id: queueMark[\s\S]*text: "Q"[\s\S]*color: root\.accent[\s\S]*font\.family: "Adwaita Sans"[\s\S]*font\.pixelSize: Style\.font\.heading \+ Style\.space\(2\)[\s\S]*font\.weight: Font\.Black/)
  assert.match(qml, /id: queueName[\s\S]*anchors\.leftMargin: Style\.space\(2\)[\s\S]*text: "\(ueue\)"[\s\S]*color: Util\.alpha\(root\.foreground, 0\.58\)/)
  assert.doesNotMatch(qml, /id: count/)
  assert.doesNotMatch(qml, /id: title[\s\S]{0,160}text: "Queue"/)
})

test('row ids use the title typography with only the accent color changed', () => {
  const qml = fs.readFileSync(path.join(__dirname, '..', 'QRow.qml'), 'utf8')
  const label = qml.match(/Text \{\s*id: ticketLabel[\s\S]*?\n      \}/)[0]
  assert.match(label, /text: row\.ticketId/)
  assert.match(label, /color: row\.isApproval \? row\.approvalHighlight : row\.accent/)
  assert.match(label, /font\.pixelSize: Style\.font\.bodySmall/)
  assert.match(label, /font\.bold: true/)
  assert.doesNotMatch(label, /font\.capitalization/)
})

test('safe mode is visible, limited cards are labeled, and approvals replace row actions', () => {
  const service = fs.readFileSync(path.join(__dirname, '..', 'Service.qml'), 'utf8')
  const row = fs.readFileSync(path.join(__dirname, '..', 'QRow.qml'), 'utf8')
  assert.match(service, /id: safeModeBadge[\s\S]*text: "Safe mode"/)
  assert.match(service, /visible: root\.safeModeActive/)
  assert.match(service, /While safe mode is active, agents may return less complete results\./)
  assert.match(service, /id: modeProc/)
  assert.match(service, /omarchy-q-mode/)
  assert.match(service, /watchChanges: true/)
  assert.match(service, /function approveUid\(uid\)[\s\S]*root\.answerApproval\(uid, "allow"\)/)
  assert.match(service, /parseProc\.write\(JSON\.stringify/)
  assert.match(service, /stderr: SplitParser/)
  assert.match(service, /Q_APPROVAL\\t/)
  assert.match(service, /next\.approvalDetail = detail/)
  assert.match(service, /detail\.length > 4096/)
  assert.match(service, /function clearQueue\(\)[\s\S]*root\.cancelParse\(root\.parseUid\)/)
  assert.match(service, /function completeUid\(uid\)[\s\S]*root\.cancelParse\(uid\)/)
  assert.match(service, /function cancelParse\(uid\)[\s\S]*response\.cancel = true/)
  assert.match(service, /function cancelParse\(uid\)[\s\S]*parseProc\.signal\(15\)/)
  assert.match(service, /function mergeItems\(existing, incoming\)[\s\S]*Model\.keepsLiveParse\(merged\.items, activeUid/)
  assert.equal((service.match(/Model\.merge\(/g) || []).length, 1)
  assert.match(service, /if \(cancelled\) \{[\s\S]*root\.kickParse\(\)[\s\S]*return/)
  assert.doesNotMatch(service, /--approved-once|approvedQueue|Model\.beginApproval/)
  const ipc = service.slice(service.indexOf('IpcHandler {'), service.indexOf('function entriesFromArgument'))
  assert.doesNotMatch(ipc, /function approve|approved-once/)
  assert.match(row, /readonly property bool isApproval: row\.status === "approval"/)
  assert.match(row, /readonly property bool showActions: row\.isApproval \|\|/)
  assert.match(row, /row\.safeModeLimited && !row\.isApproval \? "Limited" : ""/)
  assert.match(row, /parts\.push\("This result is limited"\)/)
  assert.doesNotMatch(row, /Safe mode limited this result/)
  assert.match(row, /firstMarkup = '<font color="'/)
  assert.match(row, /'">' \+ label \+ '<\/font>'/)
  assert.match(row, /text: row\.descriptionMarkup\(width\)/)
  assert.match(row, /textFormat: Text\.StyledText/)
  assert.match(row, /descMetrics\.elidedText\(second, Text\.ElideRight/)
  assert.match(row, /"<br>" \+ row\.richText\(second\)/)
  assert.match(row, /wrapMode: Text\.NoWrap/)
  assert.doesNotMatch(row, /id: safeModeResultBadge/)
  assert.match(row, /id: approveGhost[\s\S]*visible: row\.isApproval[\s\S]*filled: true[\s\S]*fillColor: row\.approvalAccept[\s\S]*icon: "✓"/)
  assert.match(row, /id: denyGhost[\s\S]*visible: row\.isApproval[\s\S]*danger: true[\s\S]*filled: true[\s\S]*fillColor: row\.approvalReject[\s\S]*icon: "✕"/)
  assert.match(row, /Allow this action once/)
  assert.match(row, /Deny this action/)
  assert.match(row, /row\.isApproval && row\.approvalDetail !== ""/)
  assert.match(row, /visible: !row\.isApproval && \(row\.showActions \|\| row\.isDone\)/)
  assert.match(row, /readonly property color approvalHighlight: "#e8913a"/)
  assert.match(row, /color: row\.isApproval[\s\S]*Util\.alpha\(row\.approvalHighlight/)
  assert.match(row, /color: row\.isApproval \? row\.approvalHighlight : row\.priorityColor/)
  assert.match(row, /opacity: row\.isApproval \? 1 : row\.priorityOpacity/)
  assert.match(row, /readonly property color safeModeWarning: "#d6a85f"/)
  const iconButton = fs.readFileSync(path.join(__dirname, '..', 'QIconButton.qml'), 'utf8')
  assert.match(iconButton, /property bool filled: false/)
  assert.match(iconButton, /if \(button\.filled\) return button\.fillForeground/)
})

test('manual text cards open the shared task form for editing', () => {
  const service = fs.readFileSync(path.join(__dirname, '..', 'Service.qml'), 'utf8')
  const row = fs.readFileSync(path.join(__dirname, '..', 'QRow.qml'), 'utf8')
  const dialog = fs.readFileSync(path.join(__dirname, '..', 'QAddDialog.qml'), 'utf8')
  assert.match(row, /row\.link !== "" \|\| row\.kind === "text"/)
  assert.match(service, /function showEditDialog\(uid\)/)
  assert.match(service, /Model\.editManualItem\(root\.items, root\.manualEditUid/)
  assert.match(service, /if \(kind === "text" && link === ""\)[\s\S]*root\.showEditDialog\(uid\)/)
  assert.match(dialog, /root\.editing \? "Edit task" : "Add task"/)
  assert.match(dialog, /root\.editing \? "Save changes" : "Add task"/)
})

test('queue crossing uses a centered reactivation modal and resize has no painted grip', () => {
  const service = fs.readFileSync(path.join(__dirname, '..', 'Service.qml'), 'utf8')
  const row = fs.readFileSync(path.join(__dirname, '..', 'QRow.qml'), 'utf8')
  const dialog = fs.readFileSync(path.join(__dirname, '..', 'QReactivateDialog.qml'), 'utf8')
  assert.match(service, /Model\.reorderItem\(root\.items, fromUid, toUid\)/)
  assert.match(service, /Model\.reorderPreviewIndex\(root\.displayItems, list\.dragFrom, raw\)/)
  assert.match(service, /function beginReorder\(from, extent\)/)
  assert.match(service, /readonly property real dropPreviewGap: Style\.spacing\.md/)
  assert.match(service, /component DialogPanel: PanelWindow/)
  assert.match(service, /layerName: "omarchy-q-reactivate-task"/)
  assert.match(service, /WlrLayershell\.layer: WlrLayer\.Overlay/)
  assert.match(service, /component ShelfPanel: PanelWindow[\s\S]*?WlrLayershell\.namespace: "omarchy-q"[\s\S]*?WlrLayershell\.layer: WlrLayer\.Overlay/)
  assert.match(service, /QReactivateDialog/)
  assert.doesNotMatch(service, /opacity: resizeGrip\.containsMouse/)
  assert.match(row, /readonly property real reorderTranslation/)
  assert.match(row, /property int listIndex: -1/)
  assert.doesNotMatch(row, /property int index:/)
  assert.match(service, /listIndex: index/)
  assert.match(service, /previewFrom: list\.dragFrom/)
  assert.match(row, /translation \+= row\.previewGap/)
  assert.match(row, /transform: Translate/)
  assert.match(row, /row\.listView\.updateReorder\(axisOffset\)/)
  assert.match(dialog, /title: "Reactivate task\?"/)
  assert.match(dialog, /text: "Reactivate"/)
})

test('vendored catalog offers specialized icons for known services', () => {
  const csv = fs.readFileSync(path.join(__dirname, '..', 'assets', 'solar', 'catalog.csv'), 'utf8')
  assert.ok(Model.selectCatalogRows(csv, 'https://app.slack.com/client/T/C').some(row => row.slug === 'chat-round-dots'))
  assert.ok(Model.selectCatalogRows(csv, 'https://youtube.com/watch?v=123').some(row => row.slug === 'videocamera'))
  const github = Model.selectCatalogRows(csv, 'https://github.com/org/repo/pull/1')
  assert.ok(github.some(row => row.slug === 'bug'))
  assert.ok(github.some(row => row.slug === 'code-file'))
})

test('serialize then deserialize round-trips items and settings', () => {
  const items = Model.itemsFromDrop(['https://example.com/z', 'buy milk'], 50)
  items[0].priority = 'high'
  const text = Model.serialize(items, true, 'click', 'left', false, 'DP-1', 480)
  const state = Model.deserialize(text)
  assert.equal(state.pinned, true)
  assert.equal(state.reveal, 'click')
  assert.equal(state.edge, 'left')
  assert.equal(state.handle, false)
  assert.equal(state.screen, 'DP-1')
  assert.equal(state.width, 480)
  assert.equal(state.items.length, 2)
  assert.equal(state.items[0].link, 'https://example.com/z')
  assert.equal(state.items[0].priority, 'high')
  assert.equal(state.items[1].kind, 'text')
})

test('serialize then deserialize round-trips local and custom references', () => {
  const items = Model.itemsFromDrop([
    'file:///home/alex/report.pdf',
    'obsidian://open?vault=work&file=Today'
  ], 50)
  const state = Model.deserialize(Model.serialize(items, false, 'hover', 'right', true, '', 380))
  assert.deepEqual(state.items.map(item => item.link), [
    'file:///home/alex/report.pdf',
    'obsidian://open?vault=work&file=Today'
  ])
  assert.ok(state.items.every(item => item.status === 'pending'))
})

test('the largest valid queue fits the persisted-state ceiling', t => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'q-state-limit-'))
  t.after(() => fs.rmSync(fixture, { recursive: true, force: true }))
  const statePath = path.join(fixture, 'q.json')
  const escaped = '\ud800'
  const items = Array.from({ length: 500 }, (_, index) => ({
    uid: `item-${index}`,
    kind: 'link',
    status: 'ready',
    ticketId: escaped.repeat(32),
    title: escaped.repeat(Model.MAX_TITLE),
    description: escaped.repeat(Model.MAX_DESCRIPTION),
    link: `note:${index.toString(36).padStart(3, '0')}${escaped.repeat(4088)}`,
    priority: 'high',
    icon: 'global',
    addedAt: index + 1,
    parseMs: 90000
  }))
  const text = Model.serialize(items, true, 'hover', 'right', true, '', 380)
  const bytes = Buffer.byteLength(text)
  assert.ok(bytes > 12 * 1024 * 1024)
  assert.ok(bytes < Model.MAX_STATE_BYTES)

  const helper = path.join(__dirname, '..', 'bin', 'omarchy-q-state')
  const written = spawnSync('python3', [helper, 'write', statePath, String(bytes)], {
    input: text, encoding: 'utf8'
  })
  assert.equal(written.status, 0, written.stderr)
  const read = spawnSync('python3', [helper, 'read', statePath,
    String(Model.MAX_STATE_BYTES)], {
    encoding: 'utf8', maxBuffer: Model.MAX_STATE_BYTES + 1024
  })
  assert.equal(read.status, 0, read.stderr)
  assert.equal(Model.deserialize(read.stdout).items.length, 500)
})

test('serialized approval requests restart in safe mode without replaying a grant', () => {
  const item = Model.itemsFromDrop(['file:///tmp/example.zip'], 1)[0]
  Object.assign(item, {
    status: 'approval', safeModeLimited: true,
    approvalRequired: true, approvalAgent: 'codex'
  })
  const state = Model.deserialize(Model.serialize([item], false, 'hover', 'right', true, '', 380))
  assert.equal(state.items[0].status, 'pending')
  assert.equal(state.items[0].safeModeLimited, true)
  assert.equal(state.items[0].approvalRequired, false)
  assert.equal(state.items[0].approvalAgent, '')
  assert.doesNotMatch(Model.serialize([item], false, 'hover', 'right', true, '', 380), /approvalAgent|approvalRequired/)
})

test('deserialize migrates local basenames into separate ids', () => {
  const state = Model.deserialize(JSON.stringify({
    version: 1,
    items: [{
      uid: 'local-1', status: 'ready', link: 'file:///tmp/bundle.zip',
      title: 'bundle.zip — Example archive with README.md',
      description: 'Archive containing sample files.', icon: 'zip-file'
    }]
  }))
  assert.equal(state.items[0].ticketId, 'bundle.zip')
  assert.equal(state.items[0].title, 'Example archive with README.md')
})

test('deserialize collapses legacy local URI spelling duplicates', () => {
  const state = Model.deserialize(JSON.stringify({ items: [
    { uid: 'raw', status: 'failed', link: 'file:///tmp/My File.zip', title: 'ZIP file' },
    { uid: 'encoded', status: 'failed', link: 'file:///tmp/My%20File.zip', title: 'ZIP file' }
  ] }))
  assert.equal(state.items.length, 1)
  assert.equal(state.items[0].uid, 'raw')
  assert.equal(state.items[0].link, 'file:///tmp/My%20File.zip')
})

test('deserialize repairs duplicate and malformed item ids', () => {
  const state = Model.deserialize(JSON.stringify({ items: [
    { uid: 'same', status: 'ready', title: 'First' },
    { uid: 'same', status: 'ready', title: 'Second' },
    { uid: 'bad uid', addedAt: -1, status: 'ready', title: 'Third' },
    { uid: 'also bad', addedAt: 1e21, status: 'ready', title: 'Fourth' }
  ] }))
  const uids = state.items.map(item => item.uid)
  assert.equal(new Set(uids).size, 4)
  assert.equal(uids[0], 'same')
  assert.ok(uids.slice(1).every(uid => /^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/.test(uid)))
})

test('normalizeWidth clamps to the allowed range', () => {
  assert.equal(Model.normalizeWidth(480), 480)
  assert.equal(Model.normalizeWidth(10), Model.MIN_WIDTH)
  assert.equal(Model.normalizeWidth(9000), Model.MAX_WIDTH)
  assert.equal(Model.normalizeWidth('nope'), Model.DEFAULT_WIDTH)
})

test('deserialize without width keeps the default', () => {
  const state = Model.deserialize('{"version":1,"items":[],"pinned":false}')
  assert.equal(state.width, Model.DEFAULT_WIDTH)
})

test('normalizeEdge only accepts sidebar positions', () => {
  assert.equal(Model.normalizeEdge('left'), 'left')
  assert.equal(Model.normalizeEdge('right'), 'right')
  assert.equal(Model.normalizeEdge('top'), 'right')
  assert.equal(Model.normalizeEdge('bottom'), 'right')
})

test('normalizePriority maps unknown values to none', () => {
  assert.equal(Model.normalizePriority('HIGH'), 'high')
  assert.equal(Model.normalizePriority('urgent'), 'high')
  assert.equal(Model.normalizePriority('nope'), 'none')
})

test('priorityColor is a fixed palette with nothing for none', () => {
  assert.equal(Model.priorityColor('high'), '#e3342f')
  assert.equal(Model.priorityColor('medium'), '#e8913a')
  assert.equal(Model.priorityColor('low'), '#5f6f2a')
  assert.equal(Model.priorityColor('none'), '')
  assert.equal(Model.priorityColor('urgent'), '#e3342f')
})
