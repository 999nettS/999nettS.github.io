function numberFrom(value){
  if(value===null||value===undefined||value==='')return null;
  const amount=String(value).trim().replace(/^−/,'-').match(/^([+-]?\d[\d., \u00a0\u202f]*)\s*(?:ISK|kr\.?)?$/i);
  if(!amount)return null;
  const cleaned=amount[1].replace(/^\+/,'').replace(/\s/g,'');
  const normalized=/^-?\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(cleaned)
    ?cleaned.replace(/\./g,'').replace(',','.')
    :/^-?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(cleaned)
      ?cleaned.replace(/,/g,'')
      :cleaned.replace(',','.');
  const result=Number(normalized);
  return Number.isFinite(result)?result:null;
}

function amountAfter(text,patterns){
  const candidates=new Set(),totals=new Set();
  for(const line of String(text||'').split(/\n/)){
    for(const pattern of patterns){
      const match=line.match(pattern);
      if(!match)continue;
      const tail=line.slice((match.index||0)+match[0].length);
      const amounts=[...tail.matchAll(/-?(?:\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{1,3}(?:[ \u00a0]\d{3})+(?:[,.]\d+)?|\d+(?:[,.]\d+)?)/g)]
        .filter(item=>!/^\s*%/.test(tail.slice(item.index+item[0].length)))
        .map(item=>numberFrom(item[0])).filter(item=>item!==null);
      if(amounts.length===1){
        const isTotal=/\b(?:total|samtals|alls)\b|heildar(?:i[ðd]gjald|framlag)/i.test(line);
        (isTotal?totals:candidates).add(amounts[0]);
      }
    }
  }
  const relevant=totals.size?totals:candidates;
  return relevant.size===1?[...relevant][0]:null;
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
const isMonth=value=>/^20\d{2}-\d{2}$/.test(value||'');
function normalizePeriod(value){
  const text=String(value||'').trim().toLowerCase();if(!text)return null;
  const years=new Set(text.match(/\b20\d{2}\b/g));
  if(years.size!==1)return null;
  const [year]=years;
  const months=new Set();
  for(const [,leading,trailing] of text.matchAll(/\b(?:20\d{2}[-/.](0?[1-9]|1[0-2])|(0?[1-9]|1[0-2])[-/.]20\d{2})\b/g)){
    months.add(Number(leading||trailing));
  }
  for(const [pattern,month] of Object.entries(MONTHS)){
    if(new RegExp(`(?<!\\p{L})${pattern}(?!\\p{L})`,'u').test(text))months.add(month);
  }
  return months.size===1?`${year}-${String([...months][0]).padStart(2,'0')}`:year;
}

export function detectPensionPeriod(text){
  const lines=repairSplitIcelandicGlyphs(text).split('\n');
  const explicit=/^\s*(?:(?:(?:pension\s+)?statement\s+|contribution\s+)?period|contribution\s+month|t[ií]mabil|i[ðd]gjaldam[aá]nu[ðd]ur|m[aá]nu[ðd]ur)(?=[\s:.,–—-]|$)/i;
  const periodLine=lines.find(line=>explicit.test(line));
  if(periodLine)return normalizePeriod(periodLine);
  const candidates=lines.filter(line=>/^\s*(?:(?:pension\s+)?statement\b(?!\s+(?:date|issued)\b)|(?:l[ií]feyris|i[ðd]gjalda?)yfirlit\b)/i.test(line))
    .map(line=>normalizePeriod(line));
  return candidates.find(isMonth)||candidates.find(Boolean)||null;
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
  const mandatoryText=text.split('\n').filter(line=>!/(?:supplementary|s[eé]reign|vi[ðd]b[oó]tar(?:l[ií]feyr|sparna[ðd])|l[ií]feyrisauki)/i.test(line)).join('\n');
  const appliedRates=rates&&Number.isFinite(rates.employeeRate)&&Number.isFinite(rates.employerRate)?rates:null;
  const gross=suppliedOrExtracted(inputs.pensionableGross,mandatoryText,[/pensionable\s+(?:pay|salary|wages)/i,/(?:i[ðd]|[ilt][öo])gjaldsstofn/i,/stofn\s+til\s+l[ií]feyris/i,/gross\s+(?:pay|salary)/i]);
  const employee=suppliedOrExtracted(inputs.employeeContribution,mandatoryText,[/employee\s+(?:pension\s+)?contribution/i,/(?:i[ðd]|[ilt][öo])gjald\s+sj[oó][ðd]f[eé]laga/i,/starfsm(?:aður|anns)[^\n]*l[ií]feyr/i]);
  const employer=suppliedOrExtracted(inputs.employerContribution,mandatoryText,[/employer\s+(?:pension\s+)?contribution/i,/m[oó]tframlag/i,/framlag\s+launagrei[ðd]anda/i]);
  const payslipEmployee=numberFrom(inputs.payslipEmployee);
  const payslipEmployer=numberFrom(inputs.payslipEmployer);
  const supplementaryEmployee=suppliedOrExtracted(inputs.supplementaryEmployee,text,[/employee\s+supplementary/i,/s[eé]reign[^\n]*(?:starfsm|launam)/i]);
  const supplementaryEmployer=suppliedOrExtracted(inputs.supplementaryEmployer,text,[/employer\s+supplementary/i,/m[oó]tframlag[^\n]*s[eé]reign/i]);
  const statementPeriod=normalizePeriod(inputs.statementPeriod)||detectPensionPeriod(text);
  const payslipPeriod=normalizePeriod(inputs.payslipPeriod);
  const periodCheck=!isMonth(statementPeriod)||!isMonth(payslipPeriod)?'missing':statementPeriod===payslipPeriod?'match':'difference';
  const contributionMonths=analyzeContributionMonths(inputs.contributionMonths,statementPeriod);
  const expectedEmployee=gross.value===null||!appliedRates?null:Math.round(gross.value*appliedRates.employeeRate);
  const expectedEmployer=gross.value===null||!appliedRates?null:Math.round(gross.value*appliedRates.employerRate);
  const expectedCombined=expectedEmployee===null||expectedEmployer===null?null:expectedEmployee+expectedEmployer;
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
