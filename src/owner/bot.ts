import { config } from '../../core/config.js'
import { saveConfig } from '../../core/database.js'
import { getFotoBot, prepararFoto, setFotoBot } from '../../core/foto.js'
import { downloadMediaMessage } from '../../core/baileys.js'
import { getContext } from '../../core/utils.js'
import { errMsg } from '../../core/logger.js'
import type { Plugin } from '../../core/types.js'

// ═════════ Personalizar el bot (nombre, dueño del menú, moneda, enlaces, foto, prefijos) ═════════
// Todo se guarda en Mongo (colección config, doc "bot"), así sobrevive a los reinicios y a los deploys de Render.
// Los cambios aplican al bot principal y a sus subbots (comparten la misma configuración).
// Nivel: lo cosmético lo pueden hacer los owners; moneda y prefijos (afectan a todo el bot) son solo de dueños.

const limpiar = (t: string) => t.replace(/[*_~`]/g, '').replace(/\s+/g, ' ').trim()

// ───────────── .setnombre <corto> | <largo> ─────────────
const setnombreCmd = {
  name: 'setnombre',
  description: 'Cambia el nombre del bot',
  usage: '<corto> | <largo>',
  owner: true,
  async run({ text, reply, usedPrefix: p }) {
    if (!text) return reply(`⚙️ Uso: *${p}setnombre <nombre corto> | <nombre largo>*\nEjemplo: *${p}setnombre Mambo | Matikanetannhauser*`)
    const [cortoCrudo, largoCrudo] = text.split('|').map(s => limpiar(s || ''))
    const corto = (cortoCrudo || config.botNameShort).slice(0, 30)
    const largo = (largoCrudo || cortoCrudo || config.botNameLong).slice(0, 60)
    config.botNameShort = corto
    config.botNameLong = largo
    await saveConfig()
    await reply(`✅ Nombre corto: *${corto}*\n✅ Nombre largo: *${largo}*`)
  }
} satisfies Plugin

// ───────────── .setowner <nombre> ─────────────
const setownerCmd = {
  name: 'setowner',
  description: 'Cambia el nombre del dueño que sale en el menú',
  usage: '<nombre>',
  owner: true,
  async run({ text, reply, usedPrefix: p }) {
    const nuevo = limpiar(text).slice(0, 60)
    if (!nuevo) return reply(`⚙️ Uso: *${p}setowner <nombre>*`)
    config.ownerName = nuevo
    await saveConfig()
    await reply(`✅ Owner cambiado a: *${nuevo}*`)
  }
} satisfies Plugin

// ───────────── .setlink <canal|grupo|web> <enlace> ─────────────
const ENLACES = {
  canal: { clave: 'channelLink', etiqueta: 'Canal' },
  grupo: { clave: 'groupLink', etiqueta: 'Grupo oficial' },
  web: { clave: 'webLink', etiqueta: 'Página oficial' }
} as const

const setlinkCmd = {
  name: 'setlink',
  description: 'Cambia los enlaces del menú',
  usage: '<canal|grupo|web> <enlace>',
  owner: true,
  async run({ args, reply, usedPrefix: p }) {
    const [tipoCrudo, ...resto] = args
    const tipo = ENLACES[String(tipoCrudo || '').toLowerCase() as keyof typeof ENLACES]
    const valor = resto.join(' ').trim()
    if (!tipo || !valor) {
      return reply(`⚙️ Uso: *${p}setlink <canal|grupo|web> <enlace>*\nEjemplo: *${p}setlink grupo https://chat.whatsapp.com/xxxx*\n\n> Para quitar un enlace usa *${p}setlink grupo quitar*.`)
    }
    if (['quitar', 'reset'].includes(valor.toLowerCase())) {
      config[tipo.clave] = ''
      await saveConfig()
      return reply(`✅ El enlace de *${tipo.etiqueta}* se quitó del menú.`)
    }
    if (!/^https?:\/\/\S+$/i.test(valor)) return reply('⚠️ El enlace debe empezar con *https://*')
    config[tipo.clave] = valor
    await saveConfig()
    await reply(`✅ Enlace de *${tipo.etiqueta}* actualizado.`)
  }
} satisfies Plugin

// ───────────── .setmoneda <nombre> (dueños) ─────────────
const MONEDA_ORIGINAL = config.currency
const setmonedaCmd = {
  name: 'setmoneda',
  description: 'Cambia el nombre de la moneda del bot (solo dueños)',
  usage: '<nombre>',
  dueno: true,
  async run({ text, reply, usedPrefix: p }) {
    const nuevo = limpiar(text)
    if (!nuevo) return reply(`⚙️ Uso: *${p}setmoneda <nombre>*\nEjemplo: *${p}setmoneda 🍪 Galletas*\n\n> Para volver a la moneda original usa *${p}setmoneda reset* (${MONEDA_ORIGINAL}).`)
    if (nuevo.toLowerCase() === 'reset') {
      config.currency = MONEDA_ORIGINAL
      await saveConfig()
      return reply(`✅ La moneda volvió a la original: *${MONEDA_ORIGINAL}*.`)
    }
    if (nuevo.length > 20) return reply(`⚠️ El nombre de la moneda es muy largo (${nuevo.length} de 20 caracteres).`)
    config.currency = nuevo
    await saveConfig()
    await reply(`✅ Moneda cambiada a: *${nuevo}*\n\n> Solo cambia el nombre que se ve en pantalla; los saldos de cada usuario siguen intactos.`)
  }
} satisfies Plugin

// ───────────── .setfoto ─────────────
const setfotoCmd = {
  name: 'setfoto',
  description: 'Cambia la foto del menú y la foto de perfil del bot',
  usage: '[reset]',
  owner: true,
  async run({ sock, from, msg, text, reply, usedPrefix: p }) {
    if (text.toLowerCase() === 'reset') {
      if (!getFotoBot()) return reply('ℹ️ El menú ya usa la foto predeterminada.')
      await setFotoBot(null)
      return reply('✅ La foto del menú volvió a la predeterminada.')
    }

    const ctx = getContext(msg)
    let origen: any = null
    if (msg.message?.imageMessage) origen = msg
    else if (ctx.quotedMessage?.imageMessage) {
      origen = { key: { remoteJid: from, id: ctx.stanzaId, participant: ctx.participant }, message: ctx.quotedMessage }
    }
    if (!origen) return reply(`⚙️ Envía una imagen con *${p}setfoto* como descripción, o responde a una foto con *${p}setfoto*.\n\n> Para volver a la foto predeterminada usa *${p}setfoto reset*.`)

    try {
      const original = (await downloadMediaMessage(origen, 'buffer', {})) as Buffer
      const buffer = await prepararFoto(original)
      if (!buffer) return reply('❌ La imagen es demasiado pesada o no se pudo leer. Prueba con otra.')
      await setFotoBot(buffer)
      let perfil = ''
      try {
        await sock.updateProfilePicture(sock.user.id, buffer)
        perfil = ' También se cambió la foto de perfil del bot.'
      } catch (err) {
        perfil = ` (No se pudo cambiar la foto de perfil de WhatsApp: ${errMsg(err)})`
      }
      await reply(`✅ Foto del menú actualizada y guardada.${perfil}`)
    } catch (err) {
      await reply(`❌ No se pudo cambiar la foto: ${errMsg(err)}`)
    }
  }
} satisfies Plugin

// ───────────── .configbot ─────────────
const configbotCmd = {
  name: 'configbot',
  aliases: ['mibot'],
  description: 'Ver la personalización actual del bot',
  owner: true,
  async run({ reply, usedPrefix: p }) {
    await reply([
      '⚙️ *CONFIGURACIÓN DEL BOT*',
      '',
      `⧼🏷️⧽ *Nombre*:: ${config.botNameShort} / ${config.botNameLong}`,
      `⧼👑⧽ *Dueño en el menú*:: ${config.ownerName}`,
      `⧼🪙⧽ *Moneda*:: ${config.currency}`,
      `⧼🔣⧽ *Prefijos*:: ${config.prefixes.join('  ')}`,
      `⧼🖼️⧽ *Foto del menú*:: ${getFotoBot() ? '✏️ personalizada' : 'predeterminada'}`,
      `⧼📢⧽ *Canal*:: ${config.channelLink || 'sin enlace'}`,
      `⧼👥⧽ *Grupo*:: ${config.groupLink || 'sin enlace'}`,
      `⧼🌐⧽ *Web*:: ${config.webLink || 'sin enlace'}`,
      '',
      `> Comandos: *${p}setnombre*, *${p}setowner*, *${p}setmoneda*, *${p}setfoto*, *${p}setlink*, *${p}prefijos*`
    ].join('\n'))
  }
} satisfies Plugin

// ───────────── .prefijos / .setprefix / .addprefix / .delprefix (dueños) ─────────────
const VALIDO = /^[^\sA-Za-z0-9]{1,3}$/u
const lista = (prefijos: string[]) => prefijos.map(x => `*${x}*`).join('  ')

const prefijosCmd = {
  name: 'prefijos',
  aliases: ['setprefix', 'addprefix', 'delprefix'],
  description: 'Ver o cambiar los prefijos del bot (solo dueños)',
  usage: '| .setprefix <p> | .addprefix <p> | .delprefix <p>',
  dueno: true,
  async run({ command, args, reply, usedPrefix: p }) {
    const valor = args[0]
    const prefijos = [...config.prefixes]

    if (command === 'prefijos' || !valor) {
      return reply(`⚙️ Prefijos activos:: ${lista(prefijos)}\n\nUso:: *${p}setprefix <p>* (reemplaza todos), *${p}addprefix <p>*, *${p}delprefix <p>*`)
    }
    if (!VALIDO.test(valor)) return reply('⚠️ El prefijo debe tener de 1 a 3 caracteres y no puede ser una letra ni un número.')

    if (command === 'setprefix') {
      config.prefixes = [valor]
    } else if (command === 'addprefix') {
      if (prefijos.includes(valor)) return reply(`⚠️ El prefijo *${valor}* ya está activo.`)
      config.prefixes = [...prefijos, valor]
    } else {
      if (!prefijos.includes(valor)) return reply(`⚠️ El prefijo *${valor}* no está activo.`)
      if (prefijos.length === 1) return reply('⚠️ Debe existir al menos un prefijo activo.')
      config.prefixes = prefijos.filter(x => x !== valor)
    }
    config.prefix = config.prefixes[0]
    await saveConfig()
    await reply(`✅ Prefijos activos:: ${lista(config.prefixes)}`)
  }
} satisfies Plugin

export default [setnombreCmd, setownerCmd, setlinkCmd, setmonedaCmd, setfotoCmd, configbotCmd, prefijosCmd] satisfies Plugin[]
