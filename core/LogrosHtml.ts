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
}

export interface DatosLogros {
  nombre: string
  firma: string
  secciones: { id: string; titulo: string; logros: Logro[] }[]
}

const PLANTILLA = String.raw`<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent}
html{background:#0f1a18;overflow-x:hidden}
body{color:#eef2ea;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-size:13px;padding:18px 14px 22px}
.w{max-width:480px;margin:0 auto}
.serif,h1,h2{font-family:Georgia,"Times New Roman",serif;font-weight:400}
header{display:flex;justify-content:space-between;align-items:flex-end;gap:12px}
header p{color:#93a8a0;font-size:12px}
h1{font-size:25px;line-height:1.15;overflow-wrap:anywhere}
.tot{flex:none;text-align:right;font-family:Georgia,serif;font-size:40px;line-height:1;color:#e3b866;font-variant-numeric:tabular-nums}
.tot small{font-size:15px;color:#93a8a0}
.regla{display:flex;gap:3px;margin:14px 0 6px;height:8px}
.regla span{background:#22332f;overflow:hidden;border-radius:2px}
.regla i{display:block;height:100%;background:#e3b866}
.ley{display:flex;justify-content:space-between;color:#93a8a0;font-size:11px;margin-bottom:18px}
nav{display:flex;border-bottom:1px solid #2a3e39;margin-bottom:14px}
nav button{flex:1;background:none;border:0;border-bottom:2px solid transparent;margin-bottom:-1px;color:#93a8a0;font:inherit;font-size:12.5px;padding:9px 2px;cursor:pointer}
nav button.on{color:#eef2ea;border-bottom-color:#e3b866}
h2{font-size:16px;margin:4px 0 10px;display:flex;justify-content:space-between;align-items:baseline}
h2 small{font:11px system-ui,sans-serif;color:#93a8a0}
.cerca{margin-bottom:20px}
.cerca button{display:grid;grid-template-columns:34px 1fr auto;gap:10px;align-items:center;width:100%;text-align:left;background:none;border:0;border-top:1px solid #22332f;color:inherit;font:inherit;padding:9px 0;cursor:pointer}
.cerca svg{width:34px;height:38px}
.cerca b{display:block;font-weight:600}
.linea{display:block;height:3px;background:#22332f;margin-top:6px}
.linea i{display:block;height:100%;background:#7fc8a9}
.pct{font-family:Georgia,serif;font-size:18px;color:#7fc8a9;font-variant-numeric:tabular-nums}
.vit{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:20px}
.pz{background:#16251f;border:1px solid #243a33;border-radius:4px 4px 14px 14px;color:inherit;font:inherit;padding:12px 4px 10px;text-align:center;cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:flex-start}
.pz svg{flex:none;width:54px;height:60px;display:block;margin:0 auto 7px}
.pz b{display:block;font-weight:600;font-size:11.5px;line-height:1.25;overflow-wrap:anywhere}
.pz.no b{color:#7f938c}
.pz.sel{border-color:#e3b866;background:#1d302a}
.pips{display:flex;justify-content:center;gap:3px;margin-top:6px;height:5px}
.pips i{width:5px;height:5px;background:#2e463f;transform:rotate(45deg)}
.pips i.si{background:#e3b866}
.ficha{grid-column:1/-1;background:#eef2ea;color:#14241f;border-radius:10px;padding:14px}
.ficha h3{font:18px Georgia,serif}
.ficha p{margin-top:4px;line-height:1.4;color:#3f544d}
.ficha .linea{background:#cfd9d2;height:6px;margin-top:11px}
.ficha .linea i{background:#1f6f55}
dl{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin-top:10px;font-size:12px}
dt{color:#62766f}dd{text-align:right;font-weight:600;overflow-wrap:anywhere}
footer{text-align:center;color:#62766f;font-size:11px;margin-top:4px}
</style></head><body><div class="w">
<header><div><p>Vitrina de logros</p><h1 id="nom"></h1></div><div class="tot" id="tot"></div></header>
<div class="regla" id="regla"></div><div class="ley" id="ley"></div>
<nav id="nav"></nav><main id="c"></main><footer id="pie"></footer></div>
<script>
(function(){
var D=__DATA__,tab='todo',sel=null;
var ICONO={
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
var TONO=[['#2b413a','#1a2a25','#5f766e'],['#c98a5b','#8d5431','#2a1608'],['#cfd8dc','#8b9aa1','#172226'],['#f0cd7a','#b98a32','#2c1d03'],['#a9ead6','#4fa58c','#062a20'],['#f08a3c','#6b3fa0','#2a0f02']];
function $(i){return document.getElementById(i)}
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function fmt(n){return Number(n).toLocaleString('en-US')}
function parte(a){return a.nivel>=a.niveles?1:Math.max(0,Math.min(1,a.meta?a.valor/a.meta:0))}
function corto(a){return Math.min(99,Math.floor(parte(a)*100))}
function tono(a){if(!a.nivel)return TONO[0];if(a.cerrado)return TONO[5];if(a.nivel>=a.niveles)return TONO[a.niveles>1?4:3];return TONO[Math.min(3,a.nivel)]}
function medalla(a){var t=tono(a);return '<svg viewBox="0 0 54 60" aria-hidden="true"><path d="M27 1l25 14.500v29L27 59 2 44.500v-29z" fill="'+t[1]+'"/><path d="M27 6l20.500 12v24L27 54 6.500 42V18z" fill="'+t[0]+'"/><g transform="translate(13 16) scale(1.170)" fill="none" stroke="'+t[2]+'" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round">'+ICONO[a.icono]+'</g></svg>'}
var todos=[];D.secciones.forEach(function(s){s.logros.forEach(function(a){a.k=todos.length;todos.push(a)})});
function cuenta(l){var g=0,t=0;l.forEach(function(a){g+=a.nivel;t+=a.niveles});return[g,t]}
function cabecera(){
var c=cuenta(todos);$('nom').textContent=D.nombre;$('tot').innerHTML=c[0]+'<small>/'+c[1]+'</small>';
$('regla').innerHTML=D.secciones.map(function(s){var x=cuenta(s.logros);return '<span style="flex:'+x[1]+'"><i style="width:'+(x[1]?x[0]/x[1]*100:0)+'%"></i></span>'}).join('');
$('ley').innerHTML='<span>Medallas ganadas</span><span>'+(c[1]?Math.floor(c[0]/c[1]*100):0)+'% completado</span>';
$('pie').textContent=D.firma;
$('nav').innerHTML=[{id:'todo',titulo:'Todo'}].concat(D.secciones).map(function(s){return '<button data-t="'+s.id+'" class="'+(tab===s.id?'on':'')+'">'+esc(s.titulo)+'</button>'}).join('')}
function ficha(a){
var fin=a.nivel>=a.niveles,h='<div class="ficha"><h3>'+esc(a.nombre)+'</h3><p>'+esc(a.desc)+'</p>';
if(a.cerrado)return h+'<dl><dt>Estado</dt><dd>'+(fin?'En tu colección':'Temporada terminada, ya no se consigue')+'</dd></dl></div>';
h+='<div class="linea"><i style="width:'+(parte(a)*100)+'%"></i></div><dl>';
h+='<dt>Avance</dt><dd>'+fmt(Math.min(a.valor,a.meta))+' de '+fmt(a.meta)+'</dd>';
if(a.niveles>1)h+='<dt>Nivel</dt><dd>'+a.nivel+' de '+a.niveles+'</dd>';
if(a.premio)h+='<dt>'+(fin?'Premio del último nivel':'Premio')+'</dt><dd>'+esc(a.premio)+'</dd>';
if(a.como&&!fin)h+='<dt>Se consigue con</dt><dd>'+esc(a.como)+'</dd>';
if(a.fecha)h+='<dt>Obtenida</dt><dd>'+esc(a.fecha)+'</dd>';
return h+'</dl></div>'}
function pieza(a){
var p='';if(a.niveles>1)for(var i=0;i<a.niveles;i++)p+='<i class="'+(i<a.nivel?'si':'')+'"></i>';
return '<button class="pz'+(a.nivel?'':' no')+(sel===a.k?' sel':'')+'" data-k="'+a.k+'" aria-expanded="'+(sel===a.k)+'">'+medalla(a)+'<b>'+esc(a.nombre)+'</b><span class="pips">'+p+'</span></button>'}
function pintar(){
var h='';
if(tab==='todo'){
var c=todos.filter(function(a){return !a.cerrado&&a.nivel<a.niveles&&a.valor>0}).sort(function(a,b){return parte(b)-parte(a)}).slice(0,3);
if(c.length)h+='<div class="cerca"><h2>A punto de caer</h2>'+c.map(function(a){return '<button data-ir="'+a.k+'">'+medalla(a)+'<span><b>'+esc(a.nombre)+'</b><span class="linea"><i style="width:'+corto(a)+'%"></i></span></span><span class="pct">'+corto(a)+'%</span></button>'}).join('')+'</div>'}
D.secciones.forEach(function(s){if(tab!=='todo'&&tab!==s.id)return;
var x=cuenta(s.logros);h+='<h2>'+esc(s.titulo)+'<small>'+x[0]+' de '+x[1]+'</small></h2><div class="vit">';
for(var i=0;i<s.logros.length;i+=3){var fila=s.logros.slice(i,i+3);h+=fila.map(pieza).join('');fila.forEach(function(a){if(a.k===sel)h+=ficha(a)})}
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
  return PLANTILLA.replace('__DATA__', () => json)
}
