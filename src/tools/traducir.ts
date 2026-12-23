// .traducir: traduce texto a más de 30 idiomas. Responde con la burbuja de texto enriquecido (traducción + tabla de otros idiomas).
import { card } from '../../core/style.js'
import { log, errMsg } from '../../core/logger.js'
import { getContext } from '../../core/utils.js'
import { enviarRespuestaRica } from '../owner/codigo.js'
import type { Plugin } from '../../core/types.js'

const MAX_CARACTERES = 1200
const MAX_EXTRAS_CARACTERES = 300
const ESPERA_MS = 4000
const esperas = new Map<string, number>()

const IDIOMAS: Record<string, [string, string]> = {
  es: ['Español', 'espanol castellano spanish'], en: ['Inglés', 'ingles english'], pt: ['Portugués', 'portugues portuguese'],
  fr: ['Francés', 'frances french'], it: ['Italiano', 'italiano italian'], de: ['Alemán', 'aleman german deutsch'],
  ja: ['Japonés', 'japones japanese'], ko: ['Coreano', 'coreano korean'], 'zh-CN': ['Chino', 'chino chinese mandarin zh'],
  ru: ['Ruso', 'ruso russian'], ar: ['Árabe', 'arabe arabic'], hi: ['Hindi', 'hindi'], tr: ['Turco', 'turco turkish'],
  nl: ['Neerlandés', 'holandes neerlandes dutch'], pl: ['Polaco', 'polaco polish'], sv: ['Sueco', 'sueco swedish'],
  no: ['Noruego', 'noruego norwegian'], da: ['Danés', 'danes danish'], fi: ['Finés', 'fines finnish'], el: ['Griego', 'griego greek'],
  he: ['Hebreo', 'hebreo hebrew'], uk: ['Ucraniano', 'ucraniano ukrainian'], ro: ['Rumano', 'rumano romanian'], cs: ['Checo', 'checo czech'],
  hu: ['Húngaro', 'hungaro hungarian'], id: ['Indonesio', 'indonesio indonesian'], vi: ['Vietnamita', 'vietnamita vietnamese'],
  th: ['Tailandés', 'tailandes thai'], ca: ['Catalán', 'catalan'], gl: ['Gallego', 'gallego galician'], eu: ['Euskera', 'euskera vasco basque'],
  la: ['Latín', 'latin'], fa: ['Persa', 'persa farsi persian'], sw: ['Suajili', 'suajili swahili'], tl: ['Filipino', 'filipino tagalo tagalog']
}
const CODIGOS_SEGUROS = new Set(['en', 'es', 'pt', 'fr', 'it', 'ja', 'ko', 'ru', 'ar', 'hi', 'tr', 'nl', 'pl', 'sv', 'vi', 'th', 'uk', 'zh'])
const EXTRAS = ['en', 'es', 'pt', 'fr', 'it', 'de', 'ja']

const normalizar = (t: string) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
const nombreDe = (c: string) => IDIOMAS[c]?.[0] || String(c || '').toUpperCase() || 'Detectado'
const baseDe = (c: string) => String(c || '').split('-')[0]

const ALIAS = new Map<string, string>()
for (const [codigo, [nombre, alias]] of Object.entries(IDIOMAS)) {
  for (const a of alias.split(' ')) ALIAS.set(a, codigo)
  ALIAS.set(normalizar(nombre), codigo)
}

function idioma(token: string): string | null {
  const t = normalizar(token)
  if (!t) return null
  if (ALIAS.has(t)) return ALIAS.get(t)!
  if (CODIGOS_SEGUROS.has(t)) return t === 'zh' ? 'zh-CN' : t
  return null
}

function analizar(args: string[], citado: string) {
  const tk = args.filter(Boolean)
  let destino: string | null = null
  let texto = tk.join(' ')
  if (tk.length >= 2 && /^(a|al|en|to|into)$/i.test(tk[0]) && idioma(tk[1])) {
    destino = idioma(tk[1])
    texto = tk.slice(2).join(' ')
  } else if (tk.length >= 1 && idioma(tk[0])) {
    destino = idioma(tk[0])
    texto = tk.slice(1).join(' ')
  } else {
    const m = texto.match(/^([\s\S]+?)\s+(?:al|a|en|to|into)\s+(\S+)$/i)
    if (m && idioma(m[2])) { destino = idioma(m[2]); texto = m[1] }
  }
  return { destino, texto: (texto.trim() || citado).trim() }
}

interface Traduccion { texto: string; origen: string; romDestino: string }

async function json(url: string): Promise<any> {
  const res = await fetch(url, { signal: AbortSignal.timeout(12_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

async function traducirGoogle(texto: string, tl: string, sl = 'auto'): Promise<Traduccion> {
  const data = await json(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sl}&tl=${tl}&dt=t&dt=rm&q=${encodeURIComponent(texto)}`)
  const segs: any[] = Array.isArray(data?.[0]) ? data[0] : []
  const traduccion = segs.map(s => (typeof s?.[0] === 'string' && typeof s?.[1] === 'string' ? s[0] : '')).join('')
  if (!traduccion.trim()) throw new Error('respuesta vacía')
  const rom = segs.filter(s => s && s[0] == null && (s[2] || s[3]))
  return { texto: traduccion, origen: typeof data?.[2] === 'string' ? data[2] : sl, romDestino: rom.map(s => s[2]).filter(Boolean).join(' ') }
}

async function traducirRespaldo(texto: string, tl: string, sl = 'auto'): Promise<Traduccion> {
  const par = `${sl === 'auto' ? 'Autodetect' : sl}|${tl}`
  const data = await json(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(texto)}&langpair=${encodeURIComponent(par)}`)
  const t = data?.responseData?.translatedText
  if (!t || /MYMEMORY WARNING/i.test(t)) throw new Error('respaldo sin resultado')
  return { texto: t, origen: sl === 'auto' ? '' : sl, romDestino: '' }
}

async function traducir(texto: string, tl: string, sl = 'auto'): Promise<Traduccion> {
  try {
    return await traducirGoogle(texto, tl, sl)
  } catch (err) {
    log.warn('Traductor: falló Google, se usa el respaldo:', errMsg(err))
    return traducirRespaldo(texto, tl, sl)
  }
}

export default {
  name: 'traducir', aliases: ['traduce', 'translate', 'tr'], category: 'Tools', description: 'Traducir texto a más de 30 idiomas', usage: '<idioma> <texto>',
  async run({ sock, from, sender, msg, args, reply, usedPrefix: p }) {
    const cx = getContext(msg)
    const citado = cx.quotedMessage?.conversation || cx.quotedMessage?.extendedTextMessage?.text || cx.quotedMessage?.imageMessage?.caption || cx.quotedMessage?.videoMessage?.caption || ''
    const { destino: pedido, texto } = analizar(args, citado)

    if (!texto) {
      return reply(card({
        emoji: '🌐', title: 'TRADUCTOR',
        story: 'Traduce texto a más de 30 idiomas.',
        lines: [`⧼✏️⧽ *Uso*:: ${p}traducir <idioma> <texto>`, `⧼💡⧽ *Ejemplo*:: ${p}traducir ingles buenos días`],
        tip: 'Sin idioma traduce a español (o a inglés si el texto ya está en español). También puedes responder a un mensaje.'
      }))
    }
    if (texto.length > MAX_CARACTERES) return reply(`⚠️ El texto es muy largo (máximo ${MAX_CARACTERES} caracteres).`)
    const falta = (esperas.get(sender) || 0) + ESPERA_MS - Date.now()
    if (falta > 0) return reply(`⏳ Espera ${Math.ceil(falta / 1000)}s antes de traducir de nuevo.`)
    esperas.set(sender, Date.now())

    await sock.sendMessage(from, { react: { text: '🌐', key: msg.key } }).catch(() => {})

    let destino = pedido || 'es'
    let r: Traduccion
    try {
      r = await traducir(texto, destino)
      if (!pedido && baseDe(r.origen) === 'es') {
        destino = 'en'
        r = await traducir(texto, destino, 'es')
      }
    } catch (err) {
      log.warn('Error en .traducir:', errMsg(err))
      return reply('❌ No pude traducir ahora mismo. Intenta de nuevo en unos segundos.')
    }
    const origen = r.origen || 'auto'

    let extras: { c: string; texto: string }[] = []
    if (texto.length <= MAX_EXTRAS_CARACTERES) {
      const otros = EXTRAS.filter(c => c !== destino && c !== baseDe(origen)).slice(0, 4)
      const listos = await Promise.allSettled(otros.map(c => traducirGoogle(texto, c).then(x => ({ c, texto: x.texto }))))
      extras = listos.flatMap(x => (x.status === 'fulfilled' ? [x.value] : []))
    }

    const principal = [`*🌐 ${nombreDe(origen)} → ${nombreDe(destino)}*`, '', r.texto, ...(r.romDestino ? ['', `_${r.romDestino}_`] : [])].join('\n')
    const subs: Record<string, any>[] = [{ messageType: 2, messageText: principal }]
    if (extras.length) {
      const filas = [['Idioma', 'Traducción'], ...extras.map(x => [nombreDe(x.c), x.texto])]
      subs.push({ messageType: 4, tableMetadata: { rows: filas.map((items, i) => ({ items, isHeading: i === 0 })) } })
    }
    if (await enviarRespuestaRica(sock, from, subs)) return

    await reply(card({
      emoji: '🌐', title: 'TRADUCTOR',
      lines: [`*${nombreDe(origen)} → ${nombreDe(destino)}*::`, `> ${r.texto}`, ...(r.romDestino ? ['', `_${r.romDestino}_`] : []), ...extras.flatMap(x => ['', `*${nombreDe(x.c)}*:: ${x.texto}`])]
    }))
  }
} satisfies Plugin
