import type { Plugin } from '../../core/types.js'
import { card } from '../../core/style.js'

// ════════════════════════════════════════════════════════════════
//  checkban / appeal — estado y apelación de un número
//  Endpoints no oficiales: v.whatsapp.net + formulario de soporte
// ════════════════════════════════════════════════════════════════

const UA_WA = 'WhatsApp/2.24.6.77 A'
const UA_WEB =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'
const FORM = 'https://www.whatsapp.com/contact/noclient/'
const TIMEOUT = 15_000

// WhatsApp no documenta el campo `platform` ni sus valores válidos.
// Se descubren una vez y se cachean; si el servidor los cambia, se re-resuelve.
const CAMPOS = ['platform', 'plat', 'device_platform', 'platform_type', 'device']
const VALORES = ['android', 'ANDROID', 'ios', 'smba', 'smbi', 'smb', 'web', 'desktop', 'chrome', '1', '10', '11']
const CACHE_MS = 6 * 60 * 60 * 1000

// Si WhatsApp cambia el formulario, se ajusta aquí.
const CAMPOS_FORM = {
  locale: 'es',
  platform: 'android',
  category: 'account',
  subcategory: 'banned',
  email: ''
} as const

const TEXTO_DEF =
  'Mi cuenta fue suspendida y me gustaría solicitar una revisión. El número se usa de forma ' +
  'personal, desde un solo dispositivo, y no he realizado envíos masivos ni usado clientes no oficiales. ' +
  'El teléfono recibe SMS con normalidad y la cuenta estaba vinculada a la app oficial de WhatsApp.'

// ─────────────────────────── Tipos ───────────────────────────

interface WaResp {
  status?: string
  reason?: string
  retry_after?: number
  exists?: boolean
  wa_old?: boolean
  ban_info?: string
  param?: string | { code?: string; token?: string }
}

type Plataforma = { campo: string; valor: string }

type Estado =
  | { tipo: 'no_registrado' }
  | { tipo: 'activo'; retryAfter?: number }
  | { tipo: 'bloqueado'; infraccion?: string; token: string }
  | { tipo: 'indeterminado'; motivo: string; retryAfter?: number }

interface Entrada {
  numero: string
  motivo: string
  tokenManual?: string
}

// ────────────────────────── Utilidades ───────────────────────

const CC = new Set([
  '52', '54', '57', '56', '51', '55', '53', '58', '34', '39', '44', '49', '33', '48', '351', '380',
  '7', '1', '20', '27', '30', '31', '32', '36', '40', '41', '43', '45', '46', '47', '60', '61',
  '62', '63', '64', '65', '66', '81', '82', '84', '86', '90', '91', '92', '93', '94', '95', '98',
  '212', '213', '216', '218', '220', '221', '222', '223', '224', '225', '226', '227', '228', '229',
  '230', '231', '232', '233', '234', '235', '236', '237', '238', '239', '240', '241', '242', '243',
  '244', '245', '246', '248', '249', '250', '251', '252', '253', '254', '255', '256', '257', '258',
  '260', '261', '262', '263', '264', '265', '266', '267', '268', '269', '297', '298', '299', '350',
  '352', '353', '354', '355', '356', '357', '358', '359', '370', '371', '372', '373', '374', '375',
  '376', '377', '378', '379', '381', '382', '383', '385', '386', '387', '389', '420', '421', '423',
  '500', '501', '502', '503', '504', '505', '506', '507', '509', '590', '591', '592', '593', '594',
  '595', '596', '597', '598', '599', '670', '672', '673', '674', '675', '676', '677', '678', '679',
  '680', '681', '682', '683', '685', '686', '687', '688', '689', '690', '691', '692', '850', '852',
  '853', '855', '856', '880', '886', '960', '961', '962', '963', '964', '965', '966', '967', '968',
  '970', '971', '972', '973', '974', '975', '976', '977', '992', '993', '994', '995', '996', '998'
])

const LC: Record<string, string> = {
  '52': 'MX', '54': 'AR', '57': 'CO', '56': 'CL', '51': 'PE', '55': 'BR', '53': 'CU',
  '58': 'VE', '591': 'BO', '593': 'EC', '595': 'PY', '598': 'UY', '34': 'ES', '1': 'US',
  '39': 'IT', '44': 'GB', '49': 'DE', '33': 'FR', '7': 'RU', '20': 'EG', '27': 'ZA',
  '60': 'MY', '62': 'ID', '63': 'PH', '65': 'SG', '66': 'TH', '84': 'VN', '86': 'CN',
  '90': 'TR', '91': 'IN', '92': 'PK', '212': 'MA', '213': 'DZ', '216': 'TN', '234': 'NG',
  '254': 'KE', '966': 'SA', '971': 'AE'
}
const lcDe = (cc: string) => LC[cc] ?? 'US'

const MOTIVOS: Record<string, string> = {
  too_recent: 'WhatsApp pidió código hace poco',
  too_many: 'Demasiadas solicitudes seguidas',
  invalid_number: 'Número inválido para ese país',
  missing_param: 'Petición incompleta',
  bad_param: 'Falta o sobra un parámetro en la petición',
  fail: 'Rechazo genérico del servidor',
  '': 'Sin motivo en la respuesta'
}

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

const rand = (n: number) =>
  Array.from({ length: n }, () => {
    const abc = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
    return abc[Math.floor(Math.random() * abc.length)]
  }).join('')

const randToken = () => Buffer.from(rand(24)).toString('base64')

function partirNumero(bruto: string): { cc: string; phone: string } | null {
  const d = bruto.replace(/\D/g, '')
  if (d.length < 8 || d.length > 15) return null
  for (const len of [3, 2, 1]) {
    const cc = d.slice(0, len)
    if (CC.has(cc) && d.length - len >= 7) return { cc, phone: d.slice(len) }
  }
  return null
}

const bonito = (p: { cc: string; phone: string }) => `+${p.cc} ${p.phone}`

const objParam = (p: WaResp['param']) => (p && typeof p === 'object' ? p : undefined)

// Cualquiera de estas tres señales implica bloqueo confirmado.
function senalBan(rq: WaResp): { baneado: boolean; infraccion?: string; token?: string } {
  const p = objParam(rq.param)
  const baneado = rq.reason === 'blocked' || !!p?.token || !!rq.ban_info
  return { baneado, infraccion: p?.code ?? rq.ban_info, token: p?.token }
}

const esBadParamDe = (r: WaResp, campo: string) => r.reason === 'bad_param' && r.param === campo

async function pedir(url: string, init: RequestInit = {}) {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), TIMEOUT)
  try {
    return await fetch(url, { ...init, signal: ctrl.signal })
  } finally {
    clearTimeout(t)
  }
}

// ─────────────── Resolución del campo `platform` ─────────────

let cachePlat: Plataforma | null = null
let cacheFecha = 0
let ultimoFallo: string | undefined

function recordarFallo(r: WaResp) {
  if (r.reason === 'bad_param' && typeof r.param === 'string') ultimoFallo = r.param
}

async function pedirExist(p: { cc: string; phone: string }, plat: Plataforma): Promise<WaResp> {
  return (await (
    await pedir(
      `https://v.whatsapp.net/v2/exist?cc=${p.cc}&in=${p.phone}&lg=es&lc=${lcDe(p.cc)}` +
        `&id=${rand(16)}&token=${encodeURIComponent(randToken())}&mistyped=6` +
        `&network_radio_type=2&simnum=1&simulator=0&autoconf_type=1` +
        `&${plat.campo}=${encodeURIComponent(plat.valor)}`,
      { headers: { 'User-Agent': UA_WA } }
    )
  ).json()) as WaResp
}

// El campo pasó si el servidor no lo marca como bad_param.
const campoAceptado = (r: WaResp, campo: string) =>
  r.status === 'ok' || r.reason === 'blocked' || (!!r.reason && !esBadParamDe(r, campo))

async function resolverPlataforma(
  p: { cc: string; phone: string },
  volcar?: (o: unknown) => void
): Promise<Plataforma | null> {
  if (cachePlat && Date.now() - cacheFecha < CACHE_MS) return cachePlat

  const probar = async (plat: Plataforma): Promise<Plataforma | null> => {
    const r = await pedirExist(p, plat)
    volcar?.({ [plat.campo]: plat.valor, respuesta: r })
    recordarFallo(r)
    return campoAceptado(r, plat.campo) ? plat : null
  }

  for (const valor of VALORES) {
    const ok = await probar({ campo: 'platform', valor })
    if (ok) {
      cachePlat = ok
      cacheFecha = Date.now()
      return ok
    }
    await sleep(400)
  }

  for (const campo of CAMPOS.filter(c => c !== 'platform')) {
    const ok = await probar({ campo, valor: 'android' })
    if (ok) {
      cachePlat = ok
      cacheFecha = Date.now()
      return ok
    }
    await sleep(400)
  }

  return null
}

// ─────────────────────── Consultas a WhatsApp ────────────────

async function pedirCodigo(p: { cc: string; phone: string }, plat: Plataforma): Promise<WaResp> {
  return (await (
    await pedir('https://v.whatsapp.net/v2/code', {
      method: 'POST',
      headers: { 'User-Agent': UA_WA, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        cc: p.cc,
        in: p.phone,
        lg: 'es',
        lc: lcDe(p.cc),
        id: rand(16),
        token: randToken(),
        mistyped: '6',
        network_radio_type: '2',
        simnum: '1',
        simulator: '0',
        autoconf_type: '1',
        hasinrc: '1',
        rc: '0',
        pid: rand(12),
        [plat.campo]: plat.valor,
        method: 'sms',
        backup_token: '',
        backup_token_type: ''
      })
    })
  ).json()) as WaResp
}

async function consultarEstado(
  numero: string,
  volcar?: (o: unknown) => void,
  forzada?: Plataforma
): Promise<Estado> {
  const p = partirNumero(numero)
  if (!p) return { tipo: 'no_registrado' }

  if (forzada) {
    cachePlat = forzada
    cacheFecha = Date.now()
  }

  let plat = await resolverPlataforma(p, volcar)
  if (!plat) {
    return {
      tipo: 'indeterminado',
      motivo: `${MOTIVOS.bad_param}${ultimoFallo ? ` — el servidor exige "${ultimoFallo}"` : ''}`
    }
  }

  const ex = await pedirExist(p, plat)
  volcar?.({ exist: ex })

  if (ex.status === 'ok' && ex.exists === false && !ex.wa_old) return { tipo: 'no_registrado' }

  await sleep(1300)

  let rq = await pedirCodigo(p, plat)
  volcar?.({ code: rq })

  // El servidor cambió el campo: se invalida el caché y se re-resuelve una vez.
  if (esBadParamDe(rq, plat.campo)) {
    recordarFallo(rq)
    cachePlat = null
    const plat2 = await resolverPlataforma(p, volcar)
    if (!plat2) {
      return {
        tipo: 'indeterminado',
        motivo: `${MOTIVOS.bad_param}${ultimoFallo ? ` — el servidor exige "${ultimoFallo}"` : ''}`
      }
    }
    await sleep(1300)
    rq = await pedirCodigo(p, plat2)
    volcar?.({ codeReintentoCampo: rq })
  }

  // Un solo reintento cuando nos frenan por ritmo
  if (rq.reason === 'too_recent' || rq.reason === 'too_many') {
    await sleep(Math.min(rq.retry_after ?? 8, 20) * 1000)
    rq = await pedirCodigo(p, cachePlat ?? plat)
    volcar?.({ codeReintento: rq })
  }

  const ban = senalBan(rq)
  if (ban.baneado) {
    return { tipo: 'bloqueado', infraccion: ban.infraccion, token: ban.token ?? '' }
  }

  if (rq.status === 'ok') return { tipo: 'activo', retryAfter: rq.retry_after }

  return {
    tipo: 'indeterminado',
    motivo: MOTIVOS[rq.reason ?? ''] ?? rq.reason ?? 'desconocido',
    retryAfter: rq.retry_after
  }
}

async function enviarApelacion(p: { cc: string; phone: string }, token: string, texto: string) {
  const res = await pedir(FORM, {
    method: 'POST',
    redirect: 'follow',
    headers: {
      'User-Agent': UA_WEB,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept-Language': 'es-ES,es;q=0.9',
      Origin: 'https://www.whatsapp.com',
      Referer: FORM
    },
    body: new URLSearchParams({
      ...CAMPOS_FORM,
      cc: p.cc,
      phone: p.phone,
      token,
      text: texto,
      _form_name: 'noclient'
    })
  })
  return { status: res.status, html: await res.text() }
}

function parsearEntrada(args: string[]): Entrada {
  const bruto = args.join(' ').trim()
  const m = bruto.match(/--t=(\S+)/)
  const limpio = m ? bruto.replace(m[0], '').trim() : bruto
  const [numPart, ...resto] = limpio.split('|')
  return {
    numero: (numPart ?? '').trim(),
    motivo: resto.join('|').trim(),
    tokenManual: m?.[1]
  }
}

// Override manual: --plat=valor y --campo=nombre
function plataformaForzada(args: string[]): Plataforma | undefined {
  const v = args.join(' ').match(/--plat=(\S+)/)?.[1]
  if (!v) return undefined
  const c = args.join(' ').match(/--campo=(\S+)/)?.[1] ?? 'platform'
  return { campo: c, valor: v }
}

// Cooldowns: checkban gasta SMS, appeal gasta token.
const ultimoUso = new Map<string, number>()

function enEspera(clave: string, segundos: number): number {
  const ultimo = ultimoUso.get(clave) ?? 0
  const falta = Math.ceil((ultimo + segundos * 1000 - Date.now()) / 1000)
  return falta > 0 ? falta : 0
}

// ═════════════════════════ Comandos ═════════════════════════

const checkbanCmd = {
  name: 'checkban',
  aliases: ['bancheck', 'estadonum'],
  description: 'Consulta si un número está activo o suspendido en WhatsApp',
  usage: '[--raw] [--plat=valor] [--campo=nombre] <número con código de país>',
  dueno: false,
  async run({ msg, args, reply, usedPrefix: p }) {
    const crudo = args.includes('--raw')
    const forzada = plataformaForzada(args)
    const entrada = args
      .filter(a => a !== '--raw' && !a.startsWith('--plat=') && !a.startsWith('--campo='))
      .join(' ')
      .trim()

    if (!entrada) {
      return reply(
        `⚠️ Uso correcto: *${p}checkban +52 55 1234 5678*\n\n> Devuelve estado, código de infracción y token de apelación si está suspendido. Añade *--raw* para ver la respuesta del servidor.`
      )
    }

    const clave = `check:${msg.sender ?? msg.chat}`
    const espera = enEspera(clave, 20)
    if (espera) return reply(`⏳ Espera *${espera}s* antes de consultar otro número.`)

    const p2 = partirNumero(entrada)
    if (!p2) return reply('⚠️ Ese número no parece válido. Incluye el código de país.')
    ultimoUso.set(clave, Date.now())

    const volcados: unknown[] = []
    let estado: Estado
    try {
      estado = await consultarEstado(entrada, o => volcados.push(o), forzada)
    } catch (e) {
      return reply(`⚠️ Falló la consulta: *${(e as Error).message}*`)
    }

    const raw = crudo ? `\n\n\`\`\`${JSON.stringify(volcados, null, 1).slice(0, 1200)}\`\`\`` : ''

    if (estado.tipo === 'no_registrado') {
      return reply(
        card({
          emoji: '❌',
          title: 'NO REGISTRADO',
          subtitle: bonito(p2),
          lines: ['⌗ *ESTADO::* Sin cuenta de WhatsApp'],
          tip: 'Ese número no tiene una cuenta asociada.'
        }) + raw
      )
    }

    if (estado.tipo === 'activo') {
      return reply(
        card({
          emoji: '✅',
          title: 'CUENTA ACTIVA',
          subtitle: bonito(p2),
          lines: ['⌗ *ESTADO::* Activo, sin bloqueos'],
          tip: estado.retryAfter
            ? `Último código pedido hace ${estado.retryAfter}s.`
            : 'SMS encolado. "ok" confirma entregabilidad, no descarta un ban reciente.'
        }) + raw
      )
    }

    if (estado.tipo === 'indeterminado') {
      return reply(
        card({
          emoji: '❔',
          title: 'ESTADO INDETERMINADO',
          subtitle: bonito(p2),
          lines: [`⌗ *MOTIVO::* ${estado.motivo}`],
          tip:
            'WhatsApp no confirmó ni bloqueo ni actividad. Reintenta en unos minutos con *--raw*, o fuerza el campo con *--plat=android --campo=platform*.'
        }) + raw
      )
    }

    const lines = [
      '⌗ *ESTADO::* Suspendido',
      `⌗ *INFRACCIÓN::* ${estado.infraccion ?? 'desconocida'}`
    ]
    if (estado.token) lines.push(`⌗ *TOKEN::* ${estado.token}`)

    return reply(
      card({
        emoji: '🚫',
        title: 'CUENTA SUSPENDIDA',
        subtitle: bonito(p2),
        lines,
        tip: estado.token
          ? `Apela con *${p}appeal --t=${estado.token} ${bonito(p2)}*`
          : 'Sin token. Usa el modo manual de appeal.'
      }) + raw
    )
  }
} satisfies Plugin

const appealCmd = {
  name: 'appeal',
  aliases: ['apelar', 'recurrir'],
  description: 'Apela una suspensión usando su token',
  usage: '[--t=TOKEN] <número> | <motivo>',
  dueno: false,
  async run({ msg, args, reply, usedPrefix: p }) {
    const { numero, motivo, tokenManual } = parsearEntrada(args)
    if (!numero) {
      return reply(
        `⚠️ Uso correcto:\n\n*${p}appeal +52 55 1234 5678 | motivo*\n*${p}appeal --t=TOKEN +52 55 1234 5678 | motivo*\n\n> Sin *--t* el bot obtiene el token por ti (manda SMS).`
      )
    }

    const clave = `appeal:${msg.sender ?? msg.chat}`
    const espera = enEspera(clave, 30)
    if (espera) return reply(`⏳ Espera *${espera}s* antes de enviar otra apelación.`)

    const p2 = partirNumero(numero)
    if (!p2) return reply('⚠️ Número inválido. Incluye el código de país.')
    ultimoUso.set(clave, Date.now())

    let token = tokenManual
    let infraccion: string | undefined

    if (!token) {
      let estado: Estado
      try {
        estado = await consultarEstado(numero)
      } catch (e) {
        return reply(`⚠️ Falló la consulta previa: *${(e as Error).message}*`)
      }

      if (estado.tipo === 'no_registrado') {
        return reply(`⚠️ *${bonito(p2)}* no está registrado en WhatsApp.`)
      }
      if (estado.tipo === 'activo') {
        return reply(`✅ *${bonito(p2)}* está activo, no hay nada que apelar.`)
      }
      if (estado.tipo === 'indeterminado') {
        return reply(
          `❔ No pude confirmar el estado de *${bonito(p2)}* (${estado.motivo}).\n\n> Si ya tienes token, usa: *${p}appeal --t=TOKEN ${bonito(p2)}*`
        )
      }
      if (!estado.token) {
        return reply(
          `⚠️ El número está bloqueado pero WhatsApp no devolvió token.\n\n> Usa el modo manual: *${p}appeal --t=TOKEN ${bonito(p2)}*`
        )
      }

      token = estado.token
      infraccion = estado.infraccion
      await sleep(1200)
    }

    const texto = (motivo || TEXTO_DEF).slice(0, 900)

    try {
      const r = await enviarApelacion(p2, token, texto)
      const h = r.html.toLowerCase()

      const recibido = /gracias|hemos recibido|recibimos|en breve|ticket|revisaremos/.test(h)
      const rechazo = /token|inv[áa]lid|expirad|caducad|ya (has|hemos)/.test(h)

      if (recibido && !rechazo) {
        return reply(
          card({
            emoji: '📨',
            title: 'APELACIÓN ENVIADA',
            subtitle: bonito(p2),
            lines: [
              ...(infraccion ? [`⌗ *INFRACCIÓN::* ${infraccion}`] : []),
              `⌗ *TOKEN::* ${token.slice(0, 14)}…`,
              `⌗ *MOTIVO::* ${texto.slice(0, 80)}${texto.length > 80 ? '…' : ''}`
            ],
            tip: 'Acusan recibo en 24–72 h. No pidas otro código hasta que respondan: cada solicitud rota el token.'
          })
        )
      }

      const plano = h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 280)
      return reply(
        `⚠️ Enviado, pero la respuesta no es concluyente *(HTTP ${r.status})*.\n\n` +
          (rechazo ? '> Posible token inválido o apelación ya existente.\n\n' : '') +
          `\`\`\`${plano || 'sin cuerpo'}\`\`\``
      )
    } catch (e) {
      return reply(`⚠️ Error al enviar: *${(e as Error).message}*`)
    }
  }
} satisfies Plugin

export default [checkbanCmd, appealCmd] satisfies Plugin[]
