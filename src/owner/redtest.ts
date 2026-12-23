import { card } from '../../core/style.js'
import { HEADERS, rutaYtDlp, rutaFfmpeg, primeraLinea, obtenerMediaTikTok, inspeccionarVideo, repararMp4, borrar } from '../descargas/tiktok.js'
import { enlaceVreden } from '../descargas/play.js'
import { obtenerMediaTwitter } from '../descargas/twitter.js'
import { spawnSync } from 'node:child_process'
import type { Plugin } from '../../core/types.js'

// .redtest — prueba desde el servidor del bot si los servicios de los que dependen las descargas le responden.
// Sirve para saber si el problema es el hosting (IP bloqueada = muchos 403) o un servicio caído (solo uno falla),
// sin tener que entrar a los logs de Render.
interface Prueba { nombre: string; url: string; endpoint?: boolean } // endpoint: una API concreta; aquí un 404 significa que la ruta no existe

const PRUEBAS: Prueba[] = [
  { nombre: 'TikTok · tikwm (api)', url: 'https://www.tikwm.com/api/?url=https://www.tiktok.com/@tiktok/video/7106594312292453675' },
  { nombre: 'TikTok · tikwm (web)', url: 'https://tikwm.com/' },
  { nombre: 'TikTok · tiktok.com', url: 'https://www.tiktok.com/' },
  { nombre: 'YouTube', url: 'https://www.youtube.com/' },
  { nombre: 'YouTube · imágenes', url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/default.jpg' },
  { nombre: 'YouTube · yt2mp3', url: 'https://www.yt2mp3converter.net/' },
  { nombre: 'Instagram', url: 'https://www.instagram.com/' },
  { nombre: 'X · fxtwitter', url: 'https://api.fxtwitter.com/' },
  { nombre: 'Spotify', url: 'https://open.spotify.com/' },
  { nombre: 'Deezer (api)', url: 'https://api.deezer.com/search?q=mambo&limit=1' },
  { nombre: 'API · api-faa', url: 'https://api-faa.my.id/' },
  { nombre: 'API · stellarwa', url: 'https://api.stellarwa.xyz/' },
  { nombre: 'X · vxtwitter', url: 'https://api.vxtwitter.com/' },
  { nombre: 'Siputzx · 9xbuddy', endpoint: true, url: 'https://api.siputzx.my.id/api/d/9xbuddy?url=https://youtu.be/dQw4w9WgXcQ' },
]

async function probar({ url, endpoint }: Prueba): Promise<{ estado: string; ms: number; bloqueo: boolean; ok: boolean }> {
  const t0 = Date.now()
  try {
    const res = await fetch(url, { headers: HEADERS, redirect: 'follow', signal: AbortSignal.timeout(endpoint ? 25_000 : 10_000) })
    // En las APIs se muestra el principio de la respuesta: así se ve si trae un enlace o un error
    let muestra = ''
    if (endpoint) muestra = ` ›› ${(await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300)}`
    else void res.body?.cancel().catch(() => {})
    const ms = Date.now() - t0
    // 403/429 = el servicio rechaza la IP del servidor; 5xx = el servicio está caído; 404 en la raíz de una API es normal (responde)
    if (res.status === 403 || res.status === 429) return { estado: `HTTP ${res.status}`, ms, bloqueo: true, ok: false }
    if (endpoint && res.status >= 400) return { estado: `HTTP ${res.status}${res.status === 404 ? ' (esa ruta no existe)' : ''}${muestra}`, ms, bloqueo: false, ok: false }
    if (res.status >= 500) return { estado: `HTTP ${res.status}`, ms, bloqueo: false, ok: false }
    return { estado: `HTTP ${res.status}${muestra}`, ms, bloqueo: false, ok: true }
  } catch (err: any) {
    const causa = String(err?.cause?.code || err?.name || err?.message || 'error')
    return { estado: causa === 'TimeoutError' ? 'sin respuesta (10 s)' : causa, ms: Date.now() - t0, bloqueo: false, ok: false }
  }
}

async function datosDeRed(): Promise<string> {
  try {
    const r = await fetch('https://ipinfo.io/json', { signal: AbortSignal.timeout(8000) })
    const d: any = await r.json()
    return `${d.ip} · ${[d.city, d.region, d.country].filter(Boolean).join(', ')}${d.org ? ` · ${d.org}` : ''}${process.env.PROXY_URL ? ' · (vía proxy)' : ''}`
  } catch {
    try {
      return await (await fetch('https://api.ipify.org', { signal: AbortSignal.timeout(8000) })).text()
    } catch {
      return 'no se pudo consultar'
    }
  }
}

// .redtest yt — APIs de terceros para YouTube. Solo marca ✅ si la respuesta trae un enlace.
// Son candidatas: la que salga ✅ varias veces se puede agregar como motor en play.ts
const VIDEO = 'https://youtu.be/dQw4w9WgXcQ'
const APIS_YT: [string, string][] = [
  ['siputzx mp3', 'https://api.siputzx.my.id/api/d/ytmp3?url='],
  ['siputzx mp4', 'https://api.siputzx.my.id/api/d/ytmp4?url='],
  ['vreden api', 'https://api.vreden.my.id/api/ytmp3?url='],
  ['delirius', 'https://delirius-apiofc.vercel.app/download/ytmp3?url='],
  ['ryzendesu', 'https://api.ryzendesu.vip/api/downloader/ytmp3?url='],
  ['agatz', 'https://api.agatz.xyz/api/ytmp3?url='],
  ['davidcyril', 'https://api.davidcyriltech.my.id/download/ytmp3?url='],
  ['keith', 'https://apis-keith.vercel.app/download/ytmp3?url='],
  ['yupra', 'https://api.yupra.my.id/api/downloader/ytmp3?url='],
  ['okatsu', 'https://okatsu-rolezapiiz.vercel.app/downloader/ytmp3?url='],
  ['izumi', 'https://izumiiiiiiii.dpdns.org/downloader/youtube?format=mp3&url=']
]

async function probarApiYt([nombre, base]: [string, string]): Promise<string> {
  const t0 = Date.now()
  try {
    const res = await fetch(base + encodeURIComponent(VIDEO), { headers: HEADERS, signal: AbortSignal.timeout(25_000) })
    const texto = (await res.text()).replace(/\\\//g, '/')
    const enlaces = (texto.match(/https?:\/\/[^"\s<>]+/g) || []).filter(u => !/youtu\.?be|ytimg|ggpht|github|wa\.me|whatsapp/i.test(u))
    const sirve = res.ok && /^\s*[{[]/.test(texto) && !/"(status|success)"\s*:\s*false/i.test(texto) && enlaces.length > 0
    const s = Math.round((Date.now() - t0) / 1000)
    return sirve ? `✅ *${nombre}* ›› trae enlace (${s} s)` : `❌ *${nombre}* ›› HTTP ${res.status} sin enlace útil`
  } catch (err: any) {
    return `❌ *${nombre}* ›› ${String(err?.cause?.code || err?.name || 'error')}`
  }
}

async function probarLibreria(kind: 'audio' | 'video'): Promise<string> {
  try {
    await enlaceVreden(VIDEO, kind)
    return `✅ *@vreden ${kind}* ›› trae enlace`
  } catch (e) {
    return `❌ *@vreden ${kind}* ›› ${primeraLinea(e).slice(0, 100)}`
  }
}

// .redtest <enlace de X o TikTok>: baja ese enlace con el mismo código del comando y cuenta qué pasó con el archivo (sin enviarlo).
async function probarEnlace(link: string): Promise<string[]> {
  const motor = /(?:twitter|x)\.com\//i.test(link) ? obtenerMediaTwitter : /tiktok\.com|tt\.site/i.test(link) ? obtenerMediaTikTok : null
  if (!motor) return ['❌ Solo se prueban enlaces de X o TikTok.']
  const t0 = Date.now()
  try {
    const medias = await motor(link)
    const salida = [`✅ Se obtuvo en ${Math.round((Date.now() - t0) / 1000)} s: ${medias.length} archivo(s)`]
    for (const [i, m] of medias.slice(0, 3).entries()) {
      if (!m.ruta) { salida.push(`${i + 1}. ${m.type} (enlace, no se descargó)`); continue }
      try {
        salida.push(`${i + 1}. antes: ${await inspeccionarVideo(m.ruta)}`)
        const nueva = await repararMp4(m.ruta)
        if (nueva !== m.ruta) { salida.push(`   reparado: ${await inspeccionarVideo(nueva)}`); borrar(nueva) }
      } finally {
        borrar(m.ruta)
      }
    }
    return salida
  } catch (e) {
    return [`❌ Falló: ${primeraLinea(e).slice(0, 300)}`]
  }
}

export default {
  name: 'redtest',
  aliases: ['netest', 'probarred'],
  description: 'Prueba si el servidor del bot llega a los servicios de las descargas (diagnóstico)',
  owner: true,
  async run({ reply, args }) {
    if (/^yt$/i.test(args[0] || '')) {
      await reply('🔎 Probando las APIs de YouTube, puede tardar medio minuto...')
      const lineas = await Promise.all([probarLibreria('audio'), probarLibreria('video'), ...APIS_YT.map(probarApiYt)])
      return reply(['📡 *APIs DE YOUTUBE*', '', ...lineas].join('\n'))
    }
    if (/^https?:\/\//i.test(args[0] || '')) {
      await reply('🔎 Probando ese enlace, dame unos segundos...')
      return reply((await probarEnlace(args[0])).join('\n'))
    }
    await reply('🔎 Probando la conexión del servidor, dame unos segundos...')
    const [red, ...resultados] = await Promise.all([datosDeRed(), ...PRUEBAS.map(probar)])

    const lineas = PRUEBAS.map((p, i) => {
      const r = resultados[i]
      return `${r.ok ? '✅' : r.bloqueo ? '🚫' : '❌'} *${p.nombre}* ›› ${r.estado}${r.ok ? ` (${r.ms} ms)` : ''}`
    })
    let ytdlp: string
    try {
      const v = spawnSync(await rutaYtDlp(), ['--version'], { encoding: 'utf8' })
      ytdlp = `listo (${v.stdout.trim()})`
    } catch (e) {
      ytdlp = `no se pudo instalar: ${primeraLinea(e).slice(0, 120)}`
    }
    const ff = await rutaFfmpeg()
    const bloqueados = resultados.filter(r => r.bloqueo).length
    const caidos = resultados.filter(r => !r.ok && !r.bloqueo).length

    let veredicto: string
    if (caidos >= 3) veredicto = `${caidos} servicios no respondieron a tiempo (timeout). Eso no es un 403: puede ser el internet o el procesador del servidor saturado. Vuelve a correr .redtest un par de veces: si fallan otros servicios cada vez, es el servidor; si fallan siempre los mismos, esos te bloquean.`
    else if (!bloqueados && !caidos) veredicto = 'Todo responde. Si una descarga falla, el problema es de ese comando o de ese enlace en particular.'
    else if (bloqueados >= 3) veredicto = `Varios servicios rechazan la IP del servidor (${bloqueados} con 403/429): es un bloqueo al hosting, no un error del bot. Se arregla cambiando de IP (otra región o redeploy en Render) o usando otro hosting.`
    else if (bloqueados) veredicto = `${bloqueados} servicio(s) rechazan la IP del servidor, el resto responde: el bloqueo es de esos servicios en particular.`
    else veredicto = `${caidos} servicio(s) no responden (caídos o sin conexión). Si son todos, el servidor no tiene internet; si son pocos, esos servicios están caídos.`

    await reply(card({
      emoji: '📡',
      title: 'DIAGNÓSTICO DE RED',
      lines: [`🌐 *IP DEL SERVIDOR::* ${red}`, `🧰 *yt-dlp::* ${ytdlp}`, `🎞️ *ffmpeg::* ${ff ? (ff === 'ffmpeg' ? 'del sistema' : 'del paquete npm') : 'no disponible'}`, '🧩 *Versión de descargas::* 10', '', ...lineas],
      tip: veredicto
    }))
  }
} satisfies Plugin
