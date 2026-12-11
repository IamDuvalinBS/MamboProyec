// Instagram: reels, fotos y carruseles, por enlace. Motores: ASTA → btch-downloader → yt-dlp (para reels de cuentas públicas; si pide login, define YTDLP_COOKIES).
// El código compartido (descarga, envío, fábrica de comandos) vive en tiktok.ts.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { Plugin } from '../../core/types.js'
import { log } from '../../core/logger.js'
import { sleep } from '../../core/utils.js'
import { crearComandoRed, borrar, enlacesDe, primeraLinea, mediaConYtDlp, HEADERS, MB, type Media } from './tiktok.js'

// La clave es la de tu MaxiProyec; también se puede definir con ASTA_API_KEY.
const ASTA_URL = process.env.ASTA_API_URL || 'https://astabot.hidenplay.net/api/v1/dl/instagram'
const KEY_ASTA = process.env.ASTA_API_KEY || 'ASTA-7C5O6EF95JIHVZTWNZ55'
const IGNORAR_CLAVES = /thumb|cover|avatar|profile|pic_url|preview|icon/i

function enlacesDeJson(nodo: any, clave = '', salida: Array<{ url: string; video: boolean }> = []) {
  if (!nodo) return salida
  if (typeof nodo === 'string') {
    if (/^https?:\/\//i.test(nodo) && !IGNORAR_CLAVES.test(clave) && !salida.some(x => x.url === nodo)) {
      salida.push({ url: nodo, video: /\.mp4(\?|$)|\/video\/|video|reel/i.test(nodo + clave) })
    }
  } else if (Array.isArray(nodo)) nodo.forEach(x => enlacesDeJson(x, clave, salida))
  else if (typeof nodo === 'object') for (const [k, v] of Object.entries(nodo)) if (!IGNORAR_CLAVES.test(k)) enlacesDeJson(v, k, salida)
  return salida
}

// La API responde con el archivo directo (se guarda en disco) o con un JSON con enlaces.
async function instagramConAsta(link: string): Promise<Media[]> {
  const u = new URL(ASTA_URL)
  u.searchParams.set('url', link)
  u.searchParams.set('key', KEY_ASTA)

  const ctl = new AbortController()
  let timer = setTimeout(() => ctl.abort(), 20000) // si la API no responde en 20 s, se pasa al siguiente motor
  try {
    const res = await fetch(u, { headers: HEADERS, signal: ctl.signal })
    clearTimeout(timer)
    timer = setTimeout(() => ctl.abort(), 180000) // y 3 minutos máximo para recibir el archivo
    const tipo = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()

    if (res.status === 200 && res.body && (tipo.startsWith('video/') || tipo.startsWith('image/'))) {
      const esVideo = tipo.startsWith('video/')
      const ext = esVideo ? 'mp4' : (tipo.split('/')[1] || 'jpg').replace('jpeg', 'jpg')
      const ruta = path.join(os.tmpdir(), `asta_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`)
      try {
        await pipeline(Readable.fromWeb(res.body as any), fs.createWriteStream(ruta))
      } catch (e) { borrar(ruta); throw e }
      return [{ type: esVideo ? 'video' : 'image', ruta }]
    }

    const texto = (await res.text()).slice(0, MB)
    let datos: any = null
    try { datos = JSON.parse(texto) } catch {}
    if (res.status !== 200 || datos?.status === false || datos?.success === false || datos?.error) {
      throw new Error(datos?.message || datos?.error || datos?.msg || `la API respondió HTTP ${res.status}`)
    }
    if (!datos) throw new Error('la API devolvió algo que no es un video ni una imagen')
    const medias = enlacesDeJson(datos?.result ?? datos?.data ?? datos).slice(0, 10)
    if (!medias.length) throw new Error('la API no encontró contenido en ese enlace')
    return medias.map((m): Media => ({ type: m.video ? 'video' : 'image', url: m.url }))
  } finally {
    clearTimeout(timer)
  }
}

// btch-downloader (igdl). Tolera cambios en la forma de la respuesta.
async function instagramConBtch(link: string): Promise<Media[]> {
  const modulo: any = await import('btch-downloader')
  const igdl = modulo.igdl || modulo.default?.igdl
  if (typeof igdl !== 'function') throw new Error('btch-downloader no incluye igdl')
  const r = await Promise.race([igdl(link), sleep(30000).then(() => { throw new Error('btch-downloader no respondió en 30s') })])
  const lista: any[] = Array.isArray(r) ? r : Array.isArray(r?.result) ? r.result : Array.isArray(r?.data) ? r.data : []
  let medias: Media[] = lista
    .map(it => (typeof it === 'string' ? { url: it } : it))
    .filter(it => it && /^https?:\/\//i.test(String(it.url || '')))
    .map((it): Media => ({ type: /\.mp4(\?|$)|video/i.test(String(it.url) + String(it.type || '')) ? 'video' : 'image', url: it.url }))
  if (!medias.length) {
    medias = enlacesDe(r?.result ?? r?.data ?? r)
      .filter(u => !/thumb|avatar|profile/i.test(u))
      .map((u): Media => ({ type: /\.mp4(\?|$)/i.test(u) ? 'video' : 'image', url: u }))
  }
  medias = medias.slice(0, 10)
  if (!medias.length) throw new Error('btch-downloader no devolvió contenido')
  return medias
}

async function obtenerMediaInstagram(link: string): Promise<Media[]> {
  const errores: string[] = []
  for (const [nombre, motor] of [['ASTA', instagramConAsta], ['btch-downloader', instagramConBtch], ['yt-dlp', mediaConYtDlp]] as const) {
    try {
      const r = await motor(link)
      if (r.length) return r
    } catch (e) {
      errores.push(`${nombre}: ${primeraLinea(e).slice(0, 90)}`)
      log.warn(`[redes] ${nombre} (Instagram) falló: ${primeraLinea(e)}`)
    }
  }
  throw new Error(`Los servicios de descarga de Instagram no respondieron.\n${errores.map(f => `• ${f}`).join('\n')}`)
}


export default crearComandoRed({
  name: 'ig',
  aliases: ['instagram'],
  description: 'Descarga reels, fotos y carruseles de Instagram',
  emoji: '📸',
  titulo: 'INSTAGRAM DOWNLOAD',
  regexLink: /instagr(?:\.am|am\.com)\/(?:share\/)?(?:p|reel|reels|tv)\//i,
  ejemploLink: '.ig https://www.instagram.com/reel/xxxxxxx/',
  obtenerPorLink: obtenerMediaInstagram,
  notaSinArgumentos:
    'Falta el enlace de Instagram. Para copiarlo, abre la publicación en Instagram, toca «Compartir» y elige «Copiar enlace».'
}) satisfies Plugin
