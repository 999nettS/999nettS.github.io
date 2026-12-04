const nexQualityStorage={getItem(key){try{return window.localStorage.getItem(key)}catch{return null}},setItem(key,value){try{window.localStorage.setItem(key,value)}catch{}},removeItem(key){try{window.localStorage.removeItem(key)}catch{}}};
(()=>{
  const byId=id=>document.getElementById(id);
  const officialSourceHosts=new Set([
    'skatturinn.is','lifeyrismal.is','vr.is','efling.is','sameyki.is','vinnurettur.asi.is','island.is'
  ]);
  let currentStatus=null,liveAudit=null,lastCompletedAudit=null,lastAdvisor=null,activeWorker=null,automationTimer=null,automationNextAt=0,automaticFailureRetries=0,checklistText='';
  let cancelAdvisor=()=>{};
  let cancelStatusWorker=()=>{};
  let cancelLiveAudit=()=>{};
  let interruptedAuditRetries=0;
  let statusRequest=null;
  let sourceCoverageRequest=null;
  let startupTimer=null;
  let waitingForOtherTab=false;
  let auditLocksUnavailable=false;
  let automaticLockPending=false;
  let localHostRetryAt=0;
  const AUTOMATION_INTERVAL_MS=15*60*1000,AUTOMATION_RETRY_MS=60*1000,MAX_AUTOMATIC_FAILURE_RETRIES=2,AUTOMATION_STORAGE_KEY='nex-quality-last-run',AUTOMATION_SNAPSHOT_KEY='nex-quality-integrity-snapshot';
  const requiredAssets=['app.html','payslip-check.html','pension-check.html','work-guide.html','take-home-calculator.html','privacy.html','terms.html','nav.js','style.css','calculator.js','calculator-core.mjs','iceland-rules.mjs','payslip-evidence.mjs','pension-evidence.mjs','pension-comparison.mjs','document-check.mjs','document-intake-core.mjs','document-security-core.mjs','official-routing.mjs','data/rates.json','data/watch.json','data/source-baselines.json','data/quality-status.json','manifest.webmanifest','sw.js','quality-center.html','quality-center.js','quality-worker.js','app-v2.js','home-copy.js','i18n/languages.json','i18n/glossary.json'];
  const releaseEvidence=['data/quality-status.json','app.html','payslip-check.html','pension-check.html',
    'calculator-core.mjs','document-check.mjs','payslip-evidence.mjs','pension-evidence.mjs',
    'take-home-calculator.html','calculator.js','data/rates.json','quality-center.js','quality-worker.js','style.css','sw.js'];
  const auditRevision=207;
  const workerUrl=`quality-worker.js?v=${auditRevision}`;
  const focusNames={release:'Release readiness',privacy:'Privacy + security',accuracy:'Official-source accuracy',mobile:'Mobile + offline',language:'Language and glossary'};
  const evidenceNames={journeys:'Customer journeys',calculations:'Calculations',document_safety:'Document safety',privacy_legal:'Privacy + legal',official_sources:'Official-source configuration',offline_mobile:'Offline + mobile',language:'Language and glossary'};
  const isIcelandic=()=>nexQualityStorage.getItem('nex-language')==='is';
  const icelandic={
    'Release readiness':'Útgáfustaða','Privacy + security':'Persónuvernd og öryggi','Official-source accuracy':'Nákvæmni opinberra heimilda','Mobile + offline':'Símar og notkun án nets','Language and glossary':'Tungumál og orðalisti',
    'Quality gate passed':'Gæðapróf staðist','Action required before release':'Aðgerða er þörf fyrir útgáfu','Website worker ready':'Vefstarfsmaður tilbúinn','Setup required':'Uppsetningar er þörf','Review required':'Yfirferð nauðsynleg','Publication policy unavailable':'Útgáfuregla ekki tiltæk','Quality status unavailable':'Gæðastaða ekki tiltæk','Needs verification':'Þarf staðfestingu','Embedded worker did not receive a valid record.':'Innbyggði starfsmaðurinn fékk ekki gilt yfirlit.','Ready in this browser':'Tilbúið í þessum vafra','Checklist ready · review required':'Gátlisti tilbúinn · yfirferð nauðsynleg','Status timestamp unavailable.':'Tímasetning stöðu er ekki tiltæk.','Embedded browser worker is not supported here.':'Innbyggður vafrastarfsmaður er ekki studdur hér.','Embedded worker returned an invalid response.':'Innbyggði starfsmaðurinn skilaði ógildu svari.','Embedded browser worker could not complete.':'Innbyggði vafrastarfsmaðurinn gat ekki lokið skoðun.','Embedded browser worker verified the quality record.':'Innbyggði vafrastarfsmaðurinn staðfesti gæðayfirlitið.','Embedded browser worker found a quality record that needs review.':'Innbyggði vafrastarfsmaðurinn fann gæðayfirlit sem þarf yfirferð.'
  };
  const translate=value=>isIcelandic()?(icelandic[value]||value):value;
  const text=(id,value)=>{const node=byId(id);if(node)node.textContent=translate(value)};
  const logActivity=(message,state='active')=>{
    const log=byId('quality-activity-log');
    if(!log)return;
    const following=log.scrollHeight-log.clientHeight-log.scrollTop<24;
    const item=document.createElement('li');
    item.dataset.state=state;
    item.textContent=message;
    log.append(item);
    if(following)log.scrollTop=log.scrollHeight;
  };
  const resetActivity=()=>{const log=byId('quality-activity-log');if(log){log.textContent='';logActivity(isIcelandic()?'Tilbúið að hefja einkarekna vefskoðun.':'Ready to start a private website check.','waiting')}};
  const storedAutomation=()=>{try{const value=JSON.parse(nexQualityStorage.getItem(AUTOMATION_STORAGE_KEY)||'null');return value&&Number.isFinite(value.completed_at)&&Number.isInteger(value.failed)?value:null}catch{return null}};
  const currentAutomation=()=>{
    const value=storedAutomation();
    if(value?.revision!==auditRevision)return null;
    const bundleDate=currentStatus?.checked_at;
    return bundleDate&&value.bundle_checked_at!==bundleDate?null:value;
  };
  const storedAuditSnapshot=()=>{try{const value=JSON.parse(nexQualityStorage.getItem(AUTOMATION_SNAPSHOT_KEY)||'null'),valid=value&&typeof value.completed_at==='string'&&Number.isInteger(value.checked)&&Number.isInteger(value.failed)&&Array.isArray(value.results)&&value.results.length===value.checked&&value.results.every(item=>item&&typeof item.asset==='string'&&typeof item.ok==='boolean'&&(!item.fingerprint||/^[a-f0-9]{8}$/.test(item.fingerprint)));return valid?value:null}catch{return null}};
  const saveAuditSnapshot=audit=>{const safe={completed_at:audit.completed_at,checked:audit.checked,failed:audit.failed,results:(audit.results||[]).map(({asset,ok,status,fingerprint,source_bytes})=>({asset,ok,status,...(fingerprint?{fingerprint,source_bytes}:{})}))};nexQualityStorage.setItem(AUTOMATION_SNAPSHOT_KEY,JSON.stringify(safe))};
  function renderAutomationStatus(){
    const node=byId('automation-status');
    if(!node)return;
    const previous=currentAutomation();
    const last=previous?new Date(previous.completed_at).toLocaleTimeString():null;
    const next=automationNextAt?new Date(automationNextAt).toLocaleTimeString():null;
    const is=isIcelandic();
    const state=!navigator.onLine?'offline':document.hidden?'hidden':activeWorker?'running':waitingForOtherTab?'other-tab':'scheduled';
    const labels=is?{
      offline:'Bíður eftir nettengingu',hidden:'Bíður eftir virkum flipa',running:'Skoðun í gangi','other-tab':'Skoðun í gangi í öðrum flipa'
    }:{
      offline:'Waiting for a connection',hidden:'Waiting for the tab to become active',running:'Check in progress','other-tab':'Another tab is running the check'
    };
    const parts=[is?'Sjálfvirk skoðun á 15 mínútna fresti':'Automatic every 15 minutes'];
    if(last)parts.push(`${is?'síðast':'last'} ${last}`);
    if(labels[state])parts.push(labels[state]);
    else if(next)parts.push(`${is?'næst':'next'} ${next}`);
    node.dataset.state=state;
    node.textContent=parts.join(' · ');
  }
  function scheduleAutomatedAudit(delay=AUTOMATION_INTERVAL_MS,retryFailed=false){
    clearTimeout(automationTimer);
    const safeDelay=Math.max(1000,Math.min(86400000,Number(delay)||AUTOMATION_INTERVAL_MS));
    automationNextAt=Date.now()+safeDelay;
    renderAutomationStatus();
    automationTimer=setTimeout(()=>runAutomatedAudit(retryFailed?'automatic failure retry':'scheduled',retryFailed),safeDelay);
  }
  function hostCooldownRemaining(now=Date.now()){
    const remaining=[localHostRetryAt,storedAutomation()?.host_retry_at]
      .map(value=>Number.isFinite(value)?value-now:0)
      .filter(value=>value>0&&value<=86400000);
    return Math.max(0,...remaining);
  }
  function runAutomatedAudit(reason='scheduled',retryFailed=false){
    if(automaticLockPending)return;
    const remaining=hostCooldownRemaining();
    if(remaining){
      scheduleAutomatedAudit(remaining,retryFailed);
      return;
    }
    if(document.hidden||!navigator.onLine||activeWorker){
      scheduleAutomatedAudit(AUTOMATION_RETRY_MS,retryFailed);
      return;
    }
    const failed=retryFailed?(liveAudit?.results||[]).filter(item=>!item.ok).map(item=>item.asset):[];
    const assets=failed.length?failed:requiredAssets;
    if(auditLocksUnavailable||!navigator.locks?.request){
      runLiveAudit(assets,failed.length>0,true,reason);
      return;
    }
    automaticLockPending=true;
    navigator.locks.request('nex-quality-auto-audit',{ifAvailable:true},lock=>{
      if(!lock){
        waitingForOtherTab=true;
        scheduleAutomatedAudit(AUTOMATION_RETRY_MS,retryFailed);
        return;
      }
      if(activeWorker||document.hidden||!navigator.onLine){
        scheduleAutomatedAudit(AUTOMATION_RETRY_MS,retryFailed);
        return;
      }
      const latestCooldown=hostCooldownRemaining();
      if(latestCooldown){
        scheduleAutomatedAudit(latestCooldown,retryFailed);
        return;
      }
      waitingForOtherTab=false;
      if(!retryFailed&&!liveAudit?.failed&&!interruptedAuditRetries){
        const previous=currentAutomation(),age=previous?Date.now()-previous.completed_at:Infinity;
        if(previous?.failed===0&&age>=0&&age<AUTOMATION_INTERVAL_MS){
          scheduleAutomatedAudit(AUTOMATION_INTERVAL_MS-age);
          return;
        }
      }
      return new Promise(release=>runLiveAudit(assets,failed.length>0,true,reason,release));
    }).catch(()=>{
      auditLocksUnavailable=true;
      waitingForOtherTab=false;
      scheduleAutomatedAudit(AUTOMATION_RETRY_MS,retryFailed);
    }).finally(()=>{automaticLockPending=false});
  }
  function resumeAutomation(reason){
    if(activeWorker)return;
    if(interruptedAuditRetries||liveAudit?.failed){
      if(Date.now()<automationNextAt)return;
      runAutomatedAudit(reason,Boolean(liveAudit?.failed));
      return;
    }
    const cooldown=hostCooldownRemaining();
    if(cooldown){
      scheduleAutomatedAudit(cooldown);
      return;
    }
    const previous=currentAutomation();
    const completedAt=Math.max(previous?.completed_at??0,Date.parse(liveAudit?.completed_at)||0);
    const age=completedAt?Date.now()-completedAt:Infinity;
    if(age<0||age>=AUTOMATION_INTERVAL_MS)runAutomatedAudit(reason);
    else scheduleAutomatedAudit(AUTOMATION_INTERVAL_MS-age);
  }
  function renderFocusOptions(){
    for(const option of byId('advisor-focus')?.options||[]){
      if(focusNames[option.value])option.textContent=translate(focusNames[option.value]);
    }
  }
  function renderEvidence(coverage,readiness='unknown'){
    const list=byId('advisor-coverage-list'),badge=byId('advisor-readiness');if(!list||!badge)return;
    list.textContent='';const entries=coverage&&typeof coverage==='object'?Object.entries(coverage):[];
    for(const [group,result] of entries){const item=document.createElement('li'),name=document.createElement('strong'),count=document.createElement('span');item.dataset.state=result?.complete?'pass':'incomplete';name.textContent=translate(evidenceNames[group]||group.replaceAll('_',' '));count.textContent=`${Number(result?.verified)||0}/${Number(result?.total)||0} verified`;item.append(name,count);list.append(item)}
    badge.dataset.state=readiness;badge.textContent=readiness==='review-ready'?'Evidence complete · human review required':readiness==='blocked'?'Release blocked':readiness==='evidence-incomplete'?'Evidence incomplete':'Waiting for evidence';
  }
  function compareAudits(previous,current){
    if(!previous)return {state:'baseline',recovered:[],regressed:[],summary:'Baseline captured for this tab.'};
    const before=new Map((previous.results||[]).map(item=>[item.asset,item])),after=new Map((current.results||[]).map(item=>[item.asset,item]));
    const recovered=[],regressed=[],changed=[];for(const [asset,item] of after){const prior=before.get(asset);if(prior?.ok===false&&item.ok)recovered.push(asset);if(prior?.ok===true&&!item.ok)regressed.push(asset);if(prior?.ok&&item.ok&&prior.fingerprint&&item.fingerprint&&prior.fingerprint!==item.fingerprint)changed.push(asset)}
    const state=regressed.length?'regressed':recovered.length?'improved':changed.length?'changed':'stable',summary=state==='regressed'?`${regressed.length} newly failed resource${regressed.length===1?'':'s'}.`:state==='improved'?`${recovered.length} resource${recovered.length===1?'':'s'} recovered.`:state==='changed'?`${changed.length} verified resource${changed.length===1?' has':'s have'} new content fingerprints.`:'No resource status or content fingerprint changed.';
    return {state,recovered,regressed,changed,summary};
  }
  function renderTrend(trend){const node=byId('worker-trend');if(!node)return;node.dataset.state=trend?.state||'unknown';node.textContent=trend?.summary||'No comparison available yet.'}
  function chooseAdvisorFocus(audit){
    const failures=(audit?.results||[]).filter(item=>!item.ok);
    const actionable=failures.filter(item=>!(item.retry_after_ms>0));
    const affected=failures.length?(actionable.length?actionable:failures).map(item=>item.asset)
      :audit?.trend?.changed||[];
    if(affected.some(asset=>/privacy|terms|document-security/.test(asset)))return 'privacy';
    if(affected.some(asset=>/rates|watch|baseline|iceland-rules|official-routing|calculator/.test(asset)))return 'accuracy';
    if(affected.some(asset=>/^(?:i18n\/|home-copy\.js$)/.test(asset)))return 'language';
    if(affected.some(asset=>/style|manifest|app-v2|sw\.js/.test(asset)))return 'mobile';
    return 'release';
  }
  async function loadSourceCoverage(){
    const list=byId('monitor-source-list'),summary=byId('monitor-source-summary');if(!list||!summary)return;
    sourceCoverageRequest?.abort();
    const request=new AbortController();
    sourceCoverageRequest=request;
    const deadline=setTimeout(()=>request.abort(),8000);
    const options={cache:'no-store',signal:request.signal};
    list.textContent='';
    try{
      const [watchResponse,baselineResponse]=await Promise.all([fetch('data/watch.json',options),fetch('data/source-baselines.json',options)]);
      if(!watchResponse.ok||!baselineResponse.ok)throw Error('coverage unavailable');
      const watch=await watchResponse.json(),baselines=await baselineResponse.json();
      if(sourceCoverageRequest!==request)return;
      if(!Array.isArray(watch)||watch.length<1
        ||watch.some(item=>typeof item?.id!=='string'||!/^[a-z0-9_-]+$/i.test(item.id)
          ||typeof item.label!=='string'||!item.label.trim()||typeof item.url!=='string')
        ||new Set(watch.map(item=>item.id)).size!==watch.length
        ||!baselines||typeof baselines!=='object'||Array.isArray(baselines))throw Error('invalid source configuration');
      const links=watch.map(item=>{
        const url=new URL(item.url);
        if(url.protocol!=='https:'||url.username||url.password||url.port
          ||!officialSourceHosts.has(url.hostname.replace(/^www\./,'')))throw Error('invalid source link');
        return url.href;
      });
      let approved=0,needsBaseline=0;
      watch.forEach((item,index)=>{
        const baseline=baselines?.[item.id];
        const hasBaseline=baseline?.id===item.id&&typeof baseline.url==='string'
          &&baseline.url.replace(/\/$/,'')===item.url.replace(/\/$/,'')
          &&typeof baseline.fingerprint==='string'&&/^[a-f0-9]{64}$/.test(baseline.fingerprint);
        const entry=document.createElement('li'),link=document.createElement('a'),state=document.createElement('span');
        if(hasBaseline)approved+=1;
        const missingBaseline=!hasBaseline&&Array.isArray(item.fingerprint_patterns)&&item.fingerprint_patterns.length>0;
        if(missingBaseline)needsBaseline+=1;
        link.href=links[index];link.target='_blank';link.rel='noopener noreferrer';link.textContent=item.label;
        state.textContent=hasBaseline
          ?(isIcelandic()?'Samþykkt viðmið':'Approved baseline')
          :missingBaseline?(isIcelandic()?'Viðmið vantar':'Baseline required')
          :(isIcelandic()?'Byggingarskoðun':'Structure check');
        state.dataset.state=hasBaseline?'approved':missingBaseline?'review':'structure';
        entry.append(link,state);list.append(entry);
      });
      summary.textContent=isIcelandic()?`${watch.length} opinberar heimildir · ${approved} með samþykktu breytingaviðmiði · birting alltaf handvirk`:`${watch.length} official sources · ${approved} with approved change baselines · publication always manual`;
      if(needsBaseline)summary.textContent+=isIcelandic()?` · ${needsBaseline} án nauðsynlegs viðmiðs`:` · ${needsBaseline} missing required baselines`;
    }catch(error){
      if(sourceCoverageRequest!==request)return;
      const invalidLink=error.message==='invalid source link';
      summary.textContent=isIcelandic()
        ?invalidLink?'Heimildaskráin inniheldur slóð utan samþykktra opinberra vefsvæða.':'Ekki tókst að staðfesta heimildaskrána.'
        :invalidLink?'The official-source registry contains a link outside the approved domains.':'The official-source registry could not be verified.';
      const entry=document.createElement('li');entry.textContent=isIcelandic()?'Skoðaðu uppsetningu áður en GitHub samstilling er virkjuð.':'Review the configuration before enabling GitHub synchronization.';list.append(entry);
    }finally{
      clearTimeout(deadline);
      if(sourceCoverageRequest===request)sourceCoverageRequest=null;
    }
  }
  const validStatus=value=>value&&Number.isFinite(value.score)&&Number.isInteger(value.pages_checked)&&Number.isInteger(value.findings_count)&&Number.isInteger(value.critical_count)&&typeof value.checked_at==='string';
  function runEmbeddedWorker(status){
    if(!('Worker' in window)){text('browser-worker-status','Embedded browser worker is not supported here.');return;}
    let worker;
    try{worker=new Worker(workerUrl)}catch{
      text('browser-worker-status','Embedded browser worker could not complete.');
      return;
    }
    const cancel=()=>{
      clearTimeout(deadline);
      worker.terminate();
      if(cancelStatusWorker===cancel)cancelStatusWorker=()=>{};
    };
    const finish=message=>{
      if(cancelStatusWorker!==cancel)return;
      cancel();
      if(!activeWorker&&!liveAudit)text('browser-worker-status',message);
    };
    const fail=()=>finish('Embedded browser worker could not complete.');
    const deadline=setTimeout(fail,10000);
    cancelStatusWorker=cancel;
    worker.addEventListener('message',event=>finish(event.data?.summary||'Embedded worker returned an invalid response.'),{once:true});
    worker.addEventListener('error',fail,{once:true});
    worker.addEventListener('messageerror',fail,{once:true});
    worker.postMessage({type:'audit-status',status});
  }
  function resetInteraction(){
    cancelStatusWorker();
    cancelLiveAudit();
    cancelAdvisor();
    liveAudit=null;lastCompletedAudit=storedAuditSnapshot();lastAdvisor=null;checklistText='';
    const progress=byId('live-audit-progress'),agent=byId('ask-agent'),exportButton=byId('export-quality-report'),jsonButton=byId('export-quality-json'),panel=byId('agent-output-panel');
    if(progress){progress.value=0;progress.max=requiredAssets.length;progress.hidden=true}
    if(agent)agent.disabled=true;if(exportButton)exportButton.disabled=true;if(jsonButton)jsonButton.disabled=true;if(panel)panel.hidden=true;const retry=byId('retry-failed-audit');if(retry)retry.disabled=true;
    text('agent-status','Waiting for worker evidence');text('advisor-evidence','Evidence coverage will appear after the worker finishes.');renderEvidence(null);renderTrend(null);resetActivity();
  }
  function runLiveAudit(assets=requiredAssets,retryOnly=false,automated=false,reason='manual',release=()=>{}){
    const button=byId('run-live-audit'),progress=byId('live-audit-progress'),agent=byId('ask-agent');
    if(!button||!progress||!('Worker' in window)){text('browser-worker-status','Embedded browser worker is not supported here.');release();return;}
    if(automated&&activeWorker){scheduleAutomatedAudit(AUTOMATION_RETRY_MS);release();return}
    if(!navigator.onLine){
      if(!automated)text('browser-worker-status',isIcelandic()
        ?'Vefskoðun þarf nettengingu. Tengstu og reyndu aftur.'
        :'Live checks need an internet connection. Reconnect and try again.');
      release();
      return;
    }
    const cooldown=hostCooldownRemaining();
    if(cooldown){
      const seconds=Math.ceil(cooldown/1000);
      if(!automated)text('browser-worker-status',isIcelandic()
        ?`Hýsingin bað um bið. Reyndu aftur eftir ${seconds} sekúndur.`
        :`The host requested a pause. Try again in ${seconds} seconds.`);
      scheduleAutomatedAudit(cooldown,retryOnly||Boolean(liveAudit?.failed));
      release();
      return;
    }
    const sourcePair=['data/watch.json','data/source-baselines.json'];
    if(retryOnly&&sourcePair.some(asset=>assets.includes(asset))){
      assets=[...new Set([...assets,...sourcePair])];
    }
    if(retryOnly&&releaseEvidence.some(asset=>assets.includes(asset))){
      assets=[...new Set([...assets,...releaseEvidence])];
    }
    cancelStatusWorker();
    cancelLiveAudit();
    if(!automated)interruptedAuditRetries=0;
    const previousAudit=retryOnly?liveAudit:null;if(!retryOnly){liveAudit=null;automaticFailureRetries=0}button.disabled=true;if(agent)agent.disabled=true;const retryButton=byId('retry-failed-audit');if(retryButton)retryButton.disabled=true;
    cancelAdvisor();
    const panel=byId('agent-output-panel');if(panel)panel.hidden=true;
    for(const id of ['export-quality-report','export-quality-json']){const control=byId(id);if(control)control.disabled=true}
    lastAdvisor=null;checklistText='';resetActivity();
    logActivity(automated?(isIcelandic()?`Sjálfvirk vefskoðun ræst (${reason}).`:`Automatic website check started (${reason}).`):(isIcelandic()?'Vefstarfsmaður ræstur.':'Website worker started.'));
    progress.hidden=false;progress.max=assets.length;progress.value=0;
    text('browser-worker-status',isIcelandic()?`Skoða 0 af ${assets.length} nauðsynlegum skrám…`:`Checking 0 of ${assets.length} ${retryOnly?'failed':'required'} resources…`);
    let worker;
    let deadline,progressDeadline;
    const finish=()=>{
      clearTimeout(deadline);
      clearTimeout(progressDeadline);
      worker?.terminate();
      if(activeWorker===worker)activeWorker=null;
      cancelLiveAudit=()=>{};
      button.disabled=false;
      renderAutomationStatus();
      release();
    };
    const fail=()=>{
      text('browser-worker-status',isIcelandic()?'Vefstarfsmaður lauk ekki skoðun.':'Website worker could not complete the check.');
      logActivity(isIcelandic()?'Vefskoðun stöðvaðist.':'Website check interrupted before completion.','fail');
      progress.hidden=true;
      finish();
      interruptedAuditRetries+=1;
      const time=new Date().toLocaleTimeString(isIcelandic()?'is-IS':undefined);
      text('worker-run-meta',isIcelandic()?`${time} · Skoðun stöðvaðist · ${interruptedAuditRetries} í röð`:`${time} · Check interrupted · ${interruptedAuditRetries} consecutive interruptions`);
      if(previousAudit){
        if(retryButton)retryButton.disabled=previousAudit.failed===0;
        if(agent)agent.disabled=previousAudit.checked===0;
      }
      scheduleAutomatedAudit(
        interruptedAuditRetries<=MAX_AUTOMATIC_FAILURE_RETRIES?AUTOMATION_RETRY_MS:AUTOMATION_INTERVAL_MS,
        Boolean(previousAudit?.failed)
      );
    };
    try{
      worker=new Worker(workerUrl);
      activeWorker=worker;
      renderAutomationStatus();
    }catch{
      fail();
      return;
    }
    function expectProgress(){
      clearTimeout(progressDeadline);
      progressDeadline=setTimeout(fail,15_000);
    }
    deadline=setTimeout(fail,90_000);
    expectProgress();
    cancelLiveAudit=finish;
    worker.addEventListener('message',event=>{
      if(activeWorker!==worker)return;
      const message=event.data||{};
      if(message.type==='live-correction'){
        logActivity(`! ${message.asset} — ${message.details}`,'fail');
      }
      if(message.type==='live-progress'){
        if(!Number.isInteger(message.completed)||message.completed<=progress.value||message.completed>assets.length)return;
        progress.value=message.completed;
        expectProgress();
        text('browser-worker-status',isIcelandic()?`Skoða ${message.completed} af ${message.total}: ${message.asset}`:`Checking ${message.completed} of ${message.total}: ${message.asset}`);
        const attemptNote=message.attempts>1?` · ${message.attempts} attempts`:'';const timingNote=Number.isFinite(message.duration_ms)?` · ${message.duration_ms} ms`:'';const integrityNote=message.fingerprint?` · ${message.source_bytes} bytes · ${message.fingerprint}`:'';
        logActivity(`${message.ok?'✓':'!'} ${message.asset} — ${message.details||(message.ok?(isIcelandic()?'staðfest':'verified'):(isIcelandic()?'þarf yfirferð':'needs review'))}${attemptNote}${timingNote}${integrityNote}`,message.ok?'pass':'fail');
      }
      if(message.type==='live-complete'){
        const results=message.results;
        if(!Array.isArray(results)||results.length!==assets.length||results.length!==message.checked
            ||!Number.isFinite(Date.parse(message.completed_at))
            ||results.some(item=>!item||typeof item.ok!=='boolean'||!assets.includes(item.asset)
              ||!Number.isInteger(item.status)||item.status<0||item.status>599
              ||(item.ok&&(item.status<200||item.status>=300||item.failure_kind)))
            ||new Set(results.map(item=>item.asset)).size!==results.length
            ||results.filter(item=>!item.ok).length!==message.failed
            ||message.ok!==(message.failed===0)){
          fail();
          return;
        }
        interruptedAuditRetries=0;
        let recoveredNow=[];
        if(retryOnly&&previousAudit){
          const replacements=new Map(message.results.map(item=>[item.asset,item]));
          const results=previousAudit.results.map(item=>replacements.get(item.asset)||item);
          recoveredNow=previousAudit.results
            .filter(item=>!item.ok&&replacements.get(item.asset)?.ok)
            .map(item=>item.asset);
          const currentlyVerified=new Set(results.filter(item=>item.ok).map(item=>item.asset));
          const recovered_across_runs=[...new Set([...(previousAudit.recovered_across_runs??[]),...recoveredNow])]
            .filter(asset=>currentlyVerified.has(asset));
          const failed=results.filter(item=>!item.ok).length;
          const recovered_on_retry=results.filter(item=>item.ok&&item.attempts>1).length;
          const evidence_since=results.length===replacements.size
            ?message.completed_at
            :previousAudit.evidence_since??previousAudit.completed_at;
          liveAudit={...message,results,checked:results.length,failed,recovered_on_retry,recovered_across_runs,evidence_since,ok:failed===0,
            summary:failed?`Retry finished; ${failed} resource${failed===1?'':'s'} still need review.`:`Retry passed; all ${results.length} required resources are verified.`};
        }else liveAudit=message;
        progress.value=message.checked;
        const trend=compareAudits(previousAudit||lastCompletedAudit,liveAudit);liveAudit.trend=trend;lastCompletedAudit=liveAudit;renderTrend(trend);
        if(recoveredNow.length){
          logActivity(isIcelandic()
            ?`Endurskoðun staðfesti ${recoveredNow.length} tilfelli sem brugðust áður.`
            :`Follow-up check recovered ${recoveredNow.length} previously failed resources.`,'pass');
        }
        renderCompletedAudit(liveAudit);
        if(retryButton)retryButton.disabled=liveAudit.failed<1;
        const now=Date.now();
        const freshHostDelays=message.results.map(item=>item.retry_after_ms)
          .filter(delay=>Number.isFinite(delay)&&delay>0&&delay<=86400000);
        const hostDelay=Math.max(hostCooldownRemaining(now),...freshHostDelays);
        localHostRetryAt=hostDelay?now+hostDelay:0;
        nexQualityStorage.setItem(AUTOMATION_STORAGE_KEY,JSON.stringify({
          completed_at:Date.parse(liveAudit.completed_at),failed:liveAudit.failed,revision:auditRevision,
          ...(currentStatus?.checked_at?{bundle_checked_at:currentStatus.checked_at}:{}),
          recovered_on_retry:liveAudit.recovered_on_retry||0,
          ...(hostDelay?{host_retry_at:localHostRetryAt}:{})
        }));
        saveAuditSnapshot(liveAudit);
        if(liveAudit.failed&&automaticFailureRetries<MAX_AUTOMATIC_FAILURE_RETRIES){
          automaticFailureRetries+=1;
          const delay=Math.max(AUTOMATION_RETRY_MS,hostDelay);
          scheduleAutomatedAudit(delay,true);
          const waitLabel=delay===60000?'one minute':`${Math.ceil(delay/1000)} seconds`;
          logActivity(`Automatic retry ${automaticFailureRetries} of ${MAX_AUTOMATIC_FAILURE_RETRIES} scheduled in ${waitLabel}.`,'waiting');
        }else{
          if(!liveAudit.failed)automaticFailureRetries=0;
          scheduleAutomatedAudit(Math.max(AUTOMATION_INTERVAL_MS,hostDelay));
        }
        if(agent)agent.disabled=message.checked<1;
        logActivity(message.ok?(isIcelandic()?'Starfsmaður afhenti staðfest gögn til ráðgjafans.':'Worker handed verified evidence to the advisor.'):(isIcelandic()?'Starfsmaður afhenti bilanagögn til ráðgjafans.':'Worker handed failure evidence to the advisor.'),message.ok?'pass':'fail');
        finish();if(message.checked>0)askAgent(true);
      }
    });
    worker.addEventListener('error',fail,{once:true});
    worker.addEventListener('messageerror',fail,{once:true});
    worker.postMessage({type:'live-audit',assets});
  }
  function retryFailedAudit(){const failed=(liveAudit?.results||[]).filter(item=>!item.ok).map(item=>item.asset);if(failed.length)runLiveAudit(failed,true)}
  function renderCompletedAudit(audit){
    const is=isIcelandic();
    const summary=is
      ?audit.failed
        ?`Vefskoðun fann ${audit.failed} af ${audit.checked} skrám sem þarfnast yfirferðar.`
        :`Vefskoðun staðist fyrir ${audit.checked} nauðsynlegar skrár.`
      :audit.summary||'Embedded worker returned an invalid response.';
    text('browser-worker-status',summary);
    const time=new Date(audit.completed_at).toLocaleTimeString(is?'is-IS':undefined);
    const recovered=audit.recovered_on_retry||0;
    const deferred=audit.results.filter(item=>item.failure_kind==='host-rate-limit'&&!item.attempts).length;
    const failed=audit.failed-deferred;
    const counts=is
      ?`${failed} mistókust · ${recovered} náðust í endurprófun${deferred?` · ${deferred} bíða`:''}`
      :`${failed} failed · ${recovered} recovered${deferred?` · ${deferred} deferred before request`:''}`;
    text('worker-run-meta',`${time} · ${audit.duration_ms} ms · ${counts}`);
  }
  async function loadStatus({preserveInteraction=false}={}){
    const refresh=byId('refresh-quality');if(refresh)refresh.disabled=true;
    statusRequest?.abort();
    clearTimeout(startupTimer);
    const request=new AbortController();
    statusRequest=request;
    const deadline=setTimeout(()=>request.abort(),8000);
    if(!preserveInteraction){
      resetInteraction();
      currentStatus=null;
    }
    try{
      const response=await fetch('data/quality-status.json',{cache:'no-store',signal:request.signal});
      if(!response.ok)throw new Error('status unavailable');
      const status=await response.json();
      if(statusRequest!==request)return;
      if(!validStatus(status))throw new Error('invalid status');
      const firstBundledStatus=!currentStatus;
      currentStatus=status;
      text('quality-score',String(Math.max(0,Math.min(100,status.score))));
      const checked=new Date(status.checked_at);
      const ageHours=(Date.now()-checked.getTime())/3600000;
      const ready=ageHours>=0&&ageHours<=192&&status.score>=90&&status.score<=100
        &&status.pages_checked>=20&&status.pages_checked<=1000&&status.critical_count===0
        &&status.findings_count>=0&&status.worker==='embedded-browser'&&status.publication==='review-required';
      text('quality-heading',ready?'Quality gate passed':'Action required before release');
      text('quality-summary',isIcelandic()?`${status.pages_checked} síður skoðaðar · ${status.findings_count} atriði · ${status.critical_count} alvarleg`:`${status.pages_checked} pages checked · ${status.findings_count} findings · ${status.critical_count} critical`);
      text('worker-status',status.worker==='embedded-browser'?'Website worker ready':'Setup required');
      text('release-status',status.publication==='review-required'?'Review required':'Publication policy unavailable');
      text('quality-time',Number.isNaN(checked.getTime())?'Status timestamp unavailable.':isIcelandic()?`Síðasta lokna úttekt: ${checked.toLocaleString('is-IS')}`:`Last completed audit: ${checked.toLocaleString()}`);
      if(!activeWorker&&!liveAudit)runEmbeddedWorker(status);
      if(firstBundledStatus&&liveAudit&&!activeWorker)askAgent(true);
    }catch{
      if(statusRequest!==request)return;
      text('quality-score','—');
      text('quality-time','Status timestamp unavailable.');
      text('quality-heading','Quality status unavailable');
      text('quality-summary',isIcelandic()?'Ekki tókst að staðfesta innbyggða stöðuyfirlitið. Forritið er áfram nothæft; staðfestu starfsmanninn áður en birt er.':'The bundled status record could not be validated. The app remains usable; verify the worker before publishing.');
      text('worker-status','Needs verification');
      if(!activeWorker&&!liveAudit){
        text('browser-worker-status','Embedded worker did not receive a valid record.');
      }
    }finally{
      clearTimeout(deadline);
      if(statusRequest===request){
        statusRequest=null;
        if(refresh)refresh.disabled=false;
        if(!preserveInteraction||(!activeWorker&&!liveAudit)){
          startupTimer=setTimeout(()=>resumeAutomation('startup'),350);
        }
      }
    }
  }
  function askAgent(automatic=false){
    const button=byId('ask-agent'),panel=byId('agent-output-panel'),output=byId('agent-output');
    if(!button||!panel||!output||!liveAudit||!('Worker' in window))return;
    const bundledAtReview=currentStatus;
    const focusControl=byId('advisor-focus');if(automatic&&focusControl)focusControl.value=chooseAdvisorFocus(liveAudit);const focus=focusControl?.value||'release';
    cancelAdvisor();
    lastAdvisor=null;
    checklistText='';
    panel.hidden=true;
    for(const id of ['export-quality-report','export-quality-json']){
      const control=byId(id);
      if(control)control.disabled=true;
    }
    renderEvidence(null);
    text('advisor-evidence','Evidence coverage will appear after the review finishes.');
    text('release-status','Review required');
    button.disabled=true;text('agent-status',isIcelandic()?'Ráðgjafi forgangsraðar staðfestum gögnum…':`Advisor is reviewing ${focusNames[focus]||focus}…`);
    let worker;
    try{worker=new Worker(workerUrl)}catch{
      button.disabled=false;
      text('agent-status','Embedded browser worker could not complete.');
      return;
    }
    const finish=()=>{
      clearTimeout(deadline);
      worker.terminate();
      cancelAdvisor=()=>{};
      button.disabled=false;
    };
    const fail=()=>{
      if(cancelAdvisor!==finish)return;
      text('agent-status','Embedded browser worker could not complete.');
      logActivity(isIcelandic()?'Ráðgjafi gat ekki lokið yfirferð.':'Advisor could not complete the evidence review.','fail');
      finish();
    };
    const deadline=setTimeout(fail,10000);
    cancelAdvisor=finish;
    worker.addEventListener('message',event=>{
      if(cancelAdvisor!==finish)return;
      const message=event.data||{};if(message.type!=='advisor-complete')return;
      lastAdvisor={...message,bundledAtReview};
      const recommendations=Array.isArray(message.recommendations)?message.recommendations:[],coverage=message.coverage&&typeof message.coverage==='object'?Object.entries(message.coverage):[],complete=coverage.filter(([,value])=>value?.complete).length;
      if(message.ok===false&&recommendations.length===0){
        const summary=isIcelandic()?'Ráðgjafi gat ekki staðfest gögnin. Keyrðu vefskoðun aftur.':'The advisor could not verify the evidence. Run the website check again.';
        lastAdvisor=null;
        checklistText='';
        for(const id of ['export-quality-report','export-quality-json']){
          const control=byId(id);
          if(control)control.disabled=true;
        }
        output.textContent=summary;
        panel.hidden=false;
        renderEvidence(null,'evidence-incomplete');
        text('advisor-evidence','Evidence coverage unavailable');
        text('agent-status',summary);
        text('release-status','Review required');
        logActivity(summary,'fail');
        finish();
        return;
      }
      const digest=message.evidence_digest&&typeof message.evidence_digest==='object'?message.evidence_digest:{},section=(title,items)=>Array.isArray(items)&&items.length?`${title}\n${items.map(item=>`- ${item}`).join('\n')}`:'';
      const totalActions=Object.values(message.counts||{}).reduce((sum,count)=>sum+(Number.isInteger(count)?count:0),0);
      const heading=`Focus: ${focusNames[message.focus]||message.focus||'Unknown'} · website-evidence confidence: ${Number.isFinite(message.confidence)?message.confidence:0}% · ${message.counts?.P0||0} blockers · ${message.counts?.P1||0} important · ${message.counts?.P2||0} follow-ups`+(totalActions>recommendations.length?` · showing ${recommendations.length} of ${totalActions} actions`:'');
      const digestText=[section('WHAT THE AI VERIFIED',digest.verified),section('WHAT REMAINS UNCERTAIN',digest.uncertainties),section('RUN OBSERVATIONS',digest.observations),section('CLAIMS THE AI MUST NOT MAKE',digest.prohibited_claims)].filter(Boolean).join('\n\n');
      const brief=message.decision_brief||{},briefText=`AGENT DECISION\n${brief.headline||'Evidence review completed.'}\nWhy: ${Array.isArray(brief.because)?brief.because.join(' '):'Review the evidence below.'}\nNext: ${brief.next_step||message.next_action||'Complete the next listed check.'}\nSuccess: ${brief.success_measure||'A fresh verification run passes.'}\nEvidence: ${Array.isArray(brief.evidence)&&brief.evidence.length?brief.evidence.join(', '):'No specific asset cited.'}`;
      checklistText=`${heading}\nConfidence scope: ${message.confidence_scope||'website release evidence only'}\nDecision: ${message.decision||'evidence-incomplete'}\nEvidence: ${complete}/${coverage.length} areas complete · ${message.evidence_summary?.verified_assets||0}/${message.evidence_summary?.required_assets||0} required assets verified · readiness: ${message.readiness||'unknown'}\n\n${briefText}\n\n${digestText}\n\nPRIORITIZED ACTIONS\n${recommendations.map((item,index)=>`${index+1}. [${item.priority}] ${item.title}\n   ID: ${item.id||'unassigned'} · Category: ${item.category||'review'}\n   Evidence: ${Array.isArray(item.evidence)&&item.evidence.length?item.evidence.join(', '):'No specific asset cited'}\n   Why: ${item.reason}\n   Risk if ignored: ${item.risk_if_ignored||'Required evidence could remain incomplete.'}\n   Action: ${item.action}\n   Done when: ${item.done_when||'A fresh verification run passes.'}`).join('\n')}`;
      output.textContent=recommendations.length?checklistText:(message.summary||'No advisor recommendations were produced.');panel.hidden=false;renderEvidence(message.coverage,message.readiness);text('advisor-evidence',coverage.length?`${complete}/${coverage.length} evidence areas complete · ${message.readiness||'review required'}`:'Evidence coverage unavailable');text('agent-status','Checklist ready · review required');text('release-status',message.decision==='release-blocked'?'Release blocked':'Review required');
      const exportButton=byId('export-quality-report'),jsonButton=byId('export-quality-json');if(exportButton)exportButton.disabled=recommendations.length<1;if(jsonButton)jsonButton.disabled=recommendations.length<1;
      logActivity(message.summary||'Advisor completed the evidence review.',message.ok?'pass':'fail');finish();
      if(!automatic)panel.scrollIntoView?.({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'nearest'});
    });
    worker.addEventListener('error',fail,{once:true});
    worker.addEventListener('messageerror',fail,{once:true});
    worker.postMessage({type:'advisor-review',status:bundledAtReview,audit:liveAudit,focus,automatic});
  }
  function exportQualityReport(){
    if(!liveAudit||!checklistText)return;
    const resources=(liveAudit.results||[]).map(item=>`- ${item.ok?'PASS':'FAIL'} ${item.asset} (status ${item.status||'unavailable'}; ${item.attempts||1} attempt${item.attempts===1?'':'s'}; ${item.duration_ms||0} ms): ${item.details||'No detail'}`).join('\n');
    const reviewedStatus=lastAdvisor?.bundledAtReview;
    const bundled=reviewedStatus
      ?`- Score: ${reviewedStatus.score}/100\n- Pages checked: ${reviewedStatus.pages_checked}\n- Findings: ${reviewedStatus.findings_count}\n- Critical: ${reviewedStatus.critical_count}`
      :'- Bundled audit unavailable';
    const report=`NEX website quality report\nGenerated: ${new Date().toISOString()}\n\nBundled audit\n${bundled}\n\nLive website worker\n- Latest run completed: ${liveAudit.completed_at}\n- Oldest evidence: ${liveAudit.evidence_since??liveAudit.completed_at}\n- Checked: ${liveAudit.checked}\n- Failed: ${liveAudit.failed}\n${resources}\n\nBrowser advisor checklist\n${checklistText}\n\nPrivacy: this report was created in the browser. It contains no uploaded customer document data.\nPublication: human review remains required.\n`;
    const url=URL.createObjectURL(new Blob([report],{type:'text/plain;charset=utf-8'})),link=document.createElement('a');
    link.href=url;link.download='nex-quality-report.txt';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function exportQualityJson(){
    if(!liveAudit||!lastAdvisor)return;
    const evidence={schema:'nex-quality-evidence-v3',generated_at:new Date().toISOString(),privacy:'No customer document or form data is included.',publication:'human-review-required',bundled_audit:lastAdvisor.bundledAtReview,worker:{completed_at:liveAudit.completed_at,evidence_since:liveAudit.evidence_since??liveAudit.completed_at,duration_ms:liveAudit.duration_ms,checked:liveAudit.checked,failed:liveAudit.failed,recovered_on_retry:liveAudit.recovered_on_retry||0,recovered_across_runs:liveAudit.recovered_across_runs??[],trend:liveAudit.trend,results:liveAudit.results},advisor:{focus:lastAdvisor.focus,confidence:lastAdvisor.confidence,confidence_scope:lastAdvisor.confidence_scope,evidence_summary:lastAdvisor.evidence_summary,evidence_digest:lastAdvisor.evidence_digest,decision_brief:lastAdvisor.decision_brief,readiness:lastAdvisor.readiness,decision:lastAdvisor.decision,decision_reasons:lastAdvisor.decision_reasons,counts:lastAdvisor.counts,coverage:lastAdvisor.coverage,next_issue_id:lastAdvisor.next_issue_id,next_action:lastAdvisor.next_action,recommendations:lastAdvisor.recommendations}};
    const url=URL.createObjectURL(new Blob([JSON.stringify(evidence,null,2)+'\n'],{type:'application/json'})),link=document.createElement('a');link.href=url;link.download='nex-quality-evidence.json';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  renderFocusOptions();
  byId('run-live-audit')?.addEventListener('click',()=>runLiveAudit());
  byId('retry-failed-audit')?.addEventListener('click',retryFailedAudit);
  byId('ask-agent')?.addEventListener('click',()=>askAgent(false));
  byId('advisor-focus')?.addEventListener('change',()=>{if(liveAudit)askAgent(false)});
  byId('export-quality-report')?.addEventListener('click',exportQualityReport);
  byId('export-quality-json')?.addEventListener('click',exportQualityJson);
  byId('refresh-quality')?.addEventListener('click',()=>loadStatus({
    preserveInteraction:Boolean(activeWorker||liveAudit)
  }));
  window.addEventListener('offline',renderAutomationStatus);
  window.addEventListener('online',()=>{renderAutomationStatus();resumeAutomation('back online')});
  window.addEventListener('storage',event=>{
    if(event.key!==AUTOMATION_STORAGE_KEY||!waitingForOtherTab||activeWorker||liveAudit?.failed)return;
    const previous=currentAutomation();
    const age=previous?Date.now()-previous.completed_at:Infinity;
    if(previous?.failed===0&&age>=0&&age<AUTOMATION_INTERVAL_MS){
      waitingForOtherTab=false;
      scheduleAutomatedAudit(AUTOMATION_INTERVAL_MS-age);
    }
  });
  document.addEventListener('visibilitychange',()=>{
    renderAutomationStatus();
    if(!document.hidden)resumeAutomation('tab active');
  });
  window.addEventListener('beforeunload',()=>{
    clearTimeout(automationTimer);
    clearTimeout(startupTimer);
    const pendingStatus=statusRequest;
    statusRequest=null;
    pendingStatus?.abort();
    const pendingCoverage=sourceCoverageRequest;
    sourceCoverageRequest=null;
    pendingCoverage?.abort();
    cancelStatusWorker();
    cancelLiveAudit();
    cancelAdvisor();
  });
  document.addEventListener('change',event=>{
    if(!event.target.matches?.('.language-control'))return;
    setTimeout(()=>{
      renderFocusOptions();
      renderAutomationStatus();
      if(liveAudit&&!activeWorker&&!interruptedAuditRetries)renderCompletedAudit(liveAudit);
      loadSourceCoverage();
      loadStatus({preserveInteraction:true});
    },0);
  });
  setTimeout(()=>{loadSourceCoverage();loadStatus()},150);
})();
