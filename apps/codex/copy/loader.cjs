'use strict';
const fs = require('node:fs');
const path = require('node:path');
const site = 'app://-/index.html';
const key = '__localCodexWordCopy';
const version = '0.2.1';
function expression(remove = false, startup = false) {
  const read = name => fs.readFileSync(path.join(__dirname,name),'utf8');
  const guard = 'if(location.href.split(/[?#]/)[0] !== '+JSON.stringify(site)+') return "wrong-page";';
  const ref = 'globalThis.' + key;
  if (remove) return '(()=>{'+guard+'globalThis.__chatFacetRemoved=true;if(!'+ref+')return "absent";'+ref+'.remove();delete '+ref+';return "removed"})()';
  const lib = ['word-text','word-mathml','latex-normalizer']
    .map(n=>read('vendor/'+n+'.js')).join('\n;\n');
  // Local UMD globals stay inside the closure. Never replace the host's KaTeX.
  return ['(()=>{',guard,'const previous='+ref+';',
    startup ? 'if(globalThis.__chatFacetRemoved)return "removed";if(previous)return "already-loaded";' :
      'if(previous?.version==='+JSON.stringify(version)+')return "already-loaded";',
    'if(previous && typeof previous.remove!=="function")return "unknown-version";',
    'if (!document.querySelector("#application-menu-trigger-help-menu,[data-app-action-timeline-scroll]")) return "no-timeline";',
    'const deps={};(function(globalThis,self,module,exports,define){',lib,
    '\n}).call(deps,deps,deps);',
    'let mathApi,chemReady=false; deps.getKatex=(latex)=>{if(!mathApi){const box={};(function(globalThis,self,module,exports,define){',
    read('vendor/katex.min.js'),
    '\n}).call(box,box,box);mathApi=box.katex}',
    'if(!chemReady && /\\\\(?:ce|pu)\\b/.test(latex)){const box={katex:mathApi};(function(globalThis,self,module,exports,define){',
    read('vendor/mhchem.min.js'),
    '\n}).call(box,box,box);chemReady=true}return mathApi};',
    'deps.releaseKatex=()=>{mathApi=undefined;chemReady=false};',
    read('science.js'),read('copy.js'),read('toolbar.js'),read('toggle.js'),
    'const next=installChatFacet(deps,'+JSON.stringify(version)+',previous?.enabled!==false);',
    'try{previous?.remove()}catch(e){next.remove();throw e}',
    ref+'=next;delete globalThis.__chatFacetRemoved;return "loaded"})()'].join('\n');
}

function matchingPage(target,port) {
  return target.type === 'page' && target.url.split(/[?#]/)[0] === site &&
    /^[a-f0-9]+$/i.test(target.id) &&
    target.webSocketDebuggerUrl === 'ws://127.0.0.1:'+port+'/devtools/page/'+target.id;
}
module.exports={expression,matchingPage};
