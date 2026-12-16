'use strict';
const path=require('node:path'), fs=require('node:fs'),zlib=require('node:zlib');
const base=path.resolve(__dirname,'./copy');
const {expression}=require(path.join(base,'loader.cjs'));
function standalone(){
  const result=expression();
  if(/[A-Z]:\\\\/i.test(result)) throw Error('Nonportable resource');
  if(!result.includes('application-menu-trigger-help-menu'))throw Error('Menu required');
  new Function('return '+result);
  return result;
}
if (require.main===module){
  const dest=process.argv[2];
  fs.writeFileSync(path.join(dest,'payload.gz'),zlib.gzipSync(standalone(),{level:9}));
  const notices=fs.readdirSync(path.join(base,'vendor')).filter(s=>s.endsWith('.txt'))
    .map(f=>f+'\r\n\r\n'+fs.readFileSync(path.join(base,'vendor',f),'utf8')).join('\r\n\r\n');
  fs.writeFileSync(path.join(dest,'LICENSES.txt'),notices);
}
module.exports={standalone};
