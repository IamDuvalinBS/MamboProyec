// Pinterest: un pin por enlace (imagen o video) o búsqueda de imágenes.
import type { Plugin } from '../../core/types.js'
import { log } from '../../core/logger.js'
import { crearComandoRed, jsonDe, mediaConYtDlp, primeraLinea, HEADERS, type Media } from './tiktok.js'

const BUSQUEDA = 'https://api.delirius.online/search/pinterestv2'
const TAMANOS = ['originals', '1200x', '736x', '564x', '474x']

// La misma imagen existe en varios tamaños: se intenta la más grande y se baja si no existe.
function imagen(url: string): Media {
  const m = url.match(/^(https:\/\/i\.pinimg\.com\/)(?:originals|\d+x\d*(?:_RS)?)(\/.+)$/i)
  const urls = m ? [...new Set([...TAMANOS.map(t => `${m[1]}${t}${m[2]}`), url])] : [url]
  return { type: 'image', url: urls[0], urls }
}

async function obtenerMediaPinterest(link: string): Promise<Media[]> {
  try {
    const res = await fetch(link, { headers: { ...HEADERS, Accept: 'text/html', 'Accept-Language': 'es-MX,es;q=0.9' }, signal: AbortSignal.timeout(20000) })
    const html = (await res.text()).replace(/\\u002F/g, '/').replace(/\\\//g, '/')
    const videos = [...new Set(html.match(/https:\/\/v\d*\.pinimg\.com\/videos\/[^"'\\\s<>]+?\.mp4/gi) || [])]
    if (videos.length) {
      const altura = (u: string) => Number(u.match(/\/(\d{3,4})p\//)?.[1] || 0)
      videos.sort((a, b) => altura(b) - altura(a))
      return [{ type: 'video', url: videos.find(u => altura(u) <= 720) || videos[0] }]
    }
    const og = html.match(/<meta[^>]+(?:property|name)="og:image"[^>]+content="([^"]+)"/i)?.[1]
      || html.match(/<meta[^>]+content="([^"]+)"[^>]+(?:property|name)="og:image"/i)?.[1]
    if (og && /i\.pinimg\.com/i.test(og)) return [imagen(og)]
  } catch (e) {
    log.warn(`[redes] Página del pin falló: ${primeraLinea(e)}`)
  }
  return mediaConYtDlp(link)
}

async function buscarPinterest(consulta: string, cantidad: number): Promise<Media[]> {
  let data: any = null
  let motivo = 'sin respuesta'
  for (const parametro of ['text', 'query', 'q']) {
    try {
      data = await jsonDe(`${BUSQUEDA}?${parametro}=${encodeURIComponent(consulta)}`)
      break
    } catch (e) {
      motivo = primeraLinea(e)
    }
  }
  if (!data) throw new Error(`No pude buscar en Pinterest (${motivo}).`)

  const lista: any[] = Array.isArray(data) ? data : data.results || data.data || data.result || []
  const urls = lista
    .map(it => (typeof it === 'string' ? it : [it?.hd, it?.image, it?.image_url, it?.images?.orig?.url, it?.images?.['736x']?.url, it?.url].find(u => typeof u === 'string' && u.startsWith('http'))))
    .filter(Boolean) as string[]
  return [...new Set(urls)].slice(0, cantidad + 3).map(imagen)
}

export default crearComandoRed({
  name: 'pin',
  aliases: ['pinterest'],
  description: 'Descarga un pin o busca imágenes en Pinterest',
  emoji: '📌',
  titulo: 'PINTEREST DOWNLOAD',
  regexLink: /pinterest\.[a-z.]+\/pin|pin\.it\//i,
  ejemploLink: '.pin https://www.pinterest.com/pin/123456789/',
  ejemploBusqueda: '.pin gatos   |   .pin 8 gatos',
  obtenerPorLink: obtenerMediaPinterest,
  buscar: buscarPinterest
}) satisfies Plugin
