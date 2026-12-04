const RATE_UNITS_PER_ONE=1_000_000;

// Integer rate units keep half-ISK ties from dropping below the rounding boundary.
function roundRate(amount,rate){
  const units=Math.round(rate*RATE_UNITS_PER_ONE);
  return Math.round(amount*units/RATE_UNITS_PER_ONE);
}

export function calculateBracketTax(taxableIncome,brackets){let tax=0;const lines=[];for(const bracket of brackets){const amount=Math.max(0,Math.min(taxableIncome,bracket.to??Infinity)-bracket.from);if(!amount)continue;const part=roundRate(amount,bracket.rate);tax+=part;lines.push({amount,rate:bracket.rate,tax:part})}return{tax,lines}}
export function calculateTakeHome(input,rates){
  const gross=Number(input.gross),creditUse=Number(input.creditUse)/100;
  const mandatory=Number(input.mandatory)/100,supplementary=Number(input.supplementary)/100,union=Number(input.union)/100;
  if(!Number.isFinite(gross)||gross<0||gross>100000000)throw Error('Enter a monthly gross salary between 0 and 100,000,000 ISK.');
  if(!Number.isFinite(creditUse)||creditUse<0||creditUse>1
      ||[mandatory,supplementary,union].some(value=>!Number.isFinite(value)||value<0||value>.2)
      ||mandatory+supplementary+union>=1)throw Error('One of the percentage fields is invalid or outside the supported calculator range.');

  const employeePension=roundRate(gross,mandatory),supplementaryPension=roundRate(gross,supplementary);
  const caps=rates.pension_tax_deductions;
  const deductiblePension=Math.min(employeePension,roundRate(gross,caps.mandatory_max_rate))
    +Math.min(supplementaryPension,roundRate(gross,caps.supplementary_max_rate));
  const pensionAboveTaxCap=employeePension+supplementaryPension-deductiblePension;
  const taxable=Math.max(0,gross-deductiblePension);
  const taxCalculation=calculateBracketTax(taxable,rates.withholding_tax.brackets);
  const credit=Math.min(taxCalculation.tax,roundRate(rates.personal_tax_credit.monthly,creditUse));
  const withholding=Math.max(0,taxCalculation.tax-credit),unionDues=roundRate(gross,union);
  const net=gross-employeePension-supplementaryPension-withholding-unionDues;
  const employerMandatory=roundRate(gross,rates.mandatory_pension.employer_rate);
  const typicalMatch=supplementary>0?roundRate(gross,rates.supplementary_pension.typical_employer_match):0;
  return {gross,creditUse,mandatory,supplementary,union,employeePension,supplementaryPension,deductiblePension,
    pensionAboveTaxCap,taxable,taxCalculation,credit,withholding,unionDues,net,employerMandatory,typicalMatch};
}

export function validatePublishedRates(rates,year=new Date().getUTCFullYear()){
  if(rates?.jurisdiction!=='Iceland'||rates.year!==year){
    throw Error('Verified rates for the current tax year are unavailable.');
  }
  const brackets=rates.withholding_tax?.brackets;
  const validBrackets=Array.isArray(brackets)&&brackets.length>=3&&brackets.every((band,index)=>{
    const last=index===brackets.length-1;
    return Number.isSafeInteger(band?.from)&&band.from===(index?brackets[index-1]?.to:0)
      &&Number.isFinite(band.rate)&&band.rate>=0&&band.rate<=1
      &&(last?band.to===null:Number.isSafeInteger(band.to)&&band.to>band.from);
  });
  const validRate=value=>Number.isFinite(value)&&value>=0&&value<=1;
  const credit=rates.personal_tax_credit?.monthly;
  const caps=rates.pension_tax_deductions;
  if(!validBrackets||!Number.isSafeInteger(credit)||credit<0
      ||!validRate(rates.mandatory_pension?.employer_rate)
      ||!validRate(rates.supplementary_pension?.typical_employer_match)
      ||!validRate(caps?.mandatory_max_rate)||!validRate(caps?.supplementary_max_rate)
      ||typeof rates.last_verified!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(rates.last_verified)){
    throw Error('The published rates file is incomplete or invalid.');
  }
  function officialLink(value,domain){
    let url;
    try{url=new URL(value)}catch{}
    if(url?.protocol!=='https:'||url.port||url.username||url.password
        ||![domain,`www.${domain}`].includes(url.hostname)){
      throw Error('An official source link in the rates file is invalid.');
    }
    return url.href;
  }
  return {
    tax:officialLink(rates.withholding_tax.source_url,'skatturinn.is'),
    credit:officialLink(rates.personal_tax_credit.source_url,'skatturinn.is'),
    pension:officialLink(rates.mandatory_pension.source_url,'lifeyrismal.is'),
    pensionDeductions:officialLink(caps.source_url,'skatturinn.is')
  };
}
