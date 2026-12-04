import {calculateTakeHome,validatePublishedRates} from './calculator-core.mjs?v=3';

const form=document.querySelector('[data-net-form]');
const result=document.querySelector('[data-net-result]');
const resetButton=document.querySelector('[data-net-reset]');
const money=new Intl.NumberFormat('en-IS',{style:'currency',currency:'ISK',maximumFractionDigits:0});
const percent=new Intl.NumberFormat('en-IS',{style:'percent',maximumFractionDigits:2}).format;
let activeRatesRequest=null;
let displayedError=null;

function clearStaleResult(){
  activeRatesRequest?.abort();
  activeRatesRequest=null;
  displayedError=null;
  result.hidden=true;
  result.replaceChildren();
}

async function loadRates(signal){
  const response=await fetch('data/rates.json',{cache:'no-store',signal});
  if(!response.ok)throw Error('Rates could not be loaded.');
  const rates=await response.json();
  return {rates,sources:validatePublishedRates(rates)};
}

function showError(message,focus=true){
  displayedError=message;
  const is=document.documentElement.lang==='is';
  const heading=is?'Reiknivél ekki tiltæk':'Calculator unavailable';
  const explanation=is?'Ekkert mat var reiknað.':'No estimate was produced.';
  const label=is?'Opna reiknivél Skattsins':'Open the official Skatturinn calculator (Icelandic)';
  const icelandicMessages={
    'Verified rates for the current tax year are unavailable.':'Staðfest skatthlutföll fyrir núverandi ár eru ekki tiltæk.',
    'The published rates file is incomplete or invalid.':'Birta skattataflan er ófullnægjandi eða ógild.',
    'An official source link in the rates file is invalid.':'Slóð á opinbera heimild er ógild.',
    'Rates could not be loaded.':'Ekki tókst að sækja skatthlutföllin.',
    'The rates request took too long. Please try again.':'Of langan tíma tók að sækja skatthlutföllin. Reyndu aftur.'
  };
  result.hidden=false;
  result.innerHTML=`<h2>${heading}</h2><p data-calculator-error></p><p>${explanation} <a href="https://www.skatturinn.is/einstaklingar/reiknivelar/reiknivel-stadgreidslu/" hreflang="is" target="_blank" rel="noopener noreferrer">${label}</a></p>`;
  result.querySelector('[data-calculator-error]').textContent=is
    ?icelandicMessages[message]||'Ekki tókst að reikna áætlunina. Athugaðu innsláttinn og reyndu aftur.'
    :message;
  if(focus)result.focus();
}

form?.addEventListener('submit',async event=>{
  event.preventDefault();
  activeRatesRequest?.abort();
  const controller=new AbortController();
  activeRatesRequest=controller;
  displayedError=null;
  let timedOut=false;
  const timeout=setTimeout(()=>{
    timedOut=true;
    controller.abort();
  },10000);
  result.hidden=false;
  result.innerHTML='<p role="status">Calculating…</p>';
  try{
    const {rates,sources}=await loadRates(controller.signal);
    if(activeRatesRequest!==controller)return;
    const calculation=calculateTakeHome(Object.fromEntries(new FormData(form)),rates);
    const {gross,creditUse,supplementary,employeePension,supplementaryPension,deductiblePension,pensionAboveTaxCap,taxable,taxCalculation,withholding,unionDues,net,employerMandatory,typicalMatch}=calculation;
    const aboveLimit=pensionAboveTaxCap>0
      ? `${money.format(pensionAboveTaxCap)} is above the tax deduction limits used here and still reduces take-home pay.`
      : '';
    result.innerHTML=`<p class="eyebrow">ESTIMATED MONTHLY RESULT · ${rates.year}</p><h2>${money.format(net)} take-home pay</h2><div class="calculator-breakdown"><div><span>Gross salary</span><strong>${money.format(gross)}</strong></div><div><span>Mandatory pension</span><strong>− ${money.format(employeePension)}</strong></div><div><span>Supplementary pension</span><strong>− ${money.format(supplementaryPension)}</strong></div><div><span>Withholding tax</span><strong>− ${money.format(withholding)}</strong></div><div><span>Union dues</span><strong>− ${money.format(unionDues)}</strong></div></div><details><summary>Show calculation and assumptions</summary><ul><li>Taxable pay: ${money.format(taxable)} after an eligible pension deduction of ${money.format(deductiblePension)}. ${aboveLimit}</li><li>${taxCalculation.lines.map(line=>`${money.format(line.amount)} at ${percent(line.rate)} = ${money.format(line.tax)}`).join('</li><li>')}</li><li>Personal tax credit: ${percent(creditUse)} of ${money.format(rates.personal_tax_credit.monthly)}.</li><li>Estimated employer mandatory pension: ${money.format(employerMandatory)}.</li><li>${supplementary>0?`Possible employer supplementary match: ${money.format(typicalMatch)}. Confirm it in your agreement.`:'No supplementary pension entered.'}</li><li>Union dues use only the percentage you entered. NEX does not assume one union rate applies to everyone.</li><li>Municipality is not an input because published monthly withholding brackets use average municipal income tax. Final annual assessment can differ.</li></ul></details><div class="source-box"><strong>Official sources and verification</strong><a href="${sources.tax}" target="_blank" rel="noopener">Tax rates · Skatturinn</a><a href="${sources.credit}" target="_blank" rel="noopener">Personal tax credit · Skatturinn</a><a href="${sources.pension}" target="_blank" rel="noopener">Pension contributions · Lífeyrismál</a><a href="${sources.pensionDeductions}" target="_blank" rel="noopener">Pension tax deduction limits · Skatturinn</a><small>Rates last checked ${rates.last_verified}. Estimate only—not professional tax advice.</small></div><div class="result-actions"><button class="button secondary" type="button" data-print-estimate>Print estimate</button><a class="button" href="payslip-check.html">Compare with a payslip</a></div>`;
    result.querySelector('[data-print-estimate]')?.addEventListener('click',()=>window.print());
    result.focus();
  }catch(error){
    if(activeRatesRequest===controller){
      if(timedOut)showError('The rates request took too long. Please try again.');
      else if(error.name!=='AbortError')showError(error.message);
    }
  }finally{
    clearTimeout(timeout);
    if(activeRatesRequest===controller)activeRatesRequest=null;
  }
});

form?.addEventListener('input',clearStaleResult);
const submitButton=form?.querySelector('[type=submit]');
if(submitButton)submitButton.disabled=false;
document.addEventListener('change',event=>{
  if(displayedError&&event.target.matches?.('.language-control'))showError(displayedError,false);
});

resetButton?.addEventListener('click',()=>{
  clearStaleResult();
  form.reset();
  form.querySelector('input')?.focus();
});
