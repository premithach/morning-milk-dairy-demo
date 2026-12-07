const cacheName='morning-milk-shell-v1';
const shell=['/','/app.js','/style.css','/mark.svg','/manifest.webmanifest'];
self.addEventListener('install',event=>event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(shell)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET'||url.origin!==location.origin||(!shell.includes(url.pathname)&&event.request.mode!=='navigate'))return;
  event.respondWith(fetch(event.request).catch(()=>caches.match(event.request.mode==='navigate'?'/':url.pathname)));
});
