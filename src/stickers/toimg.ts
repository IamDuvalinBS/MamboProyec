// .toimg: convierte un sticker en imagen (o en video si es animado).
import fs from 'node:fs'
import path from 'node:path'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { log, errMsg } from '../../core/logger.js'
import { conTemporal, correrFfmpeg, esStickerAnimado, extraerMediaDeMensaje, ERROR_PREMIUM, MENSAJE_PREMIUM } from './s.js'
import type { Plugin } from '../../core/types.js'

const MAX_CUADROS = 150
const esWebp = (b: Buffer) => b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP'

async function aPng(buffer: Buffer): Promise<Buffer> {
  const img = await loadImage(buffer)
  const lienzo = createCanvas(img.width, img.height)
  lienzo.getContext('2d').drawImage(img, 0, 0)
  return Buffer.from(await lienzo.encode('png'))
}

function leerCuadros(buffer: Buffer) {
  let ancho = 512, alto = 512
  const cuadros: Array<{ x: number; y: number; ancho: number; alto: number; duracion: number; sinMezcla: boolean; limpiar: boolean; datos: Buffer }> = []
  let o = 12
  while (o + 8 <= buffer.length && cuadros.length < MAX_CUADROS) {
    const tipo = buffer.toString('ascii', o, o + 4)
    const tam = buffer.readUInt32LE(o + 4)
    const datos = buffer.subarray(o + 8, o + 8 + tam)
    if (tipo === 'VP8X' && datos.length >= 10) {
      ancho = datos.readUIntLE(4, 3) + 1
      alto = datos.readUIntLE(7, 3) + 1
    } else if (tipo === 'ANMF' && datos.length > 16) {
      cuadros.push({
        x: datos.readUIntLE(0, 3) * 2, y: datos.readUIntLE(3, 3) * 2,
        ancho: datos.readUIntLE(6, 3) + 1, alto: datos.readUIntLE(9, 3) + 1,
        duracion: Math.max(datos.readUIntLE(12, 3), 20) / 1000,
        sinMezcla: Boolean(datos[15] & 0x02), limpiar: Boolean(datos[15] & 0x01),
        datos: datos.subarray(16)
      })
    }
    o += 8 + tam + (tam % 2)
  }
  return { ancho, alto, cuadros }
}

// Cada cuadro se envuelve como un WebP suelto para que canvas lo pueda leer.
function webpDeCuadro(c: { ancho: number; alto: number; datos: Buffer }) {
  const vp8x = Buffer.alloc(18)
  vp8x.write('VP8X', 0, 'ascii')
  vp8x.writeUInt32LE(10, 4)
  vp8x[8] = 0x10
  vp8x.writeUIntLE(c.ancho - 1, 12, 3)
  vp8x.writeUIntLE(c.alto - 1, 15, 3)
  const cuerpo = Buffer.concat([Buffer.from('WEBP', 'ascii'), vp8x, c.datos])
  const cab = Buffer.alloc(8)
  cab.write('RIFF', 0, 'ascii')
  cab.writeUInt32LE(cuerpo.length, 4)
  return Buffer.concat([cab, cuerpo])
}

const aVideo = (buffer: Buffer) =>
  conTemporal('toimg', async dir => {
    const { ancho, alto, cuadros } = leerCuadros(buffer)
    if (!cuadros.length) throw new Error('No se encontraron cuadros')
    const lienzo = createCanvas(ancho, alto)
    const ctx = lienzo.getContext('2d')
    const final = createCanvas(ancho, alto)
    const fctx = final.getContext('2d')
    const lista = ['ffconcat version 1.0']
    let anterior: (typeof cuadros)[number] | null = null

    for (const [i, c] of cuadros.entries()) {
      if (anterior?.limpiar) ctx.clearRect(anterior.x, anterior.y, anterior.ancho, anterior.alto)
      if (c.sinMezcla) ctx.clearRect(c.x, c.y, c.ancho, c.alto)
      ctx.drawImage(await loadImage(webpDeCuadro(c)), c.x, c.y)
      anterior = c
      fctx.fillStyle = '#ffffff'
      fctx.fillRect(0, 0, ancho, alto)
      fctx.drawImage(lienzo, 0, 0)
      await fs.promises.writeFile(path.join(dir, `f${i}.png`), Buffer.from(await final.encode('png')))
      lista.push(`file 'f${i}.png'`, `duration ${c.duracion.toFixed(3)}`)
    }
    lista.push(`file 'f${cuadros.length - 1}.png'`)
    await fs.promises.writeFile(path.join(dir, 'lista.txt'), lista.join('\n'))
    const salida = path.join(dir, 'salida.mp4')
    await correrFfmpeg(['-f', 'concat', '-safe', '0', '-i', path.join(dir, 'lista.txt'),
      '-vf', 'fps=20,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-an', '-movflags', '+faststart', salida])
    return fs.promises.readFile(salida)
  })

export default {
  name: 'toimg', aliases: ['aimagen', 'tovideo'], description: 'Convertir un sticker en imagen o video', usage: '(respondiendo a un sticker)',
  async run({ sock, from, sender, msg, reply, usedPrefix: p }) {
    try {
      const media = await extraerMediaDeMensaje(msg, sender, sock)
      if (!media || !esWebp(media.buffer)) return reply(`🖼️ Responde a un sticker con *${p}toimg*.`)
      if (esStickerAnimado(media.buffer)) {
        const video = await aVideo(media.buffer).catch(err => { log.warn('toimg animado:', errMsg(err)); return null })
        if (video) return await sock.sendMessage(from, { video, mimetype: 'video/mp4', gifPlayback: true }, { quoted: msg })
      }
      await sock.sendMessage(from, { image: await aPng(media.buffer) }, { quoted: msg })
    } catch (err) {
      if (errMsg(err) === ERROR_PREMIUM) return reply(MENSAJE_PREMIUM)
      log.warn('Error en .toimg:', errMsg(err))
      await reply('❌ No se pudo convertir ese sticker.')
    }
  }
} satisfies Plugin
