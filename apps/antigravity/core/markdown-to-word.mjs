import { readClipboardVisualFormula } from "./katex-clipboard.mjs";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { JSDOM } from "jsdom";
import { parseEnhancedWordTextLatex } from "./scientific-text.mjs";

const require = createRequire(import.meta.url);
const WordLatexNormalizer = require("./latex-normalizer.cjs");
const WordMathml = require("./word-mathml.cjs");
const WordTextClipboard = require("./word-text.cjs");
const katex = require("./katex.min.cjs");

const dom = new JSDOM();
const WORD_OPTIONS = { matchWordFormatting: true, removeBoldFormatting: true };
const WORD_SPACE = '<span style="mso-spacerun:yes;white-space:pre">&#160;</span>';
const MATH_NAMESPACE = "http://www.w3.org/1998/Math/MathML";
const BLOCK_TAGS = new Set(["address", "article", "blockquote", "div", "h1", "h2", "h3", "h4",
  "h5", "h6", "li", "ol", "p", "pre", "section", "table", "tr", "ul"]);
const MATH_ELEMENTS = new Set(["math", "mrow", "mi", "mn", "mo", "mtext", "mspace",
  "ms", "mfrac", "msqrt", "mroot", "mfenced", "mstyle", "merror", "mpadded", "mphantom",
  "menclose", "msub", "msup", "msubsup", "munder", "mover", "munderover", "mmultiscripts",
  "mprescripts", "none", "mtable", "mtr", "mtd", "mlabeledtr"]);
const MATH_ATTRIBUTES = new Set(["mathvariant", "displaystyle", "scriptlevel", "stretchy",
  "fence", "form", "accent", "accentunder", "movablelimits", "symmetric", "largeop",
  "open", "close", "separators", "bevelled", "linethickness", "width", "height", "depth",
  "rowalign", "columnalign", "rowspacing", "columnspacing", "rowspan", "columnspan",
  "notation", "minsize", "maxsize", "lspace", "rspace"]);

function parseHtml(html) {
  const document = dom.window.document.implementation.createHTMLDocument("");
  document.body.innerHTML = html;
  return document;
}

function plainTextOf(node, insideCode = false) {
  if (node.nodeType === 3) {
    return insideCode ? node.data : node.data.replace(/[\t\r\n\f ]+/g, " ");
  }
  if (node.nodeType !== 1) return "";
  const tag = node.localName;
  if (tag === "style" || tag === "script" || tag === "head") return "";
  if (tag === "br") return "\n";
  const text = Array.from(node.childNodes, child => plainTextOf(child, insideCode || tag === "pre")).join("");
  if (tag === "td" || tag === "th") return text + "\t";
  return BLOCK_TAGS.has(tag) ? text + "\n" : text;
}

function adjacentText(element, before) {
  const sibling = before ? "previousSibling" : "nextSibling";
  const child = before ? "lastChild" : "firstChild";
  for (let cursor = element; cursor.parentElement; cursor = cursor.parentElement) {
    let candidate = cursor[sibling];
    while (candidate && candidate.nodeType === 8) candidate = candidate[sibling];
    if (!candidate) {
      if (BLOCK_TAGS.has(cursor.parentElement.localName)) return null;
      continue;
    }
    while (candidate?.nodeType === 1) {
      if (BLOCK_TAGS.has(candidate.localName) || candidate.matches("math, .katex, br")) return null;
      candidate = candidate[child];
    }
    return candidate?.nodeType === 3 ? candidate : null;
  }
  return null;
}

function takeBoundarySpace(element, before) {
  const node = adjacentText(element, before);
  if (!node) return false;
  const space = before ? /[\t\r\n\f \u00a0]+$/ : /^[\t\r\n\f \u00a0]+/;
  if (!space.test(node.data)) return false;
  node.data = node.data.replace(space, "");
  return true;
}

function sanitizePresentationMath(source, document) {
  function copyMath(node, parent) {
    if (node.nodeType === 3) {
      parent.append(node.data.replace(/[\u2061-\u2064]/g, ""));
      return;
    }
    if (node.namespaceURI !== MATH_NAMESPACE) return;
    if (node.localName === "semantics") {
      if (node.firstElementChild) copyMath(node.firstElementChild, parent);
      return;
    }
    if (!MATH_ELEMENTS.has(node.localName)) return;
    const element = document.createElementNS(MATH_NAMESPACE, node.localName);
    for (const { name, value } of node.attributes) {
      if (MATH_ATTRIBUTES.has(name) && !(name === "stretchy" && value === "false")) {
        element.setAttribute(name, value);
      }
    }
    for (const child of node.childNodes) copyMath(child, element);
    if (element.localName === "mo" && !element.textContent.trim()) return;
    if (!parent.firstChild && element.localName === "math") element.setAttribute("xmlns", MATH_NAMESPACE);
    parent.append(element);
  }
  const wrapper = document.createElement("div");
  copyMath(source, wrapper);
  const math = wrapper.firstElementChild;
  return math?.textContent.trim() ? math.outerHTML : "";
}

function insertEquation(element, equation, plain, display, context) {
  const { document, prefix, equations } = context;
  const token = prefix + equations.length + "__";
  const before = !display && takeBoundarySpace(element, true);
  const after = !display && takeBoundarySpace(element, false);
  equations.push({
    token,
    html: (before ? WORD_SPACE : "") + equation + (after ? WORD_SPACE : ""),
    plain: (before ? " " : "") + plain + (after ? " " : "")
  });
  const placeholder = document.createTextNode(token);
  if (display) {
    const paragraph = document.createElement("p");
    paragraph.append(placeholder);
    element.replaceWith(paragraph);
  } else {
    element.replaceWith(placeholder);
  }
}

function convertFormula(element, source, display, context, sourceMath) {
  const { document } = context;
  const latex = WordLatexNormalizer.normalizeLatexSource(source);
  if (latex && !display) {
    const scientific = parseEnhancedWordTextLatex(latex, WordTextClipboard);
    if (scientific?.html) {
      const wrapper = document.createElement("template");
      wrapper.innerHTML = scientific.html;
      element.replaceWith(wrapper.content);
      return;
    }
  }

  const linear = latex ? WordLatexNormalizer.convertLatexForWord(latex).latex : "";
  let equation = "";
  if (latex) {
    try { equation = WordMathml.latexToMathml(latex, katex); }
    catch { /* The structured source or original text is available as a fallback. */ }
  }
  if (!equation && sourceMath) equation = sanitizePresentationMath(sourceMath, document);
  if (equation) {
    insertEquation(element, equation, linear || sourceMath.textContent, display, context);
    return;
  }
  context.unconvertedFormulaCount++;
  if (latex) element.replaceWith(document.createTextNode(latex));
}

function makeContext(document) {
  return { document, prefix: "__CHATFACET_" + randomUUID() + "_", equations: [], unconvertedFormulaCount: 0 };
}

function makePayload(context, options, formulaCount) {
  const { document, equations } = context;
  const fragment = document.createDocumentFragment();
  fragment.append(...document.body.childNodes);
  let html = WordTextClipboard.buildWordHtml(fragment, document, { ...WORD_OPTIONS, ...options });
  let plainText = plainTextOf(parseHtml(html).body);
  for (const { token, html: formulaHtml, plain } of equations) {
    html = html.replace(token, () => formulaHtml);
    plainText = plainText.replace(token, () => plain);
  }
  plainText = plainText.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return {
    html, plainText, formulaCount, mathmlCount: equations.length,
    unconvertedFormulaCount: context.unconvertedFormulaCount
  };
}

const MATH_SELECTOR = ".katex-display, .katex, [data-math-source], [data-math], math";

export function convertHtmlSelectionToWord(htmlFragment, options = {}) {
  const document = parseHtml(String(htmlFragment ?? ""));
  const visualFormula = readClipboardVisualFormula(document.body);
  if (visualFormula?.mathml) {
    return {
      html: WordMathml.buildWordHtml(visualFormula.mathml),
      plainText: visualFormula.plainText,
      formulaCount: 1,
      mathmlCount: 1,
      unconvertedFormulaCount: 0
    };
  }
  const context = makeContext(document);
  if (visualFormula) context.unconvertedFormulaCount++;
  let formulaCount = visualFormula ? 1 : 0;
  for (const element of document.querySelectorAll(MATH_SELECTOR)) {
    if (!element.isConnected || element.parentElement?.closest(MATH_SELECTOR)) continue;
    const math = element.localName === "math" ? element : element.querySelector("math");
    const display = element.classList.contains("katex-display") ||
      element.getAttribute("data-math-display") === "1" || math?.getAttribute("display") === "block";
    const source = element.getAttribute("data-math-source") || element.getAttribute("data-math") ||
      math?.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
    if (!source && !math && !element.matches(".katex, .katex-display")) continue;
    formulaCount++;
    convertFormula(element, source || "", display, context, math);
  }
  return makePayload(context, options, formulaCount);
}

export function convertPlainSelectionToWord(text, options = {}) {
  const document = parseHtml("");
  for (const line of String(text ?? "").split(/\r\n|[\r\n]/)) {
    const paragraph = document.createElement("p");
    paragraph.textContent = line;
    document.body.append(paragraph);
  }
  return { ...makePayload(makeContext(document), options, 0), plainText: String(text ?? "") };
}
