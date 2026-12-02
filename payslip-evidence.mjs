const CHECKS=[
  ['Employer identity',/(?:kennitala launagrei[ðd]anda|employer registration|landsp[ií]tali|icelandair|reykjav[ií]kurborg)/i],
  ['Employee identity',/(?:kennitala(?! launagrei)|employee id|recipient|starfsmann)/i],
  ['Pay period or payment date',/(?:launase[ðd]ill\s+nr|launase[ðd]ill[^\n]*\b20\d{2}\b|uppgj[oö]rst[ií]mabil|[úu]tb\.dags|grei[ðd]sludagur|pay period|payment date)/i],
  ['Wage rate or salary table',/(?:launatafla|taxti|m[aá]na[ðd]arlaun|salary table|wage rate|monthly salary)/i],
  ['Hours or work units',/(?:einingar|dagvinna|yfirvinna|vakta[aá]lag|regular hours|overtime hours|work units)/i],
  ['Gross earnings',/(?:laun alls|grei[ðd]sla samtals|m[aá]na[ðd]arlaun\s+-?[\d.,]+|gross pay|gross earnings|total earnings|monthly salary\s+-?[\d.,]+)/i],
  ['Deductions and their purpose',/(?:fr[aá]dr[aá]ttur|sta[ðd]grei[ðd]sla|l[ií]feyri|st[eé]ttarf[eé]lagsgjald|deductions|withholding tax|pension contribution|union fee)/i],
  ['Holiday pay or entitlement',/(?:orlof|holiday pay|holiday entitlement)/i],
  ['Net pay',/(?:(?:^|\s)(?:samtals\s+)?[úu]tborga[ðd](?=\s|$|[:|])|net pay|take-home pay|amount paid)/i]
];

export function assessPayslipCompleteness(text=''){
  const source=String(text),items=CHECKS.map(([label,pattern])=>{const present=pattern.test(source);return {label,present,evidence:present?'Confirmed by payslip':'Missing evidence'}});
  const confirmed=items.filter(item=>item.present).length,total=items.length;
  return {items,confirmed,total,missing:items.filter(item=>!item.present).map(item=>item.label),score:Math.round(confirmed/total*100)};
}

export function formatHoursDiary(values={}){
  const fields=[['regular','regular hours'],['overtime','overtime hours'],['evening','evening/night hours'],['weekend','weekend hours'],['holiday','public-holiday hours']],parts=[];
  for(const [key,label] of fields){const raw=String(values[key]??'').trim();if(!raw)continue;const value=Number(raw.replace(',','.'));if(Number.isFinite(value)&&value>=0&&value<=744)parts.push(`${value} ${label}`)}
  const notes=String(values.notes||'').trim();if(notes)parts.push(notes);
  return parts.join(', ');
}
