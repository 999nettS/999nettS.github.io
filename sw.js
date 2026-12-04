const CACHE='nex-launavakt-free-beta-158';
const NETWORK_TIMEOUT_MS=8000;
const APP_SHELL=[
  '/', '/app.html', '/quality-center.html', '/quality-center.js', '/quality-worker.js', '/work-guide.html', '/payslip-guide.html',
  '/take-home-calculator.html', '/mandatory-pension-guide.html',
  '/income-tax-guide.html', '/supplementary-pension-guide.html', '/choosing-pension-fund-guide.html',
  '/unions-guide.html', '/union-benefits-guide.html', '/tax-return-guide.html', '/moving-checklist.html',
  '/payslip-check.html', '/pension-check.html', '/launavakt.html',
  '/privacy.html', '/terms.html', '/style.css', '/calculator.js',
  '/calculator-core.mjs', '/data/rates.json', '/data/watch.json', '/data/source-baselines.json', '/data/quality-status.json',
  '/i18n/glossary.json', '/i18n/languages.json', '/app-v2.js', '/home-copy.js',
  '/nav.js', '/document-check.mjs', '/document-intake-core.mjs', '/document-security-core.mjs', '/payslip-evidence.mjs', '/pension-evidence.mjs', '/pension-comparison.mjs', '/official-routing.mjs',
  '/iceland-rules.mjs', '/manifest.webmanifest', '/icon-192.png',
  '/icon-512.png', '/favicon.ico', '/vendor/pdf.mjs',
  '/vendor/pdf.worker.mjs', '/vendor/tesseract/tesseract.min.js',
  '/vendor/tesseract/worker.min.js'
];

self.addEventListener('install',event=>{
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(APP_SHELL)));
});

self.addEventListener('activate',event=>{
  event.waitUntil(Promise.all([
    self.clients.claim(),
    caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key))))
  ]));
});

self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url);
  if(url.origin!==location.origin)return;
  // Live checks need the origin response even when an offline copy exists.
  if(event.request.headers.get('X-NEX-Live-Audit')==='1')return;
  event.respondWith((async()=>{
    try{
      const controller=new AbortController();
      const timeout=setTimeout(()=>controller.abort(),NETWORK_TIMEOUT_MS);
      let response;
      try{response=await fetch(event.request,{signal:controller.signal})}finally{clearTimeout(timeout)}
      if(response.ok){
        const cache=await caches.open(CACHE);
        await cache.put(event.request,response.clone());
      }
      return response;
    }catch(error){
      const cached=await caches.match(event.request);
      if(cached)return cached;
      if(event.request.mode==='navigate')return caches.match('/app.html');
      return new Response('Offline resource unavailable',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});
    }
  })());
});
