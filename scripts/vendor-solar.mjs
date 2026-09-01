#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(scriptDir, '..')
const checkout = process.argv[2] ? path.resolve(process.argv[2]) : ''
const sourceRoot = path.join(checkout, 'icons', 'SVG', 'Line Duotone')
const outputRoot = path.join(repoRoot, 'assets', 'solar')
const stateIcons = [
  {
    slug: 'pin-filled',
    source: path.join(checkout, 'icons', 'SVG', 'Bold', 'Essentional, UI', 'Pin.svg')
  }
]

if (!checkout || !fs.statSync(sourceRoot, { throwIfNoEntry: false })?.isDirectory()) {
  console.error('usage: scripts/vendor-solar.mjs /path/to/Solar-Icon-Set')
  process.exit(2)
}

const categoryNames = {
  'Arrows': 'arrows',
  'Arrows Action': 'actions',
  'Astronomy': 'astronomy',
  'Business, Statistic': 'business',
  'Call': 'communication',
  'Design, Tools': 'design',
  'Electronic, Devices': 'devices',
  'Essentional, UI': 'ui',
  'Faces, Emotions, Stickers': 'emotions',
  'Files': 'files',
  'Folders': 'folders',
  'Food, Kitchen': 'food',
  'Home, Furniture': 'home',
  'Like': 'reactions',
  'List': 'lists',
  'Map & Location': 'location',
  'Medicine': 'medicine',
  'Messages, Conversation': 'messages',
  'Money': 'money',
  'Nature, Travel': 'travel',
  'Network, IT, Programming': 'technology',
  'Notes': 'notes',
  'Notifications': 'notifications',
  'School': 'school',
  'Search': 'search',
  'Security': 'security',
  'Settings, Fine Tuning': 'settings',
  'Shopping, Ecommerce': 'shopping',
  'Sports': 'sports',
  'Text Formatting': 'text',
  'Time': 'time',
  'Users': 'users',
  'Video, Audio, Sound': 'media',
  'Weather': 'weather'
}

const categoryKeywords = {
  actions: 'action download upload import export login logout share reply undo',
  arrows: 'arrow direction navigation move refresh restart sort transfer',
  astronomy: 'space planet star moon sun orbit',
  business: 'business chart statistics analytics presentation',
  communication: 'call phone contact dial',
  design: 'design tools pen ruler palette',
  devices: 'device computer laptop mobile monitor battery',
  emotions: 'face emotion sticker mood',
  files: 'file document attachment archive',
  folders: 'folder directory files',
  food: 'food kitchen restaurant drink',
  home: 'home furniture building room',
  lists: 'list checklist tasks menu',
  location: 'map location pin route travel',
  media: 'video audio music sound camera recording',
  medicine: 'medicine health hospital doctor',
  messages: 'message chat conversation',
  money: 'money payment invoice bank finance wallet',
  notes: 'note notebook text writing todo',
  notifications: 'notification alert bell reminder',
  reactions: 'like favorite heart star reaction',
  school: 'school education book learning',
  search: 'search find filter magnifier',
  security: 'security lock password shield privacy',
  settings: 'settings controls filter tuning preferences',
  shopping: 'shopping ecommerce cart bag store',
  sports: 'sport fitness exercise game',
  technology: 'technology code programming network database',
  text: 'text formatting font align typography',
  time: 'time calendar event schedule date clock meet appointment',
  travel: 'nature travel transport trip world',
  ui: 'ui interface action status web',
  users: 'user person people account profile team assignee',
  weather: 'weather rain snow cloud temperature forecast'
}

const defaults = {
  'clipboard-list': { kind: 'ticket', category: 'ui', extra: 'task ticket jira issue github pull request' },
  letter: { kind: 'mail', category: 'ui', extra: 'mail email gmail inbox' },
  global: { kind: 'link', category: 'ui', extra: 'link url web browser generic' },
  'document-text': { kind: 'note', category: 'ui', extra: 'note text memo todo' },
  'calendar-minimalistic': { kind: 'calendar', category: 'time', extra: 'calendar event meet appointment schedule' },
  bug: { kind: 'bug', category: 'technology', extra: 'bug defect error issue jira github' },
  'chat-round-dots': { kind: 'chat', category: 'messages', extra: 'slack discord teams chat message conversation' },
  'code-file': { kind: 'code', category: 'technology', extra: 'github gitlab bitbucket code repository pull request' },
  'cloud-file': { kind: 'cloud', category: 'files', extra: 'drive dropbox cloud storage file' },
  videocamera: { kind: 'video', category: 'media', extra: 'video youtube zoom meet call recording' },
  bell: { kind: 'alert', category: 'notifications', extra: 'notification alert reminder' },
  'user-circle': { kind: 'user', category: 'users', extra: 'contact profile account assignee person' }
}

const specificKeywords = {
  'chat-round-dots': 'slack discord teams chat message conversation',
  'cloud-file': 'drive dropbox cloud storage file',
  'cloud-storage': 'drive dropbox cloud storage file',
  'code-file': 'github gitlab bitbucket code repository pull request',
  'document-text': 'document docs notion confluence page article note text memo',
  'letter': 'email mail gmail message inbox',
  'letter-opened': 'email mail opened read inbox',
  'letter-unread': 'email mail unread inbox',
  'ticket': 'ticket issue support event',
  videocamera: 'video youtube zoom meet call recording',
  'videocamera-record': 'video recording zoom meet call'
}

function slugify(value) {
  return String(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function walk(directory) {
  const files = []
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name)
    if (entry.isDirectory()) files.push(...walk(full))
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.svg')) files.push(full)
  }
  return files
}

function csv(value) {
  return `"${String(value).replaceAll('"', '""')}"`
}

const sourceFiles = walk(sourceRoot).sort()
const records = sourceFiles.map(source => {
  const relative = path.relative(sourceRoot, source)
  const parts = relative.split(path.sep)
  const sourceCategory = parts[0]
  const name = path.basename(source, '.svg')
  return {
    source,
    sourceCategory,
    name,
    baseSlug: slugify(name),
    category: categoryNames[sourceCategory] || slugify(sourceCategory)
  }
})

const groups = new Map()
for (const record of records) {
  const group = groups.get(record.baseSlug) || []
  group.push(record)
  groups.set(record.baseSlug, group)
}

const used = new Set()
for (const record of records) {
  const duplicates = groups.get(record.baseSlug)
  let slug = duplicates.length === 1
    ? record.baseSlug
    : `${record.baseSlug}-${slugify(record.sourceCategory)}`
  let suffix = 2
  const candidate = slug
  while (used.has(slug)) slug = `${candidate}-${suffix++}`
  if (!slug || slug.length > 80) throw new Error(`invalid slug for ${record.source}`)
  used.add(slug)
  record.slug = slug
  const preset = defaults[record.baseSlug]
  if (preset && duplicates.length === 1) record.category = preset.category
  record.defaultKind = preset && duplicates.length === 1 ? preset.kind : ''
  const words = new Set([
    ...record.baseSlug.split('-'),
    record.category,
    ...(categoryKeywords[record.category] || '').split(/\s+/),
    ...(specificKeywords[record.baseSlug] || '').split(/\s+/),
    ...(preset?.extra || '').split(/\s+/)
  ].filter(Boolean))
  record.keywords = [...words].join(' ')
}

const defaultOrder = [
  'ticket', 'mail', 'link', 'note', 'calendar',
  'bug', 'chat', 'code', 'cloud', 'video', 'alert', 'user'
]
records.sort((a, b) => {
  const ai = a.defaultKind ? defaultOrder.indexOf(a.defaultKind) : defaultOrder.length
  const bi = b.defaultKind ? defaultOrder.indexOf(b.defaultKind) : defaultOrder.length
  return ai - bi || a.slug.localeCompare(b.slug)
})

fs.mkdirSync(outputRoot, { recursive: true })
for (const entry of fs.readdirSync(outputRoot)) {
  if (entry.endsWith('.svg') || entry === 'catalog.csv')
    fs.rmSync(path.join(outputRoot, entry))
}
for (const record of records)
  fs.copyFileSync(record.source, path.join(outputRoot, `${record.slug}.svg`))
for (const icon of stateIcons) {
  if (!fs.statSync(icon.source, { throwIfNoEntry: false })?.isFile())
    throw new Error(`missing state icon ${icon.source}`)
  fs.copyFileSync(icon.source, path.join(outputRoot, `${icon.slug}.svg`))
}

const catalog = [
  'slug,category,keywords,default',
  ...records.map(record => [
    record.slug,
    record.category,
    csv(record.keywords),
    record.defaultKind
  ].join(','))
].join('\n') + '\n'
fs.writeFileSync(path.join(outputRoot, 'catalog.csv'), catalog)

console.log(`vendored ${records.length} Solar Line Duotone icons and ${stateIcons.length} state icon into ${outputRoot}`)
