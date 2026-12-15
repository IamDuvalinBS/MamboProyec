import { Binary } from 'mongodb'
import { col } from '../../core/database.js'
import { registry } from '../../core/loader.js'
import { downloadMediaMessage } from '../../core/baileys.js'
import { getContext } from '../../core/utils.js'
import { log, errMsg } from '../../core/logger.js'
import { card } from '../../core/style.js'
import type { Plugin } from '../../core/types.js'

// .setreact <comando> (respondiendo a un sticker): cada vez que alguien use ese comando, el bot manda ese sticker
// respondiendo a su mensaje. Se guarda en Mongo (colección "sticker_reacciones", la misma de Maxi).
// Ningún Baileys público trae todavía la reacción nativa con sticker, por eso el sticker se manda como respuesta.
const COLECCION = 'sticker_reacciones'
const LIMITE_BYTES = 1024 * 1024

const mapa = new Map<string, Buffer>() // "ping" -> webp
let cargado: Promise<void> | null = null

function cargar() {
  return (cargado ??= col(COLECCION).find({}).toArray()
    .then(docs => { for (const d of docs) if (d.sticker?.buffer) mapa.set(String(d._id), Buffer.from(d.sticker.buffer)) })
    .catch(err => { cargado = null; log.warn('No pude leer los sticker-reacciones:', errMsg(err)) }))
}

// ".Ping" / "ping" / "!p" -> nombre principal del comando ("ping"), o null si no existe
const principalDe = (texto: string) => registry.commands.get(texto.trim().toLowerCase().split(/\s+/)[0].replace(/^[.!#]+/, ''))?.name ?? null

const setreactCmd = {
  name: 'setreact',
  aliases: ['addreact'],
  description: 'Elige el sticker con el que el bot reacciona cuando alguien usa un comando',
  usage: '<comando> (respondiendo a un sticker)',
  owner: true,
  async run({ text, msg, from, reply, usedPrefix: p }) {
    const ctx = getContext(msg)
    const citado = ctx.quotedMessage?.stickerMessage
    if (!text || !citado) return reply(card({ emoji: '🎭', title: 'STICKER DE REACCIÓN', story: 'Responde a un *sticker* con el comando que quieres ligar.', tip: [`Ejemplo: *${p}setreact ${p}ping*`, `Ejemplo: *${p}setreact ${p}menu*`] }))

    const comando = principalDe(text)
    if (!comando) return reply(card({ emoji: '❌', title: 'COMANDO NO ENCONTRADO', story: `No existe el comando *${text.split(/\s+/)[0]}*.` }))

    try {
      const origen = { key: { remoteJid: from, id: ctx.stanzaId, participant: ctx.participant }, message: ctx.quotedMessage }
      const buffer = (await downloadMediaMessage(origen as any, 'buffer', {})) as Buffer
      if (!buffer?.length) return reply(card({ emoji: '❌', title: 'STICKER VACÍO', story: 'El sticker llegó vacío.' }))
      if (buffer.length > LIMITE_BYTES) return reply(card({ emoji: '❌', title: 'STICKER MUY PESADO', story: 'Ese sticker pesa más de 1 MB.' }))
      await cargar()
      await col(COLECCION).replaceOne({ _id: comando as any }, { _id: comando, sticker: new Binary(buffer) } as any, { upsert: true })
      mapa.set(comando, buffer)
      await reply(card({ emoji: '🎭', title: 'REACCIÓN GUARDADA', lines: [`• *Comando:* ${p}${comando}`], tip: [`Cada vez que usen *${p}${comando}* reaccionaré con ese sticker.`, `Para quitarlo usa *${p}delreact ${p}${comando}*.`] }))
    } catch (err) {
      await reply(card({ emoji: '❌', title: 'NO SE PUDO GUARDAR', story: `Detalle: ${errMsg(err)}` }))
    }
  }
} satisfies Plugin

const delreactCmd = {
  name: 'delreact',
  aliases: ['quitarreact'],
  description: 'Quita el sticker de reacción de un comando',
  usage: '<comando>',
  owner: true,
  async run({ text, reply, usedPrefix: p }) {
    if (!text) return reply(card({ emoji: '⚠️', title: 'COMANDO REQUERIDO', story: 'Dime qué comando quieres quitar.', tip: `Ejemplo: *${p}delreact ${p}ping*` }))
    await cargar()
    const comando = principalDe(text) || text.trim().toLowerCase().replace(/^[.!#]+/, '')
    if (!mapa.delete(comando)) return reply(card({ emoji: 'ℹ️', title: 'SIN STICKER', story: `*${p}${comando}* no tenía sticker de reacción.` }))
    await col(COLECCION).deleteOne({ _id: comando as any })
    await reply(card({ emoji: '🗑️', title: 'REACCIÓN ELIMINADA', lines: [`• *Comando:* ${p}${comando}`], tip: 'Ya no reacciona con sticker.' }))
  }
} satisfies Plugin

const listreactCmd = {
  name: 'listreact',
  aliases: ['reacts'],
  description: 'Lista los comandos que reaccionan con sticker',
  owner: true,
  async run({ reply, usedPrefix: p }) {
    await cargar()
    const lista = [...mapa.keys()].sort()
    if (!lista.length) return reply(card({ emoji: '📂', title: 'STICKERS DE REACCIÓN', story: 'Todavía no hay comandos con sticker de reacción.', tip: `Usa *${p}setreact <comando>* respondiendo a un sticker.` }))
    await reply(card({ emoji: '🎭', title: 'STICKERS DE REACCIÓN', story: `Comandos con sticker: ${lista.length}`, lines: lista.map((c, i) => `• ${i + 1}. ${p}${c}`), tip: [`*${p}setreact <comando>* — Ligar un sticker`, `*${p}delreact <comando>* — Quitarlo`] }))
  }
} satisfies Plugin

// Sin comando: antes de cada comando manda el sticker ligado (no espera ni frena al comando)
const reaccionar = {
  hooks: {
    beforeCommand({ sock, from, msg, cmd }) {
      const nombre = cmd?.name
      if (!nombre) return
      cargar().then(() => {
        const sticker = mapa.get(nombre)
        if (sticker) return sock.sendMessage(from, { sticker }, { quoted: msg })
      }).catch(err => log.warn(`[sticker-reaccion] No se pudo mandar el sticker de ${nombre}:`, errMsg(err)))
    }
  }
} satisfies Plugin

export default [setreactCmd, delreactCmd, listreactCmd, reaccionar] satisfies Plugin[]
