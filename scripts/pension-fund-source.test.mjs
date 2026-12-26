import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFundXml, readServerVm, decodeXml, fundYearRequest, parseMonthlyFundReport } from './pension-fund-source.mjs';
const row = (changes={}) => {
  const fields = { ID:168,SHM_KRN:'מנורה מבטחים פנסיה',SHM_HEVRA_MENAHELET:'מנורה מבטחים פנסיה וגמל בע"מ',SHM_TAAGID_SHOLET:'מנורה מבטחים החזקות בע"מ',
    YITRAT_NCHASIM_LSOF_TKUFA:323491.08,SUG_KRN:'קרנות חדשות',MI_TKUFAT_DIVUACH:202611,AD_TKUFAT_DIVUACH:202611,
    HAFKADOT_LLO_HAAVAROT:1612.28,MSHICHOT_LLO_HAAVAROT:707.30,HAAVAROT_BEIN_HAKRANOT:-675.87,TZVIRA_NETO:229.11,...changes };
  return '<ROW>'+Object.entries(fields).map(([k,v])=>'<'+k+'>'+v+'</'+k+'>').join('')+'</ROW>';
};
test('official Menora November row maps all four fund cashflows and identity',()=>{
  const [r] = parseFundXml('<ROWSET>'+row()+'</ROWSET>',202611,[168]);
  assert.equal(r.REPORTING_LEVEL,'fund');
  assert.equal(r.TOTAL_ASSETS,323491.08);
  assert.equal(r.HAAVAROT_BEIN_HAKRANOT,-675.87);
  assert.equal(r.MSHICHOT_LLO_HAAVAROT,707.30);
  assert.equal(r.TZVIRA_NETO,229.11);
  assert.equal(r.INTERNAL_TRANSFERS,undefined);
});
test('rejects wrong date ranges, missing funds, missing numbers, duplicate funds and unbalanced data',()=>{
  assert.throws(()=>parseFundXml(row({MI_TKUFAT_DIVUACH:202601}),202611,[168]),/single month/);
  assert.throws(()=>parseFundXml(row(),202611,[168,170]),/missing expected fund 170/);
  assert.throws(()=>parseFundXml(row({TZVIRA_NETO:''}),202611,[168]),/Missing official/);
  assert.throws(()=>parseFundXml(row()+row(),202611,[168]),/Duplicate/);
  assert.throws(()=>parseFundXml(row({TZVIRA_NETO:146.26}),202611,[168]),/balance/);
  assert.throws(()=>parseFundXml('<!DOCTYPE x>'+row(),202611,[168]),/Unsupported/);
});
test('reads serialized view model as data without executing page JavaScript',()=>{
  const expected={name:'חברה בע"מ',date:'/Date(1793484000000)/',n:1};
  const serialized=JSON.stringify(expected).replaceAll('\\','\\\\').replaceAll("'","\\'");
  assert.deepEqual(readServerVm("var serverVM = JSON.parse('"+serialized+"');"),expected);
  assert.throws(()=>readServerVm('alert(1)'),/parameters unavailable/);
});
test('UTF-8 source bytes remain intact',()=>{
  const text='<ROWSET>'+row()+'</ROWSET>';
  assert.equal(decodeXml(new TextEncoder().encode(text)),text);
});

test('fund calendar-year selection preserves the official external identity',()=>{
  const server={SelectedEntity:{EntityID:168,PopulationID:1},AvailablePeriods:[{Value:2026}],SelectedPeriod:{Value:9999}};
  const vm=fundYearRequest(server,168,2026);
  assert.equal(vm.SelectedPeriod.Value,2026);
  assert.equal(server.SelectedPeriod.Value,9999);
  assert.throws(()=>fundYearRequest(server,170,2026),/selection mismatch/);
  assert.throws(()=>fundYearRequest(server,168,2025),/unavailable/);
});
test('monthly fund report reconciles to displayed total and audits annual export separately',()=>{
  const cells=['229.11','-675.87','707.30','1,612.28','0','0','0','0'];
  const tr=last=>'<tr>'+[...cells,last].map(v=>'<td><div>'+v+'</div></td>').join('')+'</tr>';
  const table='<table>'+tr('נובמבר')+tr('סה&quot;כ')+'</table>';
  const parsed=parseMonthlyFundReport(table,168,2026,row());
  assert.equal(parsed.records.length,1);
  assert.equal(parsed.records[0].REPORT_PERIOD,202611);
  assert.equal(parsed.records[0].HAAVAROT_BEIN_HAKRANOT,-675.87);
  const audited=parseMonthlyFundReport(table,168,2026,row({HAAVAROT_BEIN_HAKRANOT:183.51}));
  assert.equal(audited.validation.annualExport.matches,false);
  assert.equal(audited.records[0].HAAVAROT_BEIN_HAKRANOT,-675.87);
  assert.throws(()=>parseMonthlyFundReport(table.replace('סה&quot;כ','not a total'),168,2026,row()),/unique official monthly/);
  assert.throws(()=>parseMonthlyFundReport('<html>Loading</html>',168,2026,row()),/unique official monthly/);
});

test('closed historical fund uses verified closure identity and displayed report total when annual XML is empty',()=>{
  const tr=cells=>'<tr>'+cells.map(v=>'<td>'+v+'</td>').join('')+'</tr>';
  const numeric=['229.11','-675.87','707.30','1612.28','0','0','0','0','2026'];
  const html='<p>מנורה 20/11/2026 תאריך סיום פעילות 168 מספר קרן</p><table>'+
    tr(['מנורה פנסיה וגמל','חברה מנהלת'])+tr(['מנורה החזקות','תאגיד שולט'])+
    tr([...numeric,'נובמבר'])+tr([...numeric,'סה&quot;כ'])+'</table>';
  const entity={EntityID:168,EntityName:'מנורה'};
  const parsed=parseMonthlyFundReport(html,168,2026,'<ROWSET></ROWSET>',{entity});
  assert.equal(parsed.validation.reconciliation,'official-monthly-report-total');
  assert.equal(parsed.records[0].MSHICHOT_LLO_HAAVAROT,707.30);
  assert.throws(()=>parseMonthlyFundReport(html,168,2026,'<ROWSET></ROWSET>'),/verified closed-fund/);
  assert.throws(()=>parseMonthlyFundReport(html.replace('168 מספר קרן','170 מספר קרן'),168,2026,'<ROWSET/>',{entity}),/verified closed-fund/);
  assert.throws(()=>parseMonthlyFundReport(html.replace('20/11/2026','20/11/2027'),168,2026,'<ROWSET/>',{entity}),/verified closed-fund/);
});

test('official 2022 Menora annual XML omission never removes September from monthly totals',()=>{
  const rows=[["566.23","- 85.13","366.72","1,018.08","0","0","0","0","ינואר"],["762.17","- 29.97","344.77","1,136.91","0","0","0","0","פברואר"],["651.58","- 132.98","388.73","1,173.29","0","0","0","0","מרץ"],["817.97","- 4.36","334.93","1,157.26","0","0","0","0","אפריל"],["794.05","- 49.11","355.57","1,198.73","0","0","0","0","מאי"],["1,003.72","172.43","365.88","1,197.17","0","0","0","0","יוני"],["1,006.65","- 5.04","347.11","1,358.80","0","0","0","0","יולי"],["923.62","79.96","387.66","1,231.32","0","0","0","0","אוגוסט"],["991.86","82.33","344.62","1,254.15","0","0","0","0","ספטמבר"],["903.89","13.77","324.00","1,214.12","0","0","0","0","אוקטובר"],["854.77","29.57","388.65","1,213.85","0","0","0","0","נובמבר"],["1,149.59","106.42","379.61","1,422.78","0","0","0","0","דצמבר"]];
  rows.push(['10426.10','177.89','4328.25','14576.46','0','0','0','0','סה&quot;כ']);
  const table='<table>'+rows.map(c=>'<tr>'+c.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</table>';
  const xml=row({MI_TKUFAT_DIVUACH:202201,AD_TKUFAT_DIVUACH:202212,
    HAFKADOT_LLO_HAAVAROT:13322.31,MSHICHOT_LLO_HAAVAROT:3983.63,HAAVAROT_BEIN_HAKRANOT:95.56,TZVIRA_NETO:9434.24});
  const result=parseMonthlyFundReport(table,168,2022,xml);
  assert.equal(result.records.length,12);
  assert.deepEqual(result.validation.annualExport.omittedMonthCandidates,[202209]);
  assert.equal(result.records.find(r=>r.REPORT_PERIOD===202209).HAAVAROT_BEIN_HAKRANOT,82.33);
  assert.equal(result.validation.totals.HAAVAROT_BEIN_HAKRANOT,177.89);
  assert.throws(()=>parseMonthlyFundReport(table.replace('10426.10','10000.00'),168,2022,xml),/do not reconcile/);
});

test('stale CKAN parent metadata after an official closure never creates phantom fund flows',()=>{
  const html='<p>מיטב דש פנסיה מקיפה 15/11/2021 תאריך סיום פעילות 1032 מספר קרן</p>';
  const context={entity:{EntityID:1032,EntityName:'מיטב דש פנסיה מקיפה'}};
  const result=parseMonthlyFundReport(html,1032,2022,'<ROWSET/>',context);
  assert.deepEqual(result.records,[]);
  assert.equal(result.validation.status,'inactive-after-closure');
  assert.equal(result.validation.closurePeriod,202111);
  const nonzero='<tr>'+['1','0','0','1','0','0','0','0','ינואר'].map(v=>'<td>'+v+'</td>').join('')+'</tr>';
  assert.throws(()=>parseMonthlyFundReport(html+nonzero,1032,2022,'<ROWSET/>',context),/after verified fund closure/);
  assert.throws(()=>parseMonthlyFundReport(html.replace('1032 מספר קרן','168 מספר קרן'),1032,2022,'<ROWSET/>',context),/verified closed-fund/);
});

test('new fund partial opening year is verified against establishment date and the official displayed totals',()=>{
 const rows=[["0.00","0.00","0.00","0.00","- - -","- - -","- - -","0.00","2022","פברואר"],["0.00","0.00","0.00","0.00","- - -","- - -","- - -","0.00","&nbsp;","מרץ"],["0.00","0.00","0.00","0.00","- - -","- - -","- - -","0.00","&nbsp;","אפריל"],["7.83","4.41","0.00","3.42","- - -","- - -","- - -","7.83","&nbsp;","מאי"],["133.69","115.13","0.00","18.56","- - -","- - -","- - -","141.89","&nbsp;","יוני"],["226.24","224.34","0.00","1.90","- - -","- - -","- - -","375.39","&nbsp;","יולי"],["250.78","204.08","0.04","46.74","- - -","- - -","- - -","621.81","&nbsp;","אוגוסט"],["182.60","179.62","0.05","3.03","- - -","- - -","- - -","786.58","&nbsp;","ספטמבר"],["168.24","120.10","0.11","48.25","- - -","- - -","- - -","976.84","&nbsp;","אוקטובר"],["178.31","210.95","0.34","-32.30","- - -","- - -","- - -","1,188.66","&nbsp;","נובמבר"],["169.25","150.36","0.74","19.63","- - -","- - -","- - -","1,334.84","&nbsp;","דצמבר"],["1,316.94","1,208.99","1.28","109.23","- - -","- - -","- - -","- - -","סה&quot;כ"]];
 const tr=c=>'<tr>'+c.map(v=>'<td>'+v+'</td>').join('')+'</tr>';
 const html='<p>מור פנסיה מקיפה 13908 מספר קרן 22/02/2022 תאריך הקמה</p><table>'+
  tr(['מור גמל ופנסיה','חברה מנהלת'])+tr(['מור השקעות','תאגיד שולט'])+rows.map(tr).join('')+'</table>';
 const context={entity:{EntityID:13908,EntityName:'מור פנסיה מקיפה '}};
 const result=parseMonthlyFundReport(html,13908,2022,'<ROWSET/>',context);
 assert.equal(result.records.length,11);
 assert.equal(result.records[0].REPORT_PERIOD,202202);
 assert.equal(result.validation.annualExport.reason,'reporting-started-during-year');
 assert.equal(result.validation.totals.HAAVAROT_BEIN_HAKRANOT,1208.99);
 assert.throws(()=>parseMonthlyFundReport(html.replace('22/02/2022','22/02/2021'),13908,2022,'<ROWSET/>',context),/verified closed-fund or opening-year/);
});

test('official pension assets are the monthly fund balance, not a sum of track or monthly balances',()=>{
 const tr=c=>'<tr>'+c.map(v=>'<td>'+v+'</td>').join('')+'</tr>';
 const base=['229.11','-675.87','707.30','1612.28','0','0','0'];
 const table='<table>'+tr([...base,'323,491.08','נובמבר'])+tr([...base,'0','סה&quot;כ'])+'</table>';
 const result=parseMonthlyFundReport(table,168,2026,row());
 assert.equal(result.records[0].TOTAL_ASSETS,323491.08);
 assert.equal(result.validation.endAssets,323491.08);
 assert.throws(()=>parseMonthlyFundReport(table.replace('323,491.08','- - -'),168,2026,row()),/fund assets/);
});
