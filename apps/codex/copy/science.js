// Rebuild a narrow presentation MathML subset. Never insert raw page HTML.
function readNativeMath(root) {
  const ns='http://www.w3.org/1998/Math/MathML';
  let left=4096;
  function fail(){throw Error('此 MathML 结构暂不支持，未写入剪贴板')}
  function visit(el,depth) {
    if(!el || el.namespaceURI!==ns || depth>64 || --left<0) fail();
    const tag=el.localName;
    const node=document.createElementNS(ns,tag);
    if (/^(mi|mn|mo|mtext)$/.test(tag)) {
      if(el.childElementCount || el.textContent.length>4096) fail();
      node.textContent=el.textContent;
      if(el.getAttribute('mathvariant')==='normal') node.setAttribute('mathvariant','normal');
      return {node,value:el.textContent};
    }
    if (tag==='semantics') return visit(el.firstElementChild,depth+1);
    if (tag==='menclose' && el.getAttribute('notation')==='box') {
      if(el.childElementCount!==1) fail();
      return visit(el.firstElementChild,depth+1);
    }
    if (!/^(math|mrow|mfrac|msqrt|mroot|msub|msup|msubsup|mtable|mtr|mtd)$/.test(tag) ||
        !el.childElementCount || Array.from(el.childNodes).some(n=>n.nodeType===3 && n.data.trim())) fail();
    if (tag==='mfrac' && (el.hasAttribute('linethickness') || el.hasAttribute('bevelled'))) fail();
    const kids=Array.from(el.children,k=>visit(k,depth+1));
    if ((/^(mfrac|mroot|msup|msub)$/.test(tag)&&kids.length!==2) || (tag==='msubsup' && kids.length!==3)) fail();
    for(const k of kids) node.append(k.node);
    const seq=kids.map(k=>k.value);
    const [a,b,c]=seq;
    let value=seq.join('');
    if(tag==='msqrt') value='sqrt('+value+')';
    if(tag==='mroot') value='root('+b+', '+a+')';
    if(tag==='mfrac') value='('+a+')/('+b+')';
    if(tag==='msub'||tag==='msubsup') value=a+'_{'+b+'}'+(c===undefined?'':'^{'+c+'}');
    if(tag==='msup') value=a+'^{'+b+'}';
    if(tag==='mtable') value='['+seq.join('; ')+']';
    if(tag==='mtr') value=seq.join(', ');
    return {node,value};
  }
  const {value,node}=visit(root,0);
  if (!value.trim()) fail();
  return {value,html:new XMLSerializer().serializeToString(node)};
}

// These shortcuts apply only to structured formula sources, never free prose.
function scientificLabel(source,text) {
  if (source.length>=512) return null;
  const ce=source.match(/^\\ce\s*\{([^{}]*(?:\{\d*[+\-−]\}[^{}]*)?)\}$/);
  if (ce) {
    // Keep the plain, unambiguous species as editable Word text. A reaction,
    // bond, oxidation-state syntax or unsupported group goes to mhchem.
    const chunks=ce[1].trim().split(/\s*[*·]\s*/);
    const labels=[];
    for (const [index,part] of chunks.entries()) {
      const hit=part.match(/^(\d*)\s*([A-Z[(][A-Za-z\d()[\]]*)(?:\^(?:\{(\d*[+\-−])\}|(\d*[+\-−]))|([+\-−]))?$/);
      if (!hit || (!index && hit[1]) || /[()[\]]0/.test(hit[2])) return null;
      const charge=hit[3]||hit[4]||hit[5]||'';
      const body=hit[2].replace(/\d+/g,'_{$&}')+(charge?'^{'+charge+'}':'');
      const label=text.parseGeminiTextLatex('\\mathrm{'+body+'}') ||
        (!/[()[\]]/.test(body) && text.parseScientificLabelLatex(body));
      if (!label) return null;
      labels.push(hit[1]+label.html);
    }
    return {html:labels.join('·')};
  }

  // Only accept explicit units. A free variable or general expression must
  // stay editable as an equation, even when it resembles a unit or element.
  const pu=source.match(/^\\pu\s*\{([^{}]+)\}$/);
  const upright=/\\(?:mathrm|text)\s*\{/.test(source);
  if (pu || upright) {
    const unitText=(pu ? pu[1] : source)
      .replace(/\\(?:mathrm|text)\s*\{([^{}]+)\}/g,'$1')
      .replace(/\\(?:[,;: ]|quad\b)/g,' ').replace(/\\mu\b/g,'μ')
      .replace(/\\cdot\b/g,'·').trim();
    const match=unitText.match(/^([+\-−]?(?:\d+(?:\.\d+)?|\.\d+)\s*)?(.+)$/);
    if(match) {
      const pieces=match[2].split(/(\s*[/·]\s*|\s+)/);
      const runs=[];
      let valid=true;
      for (let i=0;i<pieces.length;i++) {
        if (i%2) {runs.push(pieces[i]);continue}
        const part=pieces[i].match(/^([a-zA-ZΩμµ°]+)(?:\^(?:\{([+−-]?\d+)\}|([+−-]?\d+))|([+−-]\d+))?$/);
        if (!part || (part[4]&&!pu) ||
            !/^(?:[kMcmnμµu]?(?:mol|g|L|m|s|Hz|Pa|J|V|W|A|F|Ω|Ah|Wh)|°C|K|h|min|cycles?)$/.test(part[1])) {
          valid=false;break;
        }
        const n=part[2]||part[3]||part[4];
        runs.push(part[1]+(n?'<sup>'+n.replace('-','−')+'</sup>':''));
      }
      // A single upright element like O_2 must not be mistaken for a unit.
      if(valid && (pu || pieces.length>1 || match[1] || /[−-]\d/.test(unitText))) {
        return {html:(match[1]||'')+runs.join('')};
      }
    }
  }
  if (/\\(?:ce|pu)\b/.test(source)) return null;
  const base=text.parseWordTextLatex(source);
  if(base) return base;
  if (upright || /^(?:\{\})?\^\{[\d,–-]+\}$/.test(source)) {
    const extended=text.parseGeminiTextLatex(source);
    if(extended) return extended;
  }
  // Parenthesized groups and bracketed complexes with counts or charges.
  // The existing parser checks matching brackets and chemical symbols.
  if (/[\[(]/.test(source) && /_\{?\d|[+−-]\}?$/.test(source) &&
      /^[A-Za-z0-9()[\]{}_^+\-−]+$/.test(source)) {
    return text.parseGeminiTextLatex('\\mathrm{'+source+'}');
  }
  return null;
}

// KaTeX's mhchem uses an invisible X as the base of detached scripts.
// Attach the script to the preceding base so Word cannot display a stray X.
function normalizeChemicalMath(doc) {
  // Word expands mhchem's thin coefficient gap to a full nonbreaking space.
  // Keep the coefficient attached to its species without disturbing units.
  for(const gap of doc.querySelectorAll('mn + mspace[width="0.1667em"]')) {
    if (/^(mi|mrow|msub|msup|msubsup)$/.test(gap.nextElementSibling?.localName)) gap.remove();
  }
  for (const script of doc.querySelectorAll('msub,msup')) {
    const prev=script.previousElementSibling;
    const base=script.firstElementChild;
    if(!prev || base?.localName!=='mpadded' || base.getAttribute('width')!=='0px' ||
       base.firstElementChild?.localName!=='mphantom' || base.textContent!=='X') continue;
    const arg=script.lastElementChild;
    if (arg.localName==='mpadded' && arg.getAttribute('height')==='0px' && arg.childElementCount===1)
      arg.replaceWith(arg.firstElementChild);
    if(script.localName==='msup' && prev.localName==='msub'){
      const pair=doc.createElementNS(script.namespaceURI,'msubsup');
      pair.append(...Array.from(prev.children),script.lastElementChild);
      prev.remove();
      script.replaceWith(pair);
    } else if (['mi','mn','mrow','mo'].includes(prev.localName)) base.replaceWith(prev);
  }
  for (const over of doc.querySelectorAll('mover')) {
    const base=over.firstElementChild;
    if(base?.localName==='mo' && /^[→←⇌↔⇄]$/.test(base.textContent) &&
       !over.lastElementChild.textContent.trim()) over.replaceWith(base);
  }
}
