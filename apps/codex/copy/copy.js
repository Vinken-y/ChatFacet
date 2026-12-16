// Only the user-selected answer fragment enters this module.
function createConverter({WordLatexNormalizer: tex, WordMathml: math, WordTextClipboard: text, getKatex}) {
  const selectors = ['[data-math-source]', '[data-latex]', '[data-tex]', '[data-math]', '[data-formula]', '[data-equation]',
                     '.katex-display', '.katex', 'mjx-container', 'math'];
  const selector = selectors.join(',');
  const skip = 'button, svg, [role=button], [aria-hidden=true], [hidden], .sr-only, [inert], script, style';
  const block = /^(P|DIV|H[1-6]|LI|TR|BLOCKQUOTE|PRE)$/;
  function root(node) {
    const el = node?.nodeType === 1 ? node : node?.parentElement;
    // The Codex source span encloses both the visual tree and accessible MathML.
    for (const s of selectors) {
      const result = el?.closest(s);
      if (result) return result;
    }
  }
  function source(el) {
    const raw = ['data-math-source','data-latex','data-tex','data-math','data-formula','data-equation']
      .map(key => el.getAttribute(key)).find(v => v?.trim()) ||
      el.querySelector('annotation[encoding="application/x-tex"],annotation[encoding="application/x-latex"],script[type^="math/tex"]')?.textContent ||
      (el.matches('math') ? el : el.querySelector('math'))?.getAttribute('alttext');
    // Do not let unescaped percentages silently truncate the end of a
    // single-line source. Multiline TeX still has actual line comments.
    if(raw && !/[\r\n]/.test(raw) && /(^|[^\\])%/.test(raw))
      return tex.normalizeLatexSource(raw.replace(/(^|[^\\])%/g,'$1\\%'));
    return tex.normalizeLatexSource(raw);
  }
  // Copy only the intersecting branches. A rendered fraction may have dozens
  // of descendants. Preserve one source span and skip all of its render trees.
  function snapshot(range) {
    const fragment = document.createDocumentFragment();
    const common = range.commonAncestorContainer;
    const start = range.startContainer, end = range.endContainer;
    const blocked = 'input,textarea,select,[contenteditable]:not([contenteditable=false]),pre,[data-markdown-copy="code-block"]';
    function visit(node, parent, inside) {
      if (!inside && !range.intersectsNode(node)) return;
      if (node.nodeType === 3) {
        const a = node === start ? range.startOffset : 0;
        const b = node === end ? range.endOffset : node.length;
        if (a < b) parent.append(document.createTextNode(node.substringData(a,b-a)));
        return;
      }
      if (node.nodeType !== 1) return;
      if (node.matches(blocked)) throw Error('请避开代码块或控件');
      if (node.matches(selector)) {
        const marker = document.createElement('span');
        const latex=source(node);
        marker.setAttribute('data-math-source',latex);
        if (!latex) {
          const native=node.matches('math') ? node : node.querySelector('math');
          if(native) marker.nativeMath=readNativeMath(native);
        }
        if (/^(true|block|1)$/.test(node.getAttribute('data-math-display')) ||
            node.getAttribute('data-display') === 'block' ||
            node.matches('.katex-display,math[display=block],mjx-container[display=true]') ||
            node.querySelector('.katex-display,math[display=block]')) {
          marker.setAttribute('data-math-display','true');
        }
        parent.append(marker);
        return;
      }
      if (node.matches(skip)) return;
      const tag = node.localName;
      // Drop web styling, link targets and formatting tags at the boundary.
      const safe = /^(p|br|div|li|tr|th|td|sub|sup|blockquote|h[1-6])$/.test(tag);
      const copy = safe ? document.createElement(tag) : parent;
      if (safe) parent.append(copy);
      const whole = inside || (!node.contains(start) && !node.contains(end));
      for (let child=node.firstChild; child; child=child.nextSibling) visit(child,copy,whole);
    }
    const script = (common.nodeType === 1 ? common : common.parentElement)?.closest('sup,sub');
    if (script) visit(script,fragment,false);
    else if (common.nodeType === 3) visit(common,fragment,false);
    else {
      let child = common === start ? common.childNodes[range.startOffset] : common.firstChild;
      const stop = common === end ? common.childNodes[range.endOffset] : null;
      for (;child && child!==stop;child=child.nextSibling) visit(child,fragment,false);
    }
    return fragment;
  }
  function scripts(value, sup) {
    const chars = '0123456789+−=()';
    const mapped = sup ? '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾' : '₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎';
    return /^[0-9+−=()\-]+$/.test(value)
      ? [...value.replace(/-/g, '−')].map(c => mapped[chars.indexOf(c)]).join('')
      : (sup ? '^' : '_') + '{' + value + '}';
  }
  function escape(value) {
    return value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }
  function scriptHtml(value, forced) {
    const pieces = text.splitUnicodeScripts(value);
    if (forced) return '<'+forced+'>'+escape(pieces.map(t=>t.text).join(''))+'</'+forced+'>';
    return pieces.map(({mode,text:s})=>mode ? '<'+mode+'>'+escape(s)+'</'+mode+'>' : escape(s)).join('');
  }
  function cleanMath(latex) {
    const markup = math.latexToMathml(latex,getKatex(latex));
    const chem=/\\ce\b/.test(latex);
    if (!chem && !/menclose|mathbackground|mathcolor|style=|mathsize|mathvariant="bold/.test(markup)) return markup;
    // Keep fraction, matrix, script and grouping semantics. Strip decorative
    // enclosures only; e.g. a cancellation stroke is part of the equation.
    const doc = new DOMParser().parseFromString(markup,'application/xml');
    if (doc.querySelector('parsererror')) throw Error('无效的 MathML');
    if (chem) normalizeChemicalMath(doc);
    for (const el of doc.querySelectorAll('menclose,mpadded,[mathbackground],[mathcolor],[style],[mathsize],[mathvariant]')) {
      const box = el.localName==='menclose' && /^(box|roundedbox)$/.test(el.getAttribute('notation'));
      const pad = el.localName==='mpadded' && (el.hasAttribute('mathbackground') || /border/.test(el.getAttribute('style')));
      if (box || pad) {
        const group=doc.createElementNS(el.namespaceURI,'mrow');
        while (el.firstChild) group.append(el.firstChild);
        el.replaceWith(group);
      } else {
        for (const key of ['mathcolor','mathbackground','mathsize','style']) el.removeAttribute(key);
        if (/^bold(-italic)?$/.test(el.getAttribute('mathvariant'))) el.removeAttribute('mathvariant');
      }
    }
    return new XMLSerializer().serializeToString(doc.documentElement);
  }
  function prepare(fragment) {
    // Use paragraph boundaries so each display can have independent alignment.
    const parts=[];
    let pending=0, explicitBreaks=0, space=false;
    function boundary(explicit=false) {
      if (explicit) explicitBreaks++;
      if (parts.length) pending=Math.max(1,explicitBreaks);
      space=false;
    }
    function emit(part) {
      if (pending) {
        const breaks=Math.max(1,pending);
        parts.push({value:'\n'.repeat(breaks),breaks});
      } else if (parts.length) {
        const prev=parts[parts.length-1];
        // Word may discard a normal space immediately after </math>. Keep
        // one visible separator across inline wrappers and detached text nodes.
        const needGap = prev.equation && /^[A-Za-z]{2}/.test(part.value) &&
          !/^(?:th|st|nd|rd)\b/.test(part.value);
        if (space || needGap) {
          if (prev.equation && part.html) {
            // Keep a real U+0020 WITH the following word, never a standalone
            // whitespace-only span. The pre scope ends at the word boundary.
            const word=part.html.match(/^[A-Za-z0-9]+/)?.[0] || '';
            part.html='<span style="white-space:pre">&#32;'+word+'</span>'+part.html.slice(word.length);
            part.value=' '+part.value;
          } else {
            parts.push({value:' ',html:prev.equation?'<span style="white-space:pre">&#32;</span>':' '});
          }
        }
      }
      pending=explicitBreaks=0;
      space=false;
      parts.push(part);
    }
    function emitText(raw,mode) {
      const value=raw.replace(/[\t\n\r\f \u00a0]+/g,' ');
      if (value.startsWith(' ')) space=true;
      const core=value.replace(/^ | $/g,'');
      if (!core) return;
      const rawScript=mode && text.splitUnicodeScripts(core).map(t=>t.text).join('');
      emit({value:mode?scripts(rawScript,mode==='sup'):core,html:scriptHtml(core,mode)});
      space=value.endsWith(' ');
    }
    function formula(el) {
      const input=el.getAttribute('data-math-source');
      if (!input && !el.nativeMath) throw Error('公式缺少可用源码，请缩小选区');
      if (input.length>math.RENDER_LIMITS.maxLatexLength) throw Error('公式过长');
      const display=el.hasAttribute('data-math-display');
      if (display) boundary();
      const first=parts.length;
      // Retain braces to avoid changing operator precedence or script grouping.
      const latex=input.replace(/\\boxed\s*(?=\{)/g,'');
      const label=scientificLabel(latex,text);
      if (el.nativeMath) {
        emit({...el.nativeMath,equation:!display,native:true});
      } else if (label) {
        const tmp=document.createElement('template');
        tmp.innerHTML=label.html;
        for (const child of tmp.content.childNodes) walk(child);
      } else {
        const word=tex.convertLatexForWord(latex);
        emit({value:word.compatible?word.latex:latex,latex,equation:!display});
      }
      if (display) {
        for (let i=first;i<parts.length;i++) if (!parts[i].breaks) parts[i].display=true;
        boundary();
      }
    }
    function walk(node,mode) {
      if (node.nodeType===3) return emitText(node.data,mode);
      if (node.tagName==='BR') return boundary(true);
      if (node.hasAttribute?.('data-math-source')) return formula(node);
      if (node.tagName==='SUP'||node.tagName==='SUB') mode=node.localName;
      const separated=block.test(node.tagName);
      if (separated) boundary();
      for (const child of node.childNodes) walk(child,mode);
      if (separated) boundary();
      if (/^(TD|TH)$/.test(node.tagName)) space=true;
    }
    walk(fragment);
    if (!parts.length) throw Error('没有可复制的内容');
    const plainText=parts.map(p=>p.value).join('');
    function rich() {
      const rendered=new Map();
      const paragraphs=[];
      let row='', centered=false;
      function flush() {
        const start=centered ? '<p align="center" style="text-align:center">' : '<p>';
        paragraphs.push(start+(row || '&#32;')+'</p>');
        row='';
        centered=false;
      }
      for (const p of parts) {
        if (p.breaks) {
          for (let i=0;i<p.breaks;i++) flush();
          continue;
        }
        if (p.display) centered=true;
        if (p.latex) {
          if (!rendered.has(p.latex)) rendered.set(p.latex,cleanMath(p.latex));
          row+=rendered.get(p.latex);
        } else row+=p.html;
      }
      // A partial inline selection must not terminate the target paragraph.
      if (paragraphs.length || centered) flush();
      const body=paragraphs.length ? paragraphs.join('') : row;
      return '<!doctype html><html><head><meta charset="utf-8"></head><body>'+body+'</body></html>';
    }
    const textOnly=parts.every(p=>!p.native && !p.latex && !p.display && !/<(sup|sub)>/.test(p.html));
    return {plainText,textOnly,latex:parts.length===1 ? parts[0].latex : null,rich};
  }
  function expand(range) {
    const r = range.cloneRange();
    const a = root(r.startContainer), b = root(r.endContainer);
    if (a) r.setStartBefore(a);
    if (b) r.setEndAfter(b);
    return r;
  }
  return {prepare, expand, snapshot};
}
