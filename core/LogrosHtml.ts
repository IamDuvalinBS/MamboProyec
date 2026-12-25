// Panel HTML de .logros: vitrina de medallas. Sin recursos externos (va embebido en el chat) y sin emojis.

export interface Logro {
  icono: string
  nombre: string
  desc: string
  /** Niveles ganados y niveles que tiene (1 = logro simple). */
  nivel: number
  niveles: number
  valor: number
  meta: number
  premio?: string
  como?: string
  fecha?: string
  /** Coleccionable de una temporada que ya terminó. */
  cerrado?: boolean
  /** Los coleccionables de temporada tienen su propio estilo. */
  estilo?: 'hw' | 'nav'
}

export interface DatosLogros {
  nombre: string
  firma: string
  secciones: { id: string; titulo: string; nota?: string; logros: Logro[] }[]
}

const PLANTILLA = String.raw`<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent}
html{background:#0f1a18;overflow-x:hidden}
body{color:#eef2ea;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-size:13px;padding:18px 14px 22px}
.w{max-width:480px;margin:0 auto}
h1,h2,h3{font-family:Georgia,"Times New Roman",serif;font-weight:400}
header p{color:#93a8a0;font-size:12px}
h1{font-size:25px;line-height:1.15;overflow-wrap:anywhere}
.res{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:12px 0}
.res div,.caja{background:#16251f;border:1px solid #2a4039;border-radius:14px}
.res div{padding:10px 12px}
.res b{display:block;font:26px Georgia,serif;color:#e3b866;font-variant-numeric:tabular-nums}
.res b small{font-size:13px;color:#93a8a0}
.res span{color:#93a8a0;font-size:11px}
nav{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:18px}
nav button{background:#16251f;border:1px solid #2a4039;border-radius:20px;color:#93a8a0;font:inherit;font-size:12px;padding:8px 2px;cursor:pointer}
nav button.on{background:#e3b866;border-color:#e3b866;color:#231804;font-weight:700}
h2{font-size:17px;margin:4px 0 10px;display:flex;justify-content:space-between;align-items:baseline;gap:8px}
h2 small{font:11px system-ui,sans-serif;color:#93a8a0}
.cerca{margin-bottom:20px}
.cerca button{display:grid;grid-template-columns:36px 1fr auto;gap:10px;align-items:center;width:100%;text-align:left;color:inherit;font:inherit;padding:8px 12px;margin-bottom:6px;cursor:pointer}
.cerca svg{width:36px;height:42px}
.cerca b{display:block;font-weight:600}
.linea{display:block;height:5px;border-radius:5px;background:#0b1412;margin-top:6px;overflow:hidden}
.linea i{display:block;height:100%;border-radius:5px;background:#e3b866}
.pct{font:17px Georgia,serif;color:#e3b866;font-variant-numeric:tabular-nums}
.vit{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:22px}
.pz{background:linear-gradient(180deg,#1b2d27,#131f1c);border:1px solid #2a4039;border-radius:16px;color:inherit;font:inherit;padding:10px 4px;text-align:center;cursor:pointer;display:flex;flex-direction:column;align-items:center}
.pz svg{flex:none;width:58px;height:68px;margin-bottom:6px}
.pz b{font-weight:600;font-size:11.5px;line-height:1.25;overflow-wrap:anywhere}
.pz.no b{color:#7f938c}
.pz.sel{border-color:#e3b866;box-shadow:0 0 0 1px #e3b866}
.pips{display:flex;justify-content:center;gap:3px;margin-top:6px;height:4px}
.pips i{width:10px;height:4px;border-radius:2px;background:#2e463f}
.pips i.si{background:#e3b866}
.vit.temp{grid-template-columns:repeat(2,minmax(0,1fr))}
.temp .pz{padding:14px 8px 12px;border-radius:60px 60px 14px 14px}
.temp .pz svg{width:82px;height:82px}
.temp .pz b{font:14px Georgia,serif;line-height:1.2}
.pz em{font-style:normal;font-size:10px;margin-top:6px;color:#8a7f99}
.pz.hw{background:radial-gradient(90% 60% at 50% 0,#3b1f57,#160e22 80%);border-color:#4d3170}
.pz.hw:not(.no) em{color:#ffab5e}
.pz.nav{background:radial-gradient(90% 60% at 50% 0,#7a1d26,#2a0c12 80%);border-color:#a0343c}
.pz.nav em{color:#f3d58c}
.temp .pz.sel{border-color:#e3b866}
.vit.una{grid-template-columns:1fr}
.ficha{grid-column:1/-1;padding:14px}
.ficha h3{font-size:18px;color:#e3b866}
.ficha p{margin-top:4px;line-height:1.4;color:#c3d1ca}
.ficha .linea{height:7px;margin-top:11px}
dl{display:grid;grid-template-columns:auto 1fr;gap:5px 12px;margin-top:10px;font-size:12px}
dt{color:#93a8a0}dd{text-align:right;font-weight:600;overflow-wrap:anywhere}
footer{text-align:center;color:#62766f;font-size:11px}
</style></head><body><div class="w">
<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>__DEFS__</defs></svg>
<header><p>Vitrina de logros</p><h1 id="nom"></h1></header>
<div class="res" id="res"></div><nav id="nav"></nav><main id="c"></main><footer id="pie"></footer></div>
<script>
(function(){
var D=__DATA__,tab='todo',sel=null;
var ICONO={
bolsa:'<path d="M5 8h14l-1 12H6zM9 10V7a3 3 0 016 0v3"/>',
biberon:'<path d="M10 3h4v3h-4zM8 9h8v10a2 2 0 01-2 2h-4a2 2 0 01-2-2zM8 6h8v3H8zM8 13h4M8 17h4"/>',
nieve:'<path d="M12 3v18M4.200 7.500l15.600 9M4.200 16.500l15.600-9M9 4l3 3 3-3M9 20l3-3 3 3"/>',
vela:'<path d="M9 11h6v9H9zM12 3q4 4 0 6-4-2 0-6z"/>',
luna:'<path d="M15 4a8 8 0 100 16 9 9 0 010-16z"/>',
espada:'<path d="M19 4l-1 5-8 8-3-3 8-8zM6 12l6 6M8 16l-4 4"/>',
matraz:'<path d="M10 4h4M11 4v6l-5 9h12l-5-9V4M8 16h8"/>',
calavera:'<path d="M6 15a8 8 0 1112 0v4H6zM9 11h.01M15 11h.01M10 19v-2M14 19v-2"/>',
moneda:'<circle cx="12" cy="12" r="8"/><path d="M12 7v10M9.500 9.500h4a1.800 1.800 0 010 3.600h-3a1.800 1.800 0 000 3.600"/>',
corona:'<path d="M4 17l-1-10 5 4 4-6 4 6 5-4-1 10z"/>',
banco:'<path d="M3 9l9-5 9 5zM5 11v7M10 11v7M14 11v7M19 11v7M3 20h18"/>',
pico:'<path d="M4 9q8-7 16 0M12 6v15"/>',
sol:'<circle cx="12" cy="12" r="4"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.500 5.500l2 2M16.500 16.500l2 2M5.500 18.500l2-2M16.500 7.500l2-2"/>',
calendario:'<path d="M5 6h14v14H5zM5 10h14M9 4v4M15 4v4M9 14h2M13 14h2"/>',
dado:'<path d="M5 5h14v14H5z"/><path d="M9 9h.01M15 15h.01M12 12h.01" stroke-width="2.600"/>',
trebol:'<path d="M12 12C7 12 6 6 9 5s3 3 3 7c0-4 0-8 3-7s2 7-3 7c5 0 6 6 3 7s-3-3-3-7c0 4 0 8-3 7s-2-7 3-7z"/>',
flecha:'<path d="M4 18l6-6 4 3 6-8M14 7h6v6"/>',
manos:'<path d="M4 9h13l-3-3M20 15H7l3 3"/>',
tienda:'<path d="M4 10l2-5h12l2 5zM6 10v10h12V10M10 20v-6h4v6"/>',
maletin:'<path d="M4 8h16v11H4zM9 8V5h6v3M4 13h16"/>',
lista:'<path d="M9 7h11M9 12h11M9 17h11M4 7l1 1 2-2M4 12l1 1 2-2M4 17l1 1 2-2"/>',
foco:'<path d="M9 17h6M10 20h4M8 11a4 4 0 118 0c0 2-2 3-2 6h-4c0-3-2-4-2-6z"/>',
cofre:'<path d="M4 11a8 5 0 0116 0v8H4zM4 11h16M12 11v4"/>',
pez:'<path d="M3 12q7-9 14 0-7 9-14 0zM17 12l4-4v8zM7 11h.01"/>',
cola:'<path d="M12 20v-7C9 8 4 9 3 6c5-2 8 0 9 4 1-4 4-6 9-4-1 3-6 2-9 7"/>',
cartas:'<path d="M9 4h10v14H9zM9 7L5 8l3 12 8-2"/>',
gema:'<path d="M7 5h10l4 5-9 10-9-10zM3 10h18M9 10l3 10 3-10-3-5z"/>',
estrella:'<path d="M12 4l2.400 5 5.600.700-4 3.900 1 5.400-5-2.700-5 2.700 1-5.400-4-3.900 5.600-.700z"/>'
};
var TONO=[['#324a43','#1c2e29','#22352f','#5f766e'],['#f0b98a','#8d5431','#c98a5b','#2a1608'],['#f4f8fa','#76878f','#c3d0d6','#172226'],['#ffe9a8','#a87820','#e8bd58','#2c1d03'],['#cffff0','#2f8a72','#77cfb4','#062a20']];
function $(i){return document.getElementById(i)}
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function fmt(n){return Number(n).toLocaleString('en-US')}
function parte(a){return a.nivel>=a.niveles?1:Math.max(0,Math.min(1,a.meta?a.valor/a.meta:0))}
function corto(a){return Math.min(99,Math.floor(parte(a)*100))}
function tono(a){if(!a.nivel)return 0;if(a.nivel>=a.niveles)return a.niveles>1?4:3;return Math.min(3,a.nivel)}
function icono(a,x,y,k,color){return '<g transform="translate('+x+' '+y+') scale('+k+')" fill="none" stroke="'+color+'" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round">'+ICONO[a.icono]+'</g>'}
function medalla(a){
if(a.estilo==='hw'){var on=a.nivel>0;return '<svg viewBox="0 0 80 80" aria-hidden="true"><path d="M40 2l11 9 14-1 1 14 12 16-12 16-1 14-14-1-11 9-11-9-14 1-1-14L2 40l12-16 1-14 14 1z" fill="'+(on?'url(#hwb)':'#2a2136')+'"/><circle cx="40" cy="40" r="25" fill="'+(on?'#1b0d29':'#1c1626')+'" stroke="'+(on?'#ffb35c':'#43374f')+'" stroke-width="2"/>'+icono(a,23.500,23.500,1.375,on?'#ffc27a':'#62556f')+'</svg>'}
if(a.estilo==='nav'){var si=a.nivel>0,hojas='';for(var i=0;i<16;i++)hojas+='<ellipse cx="40" cy="9" rx="5.500" ry="9" transform="rotate('+(i*22.500)+' 40 40)" fill="'+(si?(i%2?'#1f7a4a':'#2f9c60'):(i%2?'#3a2a2c':'#453234'))+'"/>';return '<svg viewBox="0 0 80 80" aria-hidden="true">'+hojas+'<circle cx="40" cy="40" r="25" fill="'+(si?'url(#t3)':'#2b1d20')+'"/><circle cx="40" cy="40" r="20" fill="none" stroke="'+(si?'#8a5a10':'#4a373a')+'"/>'+icono(a,23.500,23.500,1.375,si?'#4a1a08':'#6d565a')+(si?'<path d="M40 66l-12-6v12zM40 66l12-6v12z" fill="#d8434d"/><circle cx="40" cy="66" r="4" fill="#f06069"/>':'')+'</svg>'}
var n=tono(a),t=TONO[n];
return '<svg viewBox="0 0 60 70" aria-hidden="true"><path d="M14 2h13l9 24H23z" fill="'+(n?'#b8434b':'#2b3e39')+'"/><path d="M46 2H33l-9 24h13z" fill="'+(n?'#2f7d68':'#233530')+'"/><circle cx="30" cy="44" r="24" fill="url(#t'+n+')"/><circle cx="30" cy="44" r="18.500" fill="'+t[2]+'" stroke="'+t[1]+'" stroke-width="1.500"/><path d="M15 38a17 17 0 0119-11" fill="none" stroke="#fff" stroke-opacity="'+(n?.55:.08)+'" stroke-width="2.500" stroke-linecap="round"/>'+icono(a,18,32,1,t[3])+'</svg>'}
var todos=[];D.secciones.forEach(function(s){s.logros.forEach(function(a){a.k=todos.length;todos.push(a)})});
function cuenta(l){var g=0,t=0;l.forEach(function(a){g+=a.nivel;t+=a.niveles});return[g,t]}
function cabecera(){
var metas=todos.filter(function(a){return !a.estilo}),temp=todos.filter(function(a){return a.estilo}),c=cuenta(metas),x=cuenta(temp);
$('nom').textContent=D.nombre;
$('res').innerHTML='<div><b>'+c[0]+'<small> de '+c[1]+'</small></b><span>Medallas de logros</span></div><div><b>'+x[0]+'<small> de '+x[1]+'</small></b><span>Coleccionables de temporada</span></div>';
$('pie').textContent=D.firma;
$('nav').innerHTML=[{id:'todo',titulo:'Todo'}].concat(D.secciones).map(function(s){return '<button data-t="'+s.id+'" class="'+(tab===s.id?'on':'')+'">'+esc(s.titulo)+'</button>'}).join('')}
function ficha(a){
var fin=a.nivel>=a.niveles,h='<div class="ficha caja"><h3>'+esc(a.nombre)+'</h3><p>'+esc(a.desc)+'</p>';
if(!a.estilo&&!fin)h+='<div class="linea"><i style="width:'+corto(a)+'%"></i></div>';
h+='<dl><dt>Estado</dt><dd>'+(fin?(a.estilo?'En tu colección':'Completada'):a.cerrado?'Temporada terminada':'Pendiente')+'</dd>';
if(!a.estilo&&!fin)h+='<dt>Avance</dt><dd>'+fmt(Math.min(a.valor,a.meta))+' de '+fmt(a.meta)+'</dd>';
if(a.niveles>1)h+='<dt>Nivel</dt><dd>'+a.nivel+' de '+a.niveles+'</dd>';
if(a.premio)h+='<dt>'+(fin&&a.niveles>1?'Premio del último nivel':'Premio')+'</dt><dd>'+esc(a.premio)+'</dd>';
if(a.como&&!fin&&!a.cerrado)h+='<dt>Se consigue con</dt><dd>'+esc(a.como)+'</dd>';
if(a.fecha)h+='<dt>Obtenida</dt><dd>'+esc(a.fecha)+'</dd>';
return h+'</dl></div>'}
function pieza(a){
var p='';if(a.niveles>1){p='<span class="pips">';for(var i=0;i<a.niveles;i++)p+='<i class="'+(i<a.nivel?'si':'')+'"></i>';p+='</span>'}
if(a.estilo)p='<em>'+(a.nivel?'En tu colección':a.cerrado?'No obtenida':'Disponible')+'</em>';
return '<button class="pz '+(a.estilo||'')+(a.nivel?'':' no')+(sel===a.k?' sel':'')+'" data-k="'+a.k+'" aria-expanded="'+(sel===a.k)+'">'+medalla(a)+'<b>'+esc(a.nombre)+'</b>'+p+'</button>'}
function pintar(){
var h='';
if(tab==='todo'){
var c=todos.filter(function(a){return !a.estilo&&a.nivel<a.niveles&&a.valor>0}).sort(function(a,b){return parte(b)-parte(a)}).slice(0,3);
if(c.length)h+='<div class="cerca"><h2>A punto de caer</h2>'+c.map(function(a){return '<button class="caja" data-ir="'+a.k+'">'+medalla(a)+'<span><b>'+esc(a.nombre)+'</b><span class="linea"><i style="width:'+corto(a)+'%"></i></span></span><span class="pct">'+corto(a)+'%</span></button>'}).join('')+'</div>'}
D.secciones.forEach(function(s){if(tab!=='todo'&&tab!==s.id)return;
var x=cuenta(s.logros),temp=s.logros.length&&s.logros[0].estilo,n=temp?2:3;
h+='<h2>'+esc(s.titulo)+'<small>'+(s.nota?esc(s.nota)+' · ':'')+x[0]+' de '+x[1]+'</small></h2><div class="vit'+(temp?' temp':'')+(s.logros.length===1?' una':'')+'">';
for(var i=0;i<s.logros.length;i+=n){var fila=s.logros.slice(i,i+n);h+=fila.map(pieza).join('');fila.forEach(function(a){if(a.k===sel)h+=ficha(a)})}
h+='</div>'});
$('c').innerHTML=h}
function boton(e){return e.target.closest?e.target.closest('button'):null}
$('nav').addEventListener('click',function(e){var b=boton(e);if(!b)return;tab=b.getAttribute('data-t');sel=null;cabecera();pintar()});
$('c').addEventListener('click',function(e){var b=boton(e);if(!b)return;var ir=b.getAttribute('data-ir'),k=Number(ir!==null?ir:b.getAttribute('data-k'));
sel=ir===null&&sel===k?null:k;pintar();
var el=$('c').querySelector('.pz.sel');if(ir!==null&&el)el.scrollIntoView({block:'start',behavior:'smooth'})});
cabecera();pintar();
})();
</script></body></html>`

export function htmlLogros(datos: DatosLogros) {
  const json = JSON.stringify(datos).replace(/</g, '\\u003c')
  // Degradados de las medallas (uno por metal) y del sello de Halloween
  const grad = (id: string, a: string, b: string) => `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`
  const metales = [['#324a43', '#1c2e29'], ['#f0b98a', '#8d5431'], ['#f4f8fa', '#76878f'], ['#ffe9a8', '#a87820'], ['#cffff0', '#2f8a72']]
  const defs = metales.map(([a, b], i) => grad(`t${i}`, a, b)).join('') + grad('hwb', '#ff9a3c', '#6b2fa8')
  return PLANTILLA.replace('__DEFS__', () => defs).replace('__DATA__', () => json)
}
