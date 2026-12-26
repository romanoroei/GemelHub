const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test');
const {JSDOM}=require(process.env.FLOW_TEST_JSDOM||'jsdom');
const root=path.resolve(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const {createReader}=require('../js/flows-trend.js');
async function page(width=1024){
 const html=read('index.html').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<link[^>]*>/g,'');
 const dom=new JSDOM(html,{url:'https://example.test/index.html?app=flows',pretendToBeVisual:true,runScripts:'outside-only'});
 const w=dom.window,d=w.document,data=JSON.parse(read('data/ckan/flows-report.json'));
 Object.defineProperty(w,'innerWidth',{configurable:true,value:width});
 w.fetch=async()=>({ok:true,json:async()=>data});
 for(const file of ['js/flows-core.js','js/flows-month-picker.js','js/flows-trend.js','js/flows.js'])w.eval(read(file));
 await w.FlowReport.open();
 return {dom,w,d,data,table:d.getElementById('flows-table'),card:d.getElementById('flow-trend-popover')};
}
function providerCell(p,name,product,metric){
 const row=[...p.table.tBodies[0].rows].find(r=>r.cells[0].textContent===name);assert.ok(row);
 return row.querySelector('td[data-product="'+product+'"][data-metric="'+metric+'"]');
}
const format=new Intl.NumberFormat('he-IL',{minimumFractionDigits:2,maximumFractionDigits:2});
test('hover and focus do not open; click opens twelve months; outside click dismisses',async()=>{
 const p=await page();try{
  const cell=providerCell(p,'הפניקס','gemel','transfers');
  cell.dispatchEvent(new p.w.MouseEvent('pointerover',{bubbles:true}));
  await new Promise(r=>setTimeout(r,130));
  assert.equal(p.card.hidden,true);cell.focus();assert.equal(p.card.hidden,true);cell.click();
  assert.equal(p.card.hidden,false);assert.equal(p.card.querySelectorAll('[data-trend-period]').length,12);
  assert.match(p.card.querySelector('h3').textContent,/ניוד נטו.*גמל/);
  assert.equal(cell.getAttribute('aria-expanded'),'true');
  p.d.body.click();assert.equal(p.card.hidden,true);cell.click();p.card.querySelector('.flow-trend-close').click();
  assert.equal(p.card.hidden,true);assert.equal(p.d.activeElement,cell);assert.equal(cell.getAttribute('aria-expanded'),'false');
 }finally{p.dom.window.close();}
});
test('all-metrics cells select their own stock series and show the genuine annual asset change',async()=>{
 const p=await page();try{
  const select=p.d.getElementById('metric');select.value='detail';select.dispatchEvent(new p.w.Event('change',{bubbles:true}));
  const cell=providerCell(p,'הפניקס','gemel','assets');cell.click();
  assert.equal(p.card.hidden,false);assert.match(p.card.querySelector('h3').textContent,/נכסים.*גמל/);
  const series=createReader(p.data)({providerIds:[cell.dataset.provider],product:'gemel',metric:'assets',end:202611});
  const stats=p.card.querySelectorAll('.flow-trend-stat strong');
  assert.equal(stats[0].textContent,format.format(series.latest));
  assert.equal(stats[1].textContent,(series.annualChange>0?'+':'')+format.format(series.annualChange));
  assert.match(p.card.querySelector('.flow-trend-note').textContent,/תשואות/);
  p.d.dispatchEvent(new p.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(p.card.hidden,true);
 }finally{p.dom.window.close();}
});
test('the footer chart follows the visible search cohort and closes on re-render',async()=>{
 const p=await page();try{
  const search=p.d.getElementById('search');search.value='הפניקס';search.dispatchEvent(new p.w.Event('input',{bubbles:true}));
  const cell=p.table.tFoot.querySelector('td[data-product="gemel"][data-metric="transfers"]');cell.click();
  const body=providerCell(p,'הפניקס','gemel','transfers');
  const series=createReader(p.data)({providerIds:[body.dataset.provider],product:'gemel',metric:'transfers',end:202611});
  assert.equal(p.card.querySelector('.flow-trend-stat strong').textContent,(series.total>0?'+':'')+format.format(series.total));
  assert.match(p.card.querySelector('.flow-trend-note').textContent,/אותם גופים/);
  search.value='';search.dispatchEvent(new p.w.Event('input',{bubbles:true}));assert.equal(p.card.hidden,true);
 }finally{p.dom.window.close();}
});
test('a mobile tap opens the chart without blocking horizontal scrolling; scroll and Escape dismiss it',async()=>{
 const p=await page(390);try{
  const cell=providerCell(p,'מנורה','pension','transfers');cell.click();
  assert.equal(p.card.hidden,false);assert.equal(p.card.style.width,'366px');assert.ok(p.card.querySelectorAll('rect.negative').length>0);
  p.d.dispatchEvent(new p.w.Event('scroll'));assert.equal(p.card.hidden,true);
  cell.dispatchEvent(new p.w.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
  assert.equal(p.card.hidden,false);assert.equal(p.d.activeElement,p.card.querySelector('.flow-trend-close'));
  p.d.dispatchEvent(new p.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(p.card.hidden,true);assert.equal(p.d.activeElement,cell);
 }finally{p.dom.window.close();}
});
