import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Core = require('../js/flows-core.js');
export const SOURCE_URL = 'https://pensyanet.cma.gov.il';
const fields = ['HAAVAROT_BEIN_HAKRANOT','HAFKADOT_LLO_HAAVAROT','MSHICHOT_LLO_HAAVAROT','TZVIRA_NETO'];

function unescapeXml(text) {
  return text.replace(/&#(x[0-9a-f]+|\d+);|&(amp|lt|gt|quot|apos);/gi, (_, n, key) => n
    ? String.fromCodePoint(n[0].toLowerCase() === 'x' ? parseInt(n.slice(1),16) : Number(n))
    : ({ amp:'&',lt:'<',gt:'>',quot:'"',apos:"'" }[key.toLowerCase()]));
}
export function parseFundXml(xml, period, expectedIds) {
  Core.monthIndex(period);
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('Unsupported XML declarations');
  const expected = new Set(expectedIds.map(String)), found = new Map();
  for (const match of xml.matchAll(/<ROW(?:\s[^>]*)?>([\s\S]*?)<\/ROW>/gi)) {
    const source = {};
    for (const tag of match[1].matchAll(/<([A-Z][A-Z0-9_]*)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
      source[tag[1].toUpperCase()] = unescapeXml(tag[2].trim());
    }
    const id = String(source.ID || source.ID_KRN || '');
    if (!expected.has(id)) continue;
    if (found.has(id)) throw new Error('Duplicate official fund ' + id);
    if (Number(source.MI_TKUFAT_DIVUACH) !== period || Number(source.AD_TKUFAT_DIVUACH) !== period) {
      throw new Error('Official export does not match requested single month for fund ' + id);
    }
    if (String(source.SUG_KRN || '').trim() !== 'קרנות חדשות') throw new Error('Unexpected pension fund type ' + id);
    const record = {
      FUND_ID: id, FUND_NAME: source.SHM_KRN, FUND_CLASSIFICATION: 'קרנות חדשות',
      CONTROLLING_CORPORATION: source.SHM_TAAGID_SHOLET,
      MANAGING_CORPORATION: source.SHM_HEVRA_MENAHELET,
      REPORT_PERIOD: period, REPORTING_LEVEL: 'fund'
    };
    for (const field of fields) {
      const n = Core.number(source[field]);
      if (n === null) throw new Error('Missing official ' + field + ' for fund ' + id);
      record[field] = n;
    }
    record.TOTAL_ASSETS = Core.number(source.YITRAT_NCHASIM_LSOF_TKUFA);
    if (record.TOTAL_ASSETS === null) throw new Error('Missing official fund assets ' + id);
    if (!record.FUND_NAME || !record.MANAGING_CORPORATION) throw new Error('Missing official fund identity');
    const balance = record.HAFKADOT_LLO_HAAVAROT - record.MSHICHOT_LLO_HAAVAROT + record.HAAVAROT_BEIN_HAKRANOT;
    if (Math.abs(balance - record.TZVIRA_NETO) > 0.10) throw new Error('Official cashflow balance mismatch for fund ' + id);
    found.set(id, record);
  }
  for (const id of expected) if (!found.has(id)) throw new Error('Official month ' + period + ' is missing expected fund ' + id);
  return [...found.values()];
}
export function readServerVm(html) {
  const match = html.match(/var serverVM\s*=\s*JSON\.parse\('([\s\S]*?)'\);/);
  if (!match) throw new Error('Official export parameters unavailable');
  const decoded = match[1].replace(/\\(u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[\s\S])/g, (_, e) =>
    e[0] === 'u' || e[0] === 'x' ? String.fromCharCode(parseInt(e.slice(1),16))
      : ({n:'\n',r:'\r',t:'\t',b:'\b',f:'\f',v:'\v','0':'\0'}[e] ?? e));
  return JSON.parse(decoded);
}
export function decodeXml(bytes) {
  const utf8 = new TextDecoder('utf-8').decode(bytes);
  return utf8.includes('\uFFFD') ? new TextDecoder('windows-1255').decode(bytes) : utf8;
}


const monthNames = ['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'];
function cleanText(value) {
  return unescapeXml(value.replace(/<[^>]*>/g,' ')).replace(/\u00a0|&nbsp;/g,' ')
    .replace(/[\u200e\u200f\u202a-\u202e]/g,'').replace(/\s+/g,' ').trim();
}
function amount(value) {
  return Core.number(value.replace(/,/g,'').replace(/\s+/g,''));
}
export function parseFundYearXml(xml, fundId, year) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('Unsupported XML declarations');
  const rows = [...xml.matchAll(/<ROW(?:\s[^>]*)?>([\s\S]*?)<\/ROW>/gi)];
  const parsed = rows.map(match => Object.fromEntries([...match[1].matchAll(/<([A-Z][A-Z0-9_]*)\b[^>]*>([\s\S]*?)<\/\1>/gi)]
    .map(tag=>[tag[1].toUpperCase(),unescapeXml(tag[2].trim())])));
  const matching = parsed.filter(r=>String(r.ID || r.ID_KRN)===String(fundId));
  if (matching.length !== 1) throw new Error('Official annual fund identity mismatch ' + fundId);
  const source = matching[0];
  if (source.SUG_KRN !== 'קרנות חדשות') throw new Error('Expected comprehensive parent pension fund');
  const start = Number(source.MI_TKUFAT_DIVUACH), end = Number(source.AD_TKUFAT_DIVUACH);
  Core.periodsBetween(start,end);
  if (Math.floor(start/100)!==year || Math.floor(end/100)!==year) throw new Error('Wrong official calendar year');
  for (const key of fields) {
    source[key] = Core.number(source[key]);
    if (source[key] === null) throw new Error('Missing official annual cashflow field ' + key);
  }
  return { source, start, end };
}
export function parseMonthlyFundReport(html, fundId, year, annualXml, context = {}) {
  const leafCells = [...html.matchAll(/<tr\b[^>]*>((?:(?!<tr\b)[\s\S])*?)<\/tr>/gi)]
    .map(row=>[...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>cleanText(m[1])));
  let annual, reconciliation='annual-xml';
  if (/<ROWSET\b/i.test(annualXml) && !/<ROW\b/i.test(annualXml) && !/<!DOCTYPE|<!ENTITY/i.test(annualXml)) {
    // PensionNet's annual XML omits funds closed before December. The official
    // monthly report still supplies the closure date, monthly rows and total.
    // Accept only that explicit closed-fund case and reconcile to its total row.
    const plain=cleanText(html.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,'')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''));
    const closure=plain.match(/(\d{2})\/(\d{2})\/(\d{4})\s+תאריך סיום פעילות/);
    const established=plain.match(/(\d{2})\/(\d{2})\/(\d{4})\s+תאריך הקמה/);
    const openingYear=established&&Number(established[3])===year;
    const validClosure=closure&&Number(closure[3])<=year;
    const entity=context.entity;
    if (!(validClosure||openingYear) || !entity ||
      Number(entity.EntityID)!==Number(fundId) || !plain.includes(cleanText(entity.EntityName)) ||
      !new RegExp('(?:^|\\s)'+String(fundId)+'\\s+מספר קרן(?:\\s|$)').test(plain)) {
      throw new Error('Empty annual XML without verified closed-fund or opening-year identity: '+fundId+' / '+year);
    }
    if(validClosure&&Number(closure[3])<year){
      const cashflowRows=leafCells.filter(c=>(c.length===9||c.length===10)&&monthNames.includes(c.at(-1)));
      if(cashflowRows.some(c=>c.slice(0,4).map(amount).some(n=>n!==null&&Math.abs(n)>0.005))){
        throw new Error('Official cashflows reported after verified fund closure');
      }
      return {records:[],validation:{fundId:String(fundId),year,start:year*100+1,end:year*100+12,
        closurePeriod:Number(closure[3])*100+Number(closure[2]),months:0,status:'inactive-after-closure',
        reconciliation:'official-closure-date-and-no-monthly-data',
        annualExport:{available:false,reason:'fund-closed-before-year'},totals:Object.fromEntries(fields.map(k=>[k,0]))}};
    }
    const valueFor=label=>{
      const cells=leafCells.find(c=>c.at(-1)===label);
      const value=cells?.at(-2);
      if(!value)throw new Error('Missing official closed-fund '+label);
      return value;
    };
    const total=leafCells.filter(c=>(c.length===9||c.length===10)&&c.at(-1)==='סה"כ'&&c.slice(0,4).every(v=>amount(v)!==null));
    if(total.length!==1)throw new Error('Missing unique official closed-fund cashflow total');
    const [net,transfers,withdrawals,deposits]=total[0].slice(0,4).map(amount);
    annual={start:year*100+(openingYear?Number(established[2]):1),end:year*100+(validClosure?Number(closure[2]):12),source:{
      SHM_KRN:cleanText(entity.EntityName),SHM_HEVRA_MENAHELET:valueFor('חברה מנהלת'),
      SHM_TAAGID_SHOLET:valueFor('תאגיד שולט'),
      HAAVAROT_BEIN_HAKRANOT:transfers,HAFKADOT_LLO_HAAVAROT:deposits,
      MSHICHOT_LLO_HAAVAROT:withdrawals,TZVIRA_NETO:net}};
    reconciliation=openingYear?'opening-year-monthly-report-total':'closed-fund-monthly-report-total';
  } else annual = parseFundYearXml(annualXml, fundId, year);
  const source = annual.source;
  const reportTotals=leafCells.filter(c=>(c.length===9||c.length===10)&&c.at(-1)==='סה"כ'&&c.slice(0,4).every(v=>amount(v)!==null));
  if(reportTotals.length!==1)throw new Error('Missing unique official monthly cashflow report total: '+fundId+' / '+year+' (count='+reportTotals.length+')');
  const [totalNet,totalTransfers,totalWithdrawals,totalDeposits]=reportTotals[0].slice(0,4).map(amount);
  const referenceTotals={HAAVAROT_BEIN_HAKRANOT:totalTransfers,HAFKADOT_LLO_HAAVAROT:totalDeposits,
    MSHICHOT_LLO_HAAVAROT:totalWithdrawals,TZVIRA_NETO:totalNet};
  const found = new Map();
  // ReportViewer emits nested layout tables. Only leaf rows with a month name
  // in the final cell and 9/10 numeric-data columns belong to its monthly table.
  for (const cells of leafCells) {
    if (cells.length !== 9 && cells.length !== 10) continue;
    const month = monthNames.indexOf(cells.at(-1)) + 1;
    if (!month) continue;
    const period = year*100+month;
    const values = cells.slice(0,4).map(amount);
    if (values.some(n=>n===null)) throw new Error('Missing official monthly cashflow value ' + fundId + ':' + period);
    if (cells.length === 10 && /^\d{4}$/.test(cells.at(-2)) && Number(cells.at(-2))!==year) {
      throw new Error('Official report row year mismatch');
    }
    if (found.has(period)) throw new Error('Duplicate official fund month ' + period);
    const [net,transfers,withdrawals,deposits] = values;
    const assets = amount(cells[7]);
    if (assets === null) throw new Error('Missing official monthly fund assets ' + fundId + ':' + period);
    if (Math.abs(deposits-withdrawals+transfers-net)>0.10) throw new Error('Official monthly balance mismatch ' + period);
    found.set(period,{
      FUND_ID:String(fundId),FUND_NAME:source.SHM_KRN,FUND_CLASSIFICATION:'קרנות חדשות',
      MANAGING_CORPORATION:source.SHM_HEVRA_MENAHELET,CONTROLLING_CORPORATION:source.SHM_TAAGID_SHOLET,
      REPORT_PERIOD:period,REPORTING_LEVEL:'fund',TOTAL_ASSETS:assets,
      HAAVAROT_BEIN_HAKRANOT:transfers,HAFKADOT_LLO_HAAVAROT:deposits,
      MSHICHOT_LLO_HAAVAROT:withdrawals,TZVIRA_NETO:net
    });
  }
  if (!found.size) throw new Error('Official monthly fund table was not rendered');
  const records = [...found.values()].sort((a,b)=>a.REPORT_PERIOD-b.REPORT_PERIOD);
  for (const r of records) if(r.REPORT_PERIOD<annual.start || r.REPORT_PERIOD>annual.end) throw new Error('Monthly row outside official annual range');
  const sums = Object.fromEntries(fields.map(key=>[key,records.reduce((sum,r)=>sum+r[key],0)]));
  for (const key of fields) if(Math.abs(sums[key]-referenceTotals[key])>0.12) {
    throw new Error('Monthly rows do not reconcile with official monthly report total: '+fundId+' '+year+' '+key);
  }
  // The published annual XML is a separate, sometimes incomplete aggregation.
  // Example: fund 168 / 2022 omits all four September cashflows while its
  // monthly report contains September and a correct full-year total.
  // Keep monthly source values intact, audit that disagreement explicitly.
  const annualExport = reconciliation==='annual-xml' ? {
    matches:fields.every(key=>Math.abs(referenceTotals[key]-source[key])<=0.12),
    totals:Object.fromEntries(fields.map(key=>[key,source[key]])),
    differences:Object.fromEntries(fields.map(key=>[key,Number((referenceTotals[key]-source[key]).toFixed(2))]))
  } : {available:false,reason:reconciliation==='opening-year-monthly-report-total'?'reporting-started-during-year':'fund-closed-before-year-end'};
  if(annualExport.matches===false){
    annualExport.omittedMonthCandidates=records.filter(r=>fields.every(key=>Math.abs(r[key]-annualExport.differences[key])<0.025))
      .map(r=>r.REPORT_PERIOD);
  }
  return {records, validation:{fundId:String(fundId),year,start:annual.start,end:annual.end,
    months:records.length,reconciliation:'official-monthly-report-total',annualExport,
    endAssets:records.at(-1).TOTAL_ASSETS,totals:referenceTotals}};
}
export function fundYearRequest(serverVm, fundId, year) {
  const vm = structuredClone(serverVm);
  if (Number(vm.SelectedEntity?.EntityID)!==Number(fundId) || Number(vm.SelectedEntity?.PopulationID)!==1) {
    throw new Error('Official fund selection mismatch');
  }
  if (!vm.AvailablePeriods?.some(p=>Number(p.Value)===year)) throw new Error('Official calendar year unavailable');
  vm.SelectedPeriod = {Value:year,Description:String(year)};
  vm.XmlExportVM = {SelectedMainReportType:1,SelectedReportType:1};
  return vm;
}
export async function syncPensionFundFlows(repoRoot) {
  const dir = path.join(repoRoot,'data/ckan');
  const current = JSON.parse(await fs.readFile(path.join(dir,'pension-current.json'),'utf8'));
  const latest = Number(current.report_period);
  const minimum = Core.periodFromIndex(Core.monthIndex(latest)-119);
  const datasets = [
    JSON.parse(await fs.readFile(path.join(dir,'pension-1999-2022.json'),'utf8')).records,
    JSON.parse(await fs.readFile(path.join(dir,'pension-2023.json'),'utf8')).records,
    current.records
  ];
  const expected = new Map();
  for(const records of datasets)for(const r of records){
    const period=Number(r.REPORT_PERIOD),id=String(r.PARENT_COMPANY_ID || '');
    if(r.FUND_CLASSIFICATION!=='קרנות חדשות'||period<minimum||period>latest)continue;
    if(!id)throw new Error('Missing official parent identity');
    const key=id+':'+Math.floor(period/100);
    if(!expected.has(key))expected.set(key,{id,year:Math.floor(period/100),periods:new Set()});
    expected.get(key).periods.add(period);
  }
  const target=path.join(dir,'pension-fund-flows.json');
  let old;
  try{old=JSON.parse(await fs.readFile(target,'utf8'));}catch{}
  const cached=new Map();
  if(old?.schema===2&&old.reportingLevel==='fund'&&old.unit==='NIS_MILLIONS'){
    for(const r of old.records || []){
      if(r.REPORTING_LEVEL!=='fund')continue;
      const key=r.FUND_ID+':'+Math.floor(Number(r.REPORT_PERIOD)/100);
      if(!cached.has(key))cached.set(key,[]);
      cached.get(key).push(r);
    }
  }
  const validations=new Map((old?.validations || []).map(v=>[v.fundId+':'+v.year,v]));
  const pending=[...expected.entries()].filter(([key,g])=>{
    if(g.year!==Math.floor(latest/100)&&validations.get(key)?.status==='inactive-after-closure')return false;
    const records=cached.get(key)||[],periods=new Set(records.map(r=>Number(r.REPORT_PERIOD)));
    return g.year===Math.floor(latest/100)||!validations.has(key)||records.some(r=>Core.number(r.TOTAL_ASSETS)===null)||[...g.periods].some(p=>!periods.has(p));
  });
  async function request(url, options={}){
    let last;
    for(let attempt=0;attempt<3;attempt++){
      try{
        const response=await fetch(url,{...options,signal:AbortSignal.timeout(60000)});
        if(!response.ok)throw new Error('Official PensionNet HTTP '+response.status+' '+url);
        return response;
      }catch(error){
        last=error;
        if(attempt<2)await new Promise(resolve=>setTimeout(resolve,1000*(attempt+1)));
      }
    }
    throw last;
  }
  const sessions=new Map();
  async function fetchGroup(g){
    if(!sessions.has(g.id)){
      const response=await request(SOURCE_URL+'/Parameters/ExternalReport?populationID=1&entityID='+encodeURIComponent(g.id));
      const vm=readServerVm(await response.text());
      const cookie=(response.headers.getSetCookie?.() || []).map(c=>c.split(';')[0]).join('; ');
      sessions.set(g.id,{vm,cookie});
    }
    const session=sessions.get(g.id),vm=fundYearRequest(session.vm,g.id,g.year);
    const headers={...(session.cookie?{cookie:session.cookie}:{})};
    const report=await request(SOURCE_URL+'/Parameters/GetExternalReport',{
      method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(vm)});
    const markup=await report.text();
    if(!/<iframe\b[^>]+src=["']\/ReportViewerWebForm\.aspx["']/i.test(markup))throw new Error('Official report renderer unavailable');
    const rendered=await request(SOURCE_URL+'/ReportViewerWebForm.aspx',{headers});
    const initial=await rendered.text();
    const form=new URLSearchParams();
    for(const m of initial.matchAll(/<input\b[^>]*>/gi)){
      const tag=m[0],name=tag.match(/\bname="([^"]*)"/)?.[1],value=tag.match(/\bvalue="([^"]*)"/)?.[1]||'';
      if(name)form.set(unescapeXml(name),unescapeXml(value));
    }
    const callback=initial.match(/PostBackForAsyncLoad[^]*?__doPostBack\('([^']+)',''\)/)?.[1];
    if(!callback || !callback.endsWith('$Reserved_AsyncLoadTarget'))throw new Error('Official report callback unavailable');
    form.set('__EVENTTARGET',callback);
    form.set('__EVENTARGUMENT','');
    const loaded=await request(SOURCE_URL+'/ReportViewerWebForm.aspx',{
      method:'POST',headers:{...headers,'content-type':'application/x-www-form-urlencoded'},body:form});
    const html=await loaded.text();
    const xmlResponse=await request(SOURCE_URL+'/Parameters/ExportToXMLExternal',{
      method:'POST',headers:{...headers,'content-type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({vm:JSON.stringify(vm)})});
    const xml=decodeXml(await xmlResponse.arrayBuffer());
    const result=parseMonthlyFundReport(html,g.id,g.year,xml,{entity:session.vm.SelectedEntity});
    const periods=new Set(result.records.map(r=>r.REPORT_PERIOD));
    if(result.validation.status!=='inactive-after-closure')for(const p of g.periods)if(!periods.has(p))throw new Error('Missing expected official parent-fund month '+g.id+':'+p);
    return result;
  }
  for(const [key,g] of pending){
    let result;
    for(let attempt=1;attempt<=3;attempt++){
      try{
        result=await fetchGroup(g);
        break;
      }catch(error){
        sessions.delete(g.id);
        if(attempt===3)throw new Error('Official pension fund '+g.id+' / '+g.year+' failed after 3 complete report attempts: '+error.message,{cause:error});
        console.warn('Retrying complete official pension report '+g.id+' / '+g.year+' after: '+error.message);
        await new Promise(resolve=>setTimeout(resolve,attempt*1000));
      }
    }
    cached.set(key,result.records);
    validations.set(key,result.validation);
    if(result.validation.annualExport.matches===false)console.warn('Pension annual XML audit difference: '+g.id+' / '+g.year+' '+JSON.stringify(result.validation.annualExport));
    console.log('Pension fund source: '+g.id+' / '+g.year+', '+result.records.length+' months reconciled ('+result.validation.reconciliation+')');
  }
  const records=[...expected.keys()].flatMap(key=>(cached.get(key)||[]).filter(r=>r.REPORT_PERIOD>=minimum&&r.REPORT_PERIOD<=latest));
  const coverage=new Set(records.map(r=>r.REPORT_PERIOD));
  for(const p of Core.periodsBetween(minimum,latest))if(!coverage.has(p))throw new Error('Missing pension month '+p);
  const data={schema:2,reportingLevel:'fund',unit:'NIS_MILLIONS',fetchedAt:new Date().toISOString(),
    source:SOURCE_URL+'/Parameters/ExternalReport',latestPeriod:latest,minimumPeriod:minimum,
    records,validations:[...validations.values()].filter(v=>expected.has(v.fundId+':'+v.year))};
  await fs.writeFile(target+'.tmp',JSON.stringify(data));
  await fs.rename(target+'.tmp',target);
  return data;
}
