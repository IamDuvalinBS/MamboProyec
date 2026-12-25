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

// Se turnan: cada .harem lleva el siguiente. Si falta un archivo, se usa el otro
const CANCIONES = 2
let turno = Math.floor(Math.random() * CANCIONES)

function villancico(): string {
  for (let i = 0; i < CANCIONES; i++) {
    const n = 1 + (turno++ % CANCIONES)
    try {
      return fs.readFileSync(new URL(`../assets/villancico${n}.mp3`, import.meta.url)).toString('base64')
    } catch { /* probar el otro */ }
  }
  return ''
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
.cab,.det,.sec{border-color:#d9a400}
.cab::after{content:'';position:absolute;left:14px;right:14px;bottom:-3px;height:7px;border-radius:6px;background:repeating-linear-gradient(45deg,#d11f3a 0 8px,#fff 8px 16px)}
.cab .tit b{color:#b3122e;font-family:Georgia,serif}
.cuenta{margin:0 0 10px;padding:7px 10px;text-align:center;font-weight:900;color:#fff6d5;border:2px dashed #ffd43b;border-radius:14px;background:rgba(0,0,0,.22)}
.cielo{margin:0 0 10px;border:3px solid #d9a400;border-radius:18px;overflow:hidden;background:linear-gradient(#0b1a40,#142b5c)}
.cielo svg{display:block;width:100%;height:auto}
.vuelo{animation:vuelo 9s linear infinite}
@keyframes vuelo{from{transform:translateX(-290px)}to{transform:translateX(370px)}}
.flota{animation:flota 1.4s ease-in-out infinite alternate}
@keyframes flota{from{transform:translateY(3px)}to{transform:translateY(-5px)}}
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
var t=document.createElement('div');t.className='cielo';t.innerHTML='<svg viewBox="0 0 360 150" xmlns="http://www.w3.org/2000/svg"><defs><g id="reno"><path d="M8 24L2 38M16 26L12 40M36 25L46 35M42 22L54 29" stroke="#7a4522" stroke-width="3.5" stroke-linecap="round" fill="none"/><ellipse cx="25" cy="20" rx="21" ry="10" fill="#b9713a"/><path d="M38 17L47 2L55 7L47 23Z" fill="#b9713a"/><ellipse cx="55" cy="4" rx="10" ry="7" fill="#c47d43"/><circle cx="64" cy="5" r="2.6" fill="#d11f3a"/><circle cx="56" cy="2" r="1.4" fill="#1b1008"/><path d="M50 -2L45 -18M47 -10L39 -13M46 -14L50 -21M55 -2L58 -17M57 -10L64 -15" stroke="#6b3a1c" stroke-width="2" stroke-linecap="round" fill="none"/><path d="M4 16L-3 11L5 22Z" fill="#f3dcc0"/><path d="M37 13L43 28" stroke="#d11f3a" stroke-width="3.5"/><circle cx="41" cy="23" r="2.6" fill="#ffd43b"/></g></defs><circle cx="180" cy="72" r="66" fill="#fff" opacity=".12"/><circle cx="180" cy="72" r="56" fill="#dff6ff"/><circle cx="160" cy="50" r="10" fill="#c4e8f7"/><circle cx="205" cy="90" r="14" fill="#c4e8f7"/><circle cx="170" cy="103" r="6" fill="#c4e8f7"/><g fill="#fff"><circle cx="22" cy="24" r="1.6"/><circle cx="70" cy="12" r="1"/><circle cx="96" cy="128" r="1.4"/><circle cx="268" cy="18" r="1.6"/><circle cx="338" cy="60" r="1.2"/><circle cx="310" cy="132" r="1"/><path d="M52 40l2 7 7 2-7 2-2 7-2-7-7-2 7-2zM296 38l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/></g><path d="M0 118q14-18 34-8 12-18 34-4 22-2 24 14H0zM262 138q12-18 32-10 14-20 36-4 24-4 30 14z" fill="#1d3b6e"/><g class="vuelo"><g class="flota"><path d="M58 80Q120 98 150 78T218 62" stroke="#d11f3a" stroke-width="1.8" fill="none"/><use href="#reno" transform="translate(130 66)"/><use href="#reno" transform="translate(200 48)"/><ellipse cx="20" cy="66" rx="14" ry="17" fill="#c9702f" transform="rotate(-20 20 66)"/><path d="M14 51l8-6 4 8z" fill="#c9702f"/><path d="M30 84Q30 58 46 58T60 84Z" fill="#d11f3a"/><path d="M45 72L60 79" stroke="#d11f3a" stroke-width="7" stroke-linecap="round"/><circle cx="61" cy="80" r="3.5" fill="#1b1008"/><circle cx="47" cy="50" r="9" fill="#f5c6a0"/><path d="M38 52Q40 72 50 68Q62 64 56 52Q48 58 38 52Z" fill="#fff"/><circle cx="50" cy="48" r="1.3" fill="#1b1008"/><circle cx="55" cy="51" r="2.2" fill="#e99a86"/><path d="M37 45Q42 28 58 43Z" fill="#d11f3a"/><path d="M37 45Q34 34 27 38" stroke="#d11f3a" stroke-width="6" fill="none" stroke-linecap="round"/><circle cx="26" cy="39" r="4" fill="#fff"/><rect x="36" y="42" width="23" height="6" rx="3" fill="#fff"/><path d="M6 70Q18 66 22 78H56Q60 70 70 70Q70 100 52 100H20Q6 96 6 70Z" fill="#b3122e" stroke="#ffc31f" stroke-width="3"/><path d="M22 100v8M50 100v8M8 108H62Q80 108 76 94" stroke="#ffc31f" stroke-width="3.5" fill="none" stroke-linecap="round"/></g></g></svg>';var r0=document.querySelector('.res');if(r0)r0.parentNode.insertBefore(t,r0);
var p=new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',month:'numeric',day:'numeric'}).format(new Date()).split('/').map(Number),mes=p[0],dia=p[1];
var txt=mes===12&&dia<24?'🎄 Faltan '+(25-dia)+' días para Navidad':mes===12&&dia===24?'🌟 ¡Hoy es Nochebuena! 🌟':mes===12&&dia===25?'🎅 ¡Feliz Navidad! 🎁':'🥂 ¡Felices fiestas!';
var k=document.createElement('div');k.className='cuenta';k.textContent=txt;var res=document.querySelector('.res');if(res)res.parentNode.insertBefore(k,res);
for(var i=0;i<28;i++){var c=document.createElement('span');c.className='copo';c.textContent=['❄','❅','•'][i%3];c.style.left=Math.random()*100+'%';c.style.fontSize=(9+Math.random()*13)+'px';c.style.animationDuration=(6+Math.random()*8)+'s';c.style.animationDelay=(-Math.random()*12)+'s';b.appendChild(c)}
var logo=document.getElementById('logo');if(logo)logo.textContent='🎄';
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
