const root=new URL('./',self.location.href)
const prefix='melody-cassette:'+root.pathname+':'
const cacheName=prefix+'2'
const files=['./','index.html','app.js','game.js','library.js','deck.js','style.css','cassette.svg',
 'app.webmanifest','icon.svg','icon-192.png','icon-512.png',
 'fonts/golos-text-cyrillic-wght-normal.woff2','fonts/golos-text-latin-wght-normal.woff2',
 'fonts/unbounded-cyrillic-800-normal.woff2','fonts/unbounded-latin-800-normal.woff2']
const paths=new Set(files.map(name=>new URL(name,root).href))
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll([...paths].map(url=>new Request(url,{cache:'reload'})))))
})
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const old=(await caches.keys()).filter(k=>k.startsWith(prefix)&&k!==cacheName)
    await Promise.all(old.map(k=>caches.delete(k)))
    await self.clients.claim()
  })())
})
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url)
  url.search=''
  if (event.request.method!=='GET'||!paths.has(url.href)) return
  event.respondWith(caches.open(cacheName).then(cache=>cache.match(url.href)).then(r=>r||fetch(event.request)))
})
