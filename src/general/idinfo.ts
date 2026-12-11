import { col, flushAccounts } from '../../core/database.js'
import { card, denied } from '../../core/style.js'
import { fmt, getTarget, number } from '../../core/utils.js'
import type { Plugin } from '../../core/types.js'

// .idinfo            -> tus IDs (jid / lid / número) y lo que tienes en Mongo
// .idinfo json       -> igual, pero además manda el documento crudo de Mongo
// .idinfo buscar     -> además busca otras cuentas con los mismos últimos 10 dígitos o el mismo nombre
// .idinfo dueño xerneas gholdengo -> (owner) quién tiene hoy esos personajes y quién los tuvo (gacha)
// .idinfo @user      -> (solo owner) lo mismo de otra persona (mención, respuesta o número)
const PN = '@s.whatsapp.net'
const isLid = (j: string) => j.endsWith('@lid')
const isPN = (j: string) => j.endsWith(PN)

// Un número de México puede estar guardado como 521XXXXXXXXXX o como 52XXXXXXXXXX
function variants(pn: string): string[] {
  const n = number(pn)
  if (/^521\d{10}$/.test(n)) return [pn, `52${n.slice(3)}${PN}`]
  if (/^52\d{10}$/.test(n)) return [pn, `521${n.slice(2)}${PN}`]
  return [pn]
}

const dato = (v: unknown) => (v === undefined || v === null || v === '' ? null : String(v))

function resumenCuenta(d: any): string[] {
  const p = d.profile || {}
  const campos = Object.keys(d).filter(k => k !== '_id')
  return [
    `   ⛁ Mano: ${fmt(d.wallet || 0)} | Banco: ${fmt(d.bank || 0)}`,
    `   ✦ Nivel ${p.level ?? 1} (xp ${p.xp ?? 0})${p.name ? ` · nombre: ${p.name}` : ''}${p.marriedTo ? ` · casado con ${number(p.marriedTo)}` : ''}`,
    `   ⌘ Comandos usados: ${d.stats?.comandos ?? 0} | Cooldowns: ${Object.keys(d.cooldowns || {}).length} | Negocios: ${Object.keys(d.negocios || {}).length} | Mascotas: ${d.mascotas ? 'sí' : 'no'} | Préstamo: ${d.prestamo ? 'sí' : 'no'}`,
    `   ▤ Campos: ${campos.join(', ') || '(vacío)'}`
  ]
}

export default {
  name: 'idinfo',
  aliases: ['miid', 'whoami', 'miinfo', 'lid', 'idcuenta'],
  description: 'Ver tus IDs de WhatsApp (jid/lid/número) y tus datos en la base de datos',
  usage: '| json | buscar | dueño <personaje> | @usuario (owner)',
  category: 'general',
  async run({ sock, msg, from, sender, args, isOwner, isGroup, reply }) {
    const sub = (args[0] || '').toLowerCase()
    if (['dueño', 'dueno', 'quien', 'owner'].includes(sub)) {
      if (!isOwner) return reply(denied('Solo los owners pueden ver quién tiene un personaje.'))
      const nombres = args.slice(1).map(a => a.trim()).filter(a => a.length >= 3).slice(0, 5)
      if (!nombres.length) return reply('Uso: *.idinfo dueño xerneas gholdengo*')
      const fechaS = (t: unknown) => (Number(t) ? new Date(Number(t) * 1000).toLocaleString('es-MX', { timeZone: 'America/Mexico_City' }) : '?')
      const out: string[] = []
      for (const n of nombres) {
        const esc = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const chars = await col('gacha_personajes').find({ nombre: { $regex: esc, $options: 'i' } }).limit(5).toArray()
        if (!chars.length) { out.push(`❌ "${n}": no existe en gacha_personajes`, ''); continue }
        for (const c of chars) {
          const cid = Number(c._id)
          const due = await col('gacha_propiedad').find({ char_id: cid }).limit(20).toArray()
          const log = await col('gacha_niveles_log').find({ char_id: cid }).limit(20).toArray()
          out.push(`🎴 ${c.nombre} (#${cid}${c.rareza ? ' · ' + c.rareza : ''})`)
          out.push(due.length ? `   Dueños hoy: ${due.map(f => `${f.usuario} (nv ${f.nivel ?? 1}, ${fechaS(f.obtenido)})`).join('; ')}` : '   Dueños hoy: nadie')
          out.push(log.length ? `   Historial de nivel: ${log.map(l => `${l.usuario} (nv ${l.nivel}, ${fechaS(l.actualizado)})`).join('; ')}` : '   Historial de nivel: ninguno', '')
        }
      }
      return reply(card({ emoji: '🎴', title: 'Dueños en el gacha', lines: out }))
    }

    const wantsJson = args.some(a => a.toLowerCase() === 'json')
    const target = getTarget(msg, args)
    if (target && target !== sender && !isOwner) return reply(denied('Solo los owners pueden revisar los datos de otra persona.'))
    const who = target && isOwner ? target : sender
    const esPropio = who === sender

    // ───── 1. Qué ID mandó WhatsApp en este mensaje (solo si es el tuyo) ─────
    const k = msg.key || {}
    const crudo = esPropio
      ? ([
          ['remoteJid', k.remoteJid], ['participant', k.participant], ['participantAlt', k.participantAlt],
          ['participantPn', k.participantPn], ['remoteJidAlt', k.remoteJidAlt], ['senderPn', k.senderPn], ['fromMe', k.fromMe]
        ] as [string, unknown][]).filter(([, v]) => dato(v))
      : []

    // ───── 2. Relación LID ↔ número (colección alias_lid + el mapa interno de Baileys) ─────
    let pn: string | null = isPN(who) ? who : null
    const lids = new Set<string>(isLid(who) ? [who] : [])
    const alias = col('alias_lid')
    let origenMapa = ''

    if (isLid(who)) {
      const d = await alias.findOne({ _id: who as any })
      if (d?.pn) { pn = String(d.pn); origenMapa = 'alias_lid (Mongo)' }
    }
    if (pn) for (const d of await alias.find({ pn: { $in: variants(pn) } }).toArray()) lids.add(String(d._id))

    const mapa = sock.signalRepository?.lidMapping
    try {
      if (isLid(who) && !pn) {
        const r = await mapa?.getPNForLID?.(who)
        if (typeof r === 'string' && r) { pn = r.includes('@') ? r : r + PN; origenMapa = 'mapa interno de Baileys' }
      }
      if (pn) {
        const r = await mapa?.getLIDForPN?.(pn)
        if (typeof r === 'string' && r) lids.add(r.includes('@') ? r : r + '@lid')
      }
    } catch {}

    // ───── 3. Cuentas en Mongo bajo cualquiera de esos IDs ─────
    await flushAccounts().catch(() => {}) // que Mongo ya tenga lo último que está en memoria
    const ids = [...new Set([...(pn ? variants(pn) : []), ...lids, who])]
    const docs = await col('accounts').find({ _id: { $in: ids as any } }).toArray()
    const porId = new Map(docs.map(d => [String(d._id), d]))

    const lineas: string[] = []
    lineas.push(`*ID que usa el bot:* ${who}`, `*Número:* ${number(pn || who)}${isLid(who) && !pn ? ' (no resuelto aún)' : ''}`)

    if (crudo.length) {
      lineas.push('', '*Lo que mandó WhatsApp en este mensaje:*')
      for (const [n, v] of crudo) lineas.push(`   • ${n}: ${v}`)
    }

    lineas.push('', '*Relación de IDs:*')
    lineas.push(`   • Número (jid): ${pn || '❌ no encontrado'}`)
    lineas.push(`   • LID: ${lids.size ? [...lids].join(', ') : '❌ no encontrado'}`)
    if (origenMapa) lineas.push(`   • Resuelto con: ${origenMapa}`)

    lineas.push('', '*Cuentas en Mongo (colección accounts):*')
    for (const id of ids) {
      const d = porId.get(id)
      lineas.push(`${d ? '✅' : '▫️'} ${id}${id === who ? '  ← la que usa el bot' : ''}`)
      if (d) lineas.push(...resumenCuenta(d))
    }

    const conDatos = ids.filter(i => porId.has(i))
    const avisos: string[] = []
    if (!porId.has(who)) avisos.push(conDatos.length ? 'El bot usa un ID que no tiene cuenta, pero otro ID tuyo sí. Ahí se te pierden datos.' : 'Aún no tienes cuenta guardada (se crea al usar un comando de economía).')
    if (conDatos.length > 1) avisos.push('Hay varias cuentas para la misma persona (no se unificaron). Se unifican cuando el bot aprende el LID ↔ número.')
    if (isLid(who) && !pn) avisos.push('El bot no pudo convertir este LID a número, por eso trabaja con la cuenta @lid.')

    // ───── 3b. Búsqueda amplia (.idinfo buscar): cuentas con los mismos últimos 10 dígitos o el mismo nombre ─────
    if (args.some(a => /^(buscar|search)$/i.test(a))) {
      const ult = number(pn || who).slice(-10)
      const nombre = dato(porId.get(who)?.profile?.name)
      const filtro: any[] = []
      if (/^\d{10}$/.test(ult)) filtro.push({ _id: { $regex: ult } })
      if (nombre) filtro.push({ 'profile.name': nombre })
      const extra: any[] = filtro.length
        ? await col('accounts').find({ $or: filtro, _id: { $nin: ids as any } }).limit(10).maxTimeMS(15000).toArray().catch(() => [] as any[])
        : []
      lineas.push('', '*Búsqueda amplia (mismos últimos 10 dígitos o mismo nombre):*')
      if (!extra.length) lineas.push('   ▫️ No hay otras cuentas parecidas.')
      for (const d of extra) lineas.push(`🔎 ${d._id}`, ...resumenCuenta(d))
      if (extra.length) avisos.push('Hay cuentas parecidas con otro ID: ahí pueden estar los datos viejos.')
      docs.push(...extra)

      // Copias guardadas por .respaldo (colección `respaldos`): ahí puede estar lo que se perdió
      const claves = [...new Set([...ids, ...extra.map(d => String(d._id))])].map(i => `accounts/${i}`)
      const copias: any[] = await col('respaldos').find({ _id: { $in: claves as any } }).toArray().catch(() => [] as any[])
      // Gacha / Pokémon: colección gacha_propiedad (usuario|char_id) con los nombres en gacha_personajes
      const idsGacha = [...new Set([...ids, ...extra.map(d => String(d._id))])]
      const filtroGacha: any[] = [{ usuario: { $in: idsGacha } }]
      if (/^\d{10}$/.test(ult)) filtroGacha.push({ usuario: { $regex: ult } })
      const propias: any[] = await col('gacha_propiedad').find({ $or: filtroGacha }).limit(200).maxTimeMS(15000).toArray().catch(() => [] as any[])
      lineas.push('', '*Gacha / Pokémon (gacha_propiedad):*')
      if (!propias.length) lineas.push('   ▫️ No hay personajes bajo estos IDs.')
      const porUsuario = new Map<string, any[]>()
      for (const f of propias) porUsuario.set(String(f.usuario), [...(porUsuario.get(String(f.usuario)) || []), f])
      const nombres = new Map<number, string>()
      if (propias.length) {
        const chars = await col('gacha_personajes').find({ _id: { $in: [...new Set(propias.map(f => Number(f.char_id)))] as any } }).project({ nombre: 1 }).toArray().catch(() => [] as any[])
        for (const c of chars) nombres.set(Number(c._id), String(c.nombre))
      }
      for (const [u, filas] of porUsuario) {
        const lista = filas.slice(0, 15).map(f => `${nombres.get(Number(f.char_id)) ?? '#' + f.char_id} (nv ${f.nivel ?? 1})`).join(', ')
        lineas.push(`🎴 ${u}${u === who ? '  ← la que usa el bot' : ''}`, `   ${filas.length} personaje(s): ${lista}${filas.length > 15 ? '…' : ''}`)
      }
      const filtroLog: any[] = [{ usuario: { $in: idsGacha } }]
      if (/^\d{10}$/.test(ult)) filtroLog.push({ usuario: { $regex: ult } })
      const logs: any[] = await col('gacha_niveles_log').find({ $or: filtroLog }).limit(100).maxTimeMS(15000).toArray().catch(() => [] as any[])
      if (logs.length) {
        lineas.push('', '*Historial de niveles (gacha_niveles_log):*')
        const porLog = new Map<string, string[]>()
        for (const l of logs) porLog.set(String(l.usuario), [...(porLog.get(String(l.usuario)) || []), `${l.nombre ?? '#' + l.char_id} (nv ${l.nivel})`])
        for (const [u, nombres] of porLog) lineas.push(`📜 ${u}: ${nombres.slice(0, 15).join(', ')}${nombres.length > 15 ? '…' : ''}`)
      }
      if (porUsuario.size && ![...porUsuario.keys()].includes(who)) avisos.push('Sus personajes están bajo un ID distinto al que usa el bot.')

      lineas.push('', '*Copias en respaldos (colección respaldos):*')
      if (!copias.length) lineas.push('   ▫️ No hay copias de estos IDs.')
      for (const c of copias) {
        let d: any = {}
        try { d = JSON.parse(c.datos) } catch {}
        const cuando = c.actualizado ? new Date(c.actualizado).toLocaleString('es-MX', { timeZone: 'America/Mexico_City' }) : 'fecha desconocida'
        lineas.push(`💾 ${c.id} · copia del ${cuando}`, ...resumenCuenta(d))
        docs.push({ _copiaRespaldo: c.id, ...d })
      }
    }

    // ───── 4. Advertencias en este grupo ─────
    if (isGroup) {
      const w = (await col('warns').findOne({ _id: from as any }))?.w || {}
      const claves = [...new Set(ids.map(number))]
      const hay = claves.filter(c => w[c])
      lineas.push('', `*Warns en este grupo:* ${hay.length ? hay.map(c => `${c} → ${w[c]}`).join(', ') : '0'}`)
    }

    await reply(card({ emoji: '🪪', title: 'ID Info', lines: lineas, tip: avisos.length ? avisos.map(a => `⚠️ ${a}`) : undefined }))

    // ───── 5. Documento crudo ─────
    if (wantsJson) {
      if (!docs.length) return reply('No hay documentos en `accounts` para mostrar.')
      for (const d of docs) {
        const txt = JSON.stringify(d, null, 1)
        await reply('```' + (txt.length > 3000 ? txt.slice(0, 3000) + '\n… (recortado)' : txt) + '```')
      }
    }
  }
} satisfies Plugin
