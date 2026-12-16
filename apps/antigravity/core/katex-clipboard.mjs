const MATH = "http://www.w3.org/1998/Math/MathML";
const BASE = "span.katex-base, span.base";
const ATOM = ".mord, .mop, .mrel, .mbin, .mopen, .mclose, .mpunct, .minner";
const SPACE = ".mspace, .strut, .katex-strut";

function node(document, name, ...children) {
  const element = document.createElementNS(MATH, name);
  element.append(...children);
  return element;
}

function readScript(layout, document) {
  const list = layout.querySelector(":scope > .vlist-t > .vlist-r > .vlist");
  const items = list ? Array.from(list.children) : [];
  if (items.length < 1 || items.length > 2) return null;
  const scripts = {};
  for (const item of items) {
    const [strut, content] = item.children;
    if (item.children.length !== 2 || !strut.classList.contains("pstrut")) return null;
    const top = item.style.top;
    const height = strut.style.height;
    if (!/^-\d+(?:\.\d+)?em$/.test(top) || !/^\d+(?:\.\d+)?em$/.test(height)) return null;
    // KaTeX positions each script relative to the base using the shared strut.
    const offset = Number.parseFloat(top) + Number.parseFloat(height);
    if (Math.abs(offset) < 0.025) return null;
    const kind = offset > 0 ? "sub" : "sup";
    const converted = readAtom(content, document);
    if (!converted || scripts[kind]) return null;
    scripts[kind] = converted;
  }
  return scripts;
}

function readAtom(element, document) {
  if (!element.matches(ATOM) && !element.matches(".sizing, .katex-sizing")) return null;
  const children = Array.from(element.children);
  if (children.length === 0) {
    const text = element.textContent.replace(/[\u200b-\u200d\u2060]/g, "").trim();
    if (!text) return null;
    if (element.matches(".mrel, .mbin, .mopen, .mclose, .mpunct, .mop") || !/[\p{L}\p{N}]/u.test(text))
      return node(document, "mo", text);
    if (/^\d+(?:\.\d+)?$/u.test(text)) return node(document, "mn", text);
    if (!/^[\p{L}\p{M}]+$/u.test(text)) return null;
    const identifier = node(document, "mi", text);
    if (element.matches(".mathrm, .mainrm")) identifier.setAttribute("mathvariant", "normal");
    return identifier;
  }

  if (Array.from(element.childNodes).some(child => child.nodeType === 3 && child.data.trim())) return null;
  const layout = children.find(child => child.matches(".msupsub"));
  const base = children.filter(child => child !== layout).map(child => readAtom(child, document));
  if (base.length === 0 || base.some(part => !part)) return null;
  const expression = base.length === 1 ? base[0] : node(document, "mrow", ...base);
  if (!layout) return expression;
  if (layout !== children[children.length - 1] || children.filter(child => child.matches(".msupsub")).length !== 1)
    return null;
  const scripts = readScript(layout, document);
  if (!scripts) return null;
  if (scripts.sub && scripts.sup) return node(document, "msubsup", expression, scripts.sub, scripts.sup);
  return scripts.sub
    ? node(document, "msub", expression, scripts.sub)
    : node(document, "msup", expression, scripts.sup);
}

// A formula-only Chromium selection can contain the visual KaTeX rows without its hidden MathML.
// Read only unambiguous tokens and script positions. Fractions, roots and other layouts need source.
export function readClipboardVisualFormula(body) {
  const rows = Array.from(body.children);
  if (rows.length === 0 || !rows.every(row => row.matches(BASE))) return null;
  if (Array.from(body.childNodes).some(child => child.nodeType === 3 && child.data.trim())) return null;
  const document = body.ownerDocument;
  const atoms = rows.flatMap(row => Array.from(row.children).filter(child => !child.matches(SPACE)));
  if (atoms.length === 0 || atoms.length > 200) return null;
  const expression = atoms.map(atom => readAtom(atom, document));
  const plainText = rows.map(row => row.textContent).join("").replace(/[\u200b-\u200d\u2060]/g, "").trim();
  if (expression.some(part => !part)) return { plainText, mathml: null };
  const math = node(document, "math", node(document, "mrow", ...expression));
  math.setAttribute("xmlns", MATH);
  math.setAttribute("display", "block");
  return { plainText, mathml: math.outerHTML };
}
