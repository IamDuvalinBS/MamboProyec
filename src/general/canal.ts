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

interface Pagina { url: URL; estado: number; headers: Record<string, any>; html: string; ms: number; cadena: string[] }

function bajar(direccion: string, saltos = 0, inicio = Date.now(), cadena: string[] = []): Promise<Pagina> {
  return new Promise((resolve, reject) => {
    const url = new URL(direccion)
    if (!['http:', 'https:'].includes(url.protocol) || url.port || url.username || (isIP(url.hostname) && !publica(url.hostname)) || url.hostname.startsWith('[')) {
      return reject(new Error('dirección no permitida'))
    }
    const req = (url.protocol === 'https:' ? https : http).get(url, { lookup: buscarIp, signal: AbortSignal.timeout(30_000), headers: { 'User-Agent': 'MamboBot/2.0', Accept: 'text/html' } }, res => {
      const estado = res.statusCode ?? 0
      if (estado >= 300 && estado < 400 && res.headers.location) {
        res.destroy()
        if (saltos >= 4) return reject(new Error('demasiadas redirecciones'))
        return resolve(bajar(new URL(res.headers.location, url).href, saltos + 1, inicio, [...cadena, `${estado} ${url.href}`]))
      }
      const partes: Buffer[] = []
      let total = 0
      const fin = () => resolve({ url, estado, headers: res.headers, html: Buffer.concat(partes).toString('utf8'), ms: Date.now() - inicio, cadena })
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
        return reply(`❌ No pude abrir esa página. Revisa el enlace (solo se permiten páginas públicas).\n> Motivo: ${errMsg(err)}`)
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

// Tecnologías que se reconocen en el HTML: [categoría, nombre, patrón]
const TECH: [string, string, RegExp][] = [
  ['Framework', 'Next.js', /_next\/static|__NEXT_DATA__/], ['Framework', 'Nuxt', /__NUXT__|\/_nuxt\//], ['Framework', 'React', /data-reactroot|react(-dom)?(\.production)?\.min\.js|__reactContainer|react-root/i],
  ['Framework', 'Vue', /data-v-[0-9a-f]{6,}|vue(\.global)?(\.prod)?\.js|data-server-rendered/i], ['Framework', 'Angular', /ng-version=|<app-root/i], ['Framework', 'Svelte', /svelte-[a-z0-9]{5,}|__sveltekit/i],
  ['Framework', 'Astro', /astro-island|<meta name=["']generator["'] content=["']Astro/i], ['Framework', 'Gatsby', /___gatsby|gatsby-/i], ['Framework', 'Remix', /__remixContext/], ['Framework', 'Alpine.js', /x-data=|alpinejs/i], ['Framework', 'htmx', /hx-(get|post)=|htmx(\.min)?\.js/i],
  ['CMS/Tienda', 'WordPress', /wp-content|wp-includes/i], ['CMS/Tienda', 'Shopify', /cdn\.shopify\.com/i], ['CMS/Tienda', 'Wix', /static\.wixstatic\.com/i], ['CMS/Tienda', 'Squarespace', /squarespace/i],
  ['CMS/Tienda', 'Webflow', /webflow/i], ['CMS/Tienda', 'Blogger', /blogger\.com|blogspot/i], ['CMS/Tienda', 'WooCommerce', /woocommerce/i],
  ['Estilos', 'Bootstrap', /bootstrap(\.bundle)?(\.min)?\.(css|js)/i], ['Estilos', 'Tailwind', /tailwindcss|cdn\.tailwindcss\.com/i], ['Estilos', 'Bulma', /bulma(\.min)?\.css/i], ['Estilos', 'Material UI / MDC', /mui|material-components|materialize/i],
  ['Estilos', 'Font Awesome', /font-?awesome|fa-solid|fa-brands/i], ['Estilos', 'Google Fonts', /fonts\.googleapis\.com/i], ['Estilos', 'Animate.css / AOS', /animate\.css|data-aos=/i],
  ['Librerías', 'jQuery', /jquery[.-]/i], ['Librerías', 'Axios', /axios(\.min)?\.js/i], ['Librerías', 'Socket.IO', /socket\.io/i], ['Librerías', 'Chart.js', /chart(\.umd)?(\.min)?\.js|chart\.js/i],
  ['Librerías', 'Three.js', /three(\.min|\.module)?\.js/i], ['Librerías', 'GSAP', /gsap/i], ['Librerías', 'Lodash', /lodash/i], ['Librerías', 'Swiper', /swiper/i], ['Librerías', 'Leaflet / Mapas', /leaflet|maps\.googleapis\.com|mapbox/i],
  ['Servicios', 'Firebase', /firebase(app|io|storage)?\./i], ['Servicios', 'Supabase', /supabase/i], ['Servicios', 'reCAPTCHA', /recaptcha/i], ['Servicios', 'hCaptcha', /hcaptcha/i], ['Servicios', 'Cloudflare Turnstile', /turnstile/i],
  ['Servicios', 'Stripe', /js\.stripe\.com/i], ['Servicios', 'PayPal', /paypal\.com\/sdk/i], ['Servicios', 'Discord', /discord(app)?\.com|discord\.gg/i], ['Servicios', 'Telegram', /t\.me\/|telegram\.org/i],
  ['Analítica', 'Google Analytics / Tag Manager', /googletagmanager|gtag\(|google-analytics/i], ['Analítica', 'Meta Pixel', /connect\.facebook\.net|fbq\(/i], ['Analítica', 'Hotjar', /hotjar/i], ['Analítica', 'Clarity', /clarity\.ms/i],
  ['Anuncios', 'Google AdSense', /adsbygoogle|pagead2\.googlesyndication/i]
]

// Hosting / CDN según las cabeceras de respuesta
const HOSTING: [string, string][] = [
  ['cf-ray', 'Cloudflare'], ['x-vercel-id', 'Vercel'], ['x-nf-request-id', 'Netlify'], ['rndr-id', 'Render'], ['x-render-origin-server', 'Render'], ['fly-request-id', 'Fly.io'],
  ['x-amz-cf-id', 'AWS CloudFront'], ['x-github-request-id', 'GitHub Pages'], ['x-azure-ref', 'Azure'], ['x-served-by', 'Fastly'], ['x-railway-request-id', 'Railway'], ['x-hostinger-request-id', 'Hostinger']
]

const SEGURIDAD: [string, string][] = [
  ['strict-transport-security', 'HSTS'], ['content-security-policy', 'CSP'], ['x-frame-options', 'X-Frame-Options'],
  ['x-content-type-options', 'nosniff'], ['referrer-policy', 'Referrer-Policy'], ['permissions-policy', 'Permissions-Policy']
]

const unicos = <T>(a: T[]) => [...new Set(a)]
const MAX = (a: string[], n: number) => a.length > n ? `${a.slice(0, n).join(', ')} y ${a.length - n} más` : a.join(', ')

const inspeccionar = comandoPagina('inspeccionar', ['paginainfo', 'scanweb'], 'Ver cómo está armada por dentro una página web', p => {
  const html = p.html
  const h = p.headers
  const host = p.url.hostname

  // Tecnologías agrupadas por categoría
  const grupos = new Map<string, string[]>()
  for (const [cat, nombre, re] of TECH) if (re.test(html) || (nombre === 'WordPress' && /wordpress/i.test(String(h['x-powered-by'] ?? h.link ?? '')))) grupos.set(cat, [...(grupos.get(cat) ?? []), nombre])
  const generador = meta(html, 'generator')
  const hosting = unicos(HOSTING.filter(([c]) => h[c] !== undefined).map(([, n]) => n))

  // Recursos externos (dominios de terceros que carga la página)
  const recursos = [...html.matchAll(/<(?:script|link|img|iframe|source|video|audio)\b[^>]*\b(?:src|href)=["'](https?:)?\/\/([^\/"'?#\s]+)/gi)].map(m => m[2].toLowerCase())
  const base = (d: string) => d.split('.').slice(-2).join('.')
  const externos = unicos(recursos.filter(d => base(d) !== base(host)))

  // Scripts y hojas de estilo
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)].map(m => m[1])
  const nombreArchivo = (u: string) => { try { return new URL(u, p.url).pathname.split('/').pop() || u } catch { return u } }
  const inline = contar(html, /<script\b(?![^>]*\bsrc=)/gi)
  const modulos = contar(html, /<script\b[^>]*type=["']module["']/gi)
  const estilos = contar(html, /rel=["']stylesheet["']/gi)
  const estilosInline = contar(html, /<style\b/gi)

  // Estructura del documento
  const etiquetas = contar(html, /<[a-z][a-z0-9-]*\b/gi)
  const encabezados = [1, 2, 3].map(n => `h${n}:${contar(html, new RegExp(`<h${n}\\b`, 'gi'))}`).join(' ')
  const comentarios = contar(html, /<!--(?!\[if)/g)
  const textoVisible = html.replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  const spa = /<div[^>]+id=["'](root|app|__next|__nuxt)["']/i.test(html) && textoVisible.length < 400
  const semanticas = ['header', 'nav', 'main', 'section', 'article', 'aside', 'footer'].filter(t => new RegExp(`<${t}\\b`, 'i').test(html))

  // Formularios
  const forms = html.match(/<form\b[^>]*>/gi) ?? []
  const campos = contar(html, /<(input|textarea|select)\b/gi)
  const detalleForms = forms.map(f => `${(f.match(/method=["'](\w+)["']/i)?.[1] ?? 'get').toUpperCase()}`).join('/')

  // SEO y datos de la cabecera
  const canonical = html.match(/<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)/i)?.[1]
  const manifest = /<link\b[^>]*rel=["']manifest["']/i.test(html)
  const favicon = /<link\b[^>]*rel=["'](shortcut )?icon["']/i.test(html)
  const jsonld = contar(html, /application\/ld\+json/gi)
  const charset = html.match(/<meta\b[^>]*charset=["']?([\w-]+)/i)?.[1]
  const lang = html.match(/<html[^>]*\blang=["']([\w-]+)/i)?.[1]
  const tema = meta(html, 'theme-color')
  const robots = meta(html, 'robots')
  const preconnect = unicos([...html.matchAll(/rel=["'](?:preconnect|dns-prefetch)["'][^>]*href=["']https?:\/\/([^\/"']+)/gi)].map(m => m[1]))

  // Cabeceras HTTP
  const seg = SEGURIDAD.map(([c, n]) => `${h[c] !== undefined ? '✅' : '❌'} ${n}`)
  const cookies: string[] = h['set-cookie'] ?? []
  const detalleCookies = cookies.map(c => {
    const nombre = c.split('=')[0]
    const banderas = [/;\s*secure/i.test(c) && 'Secure', /;\s*httponly/i.test(c) && 'HttpOnly', c.match(/;\s*samesite=(\w+)/i)?.[1]].filter(Boolean).join('+')
    return `${nombre}${banderas ? ` (${banderas})` : ''}` // solo nombre y banderas, nunca el valor
  })
  const cache = h['cache-control'] ?? (h.etag ? 'solo ETag' : 'no indica')
  const tipo = String(h['content-type'] ?? 'no indica').split(';')[0]

  const lines: string[] = [
    '🖥️ *Servidor*',
    `✦ Software: ${h.server ?? 'oculto'}${h['x-powered-by'] ? ` · ${h['x-powered-by']}` : ''}`,
    `✦ Hosting/CDN: ${hosting.join(', ') || 'no se detecta'}`,
    `✦ Estado: ${p.estado} · ${p.ms} ms · ${p.url.protocol === 'https:' ? 'HTTPS 🔒' : 'sin HTTPS'}`,
    `✦ Tipo: ${tipo} · ${charset ?? 'charset no indicado'}`,
    `✦ Caché: ${cache}`,
    ...(h['content-encoding'] ? [`✦ Compresión: ${h['content-encoding']}`] : []),
    ...(p.cadena.length ? [`✦ Redirecciones: ${p.cadena.length} (${p.cadena.map(c => c.split(' ')[0]).join('→')}→${p.estado})`, ...p.cadena.map(c => `   ↳ ${c.slice(0, 70)}`)] : []),
    '',
    '🧩 *Tecnologías*',
    ...(generador ? [`✦ Generador: ${generador}`] : []),
    ...[...grupos].map(([cat, lista]) => `✦ ${cat}: ${lista.join(', ')}`),
    ...(grupos.size || generador ? [] : ['✦ No se detecta nada en el HTML']),
    '',
    '📄 *Estructura*',
    `✦ HTML: ${(Buffer.byteLength(html) / 1024).toFixed(1)} KB · ${etiquetas} etiquetas`,
    `✦ Tipo de app: ${spa ? 'una sola página (SPA): el contenido lo arma JavaScript' : 'HTML con contenido directo'}`,
    `✦ Encabezados: ${encabezados} · Comentarios: ${comentarios}`,
    `✦ Etiquetas semánticas: ${semanticas.join(', ') || 'ninguna'}`,
    `✦ Imágenes: ${contar(html, /<img\b/gi)} · Enlaces: ${contar(html, /<a\b[^>]*href=/gi)} · Iframes: ${contar(html, /<iframe\b/gi)} · Videos: ${contar(html, /<video\b/gi)}`,
    `✦ Formularios: ${forms.length}${forms.length ? ` (${detalleForms}, ${campos} campos)` : ''}`,
    '',
    '📜 *Scripts y estilos*',
    `✦ Scripts: ${scripts.length} externos · ${inline} en línea · ${modulos} módulos ES`,
    ...(scripts.length ? [`✦ Archivos: ${MAX(unicos(scripts.map(nombreArchivo)).map(n => n.slice(0, 28)), 6)}`] : []),
    `✦ Estilos: ${estilos} hojas · ${estilosInline} en línea`,
    ...(externos.length ? [`✦ Dominios de terceros (${externos.length}): ${MAX(externos, 8)}`] : ['✦ Dominios de terceros: ninguno']),
    ...(preconnect.length ? [`✦ Precarga conexiones a: ${MAX(preconnect, 4)}`] : []),
    '',
    '🔎 *SEO y extras*',
    `✦ Idioma: ${lang ?? 'no indicado'} · Favicon: ${favicon ? 'sí' : 'no'} · PWA: ${manifest ? 'sí' : 'no'}`,
    `✦ Viewport móvil: ${meta(html, 'viewport') ? 'sí' : 'no'} · Color tema: ${tema || 'no'}`,
    `✦ Open Graph: ${meta(html, 'og:title') ? 'sí' : 'no'} · Twitter card: ${meta(html, 'twitter:card') || 'no'} · JSON-LD: ${jsonld}`,
    `✦ Robots: ${robots || 'sin regla'}${canonical ? ` · Canonical: ${canonical.slice(0, 50)}` : ''}`,
    '',
    '🛡️ *Seguridad (cabeceras)*',
    `✦ ${seg.slice(0, 3).join(' · ')}`,
    `✦ ${seg.slice(3).join(' · ')}`,
    `✦ Cookies: ${detalleCookies.length ? MAX(detalleCookies, 5) : 'ninguna al entrar'}`
  ]
  return { emoji: '🔍', title: 'INTERIOR DE LA PÁGINA', subtitle: host, lines }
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
