const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test');
const {JSDOM}=require(process.env.FLOW_TEST_JSDOM||'jsdom');
const root=path.resolve(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const Picker=require('../js/flows-month-picker.js');
function fixture(){
 const html=read('index.html').replace(/<script[^>]*>[\s\S]*?<\/script>/g,'').replace(/<link[^>]*>/g,'');
 const dom=new JSDOM(html,{url:'https://example.test/flows.html',pretendToBeVisual:true,runScripts:'outside-only'});
 const doc=dom.window.document,style=doc.createElement('style');style.textContent=read('css/flows.css');doc.head.append(style);
 const pickers=['start','end'].map(id=>Picker.create({input:doc.getElementById(id),trigger:doc.getElementById(id+'-trigger'),panel:doc.getElementById(id+'-picker'),display:doc.getElementById(id+'-display')}));
 return {dom,doc,pickers,$:id=>doc.getElementById(id)};
}
function change(f,element,value){element.value=value;element.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));}
test('Hebrew month dialog uses an explicit RTL three-column grid with January first',()=>{
 const f=fixture();try{
  f.$('start').value='2026-01';f.pickers[0].configure('2016-12','2026-11');f.$('start-trigger').click();
  const grid=f.$('start-picker').querySelector('.month-grid'),buttons=[...grid.children],style=f.dom.window.getComputedStyle(grid);
  assert.equal(style.direction,'rtl');assert.equal(style.display,'grid');assert.equal(style.gridTemplateColumns,'repeat(3,minmax(0,1fr))');
  assert.equal(buttons.length,12);assert.equal(buttons[0].textContent,'ינואר');assert.equal(buttons[11].textContent,'דצמבר');
  buttons[1].click();assert.equal(f.$('start').value,'2026-02');assert.equal(f.$('start-display').textContent,'פברואר 2026');
  assert.equal(f.$('start-picker').hidden,true);assert.equal(f.$('start-trigger').getAttribute('aria-expanded'),'false');
 }finally{f.dom.window.close();}
});
test('month bounds disable unavailable months in the opening and ending years',()=>{
 const f=fixture();try{
  f.$('start').value='2026-11';f.pickers[0].configure('2016-12','2026-11');f.$('start-trigger').click();
  const panel=f.$('start-picker');assert.equal(panel.querySelector('[data-month="12"]').disabled,true);
  change(f,panel.querySelector('select'),'2016');assert.equal(panel.querySelector('[data-month="1"]').disabled,true);assert.equal(panel.querySelector('[data-month="12"]').disabled,false);
  panel.querySelector('[data-month="12"]').click();assert.equal(f.$('start').value,'2016-12');
 }finally{f.dom.window.close();}
});
test('RTL keyboard navigation crosses years and Escape restores focus without committing',()=>{
 const f=fixture();try{
  f.$('start').value='2025-11';f.pickers[0].configure('2016-12','2026-11');f.$('start-trigger').click();
  const panel=f.$('start-picker');
  const key=(month,value)=>panel.querySelector('[data-month="'+month+'"]').dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:value,bubbles:true,cancelable:true}));
  key(11,'ArrowLeft');assert.equal(f.doc.activeElement.dataset.month,'12');
  key(12,'ArrowLeft');assert.equal(panel.querySelector('select').value,'2026');assert.equal(f.doc.activeElement.dataset.month,'1');
  key(1,'ArrowRight');assert.equal(panel.querySelector('select').value,'2025');assert.equal(f.doc.activeElement.dataset.month,'12');
  key(12,'Escape');assert.equal(panel.hidden,true);assert.equal(f.doc.activeElement,f.$('start-trigger'));assert.equal(f.$('start').value,'2025-11');
 }finally{f.dom.window.close();}
});
test('only one month dialog stays open and outside clicks dismiss it',()=>{
 const f=fixture();try{
  for(const [i,id] of ['start','end'].entries()){f.$(id).value='2026-01';f.pickers[i].configure('2016-12','2026-11');}
  f.$('start-trigger').click();f.$('end-trigger').click();assert.equal(f.$('start-picker').hidden,true);assert.equal(f.$('end-picker').hidden,false);
  f.$('metric').click();assert.equal(f.$('end-picker').hidden,true);
 }finally{f.dom.window.close();}
});
test('presets and custom month selection update the real report and ending assets',async()=>{
 const f=fixture();try{
  const data=JSON.parse(read('data/ckan/flows-report.json'));
  // Use a fresh DOM for the complete page initialization.
  f.dom.window.close();
  const page=new JSDOM(read('index.html').replace(/<script[^>]*>[\s\S]*?<\/script>/g,'').replace(/<link[^>]*>/g,''),{url:'https://example.test/flows.html',pretendToBeVisual:true,runScripts:'outside-only'});
  try{
   const w=page.window,d=w.document,$=id=>d.getElementById(id);w.fetch=async()=>({ok:true,json:async()=>data});
   w.eval(read('js/flows-core.js'));w.eval(read('js/flows-month-picker.js'));w.eval(read('js/flows-trend.js'));w.eval(read('js/flows.js'));await w.FlowReport.open();
   for(let i=0;i<10&&$('export').disabled;i++)await new Promise(r=>setTimeout(r,0));
   assert.equal($('start').value,'2026-11');assert.equal($('start-display').textContent,'נובמבר 2026');
   d.querySelector('[data-period="year"]').click();assert.equal($('start').value,'2025-12');assert.equal($('start-display').textContent,'דצמבר 2025');
   const choose=(id,year,month)=>{$(id+'-trigger').click();const panel=$(id+'-picker'),select=panel.querySelector('select');select.value=String(year);select.dispatchEvent(new w.Event('change',{bubbles:true}));panel.querySelector('[data-month="'+month+'"]').click();};
   choose('start',2026,1);choose('end',2026,9);$('range-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
   assert.equal($('start').value,'2026-01');assert.equal($('end').value,'2026-09');assert.equal($('notice').textContent,'');
   $('metric').value='assets';$('metric').dispatchEvent(new w.Event('change',{bubbles:true}));
   const row=[...$('flows-table').tBodies[0].rows].find(r=>r.cells[0].textContent==='הפניקס');
   assert.ok([...row.cells].some(c=>c.textContent==='48,312.68'));
   assert.match($('range-label').textContent,/01\/2026.*09\/2026/);
  }finally{page.window.close();}
 }finally{f.dom.window.close();}
});
test('preview font embeds the same individual Heebo weights requested by the site',()=>{
 const css=read('css/flows-font.css');
 const fonts=[...css.matchAll(/base64,([A-Za-z0-9+/=]+)/g)];assert.equal(fonts.length,12);
 for(const f of fonts)assert.equal(Buffer.from(f[1],'base64').subarray(0,4).toString(),'wOF2');
 const requested=read('index.html').match(/family=Heebo:wght@([0-9;]+)/)[1].split(';').map(Number);
 const embedded=[...new Set([...css.matchAll(/font-weight:(\d+)/g)].map(m=>Number(m[1])))];assert.deepEqual(embedded,requested);assert.match(read('index.html'),/css\/style\.css/);assert.doesNotMatch(read('index.html'),/type="month"/);
});
