const CHEMICAL_ELEMENTS = new Set([
  "H", "He", "Li", "Be", "B", "C", "N", "O", "F", "Ne", "Na", "Mg",
  "Al", "Si", "P", "S", "Cl", "Ar", "K", "Ca", "Sc", "Ti", "V", "Cr",
  "Mn", "Fe", "Co", "Ni", "Cu", "Zn", "Ga", "Ge", "As", "Se", "Br", "Kr",
  "Rb", "Sr", "Y", "Zr", "Nb", "Mo", "Tc", "Ru", "Rh", "Pd", "Ag", "Cd",
  "In", "Sn", "Sb", "Te", "I", "Xe", "Cs", "Ba", "La", "Ce", "Pr", "Nd",
  "Pm", "Sm", "Eu", "Gd", "Tb", "Dy", "Ho", "Er", "Tm", "Yb", "Lu", "Hf",
  "Ta", "W", "Re", "Os", "Ir", "Pt", "Au", "Hg", "Tl", "Pb", "Bi", "Po",
  "At", "Rn", "Fr", "Ra", "Ac", "Th", "Pa", "U", "Np", "Pu", "Am", "Cm",
  "Bk", "Cf", "Es", "Fm", "Md", "No", "Lr", "Rf", "Db", "Sg", "Bh", "Hs",
  "Mt", "Ds", "Rg", "Cn", "Nh", "Fl", "Mc", "Lv", "Ts", "Og"
]);

const CHEMICAL_GROUPS = new Set(["Ac", "Bu", "Et", "Me", "Ph", "Pr", "OH", "NH", "COOH", "CHO"]);

const SCIENTIFIC_UNITS = new Set([
  // Time
  "s", "sec", "ms", "us", "µs", "μs", "ns", "ps", "fs", "min", "mins", "h", "hr", "hrs", "d", "day", "days", "wk", "yr", "yrs",
  // Length
  "m", "km", "dm", "cm", "mm", "um", "µm", "μm", "nm", "pm", "fm", "Å", "in", "ft",
  // Mass
  "g", "kg", "mg", "ug", "µg", "μg", "ng", "pg", "fg", "t", "Da", "kDa", "MDa",
  // Volume
  "L", "l", "dL", "cL", "mL", "ml", "uL", "µL", "μL", "nL", "pL",
  // Amount / Concentration
  "mol", "kmol", "mmol", "umol", "µmol", "μmol", "nmol", "pmol", "M", "mM", "uM", "µM", "μM", "nM", "pM", "N",
  "ppm", "ppb", "ppt", "wt%", "vol%", "mol%", "at%", "%",
  // Temperature
  "K", "°C", "℃", "°F", "℉", "°",
  // Pressure
  "Pa", "kPa", "MPa", "GPa", "bar", "mbar", "atm", "mmHg", "Torr", "psi",
  // Energy / Power
  "J", "kJ", "MJ", "mJ", "cal", "kcal", "eV", "keV", "MeV", "GeV", "W", "mW", "uW", "µW", "μW", "kW", "MW", "Wh", "kWh",
  // Electricity / Magnetism
  "A", "mA", "uA", "µA", "μA", "nA", "V", "mV", "kV", "Ω", "kΩ", "MΩ", "S", "mS", "µS", "μS", "F", "mF", "µF", "μF", "nF", "pF", "C", "mC", "T", "mT", "G", "Oe", "emu",
  // Frequency / Force / Other
  "Hz", "kHz", "MHz", "GHz", "THz", "rpm", "rad", "sr", "kN", "mN", "cd", "lm", "lx", "Bq", "Gy", "Sv", "bp", "kb", "Mb", "Gb", "px", "pt", "dpi", "fps"
]);

// Hard guard: if any of these real math operators/commands appear, NEVER treat as plain text
const HARD_MATH_PATTERN = /\\(?:frac|dfrac|tfrac|cfrac|sum|int|iint|iiint|oint|prod|lim|sqrt|begin|end|left|right|vec|hat|bar|tilde|dot|ddot|partial|nabla|infty|approx|equiv|neq|ne|propto|to|rightarrow|leftarrow|leftrightarrow|Rightarrow|Leftarrow|Leftrightarrow|mapsto|in|notin|subset|subseteq|supset|cup|cap|forall|exists|sin|cos|tan|cot|sec|csc|arcsin|arccos|arctan|sinh|cosh|tanh|log|ln|exp|det|dim|ker|arg|max|min(?=\s*_)|sup|inf|binom|choose)\b|[=<>≈≠≡∝∑∫∏√∞]/;

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function unwrapLatexTextCommands(input) {
  let s = String(input || "");
  // Convert common LaTeX symbols BEFORE unwrapping \text{...} so \cdot\text{L} keeps its word boundary!
  s = s
    .replace(/\^\s*\{\\circ\}\s*(?:\\(?:text|mathrm)\s*\{\s*C\s*\}|C)/g, "°C")
    .replace(/\^\s*\\circ\s*(?:\\(?:text|mathrm)\s*\{\s*C\s*\}|C)/g, "°C")
    .replace(/\^\s*\{\\circ\}\s*(?:\\(?:text|mathrm)\s*\{\s*F\s*\}|F)/g, "°F")
    .replace(/\^\s*\\circ\s*(?:\\(?:text|mathrm)\s*\{\s*F\s*\}|F)/g, "°F")
    .replace(/\^\s*\{\\circ\}/g, "°")
    .replace(/\^\s*\\circ/g, "°")
    .replace(/\\circ\b/g, "°")
    .replace(/\\degree\b/g, "°")
    .replace(/\\mu\b/g, "µ")
    .replace(/\\Omega\b/g, "Ω")
    .replace(/\\AA\b/g, "Å")
    .replace(/\\%/g, "%")
    .replace(/\\times\b/g, "×")
    .replace(/\\cdot\b/g, "·")
    .replace(/\\pm\b/g, "±")
    .replace(/\\(?:quad|qquad|enspace|thinspace)\b/g, " ")
    .replace(/\\[,;:! ]/g, " ")
    .replace(/\\(?:text|mathrm|operatorname|mathsf|mathbf|rm)\s*\{([^{}]*)\}/g, "$1")
    .replace(/\\(?:text|mathrm|operatorname|mathsf|mathbf|rm)\s*\{([^{}]*)\}/g, "$1")
    .replace(/~/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
  return s;
}

function formatExponentHtml(expRaw) {
  const normalized = String(expRaw).replace(/-/g, "−").trim();
  return {
    html: `<sup>${escapeHtml(normalized)}</sup>`,
    plainText: normalized
  };
}

/**
 * Parses a single unit expression like "min", "mL", "mg/L", "mg·L^{-1}", "cm^{-1}", "m s^{-2}", "°C", "%"
 */
function parseUnitExpression(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;

  // Split by '/', '·', or space while keeping separators
  const parts = s.split(/(\s*\/\s*|\s*·\s*|\s+)/).filter((p) => p !== "");
  let html = "";
  let plainText = "";
  let unitCount = 0;

  for (const part of parts) {
    if (/^\s*\/\s*$/.test(part)) {
      html += "/";
      plainText += "/";
      continue;
    }
    if (/^\s*·\s*$/.test(part)) {
      html += "·";
      plainText += "·";
      continue;
    }
    if (/^\s+$/.test(part)) {
      html += " ";
      plainText += " ";
      continue;
    }

    const m = part.match(/^([A-Za-zµμΩÅ°℃℉%]+)(?:\^(?:\{([+\-−]?\d+)\}|([+\-−]?\d)))?$/);
    if (!m) return null;
    const unitName = m[1];
    const exp = m[2] ?? m[3] ?? "";
    if (!SCIENTIFIC_UNITS.has(unitName)) return null;

    unitCount += 1;
    html += escapeHtml(unitName);
    plainText += unitName;
    if (exp) {
      const f = formatExponentHtml(exp);
      html += f.html;
      plainText += f.plainText;
    }
  }

  return unitCount > 0 ? { html, plainText } : null;
}

/**
 * Parses a numeric quantity with optional scientific notation, range, and unit:
 * e.g. "3min", "3 min", "10.5 mL", "20-30 min", "37 °C", "50%", "10^{-3} M", "1.5×10^{-4} mol·L^{-1}"
 */
function parseNumericUnit(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;

  // Pattern: optional sign/±, scientific notation (10^{exp} or num×10^{exp}) or number, optional range, optional space, unit
  const expPart = String.raw`\^(?:\{[+\-−]?\d+\}|[+\-−]?\d)`;
  const numPart = String.raw`(?:[+\-−±]?10${expPart}|[+\-−±]?\d+(?:\.\d+)?(?:\s*[×x]\s*10${expPart})?)`;
  const rangePart = String.raw`(?:\s*[-–—~]\s*${numPart})?`;
  const fullMatch = s.match(new RegExp(`^(${numPart}${rangePart})(\\s*)(.*)$`));
  if (!fullMatch) return null;

  const numberRaw = fullMatch[1];
  const spaceBetween = fullMatch[2];
  const unitRaw = fullMatch[3].trim();

  // Format any 10^{exp} in numberRaw into 10<sup>exp</sup>
  const formatNum = (n) => {
    let htmlOut = "";
    let textOut = "";
    const regex = /10\^(?:\{([+\-−]?\d+)\}|([+\-−]?\d))/g;
    let lastIdx = 0;
    let match;
    while ((match = regex.exec(n)) !== null) {
      const before = n.slice(lastIdx, match.index);
      htmlOut += escapeHtml(before);
      textOut += before;
      const exp = (match[1] ?? match[2]).replace(/-/g, "−");
      htmlOut += `10<sup>${escapeHtml(exp)}</sup>`;
      textOut += `10^${exp}`;
      lastIdx = regex.lastIndex;
    }
    const tail = n.slice(lastIdx);
    htmlOut += escapeHtml(tail);
    textOut += tail;
    return { html: htmlOut, plainText: textOut };
  };

  // Pure number without unit (e.g. "3", "3.14", "10^{-3}")
  if (!unitRaw) {
    // Only treat standalone plain number/scientific notation as text if it has no ambiguous variables
    const numFmt = formatNum(numberRaw);
    return { html: `<span>${numFmt.html}</span>`, plainText: numFmt.plainText };
  }

  const unitParsed = parseUnitExpression(unitRaw);
  if (!unitParsed) return null;

  const numFmt = formatNum(numberRaw);
  // Preserve exact spacing style (e.g. "3min" stays "3min", "3 min" stays "3 min", "50%" stays "50%")
  const sep = spaceBetween ? " " : "";
  return {
    html: `<span>${numFmt.html}${sep}${unitParsed.html}</span>`,
    plainText: `${numFmt.plainText}${sep}${unitParsed.plainText}`
  };
}

/**
 * Parses a chemical formula or ion with OR without LaTeX underscores, e.g.:
 * "H2O", "H_2O", "2 H_2O", "2H2O", "CO2", "H2SO4", "Ca(OH)2", "Fe_2O_3", "Ca^{2+}", "SO_4^{2-}", "NaCl"
 */
function parseChemicalFormula(raw) {
  let s = String(raw || "").trim();
  if (!s || s.length > 80) return null;

  // Optional leading stoichiometric integer (e.g. "2 H_2O" or "2H2O")
  let coeffHtml = "";
  let coeffText = "";
  const coeffMatch = s.match(/^(\d+)(\s*)(?=[A-Z(\[])/);
  if (coeffMatch) {
    coeffHtml = escapeHtml(coeffMatch[1]) + (coeffMatch[2] ? " " : "");
    coeffText = coeffMatch[1] + (coeffMatch[2] ? " " : "");
    s = s.slice(coeffMatch[0].length);
  }

  // Must not contain internal spaces for a single formula
  if (/\s/.test(s)) return null;

  // Optional trailing charge: ^{2+}, ^{2-}, ^+, ^-, 2+, 2-, +, -
  let chargeHtml = "";
  let chargeText = "";
  const latexCharge = s.match(/\^(?:\{([+\-−\d]+)\}|([+\-−]))$/);
  if (latexCharge) {
    const ch = (latexCharge[1] ?? latexCharge[2]).replace(/-/g, "−");
    if (/^(?:\d*[+\-−]|[+\-−]\d*)$/.test(ch)) {
      chargeHtml = `<sup>${escapeHtml(ch)}</sup>`;
      chargeText = ch;
      s = s.slice(0, latexCharge.index);
    }
  } else {
    const plainCharge = s.match(/(\d*[+\-−])$/);
    if (plainCharge && plainCharge.index > 0) {
      const ch = plainCharge[1].replace(/-/g, "−");
      chargeHtml = `<sup>${escapeHtml(ch)}</sup>`;
      chargeText = ch;
      s = s.slice(0, plainCharge.index);
    }
  }

  let pos = 0;
  let html = "";
  let plainText = "";
  let elementCount = 0;
  let hasSubOrCharge = Boolean(chargeHtml);
  let lastType = "";
  const stack = [];

  while (pos < s.length) {
    const rest = s.slice(pos);

    // Chemical element (prefer 2-letter match only if valid element, else 1-letter valid element)
    const twoLetter = rest.slice(0, 2);
    const oneLetter = rest.slice(0, 1);
    let sym = null;
    if (/^[A-Z][a-z]$/.test(twoLetter) && (CHEMICAL_ELEMENTS.has(twoLetter) || CHEMICAL_GROUPS.has(twoLetter))) {
      sym = twoLetter;
    } else if (/^[A-Z]$/.test(oneLetter) && CHEMICAL_ELEMENTS.has(oneLetter)) {
      sym = oneLetter;
    }

    if (sym) {
      html += sym;
      plainText += sym;
      pos += sym.length;
      elementCount += 1;
      lastType = "elem";
      continue;
    }

    // Subscript: _2, _{2}, or bare digit right after an element or closing bracket (e.g. H2O, Ca(OH)2)
    if (lastType === "elem" || lastType === "close") {
      const subMatch = rest.match(/^_(?:\{(\d+)\}|(\d))/) || rest.match(/^(\d+)/);
      if (subMatch) {
        const digits = subMatch[1] ?? subMatch[2];
        html += `<sub>${digits}</sub>`;
        plainText += digits;
        pos += subMatch[0].length;
        hasSubOrCharge = true;
        lastType = "sub";
        continue;
      }
    }

    // Hydration dot · or parentheses () / []
    if (rest[0] === "(" || rest[0] === "[") {
      stack.push(rest[0] === "(" ? ")" : "]");
      html += rest[0];
      plainText += rest[0];
      pos += 1;
      lastType = "open";
      continue;
    }
    if (rest[0] === ")" || rest[0] === "]") {
      if (stack.pop() !== rest[0] || !["elem", "sub", "close"].includes(lastType)) return null;
      html += rest[0];
      plainText += rest[0];
      pos += 1;
      lastType = "close";
      continue;
    }
    if (rest[0] === "·" && ["elem", "sub", "close"].includes(lastType)) {
      html += "·";
      plainText += "·";
      pos += 1;
      // Allow coefficient after hydration dot (e.g. CuSO4·5H2O)
      const hydCoeff = s.slice(pos).match(/^(\d+)(?=[A-Z])/);
      if (hydCoeff) {
        html += hydCoeff[1];
        plainText += hydCoeff[1];
        pos += hydCoeff[1].length;
      }
      lastType = "dot";
      continue;
    }

    return null;
  }

  if (stack.length !== 0 || elementCount === 0) return null;

  // Avoid stealing single-letter math variables like $H$, $C$, $N$, $V$, $F$
  // Require either >= 2 elements (e.g. NaCl, OH, H2O, CO2) OR an explicit subscript/charge (e.g. O2, H+, Ca2+)
  if (elementCount === 1 && !hasSubOrCharge) return null;

  return {
    html: `<span>${coeffHtml}${html}${chargeHtml}</span>`,
    plainText: `${coeffText}${plainText}${chargeText}`
  };
}

/**
 * Enhanced scientific text recognizer for inline LaTeX.
 * Returns { html, plainText } if the inline LaTeX should be rendered as semantic Word text
 * (with proper <sub>/<sup>), or null if it should be converted to a Word MathML equation.
 */
export function parseEnhancedWordTextLatex(rawLatex, wordTextClipboard) {
  const source = String(rawLatex || "").trim();
  if (!source || source.length > 180) return null;

  // 1. Run original ChatFacet recognizers first (100% backwards-compatible)
  if (wordTextClipboard) {
    if (typeof wordTextClipboard.parseWordTextLatex === "function") {
      const r1 = wordTextClipboard.parseWordTextLatex(source);
      if (r1 && r1.html) return r1;
    }
    if (typeof wordTextClipboard.parseGeminiTextLatex === "function") {
      const r2 = wordTextClipboard.parseGeminiTextLatex(source);
      if (r2 && r2.html) return r2;
    }
  }

  // 2. Hard math guard: never turn real equations/operators into plain text
  if (HARD_MATH_PATTERN.test(source)) return null;

  const cleaned = unwrapLatexTextCommands(source);
  if (!cleaned || HARD_MATH_PATTERN.test(cleaned)) return null;

  // 3. Single numeric + unit (e.g. 3min, 3 min, 10 mL, 37 °C, 50%, 10^{-3} M, 50 mg·L^{-1})
  const numUnit = parseNumericUnit(cleaned);
  if (numUnit) return numUnit;

  // 4. Single chemical formula / ion (e.g. H2O, H_2O, 2 H_2O, CO2, H2SO4, Ca(OH)2, NaCl, CuSO4·5H2O)
  const chem = parseChemicalFormula(cleaned);
  if (chem) return chem;

  // 5. Short compound scientific phrase (e.g. "3min H2O", "3 min H_2O", "5 mL H_2O", "0.1 M NaCl")
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (tokens.length >= 2 && tokens.length <= 4) {
    // Try grouping adjacent [number, unit] pairs as well as standalone tokens
    const resolved = [];
    let i = 0;
    let allValid = true;

    while (i < tokens.length) {
      // Try 2-token numeric+unit first (e.g. "3" + "min" or "0.1" + "M")
      if (i + 1 < tokens.length) {
        const pairNumUnit = parseNumericUnit(`${tokens[i]} ${tokens[i + 1]}`);
        if (pairNumUnit) {
          resolved.push(pairNumUnit);
          i += 2;
          continue;
        }
        const pairChem = parseChemicalFormula(`${tokens[i]} ${tokens[i + 1]}`);
        if (pairChem) {
          resolved.push(pairChem);
          i += 2;
          continue;
        }
      }

      const singleNumUnit = parseNumericUnit(tokens[i]);
      if (singleNumUnit) {
        resolved.push(singleNumUnit);
        i += 1;
        continue;
      }

      const singleChem = parseChemicalFormula(tokens[i]);
      if (singleChem) {
        resolved.push(singleChem);
        i += 1;
        continue;
      }

      allValid = false;
      break;
    }

    if (allValid && resolved.length > 0) {
      const innerHtml = resolved
        .map((r) => r.html.replace(/^<span>([\s\S]*)<\/span>$/, "$1"))
        .join(" ");
      const plainText = resolved.map((r) => r.plainText).join(" ");
      return { html: `<span>${innerHtml}</span>`, plainText };
    }
  }

  return null;
}
