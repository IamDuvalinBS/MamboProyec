// Facebook: videos y reels públicos por enlace. Motores: yt-dlp → HTML de la página.
import type { Plugin } from '../../core/types.js'
import { log } from '../../core/logger.js'
import { crearComandoRed, mediaConYtDlp, primeraLinea, HEADERS, type Media } from './tiktok.js'

async function obtenerMediaFacebook(link: string): Promise<Media[]> {
  try {
    return await mediaConYtDlp(link)
  } catch (e) {
    log.warn(`[redes] yt-dlp (Facebook) falló: ${primeraLinea(e)}`)
  }
  const res = await fetch(link, { headers: { ...HEADERS, 'Sec-Fetch-Mode': 'navigate', Accept: 'text/html' }, signal: AbortSignal.timeout(20000) })
  const html = await res.text()
  const crudo = (html.match(/"browser_native_hd_url":"([^"]+)"/) || html.match(/"browser_native_sd_url":"([^"]+)"/))?.[1]
  if (!crudo) throw new Error('No encontré el video. Puede ser privado o el enlace no es de un video.')
  return [{ type: 'video', url: JSON.parse(`"${crudo}"`) }]
}

export default crearComandoRed({
  name: 'fb',
  aliases: ['facebook'],
  description: 'Descarga videos y reels de Facebook',
  emoji: '📘',
  titulo: 'FACEBOOK DOWNLOAD',
  regexLink: /(?:^|\/\/|\.)(?:facebook\.com|fb\.watch|fb\.com)\//i,
  ejemploLink: '.fb https://www.facebook.com/reel/123456789',
  obtenerPorLink: obtenerMediaFacebook
}) satisfies Plugin
