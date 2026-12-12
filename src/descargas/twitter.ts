// X (Twitter): videos y fotos de un post, por enlace. Motores: syndication de X → fxtwitter → vxtwitter → StellarWA → yt-dlp.
// El código compartido (descarga, envío, fábrica de comandos) vive en tiktok.ts.
import type { Plugin } from '../../core/types.js'
import { log } from '../../core/logger.js'
import { crearComandoRed, jsonDe, primeraLinea, mediaConYtDlp, bajarVideoTikTok, borrar, enlacesDe, type Media } from './tiktok.js'

const idDeTweet = (link: string) => link.match(/(?:twitter|x)\.com\/[^/?#]+\/status(?:es)?\/(\d+)/i)?.[1] ?? null
const tokenTweet = (id: string) => ((Number(id) / 1e15) * Math.PI).toString(6 ** 2).replace(/(0+|\.)/g, '')
const mejorMp4 = (variantes: any[] = []) =>
  variantes
    .filter(v => (v.type || v.content_type) === 'video/mp4' && (v.src || v.url))
    .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0]

// Baja y comprueba cada video antes de aceptar el motor: si el archivo viene malo, se pasa al siguiente motor.
async function validar(medias: Media[]): Promise<Media[]> {
  const listos: Media[] = []
  try {
    for (const m of medias.slice(0, 10)) listos.push(m.type === 'video' ? await bajarVideoTikTok({ ...m, referer: 'https://x.com/' }) : m)
  } catch (e) {
    listos.forEach(m => borrar(m.ruta))
    throw e
  }
  return listos
}

export async function obtenerMediaTwitter(link: string): Promise<Media[]> {
  const id = idDeTweet(link)
  if (!id) throw new Error('Ese link no parece ser de un tweet/post de X válido.')

  // 1) Syndication de X
  try {
    const data = await jsonDe(`https://cdn.syndication.twimg.com/tweet-result?id=${id}&lang=es&token=${tokenTweet(id)}`, { ms: 15000 })
    const medias: Media[] = []
    for (const m of data?.mediaDetails || []) {
      if (m.type === 'photo' && m.media_url_https) medias.push({ type: 'image', url: m.media_url_https })
      else if (m.video_info) {
        const v = mejorMp4(m.video_info.variants)
        if (v) medias.push({ type: 'video', url: v.url || v.src })
      }
    }
    if (!medias.length && data?.video) {
      const v = mejorMp4(data.video.variants)
      if (v) medias.push({ type: 'video', url: v.src || v.url })
    }
    if (!medias.length) for (const foto of data?.photos || []) medias.push({ type: 'image', url: foto.url })
    if (medias.length) return await validar(medias)
  } catch (e) {
    log.warn(`[redes] Syndication de X falló: ${primeraLinea(e)}`)
  }

  // 2) fxtwitter
  try {
    const data = await jsonDe(`https://api.fxtwitter.com/status/${id}`, { ms: 15000 })
    const m = data?.tweet?.media
    const medias: Media[] = [
      ...(m?.videos || []).map((v: any): Media => ({ type: 'video', url: v.url })),
      ...(m?.photos || []).map((f: any): Media => ({ type: 'image', url: f.url }))
    ].filter(x => x.url)
    if (medias.length) return await validar(medias)
  } catch (e) {
    log.warn(`[redes] fxtwitter falló: ${primeraLinea(e)}`)
  }

  // 3) vxtwitter
  try {
    const usuario = link.match(/(?:twitter|x)\.com\/([^/?#]+)\/status/i)?.[1] || 'i'
    const data = await jsonDe(`https://api.vxtwitter.com/${usuario}/status/${id}`, { ms: 15000 })
    const medias: Media[] = (data?.media_extended || [])
      .filter((m: any) => m?.url)
      .map((m: any): Media => ({ type: m.type === 'image' ? 'image' : 'video', url: m.url }))
    if (medias.length) return await validar(medias)
  } catch (e) {
    log.warn(`[redes] vxtwitter falló: ${primeraLinea(e)}`)
  }

  // 4) StellarWA (el mismo servicio que ya usa Spotify)
  try {
    const data = await jsonDe(`https://api.stellarwa.xyz/dl/twitter?url=${encodeURIComponent(link)}&key=${process.env.STELLARWA_KEY || 'api-7dSKm'}`, { ms: 20000 })
    const urls = [...new Set(enlacesDe(data?.data ?? data?.result ?? data))]
    const medias: Media[] = urls
      .filter(u => /\.mp4(\?|$)|video\.twimg|\.(jpe?g|png|webp)(\?|$)|pbs\.twimg/i.test(u))
      .map((u): Media => ({ type: /\.(jpe?g|png|webp)(\?|$)|pbs\.twimg/i.test(u) ? 'image' : 'video', url: u }))
    if (medias.length) return await validar(medias)
  } catch (e) {
    log.warn(`[redes] StellarWA (X) falló: ${primeraLinea(e)}`)
  }

  // 5) yt-dlp
  try {
    return await mediaConYtDlp(link)
  } catch (e) {
    log.warn(`[redes] yt-dlp (X) falló: ${primeraLinea(e)}`)
  }

  throw new Error('Ese tweet no tiene foto ni video, es privado, o los servicios no respondieron desde esta conexión.')
}


export default crearComandoRed({
  name: 'x',
  aliases: ['twitter'],
  description: 'Descarga videos o fotos de un post de X (Twitter)',
  emoji: '🐦',
  titulo: 'X DOWNLOAD',
  regexLink: /(?:^|\/\/|\.)(?:twitter|x)\.com\//i,
  ejemploLink: '.x https://x.com/usuario/status/123456789',
  obtenerPorLink: obtenerMediaTwitter
}) satisfies Plugin
