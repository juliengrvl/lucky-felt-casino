// Lucky Cuck — rend le site installable, rapide et utilisable hors connexion
const C='lc-v2',X='lc-ext-v1',CORE=['./','./index.html','./manifest.webmanifest','./app/icon-192.png','./app/icon-512.png','./app/apple-touch-icon.png'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(CORE)).catch(()=>{}))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C&&x!==X).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
// Fichiers externes versionnés (SDK Firebase, polices) : depuis le cache, sinon réseau
const EXT=u=>(u.hostname==='www.gstatic.com'&&u.pathname.startsWith('/firebasejs/'))||u.hostname==='fonts.gstatic.com'||u.hostname==='fonts.googleapis.com';
self.addEventListener('fetch',e=>{const r=e.request;if(r.method!=='GET')return;const u=new URL(r.url);
 if(EXT(u)){e.respondWith(caches.open(X).then(c=>c.match(r).then(m=>{const net=fetch(r).then(res=>{if(res.ok||res.type==='opaque')c.put(r,res.clone());return res});
  if(m){if(u.hostname==='fonts.googleapis.com')net.catch(()=>{});return m}return net})));return}
 if(u.origin!==location.origin)return;
 // Le site : réseau d'abord (toujours la dernière version), cache si le réseau est lent (> 4 s) ou coupé
 const net=fetch(r).then(res=>{if(res.ok&&!u.search){const cp=res.clone();caches.open(C).then(c=>c.put(r,cp))}return res});
 const fb=()=>caches.match(r,{ignoreSearch:true}).then(m=>m||(r.mode==='navigate'?caches.match('./index.html'):null));
 e.respondWith(new Promise(ok=>{let done=0;const t=setTimeout(()=>fb().then(m=>{if(m&&!done){done=1;ok(m)}}),4000);
  net.then(res=>{if(!done){done=1;clearTimeout(t);ok(res)}}).catch(()=>fb().then(m=>{if(!done){done=1;clearTimeout(t);ok(m||Response.error())}}))}))});
