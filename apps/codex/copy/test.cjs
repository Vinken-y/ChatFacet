'use strict';
// Purely local fixtures. The fake navigator cannot write to the Windows clipboard.
const {JSDOM}=require('jsdom');
const {expression,matchingPage}=require('./loader.cjs');
const assert=require('node:assert/strict');
const katex=require('./vendor/katex.min');
const fs=require('node:fs'),path=require('node:path');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const page='app://-/index.html';
const selector='[data-local-codex-copy]';
const fixture='<!doctype html><body><header><div role="menubar"><button id="application-menu-trigger-help-menu">Help</button></div></header><div data-app-action-timeline-scroll><article data-markdown-text-style="assistant-message"></article></div></body>';
const dom=new JSDOM(fixture,{url:page,runScripts:'outside-only',pretendToBeVisual:true});
const w=dom.window,d=w.document,owner=d.querySelector('article');
const sel=w.getSelection();
const overlay=d.createElement('div');
overlay.className='fixed z-floating-chat-annotation';
overlay.innerHTML='<div class="segmented-VftBTy" role="presentation"><button class="action-L0UDHB">添加到聊天</button><div aria-hidden="true" class="last:hidden"></div></div>';
const native=overlay.querySelector('button');
let layoutReads=0;
native.getClientRects=()=>{layoutReads++;return [{}]};
function formula(value,display=false){
  const el=d.createElement('span');
  el.dataset.mathSource=value;
  el.dataset.mathDisplay=String(display);
  el.innerHTML=katex.renderToString(value,{displayMode:display,throwOnError:false});
  return el.outerHTML;
}
let items=[],plain=[],reject=false;
w.Blob=Blob;
w.ClipboardItem=class {constructor(data){this.data=data}};
w.navigator.clipboard={write:async ([item])=>{if(reject)throw Error('denied');items.push(item.data)},
  writeText:async v=>{plain.push(v)}};
function range(el=owner){
  const r=d.createRange();
  r.selectNodeContents(el);
  return r;
}
async function select(r){
  sel.removeAllRanges();
  sel.addRange(r);
  d.dispatchEvent(new w.Event('selectionchange'));
  await Promise.resolve();
  await new Promise(resolve=>setImmediate(resolve));
}
async function click(){
  const b=d.querySelector(selector);
  assert.ok(b && b.parentElement===native.parentElement);
  b.dispatchEvent(new w.MouseEvent('mousedown',{bubbles:true,cancelable:true}));
  b.click();
  await new Promise(resolve=>setImmediate(resolve));
  return b;
}
async function rich(html,r,save){
  owner.innerHTML=html;
  await select(r ? r() : range());
  assert.equal(d.querySelectorAll(selector).length,1);
  const count=items.length;
  const start=performance.now();
  const button=await click();
  const elapsed=performance.now()-start;
  assert.equal(items.length,count+1,button.title);
  const item=items.at(-1);
  const result={html:await item['text/html'].text(),plain:await item['text/plain'].text(),elapsed};
  if(save && process.env.TESTDIR) fs.writeFileSync(path.join(process.env.TESTDIR,save+'.html'),result.html,{flag:'w'});
  return result;
}
async function run(){
  const good={type:'page',url:page+'#x',id:'AB',webSocketDebuggerUrl:'ws://127.0.0.1:123/devtools/page/AB'};
  assert(matchingPage(good,123));
  assert(!matchingPage({...good,url:'https://example.com'},123));
  assert(!matchingPage(good,124));
  const oldCode=expression().replaceAll('0.2.1','0.1.2');
  assert.equal(w.eval(oldCode),'loaded');
  const prior=w.__localCodexWordCopy;
  assert.equal(w.eval(expression()),'loaded');
  assert.notEqual(prior,w.__localCodexWordCopy);
  assert.equal(w.__localCodexWordCopy.version,'0.2.1');
  assert.equal(w.eval(expression()),'already-loaded');
  assert.equal(w.katex,undefined);
  assert.equal(w.WordMathml,undefined);
  owner.innerHTML='<p>文字</p>';
  await select(range());
  assert(!d.querySelector(selector));
  d.body.append(overlay);
  await Promise.resolve();
  assert.equal(d.querySelectorAll(selector).length,1);
  assert.equal(items.length,0);
  const newBar=overlay.firstChild.cloneNode(false);
  newBar.append(native);
  overlay.firstChild.replaceWith(newBar);
  await Promise.resolve();
  assert.equal(d.querySelectorAll(selector).length,1);
  assert.equal(native.nextElementSibling,d.querySelector(selector));
  const toggle=d.querySelector('[data-chatfacet-toggle]');
  assert.equal(toggle.textContent,'ChatFacet');
  assert.equal(toggle.previousElementSibling.textContent,'Help');
  assert.equal(toggle.getAttribute('aria-pressed'),'true');
  toggle.click();
  assert.equal(toggle.getAttribute('aria-pressed'),'false');
  assert.equal(toggle.previousElementSibling.getAttribute('aria-pressed'),null);
  assert(!d.querySelector(selector));
  await select(range());
  assert(!d.querySelector(selector));
  const header=d.createElement('header');
  header.innerHTML='<div role="menubar"><button id="application-menu-trigger-help-menu">Help</button></div>';
  d.querySelector('header').replaceWith(header);
  await Promise.resolve();
  assert.equal(header.lastChild,toggle);
  assert.equal(toggle.getAttribute('aria-pressed'),'false');
  for(let i=0;i<21;i++) toggle.click();
  await Promise.resolve();
  assert.equal(d.querySelectorAll('[data-chatfacet-toggle]').length,1);
  assert.equal(d.querySelectorAll(selector).length,1);
  d.dispatchEvent(new w.Event('pointerdown'));
  overlay.remove();
  d.dispatchEvent(new w.Event('pointerup'));
  await Promise.resolve();
  d.body.append(overlay);
  await Promise.resolve();
  assert.equal(d.querySelectorAll(selector).length,1);
  assert.equal(layoutReads,0);
  const nativeCopy=new w.Event('copy',{bubbles:true,cancelable:true});
  d.dispatchEvent(nativeCopy);
  assert(!nativeCopy.defaultPrevented);
  const t=await rich('<p>H₂O、Br₃⁻、x⁻¹ 和 SO₄²⁻</p><p>第二段 H2O</p>',null,'text');
  assert.equal(t.plain,'H₂O、Br₃⁻、x⁻¹ 和 SO₄²⁻\n第二段 H2O');
  assert.match(t.html,/SO<sub>4<\/sub><sup>2−<\/sup>/);
  assert.doesNotMatch(t.html,/<math/);
  const frac=formula('\\frac{a}{b}',true);
  const f=await rich(frac,()=>range(owner.querySelector('.katex-html .mathnormal')),'fraction');
  assert.equal(f.plain,'\\frac{a}{b}');
  assert.match(f.html,/<mfrac>/);
  const mix='<p>物种 '+formula('SO_4^{2-}')+' 与 '+formula('\\mathrm{BrCl_2^-}')+'，满足 '+formula('\\frac{a}{b}')+' 后续 '+formula('x^2+y^2')+'。</p>';
  const m=await rich(mix,null,'mixed');
  assert.equal(m.plain,'物种 SO₄²⁻ 与 BrCl₂⁻，满足 \\frac{a}{b} 后续 x^2+y^2。');
  assert.equal(m.html.match(/<math /g)?.length,2);
  assert.equal(m.html.match(/&#32;/g)?.length,1);
  assert.doesNotMatch(m.html,/katex|annotation|data-math/);
  const partial=await rich(mix,()=>{
    const r=range();r.setStart(owner.querySelector('mfrac mi').firstChild,0);return r;
  });
  assert.equal(partial.plain,'\\frac{a}{b} 后续 x^2+y^2。');
  const mat=await rich(formula('\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}',true),null,'matrix');
  assert.match(mat.html,/<mtable/);
  assert.equal(mat.plain,'\\left(\\matrix{1&2\\\\3&4}\\right)');
  const eq=await rich(formula('2H_2+O_2\\rightarrow 2H_2O')+ '，'+formula('\\epsilon=10^{-3}'),null,'reaction');
  assert.equal(eq.html.match(/<math /g)?.length,1);
  assert.match(eq.html,/ε = 10<sup>−3<\/sup>/);
  const chem=await rich(formula('Br_3^-')+'、'+formula('\\mathrm{BTBA}^{+}')+'、'+formula('H_2O')+'、Cl<sup>−</sup>');
  assert.equal(chem.plain,'Br₃⁻、BTBA⁺、H₂O、Cl⁻');
  assert.doesNotMatch(chem.html,/<math /);
  const annotation=await rich(katex.renderToString('x^{-1}'));
  assert.equal(annotation.plain,'x^{-1}');
  assert.match(annotation.html,/<msup>/);
  const html=await rich('<p>测试<a href="javascript:alert(1)" onclick="evil()">链接</a><span aria-hidden="true">隐藏</span><script>evil()</script>H₂O</p>');
  assert.equal(html.plain,'测试链接H₂O');
  assert.doesNotMatch(html.html,/javascript|evil|隐藏/);
  owner.innerHTML='<p>12345</p><p>67890</p>';
  const r=range();
  r.setStart(owner.firstChild.firstChild,2);r.setEnd(owner.lastChild.firstChild,3);
  await select(r);
  await click();
  assert.equal(plain.pop(),'345\n678');
  owner.innerHTML='<h2><b>Title</b></h2><p><em>Example</em> with <a href="#abc">link</a></p>';
  await select(range());
  await click();
  assert.equal(plain.pop(),'Title\nExample with link');
  const reactions=[
    '3\\mathrm{I}^{-}\\rightleftharpoons\\mathrm{I}_3^{-}+2e^{-}',
    '\\mathrm{I}_3^{-}+4\\mathrm{Br}^{-}\\rightleftharpoons2\\mathrm{IBr}_2^{-}+\\mathrm{I}^{-}+2e^{-}',
    '3\\mathrm{Br}^{-}\\rightleftharpoons\\mathrm{Br}_3^{-}+2e^{-}'
  ];
  const decay='D_{\\mathrm{avg}}=\\frac{C_0-C_N}{C_0N}\\times100\\%';
  const sample='<h2><b>Title</b></h2><p><strong>CTPP⁺</strong> and <em>I₃⁻</em> '+
    '<a href="https://example.com"><u>Br₃⁻</u></a> <code>H₂O</code></p>'+
    '<p>Reactions</p><p>'+reactions.map(x=>formula(x,true)).join(' \n ')+
    '</p><p>Decay rate</p><p>'+formula('\\boxed{'+decay+'}',true)+'</p>'+
    '<p>where '+formula('C_0')+' <i>and</i> '+formula('C_N')+' represent capacities.</p>';
  const fix=await rich(sample,null,'screenshot');
  const parsed=new w.DOMParser().parseFromString(fix.html,'text/html');
  assert.equal(fix.plain.split('\n').length,9);
  assert.deepEqual(fix.plain.split('\n').slice(3,6),reactions);
  assert.equal(parsed.body.children.length,9);
  assert.equal(parsed.querySelectorAll('p[align=center]').length,4);
  for (const i of [3,4,5,7]) {
    const line=parsed.body.children[i];
    assert.equal(line.style.textAlign,'center');
    assert.equal(line.querySelectorAll('math').length,1);
  }
  assert.doesNotMatch(fix.html,/<(?:br|div|strong|em|[biu]|a|h\d|code|style|menclose)\b|class=|MsoNormal|href=|&#160;|&nbsp;|\u00a0/);
  assert.doesNotMatch(fix.plain,/\\boxed/);
  assert.match(fix.html,/<mfrac>/);
  assert.match(fix.html,/CTPP<sup>\+<\/sup> and I<sub>3<\/sub><sup>−<\/sup>/);
  assert.match(fix.html,/<\/math><span style="white-space:pre">&#32;and<\/span> /);
  const styles=await rich('<p style="color:red"><b>bold</b><br><br><i>italic</i> A<sup>+</sup> B<sub>2</sub></p>');
  assert.equal(styles.html.split('<body>')[1].split('</body>')[0],'<p>bold</p><p>&#32;</p><p>italic A<sup>+</sup> B<sub>2</sub></p>');
  const boxes=await rich(formula('\\boxed{\\frac{a}{\\boxed{b}}}',true)+'<br>'+formula('\\fbox{abc}',true)+formula('\\fcolorbox{red}{white}{$x$}',true));
  assert.equal(boxes.html.match(/<p align="center"/g).length,3);
  assert.doesNotMatch(boxes.html,/menclose|border:|mathbackground/);
  assert.match(boxes.html,/<mfrac>/);
  const inline=await rich('before '+formula('a=b')+' and '+formula('c=d')+'.');
  assert.equal(inline.plain,'before a=b and c=d.');
  assert.doesNotMatch(inline.html,/<br>/);
  const gaps=await rich('where '+formula('C_0')+'and '+formula('C_N')+' represent the initial and final discharge capacities, respectively, and '+formula('N')+' is the number of cycles.',null,'spacing');
  assert.equal(gaps.plain,'where C_0 and C_N represent the initial and final discharge capacities, respectively, and N is the number of cycles.');
  assert.equal(gaps.html.match(/<\/math><span style="white-space:pre">&#32;/g)?.length,3);
  const roundtrip=new w.DOMParser().parseFromString(gaps.html,'text/html');
  assert.deepEqual([...roundtrip.querySelectorAll('math + span')].map(s=>s.textContent),[' and',' represent',' is']);
  if(process.env.TESTDIR) fs.writeFileSync(path.join(process.env.TESTDIR,'roundtrip.html'),'<!doctype html>'+roundtrip.documentElement.outerHTML);
  const noGap=await rich('若'+formula('x')+'，则'+formula('y')+'成立。'+formula('z')+'.');
  assert.equal(noGap.plain,'若x，则y成立。z.');
  assert.doesNotMatch(noGap.html,/&#160;/);
  const alone=await rich(formula('\\boxed{x^2}',true));
  assert.doesNotMatch(alone.html,/<br>|menclose/);
  assert.match(alone.html,/<p align="center" style="text-align:center"><math/);
  assert.match(alone.html,/<msup>/);
  const species=['\\ce{Br3-}','\\ce{SO4^2-}','Ca(OH)_2','[Fe(CN)_6]^{3-}','(NH_4)_2SO_4',
    '\\ce{CuSO4 * 5H2O}','{}^{13}\\mathrm{C}','\\pu{0.5 A g-1}','\\mathrm{mol}\\,\\mathrm{L}^{-1}','\\mathrm{p}K_a'];
  const labels=await rich(species.map(x=>formula(x)).join('，'),null,'species');
  console.log(labels.plain);
  assert.equal(labels.plain,'Br₃⁻，SO₄²⁻，Ca(OH)₂，[Fe(CN)₆]³⁻，(NH₄)₂SO₄，CuSO₄·5H₂O，¹³C，0.5 A g⁻¹，mol L⁻¹，pK_{a}');
  assert.doesNotMatch(labels.html,/<math/);
  const chemical=await rich(formula('\\ce{3Br- <=> Br3- + 2e-}',true)+formula('\\ce{2H2 + O2 -> 2H2O}',true),null,'chemical');
  assert.match(chemical.html,/⇌/);
  assert.match(chemical.html,/→/);
  assert.doesNotMatch(chemical.html,/mphantom|>X</);
  assert.match(chemical.html,/<msubsup>/);
  const complex=await rich(['\\begin{aligned}x&=a+b\\\\y&=c+d\\end{aligned}',
    '\\begin{cases}x^2 & x\\geq 0\\\\-x & x<0\\end{cases}',
    '\\sqrt{\\frac{1+\\alpha^2}{\\sum_{j=1}^{n}x_j}}',
    '\\int_0^{\\infty}e^{-x}\\,dx=1'].map(x=>formula(x,true)).join(''),null,'complex');
  assert.equal(complex.html.match(/<math /g).length,4);
  assert.equal(complex.html.match(/<mtable/g).length,2);
  assert.match(complex.html,/<msqrt>/);
  const variables=await rich(['x^{-1}','C_0','C_N','N','\\Delta G=-RT\\ln K','\\epsilon=x^2','\\frac{1}{2}'].map(x=>formula(x)).join('，'));
  assert.equal(variables.html.match(/<math /g).length,7);
  const nativeMath=await rich('<math onclick="bad()"><mfrac><mi>a</mi><msup><mi>b</mi><mn>2</mn></msup></mfrac></math>',null,'native');
  assert.match(nativeMath.html,/<mfrac>/);
  assert.equal(nativeMath.plain,'(a)/(b^{2})');
  assert.doesNotMatch(nativeMath.html,/onclick/);
  const variants=await rich('<span data-equation="a+b">a+b</span>，<span data-formula="y=x^2">x</span>，<mjx-container display="true"><math><semantics><mi>x</mi><annotation encoding="application/x-tex">x+y</annotation></semantics></math></mjx-container>');
  assert.equal(variants.html.match(/<math /g).length,3);
  const percent=await rich(formula('x=50%+y'));
  assert.match(percent.html,/<mi>y<\/mi>/);
  const unicode=await rich('SO<sub>₄</sub><sup>²⁻</sup>');
  assert.equal(unicode.plain,'SO₄²⁻');
  owner.innerHTML='H2O, C0, Fe3+, ABC, $50, file_v2, 10^4';
  await select(range());await click();
  assert.equal(plain.pop(),owner.textContent);
  const count=items.length;
  owner.innerHTML=formula('\\badMacro{x}');
  await select(range());
  assert.equal((await click()).textContent,'改复制 LaTeX');
  assert.equal(items.length,count);
  assert.equal(plain.length,0);
  await click();
  assert.deepEqual(plain,['\\badMacro{x}']);
  owner.innerHTML='<math><mfrac><mi>x</mi></mfrac></math>';
  await select(range());
  assert.equal((await click()).textContent,'无法复制');
  assert.equal(items.length,count);
  reject=true;
  owner.innerHTML=mix;
  await select(range());
  assert.equal((await click()).textContent,'改复制纯文本');
  assert.equal(plain.length,1);
  await click();
  assert.equal(plain[1],m.plain);
  reject=false;
  owner.innerHTML='<pre>code</pre><div contenteditable="true">编辑</div>';
  for(const node of owner.children){await select(range(node));assert(!d.querySelector(selector))}
  owner.innerHTML='<p>会变化</p>';
  await select(range(owner.firstChild));
  owner.firstChild.textContent='已变化';
  await wait(5);
  assert(!d.querySelector(selector));
  assert.equal(items.length,count);
  for(const [name,input] of [['10k with scripts','普通文字测试'.repeat(1700)+'H₂O'],['20 formulas',mix.repeat(5)],['100 formulas',mix.repeat(25)]]){
    const result=await rich(input);
    console.log(name,Math.round(result.elapsed)+'ms',result.html.length+' chars');
  }
  const distinct=Array.from({length:100},(_,i)=>formula('x_{'+i+'}^2+1')).join('，');
  const unique=await rich(distinct);
  assert.equal(unique.html.match(/<math /g).length,100);
  console.log('100 distinct equations',Math.round(unique.elapsed)+'ms');
  assert.equal(w.eval(expression(true)),'removed');
  assert(!d.querySelector('[data-chatfacet-toggle]'));
  assert(!d.querySelector(selector));
  assert.equal(overlay.querySelectorAll('button').length,1);
  assert.equal(native.textContent,'添加到聊天');
  await select(range());
  assert(!d.querySelector(selector));
  console.log('PASS');
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>w.close());
