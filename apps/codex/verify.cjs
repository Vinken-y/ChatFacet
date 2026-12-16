'use strict';
const fs=require('fs'),path=require('path'),http=require('http'),{once}=require('events'),{spawn}=require('child_process');
const assert=require('assert/strict'),{JSDOM}=require('jsdom'),{WebSocketServer}=require('ws');
const {standalone}=require('./bundle.cjs');
const work=process.cwd();
const original=path.resolve(__dirname,'./copy');
const native='<div role="menubar"><button id="application-menu-trigger-help-menu">Help</button></div>';
async function main(){
 let w;
 const site='app://-/index.html';
 function page(){
   w=new JSDOM('<!DOCTYPE html><header>'+native+'</header><div data-app-action-timeline-scroll><article data-markdown-text-style="assistant-message">Demo</article></div>',{url:site,runScripts:'outside-only',pretendToBeVisual:true}).window;
 }
 function close(){w.__localCodexWordCopy?.remove();w.close()}
 const server=http.createServer();
 const ws=new WebSocketServer({server});
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 const port=server.address().port,prefix='ws://127.0.0.1:'+port+'/devtools/';
 const t={id:'D02',type:'page',url:site,webSocketDebuggerUrl:prefix+'page/D02'};
 let bundles=0,checks=0,requests=0;
 server.on('request',(req,res)=>{
   const list=[{...t,type:'worker'},{...t,url:'https://example.invalid'}, {...t,webSocketDebuggerUrl:prefix+'page/WRONG'},t];
   if(req.url==='/json/version')res.end(JSON.stringify({webSocketDebuggerUrl:prefix+'browser/01234567-1234-1234-1234-0123456789ab'}));
   else if(req.url==='/json/list')res.end(JSON.stringify(list));
   else {res.writeHead(404);res.end()}
 });
 ws.on('connection',(sock,req)=>{
  assert.equal(req.url,'/devtools/page/D02');
  requests++;
  sock.on('message',raw=>{
   const {id,method,params}=JSON.parse(raw);
   assert.equal(method,'Runtime.evaluate');
   if(id===2){assert.equal(params.expression,standalone());bundles++}
   const value=w.eval(params.expression);
   sock.send(JSON.stringify({id,result:{result:{value}}}));
   if(value==='attached'){
     assert.equal(w.document.querySelectorAll('[data-chatfacet-toggle]').length,1);
     const btn=w.document.querySelector('[role=menubar] + [data-chatfacet-toggle]');
     assert(btn);
     if(++checks===1)btn.click();
     else if(checks===2){assert.equal(btn.getAttribute('aria-pressed'),'false');close();page()}
   }
  })
 });
 page();
 try{
  const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-File',path.join(__dirname,'verify.ps1'),String(process.pid)],{cwd:work,windowsHide:true,stdio:'inherit'});
  const [code]=await once(child,'exit');
  assert.equal(code,0);assert.equal(checks,3);assert.equal(bundles,2);assert.equal(requests,3);
  console.log('PASS production binary; package payload, loopback, title bar, toggle, reload, no duplicate');
 }finally{close();ws.close();server.close()}
 require(path.join(original,'test.cjs'));
}
main().catch(e=>{console.error(e.message.slice(0,800));process.exitCode=1});
