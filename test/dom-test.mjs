// Clicks through the built plugin in a real DOM, with a stand-in for the Hermes SDK.
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const agent = process.env.HERMES_AGENT_DIR || `${process.env.LOCALAPPDATA}/hermes/hermes-agent`
const req = createRequire(`${agent}/apps/desktop/package.json`)
const { JSDOM } = req('jsdom')
const dom = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true })
for (const k of ['window', 'document', 'HTMLElement', 'HTMLInputElement', 'Event', 'MouseEvent', 'MutationObserver']) globalThis[k] = dom.window[k]
const played = []
globalThis.Audio = class { constructor(src) { this.src = src } play() { played.push(this.src); return Promise.resolve() } }
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const React = req('react'); const { createRoot } = req('react-dom/client'); const { act } = React

const src = readFileSync(new URL('../dist/plugin.js', import.meta.url), 'utf8')
const names = src.match(/import \{([\s\S]*?)\} from '@hermes\/plugin-sdk'/)[1].split(',').map(s => s.trim())
const atom = v => { const subs = new Set(); return { get: () => v, set: n => { v = n; subs.forEach(f => f()) }, sub: f => (subs.add(f), () => subs.delete(f)) } }
const activeTheme = { name: 'vsc-tokyo-night' }
const calls = { theme: [], mode: [], toast: [], error: [], os: [], external: [], files: [], nav: [], chat: [], open: [], rpc: [], settings: [] }
const replies = {}
const rows = [{ id: 'a', session_key: 'a', status: 'idle', title: 'Alpha', preview: '', model: 'm', message_count: 2, last_active: Date.now() / 1000 - 3600, started_at: Date.now() / 1000 - 3600 }]
const host = {
  state: { cwd: atom('C:/x/site'), focusedSessionId: atom('a'), gateway: atom('open'), model: atom('m'), busyBySession: atom({}) },
  request: async (method, params) => { calls.rpc.push([method, params]); if (replies[method]) return replies[method](params); return { sessions: rows } }, connections: async () => [], profiles: { list: async () => ({ profiles: [{ name: 'default' }] }) },
  notify: t => calls.toast.push(t), notifyError: e => calls.error.push(String(e)), navigate: p => calls.nav.push(p),
  openSession: async (k, o) => { calls.open.push(k); calls.openOptions = o }, newChat: p => calls.chat.push(p)
}
const stub = n => {
  if (n === 'atom') return atom
  if (n === 'host') return host
  if (n === 'useValue') return a => React.useSyncExternalStore(a.sub, a.get)
  if (n === 'useComposerSession') return () => ({ sessionId: 'a' })
  if (n === 'useTheme') return () => ({ themeName: activeTheme.name, setMode: m => calls.mode.push(m) })
  if (n === 'requestTheme') return t => (calls.theme.push(t), true)
  if (n === 'setAccentOverride') return () => {}
  if (n.endsWith('_AREA')) return n
  if (n.endsWith('_AREAS')) return { right: 'r', left: 'l', top: 't', leading: 'x' }
  if (n === 'Switch') return p => React.createElement('button', { 'aria-label': p['aria-label'], 'data-on': String(p.checked), onClick: () => p.onCheckedChange(!p.checked) })
  return p => React.createElement('div', null, p.children)
}
globalThis.__sdk = Object.fromEntries(names.map(n => [n, stub(n)])); globalThis.__React = React
writeFileSync(new URL('dom-mod.mjs', import.meta.url), src
  .replace(/import React.*\n/, 'const React = globalThis.__React; const { useEffect, useRef, useState } = React\n')
  .replace(/import \{[\s\S]*?\} from '@hermes\/plugin-sdk'/, `const { ${names.join(', ')} } = globalThis.__sdk`)
  .replace('export default {', 'export const T = { $s, $live, $dialog, $asks, poll, brandEmptyScreen, setProfiles: n => { profileNames = n } }\nexport default {'))
const mod = await import('./dom-mod.mjs')
const { T } = mod

const regs = [], events = {}, timers = [], store = new Map()
mod.default.register({
  register: c => regs.push(c), registerSettingsPage: p => calls.settings.push(p), onDispose() {}, onEvent: (t, f) => { events[t] = f },
  setTimeout: (fn, ms) => timers.push({ fn, ms }), setInterval() {},
  storage: { get: (k, f) => (store.has(k) ? store.get(k) : f), set: (k, v) => store.set(k, v) },
  os: { notify: n => calls.os.push(n), openExternal: async u => (calls.external.push(u), true) },
  files: { writeText: async (...a) => (calls.files.push(a), { ok: true }) }
})
const area = id => regs.find(r => r.id === id)
for (const id of ['controller', 'header', 'console', 'doc', 'foot-left', 'foot-right', 'wiki']) {
  const el = document.createElement('div'); el.id = id; document.body.appendChild(el)
  await act(async () => createRoot(el).render(area(id).render()))
}
const $ = id => document.getElementById(id)
const button = (scope, text) => [...$(scope).querySelectorAll('button')].find(b => b.textContent.trim() === text || b.getAttribute('aria-label') === text)
const click = async (scope, text) => { const b = button(scope, text); assert.ok(b, `no button "${text}" in ${scope}`); await act(async () => b.click()) }
const run = async id => act(async () => area(`cmd-${id}`).data.run())
const wait = ms => act(() => new Promise(r => setTimeout(r, ms)))
const tests = []
const test = (name, fn) => tests.push([name, fn])

test('first run applies the theme in dark mode and remembers the old one', async () => {
  assert.deepEqual(calls.theme, ['scp-foundation']); assert.deepEqual(calls.mode, ['dark']); assert.equal(store.get('previousTheme'), 'vsc-tokyo-night')
})
test('chats already present at load are not logged as incidents', async () => {
  await act(() => T.poll()); assert.equal(T.$s.get().log.length, 0); assert.match($('console').textContent, /PERSONNEL FILES · 01/)
})
test('a chat that has just gone idle gets the first stamp', async () => {
  assert.match($('doc').textContent, /DATA EXPUNGED/); assert.doesNotMatch($('doc').textContent, /TOP SECRET/)
})
test('events drive working, breach, notification and recontained', async () => {
  const ev = async (type, payload) => act(async () => events[type]({ session_id: 'a', payload }))
  await ev('message.start'); assert.match($('foot-right').textContent, /OBS 01/)
  await ev('approval.request'); assert.match($('foot-right').textContent, /BREACH 01/); assert.equal(calls.os.length, 1)
  assert.ok(!calls.os[0].body.includes('Alpha'), 'chat title must stay out of the OS notification')
  assert.match($('header').textContent, /CONTAINMENT BREACH/)
  await ev('tool.start'); assert.match($('foot-right').textContent, /BREACH 00/)
  await ev('message.complete', { status: 'complete' }); assert.match($('header').textContent, /THAUMIEL/)
  assert.match(T.$s.get().log.at(-1).text, /RECONTAINED/)
  await ev('message.start'); await ev('message.complete', { status: 'error' }); assert.match($('foot-right').textContent, /BREACH 01/)
  await ev('message.start'); await ev('message.complete', { status: 'complete' })
})
const ev = async (id, type, payload) => act(async () => events[type]({ session_id: id, payload }))
const files = () => [...$('console').querySelectorAll('[data-chat]')]
const fileText = id => files().find(f => f.dataset.chat === id).textContent
const press = async el => { assert.ok(el, 'element missing'); await act(async () => el.click()) }
const chat = (id, key, title) => ({ id, session_key: key, status: 'idle', title, preview: '', model: 'm', message_count: 1, last_active: 0, started_at: Date.now() / 1000 })
test('a new chat is fetched at once and keeps its number', async () => {
  rows.push({ ...chat('b', 'key-b', 'Beta'), status: 'working' })
  const before = timers.length
  await ev('b', 'message.start')
  const fetch = timers.slice(before).find(t => t.ms === 300); assert.ok(fetch, 'no immediate fetch')
  await act(async () => fetch.fn())
  assert.match(fileText('b'), /S-02/)
})
test('urgent chats move to the top without changing number', async () => {
  assert.deepEqual(files().map(f => f.dataset.chat), ['b', 'a'])
  await ev('a', 'approval.request')
  assert.deepEqual(files().map(f => f.dataset.chat), ['a', 'b']); assert.match(fileText('a'), /S-01[\s\S]*WAITING/); assert.match(fileText('b'), /S-02[\s\S]*WORKING/)
  assert.ok(!fileText('a').includes('ACK'), 'a pending question must not be dismissable')
  await ev('a', 'message.complete', { status: 'complete' })
})
test('the running tool and elapsed time are shown', async () => {
  await ev('b', 'tool.start', { name: 'terminal' }); assert.match(fileText('b'), /WORKING \d+s · terminal/)
  await ev('b', 'tool.complete', { name: 'terminal' }); assert.doesNotMatch(fileText('b'), /terminal/)
})
test('a stale poll still fills in titles and keys', async () => {
  const real = host.request
  host.request = async () => { await events['tool.start']({ session_id: 'c', payload: { name: 'x' } }); return { sessions: [...rows, chat('c', 'key-c', 'Gamma')] } }
  await ev('c', 'message.start'); await act(() => T.poll()); host.request = real
  const c = T.$live.get().find(r => r.id === 'c'); assert.equal(c.session_key, 'key-c'); assert.equal(c.status, 'working'); rows.push({ ...chat('c', 'key-c', 'Gamma'), status: 'working' })
})
test('acknowledge ends a failed breach without claiming recontainment', async () => {
  await ev('b', 'message.complete', { status: 'error' }); assert.match(fileText('b'), /FAILED/); assert.match($('foot-right').textContent, /BREACH 01/)
  const opened = calls.open.length
  await press([...files()[0].querySelectorAll('button')].find(b => b.textContent === 'ACK'))
  assert.match($('foot-right').textContent, /BREACH 00/); assert.match(T.$s.get().log.at(-1).text, /ACKNOWLEDGED/); assert.equal(calls.open.length, opened, 'ACK must not open the chat')
})
test('clicking a file or an incident opens that chat', async () => {
  await press(files().find(f => f.dataset.chat === 'b')); assert.equal(calls.open.at(-1), 'key-b')
  calls.open.length = 0
  await press($('console').querySelector('[data-incident]')); assert.deepEqual(calls.open, ['key-b'])
})
test('a chat with no key yet says it is pending', async () => {
  await ev('zz', 'message.start')
  await press(files().find(f => f.dataset.chat === 'zz')); assert.match(calls.toast.at(-1).message, /File pending/)
  await ev('zz', 'message.complete', { status: 'complete' }); await ev('c', 'message.complete', { status: 'complete' })
})
test('sections fold, stay folded in storage, and the site map is gone', async () => {
  const head = () => [...$('console').querySelectorAll('[aria-expanded]')].find(b => b.textContent.includes('PERSONNEL FILES'))
  await press(head()); assert.equal(files().length, 0); assert.equal(store.get('state').folded.files, true)
  await press(head()); assert.ok(files().length > 0)
  assert.doesNotMatch($('console').textContent, /SITE MAP/); assert.match($('console').textContent, /MACHINE: THIS COMPUTER/)
})
const askButton = (id, text) => [...$('console').querySelectorAll(`[data-ask="${id}"] button`)].find(b => b.textContent === text)
const askFor = async (id, extra) => ev(id, 'approval.request', { request_id: 'p1', command: 'rm -rf build\u202e', description: 'delete files', choices: ['once', 'deny', 'always'], ...extra })
const responds = () => calls.rpc.filter(c => c[0] === 'approval.respond')
const section = name => [...$('console').querySelectorAll('[aria-expanded]')].find(b => b.textContent.includes(name))
const typeIn = async (input, text) => { const set = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set; await act(async () => { set.call(input, text); input.dispatchEvent(new dom.window.Event('input', { bubbles: true })) }) }
test('approval shows the whole command and needs two separate clicks', async () => {
  replies['approval.respond'] = () => ({ status: 'resolved' })
  await askFor('a')
  const box = $('console').querySelector('[data-ask="a"]'); assert.ok(box)
  assert.equal(box.querySelector('pre').textContent, 'rm -rf build\\u{202e}')
  assert.ok(!askButton('a', 'ALWAYS'))
  const opened = calls.open.length
  await press(askButton('a', 'APPROVE ONCE')); assert.equal(responds().length, 0)
  await press(askButton('a', 'CONFIRM APPROVE')); assert.equal(responds().length, 0, 'double-click must not approve')
  await ev('a', 'tool.start', { name: 'other' }); assert.match(fileText('a'), /WAITING/, 'a parallel tool must not clear a pending approval')
  await wait(450); await press(askButton('a', 'CONFIRM APPROVE'))
  assert.deepEqual(responds().at(-1)[1], { session_id: 'a', request_id: 'p1', choice: 'once' })
  assert.equal($('console').querySelector('[data-ask]'), null); assert.equal(calls.open.length, opened)
  assert.match(T.$s.get().log.at(-1).text, /APPROVAL GRANTED/)
})
test('deny is one click and a failed send keeps the request', async () => {
  await askFor('a', { request_id: 'p2' }); await press(askButton('a', 'DENY'))
  assert.equal(responds().at(-1)[1].choice, 'deny')
  replies['approval.respond'] = () => { throw new Error('stale') }
  await askFor('a', { request_id: 'p3' }); const errors = calls.error.length
  await press(askButton('a', 'DENY')); assert.equal(calls.error.length, errors + 1); assert.ok($('console').querySelector('[data-ask="a"]'))
  calls.error.length = 0
  await ev('a', 'approval.settled', { prompt_id: 'p3' }); assert.equal($('console').querySelector('[data-ask]'), null)
})
test('file edits and empty commands cannot be approved from the panel', async () => {
  for (const extra of [{ request_id: 'p4', edit: { path: 'x' } }, { request_id: 'p5', command: '' }]) {
    await askFor('a', extra); assert.ok(!askButton('a', 'APPROVE ONCE')); assert.ok(askButton('a', 'OPEN CHAT'))
    await ev('a', 'approval.settled', { prompt_id: extra.request_id })
  }
  await askFor('a', { request_id: 'p6' }); await ev('a', 'message.complete', { status: 'complete' }); assert.equal($('console').querySelector('[data-ask]'), null)
})
test('search and filters narrow the files', async () => {
  const type = text => typeIn($('console').querySelector('input'), text)
  assert.ok(files().length >= 4); await type('beta'); assert.deepEqual(files().map(f => f.dataset.chat), ['b']); await type('')
  await ev('b', 'message.start'); await click('console', 'WORKING'); assert.deepEqual(files().map(f => f.dataset.chat), ['b'])
  await click('console', 'BREACH'); assert.match($('console').textContent, /NO FILES MATCH/); await click('console', 'ALL')
  await ev('b', 'message.complete', { status: 'complete' })
})
test('titles can be shown without hovering', async () => {
  const black = () => [...$('console').querySelectorAll('[data-chat="b"] span')].some(s => /^█+$/.test(s.textContent))
  assert.ok(black()); await run('options'); await click('controller', 'Black out titles and previews')
  assert.ok(!black()); assert.match(fileText('b'), /Beta/); await click('controller', 'Black out titles and previews'); await act(async () => T.$dialog.set(null))
})
test('text size changes the panel', async () => {
  const zoom = () => $('console').querySelector('[data-zoom]').style.zoom
  await run('options'); await click('controller', 'EXTRA LARGE'); assert.equal(String(zoom()), '1.3'); await click('controller', 'LARGE'); await act(async () => T.$dialog.set(null))
})
test('agent dock starts folded and keeps pinned profiles in view', async () => {
  const head = () => section('AGENT DOCK')
  assert.equal(head().getAttribute('aria-expanded'), 'false'); await press(head())
  const row = () => $('console').querySelector('[data-profile="default"]'); assert.ok(row())
  await press(row().querySelector('[aria-pressed]')); await press(head()); assert.ok(row(), 'pinned profile hidden when folded')
})
test('scheduled jobs load only when opened', async () => {
  const asked = () => calls.rpc.filter(c => c[0] === 'cron.manage').length
  assert.equal(asked(), 0)
  replies['cron.manage'] = () => ({ success: true, jobs: [{ job_id: 'j', name: 'nightly', next_run_at: '2026-11-27T02:00:00', enabled: true, last_error: 'boom' }] })
  await press(section('SCHEDULED JOBS'))
  assert.equal(asked(), 1); assert.match($('console').textContent, /NIGHTLY[\s\S]*NEXT 11\/27[\s\S]*LAST FAILED/)
})
test('settings page and welcome screen are registered and behave', async () => {
  assert.equal(calls.settings.length, 1)
  const el = document.createElement('div'); el.id = 'welcome-box'; document.body.appendChild(el)
  const view = createRoot(el)
  await act(async () => view.render(area('welcome').data.render({ sessionId: 'a' }))); assert.match(el.textContent, /AWAITING YOUR INSTRUCTIONS/)
  // a brand-new/untitled tab has no row yet in session.active_list; it should still show
  // the SCP standby screen instead of falling through to Hermes's default welcome screen
  await act(async () => view.render(area('welcome').data.render({ sessionId: 'unknown' }))); assert.match(el.textContent, /ON STANDBY/)
  await act(async () => view.render(calls.settings[0].render())); assert.match(el.textContent, /PANEL TEXT SIZE/)
  await act(async () => view.unmount())
})
test('empty-screen DOM patch rebrands the stock placeholder in place', async () => {
  // Hermes's own blank-chat screen is not reachable via any real plugin area,
  // so this patches it directly: find the stock "Hermes Agent" wordmark inside
  // the composer's subtree and rewrite it, scoped so it never touches other panes.
  const main = document.createElement('main')
  const textarea = document.createElement('textarea')
  const heading = document.createElement('div'); heading.textContent = 'Hermes Agent'
  const subtitle = document.createElement('div'); subtitle.textContent = 'Some placeholder copy'
  main.append(heading, subtitle, textarea)
  document.body.appendChild(main)
  T.brandEmptyScreen()
  assert.equal(heading.textContent, 'SCP FOUNDATION')
  assert.equal(heading.dataset.scpBranded, '1')
  assert.ok(heading.previousElementSibling?.dataset.scpEmblem, 'emblem inserted before the rebranded heading')
  assert.equal(subtitle.textContent, 'Some placeholder copy', 'unrelated text left untouched')
  // idempotent: re-running does not duplicate the emblem or touch an already-branded node
  T.brandEmptyScreen()
  assert.equal(main.querySelectorAll('[data-scp-emblem]').length, 1)
  main.remove()
})
test('a failed status check is explained and keeps the files', async () => {
  const real = host.request, before = files().length
  host.request = async () => { throw new Error('gateway busy') }
  await act(() => T.poll()); assert.equal(files().length, before); assert.match($('console').textContent, /STATUS CHECK FAILED: gateway busy/)
  host.request = real; await act(() => T.poll()); assert.doesNotMatch($('console').textContent, /STATUS CHECK FAILED/)
})
test('floor plan and meter follow the chats', async () => {
  const cell = id => $('console').querySelector(`[data-cell="${id}"]`)
  const meter = () => $('console').querySelector('[data-meter]').getAttribute('aria-valuetext')
  assert.ok(cell('a') && cell('b')); assert.equal(cell('a').dataset.sealed, 'false')
  await ev('a', 'clarify.request'); assert.equal(cell('a').dataset.sealed, 'true'); assert.equal(meter(), 'KETER')
  calls.open.length = 0; await press(cell('b')); assert.deepEqual(calls.open, ['key-b'])
})
test('alarm frame stays during a breach and the stamp lands when it ends', async () => {
  const q = c => document.querySelector(c)
  q('.scp-stamp')?.remove() // the stand-in timers never expire earlier stamps
  assert.ok(q('.scp-alarm')); assert.equal(q('.scp-stamp'), null)
  await ev('a', 'message.complete', { status: 'complete' })
  assert.equal(q('.scp-alarm'), null); assert.equal(q('.scp-stamp').textContent, 'RECONTAINED')
  await act(async () => timers.filter(t => t.ms === 2500).at(-1).fn()); assert.equal(q('.scp-stamp'), null)
  await ev('a', 'error'); await press([...files()[0].querySelectorAll('button')].find(b => b.textContent === 'ACK'))
  assert.equal(q('.scp-stamp').textContent, 'ACKNOWLEDGED')
})
test('effects off removes the frame and stops motion', async () => {
  await ev('a', 'clarify.request'); await run('options'); await click('controller', 'Visual effects (alarm frame, stamp, motion)')
  assert.equal(document.querySelector('.scp-alarm, .scp-stamp'), null); assert.ok(document.documentElement.hasAttribute('data-scp-still'))
  await ev('a', 'message.complete', { status: 'complete' }); assert.equal(document.querySelector('.scp-stamp'), null)
  await click('controller', 'Visual effects (alarm frame, stamp, motion)'); assert.ok(!document.documentElement.hasAttribute('data-scp-still')); await act(async () => T.$dialog.set(null))
})
test('each department has its own emblem', async () => {
  await run('options'); await click('controller', 'DEPARTMENT')
  const art = [...$('controller').querySelectorAll('svg')].map(s => s.innerHTML)
  assert.equal(art.length, 14); assert.equal(new Set(art).size, 14); await act(async () => T.$dialog.set(null))
})
test('later checks ask only a few profiles and keep the other chats', async () => {
  const real = host.request, names = Array.from({ length: 6 }, (_, i) => `p${i}`), asked = []
  T.setProfiles(names)
  const owned = chat('p0-chat', 'key-p0', 'Resting')
  host.request = async (m, params) => { asked.push(params.profile || ''); return { sessions: params.profile === 'p0' ? [...rows, owned] : rows } }
  await act(() => T.poll()); assert.equal(asked.length, 3)
  await act(() => T.poll()); await act(() => T.poll()); assert.ok(T.$live.get().some(r => r.id === 'p0-chat'), 'resting chat was dropped')
  asked.length = 0; host.request = async (m, params) => { asked.push(params.profile || ''); throw new Error('down') }
  await act(() => T.poll()); assert.equal(asked.length, 1)
  T.setProfiles(['default']); host.request = real; await act(() => T.poll())
})
test('all 14 departments apply their theme', async () => {
  for (let i = 0; i < 14; i++) await run('dept')
  assert.equal(new Set(calls.theme).size, 14); assert.equal(T.$s.get().dept, 0)
  await run('options'); await click('controller', 'DEPARTMENT'); await click('controller', 'MTF TACTICAL')
  assert.equal(calls.theme.at(-1), 'scp-mtf'); assert.equal(T.$dialog.get(), null)
})
test('clearance cycles 1 to 5', async () => { for (const n of [5, 1, 2, 3, 4]) { await run('cycle'); assert.equal(T.$s.get().level, n) } })
test('drill raises a breach and ends', async () => {
  await click('console', 'DRILL'); assert.match($('header').textContent, /CONTAINMENT BREACH/)
  const end = timers.find(t => t.ms === 20000); assert.ok(end); await act(async () => end.fn())
  assert.match(T.$s.get().log.at(-1).text, /DRILL COMPLETE/); assert.doesNotMatch($('header').textContent, /CONTAINMENT BREACH ·/)
})
test('report writes the incident file', async () => {
  await click('console', 'REPORT'); assert.equal(calls.files[0][0], 'data'); assert.match(calls.files[0][2], /DRILL COMPLETE/); assert.equal(calls.toast.at(-1).kind, 'success')
})
test('every options switch flips and persists', async () => {
  await run('options')
  for (const label of [...$('controller').querySelectorAll('[data-on]')].map(b => b.getAttribute('aria-label'))) {
    const before = button('controller', label).dataset.on
    await click('controller', label); assert.notEqual(button('controller', label).dataset.on, before, label)
    await click('controller', label)
  }
  assert.equal($('controller').querySelectorAll('[data-on]').length, 13)
  assert.ok(calls.mode.includes('light') && calls.mode.at(-1) === 'dark')
})
test('archive, article and dossier open', async () => {
  await run('archive'); await click('controller', 'INTERVIEW'); assert.match($('controller').textContent, /Describe what happened/)
  await run('article'); assert.match($('controller').textContent, /SPECIAL CONTAINMENT PROCEDURES/)
  await click('console', 'FILE'); assert.match($('controller').textContent, /TIME IN CONTAINMENT/)
})
test('restore returns the previous theme', async () => { await run('options'); await click('controller', 'RESTORE PREVIOUS THEME'); assert.equal(calls.theme.at(-1), 'vsc-tokyo-night') })
test('wiki opens articles in the browser and saves them', async () => {
  await click('wiki', 'SCP-001'); assert.equal(calls.external[0], 'https://scp-wiki.wikidot.com/scp-001')
  await click('wiki', '★'); assert.equal(T.$s.get().saved.length, 1)
})
test('dock and palette actions reach the app', async () => { await click('console', 'DEPLOY'); assert.deepEqual(calls.chat, ['default']); await run('wiki'); assert.equal(calls.nav.at(-1), '/scp-wiki') })
test('successful login finishes', async () => { await run('login'); await wait(4200); assert.match($('controller').textContent, /WELCOME, RESEARCHER/); await click('controller', 'CONTINUE'); assert.equal(T.$dialog.get(), null) })
test('failed login accepts the typed command', async () => {
  await run('loginfail'); await wait(4300)
  const command = $('controller').textContent.match(/\$ (sudo .+?--force)/)[1]
  const input = $('controller').querySelector('input'); assert.ok(input)
  const set = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set
  await act(async () => { set.call(input, command); input.dispatchEvent(new dom.window.Event('input', { bubbles: true })) })
  await act(async () => { input.form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })) })
  await wait(3200); assert.match($('controller').textContent, /ROOT SHELL ACQUIRED[\s\S]*WELCOME/)
})
test('desktop returns to the SCP theme after a terminal skin switch', async () => {
  const before = calls.theme.length
  activeTheme.name = 'scp-term-foundation'
  await run('cycle')
  assert.ok(calls.theme.length > before); assert.equal(calls.theme.at(-1), 'scp-mtf')
})
test('sounds played and no errors raised', async () => { assert.ok(played.length > 10); assert.deepEqual(calls.error, []) })
test('every shortcut is unique', async () => {
  const keys = regs.filter(r => r.id.startsWith('key-')).flatMap(r => r.data.defaults)
  assert.equal(keys.length, 9); assert.equal(new Set(keys).size, 9)
})

let failed = 0
for (const [name, fn] of tests) {
  try { await fn(); console.log('PASS', name) } catch (e) { failed++; console.log('FAIL', name, '::', e.message.split('\n').slice(0, 4).join(' | ')) }
}
console.log(`${tests.length - failed}/${tests.length} passed`)
process.exit(failed ? 1 : 0)
