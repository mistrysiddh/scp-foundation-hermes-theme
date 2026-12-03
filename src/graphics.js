
// ---- graphics: department emblems, floor plan, meter, alarm frame, stamp -------

// original insignia: [frame, glyph] on a 100 x 100 grid
const FRAMES = {
  ring: '<circle cx="50" cy="50" r="45"/><circle cx="50" cy="50" r="38" stroke-width="2" stroke-dasharray="3 6"/>',
  hex: '<path d="M50 4 90 27V73L50 96 10 73V27Z"/>',
  oct: '<path d="M31 5H69L95 31V69L69 95H31L5 69V31Z"/>',
  shield: '<path d="M50 4 90 17V50Q86 80 50 96Q14 80 10 50V17Z"/>',
  diamond: '<path d="M50 3 97 50 50 97 3 50Z"/>'
}
const INSIGNIA = {
  'scp-mtf': ['hex', '<path d="M30 56 50 38 70 56M30 70 50 52 70 70M50 20V28"/>'],
  'scp-ethics': ['ring', '<path d="M50 28V72M30 36H70M30 36 22 54H38ZM70 36 62 54H78ZM38 72H62"/>'],
  'scp-o5': ['ring', '<g fill="currentColor"><circle cx="50" cy="28" r="6"/><circle cx="71" cy="43" r="6"/><circle cx="63" cy="68" r="6"/><circle cx="37" cy="68" r="6"/><circle cx="29" cy="43" r="6"/></g><circle cx="50" cy="50" r="7"/>'],
  'scp-overwatch': ['oct', '<path d="M22 50Q50 22 78 50Q50 78 22 50Z"/><circle cx="50" cy="50" r="9" fill="currentColor"/>'],
  'scp-internal': ['shield', '<circle cx="50" cy="40" r="12"/><path d="M44 51 38 72H62L56 51"/>'],
  'scp-tactical': ['diamond', '<circle cx="50" cy="50" r="17"/><path d="M50 22V40M50 60V78M22 50H40M60 50H78"/>'],
  'scp-recovery': ['ring', '<path d="M32 42A20 20 0 0 1 68 40M68 27V41H54M68 58A20 20 0 0 1 32 60M32 73V59H46"/>'],
  'scp-security': ['shield', '<path d="M32 31H68V50Q66 66 50 74Q34 66 32 50ZM41 50 48 58 61 42"/>'],
  'scp-tech': ['oct', '<path d="M37 37H63V63H37ZM44 37V24M56 37V24M44 76V63M56 76V63M37 44H24M37 56H24M76 44H63M76 56H63"/>'],
  'scp-temporal': ['hex', '<path d="M34 27H66M34 73H66M37 27 63 73M63 27 37 73"/>'],
  'scp-disinfo': ['diamond', '<path d="M26 42H74V57H26ZM33 72 67 28"/>'],
  'scp-medical': ['ring', '<path d="M42 27H58V42H73V58H58V73H42V58H27V42H42Z"/>'],
  'scp-research': ['hex', '<path d="M41 26H59M44 26V45L30 72H70L56 45V26M37 60H63"/>']
}
// null for the Foundation itself, which keeps its original emblem
function insignia(theme) {
  const parts = INSIGNIA[theme]
  return parts && `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" style="width:100%;height:100%" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linejoin="round" stroke-linecap="round">${FRAMES[parts[0]]}${parts[1]}</svg>`
}
function watermarkImage() {
  const art = insignia(dept().theme)
  if (!art) return WATERMARK
  const faint = art.replace('style="width:100%;height:100%"', 'width="600" height="600" opacity="0.13"').replaceAll('currentColor', dept().pal.red)
  return `data:image/svg+xml,${encodeURIComponent(faint)}`
}

const THREAT = [['SAFE', 'green'], ['THAUMIEL', 'violet'], ['EUCLID', 'amber'], ['KETER', 'red'], ['APOLLYON', 'red']]
function Meter() {
  useAll()
  const name = classify().name
  const at = THREAT.findIndex(t => t[0] === name)
  const waiting = breachCount()
  return h('div', { 'data-meter': '', role: 'meter', 'aria-label': 'Containment level', 'aria-valuemin': 0, 'aria-valuemax': THREAT.length - 1, 'aria-valuenow': at, 'aria-valuetext': name, style: { padding: '2px 10px 10px' } },
    h('div', { style: { display: 'flex', justifyContent: 'space-between', marginBottom: 4 } },
      label(name, { fontWeight: 800, color: tone(THREAT[at][1]) }),
      label(waiting ? `${two(waiting)} NEED YOU` : 'NONE NEED YOU', { color: tone(waiting ? 'red' : 'dim') })),
    h('div', { style: { display: 'flex', gap: 3 } }, THREAT.map(([n, c], i) => h('span', {
      key: n, title: n, 'data-lit': String(i <= at),
      style: { flex: 1, height: 8 + i * 2, alignSelf: 'flex-end', border: `1px solid ${tone(c)}`, background: i <= at ? tone(c) : 'transparent', opacity: i <= at ? 1 : 0.35 }
    }))))
}

// cells are ordered by chat number so a chat never changes room
function FloorPlan({ rows, focused }) {
  const sorted = [...rows].sort((a, b) => numberOf(a.id) - numberOf(b.id))
  const size = Math.max(8, Math.ceil(sorted.length / 4) * 4)
  const cells = []
  for (let i = 0; i < size; i++) {
    if (i && i % 4 === 0) cells.push(h('div', { key: `hall-${i}`, className: 'scp-hall', style: { gridColumn: '1 / -1' } }))
    const r = sorted[i]
    if (!r) {
      cells.push(h('div', { key: `empty-${i}`, style: mono({ height: 46, border: '1px dashed var(--ui-stroke-tertiary, #2a2d2d)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 8, color: tone('dim') }) }, 'VACANT'))
      continue
    }
    const st = statusOf(r)
    const sealed = st === 'blocked' || drilling()
    const colour = sealed ? tone('red') : tone(STAMP[st][1])
    const here = r.id === focused || r.session_key === focused
    cells.push(h('button', {
      key: r.id, type: 'button', 'data-cell': r.id, 'data-sealed': String(sealed), className: sealed ? 'scp-cell scp-sealed' : 'scp-cell',
      title: `${r.title || 'Untitled'} · ${activityOf(r)}`, 'aria-label': `Cell S-${two(numberOf(r.id))}, ${STAMP[st][0]}`, onClick: () => openChat(r.id),
      style: { position: 'relative', overflow: 'hidden', height: 46, cursor: 'pointer', color: 'inherit', border: `${here ? 3 : 1}px solid ${here ? 'currentColor' : colour}`, background: st === 'idle' && !sealed ? 'transparent' : `color-mix(in srgb, ${colour} 22%, transparent)` }
    },
      h('span', { className: 'scp-door', style: { left: 0 } }), h('span', { className: 'scp-door', style: { right: 0 } }),
      h('span', { style: { position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center' } },
        label(`S-${two(numberOf(r.id))}`, { fontWeight: 800 }), label(unitOf(r.id).code, { fontSize: 8, color: colour }))))
  }
  return h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 3 } }, cells)
}

const FX_CSS = `
@keyframes scp-blink{50%{opacity:.35}}
.scp-blink{animation:scp-blink 1.2s ease-in-out infinite}
@keyframes scp-pulse{50%{opacity:.4}}
.scp-alarm{position:fixed;inset:0;pointer-events:none;z-index:2147483000;border:6px solid transparent;border-image:repeating-linear-gradient(45deg,#c8102e 0 14px,#111 14px 28px) 6;box-shadow:inset 0 0 38px rgba(200,16,46,.5);animation:scp-pulse 2.4s ease-in-out infinite}
@keyframes scp-slam{0%{opacity:0;transform:translate(-50%,-50%) rotate(-9deg) scale(1.8)}12%{opacity:1;transform:translate(-50%,-50%) rotate(-9deg) scale(1)}75%{opacity:1}100%{opacity:0;transform:translate(-50%,-50%) rotate(-9deg) scale(1)}}
.scp-stamp{position:fixed;left:50%;top:44%;transform:translate(-50%,-50%) rotate(-9deg);pointer-events:none;z-index:2147483001;white-space:nowrap;font:800 44px/1.1 'JetBrains Mono',Consolas,monospace;color:#7fb35c;border:7px double currentColor;padding:14px 28px;background:rgba(8,9,9,.86);animation:scp-slam 2.4s ease-out forwards}
.scp-door{position:absolute;top:0;bottom:0;width:0;background:repeating-linear-gradient(135deg,rgba(200,16,46,.85) 0 4px,rgba(10,10,10,.85) 4px 8px);transition:width .5s ease-in}
.scp-sealed .scp-door{width:17%}
.scp-hall{height:5px;background:repeating-linear-gradient(90deg,var(--ui-stroke-tertiary,#2a2d2d) 0 8px,transparent 8px 14px)}
:root[data-scp-still] .scp-blink{animation:none}
:root[data-scp-still] .scp-door{transition:none}
:root[data-scp-hidden] .scp-blink,:root[data-scp-hidden] .scp-alarm{animation-play-state:paused}
@media (prefers-reduced-motion:reduce){.scp-blink,.scp-alarm,.scp-stamp{animation:none!important}.scp-door{transition:none!important}}
`
const paintMotion = () => document.documentElement.toggleAttribute('data-scp-still', !opts().effects)

function overlay(className, text = '') {
  const el = document.createElement('div')
  el.className = className
  el.textContent = text
  el.setAttribute('aria-hidden', 'true')
  document.body.appendChild(el)
  return el
}
function clearOverlays() {
  document.querySelectorAll('.scp-alarm, .scp-stamp').forEach(el => el.remove())
}
// the frame stays while anything needs attention; the stamp lands once when the last breach ends
function useBreachEffects() {
  const count = breachCount()
  const on = opts().effects
  const before = useRef(0)
  const alarm = on && count > 0
  useEffect(() => {
    if (!alarm) return
    const el = overlay('scp-alarm')
    return () => el.remove()
  }, [alarm])
  useEffect(() => {
    const ended = before.current > 0 && count === 0
    before.current = count
    if (!ended || !on) return
    const last = $s.get().log.at(-1)?.text || ''
    const word = last.includes('ACKNOWLEDGED') ? 'ACKNOWLEDGED' : last.includes('RECONTAINED') ? 'RECONTAINED' : 'BREACH CLEARED'
    document.querySelectorAll('.scp-stamp').forEach(el => el.remove())
    const el = overlay('scp-stamp', word)
    ctx.setTimeout(() => el.remove(), 2500)
  }, [count])
}
