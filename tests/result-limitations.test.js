const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const test = require('node:test')

const root = path.join(__dirname, '..')
const finalizer = path.join(root, 'bin', 'omarchy-q-finalize')

test('only a successful native read clears a bounded limitation', t => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'q-result-limitation-'))
  t.after(() => fs.rmSync(fixture, { recursive: true, force: true }))
  const contextFile = path.join(fixture, 'context.json')
  const iconsFile = path.join(fixture, 'icons.json')
  const outputFile = path.join(fixture, 'agent.json')
  const context = {
    reference: 'https://example.test/item', kind: 'web', id: '',
    title_hint: 'example.test', summary: 'Bounded summary.', default_icon: 'global',
    safe_mode_limited: true
  }
  fs.writeFileSync(contextFile, JSON.stringify(context))
  fs.writeFileSync(iconsFile, JSON.stringify(['global']))

  const finalize = (sourceRead, state) => {
    const card = {
      priority: 'none', id: 'Example', title: 'Example reference details',
      description: 'A bounded summary.', icon: 'global'
    }
    if (sourceRead !== undefined) card.sourceRead = sourceRead
    fs.writeFileSync(outputFile, JSON.stringify(card))
    const result = spawnSync(finalizer,
      [contextFile, iconsFile, outputFile, 'codex', state], { encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout)
  }

  assert.equal(finalize(false, 'approved').safeModeLimited, true,
    'discovery success is not a source read')
  assert.equal(finalize(false, 'safe').safeModeLimited, true,
    'failed or denied fetches remain limited')
  assert.equal(finalize(true, 'approved').safeModeLimited, false,
    'a successful native source read clears the limitation')
  assert.equal(finalize(undefined, 'approved').safeModeLimited, true,
    'missing sourceRead is conservative')
  assert.equal(finalize(true, 'safe').safeModeLimited, true,
    'model-claimed sourceRead without native success cannot clear the limitation')
})

test('finalizer rejects provider output without a usable card', t => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'q-finalize-empty-'))
  t.after(() => fs.rmSync(fixture, { recursive: true, force: true }))
  const contextFile = path.join(fixture, 'context.json')
  const iconsFile = path.join(fixture, 'icons.json')
  const outputFile = path.join(fixture, 'agent.out')
  fs.writeFileSync(contextFile, JSON.stringify({ reference: 'https://example.test' }))
  fs.writeFileSync(iconsFile, JSON.stringify(['global']))
  fs.writeFileSync(outputFile, 'provider prose without a card')
  const result = spawnSync(finalizer,
    [contextFile, iconsFile, outputFile, 'codex', 'safe'], { encoding: 'utf8' })
  assert.equal(result.status, 2)
  assert.match(result.stderr, /provider returned no usable card/)
})
