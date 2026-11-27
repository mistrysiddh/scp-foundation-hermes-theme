
const ID = 'scp-foundation'
const h = React.createElement
const MONO = "'JetBrains Mono', ui-monospace, Consolas, monospace"
const DRILL_MS = 20000
const NOTICE_MS = 12000
const KEEP = 80

// ---- state ------------------------------------------------------------------

const DEF = {
  level: 4, dept: 0, drill: 0, log: [], saved: [], recent: [], folded: {}, favorites: [], textSize: 1.15,
  opts: { sounds: true, login: true, stamps: true, notices: true, lockdown: true, compact: false, paper: false, watermark: false, notify: true, redact: true, approve: true, welcome: true, effects: true }
}
const $s = atom({ ...DEF })
const $live = atom([])      // live sessions from session.active_list
const $breach = atom({})    // runtime id -> true
const $done = atom({})      // runtime id -> true
const $dialog = atom(null)  // { kind, ...props }
const $now = atom(Date.now())
const $dismissed = atom({})
const $tool = atom({})      // runtime id -> name of the running tool
const $problem = atom('')  // why the last status check failed
const $asks = atom({})      // runtime id -> approvals waiting on the user (memory only, never stored)
let ctx = null
let themeApi = null

function patch(next) {
  const s = { ...$s.get(), ...next }
  $s.set(s)
  ctx.storage.set('state', s)
}
const opts = () => ({ ...DEF.opts, ...$s.get().opts })
const dept = () => DEPTS[$s.get().dept] || DEPTS[0]
const level = () => $s.get().level
const two = n => String(n).padStart(2, '0')
const clock = at => {
  const d = new Date(at)
  return `${d.getHours() % 12 || 12}:${two(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`
}
const drilling = () => $s.get().drill > 0 && Date.now() - $s.get().drill < DRILL_MS

function unitOf(address) {
  let n = 0
  for (const ch of String(address)) n = (n * 31 + ch.charCodeAt(0)) >>> 0
  const [code, full, nick] = MTF[n % MTF.length]
  return { code, full, nick }
}

const players = new Map()
function sfx(name) {
  if (!opts().sounds) return
  const key = name === 'breach' || name === 'contained' ? `${name}-${$s.get().dept}` : name
  const src = SOUNDS[key]
  if (!src) return
  let a = players.get(key)
  if (!a) players.set(key, (a = new Audio(src)))
  a.currentTime = 0
  a.play().catch(() => {}) // autoplay can be refused before the first click
}

function record(text, tone, sound, row) {
  const log = $s.get().log
  const n = log.reduce((m, e) => Math.max(m, e.n || 0), 0) + 1
  const link = row ? { chat: row.id, key: row.session_key } : {}
  patch({ log: [...log, { n, text, tone, at: Date.now(), ...link }].slice(-KEEP) })
  if (sound) sfx(sound)
}

const BUSY = ['working', 'streaming', 'starting', 'resuming']
const statusOf = row =>
  $breach.get()[row.id] || row.status === 'waiting' ? 'blocked'
    : BUSY.includes(row.status) ? 'working'
      : $done.get()[row.id] ? 'done' : 'idle'

const breachCount = () => $live.get().filter(r => statusOf(r) === 'blocked').length + (drilling() ? 1 : 0)
const isLockdown = () => opts().lockdown && breachCount() > 0

function classify() {
  const st = $live.get().map(statusOf)
  const n = x => st.filter(v => v === x).length
  if (n('blocked') >= 3) return { name: 'APOLLYON', tone: 'red' }
  if (n('blocked') || drilling()) return { name: 'KETER', tone: 'red' }
  if (n('working')) return { name: 'EUCLID', tone: 'amber' }
  if (n('done')) return { name: 'THAUMIEL', tone: 'violet' }
  return { name: 'SAFE', tone: 'green' }
}

const STAMP = {
  working: ['UNDER OBSERVATION', 'amber'], blocked: ['BREACH', 'red'],
  done: ['RECONTAINED', 'green'], idle: ['CONTAINED', 'dim']
}

// colours: surfaces follow the app theme, accents follow the department
function tone(name) {
  const t = { amber: '#d9a21b', green: '#6f9a52', violet: '#9d86e0', dim: 'var(--ui-text-tertiary, #7b7f7c)' }
  if (name === 'red') return isLockdown() ? '#ff4040' : dept().pal.red
  return t[name] || 'inherit'
}
function paperPal() {
  if (isLockdown()) return { paper: '#2a0b0e', ink: '#ffd9d9', ink2: '#d98c8c' }
  if (opts().paper) return { paper: '#d6d6cf', ink: '#0c0d0d', ink2: '#3a3d3c' }
  return dept().pal
}

function useAll() {
  useValue($s); useValue($live); useValue($breach); useValue($done); useValue($now); useValue($tool); useValue($asks); useValue($problem)
}

// a chat keeps the number it was first given for as long as the app runs
const numbers = new Map()
function numberOf(id) {
  if (!numbers.has(id)) numbers.set(id, numbers.size + 1)
  return numbers.get(id)
}
const RANK = { blocked: 0, working: 1, done: 2, idle: 3 }
const byUrgency = rows => [...rows].sort((a, b) => RANK[statusOf(a)] - RANK[statusOf(b)] || numberOf(a.id) - numberOf(b.id))
const findRow = id => $live.get().find(r => r.id === id || r.session_key === id)

const since = new Map() // chat id -> { at, exact: false when it was already like that at first sight }
function ago(ms) {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${two(m % 60)}m`
}
function activityOf(r) {
  const st = statusOf(r)
  const word = st === 'blocked' ? (r.status === 'waiting' ? 'WAITING' : 'FAILED') : st === 'working' ? 'WORKING' : 'IDLE'
  const t = since.get(r.id)
  const time = t ? ` ${ago($now.get() - t.at)}${t.exact ? '' : '+'}` : ''
  const tool = st === 'working' || st === 'blocked' ? $tool.get()[r.id] : ''
  return `${word}${time}${tool ? ` · ${tool}` : ''}`
}

// ---- actions ----------------------------------------------------------------

function applyTheme() {
  if (!requestTheme(dept().theme)) host.notifyError(new Error(dept().theme), 'SCP theme not found')
}
function setDept(n) {
  patch({ dept: n })
  applyTheme()
  paintWatermark()
  sfx('tick')
}
const cycleDept = () => setDept(($s.get().dept + 1) % DEPTS.length)
const cycleLevel = () => { patch({ level: (level() % 5) + 1 }); sfx('tick'); host.notify({ kind: 'info', message: `Clearance level ${level()}` }) }
function setOpt(k, v) {
  patch({ opts: { ...opts(), [k]: v } })
  if (k === 'paper') themeApi?.setMode(v ? 'light' : 'dark')
  if (k === 'watermark') paintWatermark()
  if (k === 'effects') { paintMotion(); if (!v) clearOverlays() }
}
function drill() {
  if (drilling()) return
  patch({ drill: Date.now() })
  record('DRILL: SIMULATED CONTAINMENT BREACH AT SITE-19. THIS IS ONLY A DRILL.', 'red', 'breach')
  ctx.setTimeout(() => {
    patch({ drill: 0 })
    record('DRILL COMPLETE. ALL SUBJECTS RECONTAINED. THANK YOU FOR YOUR COMPLIANCE.', 'green', 'contained')
  }, DRILL_MS)
}
async function report() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const lines = [
    `${dept().org} · INCIDENT REPORT`, new Date().toLocaleString(), `CLEARANCE LEVEL ${level()}`, '',
    ...$s.get().log.map(e => `#${e.n}  ${new Date(e.at).toLocaleString()}  ${e.text}`), '', 'SECURE. CONTAIN. PROTECT.'
  ]
  const name = `incident-report-${stamp}.txt`
  try {
    const res = await ctx.files?.writeText('data', name, lines.join('\n'))
    if (!res?.ok) throw new Error(res?.error || 'file access unavailable')
    sfx('stamp')
    host.notify({ kind: 'success', message: `Report filed in the plugin data folder: ${name}` })
  } catch (e) {
    host.notifyError(e, 'Report not written')
  }
}
const open = (kind, props = {}) => {
  if (kind === 'archive') sfx('archive')
  $dialog.set({ kind, ...props })
}
// a chat seen only through events has no stored key yet, so ask for it before giving up
async function openChat(id, savedKey) {
  let key = findRow(id)?.session_key || savedKey
  if (!key) {
    await poll()
    key = findRow(id)?.session_key
  }
  if (!key) return host.notify({ kind: 'info', message: 'File pending: Hermes has not listed this chat yet. Try again in a moment.' })
  host.openSession(key).catch(e => host.notifyError(e, 'Could not open file'))
}
// clears a failed chat's breach; a pending question cannot be acknowledged away
function acknowledge(r) {
  $breach.set(without($breach.get(), r.id))
  since.set(r.id, { at: Date.now(), exact: true })
  record(`BREACH ACKNOWLEDGED: ${whoIs(r)}.`, 'amber', 'tick', r)
}

let watermarkEl = null
function paintWatermark() {
  watermarkEl?.remove()
  watermarkEl = null
  if (!opts().watermark) return
  watermarkEl = document.createElement('style')
  watermarkEl.textContent = `:root[data-hermes-theme^="scp-"] [data-chat-surface]{background-image:url("${watermarkImage()}");background-repeat:no-repeat;background-position:center;background-size:contain}`
  document.head.appendChild(watermarkEl)
}

const listProfiles = () => host.profiles.list().then(r => r?.profiles || [])
let profileNames = []
const warned = new Set()
function warnOnce(what, e) {
  if (warned.has(what)) return
  warned.add(what)
  console.warn(`[scp-foundation] ${what}: ${e?.message || e}`)
}

function newRow(id, status) {
  const now = Date.now() / 1000
  return { id, session_key: '', status, title: '', preview: '', model: '', message_count: 0, last_active: now, started_at: now }
}

// the active profile is asked every time; the others take turns, to go easy on the backend
const PER_CHECK = 2
const seen = new Map() // profile -> chat ids it last reported
let turn = 0
function dueProfiles() {
  if (!primed || profileNames.length <= PER_CHECK) return profileNames
  const due = Array.from({ length: PER_CHECK }, (_, i) => profileNames[(turn + i) % profileNames.length])
  turn = (turn + PER_CHECK) % profileNames.length
  return due
}

async function liveRows() {
  if (!profileNames.length) profileNames = await listProfiles().then(l => l.map(p => p.name)).catch(e => { warnOnce('profile list', e); return [] })
  const rows = new Map()
  let failure = ''
  let answered = 0
  const due = dueProfiles()
  for (const params of [{}, ...due.map(profile => ({ profile }))]) {
    try {
      const res = await host.request('session.active_list', params, 8000)
      for (const r of res?.sessions || []) rows.set(r.id, r)
      if (params.profile) seen.set(params.profile, (res?.sessions || []).map(r => r.id))
      answered += 1
      // after a reload, show the first chats at once instead of waiting for every profile
      if (!primed && !$live.get().length && rows.size) applyRows([...rows.values()])
    } catch (e) {
      failure = String(e?.message || e)
      warnOnce('live sessions', e)
      if (!params.profile) break // a backend that cannot answer at all is not asked ten more times
    }
  }
  // chats of profiles not asked this time stay as the panel last knew them
  const resting = new Set(profileNames.filter(p => !due.includes(p)).flatMap(p => seen.get(p) || []))
  for (const r of $live.get()) if (resting.has(r.id) && !rows.has(r.id)) rows.set(r.id, r)
  $problem.set(answered ? '' : failure)
  // when nothing answered, the previous picture is better than an empty one
  if (!answered && failure) for (const r of $live.get()) rows.set(r.id, r)
  for (const [id, busy] of Object.entries(host.state.busyBySession.get() || {})) {
    if (!busy) continue
    const r = rows.get(id)
    if (!r) rows.set(id, newRow(id, 'working'))
    else if (r.status === 'idle') rows.set(id, { ...r, status: 'working' })
  }
  return [...rows.values()]
}

const whoIs = r => `${unitOf(r.id).code} “${(r.title || 'UNTITLED').slice(0, 40).toUpperCase()}”`

function alertBreach(r) {
  if (!opts().notify) return
  // the app only shows this while you are away from Hermes; the chat title stays out of the OS notification
  ctx.os.notify({
    title: `${dept().org}: containment breach`,
    body: `Subject ${unitOf(r.id).code} needs your attention.`,
    onActivate: () => openChat(r.id, r.session_key)
  })
}

// the one place a status change is noticed, whether it came from an event or a poll
let primed = false
const idleSince = new Map() // chat id -> ms it was first seen idle
function applyRows(rows, mark) {
  const before = new Map($live.get().map(r => [r.id, statusOf(r)]))
  mark?.()
  $live.set(rows)
  for (const r of rows) {
    numberOf(r.id)
    const was = before.get(r.id)
    const now = statusOf(r)
    if (now === 'working' || now === 'blocked') idleSince.delete(r.id)
    else if (!idleSince.has(r.id)) idleSince.set(r.id, Date.now())
    if (was === now) continue
    // remember when this status began; at first load the true start is unknown
    since.set(r.id, { at: Date.now(), exact: was !== undefined || primed })
    if (now === 'blocked') {
      record(`CONTAINMENT BREACH: ${whoIs(r)} REQUIRES ATTENTION.`, 'red', 'breach', r)
      alertBreach(r)
    } else if (!primed) continue // chats already running at load are not new incidents
    else if (now === 'working') {
      if (was !== 'blocked') record(`${whoIs(r)} IS UNDER OBSERVATION.`, 'amber', null, r)
    } else if (was === 'working' || was === 'blocked') {
      $done.set({ ...$done.get(), [r.id]: true })
      record(`${whoIs(r)} RECONTAINED.`, 'green', 'contained', r)
    }
  }
}

const without = (map, id) => { const next = { ...map }; delete next[id]; return next }
function setStatus(id, status, failed) {
  const rows = $live.get()
  const found = rows.some(r => r.id === id)
  const next = found ? rows.map(r => (r.id === id ? { ...r, status } : r)) : [...rows, newRow(id, status)]
  applyRows(next, () => {
    $breach.set(failed ? { ...$breach.get(), [id]: true } : without($breach.get(), id))
    if (status === 'working') $done.set(without($done.get(), id))
  })
  if (!found) ctx.setTimeout(() => void poll(), 300) // fetch the new chat's title and key
}

// an answer overtaken by an event still carries titles and keys worth keeping
function fillDetails(fresh) {
  const byId = new Map(fresh.filter(r => r.session_key).map(r => [r.id, r]))
  $live.set($live.get().map(r => (byId.has(r.id) ? { ...byId.get(r.id), status: r.status } : r)))
}

let polling = false
let checkedAt = 0
const RETRY_MS = 60000 // wait longer after a failed check
function scheduledCheck() {
  if (document.visibilityState !== 'visible') return
  if ($problem.get() && Date.now() - checkedAt < RETRY_MS) return
  void poll()
}
let eventSeq = 0
async function poll() {
  if (polling) return
  polling = true
  checkedAt = Date.now()
  try {
    const seq = eventSeq
    const rows = await liveRows()
    // an event that arrived while asking is newer than this answer
    if (seq === eventSeq) { applyRows(rows); primed = true } else fillDetails(rows)
  } catch (e) { warnOnce('poll', e) } finally { polling = false }
}

function addAsk(id, p, profile) {
  const promptId = p.request_id || p.prompt_id
  if (!promptId) return
  const list = $asks.get()[id] || []
  if (list.some(a => a.id === promptId)) return
  const ask = {
    id: promptId, profile, command: String(p.command || ''), description: String(p.description || ''),
    choices: Array.isArray(p.choices) ? p.choices : [], edit: Boolean(p.edit)
  }
  $asks.set({ ...$asks.get(), [id]: [...list, ask] })
}
function dropAsk(id, promptId) {
  const list = ($asks.get()[id] || []).filter(a => a.id !== promptId)
  $asks.set(list.length ? { ...$asks.get(), [id]: list } : without($asks.get(), id))
}
// only "once" and "deny" are offered here; standing permissions are given in the chat itself
async function decide(r, ask, choice) {
  try {
    const res = await host.request('approval.respond', { session_id: r.id, request_id: ask.id, choice, ...(ask.profile ? { profile: ask.profile } : {}) })
    dropAsk(r.id, ask.id)
    if (res?.status === 'already_resolved' || res?.resolved === 0) return host.notify({ kind: 'info', message: 'That request was already answered.' })
    record(`APPROVAL ${choice === 'deny' ? 'DENIED' : 'GRANTED'}: ${whoIs(r)}.`, choice === 'deny' ? 'amber' : 'green', 'stamp', r)
  } catch (e) {
    host.notifyError(e, 'Decision not sent. Answer it in the chat.')
  }
}
// control and direction characters are spelled out so a command cannot disguise itself
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g
const visible = text => String(text).replace(HIDDEN, c => `\\u{${c.charCodeAt(0).toString(16)}}`)

function watchEvents() {
  const on = (type, handle) => ctx.onEvent(type, e => {
    if (!e.session_id || e.replayed) return
    eventSeq += 1
    primed = true
    handle(e.session_id, e.payload || {}, e)
  })
  const idle = id => $tool.set(without($tool.get(), id))
  const over = id => { idle(id); $asks.set(without($asks.get(), id)) }
  on('message.start', id => { over(id); setStatus(id, 'working') })
  on('message.complete', (id, p) => { over(id); setStatus(id, 'idle', p.status === 'error') })
  on('error', id => { over(id); setStatus(id, 'idle', true) })
  for (const type of ['clarify.request', 'sudo.request', 'secret.request']) on(type, id => setStatus(id, 'waiting'))
  on('approval.request', (id, p, e) => {
    addAsk(id, p, e.profile)
    setStatus(id, 'waiting')
  })
  for (const type of ['approval.settled', 'approval.cancelled']) on(type, (id, p) => dropAsk(id, p.prompt_id || p.request_id))
  // a tool running again means the question was answered, unless an approval is still listed
  const resume = id => { if (!$asks.get()[id] && $live.get().some(r => r.id === id && r.status === 'waiting')) setStatus(id, 'working') }
  on('tool.start', (id, p) => { $tool.set({ ...$tool.get(), [id]: String(p.name || '') }); resume(id) })
  on('tool.complete', id => { idle(id); resume(id) })
}

// ---- small parts --------------------------------------------------------------

const mono = (extra = {}) => ({ fontFamily: MONO, ...extra })
const label = (text, style = {}) => h('span', { style: mono({ fontSize: 10, ...style }) }, text)

function Btn({ onClick, title, children, active, style }) {
  return h('button', {
    type: 'button', title, onClick,
    style: mono({
      fontSize: 10, fontWeight: 800, padding: '3px 8px', cursor: 'pointer', whiteSpace: 'nowrap',
      border: `1px solid ${active ? tone('red') : 'currentColor'}`, background: active ? tone('red') : 'transparent',
      color: active ? dept().pal.onRed : 'inherit', ...style
    })
  }, children)
}

// black bar until hovered; hovering declassifies only at sufficient clearance
function Redact({ text, need = 1 }) {
  const [over, setOver] = useState(false)
  useValue($s)
  const l = level()
  const off = !opts().redact
  const shown = off || l >= 5 || (over && l >= need)
  return h('span', {
    title: off ? String(text || '') : l >= 5 ? 'DECLASSIFIED' : l >= need ? 'CLASSIFIED: hover to declassify' : `INSUFFICIENT CLEARANCE: LEVEL ${need} REQUIRED`,
    onMouseEnter: () => setOver(true), onMouseLeave: () => setOver(false),
    onClick: () => { if (!off && l < need) sfx('denied') },
    style: mono({
      display: 'inline-block', maxWidth: 'min(220px, 100%)', boxSizing: 'border-box', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', verticalAlign: 'bottom',
      padding: '0 5px', fontWeight: 700, background: '#050606', color: shown ? '#d6d6cf' : '#050606'
    })
  }, shown ? text || '████████' : '█'.repeat(Math.min(24, Math.max(4, String(text || '').length))))
}

function Stamp({ status, blink }) {
  const [text, c] = STAMP[status]
  return h('span', {
    className: blink && status === 'blocked' ? 'scp-blink' : undefined,
    style: mono({ fontSize: 9.5, fontWeight: 800, color: tone(c), border: `1px solid ${tone(c)}`, padding: '0 4px', whiteSpace: 'nowrap' })
  }, text)
}

function Emblem({ size, color, index }) {
  useValue($s)
  const art = insignia((DEPTS[index] || dept()).theme) || EMBLEM
  return h('span', {
    style: { width: size, height: size, flex: 'none', display: 'inline-block', color },
    dangerouslySetInnerHTML: { __html: art } // bundled SVG, not user input
  })
}

// ---- header pane --------------------------------------------------------------

function Header() {
  useAll()
  const cwd = useValue(host.state.cwd)
  const focused = useValue(host.state.focusedSessionId)
  const p = paperPal()
  const [width, setWidth] = useState(1200)
  const box = useRef(null)
  useEffect(() => {
    if (!box.current || typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    watch.observe(box.current)
    return () => watch.disconnect()
  }, [])
  const compact = opts().compact || width < 1000
  const d = new Date($now.get())
  const day = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 86400000)
  const current = findRow(focused)
  const num = current ? numberOf(current.id) : 0
  const cls = classify()
  const breaches = breachCount()
  const field = (name, value) => h('div', { style: { display: 'flex', flexDirection: 'column', gap: 2 } },
    label(name, { color: p.ink2, fontSize: 9.5 }), value)
  const big = { fontSize: 15, fontWeight: 800 }
  return h('div', { ref: box, style: { display: 'flex', height: '100%', background: p.paper, color: p.ink, overflow: 'auto' } },
    h('div', { className: breaches ? 'scp-blink' : undefined, style: { width: 6, flex: 'none', background: tone('red') } }),
    h('div', { style: { display: 'flex', flex: 1, flexWrap: 'wrap', alignContent: 'safe center', alignItems: 'center', columnGap: compact ? 12 : 22, rowGap: 4, padding: '4px 12px', minWidth: 0 } },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
        h(Emblem, { size: compact ? 24 : 40, color: p.ink }),
        h('div', { style: { display: 'flex', flexDirection: 'column' } },
          label(dept().org, { fontSize: compact ? 14 : 18, fontWeight: 800 }),
          !compact && label(dept().motto, { color: p.ink2, fontSize: 9.5 }))),
      field('ITEM #', h('button', { type: 'button', title: 'Open the Special Containment Procedures', onClick: () => open('article'), style: mono({ ...big, cursor: 'pointer', color: p.ink, textAlign: 'left' }) }, `SCP-${String(num).padStart(3, '0')}`)),
      field('OBJECT CLASS', label(cls.name, { ...big, color: opts().paper && cls.tone === 'amber' ? '#8a5d00' : tone(cls.tone) })),
      !compact && field('CONTAINMENT SITE', h('span', { style: { fontSize: 13 } }, h(Redact, { text: String(cwd || '').split(/[\\/]/).filter(Boolean).pop(), need: 3 }))),
      !compact && field('SPECIAL PROCEDURE', h('span', { style: { fontSize: 13 } }, h(Redact, { text: `TEST ${two(num)}`, need: 3 }))),
      h('span', { style: { flex: 1 } }),
      breaches > 0 && h('span', { className: 'scp-blink', style: mono({ background: tone('red'), color: '#fff', fontWeight: 800, fontSize: 12, padding: '5px 10px', whiteSpace: 'nowrap' }) }, `⚠ CONTAINMENT BREACH · ${two(breaches)}`),
      h(Btn, { onClick: () => open('dept'), title: 'Pick a department (Ctrl+Alt+T cycles)' }, `DEPT: ${dept().label}`),
      h(Btn, { onClick: cycleLevel, title: 'Click to change clearance (1-5)', style: { background: p.ink, color: p.paper } }, `CLEARANCE LEVEL ${level()}`),
      h(Btn, { onClick: () => open('options'), title: 'SCP options (Ctrl+Alt+O)' }, '⚙'),
      h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'flex-end' } },
        label(clock(d), { fontSize: 17, fontWeight: 800 }),
        !compact && label(`SITE-19 · DAY ${String(day).padStart(3, '0')}`, { color: p.ink2, fontSize: 9 }))))
}

// ---- console pane -------------------------------------------------------------

// a section with an id can be folded away, and stays that way
function Section({ id, title, right, children, startFolded, peek }) {
  useValue($s)
  const folded = Boolean(id && ($s.get().folded?.[id] ?? startFolded))
  const heading = { fontWeight: 800, letterSpacing: 1, color: tone('red') }
  return h('section', { style: { borderTop: '1px solid var(--ui-stroke-tertiary, #2a2d2d)', padding: '8px 10px' } },
    h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: folded ? 0 : 6 } },
      id ? h('button', {
        type: 'button', 'aria-expanded': !folded,
        onClick: () => patch({ folded: { ...$s.get().folded, [id]: !folded } }),
        style: mono({ fontSize: 10, cursor: 'pointer', textAlign: 'left', ...heading })
      }, `${folded ? '▸' : '▾'} ${title}`) : label(title, heading), right),
    folded ? peek : children)
}

function Ask({ r, ask, more }) {
  const [armed, setArmed] = useState(0)
  const [busy, setBusy] = useState(false)
  const complete = ask.command && !ask.edit && ask.choices.includes('once') && ask.choices.includes('deny')
  const send = async choice => {
    if (busy) return
    setBusy(true)
    await decide(r, ask, choice)
    setBusy(false)
  }
  // two separate clicks to approve; a double-click is ignored
  const approve = () => {
    if (!armed) return setArmed(Date.now())
    if (Date.now() - armed > 400) void send('once')
  }
  return h('div', { 'data-ask': r.id, style: { border: `1px solid ${tone('red')}`, padding: 6, margin: '4px 0 6px' } },
    h('div', null, label(`APPROVAL REQUIRED · S-${two(numberOf(r.id))}${more ? ` · ${more} MORE` : ''}`, { fontWeight: 800, color: tone('red') })),
    ask.description && h('div', { style: mono({ fontSize: 10, padding: '3px 0' }) }, visible(ask.description)),
    complete
      ? h('pre', { style: mono({ fontSize: 10.5, margin: '4px 0', padding: 6, whiteSpace: 'pre-wrap', wordBreak: 'break-all', userSelect: 'text', background: '#050606', color: '#e8e8e2' }) }, visible(ask.command))
      : h('div', { style: mono({ fontSize: 10, padding: '4px 0' }) }, 'Open the chat to review this request.'),
    h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
      complete && h(Btn, { onClick: () => void send('deny') }, 'DENY'),
      complete && h(Btn, { onClick: approve, active: Boolean(armed), title: 'Run this command once' }, armed ? 'CONFIRM APPROVE' : 'APPROVE ONCE'),
      h(Btn, { onClick: () => openChat(r.id) }, 'OPEN CHAT')))
}

function PersonnelFile({ r, focused }) {
  const u = unitOf(r.id)
  const st = statusOf(r)
  const here = r.id === focused || r.session_key === focused
  const go = () => openChat(r.id)
  const own = run => e => { e.stopPropagation(); run() }
  return h('div', {
    role: 'button', tabIndex: 0, 'data-chat': r.id, title: `Open “${r.title || 'Untitled'}”`,
    onClick: go,
    onKeyDown: e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go() } },
    style: { display: 'flex', gap: 8, padding: '5px 4px', cursor: 'pointer', borderBottom: '1px dashed var(--ui-stroke-tertiary, #2a2d2d)', borderLeft: `3px solid ${here ? 'currentColor' : 'transparent'}` }
  },
    h('div', { className: st === 'blocked' ? 'scp-blink' : undefined, style: mono({ width: 30, height: 36, flex: 'none', border: `1px solid ${tone(STAMP[st][1])}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 9.5, fontWeight: 800 }) }, `S-${two(numberOf(r.id))}`),
    h('div', { style: { flex: 1, minWidth: 0 } },
      h('div', { style: mono({ fontWeight: 800, fontSize: 10, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }) }, `${u.code} ${u.nick.toUpperCase()}`),
      h('div', { style: { fontSize: 10 } }, h(Redact, { text: r.title || r.preview || 'UNTITLED', need: 2 })),
      h('div', null, h(Stamp, { status: st, blink: true })),
      h('div', { title: activityOf(r), style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, label(activityOf(r), { color: tone(st === 'blocked' ? 'red' : 'dim') }))),
    h('div', { style: { display: 'flex', flexDirection: 'column', gap: 3, alignSelf: 'center' } },
      $breach.get()[r.id] && r.status !== 'waiting' && h(Btn, { onClick: own(() => acknowledge(r)), title: 'Acknowledge this failed chat and end its breach' }, 'ACK'),
      h(Btn, { onClick: own(() => open('dossier', { id: r.id })), title: 'Personnel dossier' }, 'FILE')))
}

const FILTERS = { all: ['blocked', 'working', 'done', 'idle'], breach: ['blocked'], working: ['working'], idle: ['done', 'idle'] }

// short call signs: the display name, else the first word of the profile id (two words if that clashes)
function shortName(p, all) {
  if (p.display_name) return p.display_name
  const parts = String(p.name).split('-')
  const clash = all.some(o => o.name !== p.name && String(o.name).split('-')[0] === parts[0])
  return parts.slice(0, clash ? 2 : 1).join('-')
}
function Dock({ profiles, newChat }) {
  useValue($s)
  const favorites = $s.get().favorites || []
  const pinned = profiles.filter(p => favorites.includes(p.name))
  const toggle = name => patch({ favorites: favorites.includes(name) ? favorites.filter(n => n !== name) : [...favorites, name] })
  const botChat = p => host.openSession(p.canonical_session.resolved_id, { profile: p.name }).catch(e => host.notifyError(e, 'Could not open the bot chat'))
  const line = p => h('div', { key: p.name, 'data-profile': p.name, style: { display: 'flex', alignItems: 'center', gap: 6, padding: '2px 0' } },
    h('button', { type: 'button', 'aria-label': `Pin ${p.name}`, 'aria-pressed': favorites.includes(p.name), onClick: () => toggle(p.name), style: mono({ cursor: 'pointer', color: favorites.includes(p.name) ? tone('amber') : tone('dim') }) }, favorites.includes(p.name) ? '★' : '☆'),
    h('span', { title: p.name, style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, label(String(shortName(p, profiles)).toUpperCase())),
    p.canonical_session?.resolved_id && h(Btn, { onClick: () => void botChat(p), title: `Open the bot chat of ${p.name}` }, 'CHAT'),
    h(Btn, { onClick: () => newChat(p.name), title: `New chat with ${p.name}` }, 'DEPLOY'))
  const ordered = [...pinned, ...profiles.filter(p => !favorites.includes(p.name))]
  return h(Section, { id: 'dock', title: `AGENT DOCK · ${two(profiles.length)}`, startFolded: true, peek: pinned.map(line) }, ordered.map(line))
}

const when = iso => {
  const d = new Date(iso || '')
  return Number.isNaN(d.getTime()) ? '—' : `${d.getMonth() + 1}/${d.getDate()} ${clock(d)}`
}
function JobList() {
  const [state, setState] = useState({ loading: true, jobs: [] })
  const load = () => {
    setState(x => ({ ...x, loading: true }))
    host.request('cron.manage', { action: 'list', include_disabled: true }, 30000)
      .then(res => setState(res?.error ? { failed: String(res.error), jobs: [] } : { jobs: res?.jobs || [], stopped: res?.gateway_running === false }))
      .catch(e => { warnOnce('scheduled jobs', e); setState({ failed: String(e?.message || e), jobs: [] }) })
  }
  useEffect(() => { load() }, [])
  return h('div', null,
    h(Btn, { onClick: load }, state.loading ? 'LOADING…' : 'REFRESH'),
    state.failed && h('div', null, label(`SCHEDULE UNAVAILABLE: ${state.failed}`, { color: tone('red') })),
    state.stopped && h('div', null, label('SCHEDULER IS NOT RUNNING.', { color: tone('amber') })),
    state.jobs.map(j => {
      const bad = j.last_error || j.last_fire_error || j.last_delivery_error
      return h('div', { key: j.job_id, style: { padding: '4px 0', borderBottom: '1px dashed var(--ui-stroke-tertiary, #2a2d2d)' } },
        h('div', null, label(String(j.name || j.job_id).toUpperCase(), { fontWeight: 800 })),
        h('div', null, label(j.enabled === false ? 'PAUSED' : `NEXT ${when(j.next_run_at)}`, { color: tone(j.enabled === false ? 'amber' : 'dim') })),
        (j.last_status || bad) && h('div', { title: String(bad || '') }, label(`LAST ${String(bad ? 'FAILED' : j.last_status).toUpperCase()}`, { color: tone(bad ? 'red' : 'dim') })))
    }),
    !state.loading && !state.failed && !state.jobs.length && h('div', null, label('NO SCHEDULED JOBS.', { color: tone('dim') })))
}

function Console() {
  useAll()
  const focused = useValue(host.state.focusedSessionId)
  const gateway = useValue(host.state.gateway)
  const [places, setPlaces] = useState([])
  const [profiles, setProfiles] = useState([])
  useEffect(() => {
    host.connections().then(setPlaces).catch(() => setPlaces([]))
    host.request('profiles.list', { include_sessions: true }, 8000)
      .then(res => { if (!res?.profiles?.length) throw new Error('empty roster'); setProfiles(res.profiles) })
      .catch(() => listProfiles().then(setProfiles).catch(e => { warnOnce('agent dock', e); setProfiles([]) }))
  }, [gateway])
  const rows = $live.get()
  const compact = opts().compact
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const needle = query.trim().toLowerCase()
  const shown = byUrgency(rows).filter(r => {
    if (!FILTERS[filter].includes(statusOf(r))) return false
    const u = unitOf(r.id)
    return !needle || `${r.title} ${u.code} ${u.nick} s-${two(numberOf(r.id))}`.toLowerCase().includes(needle)
  })
  const newChat = profile => { try { host.newChat(profile) } catch (e) { host.notifyError(e, 'Could not start a chat') } }
  const log = $s.get().log
  const blocked = rows.filter(r => statusOf(r) === 'blocked').length
  const onlyHere = !places.length || (places.length === 1 && places[0].kind === 'local')

  return h('div', { style: { height: '100%', overflow: 'auto', fontSize: 11 } }, h('div', { 'data-zoom': '', style: { zoom: $s.get().textSize } },
    h('div', { style: { display: 'flex', gap: 6, padding: 10, flexWrap: 'wrap' } },
      h(Btn, { onClick: drill, active: drilling(), title: '20-second breach drill (Ctrl+Alt+D)' }, drilling() ? 'DRILL ●' : 'DRILL'),
      h(Btn, { onClick: report, title: 'Write an incident report (Ctrl+Alt+R)' }, 'REPORT'),
      h(Btn, { onClick: () => open('dept'), title: 'Departments' }, 'DEPT'),
      h(Btn, { onClick: () => open('archive'), title: 'Incident Archive' }, 'ARCHIVE'),
      h(Btn, { onClick: () => host.navigate('/scp-wiki'), title: 'Content Archives' }, 'WIKI')),
    h(Meter),
    h(Section, { id: 'map', title: 'SITE-19 FLOOR PLAN' }, h(FloorPlan, { rows, focused })),
    h(Section, { id: 'files', title: `PERSONNEL FILES · ${two(rows.length)}${blocked ? ` · ${two(blocked)} BREACH` : ''}`, right: h(Btn, { onClick: () => newChat() }, '+ NEW') },
      (rows.length >= 4 || query || filter !== 'all') && h('div', { style: { display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 6 } },
        h('input', { value: query, placeholder: 'SEARCH FILES', 'aria-label': 'Search files', onChange: e => setQuery(e.target.value), style: mono({ flex: '1 1 100%', background: 'transparent', color: 'inherit', border: '1px solid currentColor', fontSize: 10, padding: '3px 6px' }) }),
        Object.keys(FILTERS).map(k => h(Btn, { key: k, onClick: () => setFilter(k), active: filter === k }, k.toUpperCase()))),
      shown.map(r => {
        const waiting = opts().approve ? $asks.get()[r.id] : null
        return h(React.Fragment, { key: r.id },
          h(PersonnelFile, { r, focused }),
          waiting && h(Ask, { key: waiting[0].id, r, ask: waiting[0], more: waiting.length - 1 }))
      }),
      $problem.get() && h('div', null, label(`STATUS CHECK FAILED: ${$problem.get()}`, { color: tone('amber') })),
      !shown.length && label(rows.length ? 'NO FILES MATCH.' : 'NO ACTIVE PERSONNEL.', { color: tone('dim') })),
    !compact && h(Section, { id: 'incidents', title: 'RECENT INCIDENTS' },
      log.length ? log.slice(-4).reverse().map(e => h(Incident, { key: e.n, e, size: 10, oneLine: true }))
        : label('NO INCIDENTS ON RECORD.', { color: tone('dim') })),
    h(Dock, { profiles, newChat }),
    h(Section, { id: 'jobs', title: 'SCHEDULED JOBS', startFolded: true }, h(JobList)),
    onlyHere
      ? h('div', { style: { borderTop: '1px solid var(--ui-stroke-tertiary, #2a2d2d)', padding: '8px 10px' } }, label('MACHINE: THIS COMPUTER', { color: tone('dim') }))
      : h(Section, { id: 'machines', title: 'MACHINES' },
        places.map(c => h('div', { key: c.id, style: { display: 'flex', justifyContent: 'space-between' } },
          label(String(c.label || c.id).toUpperCase()), label(String(c.kind || '').toUpperCase(), { color: tone(c.primary ? 'green' : 'dim') }))))))
}

// an incident about a chat opens that chat; anything else opens the archive
function Incident({ e, size, oneLine }) {
  const clip = oneLine ? { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } : {}
  const go = () => {
    if (!e.chat) return open('archive')
    $dialog.set(null)
    openChat(e.chat, e.key)
  }
  return h('button', {
    type: 'button', 'data-incident': e.n, title: e.chat ? 'Open this chat' : 'Open the Incident Archive', onClick: go,
    style: mono({ display: 'block', width: '100%', textAlign: 'left', fontSize: size, padding: '1px 0', color: tone(e.tone), cursor: 'pointer', ...clip })
  }, `${oneLine ? '' : `#${e.n} `}${clock(e.at)} ${e.text}`)
}

// ---- composer banner: document header and stamps ------------------------------

function DocBanner() {
  useAll()
  const dismissed = useValue($dismissed)
  const info = useComposerSession()
  const focused = useValue(host.state.focusedSessionId)
  const sid = info?.sessionId || focused
  const rows = $live.get()
  const r = rows.find(x => x.id === sid || x.session_key === sid)
  if (!r) return null
  const st = statusOf(r)
  const u = unitOf(r.id)
  const age = Date.now() - (idleSince.get(r.id) ?? Date.now())
  const idleStamp = opts().stamps && st === 'idle' && r.message_count > 0 && dismissed[r.id] !== r.message_count
  return h('div', {
    style: mono({ display: 'flex', alignItems: 'center', gap: 10, padding: '4px 10px', fontSize: 10, whiteSpace: 'nowrap', overflow: 'hidden', background: st === 'blocked' ? '#3a1216' : 'transparent', color: st === 'blocked' ? '#ffd9d9' : 'inherit' })
  },
    h('b', null, `DOC-${String(numberOf(r.id)).padStart(3, '0')}`),
    h('span', null, 'SUBJECT: ', h(Redact, { text: r.title || 'UNTITLED', need: 2 })),
    h('span', { title: `${u.full} “${u.nick}”`, style: { border: '1px solid currentColor', padding: '0 4px' } }, `MTF ${u.code}`),
    st === 'blocked' && h('b', { className: 'scp-blink' }, '▲ COGNITOHAZARD · ATTENTION REQUIRED'),
    h('span', { style: { flex: 1 } }),
    idleStamp
      ? h('button', { type: 'button', title: 'Dismiss stamp', onClick: () => $dismissed.set({ ...$dismissed.get(), [r.id]: r.message_count }), style: mono({ color: tone('red'), border: `2px solid ${tone('red')}`, fontWeight: 800, padding: '0 6px', cursor: 'pointer' }) }, `${age < 120000 ? '[DATA EXPUNGED]' : age < 600000 ? 'CLASSIFIED' : 'TOP SECRET'} ✕`)
      : h(Stamp, { status: st, blink: true }))
}

// ---- status bar ---------------------------------------------------------------

function FooterLeft() {
  useAll()
  const [offset] = useState(() => Math.floor(Math.random() * 100))
  const log = $s.get().log
  const last = log[log.length - 1]
  const fresh = last && Date.now() - last.at < 60000
  const all = [...NOTICES, ...dept().notices]
  const n = all[(offset + Math.floor($now.get() / NOTICE_MS)) % all.length]
  const cls = classify()
  return h('span', { style: mono({ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 10, whiteSpace: 'nowrap', overflow: 'hidden', maxWidth: '45vw' }) },
    h('b', { style: { color: tone(cls.tone) } }, cls.name),
    fresh ? h('button', { type: 'button', onClick: () => open('archive'), style: mono({ color: tone(last.tone), cursor: 'pointer' }) }, last.text)
      : opts().notices && h('span', null, n.map((part, k) => h('span', { key: k }, ' ', typeof part === 'string' ? part : h(Redact, { text: part.r, need: 5 })))))
}
function FooterRight() {
  useAll()
  const st = $live.get().map(statusOf)
  return h('button', { type: 'button', onClick: () => open('archive'), title: 'Incident Archive', style: mono({ fontSize: 10, padding: '0 6px', cursor: 'pointer', whiteSpace: 'nowrap' }) },
    `SUBJECTS ${two(st.length)} · OBS ${two(st.filter(x => x === 'working').length)} · BREACH ${two(st.filter(x => x === 'blocked').length)} · L${level()}`)
}

// ---- dialogs ------------------------------------------------------------------

function Archive() {
  useAll()
  const [view, setView] = useState('log')
  const log = [...$s.get().log].reverse()
  return h('div', null,
    h('div', { style: { display: 'flex', gap: 6, marginBottom: 8 } },
      h(Btn, { onClick: () => setView('log'), active: view === 'log' }, 'LOG'),
      h(Btn, { onClick: () => setView('interview'), active: view === 'interview' }, 'INTERVIEW'),
      h(Btn, { onClick: report }, 'FILE REPORT')),
    h('div', { style: { maxHeight: '55vh', overflow: 'auto' } },
      log.map(e => view === 'log'
        ? h(Incident, { key: e.n, e, size: 11 })
        : h('div', { key: e.n, style: mono({ fontSize: 11, padding: '4px 0' }) },
          h('div', null, h('b', null, 'Dr. ████: '), `Describe what happened at ${clock(e.at)}.`),
          h('div', { style: { color: tone(e.tone) } }, h('b', null, `SUBJECT ${e.n}: `), e.text))),
      !log.length && label('NO INCIDENTS ON RECORD.')))
}

function Article() {
  useAll()
  const cwd = useValue(host.state.cwd)
  const model = useValue(host.state.model)
  const cls = classify()
  const part = (t, ...body) => h('div', { style: { marginTop: 10 } }, label(t, { fontWeight: 800 }), h('div', { style: mono({ fontSize: 12, lineHeight: 1.6 }) }, ...body))
  return h('div', null,
    part('OBJECT CLASS', h('b', { style: { color: tone(cls.tone) } }, cls.name)),
    part('SPECIAL CONTAINMENT PROCEDURES', 'The site at ', h(Redact, { text: cwd, need: 3 }), ` is to remain under continuous observation. ${$live.get().length} subject(s) are currently housed. In the event of a breach, staff must answer the pending request immediately.`),
    part('DESCRIPTION', 'The item is an interactive agent environment running on model ', h(Redact, { text: model, need: 4 }), '. Subjects read, write and execute. Researchers are advised to read what they approve.'))
}

function Dossier({ id }) {
  useAll()
  const r = $live.get().find(x => x.id === id)
  if (!r) return label('FILE EXPUNGED.')
  const u = unitOf(r.id)
  const mins = Math.max(0, Math.round((Date.now() / 1000 - r.started_at) / 60))
  const row = (k, v) => h('div', { style: { display: 'flex', gap: 10, padding: '3px 0' } }, label(k, { width: 150, flex: 'none', fontWeight: 800 }), h('div', { style: mono({ fontSize: 11, minWidth: 0 }) }, v))
  return h('div', null,
    row('DESIGNATION', `${u.code} ${u.full} “${u.nick}”`),
    row('STATUS', h(Stamp, { status: statusOf(r) })),
    row('SUBJECT', h(Redact, { text: r.title || 'UNTITLED', need: 2 })),
    row('MODEL', h(Redact, { text: r.model, need: 3 })),
    row('MESSAGES', String(r.message_count)),
    row('TIME IN CONTAINMENT', `${Math.floor(mins / 60)}h ${two(mins % 60)}m`),
    row('LAST STATEMENT', h(Redact, { text: r.preview, need: 4 })),
    h('div', { style: { marginTop: 10 } }, h(Btn, { onClick: () => { $dialog.set(null); openChat(r.id) } }, 'ENTER CELL')))
}

function DeptList() {
  useValue($s)
  return h('div', { style: { maxHeight: '60vh', overflow: 'auto' } },
    DEPTS.map((d, i) => h('button', { key: d.theme, type: 'button', onClick: () => { setDept(i); $dialog.set(null) }, style: mono({ display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '6px 4px', fontSize: 12, fontWeight: i === $s.get().dept ? 800 : 400, cursor: 'pointer', textAlign: 'left' }) },
      h(Emblem, { size: 24, color: d.pal.red, index: i }), d.label, i === $s.get().dept ? ' ◀' : '')))
}

const OPTION_ROWS = [
  ['sounds', 'Sounds'], ['login', 'Keycard login at start-up'], ['stamps', 'Stamps on idle chats'], ['notices', 'Rotating notices'],
  ['lockdown', 'Lockdown mode during breaches'], ['compact', 'Compact layout'], ['paper', 'Paper terminal (light)'], ['watermark', 'Emblem watermark'], ['notify', 'Windows alert on breach (while you are away)'],
  ['redact', 'Black out titles and previews'], ['approve', 'Approve or deny from the panel'], ['welcome', 'Welcome screen on empty chats'],
  ['effects', 'Visual effects (alarm frame, stamp, motion)']
]
const SIZES = [[1, 'NORMAL'], [1.15, 'LARGE'], [1.3, 'EXTRA LARGE']]
function Options() {
  useValue($s)
  return h('div', null,
    h('div', { style: { display: 'flex', gap: 6, alignItems: 'center', padding: '5px 0', flexWrap: 'wrap' } },
      label('PANEL TEXT SIZE', { fontSize: 12, marginRight: 6 }),
      SIZES.map(([v, text]) => h(Btn, { key: text, onClick: () => patch({ textSize: v }), active: $s.get().textSize === v }, text))),
    OPTION_ROWS.map(([k, text]) => h('div', { key: k, style: mono({ display: 'flex', justifyContent: 'space-between', padding: '5px 0', fontSize: 12 }) },
      text, h(Switch, { 'aria-label': text, checked: opts()[k], onCheckedChange: v => setOpt(k, v) }))),
    h('div', { style: { display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' } },
      h(Btn, { onClick: () => open('dept') }, 'DEPARTMENT'),
      h(Btn, { onClick: () => open('login', { fail: false }) }, 'REPLAY LOGIN'),
      h(Btn, { onClick: () => open('login', { fail: true }) }, 'FAILED LOGIN'),
      h(Btn, { onClick: restore }, 'RESTORE PREVIOUS THEME')))
}
function restore() {
  const prev = ctx.storage.get('previousTheme', null)
  $dialog.set(null)
  if (!prev || !requestTheme(prev)) return host.notify({ kind: 'info', message: 'No previous theme recorded. Pick one in Settings > Appearance.' })
  host.notify({ kind: 'success', message: `Restored theme ${prev}. Disable "SCP Foundation" in Capabilities > Plugins to remove the panels.` })
}

function bypassCommand() {
  const pick = a => a[Math.floor(Math.random() * a.length)]
  const hex = () => Math.floor(Math.random() * 65536).toString(16).padStart(4, '0')
  return `sudo ./${pick(['bypass', 'override', 'unlock', 'keyforge'])} --target ${pick(['auth.d', 'keycard.sys', 'door-ctl', 'site19-gate'])} --token ${hex()}-${hex()} --force`
}

// the boot-style console login: lines appear in turn; one start in ten fails
function Login({ fail }) {
  const [bad] = useState(() => fail ?? Math.random() < 0.1)
  const [command] = useState(bypassCommand)
  const [lines, setLines] = useState([])
  const [phase, setPhase] = useState('boot')
  const [typed, setTyped] = useState('')
  const tries = useRef(0)
  const timers = useRef([])
  const stopTimers = () => { timers.current.forEach(clearTimeout); timers.current = [] }
  const play = (steps, then) => {
    let at = 0
    for (const [wait, text, c, snd] of steps) {
      at += wait
      timers.current.push(setTimeout(() => { setLines(x => [...x, [text, c]].slice(-13)); sfx(snd || 'tick') }, at))
    }
    timers.current.push(setTimeout(then, at + 200))
  }
  const grant = head => play([
    ...head,
    [400, 'KEYCARD SCAN ▮▮▮▮▮▮▮▮  [ ACCESS GRANTED ]', 'green'],
    [300, 'IDENTITY: RESEARCHER ████████'], [300, `CLEARANCE: LEVEL ${level()}`],
    [350, 'ALL ACTIVITY ON THIS TERMINAL IS MONITORED.', 'dim'], [300, 'WELCOME, RESEARCHER.', null, 'login']
  ], () => setPhase('done'))
  useEffect(() => {
    setLines([])
    const head = [[150, 'FOUNDATION SECURE TERMINAL · BUILD 4.2.1', 'dim'], [250, 'SITE-19 ACCESS NODE · AUTHORIZED PERSONNEL ONLY', 'dim'], [450, 'login: researcher'], [400, 'password: ************'], [700, 'AUTHENTICATING …']]
    if (!bad) grant(head)
    else play([...head, [600, 'KEYCARD HASH MISMATCH · ERROR 0x7E3 · TRACE INITIATED', 'red', 'denied'], [350, 'ACCESS DENIED', 'red'], [600, 'MANUAL OVERRIDE REQUIRED. TYPE THIS COMMAND EXACTLY:', 'amber'], [300, `$ ${command}`, 'amber']], () => setPhase('bypass'))
    return stopTimers
  }, [])
  useEffect(() => {
    if (phase !== 'done') return
    const t = setTimeout(() => $dialog.set(null), 5000)
    return () => clearTimeout(t)
  }, [phase])
  // the typed command is only compared as text; nothing is ever executed
  const submit = e => {
    e.preventDefault()
    const norm = t => t.trim().replace(/\s+/g, ' ').toLowerCase()
    const ok = norm(typed) === norm(command)
    setTyped('')
    if (ok) { setPhase('boot'); return grant([[200, '[+] INJECTING PAYLOAD INTO AUTH DAEMON … done', 'green'], [500, '[+] ROOT SHELL ACQUIRED', 'green']]) }
    tries.current += 1
    sfx('denied')
    if (tries.current >= 3) { setPhase('boot'); return grant([[200, 'TRACE COMPLETE. FALLING BACK TO SAFE MODE.', 'amber']]) }
    setLines(x => [...x, [`COMMAND NOT RECOGNIZED (${tries.current}/3) · TRACE ${tries.current * 33}%`, 'red']].slice(-13))
  }
  return h('div', { style: { background: '#080909', color: '#d6d6cf', border: `2px solid ${dept().pal.red}`, padding: 18, minHeight: 360, display: 'flex', flexDirection: 'column', gap: 6 } },
    h('div', { style: mono({ fontSize: 13, fontWeight: 800 }) }, `${dept().org} · SECURE ACCESS`),
    lines.map(([t, c], i) => h('div', { key: i, style: mono({ fontSize: 12, color: c ? tone(c) : '#d6d6cf', userSelect: 'text' }) }, t)),
    phase === 'bypass' && h('form', { onSubmit: submit, style: { display: 'flex', gap: 8 } }, label('root@site-19:~#', { fontSize: 12 }),
      h('input', { autoFocus: true, value: typed, onChange: e => setTyped(e.target.value), spellCheck: false, style: mono({ flex: 1, background: '#111313', color: '#d6d6cf', border: `1px solid ${dept().pal.red}`, fontSize: 12, padding: '2px 6px' }) })),
    h('div', { style: { flex: 1 } }),
    h('div', { style: { display: 'flex', justifyContent: 'flex-end' } }, h(Btn, { onClick: () => $dialog.set(null) }, phase === 'done' ? 'CONTINUE' : 'SKIP (ESC)')))
}

const DIALOGS = {
  archive: ['INCIDENT ARCHIVE', Archive], article: ['SPECIAL CONTAINMENT PROCEDURES', Article], dossier: ['PERSONNEL DOSSIER', Dossier],
  dept: ['DEPARTMENTS', DeptList], options: ['SCP OPTIONS', Options], login: ['SECURE ACCESS', Login]
}

// ---- controller: lives in the title bar, which never unmounts -----------------

function Controller() {
  useAll()
  const dialog = useValue($dialog)
  themeApi = useTheme()
  useBreachEffects()
  const breaching = isLockdown()
  useEffect(() => {
    setAccentOverride(breaching ? '#ff4040' : null)
    if (breaching) sfx('klaxon')
  }, [breaching])
  useEffect(() => {
    // first run: remember what the user had, then apply the department theme
    if (ctx.storage.get('applied', false)) return
    ctx.storage.set('previousTheme', themeApi.themeName)
    ctx.storage.set('applied', true)
    applyTheme()
    themeApi.setMode(opts().paper ? 'light' : 'dark')
  }, [])
  // switching the terminal to an SCP skin also repaints the desktop with the skin's plainer colours
  const active = themeApi.themeName
  useEffect(() => {
    if (String(active).startsWith('scp-term-')) applyTheme()
  }, [active])
  const entry = dialog && DIALOGS[dialog.kind]
  return h(React.Fragment, null,
    h('button', { type: 'button', title: 'SCP options', onClick: () => open('options'), style: mono({ fontSize: 10, fontWeight: 800, padding: '0 8px', cursor: 'pointer', color: tone('red') }) }, 'SCP'),
    entry && h(Dialog, { open: true, onOpenChange: o => { if (!o) $dialog.set(null) } },
      h(DialogContent, { style: { maxWidth: 680 } },
        h(DialogHeader, null, h(DialogTitle, { style: mono({ fontSize: 13 }) }, `${entry[0]} · ${dept().org}`)),
        h(entry[1], { key: JSON.stringify(dialog), ...dialog }))))
}

// ---- Content Archives (SCP wiki) ----------------------------------------------

const wikiUrl = n => `https://scp-wiki.wikidot.com/scp-${n}`
function Wiki() {
  useValue($s)
  const [q, setQ] = useState('')
  const [start, setStart] = useState(0)
  const { saved, recent } = $s.get()
  const openFile = n => {
    patch({ recent: [n, ...$s.get().recent.filter(x => x !== n)].slice(0, 12) })
    sfx('archive')
    ctx.os.openExternal(wikiUrl(n)).then(ok => { if (!ok) host.notifyError(new Error(wikiUrl(n)), 'Could not open the browser') })
  }
  const toggle = n => patch({ saved: saved.includes(n) ? saved.filter(x => x !== n) : [...saved, n] })
  const pad = n => String(n).padStart(3, '0')
  const digits = q.replace(/\D/g, '')
  const nums = digits ? Array.from({ length: 999 }, (_, i) => pad(i + 1)).filter(n => n.includes(digits)).slice(0, 100)
    : Array.from({ length: 100 }, (_, i) => start + i).filter(n => n > 0).map(pad)
  const chip = n => h('span', { key: n, style: { display: 'inline-flex' } },
    h(Btn, { onClick: () => openFile(n), title: `Open SCP-${n} in your browser` }, `SCP-${n}`),
    h(Btn, { onClick: () => toggle(n), title: saved.includes(n) ? 'Unsave' : 'Save', active: saved.includes(n) }, '★'))
  const group = (title, list) => h(Section, { title }, h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } }, list.length ? list.map(chip) : label('NONE.')))
  return h('div', { style: { height: '100%', overflow: 'auto', padding: 16 } },
    h('div', { style: { display: 'flex', gap: 10, alignItems: 'center', marginBottom: 10 } }, h(Emblem, { size: 32, color: 'currentColor' }), label('CONTENT ARCHIVES · SERIES I', { fontSize: 16, fontWeight: 800 })),
    label('Articles open in your browser. Text on the SCP wiki is CC BY-SA 3.0.', { color: tone('dim') }),
    h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', margin: '10px 0' } },
      h('input', { value: q, placeholder: 'ITEM NUMBER', onChange: e => setQ(e.target.value), style: mono({ background: 'transparent', color: 'inherit', border: '1px solid currentColor', fontSize: 11, padding: '3px 6px', width: 130 }) }),
      Array.from({ length: 10 }, (_, i) => h(Btn, { key: i, onClick: () => { setQ(''); setStart(i * 100) }, active: !digits && start === i * 100 }, pad(i * 100 || 1)))),
    group('SAVED', saved), group('RECENT', recent), group('FILES', nums))
}

// ---- empty-screen DOM patch (no real plugin area replaces Hermes's own ----
// composer placeholder, so this rewrites it in place once rendered; scoped to
// the composer's own subtree to limit blast radius, and marks nodes it has
// already touched so it doesn't fight re-renders)
function emptyScreenRoot() {
  const composer = document.querySelector('textarea, [contenteditable="true"]')
  if (!composer) return null
  return composer.closest('main, [role="main"]') || composer.parentElement?.parentElement?.parentElement?.parentElement || null
}
function brandEmptyScreen() {
  if (!opts().welcome) return
  const root = emptyScreenRoot()
  if (!root) return
  for (const el of root.querySelectorAll('div, span, h1, h2')) {
    if (el.dataset.scpBranded || el.children.length) continue
    if ((el.textContent || '').trim().toLowerCase() !== 'hermes agent') continue
    el.dataset.scpBranded = '1'
    el.textContent = dept().org
    if (!el.previousElementSibling?.dataset?.scpEmblem) {
      const wrap = document.createElement('div')
      wrap.dataset.scpEmblem = '1'
      wrap.style.cssText = `display:flex;justify-content:center;margin-bottom:12px;color:${tone('red')}`
      wrap.innerHTML = EMBLEM // trusted: our own build-time SVG asset, not user input
      const svg = wrap.querySelector('svg')
      if (svg) { svg.style.width = '72px'; svg.style.height = '72px' }
      el.parentElement?.insertBefore(wrap, el)
    }
  }
}
let emptyScreenObserver = null
function watchEmptyScreen() {
  if (emptyScreenObserver) return
  let scheduled = false
  const run = () => { scheduled = false; try { brandEmptyScreen() } catch {} }
  emptyScreenObserver = new MutationObserver(() => { if (!scheduled) { scheduled = true; requestAnimationFrame(run) } })
  emptyScreenObserver.observe(document.body, { childList: true, subtree: true })
  run()
}

function Welcome({ sessionId }) {
  useAll()
  const r = findRow(sessionId)
  // bot chats have their own greeting; a brand-new/untitled tab has no row yet, so fall
  // back to a pending-session id instead of bailing to Hermes's default welcome screen
  if (!opts().welcome || (r && r.title === 'Bot Chat')) return null
  const rowId = r ? r.id : (sessionId || 'pending')
  const u = unitOf(rowId)
  const fileLine = r
    ? `FILE S-${two(numberOf(rowId))} OPENED · MTF ${u.code} “${u.nick.toUpperCase()}” ASSIGNED`
    : `MTF ${u.code} “${u.nick.toUpperCase()}” ON STANDBY`
  return h('div', { 'data-welcome': '', style: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: 32, textAlign: 'center' } },
    h(Emblem, { size: 96, color: tone('red') }),
    label(dept().org, { fontSize: 22, fontWeight: 800 }),
    label(dept().motto, { color: tone('dim'), fontSize: 11 }),
    label(fileLine, { fontSize: 12 }),
    label(`CLEARANCE LEVEL ${level()} · AWAITING YOUR INSTRUCTIONS`, { fontSize: 11 }))
}

// ---- registration -------------------------------------------------------------

export default {
  id: ID,
  name: 'SCP Foundation',
  description: 'Containment-console skin: 14 department themes, header and console panes, incident log, sounds, login screen.',
  register(c) {
    ctx = c
    const saved = ctx.storage.get('state', null)
    $s.set(saved ? { ...DEF, ...saved, drill: 0, opts: { ...DEF.opts, ...saved.opts } } : { ...DEF })

    for (const t of THEMES) ctx.register({ id: t.name, area: THEMES_AREA, data: t })

    const css = document.createElement('style')
    css.textContent = FX_CSS
    paintMotion()
    const hide = () => document.documentElement.toggleAttribute('data-scp-hidden', document.visibilityState === 'hidden')
    document.addEventListener('visibilitychange', hide)
    document.head.appendChild(css)
    ctx.onDispose(() => { document.removeEventListener('visibilitychange', hide); clearOverlays(); css.remove(); watermarkEl?.remove(); setAccentOverride(null); $dialog.set(null) })
    paintWatermark()

    ctx.register({ id: 'controller', area: TITLEBAR_AREAS.right, render: () => h(Controller) })
    ctx.register({ id: 'header', area: PANES_AREA, title: 'SCP', data: { placement: 'top', dock: { pane: 'workspace', pos: 'top' }, height: '104px' }, render: () => h(Header) })
    ctx.register({ id: 'console', area: PANES_AREA, title: 'Containment', data: { placement: 'right', width: '290px' }, render: () => h(Console) })
    ctx.register({ id: 'doc', area: COMPOSER_AREAS.top, render: () => h(DocBanner) })
    ctx.register({ id: 'foot-left', area: STATUSBAR_AREAS.left, order: 200, render: () => h(FooterLeft) })
    ctx.register({ id: 'foot-right', area: STATUSBAR_AREAS.right, order: 200, render: () => h(FooterRight) })
    ctx.register({ id: 'unit', area: SESSION_ROW_AREAS.leading, data: { render: ({ sessionId }) => h('span', { title: unitOf(sessionId).full, style: mono({ fontSize: 8.5, fontWeight: 800, opacity: 0.65 }) }, unitOf(sessionId).code) } })
    ctx.register({ id: 'wiki', area: ROUTES_AREA, data: { path: '/scp-wiki' }, render: () => h(Wiki) })
    ctx.register({ id: 'nav', area: SIDEBAR_NAV_AREA, data: { path: '/scp-wiki', label: 'Content Archives', codicon: 'archive' } })

    const commands = [
      ['cycle', 'Cycle clearance level', 'c', cycleLevel], ['archive', 'Incident archive', 'i', () => open('archive')],
      ['article', 'Containment procedures', 'p', () => open('article')], ['login', 'Replay login', 'l', () => open('login', { fail: false })],
      ['loginfail', 'Replay failed login', null, () => open('login', { fail: true })], ['drill', 'Breach drill', 'd', drill],
      ['report', 'File incident report', 'r', report], ['dept', 'Next department', 't', cycleDept],
      ['wiki', 'Content archives', 'w', () => host.navigate('/scp-wiki')], ['options', 'Options', 'o', () => open('options')]
    ]
    for (const [id, text, key, run] of commands) {
      ctx.register({ id: `cmd-${id}`, area: PALETTE_AREA, data: { id: `${ID}.${id}`, label: `SCP: ${text}`, keywords: ['scp', id], run } })
      ctx.register({ id: `key-${id}`, area: KEYBINDS_AREA, data: { id: `${ID}.${id}`, label: `SCP: ${text}`, defaults: key ? [`mod+alt+${key}`] : [], run } })
    }

    ctx.register({ id: 'welcome', area: 'chat.empty', data: { render: ({ sessionId }) => h(Welcome, { sessionId }) } })
    ctx.registerSettingsPage?.({ id: 'options', title: 'SCP Foundation', icon: 'shield', render: () => h('div', { style: { padding: 24, maxWidth: 640 } }, h(Options)) })

    watchEvents()
    watchEmptyScreen()
    ctx.onDispose(() => { emptyScreenObserver?.disconnect(); emptyScreenObserver = null })
    ctx.setInterval(scheduledCheck, 15000)
    ctx.setInterval(() => $now.set(Date.now()), 2000)
    void poll()

    // the login screen, once per app start
    ctx.setTimeout(() => {
      const started = String(Math.round(performance.timeOrigin))
      if (opts().login && ctx.storage.get('bootId', '') !== started) { ctx.storage.set('bootId', started); open('login') }
    }, 1500)
  }
}
