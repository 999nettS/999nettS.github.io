function money(value){return Number.isFinite(value)?value.toLocaleString()+' ISK':'Not supplied'}

export const pensionOptionGuidance=[
  'Before changing funds or allocation, compare accrued mutual-insurance rights, disability and survivor protection, fees, investment tracks, supplementary-savings terms and access rules.',
  'Request an individual projection from the fund. NEX does not rank funds or recommend a financial product from generic information.'
];

function finding(rules,rateCheck,payslipCheck,payslipAllowed){
  if(!rules)return 'No verified rate for this period';
  if(rateCheck.status==='difference')return 'Statement differs from general rate';
  if(payslipCheck.status==='difference'&&payslipAllowed)return 'Statement and payslip differ';
  if(rateCheck.status==='match'&&(payslipCheck.status==='match'||payslipCheck.status==='missing'))return 'Calculation matches; confirm receipt';
  return 'More evidence needed';
}

export function buildPensionComparison(evidence,rules){
  const payslipAllowed=evidence.periodCheck==='match';
  const withheld=evidence.periodCheck==='difference'?'Not compared — periods differ':'Not compared — matching months needed';
  const payslip=value=>!Number.isFinite(value)?'Not supplied':payslipAllowed?money(value):withheld;
  const rows=[
    ['Employee mandatory contribution',money(evidence.expectedEmployee),money(evidence.employee.value),payslip(evidence.payslipEmployee),finding(rules,evidence.employeeRateCheck,evidence.payslipEmployeeCheck,payslipAllowed)],
    ['Employer mandatory contribution',money(evidence.expectedEmployer),money(evidence.employer.value),payslip(evidence.payslipEmployer),finding(rules,evidence.employerRateCheck,evidence.payslipEmployerCheck,payslipAllowed)]
  ];
  if(evidence.supplementaryEmployee.value!==null||evidence.supplementaryEmployer.value!==null)rows.push(['Supplementary savings (separate)','Contract-specific',`Employee ${money(evidence.supplementaryEmployee.value)} · employer ${money(evidence.supplementaryEmployer.value)}`,'Review provider contract','Kept separate from mandatory pension']);
  const months=evidence.contributionMonths||{},after=new Set(months.afterAsOf||[]);
  rows.history=[...(months.supplied||[]).filter(month=>!after.has(month)).map(month=>[month,'received','Shown as received']),...(months.missing||[]).map(month=>[month,'gap','Possible gap — verify']),...(months.afterAsOf||[]).map(month=>[month,'excluded','After statement period — excluded']),...(months.invalid||[]).map(value=>[value,'invalid','Could not interpret'])].sort((a,b)=>a[0].localeCompare(b[0]));
  return rows;
}

const escape=value=>String(value??'').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));

export function renderPensionComparison(rows){
  if(!rows?.length)return '';
  const labels=['Component','Expected','Fund statement','Payslip','Finding'];
  const history=rows.history?.length?'<h3>Contribution history</h3><p class="note">This view reflects only the months supplied as fund evidence. A possible gap may be explained by employment dates, leave, reporting timing or another fund.</p><ol class="pension-history">'+rows.history.map(([month,state,label])=>'<li data-state="'+state+'"><strong>'+escape(month)+'</strong><span>'+escape(label)+'</span></li>').join('')+'</ol>':'';
  return '<section class="result-section contribution-comparison"><h3>Contribution comparison</h3><p class="note">Expected amounts use the installed general Icelandic rate for the statement period. A matching calculation does not prove receipt.</p><div class="line-table-wrap"><table class="line-review"><thead><tr>'+labels.map(label=>'<th>'+label+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map((value,index)=>'<td data-label="'+labels[index]+'">'+escape(value)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'+history+'</section>';
}
