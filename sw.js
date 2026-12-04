const CACHE='nex-launavakt-free-beta-207';
const CACHE_PREFIX='nex-launavakt-free-beta-';
const NETWORK_TIMEOUT_MS=8000;
const APP_SHELL=[
  '/', '/index.html', '/app.html', '/quality-center.html', '/quality-center.js', '/quality-worker.js', '/work-guide.html', '/payslip-guide.html',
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

const expectsAsset=pathname=>/\.(?:m?js|css|json|webmanifest|png|ico|wasm|gz)$/i.test(pathname);
function unusableAsset(pathname,response){
  if(!expectsAsset(pathname))return false;
  const type=response.headers.get('content-type')||'';
  if(/^(?:text\/html|application\/xhtml\+xml)(?:\s*;|$)/i.test(type))return true;
  if(/\.css$/i.test(pathname))return !/^text\/css(?:\s*;|$)/i.test(type);
  return /\.m?js$/i.test(pathname)&&!/^(?:application|text)\/(?:x-)?(?:java|ecma)script(?:\s*;|$)/i.test(type);
}
const optionalOcrAsset=pathname=>/^\/vendor\/tesseract\/(?:lang\/(?:eng|isl)\.traineddata\.gz|tesseract-core-(?:lstm|simd-lstm|relaxedsimd-lstm)\.wasm(?:\.js)?)$/.test(pathname);
const isVersionedShellAsset=url=>/^\?v=[a-z0-9._-]+$/i.test(url.search)&&APP_SHELL.includes(url.pathname);

async function verifyShellChecksums(responses){
  const release=await responses[APP_SHELL.indexOf('/data/quality-status.json')].clone().json();
  const checksums=release.asset_sha256;
  if(!checksums||!['app.html','document-check.mjs','calculator-core.mjs','style.css'].every(name=>
    typeof checksums[name]==='string')){
    throw Error('Offline shell could not verify release checksums');
  }
  await Promise.all(Object.entries(checksums).filter(([name])=>name!=='sw.js').map(async ([name,expected])=>{
    const position=APP_SHELL.indexOf('/'+name);
    if(position===-1||!/^[a-f0-9]{64}$/.test(expected))throw Error('Invalid offline shell checksum entry');
    const source=(await responses[position].clone().text()).replace(/^\uFEFF/,'');
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(source));
    const actual=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
    if(actual!==expected)throw Error(`Offline shell asset does not match this release: ${name}`);
  }));
}

self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const responses=await Promise.all(APP_SHELL.map(async pathname=>{
      const response=await fetch(pathname,{cache:'reload',signal:AbortSignal.timeout(NETWORK_TIMEOUT_MS)});
      if(!response.ok||unusableAsset(pathname,response)){
        await response.body?.cancel().catch(()=>{});
        throw Error(`Cannot cache required resource: ${pathname}`);
      }
      return response;
    }));
    await verifyShellChecksums(responses);
    const cache=await caches.open(CACHE);
    const writes=await Promise.allSettled(APP_SHELL.map((pathname,index)=>cache.put(pathname,responses[index])));
    const failed=writes.find(write=>write.status==='rejected');
    if(failed){
      await caches.delete(CACHE);
      throw failed.reason;
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate',event=>{
  event.waitUntil(Promise.all([
    self.clients.claim(),
    caches.keys().then(keys=>Promise.all(keys
      .filter(key=>key.startsWith(CACHE_PREFIX)&&key!==CACHE)
      .map(key=>caches.delete(key))))
  ]));
});

self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url);
  if(url.origin!==location.origin)return;
  // Live checks need the origin response even when an offline copy exists.
  if(event.request.headers.get('X-NEX-Live-Audit')==='1')return;
  const asset=expectsAsset(url.pathname);
  const shellPath=APP_SHELL.includes(url.pathname);
  const cacheable=url.search?asset&&isVersionedShellAsset(url)
    :shellPath||optionalOcrAsset(url.pathname);
  event.respondWith((async()=>{
    let originFailure;
    try{
      const controller=new AbortController();
      const timeout=setTimeout(()=>controller.abort(),NETWORK_TIMEOUT_MS);
      let response;
      try{response=await fetch(event.request,{signal:controller.signal})}finally{clearTimeout(timeout)}
      if(response.status>=500&&response.status<=599){
        originFailure=response;
        throw Error('Host could not serve the resource');
      }
      if(response.ok&&unusableAsset(url.pathname,response)){
        await response.body?.cancel().catch(()=>{});
        throw Error('Host returned an invalid content type for a required asset');
      }
      if(response.ok&&cacheable){
        await caches.open(CACHE)
          .then(cache=>cache.put(event.request,response.clone()))
          .catch(()=>{});
      }
      return response;
    }catch(error){
      const cache=await caches.open(CACHE).catch(()=>null);
      let cached=cacheable?await cache?.match(event.request).catch(()=>null):null;
      if(asset&&(!cached||unusableAsset(url.pathname,cached))&&isVersionedShellAsset(url)){
        cached=await cache?.match(url.pathname).catch(()=>null);
      }
      if(!cached&&shellPath&&event.request.mode==='navigate'){
        cached=await cache?.match(url.pathname).catch(()=>null);
      }
      if(cached&&!unusableAsset(url.pathname,cached)){
        await originFailure?.body?.cancel().catch(()=>{});
        return cached;
      }
      if(originFailure)return originFailure;
      if(!asset&&event.request.mode==='navigate'){
        const home=await cache?.match('/app.html').catch(()=>null);
        if(home)return home;
      }
      return new Response('Offline resource unavailable',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});
    }
  })());
});
