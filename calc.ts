import type { Plugin } from '../../core/types.js'
import * as Gacha from '../../core/GachaBase.js'

const FIRMA = 'Powered By ItsDuva'
const category = 'Tools'

// ═══════════════════════════════════════════════════════════════
// FUNCIONES · tipos y ayudas
// ═══════════════════════════════════════════════════════════════

interface Resultado {
  ok: boolean
  error?: string
  kind?: 'num' | 'eq' | 'bool'
  show?: string
  result?: string
  plain?: string
  fraction?: string | null
  lines?: string[]
}
interface Motor { calc: (entrada: string, guardar?: boolean) => Resultado; state: { deg: boolean } }

const crearMotor = () => new Function(MOTOR + '\nreturn makeEngine()')() as Motor

const AYUDA = 'Ejemplos:\n> .calc 397 por 5\n> .calc 20% de 350\n> .calc sin(30) + 2^10\n> .calc 100!\n> .calc x^2 - 5x + 6 = 0'

// ═══════════════════════════════════════════════════════════════
// LÓGICA · motor matemático
// Va como texto porque el mismo código corre en el bot (.calctext) y dentro del HTML (.calc).
// ═══════════════════════════════════════════════════════════════

const MOTOR = String.raw`
function makeEngine(){
  const S={deg:true,ans:0n},Bg=v=>typeof v==='bigint',N=v=>Bg(v)?Number(v):v,F=m=>{throw new Error(m)};
  const has=(o,n)=>Object.prototype.hasOwnProperty.call(o,n),both=(a,b)=>Bg(a)&&Bg(b),G=s=>s.replace(/\B(?=(\d{3})+(?!\d))/g,',');

  // ── operaciones (enteros exactos con BigInt, decimales con Number) ──
  const op={
    '+':(a,b)=>both(a,b)?a+b:N(a)+N(b),
    '-':(a,b)=>both(a,b)?a-b:N(a)-N(b),
    '*':(a,b)=>both(a,b)?a*b:N(a)*N(b),
    '/':(a,b)=>{if(!N(b))F('No se puede dividir entre cero');return both(a,b)&&a%b===0n?a/b:N(a)/N(b)},
    mod:(a,b)=>{if(!N(b))F('No se puede dividir entre cero');return((N(a)%N(b))+N(b))%N(b)},
    '^':(a,b)=>{
      if(both(a,b)&&b>=0n&&b*BigInt(Math.ceil(Math.log10(Math.abs(Number(a))||1)))<3000n)return a**b;
      const r=Math.pow(N(a),N(b));return isNaN(r)?F('El resultado no es un número real'):r}
  };

  // ── funciones ──
  const D=x=>S.deg?x*Math.PI/180:x,R=x=>S.deg?x*180/Math.PI:x,Tn=x=>+x.toPrecision(14),Z=x=>Math.abs(x)<1e-14?0:x;
  const P0=x=>x>0?x:F('El logaritmo solo existe para números positivos');
  const FN={
    sqrt:x=>x<0?F('No existe la raíz real de un número negativo'):Math.sqrt(x),cbrt:Math.cbrt,abs:Math.abs,exp:Math.exp,
    floor:Math.floor,ceil:Math.ceil,trunc:Math.trunc,sign:Math.sign,sinh:Math.sinh,cosh:Math.cosh,tanh:Math.tanh,min:Math.min,max:Math.max,
    sin:x=>Z(Math.sin(D(x))),cos:x=>Z(Math.cos(D(x))),
    tan:x=>Math.abs(Math.cos(D(x)))<1e-14?F('La tangente no está definida en ese ángulo'):Z(Math.tan(D(x))),
    asin:x=>Math.abs(x)>1?F('asin solo acepta valores de -1 a 1'):Z(Tn(R(Math.asin(x)))),
    acos:x=>Math.abs(x)>1?F('acos solo acepta valores de -1 a 1'):Z(Tn(R(Math.acos(x)))),
    atan:x=>Z(Tn(R(Math.atan(x)))),
    ln:x=>Tn(Math.log(P0(x))),log2:x=>Tn(Math.log2(P0(x))),
    log:(x,b)=>Tn(b===undefined?Math.log10(P0(x)):Math.log(P0(x))/Math.log(P0(b))),
    root:(n,x)=>x<0&&n%2?-Math.pow(-x,1/n):Tn(Math.pow(x,1/n)),
    round:(x,d=0)=>Math.round(x*10**d)/10**d
  };
  const gc=(a,b)=>{a=BigInt(a);b=BigInt(b);while(b)[a,b]=[b,a%b];return a<0n?-a:a};
  const FB={
    fact:n=>{if(!Number.isInteger(n)||n<0||n>3000)F('El factorial solo existe para enteros de 0 a 3000');let r=1n;for(let i=2n;i<=BigInt(n);i++)r*=i;return r},
    gcd:gc,
    lcm:(a,b)=>a&&b?(a=BigInt(a),b=BigInt(b),(a*b<0n?-a*b:a*b)/gc(a,b)):0n,
    ncr:(n,k)=>{if(n>1e5)F('El número es demasiado grande');n=BigInt(n);k=BigInt(k);if(k<0n||k>n)return 0n;if(k>n-k)k=n-k;let r=1n;for(let i=1n;i<=k;i++)r=r*(n-k+i)/i;return r},
    npr:(n,k)=>{if(n>1e5)F('El número es demasiado grande');n=BigInt(n);k=BigInt(k);if(k<0n||k>n)return 0n;let r=1n;for(let i=0n;i<k;i++)r*=n-i;return r}
  };
  const AL={'π':'pi',raiz:'sqrt',sen:'sin',tg:'tan',arcsin:'asin',arcsen:'asin',arccos:'acos',arctan:'atan',lg:'log',log10:'log',factorial:'fact',mcd:'gcd',mcm:'lcm',comb:'ncr',perm:'npr'};
  const CT={pi:()=>Math.PI,e:()=>Math.E,phi:()=>(1+Math.sqrt(5))/2,tau:()=>2*Math.PI,ans:()=>S.ans};
  const kn=n=>has(FN,n)||has(FB,n)||has(CT,n)||has(AL,n)||n==='x'||n==='mod';
  const seg=n=>{if(kn(n))return[n];for(let l=n.length-1;l>0;l--){const h=n.slice(0,l),r=kn(h)&&seg(n.slice(l));if(r)return[h].concat(r)}return null};

  // ── texto natural → operación ("cuanto es 397 por 5" → "397 * 5") ──
  const REGLAS=[
    [/que porcentaje (?:es|son|representa) ([\d.,]+) de ([\d.,]+)/g,'($1/$2)*100'],
    [/\b(cuantos?|que|cual)\s+(es|son|da|dan|vale|valen|seria|sale)\b|\b(calcula\w*|resuelve\w*|resolver|dime|dame|el resultado de|resultado de|el valor de|valor de|cuales son)\b/g,' '],
    [/(\d+(?:[.,]\d+)?)\s*(?:%|por ciento)\s*de\s+/g,'($1%)*'],
    [/por ciento/g,'%'],[/\b(el|la|los|las)\s+(?=[\d(])/g,''],
    [/multiplicado por|\bveces\b/g,'*'],[/dividido (?:entre|por)|\bentre\b|\bsobre\b/g,'/'],
    [/\bmas\b/g,'+'],[/\bmenos\b/g,'-'],[/\bpor\b/g,'*'],
    [/elevado a la potencia de|elevado a la|elevado al|elevado a/g,'^'],[/al cuadrado/g,'^2'],[/al cubo/g,'^3'],
    [/raiz cubica( de)?/g,'cbrt '],[/raiz( cuadrada)?( de)?/g,'sqrt '],[/factorial de (\d+)/g,'($1)!'],
    [/logaritmo natural( de)?/g,'ln '],[/logaritmo( de)?/g,'log '],
    [/seno( de)?/g,'sin '],[/coseno( de)?/g,'cos '],[/tangente( de)?/g,'tan '],[/valor absoluto( de)?/g,'abs '],
    [/\b(modulo|resto)\b/g,' mod ']
  ];
  function prep(r){
    let s=r.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[¿?¡]/g,' ');
    REGLAS.forEach(([a,b])=>{s=s.replace(a,b)});
    if(!s.includes('='))s=s.replace(/(\d)\s*x\s*(?=[\d(])/g,'$1*');
    return s.replace(/\s+/g,' ').replace(/[.,;]+$/,'').trim();
  }
  const pretty=s=>s.replace(/\*/g,' × ').replace(/\//g,' ÷ ').replace(/\+/g,' + ').replace(/([\w)%!])\s*-\s*/g,'$1 − ').replace(/sqrt\s?/g,'√').replace(/\s+/g,' ').trim();

  // ── tokens ──
  function tok(s){
    s=s.replace(/×|·/g,'*').replace(/÷/g,'/').replace(/[−–]/g,'-').replace(/√/g,' sqrt ').replace(/²/g,'^2').replace(/³/g,'^3').replace(/\*\*/g,'^').replace(/;/g,',');
    if(!/[a-z]\(/.test(s))s=s.replace(/(\d),(\d)/g,'$1.$2');
    const t=[];
    for(const m of s.match(/\d*\.?\d+(?:e[+-]?\d+)?|log2|[a-zπ_]+|\S/g)||[]){
      if(/^[a-zπ_]/.test(m)){const q=seg(m);if(!q)F('No entiendo "'+m+'"');t.push(...q)}else t.push(m)
    }
    let d=0;t.forEach(x=>{if(x==='(')d++;if(x===')')d--});while(d-->0)t.push(')');
    return t;
  }

  // ── evaluador (precedencia, % estilo Google, implícita: 2(3+4), 2pi, 3x) ──
  function ev(tk,x){
    let p=0,pc=null;
    const o=v=>tk[p]===v,st=t=>t!==undefined&&(/^[\d.]/.test(t)||(/^[a-zπ_]/.test(t)&&t!=='mod')||t==='(');
    const E=()=>{let l=M();while(o('+')||o('-')){const s=tk[p++],q=p;let r=M();if(pc&&pc[0]===q&&pc[1]===p)r=op['*'](l,r);l=op[s](l,r)}return l};
    const M=()=>{let l=U();for(;;){const t=tk[p];
      if(t==='*'||t==='/'){p++;l=op[t](l,U())}
      else if(t==='mod'||(t==='%'&&st(tk[p+1]))){p++;l=op.mod(l,U())}
      else if(st(t))l=op['*'](l,U());
      else return l}};
    const U=()=>o('-')?(p++,op['-'](0n,U())):o('+')?(p++,U()):W();
    const W=()=>{const b=Q();return o('^')?(p++,op['^'](b,U())):b};
    const Q=()=>{const s=p;let v=P();for(;;){
      if(o('!')){p++;v=FB.fact(N(v))}
      else if(o('%')&&!st(tk[p+1])){p++;v=op['/'](v,100n);pc=[s,p]}
      else return v}};
    const P=()=>{
      const t=tk[p++];
      if(t===undefined)F('La operación está incompleta');
      if(/^[\d.]/.test(t))return /^\d+$/.test(t)?BigInt(t):Number(t);
      if(t==='('){if(o(')'))F('Hay paréntesis vacíos');const v=E();if(!o(')'))F('Falta cerrar un paréntesis');p++;return v}
      const n=has(AL,t)?AL[t]:t;
      if(has(FN,n)||has(FB,n)){
        let a=[];
        if(o('(')){p++;if(!o(')')){a.push(E());while(o(',')){p++;a.push(E())}}if(!o(')'))F('Falta cerrar un paréntesis');p++}else a=[U()];
        const r=(has(FN,n)?FN[n]:FB[n])(...a.map(v=>N(v)));
        if(typeof r==='number'&&isNaN(r))F('Resultado no válido');return r}
      if(has(CT,n))return CT[n]();
      if(n==='x'&&x!==undefined)return x;
      return F(n==='x'?'La x no tiene valor: escribe una ecuación con = para resolverla':'No entiendo "'+t+'"');
    };
    if(!tk.length)F('Escribe una operación');
    const r=E();
    if(p<tk.length)F(tk[p]===')'?'Hay un paréntesis de más':'No entendí "'+tk[p]+'" en la operación');
    return r;
  }

  // ── formato del resultado ──
  function fmt(v){
    if(Bg(v)){const n=v<0n,s=(n?-v:v).toString();
      return(n?'-':'')+(s.length>24?(s[0]+'.'+s.slice(1,10)).replace(/\.?0+$/,'')+'×10^'+(s.length-1)+' ('+s.length+' dígitos)':s.length>4?G(s):s)}
    if(!isFinite(v))F(isNaN(v)?'Resultado no válido':'El resultado es infinito o indefinido');
    const r=parseFloat(v.toPrecision(12)),a=Math.abs(r);if(!r)return'0';
    if(a>=1e15||a<1e-6){const q=r.toExponential(9).split('e');return q[0].replace(/\.?0+$/,'')+'×10^'+(+q[1])}
    const q=String(r).split('.'),i=q[0].replace('-','');
    return(r<0?'-':'')+(i.length>4?G(i):i)+(q[1]?'.'+q[1]:'');
  }
  function frac(x){
    if(!isFinite(x)||Number.isInteger(x)||Math.abs(x)>1e9)return null;
    const a=Math.abs(x);let h=[0,1],k=[1,0],b=a;
    for(let i=0;i<24;i++){
      const f=Math.floor(b),H=f*h[1]+h[0],K=f*k[1]+k[0];h=[h[1],H];k=[k[1],K];
      if(K>1e4)return null;
      if(Math.abs(a-H/K)<1e-11*Math.max(1,a))return(x<0?'-':'')+H+'/'+K;
      if(b-f<1e-12)return null;b=1/(b-f)}
    return null;
  }

  // ── ecuaciones con x: lineales y cuadráticas exactas, el resto por búsqueda numérica ──
  function eq(L,Rt){
    const a=tok(L),b=tok(Rt);
    if(!a.includes('x')&&!b.includes('x')){
      const u=ev(a),v=ev(b),ok=Math.abs(N(u)-N(v))<=1e-9*Math.max(1,Math.abs(N(u)));
      return{kind:'bool',result:ok?'Verdadero':'Falso',lines:[fmt(u)+(ok?' = ':' ≠ ')+fmt(v)]}}
    const g=x=>{try{return N(ev(a,x))-N(ev(b,x))}catch(e){return NaN}};
    const c=g(0),A=(g(1)+g(-1))/2-c,B=(g(1)-g(-1))/2;
    const poly=[2,-3,5,.5].every(t=>{const v=g(t);return Math.abs(v-(A*t*t+B*t+c))<=1e-9*(1+Math.abs(v))})&&isFinite(c+A+B);
    if(poly){
      const sc=1+Math.abs(A)+Math.abs(B)+Math.abs(c),z0=v=>Math.abs(v)<1e-10*sc;
      if(z0(A)&&z0(B))return z0(c)?{kind:'eq',result:'Infinitas soluciones',lines:['Es una identidad: se cumple para cualquier x']}:{kind:'eq',result:'Sin solución',lines:['No existe ningún x que la cumpla']};
      if(z0(A)){const x=-c/B;return{kind:'eq',result:'x = '+fmt(x),lines:['Ecuación lineal','x = '+fmt(x)],fraction:frac(x)}}
      const d=B*B-4*A*c,h=['Ecuación cuadrática: a = '+fmt(A)+', b = '+fmt(B)+', c = '+fmt(c),'Discriminante Δ = '+fmt(d)];
      if(Math.abs(d)<1e-10*(B*B+Math.abs(4*A*c)+1e-300)){const x=-B/(2*A);return{kind:'eq',result:'x = '+fmt(x),lines:h.concat('Raíz doble: x = '+fmt(x))}}
      if(d>0){const s=Math.sqrt(d),r=[(-B-s)/(2*A),(-B+s)/(2*A)].sort((p,q)=>p-q);
        return{kind:'eq',result:'x₁ = '+fmt(r[0])+',  x₂ = '+fmt(r[1]),lines:h.concat('x₁ = '+fmt(r[0]),'x₂ = '+fmt(r[1]))}}
      return{kind:'eq',result:'Sin soluciones reales',lines:h.concat('No tiene soluciones reales','Complejas: x = '+fmt(-B/(2*A))+' ± '+fmt(Math.sqrt(-d)/(2*Math.abs(A)))+'i')}}
    const rs=[],add=r=>{if(Math.abs(r)<1e-9)r=0;if(!rs.some(q=>Math.abs(q-r)<1e-6*Math.max(1,Math.abs(r))))rs.push(r)};
    for(const[lo,hi]of[[-1e3,1e3],[-1e5,1e5]]){
      if(rs.length)break;
      const n=20000,s=(hi-lo)/n;let p=g(lo);
      for(let i=1;i<=n;i++){
        const xx=lo+i*s,q=g(xx);
        if(isFinite(p)&&isFinite(q)){
          if(q===0)add(xx);
          else if(p*q<0){
            let u=xx-s,w=xx,fu=p;
            for(let k=0;k<100;k++){const m=(u+w)/2,fm=g(m);if(fm===0){u=w=m;break}if(fu*fm<0)w=m;else{u=m;fu=fm}}
            const r=(u+w)/2;if(Math.abs(g(r))<=Math.min(Math.abs(p),Math.abs(q)))add(r)}}
        p=q}}
    rs.sort((p,q)=>p-q);
    if(!rs.length)return{kind:'eq',result:'Sin soluciones reales',lines:['No encontré soluciones reales entre -100,000 y 100,000']};
    const sh=rs.length>10?rs.slice().sort((p,q)=>Math.abs(p)-Math.abs(q)).slice(0,8).sort((p,q)=>p-q):rs;
    const lines=sh.map((r,i)=>(sh.length>1?'x'+'₁₂₃₄₅₆₇₈₉'.charAt(i)+' = ':'x = ')+fmt(r)),result=lines.join(',  ');
    if(sh.length<rs.length)lines.push('Hay más soluciones (la función se repite). Muestro las 8 más cercanas a 0');
    return{kind:'eq',result,lines};
  }

  // ── entrada principal ──
  function calc(input,guardar){
    try{
      const s=prep(String(input==null?'':input)).replace(/=+\s*$/,'').trim();
      if(!s)F('Escribe una operación');
      const show=pretty(s);
      if(s.includes('=')){
        const q=s.split('=');
        if(q.length!==2||!q[0].trim()||!q[1].trim())F('La ecuación debe tener la forma: lado izquierdo = lado derecho');
        return Object.assign({ok:true,show},eq(q[0],q[1]))}
      const v=ev(tok(s)),result=fmt(v);
      if(guardar)S.ans=v;
      return{ok:true,kind:'num',show,result,plain:Bg(v)?v.toString():String(parseFloat(v.toPrecision(12))),fraction:typeof v==='number'?frac(v):null};
    }catch(e){return{ok:false,error:e instanceof RangeError?'La operación solo acepta enteros o el número es demasiado grande':e.message}}
  }
  return{calc,state:S};
}
`

// ═══════════════════════════════════════════════════════════════
// LÓGICA DEL TEXTO · .calctext (sin HTML)
// ═══════════════════════════════════════════════════════════════

function textoResultado(r: Resultado): string {
  const cuerpo = r.kind === 'num'
    ? `*${r.result}*${r.fraction ? `\n> ≈ fracción ${r.fraction}` : ''}`
    : (r.lines || []).map(l => `> ${l}`).join('\n')
  return `🧮 *CALCULADORA*\n\n${r.show} =\n${cuerpo}\n\n> ${FIRMA}`
}

// ═══════════════════════════════════════════════════════════════
// HTML · calculadora visual (estilo Google, con Fx e historial)
// ═══════════════════════════════════════════════════════════════

function htmlCalculadora(inicial: string): string {
  const ini = JSON.stringify(inicial || '').replace(/</g, '\\u003c')
  return String.raw`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Calculadora</title>
<style>
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
body{margin:0;background:#202124;color:#e8eaed;font-family:Roboto,system-ui,sans-serif}
.app{max-width:440px;margin:0 auto;padding:14px 14px 22px}
.top{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px}.top b{color:#bdc1c6;font-size:15px}
.ib{background:#2d2f33;border:0;color:#e8eaed;width:38px;height:38px;border-radius:50%;font-size:17px}
.sc{position:relative;border:1px solid #5f6368;border-radius:18px;padding:12px 16px 14px;min-height:150px;display:flex;flex-direction:column;justify-content:space-between;text-align:right;background:#25272b}
#ex{min-height:26px;color:#9aa0a6;font-size:17px;word-break:break-all;padding-left:44px}
#rs{font-size:3.2rem;line-height:1.15;word-break:break-all;margin-top:6px}
#rs .ln{font-size:1.45rem;line-height:1.5}#rs .ln:first-child{font-size:1.1rem;color:#9aa0a6}#rs sup{font-size:.55em}
#rs.err{color:#f28b82;font-size:1.1rem!important}#sb{min-height:20px;color:#8ab4f8;font-size:14px}
#bs{position:absolute;left:10px;top:10px;background:0;border:0;color:#9aa0a6;font-size:20px;width:38px;height:38px}
#hs{margin-top:10px;border:1px solid #3c4043;border-radius:14px;max-height:220px;overflow:auto;background:#25272b}#hs[hidden],.pad[hidden]{display:none}
.hi{padding:10px 14px;border-bottom:1px solid #303134;text-align:right}.hi small{display:block;color:#9aa0a6;font-size:13px}.hi b{font-size:18px;font-weight:500}
.pad{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:10px}
.pad button{height:56px;border:0;border-radius:999px;font-size:21px;color:#e8eaed;background:#35363a}.pad button:active{filter:brightness(1.3)}
.pad .o{background:#2b3550;color:#a8c7fa}.pad .ac{background:#2b3550;color:#f28b82}.pad .eq{background:#3b78e7;color:#fff}.pad .f{height:46px;font-size:16px;background:#2d2f33;border-radius:14px}
.seg{display:flex;margin:12px auto 0;width:200px;border:1px solid #5f6368;border-radius:999px;overflow:hidden}
.seg button{flex:1;padding:11px 0;border:0;background:0;color:#e8eaed;font-size:16px}.seg .on{background:#2b3550;color:#a8c7fa}
.ft{text-align:center;color:#6f7378;font-size:12px;margin-top:16px}
</style></head><body><div class="app">
<div class="top"><b>🧮 Calculadora</b><button class="ib" id="hb">🕘</button></div>
<div class="sc"><button id="bs">⌫</button><div id="ex"></div><div><div id="rs">0</div><div id="sb"></div></div></div>
<div id="hs" hidden></div><div class="pad" id="fx" hidden></div><div class="pad" id="bp"></div>
<div class="seg"><button id="t1" class="on">123</button><button id="t2">Fx</button></div>
<div class="ft">ⓘ ${FIRMA}</div></div>
<script>
${MOTOR}
const E=makeEngine(),$=i=>document.getElementById(i),INI=${ini};
let ex='',dn=0,la=null,hi=[];
try{hi=JSON.parse(localStorage.getItem('mpcalc')||'[]')}catch(e){}
const sv=()=>{try{localStorage.setItem('mpcalc',JSON.stringify(hi.slice(0,30)))}catch(e){}};
const es=t=>String(t).replace(/&/g,'&amp;').replace(/</g,'&lt;'),sp=t=>es(t).replace(/\^(-?\d+)/g,'<sup>$1</sup>');
const FK='sin cos tan asin acos atan ln log abs √'.split(' ');
function mk(id,rows,fx){rows.forEach(r=>r.forEach(k=>{const b=document.createElement('button');b.textContent=k;
  b.className=fx?'f':'÷×−+%()'.includes(k)?'o':k==='AC'?'ac':k==='='?'eq':'';b.onclick=()=>pr(k,b);$(id).appendChild(b)}))}
mk('bp',[['(',')','%','AC'],['7','8','9','÷'],['4','5','6','×'],['1','2','3','−'],['0','.','=','+']],0);
mk('fx',[['DEG','sin','cos','tan'],['asin','acos','atan','√'],['ln','log','^','!'],['π','e','ans','abs'],['x','x=','x²','mod']],1);
function pr(k,b){
  if(k==='AC'){ex='';dn=0;return rd()}
  if(k==='=')return go();
  if(k==='DEG'){E.state.deg=!E.state.deg;b.textContent=E.state.deg?'DEG':'RAD';return rd()}
  const t=FK.includes(k)?k+'(':({'x²':'^2','x=':'=',mod:' mod '})[k]||k;
  const o=/^[+\-×÷−^!%]$/.test(t)||t===' mod '||t==='^2';
  if(dn){ex=o?'ans':'';dn=0}
  ex+=t;rd();
}
function go(){if(!ex.trim())return;la=E.calc(ex,true);dn=1;if(la.ok){hi.unshift({e:ex,r:la.result});sv()}rd()}
function rd(){
  const x=$('ex'),r=$('rs'),s=$('sb');r.className='';s.textContent='';
  if(dn&&la){
    if(!la.ok){x.textContent=ex;r.className='err';r.textContent='⚠ '+la.error;return}
    x.textContent=la.show+' =';
    if(la.kind==='num'){r.innerHTML=sp(la.result);r.style.fontSize=Math.max(1.5,3.2-Math.max(0,la.result.length-9)*.1)+'rem';if(la.fraction)s.textContent='Fracción: '+la.fraction}
    else{r.style.fontSize='';r.innerHTML=la.lines.map(l=>'<div class="ln">'+sp(l)+'</div>').join('')}
    return}
  r.style.fontSize=Math.max(1.6,3.2-Math.max(0,ex.length-8)*.11)+'rem';r.textContent=ex||'0';x.textContent='';
  if(ex&&!ex.includes('=')){const p=E.calc(ex,false);if(p.ok&&p.kind==='num')x.textContent='= '+p.result}
}
function back(){if(dn)dn=0;else ex=ex.replace(/(?:[a-z√]+\(| mod |ans|.)$/u,'');rd()}
$('bs').onclick=back;
$('hb').onclick=()=>{const h=$('hs');h.hidden=!h.hidden;if(h.hidden)return;
  h.innerHTML=hi.length?hi.map((x,i)=>'<div class="hi" data-i="'+i+'"><small>'+es(x.e)+'</small><b>'+sp(x.r)+'</b></div>').join(''):'<div class="hi"><small>Sin historial todavía</small></div>';
  h.querySelectorAll('[data-i]').forEach(d=>d.onclick=()=>{ex=hi[+d.dataset.i].e;dn=0;h.hidden=true;rd()})};
$('t1').onclick=()=>{$('fx').hidden=true;$('t1').className='on';$('t2').className=''};
$('t2').onclick=()=>{$('fx').hidden=false;$('t2').className='on';$('t1').className=''};
$('rs').onclick=()=>{if(dn&&la&&la.ok&&la.kind==='num'){try{navigator.clipboard.writeText(la.plain);$('sb').textContent='Copiado ✓'}catch(e){}}};
document.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.key==='Enter'){e.preventDefault();return go()}
  if(e.key==='Backspace')return back();
  if(e.key==='Escape')return pr('AC');
  if(e.key.length!==1||!/[0-9a-zA-Z.,()+\-*\/^!%=]/.test(e.key))return;
  e.preventDefault();pr(({'*':'×','/':'÷','-':'−'})[e.key]||e.key.toLowerCase());
});
if(INI){ex=INI;go()}else rd();
</script></body></html>`
}

// ═══════════════════════════════════════════════════════════════
// ENVÍO · igual que el harem: botón con enlace → HTML embebido → sock.sendHtml
// ═══════════════════════════════════════════════════════════════

async function enviarHtml({ sock, from, msg, html, resumen }: { sock: any; from: string; msg: any; html: string; resumen: string }) {
  const url = Gacha.publicarHtml(html)
  if (url && typeof sock.sendMixedButtons === 'function') {
    try {
      await sock.sendMixedButtons(from, resumen, [{ name: 'cta_url', params: { display_text: 'Abrir calculadora', url, merchant_url: url } }], { footer: FIRMA, quoted: msg })
      return
    } catch (e) {
      console.log('[calc] Falló el botón, se prueba el HTML embebido:', e instanceof Error ? e.message : e)
    }
  }
  const embebido = (Gacha as any).enviarHtmlEmbebido
  if (typeof embebido === 'function' && (await embebido({ sock, from, msg, titulo: '🧮 Calculadora', html, pestana: 'CALCULADORA' }))) return
  await sock.sendHtml(from, html, [], msg, {})
}

// ═══════════════════════════════════════════════════════════════
// COMANDOS · .calc (HTML) y .calctext (texto)
// ═══════════════════════════════════════════════════════════════

export default [
  {
    name: 'calc',
    aliases: ['calculadora'],
    category,
    description: 'Calculadora visual en HTML: operaciones, porcentajes, funciones, factoriales y ecuaciones con x',
    usage: '[operación]',
    async run({ sock, from, msg, text, reply }) {
      const motor = crearMotor()
      let resumen = `🧮 *CALCULADORA*\n> Toca el botón para abrirla.\n> Para solo texto usa *.calctext 58 + 67*`
      if (text) {
        const r = motor.calc(text, true)
        if (!r.ok) return reply(`❌ ${r.error}\n\n${AYUDA}`)
        resumen = textoResultado(r)
      }
      try {
        await enviarHtml({ sock, from, msg, html: htmlCalculadora(text), resumen })
      } catch (e) {
        console.log('[calc] El HTML falló, se responde en texto:', e instanceof Error ? e.message : e)
        await reply(resumen)
      }
    }
  },
  {
    name: 'calctext',
    aliases: ['calctexto', 'calcular'],
    category,
    description: 'Calculadora en texto (sin HTML)',
    usage: '<operación>',
    async run({ text, reply }) {
      if (!text) return reply(`🧮 *CALCULADORA EN TEXTO*\n\nEscribe la operación después del comando.\n\n${AYUDA.replace(/\.calc /g, '.calctext ')}`)
      const r = crearMotor().calc(text, true)
      await reply(r.ok ? textoResultado(r) : `❌ ${r.error}\n\n${AYUDA.replace(/\.calc /g, '.calctext ')}`)
    }
  }
] satisfies Plugin[]
