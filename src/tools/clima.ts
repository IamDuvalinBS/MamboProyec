import type { Ctx, Plugin } from '../../core/types.js'
import { waitText } from '../../core/style.js'
import * as Gacha from '../../core/GachaBase.js'

const FIRMA = 'Powered By ItsDuva'
const category = 'Tools'

// ═══════════════════════════════════════════════════════════════
// FUNCIONES · tipos y ayudas
// ═══════════════════════════════════════════════════════════════

interface Punto { lat: number; lon: number }
interface Lugar extends Punto { nombre: string }

interface Clima {
  lugar: string
  ahora: { t: number; sens: number; hum: number; viento: number; rafaga: number; dir: number; presion: number; nubes: number; lluvia: number; codigo: number; dia: boolean; hora: string }
  horas: { h: string; t: number; p: number; c: number; d: boolean }[]
  dias: { f: string; c: number; max: number; min: number; p: number; sale: string; pone: string; uv: number }[]
  aire: { aqi: number; pm25: number } | null
}

const AYUDA =
  '📍 *Con tu ubicación (exacto):*\n> 1. Toca 📎 → *Ubicación* → *Enviar tu ubicación actual*\n> 2. Escribe *.clima* (o responde a tu ubicación con *.clima*)\n\n' +
  '🏙️ *Por ciudad:*\n> .clima Guadalajara\n> .clima Buenos Aires\n\n' +
  '🔒 Tu ubicación solo se guarda en la memoria del bot 30 minutos y nunca se muestra: en el resultado solo aparece la ciudad.\n> *.clima olvidar* la borra al instante.'

// ═══════════════════════════════════════════════════════════════
// LÓGICA · ubicación compartida de WhatsApp
// Se guarda solo en memoria (30 min, por usuario). No se escribe en disco ni en logs.
// ═══════════════════════════════════════════════════════════════

const VIDA_UBICACION = 30 * 60_000
const ESPERA_MS = 6000
const ubicaciones = new Map<string, Punto & { t: number }>()
const esperas = new Map<string, number>()

const desenvolver = (m: any): any => m?.ephemeralMessage?.message || m?.viewOnceMessage?.message || m
const valida = (p: Partial<Punto> | null | undefined): p is Punto =>
  !!p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat as number) <= 90 && Math.abs(p.lon as number) <= 180

function puntoDe(mensaje: any): Punto | null {
  const m = desenvolver(mensaje)
  const l = m?.locationMessage || m?.liveLocationMessage
  if (!l) return null
  const p = { lat: Number(l.degreesLatitude), lon: Number(l.degreesLongitude) }
  return valida(p) ? p : null
}

function ubicacionCitada(msg: any): Punto | null {
  const citado = msg?.message?.extendedTextMessage?.contextInfo?.quotedMessage
  return citado ? puntoDe(citado) : null
}

function guardar(sender: string, p: Punto) {
  ubicaciones.set(sender, { ...p, t: Date.now() })
  if (ubicaciones.size > 300) ubicaciones.delete(ubicaciones.keys().next().value as string)
}

function guardada(sender: string): Punto | null {
  const u = ubicaciones.get(sender)
  if (!u) return null
  if (Date.now() - u.t > VIDA_UBICACION) {
    ubicaciones.delete(sender)
    return null
  }
  return { lat: u.lat, lon: u.lon }
}

// ═══════════════════════════════════════════════════════════════
// LÓGICA · datos del clima (Open-Meteo, sin clave) y nombre de la ciudad
// ═══════════════════════════════════════════════════════════════

async function pedir(url: string, ms = 10_000): Promise<any> {
  const r = await fetch(url, { headers: { 'user-agent': 'MamboProyec/2.0 (bot de WhatsApp)' }, signal: AbortSignal.timeout(ms) })
  if (!r.ok) throw new Error('HTTP ' + r.status)
  return r.json()
}

// Código WMO → [descripción, emoji de día, emoji de noche, tema]
const WMO: Record<number, [string, string, string, string]> = {
  0: ['Despejado', '☀️', '🌙', 'sol'],
  1: ['Mayormente despejado', '🌤️', '🌙', 'sol'],
  2: ['Parcialmente nublado', '⛅', '☁️', 'nube'],
  3: ['Nublado', '☁️', '☁️', 'nube'],
  45: ['Niebla', '🌫️', '🌫️', 'niebla'],
  48: ['Niebla con escarcha', '🌫️', '🌫️', 'niebla'],
  51: ['Llovizna ligera', '🌦️', '🌧️', 'lluvia'],
  53: ['Llovizna', '🌦️', '🌧️', 'lluvia'],
  55: ['Llovizna intensa', '🌧️', '🌧️', 'lluvia'],
  56: ['Llovizna helada', '🌧️', '🌧️', 'lluvia'],
  57: ['Llovizna helada intensa', '🌧️', '🌧️', 'lluvia'],
  61: ['Lluvia ligera', '🌦️', '🌧️', 'lluvia'],
  63: ['Lluvia', '🌧️', '🌧️', 'lluvia'],
  65: ['Lluvia fuerte', '🌧️', '🌧️', 'lluvia'],
  66: ['Lluvia helada', '🌧️', '🌧️', 'lluvia'],
  67: ['Lluvia helada fuerte', '🌧️', '🌧️', 'lluvia'],
  71: ['Nevada ligera', '🌨️', '🌨️', 'nieve'],
  73: ['Nevada', '🌨️', '🌨️', 'nieve'],
  75: ['Nevada fuerte', '❄️', '❄️', 'nieve'],
  77: ['Granizo fino', '🌨️', '🌨️', 'nieve'],
  80: ['Chubascos ligeros', '🌦️', '🌧️', 'lluvia'],
  81: ['Chubascos', '🌧️', '🌧️', 'lluvia'],
  82: ['Chubascos violentos', '⛈️', '⛈️', 'tormenta'],
  85: ['Chubascos de nieve', '🌨️', '🌨️', 'nieve'],
  86: ['Chubascos de nieve fuertes', '❄️', '❄️', 'nieve'],
  95: ['Tormenta eléctrica', '⛈️', '⛈️', 'tormenta'],
  96: ['Tormenta con granizo', '⛈️', '⛈️', 'tormenta'],
  99: ['Tormenta con granizo fuerte', '⛈️', '⛈️', 'tormenta']
}
const wmo = (c: number) => WMO[c] || WMO[0]

async function obtenerClima(p: Punto, lugar: string): Promise<Clima> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${p.lat.toFixed(2)}&longitude=${p.lon.toFixed(2)}` +
    '&current=temperature_2m,apparent_temperature,relative_humidity_2m,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m' +
    '&hourly=temperature_2m,precipitation_probability,weather_code,is_day' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max' +
    '&timezone=auto&forecast_days=7&wind_speed_unit=kmh'
  const d = await pedir(url)
  const c = d.current
  const h = d.hourly
  if (!c || !h?.time) throw new Error('respuesta incompleta')
  const clave = String(c.time).slice(0, 13)
  const i0 = Math.max(0, h.time.findIndex((x: string) => x.startsWith(clave)))
  const horas = h.time.slice(i0, i0 + 24).map((x: string, k: number) => ({
    h: x.slice(11, 16),
    t: h.temperature_2m[i0 + k],
    p: h.precipitation_probability?.[i0 + k] ?? 0,
    c: h.weather_code[i0 + k],
    d: !!h.is_day[i0 + k]
  }))
  const dd = d.daily
  const dias = dd.time.map((f: string, k: number) => ({
    f,
    c: dd.weather_code[k],
    max: dd.temperature_2m_max[k],
    min: dd.temperature_2m_min[k],
    p: dd.precipitation_probability_max?.[k] ?? 0,
    sale: String(dd.sunrise[k]).slice(11, 16),
    pone: String(dd.sunset[k]).slice(11, 16),
    uv: dd.uv_index_max?.[k] ?? 0
  }))
  return {
    lugar,
    ahora: {
      t: c.temperature_2m, sens: c.apparent_temperature, hum: c.relative_humidity_2m, viento: c.wind_speed_10m, rafaga: c.wind_gusts_10m,
      dir: c.wind_direction_10m, presion: c.pressure_msl, nubes: c.cloud_cover, lluvia: c.precipitation, codigo: c.weather_code, dia: !!c.is_day,
      hora: String(c.time).slice(11, 16)
    },
    horas,
    dias,
    aire: null
  }
}

async function obtenerAire(p: Punto): Promise<Clima['aire']> {
  const d = await pedir(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${p.lat.toFixed(2)}&longitude=${p.lon.toFixed(2)}&current=us_aqi,pm2_5`, 8000)
  const a = d?.current
  return a && Number.isFinite(a.us_aqi) ? { aqi: Math.round(a.us_aqi), pm25: Math.round((a.pm2_5 ?? 0) * 10) / 10 } : null
}

// Solo ciudad/región/país: nunca calle ni colonia
async function nombreDe(p: Punto): Promise<string> {
  try {
    const d = await pedir(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&accept-language=es&lat=${p.lat.toFixed(3)}&lon=${p.lon.toFixed(3)}`, 8000)
    const a = d?.address || {}
    const n = [a.city || a.town || a.village || a.municipality || a.county, a.state, a.country].filter(Boolean)
    if (n.length) return n.join(', ')
  } catch {}
  try {
    const d = await pedir(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${p.lat.toFixed(3)}&longitude=${p.lon.toFixed(3)}&localityLanguage=es`, 8000)
    const n = [d.city || d.locality, d.principalSubdivision, d.countryName].filter(Boolean)
    if (n.length) return n.join(', ')
  } catch {}
  return 'Tu ubicación'
}

async function buscarCiudad(texto: string): Promise<Lugar | null> {
  const d = await pedir(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(texto)}&count=1&language=es&format=json`, 8000)
  const r = d?.results?.[0]
  if (!r) return null
  return { lat: r.latitude, lon: r.longitude, nombre: [r.name, r.admin1, r.country].filter(Boolean).join(', ') }
}

// ═══════════════════════════════════════════════════════════════
// LÓGICA · texto del resumen (el mensaje que acompaña al botón)
// ═══════════════════════════════════════════════════════════════

const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO']
const dirViento = (g: number) => DIRS[Math.round(g / 45) % 8]
const grados = (c: number) => `${Math.round(c)} °C (${Math.round((c * 9) / 5 + 32)} °F)`

const textoUV = (u: number) => (u < 3 ? 'bajo' : u < 6 ? 'moderado' : u < 8 ? 'alto' : u < 11 ? 'muy alto' : 'extremo')
const textoAire = (a: number) =>
  a <= 50 ? 'buena' : a <= 100 ? 'moderada' : a <= 150 ? 'dañina para sensibles' : a <= 200 ? 'dañina' : a <= 300 ? 'muy dañina' : 'peligrosa'

function proximaLluvia(c: Clima): string {
  if (c.ahora.lluvia > 0.1) return 'Está lloviendo ahora'
  const k = c.horas.slice(1, 13).findIndex(x => x.p >= 50)
  if (k >= 0) {
    const x = c.horas[k + 1]
    return `Posible lluvia a las ${x.h} (${x.p}%)`
  }
  return 'Sin lluvia prevista en las próximas 12 h'
}

function consejo(c: Clima): string {
  const a = c.ahora
  const hoy = c.dias[0]
  if (wmo(a.codigo)[3] === 'tormenta') return 'Hay tormenta: mejor quédate en un lugar seguro.'
  if (a.lluvia > 0.1 || c.horas.slice(0, 6).some(x => x.p >= 60)) return 'Lleva paraguas o impermeable.'
  if (a.sens >= 35) return 'Mucho calor: toma agua y evita el sol del mediodía.'
  if (a.dia && hoy.uv >= 8) return 'UV muy alto: usa bloqueador y gorra.'
  if (a.sens <= 5) return 'Hace frío: abrígate bien.'
  if (c.aire && c.aire.aqi > 150) return 'Aire dañino: evita hacer ejercicio afuera.'
  return 'Buen momento para salir.'
}

function textoResumen(c: Clima): string {
  const a = c.ahora
  const hoy = c.dias[0]
  const w = wmo(a.codigo)
  return (
    `${a.dia ? w[1] : w[2]} *CLIMA*\n📍 ${c.lugar}\n\n` +
    `*${grados(a.t)}* · ${w[0]}\n` +
    `> Sensación ${grados(a.sens)}\n` +
    `> Hoy ${Math.round(hoy.min)}° / ${Math.round(hoy.max)}° · Humedad ${Math.round(a.hum)}%\n` +
    `> Viento ${Math.round(a.viento)} km/h ${dirViento(a.dir)} · UV ${Math.round(hoy.uv)} (${textoUV(hoy.uv)})\n` +
    (c.aire ? `> Aire: ${c.aire.aqi} (${textoAire(c.aire.aqi)})\n` : '') +
    `> ${proximaLluvia(c)}\n\n` +
    `💡 ${consejo(c)}\n\n> ${FIRMA}`
  )
}

// ═══════════════════════════════════════════════════════════════
// HTML · tarjeta del clima (fondo según el cielo, por hora, 7 días, °C/°F)
// ═══════════════════════════════════════════════════════════════

function htmlClima(c: Clima): string {
  const dato = JSON.stringify(c).replace(/</g, '\\u003c')
  const tabla = JSON.stringify(WMO)
  const tema = wmo(c.ahora.codigo)[3] + (c.ahora.dia ? '' : ' n')
  return String.raw`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Clima</title>
<style>
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
body{--a:#1c4f93;--b:#3d82c6;margin:0;min-height:100vh;color:#fff;font-family:system-ui,-apple-system,Roboto,sans-serif;background:linear-gradient(170deg,var(--a),var(--b)) fixed}
body.nube{--a:#3b4757;--b:#66778c}body.lluvia{--a:#26364b;--b:#46607d}body.tormenta{--a:#241b3a;--b:#463a70}
body.nieve{--a:#415d7b;--b:#6e8bab}body.niebla{--a:#48525d;--b:#717c88}
body.n{--a:#0a1230;--b:#1c2a52}body.n.nube{--a:#10161f;--b:#2a3547}body.n.lluvia{--a:#0c1626;--b:#1d2f47}body.n.tormenta{--a:#130d24;--b:#2c2150}
.app{max-width:460px;margin:0 auto;padding:16px 14px 24px}
.top{display:flex;align-items:center;justify-content:space-between;gap:10px}
.top b{font-size:16px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tg{flex:none;border:1px solid rgba(255,255,255,.3);background:rgba(0,0,0,.2);color:#fff;border-radius:999px;padding:8px 14px;font-size:14px;min-height:40px}
.hero{text-align:center;padding:18px 0 8px}
.hero .em{font-size:64px;line-height:1}
.hero .tp{font-size:84px;font-weight:200;line-height:1;margin:4px 0;font-variant-numeric:tabular-nums}
.hero .ds{font-size:20px}.hero .sn{opacity:.85;margin-top:6px;font-size:15px}
.pn{background:rgba(0,0,0,.24);border:1px solid rgba(255,255,255,.13);border-radius:18px;padding:12px 14px;margin-top:12px;backdrop-filter:blur(6px)}
.pn h3{margin:0 0 8px;font-size:13px;font-weight:600;opacity:.8}
.hr{display:flex;gap:6px;overflow-x:auto;padding-bottom:4px;scrollbar-width:none}.hr::-webkit-scrollbar{display:none}
.h{flex:none;width:52px;text-align:center;font-size:13px;font-variant-numeric:tabular-nums}
.h .bar{height:70px;display:flex;align-items:flex-end;justify-content:center;margin:4px 0}
.h .bar i{display:block;width:8px;border-radius:5px;background:linear-gradient(#ffd27a,#ff8a5c)}
.h .pp{color:#9fd8ff;min-height:16px;font-size:12px}.h .ic{font-size:20px}
.gd{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.gd div{background:rgba(255,255,255,.07);border-radius:12px;padding:10px 12px}.gd small{display:block;opacity:.75;font-size:12px}.gd b{font-size:17px;font-weight:600}
.dy{display:grid;grid-template-columns:48px 28px 36px 40px 1fr 40px;align-items:center;gap:6px;padding:7px 0;border-top:1px solid rgba(255,255,255,.1);font-size:15px;font-variant-numeric:tabular-nums}
.dy:first-of-type{border-top:0}.dy .pp{color:#9fd8ff;font-size:12px}.dy .mx{text-align:right}.dy .mn{opacity:.75;text-align:right}
.rg{position:relative;height:6px;border-radius:4px;background:rgba(255,255,255,.18)}.rg i{position:absolute;top:0;bottom:0;border-radius:4px;background:linear-gradient(90deg,#7ad0ff,#ffd27a,#ff8a5c)}
.ft{text-align:center;opacity:.7;font-size:12px;margin-top:16px}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
</style></head><body class="${tema}"><div class="app">
<div class="top"><b id="lg"></b><button class="tg" id="tg">°C</button></div>
<div class="hero"><div class="em" id="em"></div><div class="tp" id="tp"></div><div class="ds" id="ds"></div><div class="sn" id="sn"></div></div>
<div class="pn"><h3>PRÓXIMAS 24 HORAS</h3><div class="hr" id="hr"></div></div>
<div class="pn"><h3>DETALLES</h3><div class="gd" id="gd"></div></div>
<div class="pn"><h3>7 DÍAS</h3><div id="dy"></div></div>
<div class="ft">ⓘ ${FIRMA} · Datos: Open-Meteo</div></div>
<script>
const D=${dato},W=${tabla};
let imp=false;
const $=i=>document.getElementById(i);
const T=c=>Math.round(imp?c*9/5+32:c)+'°';
const V=k=>imp?Math.round(k/1.609)+' mph':Math.round(k)+' km/h';
const wd=n=>['N','NE','E','SE','S','SO','O','NO'][Math.round(n/45)%8];
const w=c=>W[c]||W[0];
const ic=(c,d)=>d?w(c)[1]:w(c)[2];
const dia=f=>{const x=new Date(f+'T12:00:00');return x.toLocaleDateString('es',{weekday:'short'}).replace('.','')};
const uv=u=>u<3?'bajo':u<6?'moderado':u<8?'alto':u<11?'muy alto':'extremo';
const aq=a=>a<=50?'buena':a<=100?'moderada':a<=150?'dañina para sensibles':a<=200?'dañina':a<=300?'muy dañina':'peligrosa';
function draw(){
  const a=D.ahora,h=D.dias[0];
  $('lg').textContent='📍 '+D.lugar;
  $('em').textContent=ic(a.codigo,a.dia);
  $('tp').textContent=T(a.t);
  $('ds').textContent=w(a.codigo)[0];
  $('sn').textContent='Sensación '+T(a.sens)+' · Máx '+T(h.max)+' · Mín '+T(h.min);
  const ts=D.horas.map(x=>x.t),lo=Math.min.apply(null,ts),hi=Math.max.apply(null,ts);
  $('hr').innerHTML=D.horas.map((x,i)=>'<div class="h"><div>'+(i?x.h:'Ahora')+'</div><div class="ic">'+ic(x.c,x.d)+'</div><div class="bar"><i style="height:'+Math.round(16+(x.t-lo)/((hi-lo)||1)*54)+'px"></i></div><div>'+T(x.t)+'</div><div class="pp">'+(x.p>=20?x.p+'%':'')+'</div></div>').join('');
  const g=[['💧 Humedad',Math.round(a.hum)+'%'],['💨 Viento',V(a.viento)+' '+wd(a.dir)],['🌬️ Ráfagas',V(a.rafaga)],['☁️ Nubosidad',Math.round(a.nubes)+'%'],
    ['🔆 UV máximo',Math.round(h.uv)+' ('+uv(h.uv)+')'],['🧭 Presión',Math.round(a.presion)+' hPa'],['🌅 Amanecer',h.sale],['🌇 Atardecer',h.pone]];
  if(D.aire)g.splice(5,0,['🫁 Aire',D.aire.aqi+' ('+aq(D.aire.aqi)+')']);
  $('gd').innerHTML=g.map(x=>'<div><small>'+x[0]+'</small><b>'+x[1]+'</b></div>').join('');
  const mn=Math.min.apply(null,D.dias.map(x=>x.min)),mx=Math.max.apply(null,D.dias.map(x=>x.max)),sp=(mx-mn)||1;
  $('dy').innerHTML=D.dias.map((x,i)=>'<div class="dy"><span>'+(i?dia(x.f):'Hoy')+'</span><span>'+w(x.c)[1]+'</span><span class="pp">'+(x.p>=20?x.p+'%':'')+'</span><span class="mn">'+T(x.min)+'</span><div class="rg"><i style="left:'+((x.min-mn)/sp*100)+'%;width:'+Math.max(6,(x.max-x.min)/sp*100)+'%"></i></div><span class="mx">'+T(x.max)+'</span></div>').join('');
  $('tg').textContent=imp?'°F':'°C';
}
$('tg').onclick=()=>{imp=!imp;draw()};
draw();
</script></body></html>`
}

// ═══════════════════════════════════════════════════════════════
// ENVÍO · igual que .calc: botón con enlace → HTML embebido → sock.sendHtml
// ═══════════════════════════════════════════════════════════════

async function enviarHtml({ sock, from, msg, html, resumen }: { sock: any; from: string; msg: any; html: string; resumen: string }) {
  const url = Gacha.publicarHtml(html)
  if (url && typeof sock.sendMixedButtons === 'function') {
    try {
      await sock.sendMixedButtons(from, resumen, [{ name: 'cta_url', params: { display_text: 'Abrir clima', url, merchant_url: url } }], { footer: FIRMA, quoted: msg })
      return
    } catch (e) {
      console.log('[clima] Falló el botón, se prueba el HTML embebido:', e instanceof Error ? e.message : e)
    }
  }
  const embebido = (Gacha as any).enviarHtmlEmbebido
  if (typeof embebido === 'function' && (await embebido({ sock, from, msg, titulo: '🌤️ Clima', html, pestana: 'CLIMA' }))) {
    await sock.sendMessage(from, { text: resumen }, { quoted: msg })
    return
  }
  await sock.sendHtml(from, html, [], msg, {})
  await sock.sendMessage(from, { text: resumen }, { quoted: msg })
}

// ═══════════════════════════════════════════════════════════════
// COMANDOS · .clima y el gancho que recuerda la ubicación compartida
// ═══════════════════════════════════════════════════════════════

export default [
  {
    // Cada vez que alguien comparte su ubicación se recuerda 30 min en memoria (no responde nada)
    before(ctx: Ctx) {
      if (ctx.msg?.key?.fromMe) return
      const p = puntoDe(ctx.msg?.message)
      if (p) guardar(ctx.sender, p)
    }
  },
  {
    name: 'clima',
    aliases: ['weather', 'tiempo'],
    category,
    description: 'Clima exacto con tu ubicación de WhatsApp (o por ciudad): ahora, por hora y 7 días, con lluvia y calidad del aire',
    usage: '[ciudad]',
    async run({ sock, from, sender, msg, text, reply }) {
      const t = (text || '').trim()
      if (/^(olvidar|borrar|reset)$/i.test(t)) {
        ubicaciones.delete(sender)
        return reply('🗑️ Listo, ya no recuerdo tu ubicación.')
      }

      const falta = ESPERA_MS - (Date.now() - (esperas.get(sender) || 0))
      if (falta > 0) return reply(waitText(falta))

      let lugar: Lugar | null = null
      let punto: Punto | null = null
      try {
        if (t) {
          lugar = await buscarCiudad(t)
          if (!lugar) return reply(`❌ No encontré "${t}".\n\n${AYUDA}`)
          punto = lugar
        } else {
          punto = ubicacionCitada(msg) || guardada(sender)
          if (!punto) return reply(`🌤️ *CLIMA*\n\nNecesito tu ubicación para darte el clima exacto.\n\n${AYUDA}`)
          guardar(sender, punto)
        }
      } catch (e) {
        console.log('[clima] Falló la búsqueda de la ciudad:', e instanceof Error ? e.message : e)
        return reply('⚠️ No pude buscar esa ciudad ahora mismo. Intenta de nuevo en un momento.')
      }
      esperas.set(sender, Date.now())
      if (esperas.size > 500) esperas.delete(esperas.keys().next().value as string)

      try {
        await sock.sendMessage(from, { react: { text: '🌤️', key: msg.key } })
      } catch {}

      let clima: Clima
      try {
        const [c, aire, nombre] = await Promise.all([
          obtenerClima(punto, lugar?.nombre || ''),
          obtenerAire(punto).catch(() => null),
          lugar ? Promise.resolve(lugar.nombre) : nombreDe(punto)
        ])
        clima = { ...c, lugar: nombre, aire }
      } catch (e) {
        console.log('[clima] Falló la consulta:', e instanceof Error ? e.message : e)
        return reply('⚠️ No pude obtener el clima ahora mismo. Intenta de nuevo en un momento.')
      }

      const resumen = textoResumen(clima)
      try {
        await enviarHtml({ sock, from, msg, html: htmlClima(clima), resumen })
      } catch (e) {
        console.log('[clima] El HTML falló, se responde en texto:', e instanceof Error ? e.message : e)
        await reply(resumen)
      }
    }
  }
] satisfies Plugin[]
