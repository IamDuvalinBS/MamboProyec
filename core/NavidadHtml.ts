// Decoración navideña y villancico para la colección HTML de waifus.
import fs from 'node:fs'

/** Del 1 de diciembre al 6 de enero (hora de México). */
export function esTemporadaNavidena() {
  const [mes, dia] = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Mexico_City', month: 'numeric', day: 'numeric' })
    .format(new Date()).split('/').map(Number)
  return mes === 12 || (mes === 1 && dia <= 6)
}

/** Textos y emojis navideños para la colección (reemplazan al tema normal en temporada). */
export const TEMA_NAVIDAD = {
  sub: 'Harem navideño 🎁', regl: 'Waifus bajo el árbol', inv: '🎁 Dale un regalo',
  marca: ['🎁', '▫️'], em: ['🍪', '🎁', '🍫'],
  fr: ['¡Feliz Navidad! 🎄', '¡Un regalo para mí! 🎁', '¡Qué rica galleta! 🍪', 'Abrígame… ⛄', '¡Jo, jo, jo! 🎅']
}

function villancico(): string {
  const n = 1 + Math.floor(Math.random() * 2)
  try {
    return fs.readFileSync(new URL(`../assets/villancico${n}.mp3`, import.meta.url)).toString('base64')
  } catch {
    return ''
  }
}

const ESTILO = `<style>
body.navi{--bg1:#b3122e;--bg2:#06301f;--card:#fffaf0;--ink:#14351f;--mut:#5d7563;--bd:#0f5a34;--acc:#e0a800;--acc2:#d11f3a;--btn:#c1121f;--btnt:#fff;--soft:#eaf5ea;--glow:rgba(255,215,90,.45);--hdr:#fff6d5}
html{background:#06301f}
.copo{position:fixed;top:-20px;color:#fff;pointer-events:none;z-index:20;animation:cae linear infinite;text-shadow:0 0 4px rgba(0,0,0,.25)}
@keyframes cae{to{transform:translate(30px,110vh) rotate(360deg)}}
.luces{display:flex;justify-content:space-between;margin:-6px 0 8px;border-top:2px solid #0b2414}
.luces i{width:9px;height:13px;border-radius:50% 50% 50% 50%/40% 40% 60% 60%;background:#ff3b3b;animation:brilla 1.2s infinite alternate}
.luces i:nth-child(4n+2){background:#ffd43b;animation-delay:.3s}
.luces i:nth-child(4n+3){background:#3ddc73;animation-delay:.6s}
.luces i:nth-child(4n){background:#4aa8ff;animation-delay:.9s}
@keyframes brilla{from{opacity:.35}to{opacity:1;box-shadow:0 0 9px 2px currentColor}}
.gorro{position:absolute;top:-14px;left:2px;font-size:24px;transform:rotate(-20deg);z-index:3}
.cab,.det,.sec{border-color:#d9a400}
.cab::after{content:'';position:absolute;left:14px;right:14px;bottom:-3px;height:7px;border-radius:6px;background:repeating-linear-gradient(45deg,#d11f3a 0 8px,#fff 8px 16px)}
.cab .tit b{color:#b3122e;font-family:Georgia,serif}
.cuenta{margin:0 0 10px;padding:7px 10px;text-align:center;font-weight:900;color:#fff6d5;border:2px dashed #ffd43b;border-radius:14px;background:rgba(0,0,0,.22)}
.trineo{position:fixed;top:4px;left:-110px;font-size:22px;white-space:nowrap;z-index:25;pointer-events:none;animation:vuelo 12s linear infinite}
@keyframes vuelo{0%{transform:translate(0,16px)}50%{transform:translate(70vw,0) rotate(-4deg)}75%,100%{transform:translate(130vw,10px)}}
.det .hero{padding-bottom:30px}
.det .hero::before{content:'🎄';position:absolute;left:8px;bottom:14px;font-size:44px}
.det .hero::after{content:'⛄';position:absolute;right:8px;bottom:14px;font-size:38px}
.hero .spw{z-index:1}
.hs{position:relative;z-index:1}
.tps{position:relative;z-index:1}
.cu{position:relative;border-top:10px solid #fff;box-shadow:0 -6px 12px rgba(255,255,255,.6)}
.grid{gap:13px 9px;padding-top:6px}
.t{position:relative}
.t::before{content:'';position:absolute;left:-3px;right:-3px;top:-6px;height:14px;background:radial-gradient(circle at 8px 5px,#fff 8px,transparent 9px) 0 0/18px 14px repeat-x;filter:drop-shadow(0 2px 1px rgba(15,90,52,.35));pointer-events:none}
.t.sel{outline-color:#d11f3a;background:#fff3c4}
.t.sel::after{content:'⭐';position:absolute;top:-15px;right:-5px;font-size:19px;animation:brilla 1s infinite alternate}
.pag .fl2,.lib.on{background:#0f7a43;color:#fff}
.pie::before{content:'🎁 🎄 🦌 🎅 🦌 🎄 🎁';display:block;font-size:19px;margin-bottom:4px}
.musica{position:fixed;right:10px;bottom:10px;width:44px;height:44px;border-radius:50%;background:#c1121f;border:3px solid #ffd43b;font-size:20px;z-index:30}
</style>`

export function decorarNavidad(html: string): string {
  const audio = villancico()
  const extra = `${ESTILO}
${audio ? `<button class="musica" id="mus">🔇</button>` : ''}
<script>
(function(){
var b=document.body;b.className='navi';
var l=document.createElement('div');l.className='luces';l.innerHTML=new Array(15).join('<i></i>');b.insertBefore(l,b.firstChild);
var t=document.createElement('div');t.className='trineo';t.textContent='✨ 🛷🎅 🦌🦌';b.appendChild(t);
var p=new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',month:'numeric',day:'numeric'}).format(new Date()).split('/').map(Number),mes=p[0],dia=p[1];
var txt=mes===12&&dia<24?'🎄 Faltan '+(25-dia)+' días para Navidad':mes===12&&dia===24?'🌟 ¡Hoy es Nochebuena! 🌟':mes===12&&dia===25?'🎅 ¡Feliz Navidad! 🎁':'🥂 ¡Felices fiestas!';
var k=document.createElement('div');k.className='cuenta';k.textContent=txt;var res=document.querySelector('.res');if(res)res.parentNode.insertBefore(k,res);
for(var i=0;i<28;i++){var c=document.createElement('span');c.className='copo';c.textContent=['❄','❅','•'][i%3];c.style.left=Math.random()*100+'%';c.style.fontSize=(9+Math.random()*13)+'px';c.style.animationDuration=(6+Math.random()*8)+'s';c.style.animationDelay=(-Math.random()*12)+'s';b.appendChild(c)}
var logo=document.getElementById('logo');if(logo)logo.textContent='🎄';
var cab=document.querySelector('.cab');if(cab){var g=document.createElement('span');g.className='gorro';g.textContent='🎅';cab.appendChild(g)}
var m=document.getElementById('mus');if(!m)return;
var B64='${audio}',AC=window.AudioContext||window.webkitAudioContext,ctx=null,buf=null,fuente=null,apagado=false;
function datos(){var bin=atob(B64),u=new Uint8Array(bin.length),i;for(i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);return u.buffer}
function icono(){m.textContent=fuente&&ctx.state==='running'?'🔊':'🔇'}
function arrancar(){if(!buf||fuente||apagado)return;fuente=ctx.createBufferSource();fuente.buffer=buf;fuente.loop=true;fuente.connect(ctx.destination);fuente.start(0);icono()}
function sonar(){if(!AC)return;apagado=false;
if(!ctx){ctx=new AC();ctx.onstatechange=icono;ctx.decodeAudioData(datos(),function(d){buf=d;arrancar()},function(){m.textContent='⚠️'})}
if(ctx.state!=='running')ctx.resume().then(icono,function(){});
arrancar()}
function parar(){apagado=true;if(fuente){fuente.stop();fuente.disconnect();fuente=null}m.textContent='🔇'}
function toque(e){if(e.target!==m&&!apagado&&(!ctx||ctx.state!=='running'))sonar()}
['touchend','pointerup','click'].forEach(function(t){document.addEventListener(t,toque,true)});
m.addEventListener('click',function(){if(fuente&&ctx.state==='running')parar();else sonar()});
sonar();
})();
</script>`
  return html.replace('</body>', () => `${extra}\n</body>`)
}
