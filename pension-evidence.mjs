function numberFrom(value){
  if(value===null||value===undefined||value==='')return null;
  const cleaned=String(value).trim().replace(/\s/g,'').replace(/[^0-9,.-]/g,'');
  if(!cleaned)return null;
  const normalized=/^-?\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(cleaned)
    ?cleaned.replace(/\./g,'').replace(',','.')
    :/^-?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(cleaned)
      ?cleaned.replace(/,/g,'')
      :cleaned.replace(',','.');
  const result=Number(normalized);
  return Number.isFinite(result)?result:null;
}

function amountAfter(text,patterns){
  for(const line of String(text||'').split(/\n/)){
    for(const pattern of patterns){
      const match=line.match(pattern);
      if(!match)continue;
      const tail=line.slice((match.index||0)+match[0].length);
      const amounts=[...tail.matchAll(/-?(?:\d{1,3}(?:[ .]\d{3})+|\d+)(?:[,.]\d+)?/g)].map(item=>numberFrom(item[0])).filter(item=>item!==null);
      if(amounts.length)return amounts.at(-1);
    }
  }
  return null;
}

function suppliedOrExtracted(value,text,patterns){
  const supplied=numberFrom(value);
  return supplied!==null?{value:supplied,source:'customer-supplied'}:{value:amountAfter(text,patterns),source:'document-extracted'};
}

// Some browser PDF text layers separate Icelandic glyphs from the rest of a
// word (for example, "I ð gjald" and "sjó ð félaga"). Repair only those
// distinctive split glyphs before matching labels; never alter the displayed
// source text or join ordinary words.
function repairSplitIcelandicGlyphs(value){
  return String(value||'').replace(/(\p{L})\s+([ðÐþÞýÝ])\s+(?=\p{L})/gu,'$1$2');
}

function comparison(actual,expected,tolerance=5){
  if(actual===null||expected===null)return {status:'missing',difference:null};
  const difference=Math.round(actual-expected);
  return {status:Math.abs(difference)<=tolerance?'match':'difference',difference};
}

const MONTHS={'jan':1,'january':1,'jan[uú]ar':1,'feb':2,'february':2,'febr[uú]ar':2,'mar':3,'march':3,'mars':3,'apr':4,'april':4,'apr[ií]l':4,'may':5,'ma[ií]':5,'jun':6,'june':6,'j[uú]n[ií]':6,'jul':7,'july':7,'j[uú]l[ií]':7,'aug':8,'august':8,'[aá]g[uú]st':8,'sep':9,'september':9,'okt':10,'oct':10,'october':10,'okt[oó]ber':10,'nov':11,'november':11,'n[oó]vember':11,'dec':12,'december':12,'desember':12};
function normalizePeriod(value){
  const text=String(value||'').trim().toLowerCase();if(!text)return null;
  let match=text.match(/\b(20\d{2})[-/.](0?[1-9]|1[0-2])\b/);if(match)return `${match[1]}-${match[2].padStart(2,'0')}`;
  match=text.match(/\b(0?[1-9]|1[0-2])[-/.](20\d{2})\b/);if(match)return `${match[2]}-${match[1].padStart(2,'0')}`;
  const year=text.match(/\b(20\d{2})\b/)?.[1];if(!year)return null;
  for(const [pattern,month] of Object.entries(MONTHS))if(new RegExp(`\\b${pattern}`).test(text))return `${year}-${String(month).padStart(2,'0')}`;
  return year;
}

function monthIndex(period){const [year,month]=period.split('-').map(Number);return year*12+month-1}
function periodFromIndex(index){return `${Math.floor(index/12)}-${String(index%12+1).padStart(2,'0')}`}
export function analyzeContributionMonths(value,asOfPeriod=null){
  const tokens=String(value||'').split(/[\n,;|]+/).map(item=>item.trim()).filter(Boolean),invalid=[];
  const periods=[];for(const token of tokens){const period=normalizePeriod(token);if(period&&/^20\d{2}-\d{2}$/.test(period))periods.push(period);else invalid.push(token)}
  const supplied=[...new Set(periods)].sort(),asOf=normalizePeriod(asOfPeriod),afterAsOf=asOf&&/^20\d{2}-\d{2}$/.test(asOf)?supplied.filter(period=>period>asOf):[],usable=afterAsOf.length?supplied.filter(period=>period<=asOf):supplied,missing=[];
  if(usable.length>1){const start=monthIndex(usable[0]),end=monthIndex(usable.at(-1)),span=end-start+1;if(span<=60){const present=new Set(usable);for(let index=start;index<=end;index++){const period=periodFromIndex(index);if(!present.has(period))missing.push(period)}}else return {supplied,usable,missing:[],invalid,afterAsOf,asOf,span,status:'range-too-wide'}}
  return {supplied,usable,missing,invalid,afterAsOf,asOf,span:usable.length?monthIndex(usable.at(-1))-monthIndex(usable[0])+1:0,status:invalid.length||afterAsOf.length?'review':'ok'};
}

export function analyzePensionEvidence(text,inputs={},rates={employeeRate:.04,employerRate:.115}){
  text=repairSplitIcelandicGlyphs(text);
  const appliedRates=rates&&Number.isFinite(rates.employeeRate)&&Number.isFinite(rates.employerRate)?rates:null;
  const gross=suppliedOrExtracted(inputs.pensionableGross,text,[/pensionable\s+(?:pay|salary|wages)/i,/(?:i[ðd]|[ilt][öo])gjaldsstofn/i,/stofn\s+til\s+l[ií]feyris/i,/gross\s+(?:pay|salary)/i]);
  const employee=suppliedOrExtracted(inputs.employeeContribution,text,[/employee\s+(?:pension\s+)?contribution/i,/(?:i[ðd]|[ilt][öo])gjald\s+sj[oó][ðd]f[eé]laga/i,/starfsm(?:aður|anns)[^\n]*l[ií]feyr/i]);
  const employer=suppliedOrExtracted(inputs.employerContribution,text,[/employer\s+(?:pension\s+)?contribution/i,/m[oó]tframlag/i,/framlag\s+launagrei[ðd]anda/i]);
  const payslipEmployee=numberFrom(inputs.payslipEmployee);
  const payslipEmployer=numberFrom(inputs.payslipEmployer);
  const supplementaryEmployee=suppliedOrExtracted(inputs.supplementaryEmployee,text,[/employee\s+supplementary/i,/s[eé]reign[^\n]*(?:starfsm|launam)/i]);
  const supplementaryEmployer=suppliedOrExtracted(inputs.supplementaryEmployer,text,[/employer\s+supplementary/i,/m[oó]tframlag[^\n]*s[eé]reign/i]);
  const statementPeriod=normalizePeriod(inputs.statementPeriod)||normalizePeriod(text.match(/(?:statement|contribution|payment|t[ií]mabil|m[aá]nu[ðd]ur|dagsetning)[^\n]{0,40}/i)?.[0]);
  const payslipPeriod=normalizePeriod(inputs.payslipPeriod);
  const periodCheck=!statementPeriod||!payslipPeriod?'missing':statementPeriod===payslipPeriod?'match':'difference';
  const contributionMonths=analyzeContributionMonths(inputs.contributionMonths,statementPeriod);
  const expectedEmployee=gross.value===null||!appliedRates?null:Math.round(gross.value*appliedRates.employeeRate);
  const expectedEmployer=gross.value===null||!appliedRates?null:Math.round(gross.value*appliedRates.employerRate);
  const expectedCombined=gross.value===null?null:expectedEmployee+expectedEmployer;
  const employeeRateCheck=comparison(employee.value,expectedEmployee);
  const employerRateCheck=comparison(employer.value,expectedEmployer);
  const payslipEmployeeCheck=comparison(employee.value,payslipEmployee);
  const payslipEmployerCheck=comparison(employer.value,payslipEmployer);
  const detected=[gross,employee,employer].filter(item=>item.value!==null).length;
  const rateDiscrepancies=[employeeRateCheck,employerRateCheck].filter(item=>item.status==='difference').length;
  const payslipDiscrepancies=periodCheck==='match'?[payslipEmployeeCheck,payslipEmployerCheck].filter(item=>item.status==='difference').length:0;
  const discrepancies=rateDiscrepancies+payslipDiscrepancies;
  return {
    gross,employee,employer,payslipEmployee,payslipEmployer,supplementaryEmployee,supplementaryEmployer,statementPeriod,payslipPeriod,periodCheck,contributionMonths,
    expectedEmployee,expectedEmployer,expectedCombined,employeeRateCheck,employerRateCheck,payslipEmployeeCheck,payslipEmployerCheck,
    rates:appliedRates,detected,discrepancies,rateDiscrepancies,payslipDiscrepancies,
    completeness:Math.round(detected/3*100),
    canAssessRates:Boolean(appliedRates)&&gross.value!==null&&employee.value!==null&&employer.value!==null,
    hasCoreFigures:gross.value!==null&&employee.value!==null&&employer.value!==null,
    hasPayslipComparison:payslipEmployee!==null||payslipEmployer!==null
  };
}

export {numberFrom};
