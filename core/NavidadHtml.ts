// Decoración navideña y villancico para la colección HTML de waifus.
import fs from 'node:fs'

/** Del 1 de diciembre al 6 de enero (hora de México). */
export function esTemporadaNavidena() {
  const [mes, dia] = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Mexico_City', month: 'numeric', day: 'numeric' })
    .format(new Date()).split('/').map(Number)
  return mes === 12 || (mes === 1 && dia <= 6)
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
.musica{position:fixed;right:10px;bottom:10px;width:44px;height:44px;border-radius:50%;background:#c1121f;border:3px solid #ffd43b;font-size:20px;z-index:30}
</style>`

export function decorarNavidad(html: string): string {
  const audio = villancico()
  const extra = `${ESTILO}
${audio ? `<audio id="vill" loop src="data:audio/mpeg;base64,${audio}"></audio><button class="musica" id="mus">🔇</button>` : ''}
<script>
(function(){
var b=document.body;b.className='navi';
var l=document.createElement('div');l.className='luces';l.innerHTML=new Array(15).join('<i></i>');b.insertBefore(l,b.firstChild);
for(var i=0;i<22;i++){var c=document.createElement('span');c.className='copo';c.textContent='❄';c.style.left=Math.random()*100+'%';c.style.fontSize=(9+Math.random()*13)+'px';c.style.animationDuration=(6+Math.random()*8)+'s';c.style.animationDelay=(-Math.random()*12)+'s';b.appendChild(c)}
var logo=document.getElementById('logo');if(logo)logo.textContent='🎄';
var cab=document.querySelector('.cab');if(cab){var g=document.createElement('span');g.className='gorro';g.textContent='🎅';cab.appendChild(g)}
var a=document.getElementById('vill'),m=document.getElementById('mus');if(!a)return;
function sonar(){var r=a.play();if(r&&r.then)r.then(listo,function(){});else listo()}
function listo(){m.textContent='🔊';document.removeEventListener('click',primero,true)}
function primero(e){if(e.target!==m)sonar()}
document.addEventListener('click',primero,true);
m.addEventListener('click',function(){if(a.paused)sonar();else{a.pause();m.textContent='🔇';document.removeEventListener('click',primero,true)}});
sonar();
})();
</script>`
  return html.replace('</body>', () => `${extra}\n</body>`)
}
