const ROUTES=[
  {match:/\bvr\b|verslun/i,name:'VR',membership:'https://www.vr.is/en/about-vr/membership-fee-and-membership/',agreement:'https://www.vr.is/en/employment-terms/collective-wage-agreements/',calculator:'https://www.vr.is/en/employment-terms/wages/',note:'Confirm the applicable VR agreement, role, experience step and any company-specific agreement.',benefits:'VR members may have wage-agreement assistance, wage-calculation help, sickness benefits, vocational-training grants, contingency grants, and holiday-house access, subject to current rules. VR also lists a minimum fee for full membership rights. Check that minimum and the applicable wage base before treating a difference from the percentage estimate as an error.'},
  {match:/efling/i,name:'Efling',agreement:'https://www.efling.is/en-gb/kjarasamningar-og-launatoflur',calculator:'https://www.efling.is/en-gb/laun-og-rettindi/launareiknivel',note:'Use the employer search and confirm the sector, wage category, seniority and shift arrangement.'},
  {match:/sameyki/i,name:'Sameyki',agreement:'https://www.sameyki.is/kaup-og-kjor/kjarasamningur-vid-rikid',calculator:'https://www.sameyki.is/kaup-og-kjor/',note:'Confirm the employer agreement, institutional agreement, job classification and effective wage table.',benefits:'Sameyki publishes separate agreements and wage tables by employer. For a state employer such as Landspítali, start with the Sameyki state agreement, then confirm the job classification, institution agreement and effective wage table. Sameyki also operates grants and a sickness fund subject to current eligibility rules.'}
];

export function getOfficialRoute(union=''){
  const route=ROUTES.find(item=>item.match.test(String(union)));
  return route?{...route,verified:true}:{name:String(union).trim()||'Union not identified',agreement:'https://vinnurettur.asi.is/vinnurettarvefur/vinnurettur/icelandic-labour-law/',calculator:'',note:'Identify the union and applicable collective agreement before comparing contractual wage rates.',verified:false};
}

export function officialRouteSection(union){
  const route=getOfficialRoute(union);
  const links=[
    {href:route.agreement,label:route.verified?'Official wage agreement':'ASÍ employment guidance'},
    {href:route.calculator,label:'Union wage tools'},
    {href:route.membership,label:'Official membership fee and minimum'}
  ].filter(link=>link.href);
  return{title:'Automated official route',items:[route.name+': '+route.note],links};
}

export function buildActionLetter({employer='',union='',period='',hours='',missing=[],summary=''}){
  const route=getOfficialRoute(union),recipient=union?`${union} or payroll`:'Payroll or the relevant union',questions=[
    'Which collective agreement and wage table apply to this job and pay period?',
    'Do the recorded regular, overtime, evening, weekend and holiday hours match the authorized time record?',
    'Are the pension, tax, union fee, holiday pay and other deductions calculated on the correct bases?'
  ];
  if(missing.length)questions.push(`Can you provide or explain the missing payslip evidence: ${missing.join(', ')}?`);
  return `Subject: Request to verify payslip for ${period||'the stated pay period'}\n\nHello ${recipient},\n\nPlease help me verify a payslip issued by ${employer||'my employer'} for ${period||'the stated period'}.\n${hours?`\nMy recorded work summary is: ${hours}.\n`:''}\nQuestions:\n${questions.map((item,index)=>`${index+1}. ${item}`).join('\n')}\n\nCurrent automated summary: ${summary||'The payslip requires comparison with the applicable agreement and official records.'}\n\nOfficial route: ${route.agreement}\n\nThis draft was prepared locally from a customer-reviewed NEX checklist. Please verify it against official records.\n`;
}
