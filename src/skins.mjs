// Writes one terminal skin per department from the built plugin's own data.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const src = readFileSync(new URL('../dist/plugin.js', import.meta.url), 'utf8')
const data = n => JSON.parse(src.match(new RegExp(`^const ${n} = (.*)$`, 'm'))[1])
const depts = data('DEPTS'), themes = data('THEMES')
const out = fileURLToPath(new URL('../dist/skins', import.meta.url))
mkdirSync(out, { recursive: true })
depts.forEach((d, i) => {
  const t = themes[i], a = d.pal.red
  const name = d.theme.replace(/^scp-/, 'scp-term-')
  const palette = (p, ok, warn) => ({
    banner_border: a, banner_title: p.foreground, banner_accent: p.primary, banner_dim: p.mutedForeground, banner_text: p.foreground,
    ui_accent: p.primary, ui_label: p.mutedForeground, ui_ok: ok, ui_error: '#c8102e', ui_warn: warn,
    prompt: p.foreground, input_rule: p.primary, response_border: p.primary,
    status_bar_bg: p.card, status_bar_text: p.foreground, status_bar_strong: p.primary, status_bar_dim: p.mutedForeground,
    status_bar_good: ok, status_bar_warn: warn, status_bar_bad: '#d2691e', status_bar_critical: '#c8102e',
    session_label: p.primary, session_border: p.border, completion_menu_bg: p.popover, completion_menu_current_bg: p.accent,
    selection_bg: p.accent, shell_dollar: p.primary, voice_status_bg: p.card
  })
  const skin = {
    name, description: `SCP Foundation terminal · ${d.label}`,
    colors: palette(t.darkColors, '#6f9a52', '#d9a21b'),
    light_colors: palette(t.colors, '#3f6b27', '#8a5d00'),
    spinner: {
      waiting_faces: ['[■]', '[□]', '[▣]'], thinking_faces: ['[●]', '[○]', '[◉]'],
      thinking_verbs: ['containing', 'redacting', 'cross-referencing', 'reviewing the file', 'consulting O5', 'sealing the cell'],
      wings: [['⟪▲', '▲⟫'], ['⟪■', '■⟫']]
    },
    branding: {
      agent_name: 'Hermes Agent', welcome: `${d.org} secure terminal. ${d.motto}. Type your message or /help.`,
      goodbye: 'Session sealed. Secure. Contain. Protect.', response_label: ` ▣ ${d.org} `, prompt_symbol: '▶', help_header: '[ AUTHORIZED COMMANDS ]'
    },
    tool_prefix: '▌'
  }
  // JSON is valid YAML, so no YAML library is needed
  writeFileSync(`${out}/${name}.yaml`, JSON.stringify(skin, null, 2) + '\n')
})
console.log('skins', depts.length)
