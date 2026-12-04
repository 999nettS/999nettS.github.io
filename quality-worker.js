const MAX_LIVE_ASSETS=32;
const RELEASE_ASSETS=[
  'app.html','payslip-check.html','pension-check.html','calculator-core.mjs','document-check.mjs',
  'payslip-evidence.mjs','pension-evidence.mjs','quality-center.js','quality-worker.js','style.css','sw.js',
  'take-home-calculator.html','calculator.js','data/rates.json'
];
const OFFICIAL_SOURCE_HOSTS=new Set([
  'skatturinn.is','lifeyrismal.is','vr.is','efling.is','sameyki.is','vinnurettur.asi.is','island.is'
]);

function validAuditStatus(value){
  return Boolean(value)&&Number.isFinite(value.score)&&value.score>=0&&value.score<=100
    &&Number.isInteger(value.pages_checked)&&value.pages_checked>=0&&value.pages_checked<=1000
    &&Number.isInteger(value.findings_count)&&value.findings_count>=0
    &&Number.isInteger(value.critical_count)&&value.critical_count>=0&&value.critical_count<=value.findings_count
    &&typeof value.checked_at==='string';
}

self.addEventListener('message',event=>{
  if(event.data?.type==='live-audit')return runLiveAudit(event.data.assets);
  if(event.data?.type==='advisor-review')return runAdvisor(event.data.status,event.data.audit,event.data.focus);
  if(event.data?.type!=='audit-status')return;
  const value=event.data.status;
  if(!validAuditStatus(value)){self.postMessage({ok:false,level:'error',summary:'The embedded audit record is invalid.'});return;}
  const checked=new Date(value.checked_at),ageHours=(Date.now()-checked.getTime())/3600000;
  const checks={valid_timestamp:Number.isFinite(ageHours)&&ageHours>=0,fresh_audit:Number.isFinite(ageHours)&&ageHours>=0&&ageHours<=192,website_worker:value.worker==='embedded-browser',no_critical_findings:value.critical_count===0,passing_score:value.score>=90,pages_covered:value.pages_checked>=20,review_gate:value.publication==='review-required'};
  const ok=Object.values(checks).every(Boolean);
  self.postMessage({ok,level:ok?'pass':'warning',checks,summary:ok?'Embedded browser worker verified the quality record.':'Embedded browser worker found a quality record that needs review.'});
});

function runAdvisor(status,audit,focus='release'){
  const allowedFocus=new Set(['release','privacy','accuracy','mobile','language']);
  const validAudit=audit&&Number.isInteger(audit.checked)&&audit.checked>=0&&audit.checked<=MAX_LIVE_ASSETS&&Number.isInteger(audit.failed)&&audit.failed>=0&&audit.failed<=audit.checked&&(!('recovered_on_retry'in audit)||(Number.isInteger(audit.recovered_on_retry)&&audit.recovered_on_retry>=0&&audit.recovered_on_retry<=audit.checked))&&Array.isArray(audit.results)&&audit.results.length===audit.checked&&audit.results.every(item=>item&&typeof item.asset==='string'&&/^[a-z0-9][a-z0-9._/-]*$/i.test(item.asset)&&typeof item.ok==='boolean'&&Number.isInteger(item.status)&&item.status>=0&&item.status<=599&&(!('details'in item)||(typeof item.details==='string'&&item.details.length<=500))&&(!('attempts'in item)||(Number.isInteger(item.attempts)&&item.attempts>=1&&item.attempts<=2))&&(!('duration_ms'in item)||(Number.isInteger(item.duration_ms)&&item.duration_ms>=0&&item.duration_ms<=12000))&&(!('fingerprint'in item)||(typeof item.fingerprint==='string'&&/^[a-f0-9]{8}$/.test(item.fingerprint)))&&(!('source_bytes'in item)||(Number.isInteger(item.source_bytes)&&item.source_bytes>=0&&item.source_bytes<=10000000)))&&audit.failed===audit.results.filter(item=>!item.ok).length&&(!('recovered_on_retry'in audit)||audit.recovered_on_retry===audit.results.filter(item=>item.ok&&item.attempts>1).length);
  const consistentResults=validAudit
    &&new Set(audit.results.map(item=>item.asset)).size===audit.results.length
    &&audit.results.every(item=>!item.ok||(item.status>=200&&item.status<300&&!item.failure_kind));
  if((status!==null&&!validAuditStatus(status))||!consistentResults||!allowedFocus.has(focus)){self.postMessage({type:'advisor-complete',ok:false,focus:allowedFocus.has(focus)?focus:'invalid',recommendations:[],summary:'Advisor rejected invalid or incomplete worker evidence.'});return;}
  const recommendations=[],issueIds=new Set(),categoryFor=title=>/language|glossary|translation/i.test(title)?'release-quality':/privacy|security|mask/i.test(title)?'privacy-security':/mobile|offline|interaction/i.test(title)?'experience':/source|rate|fact|watch|baseline/i.test(title)?'official-accuracy':/document|payslip|pension/i.test(title)?'customer-workflow':'release-quality',evidenceFor=title=>{const direct=audit.results.filter(item=>title.includes(item.asset)).map(item=>item.asset);if(direct.length)return direct;if(/language|glossary|translation/i.test(title))return ['home-copy.js','i18n/languages.json','i18n/glossary.json'];if(/privacy|security|mask/i.test(title))return ['privacy.html','terms.html','document-security-core.mjs'];if(/mobile|offline|interaction/i.test(title))return ['style.css','manifest.webmanifest','sw.js'];if(/source|rate|fact|watch|baseline/i.test(title))return ['data/rates.json','data/watch.json','data/source-baselines.json'];if(/document|payslip|pension/i.test(title))return ['payslip-check.html','pension-check.html','document-check.mjs'];return ['data/quality-status.json']},riskFor=priority=>priority==='P0'?'Release could expose a broken or unsafe customer path.':priority==='P1'?'The release decision could rely on incomplete or stale evidence.':'A customer-facing regression could remain undiscovered until manual use.',add=(priority,title,reason,action,doneWhen='A fresh worker or regression run records this check as passing.')=>{const base=(priority+'-'+title).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,72)||'advisor-action';let id=base,index=2;while(issueIds.has(id))id=`${base}-${index++}`;issueIds.add(id);recommendations.push({id,priority,category:categoryFor(title),title,reason,evidence:evidenceFor(title),risk_if_ignored:riskFor(priority),action,done_when:doneWhen})};
  const highImpactAssets=new Set([
    'document-security-core.mjs','privacy.html','document-check.mjs','data/rates.json',
    'calculator-core.mjs','payslip-evidence.mjs','pension-evidence.mjs'
  ]);
  const blockerOrder=item=>item.retry_after_ms>0?2:highImpactAssets.has(item.asset)?0:1;
  const failedResources=audit.results.filter(item=>!item.ok)
    .sort((first,second)=>blockerOrder(first)-blockerOrder(second));
  const wasDeferred=item=>item.failure_kind==='host-rate-limit'&&!item.attempts;
  const deferredResources=failedResources.filter(wasDeferred);
  for(const item of failedResources.filter(item=>!wasDeferred(item))){
    const action=item.failure_kind==='baseline-mismatch'
      ?'Compare the registry URL with the approved baseline for each named source. Verify the official source before updating either record, then rerun both checks.'
      :item.failure_kind==='tax-brackets'
      ?'Compare the tax brackets with Skatturinn’s published bands, correct the thresholds and rates, then rerun the calculator checks.'
      :item.failure_kind==='calculator-rates'
      ?'Verify the tax credit and pension assumptions against the published sources, repair the rates file, then rerun the calculator checks.'
      :item.failure_kind==='tax-source'
      ?'Check the published withholding figures against Skatturinn and restore the official source link before rerunning the audit.'
      :item.failure_kind==='tax-year'
      ?'Verify official rates for the current tax year, update the source data and calculator tests, then rerun the audit.'
      :item.failure_kind==='html-fallback'
      ?'Check the hosting fallback rules and restore the expected asset at this path, then rerun the website worker.'
      :item.failure_kind==='script-content-type'
      ?'Serve the JavaScript file with a JavaScript Content-Type on the host, then rerun the website worker.'
      :item.failure_kind==='stylesheet-content-type'
      ?'Serve the stylesheet with a text/css Content-Type on the host, then rerun the website worker.'
      :item.failure_kind==='release-asset-mismatch'
      ?'Deploy the files from the same verified release together. Allow the host cache to refresh before checking again.'
      :item.failure_kind==='release-checksums'
      ?'Rebuild the release so the quality record contains checksums for the deployed assets, then rerun the website worker.'
      :item.failure_kind==='official-source-url'
      ?'Replace the invalid URL with a direct HTTPS link on an approved official domain. Verify the registry and its baseline together.'
      :item.failure_kind==='language-metadata'
      ?'Restore the English and Icelandic language records and verify that additional translations still have the appropriate review status.'
      :item.failure_kind==='language-glossary'
      ?'Restore the missing English and Icelandic glossary entries, then check their meaning against the approved source text.'
      :item.failure_kind==='redirect'
      ?'Correct the hosting redirect so this resource is served directly from the expected URL, then rerun the website worker.'
      :item.retry_after_ms>0
      ?'Wait for the host retry window to expire, then rerun the failed resource.'
      :item.status===429
      ?'The host is limiting requests. Pause checks briefly, then retry the failed resource.'
      :item.status===0
      ?'Check connectivity and origin availability, then rerun the website worker.'
      :item.status>=500
        ?'Inspect the hosting incident or deployment and rerun the failed resource after service recovers.'
        :item.status>=400
          ?'Verify the deployment path and access settings, then rerun the failed resource.'
          :'Restore the required resource content or safety checks and rerun the website worker.';
    add('P0',`Repair ${item.asset}`,
      String(item.details||`Resource returned status ${item.status||'unavailable'}`).slice(0,180),action);
    if(item.failure_kind==='baseline-mismatch'||item.failure_kind==='official-source-url'){
      recommendations.at(-1).evidence=['data/watch.json','data/source-baselines.json'];
    }
  }
  if(deferredResources.length){
    add('P0','Resume deferred hosting checks',
      `The host asked for a pause before the worker could request ${deferredResources.length} required resource${deferredResources.length===1?'':'s'}.`,
      'Let the host retry window expire. The worker will retry the deferred resources when the Quality Center is active.',
      'Every deferred resource has a fresh successful response and the advisor records the resulting release decision.');
    recommendations.at(-1).evidence=deferredResources.map(item=>item.asset);
  }
  if(status?.critical_count>0)add('P0','Stop release for critical findings',`${status.critical_count} critical audit finding${status.critical_count===1?' is':'s are'} recorded.`,'Resolve every critical finding and rerun the full regression suite.');
  if(status&&(status.worker!=='embedded-browser'||status.publication!=='review-required')){
    add('P0','Restore the review policy','The bundled audit does not identify the website worker and required human review.','Restore the approved publication policy and rebuild the audit record.');
  }
  const ageHours=(Date.now()-new Date(status?.checked_at).getTime())/3600000;
  if(!status)add('P1','Restore bundled audit evidence','The bundled audit could not be loaded. Live check results are available for review.','Restore the bundled audit record and rerun the website check.');
  else if(!Number.isFinite(ageHours)||ageHours<0||ageHours>192)add('P1','Refresh stale audit evidence','The bundled audit timestamp is invalid, in the future, or older than eight days.','Create a fresh deterministic audit before any release decision.');
  const liveTimestamp=Date.parse(audit.evidence_since??audit.completed_at);
  const liveAgeMinutes=(Date.now()-liveTimestamp)/60000;
  const liveEvidenceStale=!Number.isFinite(liveAgeMinutes)||liveAgeMinutes<0||liveAgeMinutes>60;
  if(liveEvidenceStale)add('P1','Rerun the live website worker','The live browser evidence is invalid, from the future, or older than one hour.','Run all website checks again before relying on this advisor result.');
  if(status?.score<100)add('P1','Restore the quality score',`The current score is ${status.score}/100 with ${status.findings_count} finding${status.findings_count===1?'':'s'}.`,'Review the recorded findings and rerun the audit after fixes.');
  if(status?.pages_checked<20)add('P1','Expand page coverage',`Only ${status.pages_checked} public pages were included.`,'Include every public page in navigation, accessibility, offline and privacy checks.');
  const verified=new Set(audit.results.filter(item=>item.ok).map(item=>item.asset));
  const evidenceGroups={
    journeys:['app.html','payslip-check.html','pension-check.html','work-guide.html','take-home-calculator.html','quality-center.html','quality-center.js','quality-worker.js'],
    calculations:['calculator.js','calculator-core.mjs','iceland-rules.mjs','payslip-evidence.mjs','pension-evidence.mjs','pension-comparison.mjs'],
    document_safety:['document-check.mjs','document-intake-core.mjs','document-security-core.mjs','official-routing.mjs'],
    privacy_legal:['privacy.html','terms.html','nav.js','style.css'],
    official_sources:['data/rates.json','data/watch.json','data/source-baselines.json','data/quality-status.json'],
    offline_mobile:['manifest.webmanifest','sw.js','app-v2.js'],
    language:['home-copy.js','i18n/languages.json','i18n/glossary.json']
  };
  const coverage=Object.fromEntries(Object.entries(evidenceGroups).map(([group,assets])=>[group,{verified:assets.filter(asset=>verified.has(asset)).length,total:assets.length,complete:assets.every(asset=>verified.has(asset))}]));
  const incompleteGroups=Object.entries(coverage).filter(([,result])=>!result.complete);
  if(incompleteGroups.length)add('P1','Complete evidence coverage',`${incompleteGroups.length} of ${Object.keys(coverage).length} evidence areas are incomplete: ${incompleteGroups.map(([group,result])=>`${group.replaceAll('_',' ')} ${result.verified}/${result.total}`).join(', ')}.`,'Repair or rerun the missing resources before treating any incomplete area as release-ready.');
  const requiredEvidence={
    'data/rates.json':'dated tax and pension rates',
    'data/watch.json':'official-source registry',
    'data/source-baselines.json':'approved monitoring baselines',
    'calculator-core.mjs':'take-home calculation engine',
    'iceland-rules.mjs':'Iceland rules engine',
    'pension-evidence.mjs':'pension evidence engine',
    'document-check.mjs':'customer document workflow'
  };
  for(const [asset,label] of Object.entries(requiredEvidence))if(!verified.has(asset))add('P1',`Verify ${asset}`,`Release evidence is incomplete without the ${label}.`,'Run the website worker again, inspect the failed resource, and keep the human review gate in place.');
  const focusActions={release:['Complete release evidence','Release review requires representative scenario and device evidence.','Run the full release gate, retest one payslip and pension record, and record the human go/no-go decision.'],privacy:['Challenge privacy and security boundaries','Privacy review requires observing how the browser handles invalid files and clears or exports document data.','Try unsupported and oversized files, clear private data, inspect browser storage, and confirm exported reports are masked before sharing.'],accuracy:['Confirm dated official facts','Confirm the current rates and agreement terms against the official pages and the scheduled monitor report.','Run the live source monitor, verify changed tax, pension and union facts against primary sources, then require human approval.'],language:['Verify English and Icelandic text','Correct language metadata does not confirm that every screen switches cleanly or that payroll terminology is clear.','Switch both ways on the main and document screens, compare key glossary terms, and obtain native review for any additional translation.'],mobile:['Complete mobile and offline checks','Mobile review requires testing touch, keyboard, and offline behavior on representative devices.','Test iPhone-size and tablet layouts, keyboard focus, install, offline reload, return-online behavior and print/export.']};
  add('P2',...focusActions[focus]);
  add('P2','Run representative document checks','Check both customer document flows with representative records.','Retest one payslip and one pension record in English and Icelandic source view.');
  if(focus!=='mobile')add('P2','Complete interaction checks','Automated structure checks do not prove every device interaction works.','Verify mobile layout, keyboard navigation, offline reload, masking, copying and private-data clearing.');
  const counts=Object.fromEntries(['P0','P1','P2'].map(priority=>[
    priority,recommendations.filter(item=>item.priority===priority).length
  ]));
  const blocking=counts.P0;
  const ordered=recommendations.sort((a,b)=>a.priority.localeCompare(b.priority)).slice(0,9);
  const groups=Object.values(coverage);
  const completeGroups=groups.filter(group=>group.complete).length;
  const totalEvidence=groups.reduce((sum,group)=>sum+group.total,0);
  const verifiedEvidence=groups.reduce((sum,group)=>sum+group.verified,0);
  const coverageRatio=totalEvidence?verifiedEvidence/totalEvidence:0;
  const statusFresh=Number.isFinite(ageHours)&&ageHours>=0&&ageHours<=192;
  const liveFresh=!liveEvidenceStale;
  const deferredAssets=deferredResources.length;
  const attemptedFailures=audit.failed-deferredAssets;
  const confidence=Math.max(0,Math.min(100,Math.round(coverageRatio*70
    +(statusFresh?15:0)+(audit.failed===0&&liveFresh?15:0)-(blocking?50:0))));
  const complete=!counts.P1&&completeGroups===groups.length&&statusFresh&&liveFresh;
  const readiness=blocking?'blocked':complete?'review-ready':'evidence-incomplete';
  const decision=blocking?'release-blocked':complete?'human-review-required':'evidence-incomplete';
  const decision_reasons=[
    blocking?`${blocking} release blocker${blocking===1?'':'s'} remain.`:'No P0 release blocker was found.',
    ...(counts.P1?[`${counts.P1} important evidence action${counts.P1===1?' remains':'s remain'}.`]:[]),
    ...(deferredAssets?[`${deferredAssets} required resource${deferredAssets===1?' was':'s were'} deferred before a request was sent.`]:[]),
    `${completeGroups}/${groups.length} evidence areas are complete.`,
    statusFresh?'Bundled audit is within the freshness window.':'Bundled audit is stale or invalid.',
    liveFresh?'Live browser evidence is current.':'Live browser evidence must be rerun.'
  ];
  const evidence_summary={
    verified_assets:verifiedEvidence,required_assets:totalEvidence,failed_assets:audit.failed,
    attempted_failures:attemptedFailures,deferred_assets:deferredAssets,
    bundled_audit_age_hours:Number.isFinite(ageHours)?Math.round(ageHours*10)/10:null,
    live_audit_age_minutes:Number.isFinite(liveAgeMinutes)?Math.round(liveAgeMinutes):null
  };
  const passedAssets=audit.results.filter(item=>item.ok).length,retriedAssets=audit.results.filter(item=>item.ok&&item.attempts>1).map(item=>item.asset),slowAssets=audit.results.filter(item=>item.ok&&Number.isInteger(item.duration_ms)&&item.duration_ms>=3000).map(item=>item.asset);
  const recoveredAcrossRuns=Array.isArray(audit.recovered_across_runs)
    ?[...new Set(audit.recovered_across_runs)].filter(asset=>verified.has(asset))
    :[];
  const evidence_digest={
    confidence_scope:'website release evidence only',
    verified:[`${passedAssets}/${audit.checked} requested website resources passed their configured checks.`,`${completeGroups}/${Object.keys(coverage).length} release evidence areas are complete.`,statusFresh?'The bundled audit is inside its eight-day freshness window.':'The bundled audit is not current.',liveFresh?'The live browser evidence is inside its one-hour freshness window.':'The live browser evidence is not current.'],
    uncertainties:[
      'This browser review does not decide whether an individual payslip, tax result, union entitlement, or pension statement is legally or financially correct.',
      'The browser checked the site’s source configuration. Use the scheduled monitor report for checks against external official sources.',
      focus==='mobile'?'Physical-device Safari behavior still requires a human device check.':'Customer document layouts and device-specific behavior still require representative scenario checks.'
    ],
    observations:[
      ...(recoveredAcrossRuns.length?[`Recovered in a follow-up audit: ${recoveredAcrossRuns.join(', ')}.`]:[]),
      ...(retriedAssets.length?[`${retriedAssets.length} resource${retriedAssets.length===1?'':'s'} recovered on retry: ${retriedAssets.join(', ')}.`]:[]),
      ...(slowAssets.length?[`${slowAssets.length} resource${slowAssets.length===1?' was':'s were'} slow (3 seconds or more): ${slowAssets.join(', ')}.`]:[]),
      ...(attemptedFailures?[`${attemptedFailures} resource${attemptedFailures===1?'':'s'} failed and must remain blocked.`]:[]),
      ...(deferredAssets?[`${deferredAssets} queued resource${deferredAssets===1?' was':'s were'} deferred after a hosting limit and must still be checked.`]:[]),
      ...(!audit.failed?['No requested website resource failed.']:[])
    ],
    prohibited_claims:['Do not claim that every payslip or language is supported.','Do not claim underpayment, overpayment, tax liability, pension eligibility, or legal compliance from this website audit.','Do not publish changes automatically; human review remains required.']
  };
  const primary=ordered[0],decision_brief={state:decision,headline:blocking?(deferredAssets?'Release is blocked while required hosting checks are deferred.':'Release is blocked by verified failures.'):readiness==='review-ready'?'Automated website evidence is complete; human approval is still required.':'More evidence is required before a release decision.',because:decision_reasons,next_step:primary?.action||'Run the full release gate and record a human decision.',success_measure:primary?.done_when||'A fresh verification run passes without a release blocker.',evidence:primary?.evidence||[]};
  self.postMessage({type:'advisor-complete',ok:blocking===0,focus,counts,coverage,confidence,confidence_scope:evidence_digest.confidence_scope,evidence_summary,evidence_digest,decision_brief,readiness,decision,decision_reasons,next_issue_id:primary?.id||'',next_action:primary?.action||'',recommendations:ordered,summary:blocking?`Advisor found ${blocking} release-blocking action${blocking===1?'':'s'} for the ${focus} review. Website-evidence confidence: ${confidence}%.`:`Advisor produced ${ordered.length} prioritized ${focus} review actions with no P0 blocker. Evidence coverage: ${completeGroups}/${Object.keys(coverage).length} areas complete. Website-evidence confidence: ${confidence}%.`});
}

const MAX_AUDIT_BYTES=2000000;

async function releaseDigest(source){
  if(!globalThis.crypto?.subtle)return null;
  try{
    const bytes=new TextEncoder().encode(source.replace(/^\uFEFF/,''));
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
  }catch{return null}
}

async function readAuditResource(response){
  if(!response.body?.getReader){
    const source=await response.text();
    return {source,bytes:source.length};
  }
  const reader=response.body.getReader();
  const decoder=new TextDecoder();
  let bytes=0,source='';
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)return {source:source+decoder.decode(),bytes};
      bytes+=value.byteLength;
      if(bytes>MAX_AUDIT_BYTES){
        await reader.cancel();
        return {source:null,bytes:MAX_AUDIT_BYTES+1};
      }
      source+=decoder.decode(value,{stream:true});
    }
  }finally{reader.releaseLock()}
}

async function runLiveAudit(assets){
  const validAssets=Array.isArray(assets)&&assets.length>=1&&assets.length<=MAX_LIVE_ASSETS
    &&new Set(assets).size===assets.length
    &&assets.every(asset=>typeof asset==='string'&&!asset.includes('..')&&/^[a-z0-9][a-z0-9._/-]*$/i.test(asset));
  if(!validAssets){
    self.postMessage({type:'live-complete',ok:false,checked:0,failed:1,results:[],
      summary:'The requested asset list was rejected.'});
    return;
  }
  const startedAt=Date.now();
  const results=new Array(assets.length);
  const sourceRecords=new Map();
  const releaseDigests=new Map();
  let completed=0;
  let hostPauseUntil=0;
  async function check(index){
    const asset=assets[index],resourceStartedAt=Date.now();let ok=false,status=0,details='Resource unavailable',attempts=0,fingerprint='',source_bytes=0,retry_after_ms=0,failure_kind='';
    while(attempts<2&&!ok){
      const hostDelay=hostPauseUntil-Date.now();
      if(hostDelay>0){
        details='Check deferred because the host requested a pause';
        retry_after_ms=hostDelay;
        failure_kind='host-rate-limit';
        break;
      }
      attempts+=1;
      let retryDelay=200;
      const controller=new AbortController();
      const timeoutId=setTimeout(()=>controller.abort(),5000);
      try{
        const response=await fetch(asset,{
          cache:'no-store',
          redirect:'manual',
          signal:controller.signal,
          headers:{'X-NEX-Live-Audit':'1'}
        });
        status=response.status;
        if(!response.ok)await response.body?.cancel().catch(()=>{});
        if(response.type==='opaqueredirect'||(status>=300&&status<400)){
          failure_kind='redirect';
          details='Required resource redirects instead of serving the expected file';
          break;
        }
        if(response.ok){
          const type=response.headers?.get('content-type')||'';
          if(!asset.endsWith('.html')&&/^(?:text\/html|application\/xhtml\+xml)(?:\s*;|$)/i.test(type)){
            await response.body?.cancel().catch(()=>{});
            failure_kind='html-fallback';
            details='The host returned an HTML page instead of the required asset';
            break;
          }
          if(/\.m?js$/i.test(asset)&&!/^(?:application|text)\/(?:x-)?(?:java|ecma)script(?:\s*;|$)/i.test(type)){
            await response.body?.cancel().catch(()=>{});
            failure_kind='script-content-type';
            details='The host did not serve this script with a JavaScript Content-Type';
            break;
          }
          if(/\.css$/i.test(asset)&&!/^text\/css(?:\s*;|$)/i.test(type)){
            await response.body?.cancel().catch(()=>{});
            failure_kind='stylesheet-content-type';
            details='The host did not serve this stylesheet with a text/css Content-Type';
            break;
          }
          const {source,bytes}=await readAuditResource(response);
          source_bytes=bytes;
          if(source!==null)fingerprint=fingerprintSource(source);
          if(source_bytes>MAX_AUDIT_BYTES){
            details=`Resource is unexpectedly large (at least ${source_bytes} bytes)`;
            break;
          }
          const validation=validateResource(asset,source);
          ok=validation.ok;
          details=validation.details;
          failure_kind=validation.failure_kind||'';
          if(ok&&(asset==='data/watch.json'||asset==='data/source-baselines.json')){
            sourceRecords.set(asset,JSON.parse(source));
          }
          if(ok&&asset==='data/quality-status.json'){
            sourceRecords.set(asset,JSON.parse(source).asset_sha256);
          }else if(ok&&RELEASE_ASSETS.includes(asset)){
            releaseDigests.set(asset,await releaseDigest(source));
          }
          break;
        }
        details=response?`Resource returned HTTP ${status}`:'Resource check timed out';
        if(status===429||status===503){
          const retryAfter=response.headers?.get('Retry-After');
          if(retryAfter){
            const requestedDelay=/^\d+$/.test(retryAfter.trim())
              ?Number(retryAfter)*1000
              :Date.parse(retryAfter)-Date.now();
            if(requestedDelay>1000){
              retry_after_ms=Math.min(requestedDelay,86400000);
              hostPauseUntil=Math.max(hostPauseUntil,Date.now()+retry_after_ms);
              details+= ' · The host requested a later retry';
              break;
            }
            if(Number.isFinite(requestedDelay))retryDelay=Math.max(retryDelay,requestedDelay);
          }
        }else if(status>0&&status<500&&status!==408)break;
      }catch{
        status=0;
        details=controller.signal.aborted?'Resource check timed out':'Resource check could not complete';
      }finally{clearTimeout(timeoutId)}
      if(attempts<2&&retryDelay>0)await new Promise(resolve=>setTimeout(resolve,retryDelay));
    }
    const duration_ms=Math.max(0,Date.now()-resourceStartedAt);
    const result={asset,ok,status,details,duration_ms,
      ...(attempts?{attempts}:{}),
      ...(fingerprint?{fingerprint}:{}),...(source_bytes?{source_bytes}:{}),
      ...(retry_after_ms?{retry_after_ms}:{}),...(failure_kind?{failure_kind}:{})};
    results[index]=result;
    self.postMessage({type:'live-progress',completed:++completed,total:assets.length,...result});
  }
  let next=0;
  await Promise.all(Array.from({length:Math.min(4,assets.length)},async()=>{
    while(next<assets.length)await check(next++);
  }));
  const registry=sourceRecords.get('data/watch.json');
  const baselines=sourceRecords.get('data/source-baselines.json');
  if(registry&&baselines){
    const missing=registry.filter(item=>item.fingerprint_patterns?.length
      &&baselines[item.id]?.url?.replace(/\/$/,'')!==item.url.replace(/\/$/,''));
    if(missing.length){
      const result=results.find(item=>item.asset==='data/source-baselines.json');
      result.ok=false;
      result.failure_kind='baseline-mismatch';
      result.details=`Required baselines missing or bound to a different URL: ${missing.map(item=>item.id).join(', ')}`.slice(0,500);
      self.postMessage({type:'live-correction',asset:result.asset,details:result.details});
    }
  }
  const releaseChecksums=sourceRecords.get('data/quality-status.json');
  if(releaseChecksums){
    for(const result of results){
      if(!result.ok||!RELEASE_ASSETS.includes(result.asset))continue;
      const verified=releaseDigests.get(result.asset);
      if(verified===releaseChecksums[result.asset])continue;
      result.ok=false;
      result.failure_kind=verified?'release-asset-mismatch':'release-checksums';
      result.details=verified?'Asset does not match this release’s checksum':'Asset checksum could not be verified in this browser';
      self.postMessage({type:'live-correction',asset:result.asset,details:result.details});
    }
  }
  const failed=results.filter(item=>!item.ok).length,recovered_on_retry=results.filter(item=>item.ok&&item.attempts>1).length,ok=failed===0;
  const queued=results.filter(item=>item.failure_kind==='host-rate-limit'&&!item.attempts).length;
  const recoveredNote=recovered_on_retry?`; ${recovered_on_retry} recovered on retry`:'';
  const summary=ok?`Live website check passed for ${results.length} required resources${recoveredNote}.`
    :queued?`Live website check needs follow-up on ${failed} resources, including ${queued} deferred before a request was sent.`
    :`Live website check found ${failed} unavailable resource${failed===1?'':'s'}${recoveredNote}.`;
  self.postMessage({type:'live-complete',ok,checked:results.length,failed,recovered_on_retry,results,
    duration_ms:Math.max(0,Date.now()-startedAt),completed_at:new Date().toISOString(),summary});
}

function fingerprintSource(source){
  let hash=0x811c9dc5;
  for(let index=0;index<source.length;index++){hash^=source.charCodeAt(index);hash=Math.imul(hash,0x01000193)}
  return(hash>>>0).toString(16).padStart(8,'0');
}

function cleanHttpsLink(value){
  if(typeof value!=='string')return null;
  try{
    const url=new URL(value);
    return url.protocol==='https:'&&!url.port&&!url.username&&!url.password
      &&OFFICIAL_SOURCE_HOSTS.has(url.hostname.replace(/^www\./,''))?url:null;
  }catch{return null}
}

function validSourceRules(source){
  const validTerm=value=>typeof value==='string'&&value.trim().length>0;
  const terms=source.must_contain;
  if(!Array.isArray(terms)||!terms.length||!terms.every(group=>
    Array.isArray(group)?group.length>0&&group.every(validTerm):validTerm(group)))return false;
  const patterns=source.fingerprint_patterns;
  if(patterns===undefined)return true;
  return Array.isArray(patterns)&&patterns.every(pattern=>{
    if(!validTerm(pattern))return false;
    try{return !new RegExp(pattern,'iu').test('')}catch{return false}
  });
}

function validateResource(asset,source){
  if(typeof source!=='string'||source.length<2)return {ok:false,details:'Resource content is empty'};
  const required={
    'app.html':['Content-Security-Policy','<main','payslip-check.html','pension-check.html'],
    'payslip-check.html':['Content-Security-Policy','document-check.mjs','Start payslip check'],
    'pension-check.html':['Content-Security-Policy','document-check.mjs','Start pension check'],
    'work-guide.html':['Content-Security-Policy','take-home-calculator.html','payslip-guide.html'],
    'take-home-calculator.html':['Content-Security-Policy','data-net-form','calculator.js','Gross monthly salary'],
    'calculator.js':['calculateTakeHome','clearStaleResult','data-net-result','data/rates.json'],
    'calculator-core.mjs':['calculateTakeHome','calculateBracketTax','employerMandatory','typicalMatch'],
    'iceland-rules.mjs':['employeeRate:.04','employerRate:.115','monthlyCredit','supportedYears'],
    'payslip-evidence.mjs':['assessPayslipCompleteness','formatHoursDiary','Confirmed by payslip'],
    'pension-evidence.mjs':['analyzePensionEvidence','analyzeContributionMonths','employeeRate','employerRate'],
    'pension-comparison.mjs':['buildPensionComparison','renderPensionComparison','pensionOptionGuidance'],
    'document-check.mjs':['analyzePensionEvidence','analyzePayslip','maskedReportContent','Finish and clear private data'],
    'document-intake-core.mjs':['detectDocumentLanguageDetails','detectDocumentLanguage','inferIcelandicPayslipContext','Latin-script language (not identified)'],
    'document-security-core.mjs':['validateDocumentFile','decodeTextDocument','maskPrivate','BOM-marked UTF-16'],
    'official-routing.mjs':['getOfficialRoute','buildActionLetter','efling.is','vr.is'],
    'privacy.html':['Content-Security-Policy','not uploaded to NEX','not written to browser storage','No NEX account'],
    'terms.html':['Content-Security-Policy','free educational preview','does not prove underpayment','qualified professional'],
    'nav.js':['window.'+'local'+'Storage.getItem(key)','skip.href="#main-content"','QUALITY CENTER','staticTranslations'],
    'style.css':[':focus-visible','@media(prefers-reduced-motion:reduce)','@media print','.skip-link:focus'],
    'quality-center.html':['Content-Security-Policy','run-live-audit','quality-center.js'],
    'quality-center.js':['runAutomatedAudit','runLiveAudit','new Worker','advisor-review'],
    'quality-worker.js':['runLiveAudit','runAdvisor','validateResource','live-complete'],
    'app-v2.js':['serviceWorker.register','beforeinstallprompt','appinstalled','data-install'],
    'home-copy.js':['data-home-copy','nex-language','const copy=','Hladdu upp'],
    'sw.js':['const APP_SHELL=','quality-center.html','payslip-check.html']
  };
  if(required[asset]){const missing=required[asset].filter(marker=>!source.includes(marker));return missing.length?{ok:false,details:`Missing required marker: ${missing.join(', ')}`}:{ok:true,details:`Structure verified (${required[asset].length} checks)`}}
  try{
    const data=JSON.parse(source);
    if(asset==='data/rates.json'){
      const ok=data.jurisdiction==='Iceland'&&Number.isInteger(data.year)
        &&Array.isArray(data.withholding_tax?.brackets)&&data.withholding_tax.brackets.length>=3;
      if(!ok)return {ok:false,details:'Rates schema is incomplete'};
      const brackets=data.withholding_tax.brackets;
      const validBrackets=brackets.every((band,index)=>{
        const last=index===brackets.length-1;
        return Number.isSafeInteger(band?.from)&&band.from===(index?brackets[index-1]?.to:0)
          &&Number.isFinite(band.rate)&&band.rate>=0&&band.rate<=1
          &&(last?band.to===null:Number.isSafeInteger(band.to)&&band.to>band.from);
      });
      if(!validBrackets)return {ok:false,failure_kind:'tax-brackets',
        details:'Withholding bands must cover income from zero without gaps or overlaps, with valid rates and an open final band.'};
      const sourceUrl=cleanHttpsLink(data.withholding_tax.source_url);
      if(!sourceUrl||!['skatturinn.is','www.skatturinn.is'].includes(sourceUrl.hostname)){
        return {ok:false,failure_kind:'tax-source',details:'The withholding rates need a direct HTTPS link on Skatturinn’s official domain.'};
      }
      const currentYear=new Date(Date.now()).getUTCFullYear();
      if(data.year!==currentYear)return {ok:false,failure_kind:'tax-year',
        details:`Rates are for ${data.year}. The current tax year is ${currentYear}.`};
      const validRate=value=>Number.isFinite(value)&&value>=0&&value<=1;
      const credit=data.personal_tax_credit?.monthly;
      const caps=data.pension_tax_deductions,deductionSource=cleanHttpsLink(caps?.source_url);
      if(!Number.isSafeInteger(credit)||credit<0||!validRate(data.mandatory_pension?.employer_rate)
          ||!validRate(data.supplementary_pension?.typical_employer_match)
          ||!validRate(caps?.mandatory_max_rate)||!validRate(caps?.supplementary_max_rate)
          ||!['skatturinn.is','www.skatturinn.is'].includes(deductionSource?.hostname)){
        return {ok:false,failure_kind:'calculator-rates',
          details:'The rates file needs a valid tax credit, employer pension rate and official pension deduction limits.'};
      }
      return {ok:true,details:'Current-year rates file and source URL format checked'};
    }
    if(asset==='data/watch.json'){
      const ok=Array.isArray(data)&&data.length>=7&&new Set(data.map(item=>item?.id)).size===data.length
        &&data.every(item=>typeof item?.id==='string'&&/^[a-z0-9_-]+$/i.test(item.id)
          &&typeof item.label==='string'&&item.label.trim()&&validSourceRules(item));
      if(!ok)return {ok:false,details:'Official source registry is incomplete or has invalid matching rules'};
      if(data.some(item=>!cleanHttpsLink(item.url)))return {ok:false,failure_kind:'official-source-url',
        details:'The official source registry contains a URL outside approved HTTPS domains'};
      return {ok:true,details:`${data.length} configured monitoring entries checked`};
    }
    if(asset==='data/source-baselines.json'){
      const values=data&&typeof data==='object'&&!Array.isArray(data)?Object.entries(data):[];
      const ok=values.length>=6&&values.every(([id,item])=>item?.id===id&&/^[a-f0-9]{64}$/.test(item.fingerprint||''));
      if(!ok)return {ok:false,details:'Monitoring baselines are incomplete'};
      if(values.some(([,item])=>!cleanHttpsLink(item.url)))return {ok:false,failure_kind:'official-source-url',
        details:'A monitoring baseline contains a URL outside approved HTTPS domains'};
      return {ok:true,details:`${values.length} stored baseline records checked`};
    }
    if(asset==='data/quality-status.json'){
      const ok=validAuditStatus(data)&&data.worker==='embedded-browser'&&data.publication==='review-required';
      if(ok&&!RELEASE_ASSETS.every(name=>/^[a-f0-9]{64}$/.test(data.asset_sha256?.[name]||''))){
        return {ok:false,failure_kind:'release-checksums',details:'The release quality record is missing an asset checksum'};
      }
      return {ok,details:ok?'Audit metadata and human review gate verified':'Audit metadata or review gate is invalid'};
    }
    if(asset==='i18n/languages.json'){
      const entries=Array.isArray(data?.languages)?data.languages:[];
      const codes=entries.map(entry=>entry?.code);
      const supported=entries.filter(entry=>entry?.status==='published').map(entry=>entry.code);
      const ok=data?.source==='en'&&new Set(codes).size===codes.length
        &&supported.includes('en')&&supported.includes('is')
        &&entries.every(entry=>/^[a-z]{2,3}$/.test(entry?.code||'')&&typeof entry.name==='string'
          &&['published','needs_native_review'].includes(entry.status));
      return {ok,failure_kind:ok?'':'language-metadata',details:ok?'English and Icelandic language metadata verified':'Language metadata is incomplete or uses an invalid review status'};
    }
    if(asset==='i18n/glossary.json'){
      const terms=Array.isArray(data?.terms)?data.terms:[];
      const keys=terms.map(entry=>entry?.key);
      const essential=['personal_tax_credit','withholding_tax','pension_fund','trade_union','gross_pay','net_pay','supplementary_pension'];
      const ok=data?.source_language==='en'&&new Set(keys).size===keys.length
        &&essential.every(key=>keys.includes(key))
        &&terms.every(entry=>['en','is'].every(language=>typeof entry?.[language]==='string'&&entry[language].trim()));
      return {ok,failure_kind:ok?'':'language-glossary',details:ok?'English and Icelandic glossary terms verified':'Glossary is missing required bilingual terms or contains duplicate keys'};
    }
    if(asset==='manifest.webmanifest'){const ok=typeof data.name==='string'&&data.start_url?.includes('app.html')&&Array.isArray(data.icons)&&data.icons.length>=2;return {ok,details:ok?'Install manifest and icons verified':'Install manifest is incomplete'}}
  }catch{return {ok:false,details:'JSON content is invalid'}}
  return {ok:true,details:'Resource content verified'};
}
