const test = require('node:test')
const assert = require('node:assert/strict')
const Model = require('../QModel.js')

function utf16le(text) {
  return Array.from(text, ch => ch + '\x00').join('')
}

test('parseAgentOutput falls through an unusable result to structured output', () => {
  const card = {
    title: 'Structured card',
    description: 'From the structured field.',
    icon: 'document-text'
  }

  assert.deepEqual(Model.parseAgentOutput(JSON.stringify({
    type: 'result',
    result: 'plain provider text',
    structured_output: card
  })), card)
  assert.deepEqual(Model.parseAgentOutput(JSON.stringify({
    result: '',
    structured_output: JSON.stringify(card)
  })), card)
  assert.deepEqual(Model.parseAgentOutput(JSON.stringify({
    result: {},
    structured_output: card
  })), card)
  assert.deepEqual(Model.parseAgentOutput(JSON.stringify({
    result: [],
    structured_output: card
  })), card)
})

test('parseAgentOutput keeps legacy bare and provider envelopes', () => {
  const card = {
    priority: 'medium',
    id: 'DEMO-42',
    title: 'Release task',
    description: 'Check the rollout.',
    link: 'https://example.test/releases/42'
  }

  assert.deepEqual(Model.parseAgentOutput(JSON.stringify(card)), card)
  assert.deepEqual(Model.parseAgentOutput(JSON.stringify({
    result: JSON.stringify(card)
  })), card)
  assert.deepEqual(Model.parseAgentOutput(JSON.stringify({
    structuredOutput: card
  })), card)
  assert.deepEqual(Model.parseAgentOutput(JSON.stringify({
    structured_output: JSON.stringify(card)
  })), card)
})

test('entriesFromClipboard splits newline-separated URLs and local paths', () => {
  assert.deepEqual(Model.entriesFromClipboard([
    'https://example.test/one',
    '/home/alex/Release Notes.md',
    'file:///tmp/build output.zip',
    'mailto:release@example.test'
  ].join('\n'), ''), [
    'https://example.test/one',
    'file:///home/alex/Release%20Notes.md',
    'file:///tmp/build%20output.zip',
    'mailto:release@example.test'
  ])
})

test('entriesFromClipboard understands Firefox UTF-16 URL data', () => {
  assert.deepEqual(Model.entriesFromClipboard(
    utf16le('https://example.test/tab\nA browser tab'), ''),
    ['https://example.test/tab']
  )
})

test('clipboard prose after a colon stays text while real URIs stay references', () => {
  assert.deepEqual(Model.entriesFromClipboard('Meeting: review the release', ''), [
    'Meeting: review the release'
  ])
  const note = Model.itemsFromDrop(['Meeting: review the release'], 1)
  assert.equal(note.length, 1)
  assert.equal(note[0].kind, 'text')
  assert.equal(note[0].link, '')
  const edited = Model.editManualItem(note, note[0].uid, 'Meeting notes', 'Review the release', 'none')
  assert.equal(edited.updated, true)
  assert.equal(edited.items[0].title, 'Meeting notes')
  assert.equal(edited.items[0].description, 'Review the release')
  assert.equal(Model.normalizeReference('mailto:'), 'mailto:')
  assert.equal(Model.normalizeReference('custom:'), 'custom:')
  assert.equal(Model.normalizeReference('urn:isbn:0451450523'), 'urn:isbn:0451450523')
  assert.equal(Model.normalizeReference('obsidian://open?vault=work&file=Today'),
    'obsidian://open?vault=work&file=Today')
  assert.deepEqual(Model.entriesFromClipboard([
    'custom:thing',
    'obsidian://open?vault=work&file=Today'
  ].join('\n'), ''), [
    'custom:thing',
    'obsidian://open?vault=work&file=Today'
  ])
  assert.equal(Model.itemsFromDrop([
    'javascript: alert(1)',
    'vbscript: MsgBox(1)',
    'data: text/plain,blocked'
  ], 1).length, 0)
})
