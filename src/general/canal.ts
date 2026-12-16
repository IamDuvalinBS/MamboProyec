import http from 'node:http'
import https from 'node:https'
import { lookup } from 'node:dns'
import { BlockList, isIP } from 'node:net'
import { card } from '../../core/style.js'
import { errMsg, log } from '../../core/logger.js'
import type { Plugin } from '../../core/types.js'

// .canal, .infogrupo, .pagina y .inspeccionar
// .canal <enlace>  -> información pública de un canal (dentro de un canal, sin enlace, muestra el actual)
const canal: Plugin = {
  name: 'canal',
  aliases: ['infocanal', 'canalinfo'],
  description: 'Información general de un canal de WhatsApp',
  usage: '<enlace del canal>',
  category: 'general',
  async run({ sock, from, text, reply, usedPrefix }) {
    const code = text.match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/i)?.[1]
    if (!code && !from.endsWith('@newsletter')) {
      return reply(`Uso: *${usedPrefix}canal https://whatsapp.com/channel/...*`)
    }
    try {
      const meta: any = code ? await sock.newsletterMetadata('invite', code) : await sock.newsletterMetadata('jid', from)
      if (!meta) return reply('❌ No encontré ese canal.')
      // Según la versión de la librería los datos vienen sueltos o dentro de thread_metadata
      const t = meta.thread_metadata ?? {}
      const nombre = t.name?.text ?? meta.name ?? 'Sin nombre'
      const desc = t.description?.text ?? meta.description ?? ''
      const subs = Number(t.subscribers_count ?? meta.subscribers)
      const creado = Number(t.creation_time ?? meta.creation_time)
      const verificado = String(t.verification ?? meta.verification ?? '').toUpperCase() === 'VERIFIED'
      const enlace = code ?? t.invite ?? meta.invite
      // WhatsApp no publica la lista de admins: solo la cantidad (normalmente si el bot es admin) y a veces el dueño
      const id = meta.id ?? from
      const admins = await sock.newsletterAdminCount?.(id).then(Number).catch(() => NaN)
      const dueno = String(meta.owner ?? t.owner ?? '')
      const rol = String(meta.viewer_metadata?.role ?? meta.viewerMetadata?.role ?? '').toUpperCase()
      const roles: Record<string, string> = { OWNER: 'dueño', ADMIN: 'admin', SUBSCRIBER: 'seguidor', GUEST: 'no lo sigue' }
      return reply(card({
        emoji: '📢',
        title: 'INFO DEL CANAL',
        lines: [
          `✦ Nombre: ${nombre}`,
          `✦ Seguidores: ${Number.isFinite(subs) ? subs.toLocaleString('es-MX') : 'no disponible'}`,
          `✦ Verificado: ${verificado ? 'sí ✅' : 'no'}`,
          `✦ Creado: ${creado ? new Date(creado * 1000).toLocaleDateString('es-MX', { timeZone: 'America/Mexico_City' }) : 'no disponible'}`,
          `✦ ID: ${id}`,
          `✦ Dueño: ${dueno ? '+' + dueno.split('@')[0].split(':')[0] + (dueno.endsWith('@lid') ? ' (ID oculto)' : '') : 'WhatsApp no lo muestra'}`,
          `✦ Admins: ${Number.isFinite(admins) ? admins : 'no disponible (el bot debe ser admin)'}`,
          `✦ Rol del bot: ${roles[rol] ?? 'desconocido'}`,
          ...(enlace ? [`✦ Enlace: https://whatsapp.com/channel/${enlace}`] : []),
          '',
          '📝 Descripción:',
          desc || 'Sin descripción'
        ]
      }))
    } catch (err) {
      log.warn('canal:', errMsg(err))
      return reply('❌ No pude obtener los datos. Revisa que el enlace esté bien.')
    }
  }
}

// ───── Páginas web: solo direcciones públicas (nadie puede usar el bot para ver la red del servidor) ─────
const privadas = new BlockList()
for (const [ip, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const) privadas.addSubnet(ip, bits)
const publica = (ip: string) => isIP(ip) === 4 && !privadas.check(ip)

// Se valida la IP al momento de conectar (solo IPv4)
const buscarIp = (host: string, opts: any, cb: any) => {
  lookup(host, { family: 4 }, (err, ip) => {
    if (err) return cb(err)
    if (!publica(ip)) return cb(new Error('dirección no permitida'))
    return opts?.all ? cb(null, [{ address: ip, family: 4 }]) : cb(null, ip, 4)
  })
}

interface Pagina { url: URL; estado: number; headers: Record<string, any>; html: string; ms: number }

function bajar(direccion: string, saltos = 0, inicio = Date.now()): Promise<Pagina> {
  return new Promise((resolve, reject) => {
    const url = new URL(direccion)
    if (!['http:', 'https:'].includes(url.protocol) || url.port || url.username || (isIP(url.hostname) && !publica(url.hostname)) || url.hostname.startsWith('[')) {
      return reject(new Error('dirección no permitida'))
    }
    const req = (url.protocol === 'https:' ? https : http).get(url, { lookup: buscarIp, signal: AbortSignal.timeout(10_000), headers: { 'User-Agent': 'MamboBot/2.0', Accept: 'text/html' } }, res => {
      const estado = res.statusCode ?? 0
      if (estado >= 300 && estado < 400 && res.headers.location) {
        res.destroy()
        if (saltos >= 4) return reject(new Error('demasiadas redirecciones'))
        return resolve(bajar(new URL(res.headers.location, url).href, saltos + 1, inicio))
      }
      const partes: Buffer[] = []
      let total = 0
      const fin = () => resolve({ url, estado, headers: res.headers, html: Buffer.concat(partes).toString('utf8'), ms: Date.now() - inicio })
      res.on('data', (b: Buffer) => {
        partes.push(b)
        total += b.length
        if (total > 1_000_000) { fin(); res.destroy() } // con 1 MB basta
      })
      res.on('end', fin)
      res.on('error', reject)
    })
    req.on('error', reject)
  })
}

const limpiar = (s = '') => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim().slice(0, 300)
const meta = (html: string, nombre: string) => {
  const etiqueta = (html.match(/<meta\b[^>]*>/gi) ?? []).find(t => new RegExp(`(name|property)=["']${nombre}["']`, 'i').test(t))
  return limpiar(etiqueta?.match(/content=(["'])(.*?)\1/is)?.[2])
}
const titulo = (html: string) => limpiar(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]) || meta(html, 'og:title') || 'Sin título'
const contar = (html: string, re: RegExp) => (html.match(re) ?? []).length

const TECNOLOGIAS: [string, RegExp][] = [
  ['WordPress', /wp-content|wp-includes/i], ['Next.js', /_next\/static|__NEXT_DATA__/], ['Nuxt', /__NUXT__|\/_nuxt\//], ['React', /data-reactroot|react(-dom)?(\.production)?\.min\.js/i],
  ['Vue', /data-v-[0-9a-f]{6,}|vue(\.global)?(\.prod)?\.js/i], ['Angular', /ng-version=/], ['Bootstrap', /bootstrap(\.bundle)?(\.min)?\.(css|js)/i], ['Tailwind', /tailwindcss/i],
  ['jQuery', /jquery[.-]/i], ['Shopify', /cdn\.shopify\.com/i], ['Wix', /static\.wixstatic\.com/i], ['Firebase', /firebase(app|io|storage)?\./i], ['Google Analytics', /googletagmanager|gtag\(/i]
]

function comandoPagina(name: string, aliases: string[], description: string, armar: (p: Pagina) => { emoji: string; title: string; lines: string[] }): Plugin {
  return {
    name, aliases, description, usage: '<enlace>', category: 'general',
    async run({ args, reply, usedPrefix }) {
      if (!args[0]) return reply(`Uso: *${usedPrefix}${name} https://ejemplo.com*`)
      try {
        const p = await bajar(/^https?:\/\//i.test(args[0]) ? args[0] : `https://${args[0]}`)
        return reply(card(armar(p)))
      } catch (err) {
        log.warn(`${name}:`, errMsg(err))
        return reply('❌ No pude abrir esa página. Revisa el enlace (solo se permiten páginas públicas).')
      }
    }
  }
}

const pagina = comandoPagina('pagina', ['infopagina', 'webinfo'], 'Información general de una página web', p => ({
  emoji: '🌐',
  title: 'INFO DE LA PÁGINA',
  lines: [
    `✦ Título: ${titulo(p.html)}`,
    `✦ Sitio: ${p.url.hostname}`,
    `✦ Estado: ${p.estado}`,
    `✦ Idioma: ${p.html.match(/<html[^>]*\blang=["']([\w-]+)/i)?.[1] ?? 'no indicado'}`,
    '',
    meta(p.html, 'description') || meta(p.html, 'og:description') || 'Sin descripción'
  ]
}))

const inspeccionar = comandoPagina('inspeccionar', ['paginainfo', 'scanweb'], 'Ver cómo está armada por dentro una página web', p => {
  const usadas = TECNOLOGIAS.filter(([, re]) => re.test(p.html)).map(([n]) => n)
  return {
    emoji: '🔍',
    title: 'INTERIOR DE LA PÁGINA',
    lines: [
      `✦ Servidor: ${p.headers.server ?? 'oculto'}`,
      `✦ Hecha con: ${usadas.join(', ') || (p.headers['x-powered-by'] ?? 'no se detecta')}`,
      `✦ HTTPS: ${p.url.protocol === 'https:' ? 'sí 🔒' : 'no'}`,
      `✦ Respuesta: ${p.ms} ms`,
      `✦ Tamaño del HTML: ${(Buffer.byteLength(p.html) / 1024).toFixed(1)} KB`,
      `✦ Scripts: ${contar(p.html, /<script\b/gi)} · Estilos: ${contar(p.html, /<style\b|rel=["']stylesheet/gi)}`,
      `✦ Imágenes: ${contar(p.html, /<img\b/gi)} · Enlaces: ${contar(p.html, /<a\b[^>]*href=/gi)} · Formularios: ${contar(p.html, /<form\b/gi)}`
    ]
  }
})

// ───── Grupos ─────
const infogrupo: Plugin = {
  name: 'infogrupo',
  aliases: ['grupoinfo'],
  description: 'Información de un grupo (el actual o por enlace)',
  usage: '[enlace del grupo]',
  category: 'general',
  async run({ sock, from, text, isGroup, reply, usedPrefix }) {
    const code = text.match(/chat\.whatsapp\.com\/([A-Za-z0-9]+)/i)?.[1]
    if (!code && !isGroup) return reply(`Uso: *${usedPrefix}infogrupo https://chat.whatsapp.com/...*`)
    try {
      const g: any = code ? await sock.groupGetInviteInfo(code) : await sock.groupMetadata(from)
      const admins = (g.participants ?? []).filter((x: any) => x.admin).length
      return reply(card({
        emoji: '👥',
        title: 'INFO DEL GRUPO',
        lines: [
          `✦ Nombre: ${g.subject}`,
          `✦ Miembros: ${g.size ?? g.participants?.length ?? 'no disponible'}`,
          ...(code ? [] : [`✦ Admins: ${admins}`]),
          `✦ Creado: ${g.creation ? new Date(g.creation * 1000).toLocaleDateString('es-MX', { timeZone: 'America/Mexico_City' }) : 'no disponible'}`,
          `✦ ID: ${g.id}`,
          '',
          '📝 Descripción:',
          g.desc || 'Sin descripción'
        ]
      }))
    } catch (err) {
      log.warn('infogrupo:', errMsg(err))
      return reply('❌ No pude obtener los datos. Revisa que el enlace siga activo.')
    }
  }
}

export default [canal, infogrupo, pagina, inspeccionar]
