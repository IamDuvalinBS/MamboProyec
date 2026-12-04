import { formatTime } from './utils.js'

// Formato de las tarjetas (mismo estilo del bot anterior)
export const SEPARATOR = '╼┉✦┉╍✦┉╍✦┉╍✦┉╍✦╾'

interface CardOptions {
  emoji?: string
  title: string
  subtitle?: string
  story?: string
  lines?: string[]
  tip?: string | string[]
}

export function card({ emoji = '✿', title, subtitle, story, lines = [], tip }: CardOptions): string {
  const out = [`⧼${emoji}⧽ \`\`\`##\`\`\` *${title}*`]
  if (subtitle) out.push(`     ➥ ${subtitle}`)
  out.push('')
  if (story) out.push(`> ${story}`, '')
  out.push(...lines)
  if (tip) out.push('', ...[tip].flat().map(l => `> ${l}`))
  return out.join('\n').trimEnd()
}

export const warn = (text: string) => `⚠️ ${text}`
export const denied = (text: string) => `🚫 ${text}`
/** Mensaje de espera (cooldown) con el tiempo restante en ms */
export const waitText = (ms: number) => `⏳ Este comando se encuentra en espera. Tiempo restante: *${formatTime(ms)}*.`
