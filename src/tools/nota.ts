// .nota: convierte un video en nota de video (circular), recortado al centro y de hasta 60 segundos.
import fs from 'node:fs'
import path from 'node:path'
import { card } from '../../core/style.js'
import { log, errMsg } from '../../core/logger.js'
import { conTemporal, correrFfmpeg, extraerMediaDeMensaje, ERROR_PREMIUM, MENSAJE_PREMIUM } from '../stickers/s.js'
import type { Plugin } from '../../core/types.js'

const MAX_SEGUNDOS = 60
const ESPERA_MS = 10_000
const esperas = new Map<string, number>()

const aNota = (buffer: Buffer) =>
  conTemporal('nota', async dir => {
    const entrada = path.join(dir, 'entrada')
    const salida = path.join(dir, 'salida.mp4')
    await fs.promises.writeFile(entrada, buffer)
    await correrFfmpeg([
      '-t', String(MAX_SEGUNDOS), '-i', entrada,
      '-vf', 'crop=min(iw\\,ih):min(iw\\,ih),scale=640:640,setsar=1,format=yuv420p',
      '-c:v', 'libx264', '-profile:v', 'main', '-preset', 'veryfast', '-crf', '27', '-maxrate', '1500k', '-bufsize', '3000k',
      '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', salida
    ])
    return fs.promises.readFile(salida)
  })

export default {
  name: 'nota', aliases: ['videonota', 'ptv'], category: 'Tools', description: 'Convertir un video en nota de video circular', usage: '(respondiendo a un video)',
  async run({ sock, from, sender, msg, reply, usedPrefix: p }) {
    try {
      const media = await extraerMediaDeMensaje(msg, sender, sock)
      if (!media || !media.segundos) {
        return reply(card({ emoji: '🎥', title: 'NOTA DE VIDEO', story: `Responde a un video con *${p}nota* para convertirlo en una nota de video circular.`, tip: `Se recorta al centro en formato cuadrado y dura máximo ${MAX_SEGUNDOS} segundos.` }))
      }
      const falta = (esperas.get(sender) || 0) + ESPERA_MS - Date.now()
      if (falta > 0) return reply(`⏳ Espera ${Math.ceil(falta / 1000)}s antes de volver a usar *${p}nota*.`)
      esperas.set(sender, Date.now())
      await sock.sendMessage(from, { video: await aNota(media.buffer), ptv: true } as any, { quoted: msg })
    } catch (err) {
      if (errMsg(err) === ERROR_PREMIUM) return reply(MENSAJE_PREMIUM)
      log.warn('Error en .nota:', errMsg(err))
      await reply('❌ No se pudo convertir ese video.')
    }
  }
} satisfies Plugin
