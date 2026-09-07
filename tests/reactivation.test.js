const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const Model = require('../QModel.js')

const ServiceModel = Object.assign({}, Model, {
  itemIndex(items, uid) {
    return items.findIndex(item => item.uid === uid)
  },
  copyItem(item) {
    return Object.assign({}, item)
  }
})

const service = fs.readFileSync(path.join(__dirname, '..', 'Service.qml'), 'utf8')

function serviceFunction(name, context) {
  const start = service.indexOf('function ' + name + '(')
  assert.notEqual(start, -1, name + ' is present in Service.qml')
  const body = service.indexOf('{', start)
  let depth = 0
  let end = body
  for (; end < service.length; end++) {
    if (service[end] === '{') depth++
    if (service[end] === '}' && --depth === 0) break
  }
  return vm.runInNewContext('(' + service.slice(start, end + 1) + ')', context)
}

// This is deliberately a small QML-shaped harness. The functions under test
// are read from Service.qml and executed as JavaScript, rather than copied
// into a second implementation that could drift from the real queue.
function serviceHarness(items, activeUid, running) {
  const parseProc = {
    running: running === true,
    command: null,
    writes: [],
    signals: [],
    write(text) { this.writes.push(text) },
    signal(number) { this.signals.push(number) }
  }
  const root = {
    items: items,
    displayItems: [],
    parseUid: activeUid || '',
    pluginBin: '/plugin/bin/',
    cancelledParseUid: '',
    pendingApprovalId: '',
    pendingApprovalUid: '',
    pendingApprovalBackup: null,
    reactivateUid: '',
    saved: 0,
    messages: [],
    hideTooltip() {},
    closeDialog() {},
    save() { this.saved++ },
    say(message) { this.messages.push(message) },
    setItems(next) {
      this.items = Model.normalizeItemOrder(next)
      this.displayItems = this.items
    },
    itemByUid(uid) {
      const index = this.items.findIndex(item => item.uid === uid)
      return index < 0 ? null : this.items[index]
    }
  }
  const context = { root, parseProc, Model: ServiceModel, Date, JSON, console }
  root.nextPending = serviceFunction('nextPending', context)
  root.startParse = serviceFunction('startParse', context)
  root.kickParse = serviceFunction('kickParse', context)
  root.cancelParse = serviceFunction('cancelParse', context)
  root.completeUid = serviceFunction('completeUid', context)
  root.confirmReactivate = serviceFunction('confirmReactivate', context)
  root.applyParseOutput = serviceFunction('applyParseOutput', context)
  return { root, parseProc }
}

function link(uid, status) {
  return {
    uid, kind: 'link', status, title: uid, description: '',
    link: 'https://example.test/' + uid, priority: 'none', icon: 'global',
    safeModeLimited: false, approvalRequired: false, approvalAgent: '',
    addedAt: 1, parseStartedAt: 0, parseMs: 0
  }
}

test('completion preserves pending and failed work through shell restore', () => {
  const pendingDone = Model.markDone([link('pending', 'pending')], 'pending')
  const failedDone = Model.markDone([link('failed', 'failed')], 'failed')
  const restored = Model.deserialize(Model.serialize(
    pendingDone.concat(failedDone), false, 'hover', 'right', true, '', 380))

  assert.deepEqual(restored.items.map(item => [item.status, item.resumeStatus]), [
    ['done', 'pending'], ['done', 'failed']
  ])
  const undone = Model.markUndone(restored.items, 'pending')
  assert.equal(undone[0].status, 'pending')
  assert.equal(undone[0].resumeStatus, undefined)
  assert.equal(Model.markUndone(restored.items, 'failed')[0].status, 'failed')
})

test('completion cancels an active parse, undo waits for exit, then starts it again', () => {
  const item = link('active', 'pending')
  const { root, parseProc } = serviceHarness([item], item.uid, true)

  root.completeUid(item.uid)
  assert.equal(root.items[0].status, 'done')
  assert.equal(root.items[0].resumeStatus, 'pending')
  assert.deepEqual(parseProc.writes, ['{"cancel":true}\n'])
  assert.deepEqual(parseProc.signals, [15])

  root.completeUid(item.uid)
  assert.equal(root.items[0].status, 'pending')
  assert.equal(parseProc.command, null, 'the cancelled process still owns the slot')

  parseProc.running = false
  root.applyParseOutput('', 1)
  assert.equal(root.parseUid, item.uid)
  assert.deepEqual(Array.from(parseProc.command), ['/plugin/bin/omarchy-q-parse', item.link])
})

test('drag-confirm reactivation returns queued pending work to queue order', () => {
  const active = link('active', 'pending')
  const queued = link('queued', 'pending')
  const doneQueued = Model.markDone([active, queued], queued.uid)
  const { root, parseProc } = serviceHarness(doneQueued, active.uid, true)
  root.reactivateUid = queued.uid

  root.confirmReactivate()
  assert.deepEqual(root.items.map(item => item.uid), ['queued', 'active'])
  assert.equal(root.items[0].status, 'pending')
  assert.equal(parseProc.command, null, 'the live parse keeps its slot')

  parseProc.running = false
  root.parseUid = ''
  root.kickParse()
  assert.equal(root.parseUid, queued.uid)
})

test('ready cards do not reparse and approval details never come back on undo', () => {
  const ready = link('ready', 'ready')
  const note = { uid: 'note', kind: 'text', status: 'ready', title: 'Note', link: '' }
  const reopened = Model.markUndone(Model.markDone([ready, note], ready.uid), ready.uid)
  assert.equal(reopened[0].status, 'ready')

  const approval = link('approval', 'approval')
  approval.approvalRequired = true
  approval.approvalAgent = 'codex'
  approval.approvalAction = 'write a file'
  const done = Model.markDone([approval], approval.uid)
  const serialized = Model.serialize(done, false, 'hover', 'right', true, '', 380)
  assert.doesNotMatch(serialized, /approvalAgent|approvalRequired|approvalAction/)
  const undone = Model.markUndone(Model.deserialize(serialized).items, approval.uid)
  assert.equal(undone[0].status, 'pending')
  assert.equal(undone[0].approvalRequired, false)

  const { root, parseProc } = serviceHarness(reopened, '', false)
  root.kickParse()
  assert.equal(parseProc.command, null)
})
