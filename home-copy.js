const nexHomeStorage={getItem(key){try{return window.localStorage.getItem(key)}catch{return null}},setItem(key,value){try{window.localStorage.setItem(key,value)}catch{}},removeItem(key){try{window.localStorage.removeItem(key)}catch{}}};
(()=>{
  const copy={
    en:{
      intro:'Upload an Icelandic payslip or pension record. NEX preserves the original, provides verified English explanations, and clearly separates evidence from uncertainty.',
      promise:'One clear check, with the original always visible.',
      explain_title:'Explain',
      explain_text:'See every visible line beside supported English labels and Iceland-specific explanations. Unreviewed languages are not presented as complete translations.',
      beta:'Free public beta: no payment, account, analytics, or document upload to NEX. Verified explanations are currently English; Icelandic source view keeps the original visible. No local model or external AI service is required.'
    },
    is:{
      intro:'Hladdu upp íslenskum launaseðli eða lífeyrisgögnum. NEX varðveitir frumritið, veitir staðfestar skýringar á ensku og aðgreinir gögn frá óvissu.',
      promise:'Ein skýr skoðun, þar sem frumritið er alltaf sýnilegt.',
      explain_title:'Útskýra',
      explain_text:'Sjáðu allar sýnilegar línur við hlið studdra enskra heita og skýringa fyrir Ísland. Óyfirfarin tungumál eru ekki sýnd sem fullgerð þýðing.',
      beta:'Ókeypis opin beta: engin greiðsla, skráning, greiningarmæling eða skjalaupphleðsla til NEX. Staðfestar skýringar eru nú á ensku; íslensk frumtextasýn heldur frumritinu sýnilegu. Ekkert staðbundið líkan eða ytri gervigreindarþjónusta er nauðsynleg.'
    }
  };
  function apply(){const language=nexHomeStorage.getItem('nex-language')==='is'?'is':'en';for(const node of document.querySelectorAll('[data-home-copy]')){const value=copy[language][node.dataset.homeCopy];if(value)node.textContent=value}}
  addEventListener('DOMContentLoaded',()=>{apply();document.querySelector('.language-control')?.addEventListener('change',()=>setTimeout(apply,0))});
})();
