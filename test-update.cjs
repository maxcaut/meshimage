'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
async function workerTests(){
 const handlers={},stored=new Map();let changed=false,fail=false,writes=0;
 const cache={match:async url=>stored.get(url)?.clone(),put:async(url,response)=>{writes++;stored.set(url,response.clone());}};
 const context=vm.createContext({self:{location:{origin:'https://test'},addEventListener:(type,fn)=>handlers[type]=fn},caches:{open:async()=>cache},Request:class{constructor(url,options){this.url=url;assert.equal(options.cache,'no-store');}},fetch:async request=>{if(fail&&request.url==='./app.js')throw Error('offline');return new Response(changed&&request.url==='./app.js'?'new':'old');},Uint8Array,Promise,Error});
 vm.runInContext(fs.readFileSync('sw.js','utf8'),context);
 async function refresh(){let result,pending;handlers.message({data:{type:'REFRESH_ASSETS'},ports:[{postMessage:value=>result=value}],waitUntil:value=>pending=value});await pending;return result;}
 assert.equal((await refresh()).changed,true);assert.ok(writes>0);
 writes=0;assert.equal((await refresh()).changed,false);assert.equal(writes,0);
 changed=true;assert.equal((await refresh()).changed,true);assert.equal(await stored.get('./app.js').clone().text(),'new');
 writes=0;fail=true;const result=await refresh();assert.match(result.error,/non riuscito/);assert.equal(writes,0);assert.equal(await stored.get('./app.js').clone().text(),'new');
}
async function uiTests(){
 const els={network:{},updateStatus:{}},events={};let result={changed:false},reloads=0,confirmations=0,accept=false,fail=false;
 const worker={postMessage(message,ports){assert.equal(message.type,'REFRESH_ASSETS');queueMicrotask(()=>ports[0].deliver({type:'ASSETS_REFRESHED',...result}));}};
 const registration={active:worker,update:async()=>{if(fail)throw Error('network error');}};
 const navigator={onLine:true,serviceWorker:{controller:worker,getRegistration:async()=>registration,addEventListener(){}}};
 class Channel{constructor(){this.port1={close(){}};this.port2={deliver:data=>this.port1.onmessage({data})};}}
 const context=vm.createContext({document:{getElementById:id=>els[id]},window:{addEventListener:(name,fn)=>events[name]=fn,confirm:()=>{confirmations++;return accept;}},navigator,location:{protocol:'http:',reload(){reloads++;}},MessageChannel:Channel,setTimeout,clearTimeout,Promise,Error});
 vm.runInContext(fs.readFileSync('update-app.js','utf8'),context);
 await els.network.onclick();assert.match(els.updateStatus.textContent,/già aggiornata/);assert.equal(confirmations,0);assert.equal(els.network.textContent,'Pronto sul dispositivo');assert.equal(els.updateStatus.hidden,false);
 result={changed:true};await els.network.onclick();assert.equal(confirmations,1);assert.equal(reloads,0);assert.equal(els.network.textContent,'Aggiorna app');
 result={changed:false};accept=true;await els.network.onclick();assert.equal(reloads,1,'cancelled update remains ready even if cache is current');
 events['meshimage-transfer']({detail:true});assert.equal(els.network.disabled,true);await els.network.onclick();assert.equal(reloads,1);
 events['meshimage-transfer']({detail:false});assert.equal(els.network.disabled,false);
 navigator.onLine=false;await els.network.onclick();assert.match(els.updateStatus.textContent,/offline/);assert.equal(els.network.disabled,false);
 navigator.onLine=true;fail=true;await els.network.onclick();assert.match(els.updateStatus.textContent,/network error/);assert.equal(reloads,1);
}
(async()=>{await workerTests();await uiTests();console.log('OK: asset refresh, unchanged version, network failure preserves cache, reload confirmation, cancelled update retry, offline and transfer lock.');})().catch(error=>{console.error(error);process.exitCode=1;});
