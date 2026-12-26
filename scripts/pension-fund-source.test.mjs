import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFundXml, readServerVm, decodeXml, fundYearRequest, parseMonthlyFundReport } from './pension-fund-source.mjs';
const row = (changes={}) => {
  const fields = { ID:168,SHM_KRN:'מנורה מבטחים פנסיה',SHM_HEVRA_MENAHELET:'מנורה מבטחים פנסיה וגמל בע"מ',SHM_TAAGID_SHOLET:'מנורה מבטחים החזקות בע"מ',
    SUG_KRN:'קרנות חדשות',MI_TKUFAT_DIVUACH:202611,AD_TKUFAT_DIVUACH:202611,
    HAFKADOT_LLO_HAAVAROT:1612.28,MSHICHOT_LLO_HAAVAROT:707.30,HAAVAROT_BEIN_HAKRANOT:-675.87,TZVIRA_NETO:229.11,...changes };
  return '<ROW>'+Object.entries(fields).map(([k,v])=>'<'+k+'>'+v+'</'+k+'>').join('')+'</ROW>';
};
test('official Menora November row maps all four fund cashflows and identity',()=>{
  const [r] = parseFundXml('<ROWSET>'+row()+'</ROWSET>',202611,[168]);
  assert.equal(r.REPORTING_LEVEL,'fund');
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
test('monthly fund report must reconcile against independent annual XML',()=>{
  const table='<table><tr>'+['229.11','-675.87','707.30','1,612.28','0','0','0','0','נובמבר'].map(v=>'<td><div>'+v+'</div></td>').join('')+'</tr></table>';
  const parsed=parseMonthlyFundReport(table,168,2026,row());
  assert.equal(parsed.records.length,1);
  assert.equal(parsed.records[0].REPORT_PERIOD,202611);
  assert.equal(parsed.records[0].HAAVAROT_BEIN_HAKRANOT,-675.87);
  assert.throws(()=>parseMonthlyFundReport(table,168,2026,row({HAAVAROT_BEIN_HAKRANOT:183.51})),/does not reconcile/);
  assert.throws(()=>parseMonthlyFundReport('<html>Loading</html>',168,2026,row()),/not rendered/);
});

test('closed historical fund uses verified closure identity and displayed report total when annual XML is empty',()=>{
  const tr=cells=>'<tr>'+cells.map(v=>'<td>'+v+'</td>').join('')+'</tr>';
  const numeric=['229.11','-675.87','707.30','1612.28','0','0','0','0','2026'];
  const html='<p>מנורה 20/11/2026 תאריך סיום פעילות 168 מספר קרן</p><table>'+
    tr(['מנורה פנסיה וגמל','חברה מנהלת'])+tr(['מנורה החזקות','תאגיד שולט'])+
    tr([...numeric,'נובמבר'])+tr([...numeric,'סה&quot;כ'])+'</table>';
  const entity={EntityID:168,EntityName:'מנורה'};
  const parsed=parseMonthlyFundReport(html,168,2026,'<ROWSET></ROWSET>',{entity});
  assert.equal(parsed.validation.reconciliation,'closed-fund-monthly-report-total');
  assert.equal(parsed.records[0].MSHICHOT_LLO_HAAVAROT,707.30);
  assert.throws(()=>parseMonthlyFundReport(html,168,2026,'<ROWSET></ROWSET>'),/verified closed-fund/);
  assert.throws(()=>parseMonthlyFundReport(html.replace('168 מספר קרן','170 מספר קרן'),168,2026,'<ROWSET/>',{entity}),/verified closed-fund/);
  assert.throws(()=>parseMonthlyFundReport(html.replace('20/11/2026','20/11/2025'),168,2026,'<ROWSET/>',{entity}),/verified closed-fund/);
});
