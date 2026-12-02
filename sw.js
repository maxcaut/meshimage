const CACHE='meshimage-v19';const ASSETS=['./','./index.html','./style.css','./codec.js','./app.js','./update-app.js','./meshcore-ble.js','./bluetooth-ui.js','./photo-codec.js','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS.map(url=>new Request(url,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('meshimage-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{if(event.request.method!=='GET'||new URL(event.request.url).origin!==self.location.origin)return;event.respondWith(caches.match(event.request).then(cached=>cached||fetch(event.request)));});

// Fetch every asset before changing the offline cache. A failed request leaves it intact.
let refreshing=null;
async function refreshAssets(){
 const cache=await caches.open(CACHE);
 const assets=await Promise.all(ASSETS.map(async url=>{
  const response=await fetch(new Request(url,{cache:'no-store'}));
  if(!response.ok)throw Error('Impossibile scaricare l’aggiornamento. Riprova con una connessione Internet attiva.');
  const previous=await cache.match(url);
  const nextBytes=new Uint8Array(await response.clone().arrayBuffer());
  const oldBytes=previous?new Uint8Array(await previous.arrayBuffer()):null;
  const changed=!oldBytes||oldBytes.length!==nextBytes.length||nextBytes.some((byte,i)=>byte!==oldBytes[i]);
  return {url,response,changed};
 }));
 const changed=assets.some(asset=>asset.changed);
 if(changed)await Promise.all(assets.map(asset=>cache.put(asset.url,asset.response)));
 return {type:'ASSETS_REFRESHED',changed};
}
self.addEventListener('message',event=>{
 if(event.data?.type!=='REFRESH_ASSETS'||!event.ports[0])return;
 if(!refreshing)refreshing=refreshAssets().finally(()=>{refreshing=null;});
 event.waitUntil(refreshing.then(result=>event.ports[0].postMessage(result),()=>event.ports[0].postMessage({type:'ASSETS_REFRESHED',error:'Aggiornamento non riuscito. Controlla la connessione e riprova.'})));
});
