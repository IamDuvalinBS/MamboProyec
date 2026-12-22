// .hd: sube la resolución y la nitidez de una imagen con ffmpeg.
import fs from 'node:fs'
import path from 'node:path'
import { loadImage } from '@napi-rs/canvas'
import { card } from '../../core/style.js'
import { log, errMsg } from '../../core/logger.js'
import { conTemporal, correrFfmpeg, extraerMediaDeMensaje, ERROR_PREMIUM, MENSAJE_PREMIUM } from '../stickers/s.js'
import type { Plugin } from '../../core/types.js'

const LADO_MAXIMO = 4096

async function mejorar(buffer: Buffer, pedido: number) {
  const img = await loadImage(buffer)
  const factor = Math.max(1, Math.min(pedido, LADO_MAXIMO / Math.max(img.width, img.height)))
  const ancho = Math.round(img.width * factor)
  const alto = Math.round(img.height * factor)
  const png = buffer.length > 8 && buffer.toString('ascii', 1, 4) === 'PNG'
  const filtro = `hqdn3d=1.2:1.2:2:2,scale=${ancho}:${alto}:flags=lanczos,unsharp=5:5:1.1:5:5:0.0,eq=contrast=1.04:saturation=1.1`
  const resultado = await conTemporal('hd', async dir => {
    const entrada = path.join(dir, 'entrada')
    const salida = path.join(dir, png ? 'salida.png' : 'salida.jpg')
    await fs.promises.writeFile(entrada, buffer)
    await correrFfmpeg(['-i', entrada, '-frames:v', '1', '-vf', filtro, ...(png ? [] : ['-q:v', '2']), salida])
    return fs.promises.readFile(salida)
  })
  return { resultado, png, medidas: `${img.width}×${img.height} → ${ancho}×${alto}` }
}

export default {
  name: 'hd', aliases: ['remini', 'nitidez'], category: 'Tools', description: 'Aumentar la resolución y nitidez de una imagen', usage: '[2-4] [doc]',
  async run({ sock, from, sender, msg, args, reply, usedPrefix: p }) {
    const opciones = args.map(a => a.toLowerCase())
    const factor = Number(opciones.find(a => /^[2-4]$/.test(a))) || 2
    try {
      const media = await extraerMediaDeMensaje(msg, sender, sock)
      if (!media || media.segundos > 0) {
        return reply(card({ emoji: '✨', title: 'IMAGEN HD', story: `Responde a una imagen con *${p}hd*.`, tip: `Opcional: *${p}hd 3* para escalar más o *${p}hd doc* para recibirla sin compresión.` }))
      }
      const r = await mejorar(media.buffer, factor)
      const caption = card({ emoji: '✨', title: 'IMAGEN HD', story: r.medidas })
      const contenido = opciones.includes('doc')
        ? { document: r.resultado, mimetype: r.png ? 'image/png' : 'image/jpeg', fileName: r.png ? 'hd.png' : 'hd.jpg', caption }
        : { image: r.resultado, caption }
      await sock.sendMessage(from, contenido, { quoted: msg })
    } catch (err) {
      if (errMsg(err) === ERROR_PREMIUM) return reply(MENSAJE_PREMIUM)
      log.warn('Error en .hd:', errMsg(err))
      await reply('❌ No se pudo mejorar esa imagen.')
    }
  }
} satisfies Plugin
