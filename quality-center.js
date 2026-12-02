const nexQualityStorage={getItem(key){try{return window.localStorage.getItem(key)}catch{return null}},setItem(key,value){try{window.localStorage.setItem(key,value)}catch{}},removeItem(key){try{window.localStorage.removeItem(key)}catch{}}};
(()=>{
  const byId=id=>document.getElementById(id);
  let currentStatus=null,liveAudit=null,lastCompletedAudit=null,lastAdvisor=null,activeWorker=null,automationTimer=null,automationNextAt=0,automaticFailureRetries=0,checklistText='';
  const AUTOMATION_INTERVAL_MS=15*60*1000,AUTOMATION_RETRY_MS=60*1000,MAX_AUTOMATIC_FAILURE_RETRIES=2,AUTOMATION_STORAGE_KEY='nex-quality-last-run',AUTOMATION_SNAPSHOT_KEY='nex-quality-integrity-snapshot';
  const requiredAssets=['app.html','payslip-check.html','pension-check.html','work-guide.html','take-home-calculator.html','privacy.html','terms.html','nav.js','style.css','calculator.js','calculator-core.mjs','iceland-rules.mjs','payslip-evidence.mjs','pension-evidence.mjs','document-check.mjs','document-intake-core.mjs','document-security-core.mjs','official-routing.mjs','data/rates.json','data/watch.json','data/source-baselines.json','data/quality-status.json','manifest.webmanifest','sw.js'];
  const focusNames={release:'Release readiness',privacy:'Privacy + security',accuracy:'Official-source accuracy',mobile:'Mobile + offline'};
  const evidenceNames={journeys:'Customer journeys',calculations:'Calculations',document_safety:'Document safety',privacy_legal:'Privacy + legal',official_sources:'Official sources',offline_mobile:'Offline + mobile'};
  const isIcelandic=()=>nexQualityStorage.getItem('nex-language')==='is';
  const icelandic={
    'Quality gate passed':'Gæðapróf staðist','Action required before release':'Aðgerða er þörf fyrir útgáfu','Website worker ready':'Vefstarfsmaður tilbúinn','Setup required':'Uppsetningar er þörf','Review required':'Yfirferð nauðsynleg','Publication policy unavailable':'Útgáfuregla ekki tiltæk','Quality status unavailable':'Gæðastaða ekki tiltæk','Needs verification':'Þarf staðfestingu','Embedded worker did not receive a valid record.':'Innbyggði starfsmaðurinn fékk ekki gilt yfirlit.','Ready in this browser':'Tilbúið í þessum vafra','Checklist ready · review required':'Gátlisti tilbúinn · yfirferð nauðsynleg','Status timestamp unavailable.':'Tímasetning stöðu er ekki tiltæk.','Embedded browser worker is not supported here.':'Innbyggður vafrastarfsmaður er ekki studdur hér.','Embedded worker returned an invalid response.':'Innbyggði starfsmaðurinn skilaði ógildu svari.','Embedded browser worker could not complete.':'Innbyggði vafrastarfsmaðurinn gat ekki lokið skoðun.','Embedded browser worker verified the quality record.':'Innbyggði vafrastarfsmaðurinn staðfesti gæðayfirlitið.','Embedded browser worker found a quality record that needs review.':'Innbyggði vafrastarfsmaðurinn fann gæðayfirlit sem þarf yfirferð.'
  };
  const translate=value=>isIcelandic()?(icelandic[value]||value):value;
  const text=(id,value)=>{const node=byId(id);if(node)node.textContent=translate(value)};
  const logActivity=(message,state='active')=>{const log=byId('quality-activity-log');if(!log)return;const item=document.createElement('li');item.dataset.state=state;item.textContent=message;log.append(item);item.scrollIntoView?.({block:'nearest'})};
  const resetActivity=()=>{const log=byId('quality-activity-log');if(log){log.textContent='';logActivity(isIcelandic()?'Tilbúið að hefja einkarekna vefskoðun.':'Ready to start a private website check.','waiting')}};
  const storedAutomation=()=>{try{const value=JSON.parse(nexQualityStorage.getItem(AUTOMATION_STORAGE_KEY)||'null');return value&&Number.isFinite(value.completed_at)&&Number.isInteger(value.failed)?value:null}catch{return null}};
  const storedAuditSnapshot=()=>{try{const value=JSON.parse(nexQualityStorage.getItem(AUTOMATION_SNAPSHOT_KEY)||'null'),valid=value&&typeof value.completed_at==='string'&&Number.isInteger(value.checked)&&Number.isInteger(value.failed)&&Array.isArray(value.results)&&value.results.length===value.checked&&value.results.every(item=>item&&typeof item.asset==='string'&&typeof item.ok==='boolean'&&(!item.fingerprint||/^[a-f0-9]{8}$/.test(item.fingerprint)));return valid?value:null}catch{return null}};
  const saveAuditSnapshot=audit=>{const safe={completed_at:audit.completed_at,checked:audit.checked,failed:audit.failed,results:(audit.results||[]).map(({asset,ok,status,fingerprint,source_bytes})=>({asset,ok,status,...(fingerprint?{fingerprint,source_bytes}:{})}))};nexQualityStorage.setItem(AUTOMATION_SNAPSHOT_KEY,JSON.stringify(safe))};
  function renderAutomationStatus(){const node=byId('automation-status');if(!node)return;const previous=storedAutomation(),last=previous?new Date(previous.completed_at).toLocaleTimeString():null,next=automationNextAt?new Date(automationNextAt).toLocaleTimeString():null;node.textContent=isIcelandic()?`Sjálfvirk skoðun á 15 mínútna fresti${last?` · síðast ${last}`:''}${next?` · næst ${next}`:''}`:`Automatic every 15 minutes${last?` · last ${last}`:''}${next?` · next ${next}`:''}`}
  function scheduleAutomatedAudit(delay=AUTOMATION_INTERVAL_MS,retryFailed=false){clearTimeout(automationTimer);const safeDelay=Math.max(1000,Math.min(AUTOMATION_INTERVAL_MS,Number(delay)||AUTOMATION_INTERVAL_MS));automationNextAt=Date.now()+safeDelay;renderAutomationStatus();automationTimer=setTimeout(()=>runAutomatedAudit(retryFailed?'automatic failure retry':'scheduled',retryFailed),safeDelay)}
  function runAutomatedAudit(reason='scheduled',retryFailed=false){if(document.hidden||!navigator.onLine||activeWorker){scheduleAutomatedAudit(AUTOMATION_RETRY_MS,retryFailed);return}const failed=retryFailed?(liveAudit?.results||[]).filter(item=>!item.ok).map(item=>item.asset):[];runLiveAudit(failed.length?failed:requiredAssets,failed.length>0,true,reason)}
  function resumeAutomation(reason){const previous=storedAutomation(),age=previous?Date.now()-previous.completed_at:Infinity;if(age>=AUTOMATION_INTERVAL_MS)runAutomatedAudit(reason);else scheduleAutomatedAudit(AUTOMATION_INTERVAL_MS-age)}
  function renderEvidence(coverage,readiness='unknown'){
    const list=byId('advisor-coverage-list'),badge=byId('advisor-readiness');if(!list||!badge)return;
    list.textContent='';const entries=coverage&&typeof coverage==='object'?Object.entries(coverage):[];
    for(const [group,result] of entries){const item=document.createElement('li'),name=document.createElement('strong'),count=document.createElement('span');item.dataset.state=result?.complete?'pass':'incomplete';name.textContent=evidenceNames[group]||group.replaceAll('_',' ');count.textContent=`${Number(result?.verified)||0}/${Number(result?.total)||0} verified`;item.append(name,count);list.append(item)}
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
  function chooseAdvisorFocus(audit){const affected=[...(audit?.results||[]).filter(item=>!item.ok).map(item=>item.asset),...(audit?.trend?.changed||[])];if(affected.some(asset=>/rates|watch|baseline|iceland-rules|official-routing/.test(asset)))return'accuracy';if(affected.some(asset=>/privacy|terms|document-security/.test(asset)))return'privacy';if(affected.some(asset=>/style|manifest|sw\.js/.test(asset)))return'mobile';return'release'}
  async function loadSourceCoverage(){
    const list=byId('monitor-source-list'),summary=byId('monitor-source-summary');if(!list||!summary)return;
    list.textContent='';
    try{
      const [watchResponse,baselineResponse]=await Promise.all([fetch('data/watch.json',{cache:'no-store'}),fetch('data/source-baselines.json',{cache:'no-store'})]);
      if(!watchResponse.ok||!baselineResponse.ok)throw Error('coverage unavailable');
      const watch=await watchResponse.json(),baselines=await baselineResponse.json();
      if(!Array.isArray(watch)||watch.length<1||watch.some(item=>!item.id||!item.label||!/^https:\/\//.test(item.url)))throw Error('invalid source registry');
      let approved=0;
      watch.forEach(item=>{
        const baseline=baselines[item.id],hasBaseline=Boolean(baseline?.fingerprint),entry=document.createElement('li'),link=document.createElement('a'),state=document.createElement('span');
        if(hasBaseline)approved+=1;
        link.href=item.url;link.target='_blank';link.rel='noopener noreferrer';link.textContent=item.label;
        state.textContent=hasBaseline?(isIcelandic()?'Samþykkt viðmið':'Approved baseline'):(isIcelandic()?'Byggingarskoðun':'Structure check');state.dataset.state=hasBaseline?'approved':'structure';
        entry.append(link,state);list.append(entry);
      });
      summary.textContent=isIcelandic()?`${watch.length} opinberar heimildir · ${approved} með samþykktu breytingaviðmiði · birting alltaf handvirk`:`${watch.length} official sources · ${approved} with approved change baselines · publication always manual`;
    }catch{
      summary.textContent=isIcelandic()?'Ekki tókst að staðfesta heimildaskrána.':'The official-source registry could not be verified.';
      const entry=document.createElement('li');entry.textContent=isIcelandic()?'Skoðaðu uppsetningu áður en GitHub samstilling er virkjuð.':'Review the configuration before enabling GitHub synchronization.';list.append(entry);
    }
  }
  const validStatus=value=>value&&Number.isFinite(value.score)&&Number.isInteger(value.pages_checked)&&Number.isInteger(value.findings_count)&&Number.isInteger(value.critical_count)&&typeof value.checked_at==='string';
  function runEmbeddedWorker(status){
    if(!('Worker' in window)){text('browser-worker-status','Embedded browser worker is not supported here.');return;}
    const worker=new Worker('quality-worker.js');
    const finish=message=>{text('browser-worker-status',message);worker.terminate();};
    worker.addEventListener('message',event=>finish(event.data?.summary||'Embedded worker returned an invalid response.'),{once:true});
    worker.addEventListener('error',()=>finish('Embedded browser worker could not complete.'),{once:true});
    worker.postMessage({type:'audit-status',status});
  }
  function resetInteraction(){
    liveAudit=null;lastCompletedAudit=storedAuditSnapshot();lastAdvisor=null;checklistText='';
    const progress=byId('live-audit-progress'),agent=byId('ask-agent'),exportButton=byId('export-quality-report'),jsonButton=byId('export-quality-json'),panel=byId('agent-output-panel');
    if(progress){progress.value=0;progress.max=requiredAssets.length;progress.hidden=true}
    if(agent)agent.disabled=true;if(exportButton)exportButton.disabled=true;if(jsonButton)jsonButton.disabled=true;if(panel)panel.hidden=true;const retry=byId('retry-failed-audit');if(retry)retry.disabled=true;
    text('agent-status','Waiting for worker evidence');text('advisor-evidence','Evidence coverage will appear after the worker finishes.');renderEvidence(null);renderTrend(null);resetActivity();
  }
  function runLiveAudit(assets=requiredAssets,retryOnly=false,automated=false,reason='manual'){
    const button=byId('run-live-audit'),progress=byId('live-audit-progress'),agent=byId('ask-agent');
    if(!button||!progress||!('Worker' in window)){text('browser-worker-status','Embedded browser worker is not supported here.');return;}
    if(automated&&activeWorker){scheduleAutomatedAudit(AUTOMATION_RETRY_MS);return}
    activeWorker?.terminate();const previousAudit=retryOnly?liveAudit:null;if(!retryOnly){liveAudit=null;automaticFailureRetries=0}button.disabled=true;if(agent)agent.disabled=true;const retryButton=byId('retry-failed-audit');if(retryButton)retryButton.disabled=true;
    const panel=byId('agent-output-panel');if(panel)panel.hidden=true;checklistText='';resetActivity();
    logActivity(automated?(isIcelandic()?`Sjálfvirk vefskoðun ræst (${reason}).`:`Automatic website check started (${reason}).`):(isIcelandic()?'Vefstarfsmaður ræstur.':'Website worker started.'));
    progress.hidden=false;progress.max=assets.length;progress.value=0;
    text('browser-worker-status',isIcelandic()?`Skoða 0 af ${assets.length} nauðsynlegum skrám…`:`Checking 0 of ${assets.length} ${retryOnly?'failed':'required'} resources…`);
    const worker=activeWorker=new Worker('quality-worker.js');
    const finish=()=>{button.disabled=false;worker.terminate();if(activeWorker===worker)activeWorker=null};
    worker.addEventListener('message',event=>{
      const message=event.data||{};
      if(message.type==='live-progress'){
        progress.value=message.completed;
        text('browser-worker-status',isIcelandic()?`Skoða ${message.completed} af ${message.total}: ${message.asset}`:`Checking ${message.completed} of ${message.total}: ${message.asset}`);
        const attemptNote=message.attempts>1?` · ${message.attempts} attempts`:'';const timingNote=Number.isFinite(message.duration_ms)?` · ${message.duration_ms} ms`:'';const integrityNote=message.fingerprint?` · ${message.source_bytes} bytes · ${message.fingerprint}`:'';
        logActivity(`${message.ok?'✓':'!'} ${message.asset} — ${message.details||(message.ok?(isIcelandic()?'staðfest':'verified'):(isIcelandic()?'þarf yfirferð':'needs review'))}${attemptNote}${timingNote}${integrityNote}`,message.ok?'pass':'fail');
      }
      if(message.type==='live-complete'){
        if(retryOnly&&previousAudit){const replacements=new Map(message.results.map(item=>[item.asset,item])),results=previousAudit.results.map(item=>replacements.get(item.asset)||item),failed=results.filter(item=>!item.ok).length;liveAudit={...message,results,checked:results.length,failed,ok:failed===0,summary:failed?`Retry finished; ${failed} resource${failed===1?'':'s'} still need review.`:`Retry passed; all ${results.length} required resources are verified.`}}else liveAudit=message;progress.value=message.checked;
        const trend=compareAudits(previousAudit||lastCompletedAudit,liveAudit);liveAudit.trend=trend;lastCompletedAudit=liveAudit;renderTrend(trend);
        text('browser-worker-status',liveAudit.summary||'Embedded worker returned an invalid response.');text('worker-run-meta',`${new Date(liveAudit.completed_at).toLocaleTimeString()} · ${liveAudit.duration_ms} ms · ${liveAudit.failed} failed · ${liveAudit.recovered_on_retry||0} recovered`);if(retryButton)retryButton.disabled=liveAudit.failed<1;
        nexQualityStorage.setItem(AUTOMATION_STORAGE_KEY,JSON.stringify({completed_at:Date.parse(liveAudit.completed_at),failed:liveAudit.failed,recovered_on_retry:liveAudit.recovered_on_retry||0}));saveAuditSnapshot(liveAudit);if(liveAudit.failed&&automaticFailureRetries<MAX_AUTOMATIC_FAILURE_RETRIES){automaticFailureRetries+=1;scheduleAutomatedAudit(AUTOMATION_RETRY_MS,true);logActivity(`Automatic retry ${automaticFailureRetries} of ${MAX_AUTOMATIC_FAILURE_RETRIES} scheduled in one minute.`,'waiting')}else{if(!liveAudit.failed)automaticFailureRetries=0;scheduleAutomatedAudit()}
        if(agent)agent.disabled=message.checked<1;
        logActivity(message.ok?(isIcelandic()?'Starfsmaður afhenti staðfest gögn til ráðgjafans.':'Worker handed verified evidence to the advisor.'):(isIcelandic()?'Starfsmaður afhenti bilanagögn til ráðgjafans.':'Worker handed failure evidence to the advisor.'),message.ok?'pass':'fail');
        finish();if(message.checked>0)askAgent(true);
      }
    });
    worker.addEventListener('error',()=>{text('browser-worker-status','Embedded browser worker could not complete.');finish();scheduleAutomatedAudit(AUTOMATION_RETRY_MS)},{once:true});
    worker.postMessage({type:'live-audit',assets});
  }
  function retryFailedAudit(){const failed=(liveAudit?.results||[]).filter(item=>!item.ok).map(item=>item.asset);if(failed.length)runLiveAudit(failed,true)}
  async function loadStatus(){
    const refresh=byId('refresh-quality');if(refresh)refresh.disabled=true;
    resetInteraction();
    try{
      const response=await fetch('data/quality-status.json',{cache:'no-store'});
      if(!response.ok)throw new Error('status unavailable');
      const status=await response.json();
      if(!validStatus(status))throw new Error('invalid status');
      currentStatus=status;
      text('quality-score',String(Math.max(0,Math.min(100,status.score))));
      text('quality-heading',status.critical_count===0?'Quality gate passed':'Action required before release');
      text('quality-summary',isIcelandic()?`${status.pages_checked} síður skoðaðar · ${status.findings_count} atriði · ${status.critical_count} alvarleg`:`${status.pages_checked} pages checked · ${status.findings_count} findings · ${status.critical_count} critical`);
      text('worker-status',status.worker==='embedded-browser'?'Website worker ready':'Setup required');
      text('release-status',status.publication==='review-required'?'Review required':'Publication policy unavailable');
      const checked=new Date(status.checked_at);
      text('quality-time',Number.isNaN(checked.getTime())?'Status timestamp unavailable.':isIcelandic()?`Síðasta lokna úttekt: ${checked.toLocaleString('is-IS')}`:`Last completed audit: ${checked.toLocaleString()}`);
      runEmbeddedWorker(status);
      setTimeout(()=>{if(!activeWorker)runLiveAudit(requiredAssets,false,true,'startup')},350);
    }catch{
      text('quality-heading','Quality status unavailable');
      text('quality-summary',isIcelandic()?'Ekki tókst að staðfesta innbyggða stöðuyfirlitið. Forritið er áfram nothæft; staðfestu starfsmanninn áður en birt er.':'The bundled status record could not be validated. The app remains usable; verify the worker before publishing.');
      text('worker-status','Needs verification');
      text('browser-worker-status','Embedded worker did not receive a valid record.');
    }finally{if(refresh)refresh.disabled=false;}
  }
  function askAgent(automatic=false){
    const button=byId('ask-agent'),panel=byId('agent-output-panel'),output=byId('agent-output');
    if(!button||!panel||!output||!currentStatus||!liveAudit||!('Worker' in window))return;
    const focusControl=byId('advisor-focus');if(automatic&&focusControl)focusControl.value=chooseAdvisorFocus(liveAudit);const focus=focusControl?.value||'release';
    button.disabled=true;text('agent-status',isIcelandic()?'Ráðgjafi forgangsraðar staðfestum gögnum…':`Advisor is reviewing ${focusNames[focus]||focus}…`);
    const worker=new Worker('quality-worker.js'),finish=()=>{worker.terminate();button.disabled=false};
    worker.addEventListener('message',event=>{
      const message=event.data||{};if(message.type!=='advisor-complete')return;lastAdvisor=message;
      const recommendations=Array.isArray(message.recommendations)?message.recommendations:[],coverage=message.coverage&&typeof message.coverage==='object'?Object.entries(message.coverage):[],complete=coverage.filter(([,value])=>value?.complete).length;
      const digest=message.evidence_digest&&typeof message.evidence_digest==='object'?message.evidence_digest:{},section=(title,items)=>Array.isArray(items)&&items.length?`${title}\n${items.map(item=>`- ${item}`).join('\n')}`:'';
      const heading=`Focus: ${focusNames[message.focus]||message.focus||'Unknown'} · website-evidence confidence: ${Number.isFinite(message.confidence)?message.confidence:0}% · ${message.counts?.P0||0} blockers · ${message.counts?.P1||0} important · ${message.counts?.P2||0} follow-ups`;
      const digestText=[section('WHAT THE AI VERIFIED',digest.verified),section('WHAT REMAINS UNCERTAIN',digest.uncertainties),section('RUN OBSERVATIONS',digest.observations),section('CLAIMS THE AI MUST NOT MAKE',digest.prohibited_claims)].filter(Boolean).join('\n\n');
      const brief=message.decision_brief||{},briefText=`AGENT DECISION\n${brief.headline||'Evidence review completed.'}\nWhy: ${Array.isArray(brief.because)?brief.because.join(' '):'Review the evidence below.'}\nNext: ${brief.next_step||message.next_action||'Complete the next listed check.'}\nSuccess: ${brief.success_measure||'A fresh verification run passes.'}\nEvidence: ${Array.isArray(brief.evidence)&&brief.evidence.length?brief.evidence.join(', '):'No specific asset cited.'}`;
      checklistText=`${heading}\nConfidence scope: ${message.confidence_scope||'website release evidence only'}\nDecision: ${message.decision||'evidence-incomplete'}\nEvidence: ${complete}/${coverage.length} areas complete · ${message.evidence_summary?.verified_assets||0}/${message.evidence_summary?.required_assets||0} required assets verified · readiness: ${message.readiness||'unknown'}\n\n${briefText}\n\n${digestText}\n\nPRIORITIZED ACTIONS\n${recommendations.map((item,index)=>`${index+1}. [${item.priority}] ${item.title}\n   ID: ${item.id||'unassigned'} · Category: ${item.category||'review'}\n   Evidence: ${Array.isArray(item.evidence)&&item.evidence.length?item.evidence.join(', '):'No specific asset cited'}\n   Why: ${item.reason}\n   Risk if ignored: ${item.risk_if_ignored||'Required evidence could remain incomplete.'}\n   Action: ${item.action}\n   Done when: ${item.done_when||'A fresh verification run passes.'}`).join('\n')}`;
      output.textContent=recommendations.length?checklistText:(message.summary||'No advisor recommendations were produced.');panel.hidden=false;renderEvidence(message.coverage,message.readiness);text('advisor-evidence',coverage.length?`${complete}/${coverage.length} evidence areas complete · ${message.readiness||'review required'}`:'Evidence coverage unavailable');text('agent-status','Checklist ready · review required');text('release-status',message.decision==='release-blocked'?'Release blocked':'Review required');
      const exportButton=byId('export-quality-report'),jsonButton=byId('export-quality-json');if(exportButton)exportButton.disabled=recommendations.length<1;if(jsonButton)jsonButton.disabled=recommendations.length<1;
      logActivity(message.summary||'Advisor completed the evidence review.',message.ok?'pass':'fail');finish();panel.scrollIntoView?.({behavior:'smooth',block:'nearest'});
    });
    worker.addEventListener('error',()=>{text('agent-status','Embedded browser worker could not complete.');logActivity(isIcelandic()?'Ráðgjafi gat ekki lokið yfirferð.':'Advisor could not complete the evidence review.','fail');finish()},{once:true});
    worker.postMessage({type:'advisor-review',status:currentStatus,audit:liveAudit,focus,automatic});
  }
  function exportQualityReport(){
    if(!currentStatus||!liveAudit||!checklistText)return;
    const resources=(liveAudit.results||[]).map(item=>`- ${item.ok?'PASS':'FAIL'} ${item.asset} (status ${item.status||'unavailable'}; ${item.attempts||1} attempt${item.attempts===1?'':'s'}; ${item.duration_ms||0} ms): ${item.details||'No detail'}`).join('\n');
    const report=`NEX website quality report\nGenerated: ${new Date().toISOString()}\n\nBundled audit\n- Score: ${currentStatus.score}/100\n- Pages checked: ${currentStatus.pages_checked}\n- Findings: ${currentStatus.findings_count}\n- Critical: ${currentStatus.critical_count}\n\nLive website worker\n- Checked: ${liveAudit.checked}\n- Failed: ${liveAudit.failed}\n${resources}\n\nBrowser advisor checklist\n${checklistText}\n\nPrivacy: this report was created in the browser. It contains no uploaded customer document data.\nPublication: human review remains required.\n`;
    const url=URL.createObjectURL(new Blob([report],{type:'text/plain;charset=utf-8'})),link=document.createElement('a');
    link.href=url;link.download='nex-quality-report.txt';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function exportQualityJson(){
    if(!currentStatus||!liveAudit||!lastAdvisor)return;
    const evidence={schema:'nex-quality-evidence-v3',generated_at:new Date().toISOString(),privacy:'No customer document or form data is included.',publication:'human-review-required',bundled_audit:currentStatus,worker:{completed_at:liveAudit.completed_at,duration_ms:liveAudit.duration_ms,checked:liveAudit.checked,failed:liveAudit.failed,recovered_on_retry:liveAudit.recovered_on_retry||0,trend:liveAudit.trend,results:liveAudit.results},advisor:{focus:lastAdvisor.focus,confidence:lastAdvisor.confidence,confidence_scope:lastAdvisor.confidence_scope,evidence_summary:lastAdvisor.evidence_summary,evidence_digest:lastAdvisor.evidence_digest,decision_brief:lastAdvisor.decision_brief,readiness:lastAdvisor.readiness,decision:lastAdvisor.decision,decision_reasons:lastAdvisor.decision_reasons,counts:lastAdvisor.counts,coverage:lastAdvisor.coverage,next_issue_id:lastAdvisor.next_issue_id,next_action:lastAdvisor.next_action,recommendations:lastAdvisor.recommendations}};
    const url=URL.createObjectURL(new Blob([JSON.stringify(evidence,null,2)+'\n'],{type:'application/json'})),link=document.createElement('a');link.href=url;link.download='nex-quality-evidence.json';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  byId('run-live-audit')?.addEventListener('click',()=>runLiveAudit());
  byId('retry-failed-audit')?.addEventListener('click',retryFailedAudit);
  byId('ask-agent')?.addEventListener('click',()=>askAgent(false));
  byId('advisor-focus')?.addEventListener('change',()=>{if(liveAudit&&currentStatus)askAgent(false)});
  byId('export-quality-report')?.addEventListener('click',exportQualityReport);
  byId('export-quality-json')?.addEventListener('click',exportQualityJson);
  byId('refresh-quality')?.addEventListener('click',loadStatus);
  window.addEventListener('online',()=>resumeAutomation('back online'));
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)resumeAutomation('tab active')});
  window.addEventListener('beforeunload',()=>clearTimeout(automationTimer));
  document.addEventListener('change',event=>{if(event.target.matches?.('.language-control'))setTimeout(()=>{loadSourceCoverage();loadStatus()},0)});
  setTimeout(()=>{loadSourceCoverage();loadStatus()},150);
})();
