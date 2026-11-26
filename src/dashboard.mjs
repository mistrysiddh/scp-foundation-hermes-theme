// Writes one web dashboard theme per department from the built plugin's own data.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const src = readFileSync(new URL('../dist/plugin.js', import.meta.url), 'utf8')
const data = n => JSON.parse(src.match(new RegExp(`^const ${n} = (.*)$`, 'm'))[1])
const depts = data('DEPTS'), themes = data('THEMES')
const out = fileURLToPath(new URL('../dist/dashboard-themes', import.meta.url))
mkdirSync(out, { recursive: true })

const rgba = (hex, a) => `rgba(${[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(', ')}, ${a})`

depts.forEach((d, i) => {
  const t = themes[i], c = t.darkColors
  const theme = {
    name: d.theme, label: t.label, description: t.description,
    // "midground" is the dashboard's main text colour
    palette: {
      background: c.background, midground: c.foreground, foreground: { hex: '#ffffff', alpha: 0 },
      warmGlow: rgba(c.primary, 0.22), noiseOpacity: 0.35
    },
    typography: { fontMono: t.typography.fontMono, fontSans: t.typography.fontSans, fontUrl: t.typography.fontUrl },
    layout: { radius: '0', density: 'comfortable' },
    colorOverrides: Object.fromEntries([
      'card', 'cardForeground', 'popover', 'popoverForeground', 'primary', 'primaryForeground', 'secondary', 'secondaryForeground',
      'muted', 'mutedForeground', 'accent', 'accentForeground', 'destructive', 'destructiveForeground', 'border', 'input', 'ring'
    ].map(k => [k, c[k]]))
  }
  // JSON is valid YAML, so no YAML library is needed
  writeFileSync(`${out}/${d.theme}.yaml`, JSON.stringify(theme, null, 2) + '\n')
})
console.log('dashboard themes', depts.length)
