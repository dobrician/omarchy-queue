const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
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

test('normalizeReference distinguishes references from ordinary text', () => {
  assert.equal(Model.normalizeReference('https://example.com/x'), 'https://example.com/x')
  assert.equal(Model.normalizeReference('custom:value'), 'custom:value')
  assert.equal(Model.normalizeReference('/tmp/a b'), 'file:///tmp/a%20b')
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
  assert.deepEqual(merged.retriedLinks, ['file:///tmp/clip.mp4'])
  assert.equal(merged.items[0].uid, uid)
  assert.equal(merged.items[0].status, 'pending')
  assert.equal(merged.items[0].description, 'Processing this...')
})

test('merge refreshes a local reference even when its previous parse succeeded', () => {
  const existing = Model.itemsFromDrop(['file:///tmp/project'], 1)
  existing[0].status = 'ready'
  existing[0].description = 'Old folder summary'
  const merged = Model.merge(existing, Model.itemsFromDrop(['file:///tmp/project'], 2))
  assert.equal(merged.retried, 1)
  assert.deepEqual(merged.retriedLinks, ['file:///tmp/project'])
  assert.equal(merged.items[0].status, 'pending')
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

test('applyParse keeps safe local references and rejects unsafe replacements', () => {
  const item = Model.itemsFromDrop(['file:///tmp/report.pdf'], 1)[0]
  const local = Model.applyParse(item, {
    priority: 'low', title: 'Report', description: 'Local PDF',
    link: 'file:///tmp/report.pdf', icon: 'file'
  })
  assert.equal(local.link, 'file:///tmp/report.pdf')

  const unsafe = Model.applyParse(item, {
    priority: 'none', title: 'Nope', description: 'Unsafe replacement',
    link: 'javascript:alert(1)', icon: 'global'
  })
  assert.equal(unsafe.link, 'file:///tmp/report.pdf')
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
  executable('claude', "printf '%s\\n' '{\"result\":\"Failed to authenticate: OAuth session expired\",\"is_error\":true}'; exit 1")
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
  assert.match(emptyCard.description, /Claude necesită reautentificare/)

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
  assert.match(videoCard.description, /Claude necesită reautentificare/)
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

const URL_TOOLS = `# URL tool memory

## example (delete this heading when you add a real one)

- tools: (tool names you actually called)

## *.tracker.example.test (issues)

- tools: issue-cli show
- how: pass the issue key from /browse/KEY
- icon: ☐

## mail.example.test

- tools: mail-cli show
- icon: ✉︎
`

test('matchUrlTools returns the host block for a matching wildcard', () => {
  const block = Model.matchUrlTools(URL_TOOLS, 'team.tracker.example.test')
  assert.match(block, /\*\.tracker\.example\.test/)
  assert.match(block, /issue-cli show/)
  assert.doesNotMatch(block, /tool names you actually called/)
  assert.doesNotMatch(block, /mail-cli/)
})

test('matchUrlTools ignores a path or scheme written after the host', () => {
  const memo = '# memo\n\n## code.example.test/org/repo (repo)\n\n- tools: repo-cli show\n- icon: code-file\n\n## https://docs.example.test/spreadsheets (documents)\n\n- tools: docs-cli show\n- icon: global\n'
  assert.match(Model.matchUrlTools(memo, 'code.example.test'), /^## code\.example\.test\/org\/repo/)
  assert.match(Model.matchUrlTools(memo, 'docs.example.test'), /docs-cli show/)
  assert.equal(Model.matchUrlTools(memo, 'unlisted.example.test'), '')
})

test('matchUrlTools matches an exact host and skips unknown hosts', () => {
  assert.match(Model.matchUrlTools(URL_TOOLS, 'mail.example.test'), /mail-cli show/)
  assert.equal(Model.matchUrlTools(URL_TOOLS, 'unlisted.example.test'), '')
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

test('deserialize migrates legacy icon glyphs to Solar slugs', () => {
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
  assert.equal(state.cache[0].icon, 'global')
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
  assert.equal(schema.properties.link.maxLength, 4096)
})

test('drop surface accepts reference MIME formats and the parser is reference-aware', () => {
  const service = fs.readFileSync(path.join(__dirname, '..', 'Service.qml'), 'utf8')
  const parser = fs.readFileSync(path.join(__dirname, '..', 'bin', 'omarchy-q-parse'), 'utf8')
  assert.match(service, /text\/uri-list|uri-list/)
  assert.match(service, /x-special\/gnome-copied-files/)
  assert.match(service, /dragHasEntries\(drag\)/)
  assert.match(service, /merged\.retriedLinks[\s\S]*root\.urlCache = root\.urlCache\.filter/)
  assert.match(parser, /Reference kind:/)
  assert.match(parser, /canonical project, product, publication, or service name/)
  assert.match(parser, /id Omarchy, title GitHub repository/)
  assert.match(parser, /inspect only that exact path/)
  assert.doesNotMatch(parser, /missing url/)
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
  assert.match(label, /color: row\.accent/)
  assert.match(label, /font\.pixelSize: Style\.font\.bodySmall/)
  assert.match(label, /font\.bold: true/)
  assert.doesNotMatch(label, /font\.capitalization/)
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

test('url cache returns a stored parse and ignores misses', () => {
  var cache = []
  cache = Model.cachePut(cache, 'https://example.com/a', {
    priority: 'high', id: 'A-1', title: 'Hello', description: 'World', link: 'https://example.com/a'
  })
  const hit = Model.cacheGet(cache, 'https://example.com/a')
  assert.equal(hit.title, 'Hello')
  assert.equal(hit.id, 'A-1')
  assert.equal(Model.cacheGet(cache, 'https://example.com/missing'), null)
})

test('reference cache supports local files and custom URI schemes', () => {
  var cache = Model.cachePut([], 'file:///tmp/report.pdf', {
    title: 'Report', description: 'Local PDF', link: 'file:///tmp/report.pdf', icon: 'file'
  })
  cache = Model.cachePut(cache, 'obsidian://open?vault=work', {
    title: 'Work vault', description: 'Obsidian reference', link: 'obsidian://open?vault=work', icon: 'notes'
  })
  assert.equal(Model.cacheGet(cache, 'file:///tmp/report.pdf').title, 'Report')
  assert.equal(Model.cacheGet(cache, 'obsidian://open?vault=work').title, 'Work vault')
})

test('url cache keeps the newest entry first and drops the oldest past the cap', () => {
  var cache = []
  cache = Model.cachePut(cache, 'https://example.com/old', { title: 'old', link: 'https://example.com/old' }, 2)
  cache = Model.cachePut(cache, 'https://example.com/new', { title: 'new', link: 'https://example.com/new' }, 2)
  cache = Model.cachePut(cache, 'https://example.com/newest', { title: 'newest', link: 'https://example.com/newest' }, 2)
  assert.equal(cache.length, 2)
  assert.equal(cache[0].url, 'https://example.com/newest')
  assert.equal(Model.cacheGet(cache, 'https://example.com/old'), null)
})

test('serialize then deserialize round-trips the url cache', () => {
  const items = Model.itemsFromDrop(['buy milk'], 1)
  var cache = Model.cachePut([], 'https://example.com/z', {
    priority: 'low', id: '', title: 'Zed', description: 'Note', link: 'https://example.com/z'
  })
  const text = Model.serialize(items, false, 'hover', 'right', true, '', 380, cache)
  const state = Model.deserialize(text)
  assert.equal(state.cache.length, 1)
  assert.equal(state.cache[0].title, 'Zed')
  assert.equal(state.cache[0].url, 'https://example.com/z')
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
