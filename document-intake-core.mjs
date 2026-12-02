const languageSignals=[
  ['Icelandic',/\b(?:launaseðill|launasedill|mánaðarlaun|manadarlaun|lífeyrir|lífeyrisyfirlit|lífeyrissjóður|lifeyrissjodur|sjóðfélagi|heildarstaða|áunnin réttindi|ellilífeyrir|örorkulífeyrir|makalífeyrir|barnalífeyrir|færsludagur|séreign|staðgreiðsla|stadgreidsla|persónuafsláttur|personuafslattur|stéttarfélagsgjald|stettarfelagsgjald|skattur|útborgað|utborgad|yfirvinna|dagvinna)\b/iu,'high'],
  ['Polish',/[ąćęłńśźż]|\b(?:wynagrodzenie|pracownik|podatek|składki|kwota netto)\b/iu,'high'],
  ['Spanish',/\b(?:nómina|salario bruto|deducciones|sueldo neto|seguridad social)\b/iu,'high'],
  ['Portuguese',/\b(?:folha de pagamento|salário bruto|descontos|salário líquido|contribuição)\b/iu,'high'],
  ['French',/\b(?:bulletin de paie|salaire brut|cotisations|net à payer|prélèvement)\b/iu,'high'],
  ['German',/\b(?:lohnabrechnung|gehaltsabrechnung|bruttogehalt|nettobezug|lohnsteuer|abzüge)\b/iu,'high'],
  ['Romanian',/\b(?:fluturaș de salariu|salariu brut|salariu net|deduceri|contribuții)\b/iu,'high'],
  ['Lithuanian',/\b(?:darbo užmokestis|atlyginimas|mokesčiai|išskaitos)\b/iu,'high'],
  ['Latvian',/\b(?:darba samaksa|alga|nodoklis|ieturējumi)\b/iu,'high'],
  ['Filipino',/\b(?:sahod|kabuuang kita|bawas|netong sahod|buwis)\b/iu,'medium'],
  ['Danish',/\b(?:lønseddel|bruttoløn|nettoløn|arbejdsmarkedsbidrag|pensionsbidrag|fradrag)\b/iu,'high'],
  ['Norwegian',/\b(?:lønnsslipp|bruttolønn|nettolønn|forskuddstrekk|pensjonstrekk|fradrag)\b/iu,'high'],
  ['Swedish',/\b(?:lönespecifikation|bruttolön|nettolön|preliminärskatt|pensionsavgift|avdrag)\b/iu,'high'],
  ['Dutch',/\b(?:loonstrook|salarisspecificatie|brutoloon|nettoloon|loonheffing|pensioenpremie)\b/iu,'high'],
  ['Italian',/\b(?:busta paga|retribuzione lorda|stipendio netto|trattenute|contributi previdenziali)\b/iu,'high'],
  ['Ukrainian',/(?:заробітна плата|розрахунковий лист|податок|пенсійний внесок|чиста зарплата)/iu,'high'],
  ['Russian',/(?:расчётный лист|расчетный лист|заработная плата|подоходный налог|пенсионный взнос|чистая зарплата)/iu,'high'],
  ['Arabic',/(?:كشف الراتب|قسيمة الراتب|الراتب الإجمالي|صافي الراتب|ضريبة الدخل|اشتراك التقاعد)/u,'high'],
  ['English',/\b(?:payslip|pay statement|gross pay|net pay|deductions|income tax|pension statement|pensionable pay|employee contribution|employer contribution)\b/iu,'high']
];

export function detectDocumentLanguageDetails(text=''){
  const value=String(text).replace(/\s+/g,' ').trim();
  if(!value)return {language:'Unknown',confidence:'low',basis:'No readable text'};
  for(const [language,pattern,confidence] of languageSignals)if(pattern.test(value))return {language,confidence,basis:'Recognized payroll terms or characters'};
  if(/[іїєґ]/iu.test(value))return {language:'Ukrainian',confidence:'medium',basis:'Distinctive Cyrillic characters'};
  if(/[а-яё]/iu.test(value))return {language:'Cyrillic language (not identified)',confidence:'low',basis:'Script only'};
  if(/[ء-ي]/u.test(value))return {language:'Arabic-script language (not identified)',confidence:'low',basis:'Script only'};
  if(/[一-龯]/u.test(value))return {language:'Chinese-script text',confidence:'medium',basis:'Script only'};
  return {language:'Latin-script language (not identified)',confidence:'low',basis:'No supported payroll-language signal'};
}

export function detectDocumentLanguage(text=''){return detectDocumentLanguageDetails(text).language}

export function inferIcelandicPayslipContext(text=''){
  const value=String(text),found={employer:'',union:''};
  for(const [pattern,name] of [[/\bIcelandair\b/i,'Icelandair'],[/\bLandsp[ií]tali\b/i,'Landspítali'],[/\bReykjav[ií]kurborg\b/i,'Reykjavíkurborg'],[/\bH[aá]sk[oó]li [ÍI]slands\b/i,'Háskóli Íslands']])if(pattern.test(value)){found.employer=name;break}
  for(const [pattern,name] of [[/\bSameyki\b/i,'Sameyki'],[/\bEfling\b/i,'Efling'],[/\bVR\b|Verzlunarmannaf[eé]lag/i,'VR']])if(pattern.test(value)){found.union=name;break}
  return found;
}
