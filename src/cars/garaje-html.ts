// HTML del garaje: cortina que se abre y tarjetas de la colección (solo CSS, pensado para pantallas angostas)
interface Carro { n: number; marca: string; nombre: string; rareza: string; etiqueta: string; cantidad: number; nivel: number; fuerza: number }

const COLOR: Record<string, string> = { comun: '#b8c0cc', raro: '#3ea8ff', epico: '#b366ff', legendario: '#ffc533', reliquia: '#e0844a' }
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

const rueda = (x: number, r: number) => `<circle cx="${x}" cy="38" r="${r}" fill="#111" stroke="#ddd" stroke-width="2"/>`
const dibujo = (c: Carro) => `<svg viewBox="0 0 100 50">${
  c.rareza === 'reliquia'
    ? `<path d="M14 16h62l-6 18H20z" fill="currentColor"/><path d="M76 30h20" stroke="currentColor" stroke-width="3"/>${rueda(28, 11)}${rueda(66, 11)}`
    : `<path d="M6 37V27l18-4 13-12h26l15 12 16 4v10z" fill="currentColor"/><path d="M40 14h10v9H31zm15 0h7l10 9H55z" fill="#0d1117"/>${rueda(27, 8)}${rueda(75, 8)}`
}</svg>`

export function htmlGaraje({ nombre, total, firma, carros }: { nombre: string; total: number; firma: string; carros: Carro[] }): string {
  const tarjetas = carros.map((c, i) => `<div class="c" style="color:${COLOR[c.rareza]};animation-delay:${(1.6 + Math.min(i, 12) * 0.08).toFixed(2)}s">
<small>#${c.n} · ${esc(c.marca)}</small>${dibujo(c)}<b>${esc(c.nombre)}</b><small>${c.etiqueta} · ⚡${c.fuerza} HP${c.nivel ? ` · 🔧${c.nivel}` : ''}${c.cantidad > 1 ? ` · x${c.cantidad}` : ''}</small></div>`).join('')
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{overflow-x:hidden;background:#0d1117;color:#fff;font-family:sans-serif}
header{padding:12px 8px;text-align:center;border-bottom:6px solid transparent;border-image:repeating-linear-gradient(45deg,#ffc533 0 10px,#111 10px 20px) 6}
h1{font-size:18px;overflow-wrap:anywhere}header p{font-size:12px;color:#aab;margin-top:4px}
main{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;padding:8px}
.c{background:linear-gradient(#1b2230,#12161f);border:1px solid currentColor;border-radius:10px;padding:6px;text-align:center;animation:entra .4s both}
.c b{display:block;color:#fff;font-size:12px;overflow-wrap:anywhere}.c small{display:block;font-size:10px}svg{width:100%}
footer{text-align:center;font-size:10px;color:#778;padding:10px}
.puerta{position:fixed;inset:0;z-index:9;display:flex;align-items:center;justify-content:center;background:repeating-linear-gradient(#6b7280 0 16px,#3f4652 16px 20px);border-bottom:10px solid #ffc533;animation:abre 1.3s .5s cubic-bezier(.7,0,.3,1) forwards}
.puerta span{background:#111;padding:8px 14px;border-radius:8px;font-weight:bold}
@keyframes abre{to{transform:translateY(-105%);visibility:hidden}}
@keyframes entra{from{opacity:0;transform:translateY(14px)}}
</style></head><body><div class="puerta"><span>🏁 GARAJE</span></div>
<header><h1>Garaje de ${esc(nombre)}</h1><p>${carros.length}/${total} carritos</p></header>
<main>${tarjetas}</main><footer>${esc(firma)}</footer></body></html>`
}
