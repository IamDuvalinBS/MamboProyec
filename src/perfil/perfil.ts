import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { lib } from '../../core/baileys.js'
import { ROOT } from '../../core/config.js'
import { col } from '../../core/database.js'
import { getProfile } from '../../core/profile.js'
import { log, errMsg } from '../../core/logger.js'
import { getTarget, tag, number, esBroma } from '../../core/utils.js'
import { hitosDe, ecoDe } from '../economia/logros.js'
import { topXp } from '../economia/tops.js'
import { getConyuge, nombreGenero, terminacionDe, terminacionPareja, textoCumple, pfpPath } from './ajustes.js'
import type { Plugin, Sock } from '../../core/types.js'

// ═════════ .perfil ═════════
// Solo el comando .perfil (tarjeta con foto, firma y el (!) de mensaje interactivo).
// Los comandos que editan el perfil (.setname, .setbio, .marry...) y el código que comparten están en ajustes.ts.

const FIRMA = 'Estilo de Bardera ✿'
const NOMBRE_BOT = '𝑀𝑎𝑚𝑏𝑜 - 𝑃𝑟𝑜𝑦𝑒𝑐'
const FOTO_DEFECTO = path.join(ROOT, 'assets', 'botpic.jpg')

const pad = (n: number) => String(n).padStart(2, '0')
const fechaCortaNum = (ms: number) => {
  const d = new Date(ms)
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${pad(d.getFullYear() % 100)}`
}

const cursiva = (letras: string) => [...letras].map(l => ({ o: '𝑜', a: '𝑎', x: '𝑥', s: '𝑠' } as Record<string, string>)[l] || l).join('')

type MediaPerfil = { buffer: Buffer | null; tipo: string }

async function obtenerMedia(sock: Sock, jid: string): Promise<MediaPerfil> {
  const ruta = pfpPath(jid)
  const guardada = await fs.promises.readFile(ruta).catch(() => null)
  if (guardada) {
    const tipo = (await fs.promises.readFile(`${ruta}.tipo`, 'utf8').catch(() => 'image')).trim()
    return { buffer: guardada, tipo }
  }
  for (const calidad of ['image', 'preview']) {
    try {
      const url = await sock.profilePictureUrl(jid, calidad)
      const res = await fetch(url)
      if (res.ok) return { buffer: Buffer.from(await res.arrayBuffer()), tipo: 'image' }
    } catch {
      // sin foto pública: se prueba la otra calidad y al final la imagen por defecto
    }
  }
  return { buffer: await fs.promises.readFile(FOTO_DEFECTO).catch(() => null), tipo: 'image' }
}

// Mensaje interactivo (native flow): imagen/video arriba, texto y la firma en el pie. Es lo que muestra el "(!)" de WhatsApp.
// Devuelve false si no se pudo enviar, para usar el mensaje normal de respaldo.
const NODO_BIZ = { tag: 'biz', attrs: {}, content: [{ tag: 'interactive', attrs: { type: 'native_flow', v: '1' }, content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }] }] }

async function enviarInteractivo(sock: Sock, from: string, msg: any, { texto, footer, media, mentions }: { texto: string; footer: string; media: MediaPerfil; mentions: string[] }) {
  if (!lib.generateWAMessageFromContent || !lib.prepareWAMessageMedia) return false
  try {
    const esVideo = media.tipo === 'video' || media.tipo === 'gif'
    const header: Record<string, any> = { title: '', subtitle: '', hasMediaAttachment: false }
    if (media.buffer) {
      const subido = await lib.prepareWAMessageMedia(esVideo ? { video: media.buffer, gifPlayback: media.tipo === 'gif' } : { image: media.buffer }, { upload: sock.waUploadToServer })
      header.hasMediaAttachment = true
      if (esVideo) header.videoMessage = subido.videoMessage
      else header.imageMessage = subido.imageMessage
    }
    const interactiveMessage = {
      body: { text: texto },
      footer: { text: footer },
      header,
      nativeFlowMessage: { buttons: [], messageParamsJson: '' },
      contextInfo: { mentionedJid: mentions }
    }
    const armado = await lib.generateWAMessageFromContent(
      from,
      { viewOnceMessage: { message: { messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2, messageSecret: crypto.randomBytes(32) }, interactiveMessage } } },
      { userJid: sock.user?.id, quoted: msg }
    )
    await sock.relayMessage(from, armado.message, { messageId: armado.key.id, additionalNodes: [NODO_BIZ] })
    return true
  } catch (err) {
    log.warn(`perfil: no pude enviar el mensaje interactivo (${errMsg(err)})`)
    return false
  }
}

/** Puesto por XP total. Usa el ranking en caché de .xptop (los primeros 500); más abajo muestra "+500". */
async function puestoXp(jid: string) {
  try {
    const i = (await topXp(500)).findIndex(u => String(u._id) === jid)
    return i >= 0 ? `#${i + 1}` : '+500'
  } catch {
    return 'Sin registro'
  }
}

async function resumenInsignias(jid: string) {
  const hitos = await hitosDe(jid)
  const logrados = hitos.filter(h => h.logrado)
  const mejor = logrados[logrados.length - 1]
  const total = hitos.length
  return {
    insignias: `${mejor ? `${mejor.emoji} ${mejor.nombre} · ` : ''}${logrados.length}/${total}`,
    misiones: ((await ecoDe(jid)).stats.misiones_cobradas || 0).toLocaleString('es-MX')
  }
}

const perfilCmd: Plugin = {
  name: 'perfil',
  aliases: ['profile'],
  description: 'Ver tu perfil o el de otra persona',
  usage: '[@usuario | responder]',
  async run({ sock, from, sender, msg, args, account, reply }) {
    const target = getTarget(msg, args) || sender
    const p = await getProfile(target)
    const acc = target === sender ? account : undefined
    const stats = (acc || (await col('accounts').findOne({ _id: target as any }, { projection: { stats: 1 } })))?.stats || {}
    const conyuge = await getConyuge(target)
    const eco = await resumenInsignias(target)
    const puesto = await puestoXp(target)

    const estado = cursiva(await terminacionDe(target, 'x'))
    const parejaPlural = cursiva(conyuge ? await terminacionPareja(target, conyuge, 'x') : (await terminacionDe(target, 'x')) + 's')

    const broma = esBroma()

    const texto = [
      `✦₊˚ 𓂃★ ⸝ *${NOMBRE_BOT}*⸝ ✦₊˚`,
      '',
      '         /) /)',
      `      (｡•ㅅ•｡)〝₎₎ 𖥻 𝑃𝑒𝑟𝑓𝑖𝑙 𝑑𝑒 → ${tag(target)} ! ꨄ ˊ˗`,
      '. .╭━∪━∪━⋅𖥔⋅ ━━✶━━━ ⋅𖥔⋅ ━╮',
      `. .┊ ◟﹫ 𝑁𝑜𝑚𝑏𝑟𝑒 → ${p.name || number(target)} ! ꨄ`,
      '     · · ───── ·✶· ───── · ·‧₊˚✧',
      `. .┊◟♯ . / 𝑁𝑖𝑣𝑒𝑙 → ${broma ? '0 (0/0 XP)' : `${p.level} (${p.xp || 0}/${p.level * 100} XP)`}`,
      `. .┊◟♯ . / 𝑃𝑢𝑒𝑠𝑡𝑜 → ${broma ? 0 : puesto}`,
      `. .┊◟♯ . / 𝐼𝑛𝑠𝑖𝑔𝑛𝑖𝑎𝑠 → ${broma ? 0 : eco.insignias}`,
      ...(!broma && (p as any).insigniaNavidad ? [`. .┊◟♯ . / ${(p as any).insigniaNavidad}`] : []),
      `. .┊◟♯ . / 𝑀𝑖𝑠𝑖𝑜𝑛𝑒𝑠 → ${broma ? 0 : eco.misiones} cobradas`,
      `. .┊◟♯ . / 𝐶𝑜𝑚𝑎𝑛𝑑𝑜𝑠 → ${broma ? 0 : (stats.comandos || 0).toLocaleString('es-MX')}`,
      `. .┊◟♯ . / 𝑈𝑠𝑎 𝑒𝑙 𝑏𝑜𝑡 𝑑𝑒𝑠𝑑𝑒 → ${broma ? 0 : stats.desde ? fechaCortaNum(stats.desde) : 'Sin registro'}`,
      '',
      '> ── - ̗̀ ᯠ _ ̫ _ᯄ੭ ¡ 𝑆𝑜𝑏𝑟𝑒 𝑚𝑖 !',
      '',
      `. .┊◟♯ . / 𝐺𝑒́𝑛𝑒𝑟𝑜 → ${(await nombreGenero(target)) || 'No establecido'}`,
      `. .┊◟♯ . / 𝐶𝑢𝑚𝑝𝑙𝑒𝑎𝑛̃𝑜𝑠 → ${p.birthday ? textoCumple(p.birthday) : 'No establecido'}`,
      `. .┊◟♯ . / 𝑃𝑎𝑠𝑎𝑡𝑖𝑒𝑚𝑝𝑜 → ${p.hobby || 'No establecido'}`,
      `. .┊◟♯ . / 𝐵𝑖𝑜𝑔𝑟𝑎𝑓𝑖𝑎 → ${p.bio || 'Sin biografía'}`,
      `. .┊◟♯ . / 𝐶𝑎𝑠𝑎𝑑${estado} 𝑐𝑜𝑛 → ${conyuge ? tag(conyuge) : 'Nadie'}`,
      `. .┊◟♯ . / 𝐶𝑎𝑠𝑎𝑑${parejaPlural} 𝑑𝑒𝑠𝑑𝑒 → ${p.marriedSince || 'No aplica'}`,
      `. .┊◟♯ . / 𝐽𝑢𝑒𝑔𝑜 𝑓𝑎𝑣 → ${p.favGame || 'No establecido'}`,
      `. .┊◟♯ . / 𝑀𝑢𝑠𝑖𝑐𝑎 𝑓𝑎𝑣 → ${p.favMusic || 'No establecido'}`,
      '   ╰━━ ⋅𖥔⋅ ━━━━✶━━━━ ⋅𖥔⋅ ━╯'
    ].join('\n')

    const mentions = conyuge ? [target, conyuge] : [target]
    const caption = `${texto}\n\n${FIRMA}`
    const media = await obtenerMedia(sock, target)
    const { buffer, tipo } = media

    if (await enviarInteractivo(sock, from, msg, { texto, footer: FIRMA, media, mentions })) return
    if (!buffer) return reply({ text: caption, mentions })
    if (tipo === 'video' || tipo === 'gif') {
      return reply({ video: buffer, mimetype: 'video/mp4', gifPlayback: tipo === 'gif', caption, mentions })
    }
    await reply({ image: buffer, caption, mentions })
  }
}

export default perfilCmd satisfies Plugin
