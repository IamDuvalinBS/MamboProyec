 import { card } from '../../core/style.js'
import { HEADERS, rutaYtDlp, rutaFfmpeg, primeraLinea, obtenerMediaTikTok, inspeccionarVideo, repararMp4, borrar } from '../descargas/tiktok.js'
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
  { nombre: 'Alya · tiktok', endpoint: true, url: `https://api.alyacore.xyz/dl/tiktok?url=https://www.tiktok.com/@tiktok/video/7106594312292453675&key=${process.env.ALYACORE_KEY || 'api-ZhXJ7'}` },
  { nombre: 'Stellar · tiktok', endpoint: true, url: `https://api.stellarwa.xyz/dl/tiktok?url=https://www.tiktok.com/@tiktok/video/7106594312292453675&key=${process.env.STELLARWA_KEY || 'api-7dSKm'}` },
  { nombre: 'Siputzx · ytmp3', endpoint: true, url: `https://api.siputzx.my.id/api/d/ytmp3?url=https://youtu.be/dQw4w9WgXcQ${process.env.SIPUTZX_KEY ? `&apikey=${encodeURIComponent(process.env.SIPUTZX_KEY)}` : ''}` },
  { nombre: 'Siputzx · ytmp4', endpoint: true, url: `https://api.siputzx.my.id/api/d/ytmp4?url=https://youtu.be/dQw4w9WgXcQ${process.env.SIPUTZX_KEY ? `&apikey=${encodeURIComponent(process.env.SIPUTZX_KEY)}` : ''}` },
  { nombre: 'Siputzx · yta', endpoint: true, url: `https://api.siputzx.my.id/api/d/yta?url=https://youtu.be/dQw4w9WgXcQ${process.env.SIPUTZX_KEY ? `&apikey=${encodeURIComponent(process.env.SIPUTZX_KEY)}` : ''}` },
  { nombre: 'Siputzx · ytv', endpoint: true, url: `https://api.siputzx.my.id/api/d/ytv?url=https://youtu.be/dQw4w9WgXcQ${process.env.SIPUTZX_KEY ? `&apikey=${encodeURIComponent(process.env.SIPUTZX_KEY)}` : ''}` },
  { nombre: 'Delirius · ytmp3', endpoint: true, url: `https://api.delirius.store/download/ytmp3?url=https://youtu.be/dQw4w9WgXcQ` },
  { nombre: 'Delirius · ytmp4', endpoint: true, url: `https://api.delirius.store/download/ytmp4?url=https://youtu.be/dQw4w9WgXcQ` },
  { nombre: 'Stellar · twitter', endpoint: true, url: `https://api.stellarwa.xyz/dl/twitter?url=https://x.com/Twitter/status/20&key=${process.env.STELLARWA_KEY || 'api-7dSKm'}` }
]

async function probar({ url, endpoint }: Prueba): Promise<{ estado: string; ms: number; bloqueo: boolean; ok: boolean }> {
  const t0 = Date.now()
  try {
    const res = await fetch(url, { headers: HEADERS, redirect: 'follow', signal: AbortSignal.timeout(endpoint ? 25_000 : 10_000) })
    void res.body?.cancel().catch(() => {})
    const ms = Date.now() - t0
    // 403/429 = el servicio rechaza la IP del servidor; 5xx = el servicio está caído; 404 en la raíz de una API es normal (responde)
    if (res.status === 403 || res.status === 429) return { estado: `HTTP ${res.status}`, ms, bloqueo: true, ok: false }
    if (endpoint && res.status >= 400) return { estado: `HTTP ${res.status}${res.status === 404 ? ' (esa ruta no existe)' : ''}`, ms, bloqueo: false, ok: false }
    if (res.status >= 500) return { estado: `HTTP ${res.status}`, ms, bloqueo: false, ok: false }
    return { estado: `HTTP ${res.status}`, ms, bloqueo: false, ok: true }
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
      lines: [`🌐 *IP DEL SERVIDOR::* ${red}`, `🧰 *yt-dlp::* ${ytdlp}`, `🎞️ *ffmpeg::* ${ff ? (ff === 'ffmpeg' ? 'del sistema' : 'del paquete npm') : 'no disponible'}`, '🧩 *Versión de descargas::* 8', '', ...lineas],
      tip: veredicto
    }))
  }
} satisfies Plugin
