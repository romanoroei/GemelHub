const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test');
const {JSDOM,VirtualConsole}=require(process.env.FLOW_TEST_JSDOM||'jsdom');
const root=path.resolve(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
function page(){
 const html=read('index.html').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<link[^>]*>/g,'');
 const errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>{if(!/Not implemented/.test(e.message))errors.push(e);});
 const dom=new JSDOM(html,{url:'https://example.test/index.html?app=flows',pretendToBeVisual:true,runScripts:'outside-only',virtualConsole:vc});
 const w=dom.window;
 w.matchMedia=query=>({matches:/min-width/.test(query),media:query,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}});
 w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=function(){};
 w.CSS={escape:value=>String(value).replace(/[^a-zA-Z0-9_-]/g,c=>'\\'+c),supports:()=>false};
 w.ResizeObserver=class{observe(){}unobserve(){}disconnect(){}};
 w.IntersectionObserver=class{observe(){}unobserve(){}disconnect(){}};
 w.fetch=async url=>{
  const u=new URL(String(url),'https://example.test/');
  let relative=u.pathname.replace(/^\/GemelHub\//,'').replace(/^\//,'');
  if(!relative.startsWith('data/ckan/'))throw Error('Unexpected test request: '+u.pathname);
  const absolute=path.join(root,relative);
  if(!fs.existsSync(absolute))return {ok:false,status:404,json:async()=>({})};
  const text=fs.readFileSync(absolute,'utf8');return {ok:true,status:200,json:async()=>JSON.parse(text),text:async()=>text,headers:{get:()=>null}};
 };
 return {dom,w,errors};
}
test('flows opens inside the real app shell, preserves footer, and follows head-to-head in the RTL action nav',async()=>{
 const {dom,w,errors}=page();
 try{
  const footer=w.document.querySelector('.site-footer').outerHTML;
  const app=read('js/app.js').split("document.addEventListener('DOMContentLoaded',")[0];
  w.eval(read('js/config.js')+'\n'+read('js/leads.js')+'\n'+read('js/api.js')+'\n'+read('js/flows-core.js')+'\n'+read('js/flows-month-picker.js')+'\n'+read('js/flows-trend.js')+'\n'+read('js/flows.js')+'\n'+app+'\nwindow.TestApp=App;');
  await w.TestApp.init();await w.FlowReport.open();
  const d=w.document,flows=d.getElementById('flows-section');
  assert.equal(flows.style.display,'block');
  assert.ok(d.getElementById('flows-tracks-container').classList.contains('tracks-two-col-blocked'));
  assert.ok(!d.getElementById('flows-tracks-container').classList.contains('tracks-two-col-active'));
  Object.defineProperty(w,'scrollY',{configurable:true,value:400});
  d.body.classList.add('sticky-gap-mask-active','mobile-sticky-header-fixed');
  w.dispatchEvent(new w.Event('scroll'));
  assert.equal(d.body.classList.contains('sticky-gap-mask-active'),false);
  assert.equal(d.body.classList.contains('mobile-sticky-header-fixed'),false);assert.equal(d.getElementById('compare-section').style.display,'none');
  assert.equal(d.querySelectorAll('#category-tabs').length,1);assert.ok(d.querySelectorAll('.category-primary-nav [data-cat]').length>=8);
  const tab=d.querySelector('.category-action-nav .flows-tab');assert.equal(tab.previousElementSibling.dataset.cat,'h2h');assert.ok(tab.classList.contains('active'));assert.equal(tab.textContent,'גיוסיםופדיונות');
  assert.equal(d.querySelector('.site-footer').outerHTML,footer);assert.match(footer,/רישיון 00117164/);assert.match(footer,/המידע באתר נועד/);
  assert.ok(d.querySelector('#flows-table').classList.contains('track-table'));assert.ok(d.querySelector('#flows-table tfoot tr').classList.contains('average-row'));
  assert.ok(d.querySelector('#flows-tracks-container .track-name'));assert.ok(d.querySelector('#flows-table tbody .prov-name-text'));

  // Compare heading/summary typography selectors with a native wide table.
  const reference=d.getElementById('tracks-container');
  reference.className='tracks-compact-view tracks-two-col-blocked';
  const referenceCard=d.querySelector('#flows-tracks-container .track-block').cloneNode(true);
  referenceCard.querySelectorAll('[id]').forEach(node=>node.removeAttribute('id'));
  const referenceName=referenceCard.querySelector('.track-name'),actions=d.createElement('span');actions.className='track-name-actions';
  referenceName.before(actions);actions.append(referenceName);
  reference.replaceChildren(referenceCard);
  const typography=[...read('css/style.css').matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(m=>/(?:^|;)\s*(?:font(?:-(?:family|size|weight|style))?|line-height|letter-spacing)\s*:/.test(m[2]));
  let matched=0;
  for(const selector of ['.track-category','.track-name','thead th:nth-child(2)','thead th:nth-child(3)','tfoot .average-row td:nth-child(2)','tfoot .average-row td:nth-child(3)']){
   const actual=d.querySelector('#flows-tracks-container '+selector),expected=referenceCard.querySelector(selector);
   for(const rule of typography){
    const target=rule[1].replace(/\/\*[\s\S]*?\*\//g,'').trim();
    if(!target||target.startsWith('@'))continue;
    let a,b;try{a=actual.matches(target);b=expected.matches(target);}catch{continue;}
    if(a||b)matched++;assert.equal(a,b,'Typography context differs for '+selector+' in '+target);
   }
  }
  assert.ok(matched>10);
  reference.replaceChildren();
  const layout=d.createElement('style');layout.textContent=read('css/flows.css');d.head.append(layout);
  assert.equal(w.getComputedStyle(d.getElementById('flows-tracks-container')).gridTemplateColumns,'minmax(0,1fr)');
  const table=d.getElementById('flows-table'),heading=table.tHead.rows[0];
  assert.match(heading.cells[0].textContent,/גוף מנהל/);
  assert.equal(table.tBodies[0].rows[0].cells.length,6);
  assert.match(table.tHead.rows[0].cells[5].textContent,/סך הכול/);
  const numeric=cell=>Number(cell.textContent.replace(/[^0-9.\u002d]/g,''));
  for(const row of table.tBodies[0].rows){
    const values=[...row.cells].slice(1,5).filter(c=>!c.classList.contains('missing')).map(numeric);
    assert.ok(Math.abs(numeric(row.cells[5])-values.reduce((a,b)=>a+b,0))<.04);
  }
  assert.equal(w.getComputedStyle(table.tHead).position,'static');
  assert.equal(w.getComputedStyle(heading.cells[1]).position,'static');
  assert.equal(w.getComputedStyle(heading.cells[1]).top,'auto');
  assert.equal(w.getComputedStyle(heading.cells[0]).position,'sticky');
  assert.equal(w.getComputedStyle(heading.cells[0]).right,'0px');
  assert.equal(w.getComputedStyle(heading.cells[0]).top,'auto');
  assert.equal(w.getComputedStyle(table.tBodies[0].rows[0].cells[0]).position,'sticky');
  assert.equal(w.getComputedStyle(d.querySelector('#flows-section .track-table-wrapper')).overflowX,'auto');
  assert.equal(w.getComputedStyle(d.querySelector('#flows-section .track-table-wrapper')).maxHeight,'none');

  assert.equal(w.getComputedStyle(table.tBodies[0].rows[0].cells[1]).textAlign,'center');
  assert.equal(w.getComputedStyle(table.tHead.rows[0].cells[1]).textAlign,'center');
  const metric=d.getElementById('metric');metric.value='detail';metric.dispatchEvent(new w.Event('change',{bubbles:true}));
  const groups=[...table.querySelectorAll('thead th[scope="colgroup"]')];
  assert.equal(groups.length,4);assert.ok(groups.every(th=>th.colSpan===5));
  assert.deepEqual(groups.map(th=>th.dataset.product),['gemel','study','investment','pension']);
  assert.equal(table.tHead.rows[1].cells.length,20);
  assert.equal(table.tBodies[0].rows[0].querySelectorAll('.flow-group-start').length,4);
  assert.equal(table.tFoot.rows[0].querySelectorAll('.flow-group-start').length,4);
  assert.equal(table.querySelectorAll('colgroup col').length,21);
  metric.value='transfers';metric.dispatchEvent(new w.Event('change',{bubbles:true}));
  // Native tab switching hides this section and returning restores its controls/data.
  d.querySelector('.category-action-nav [data-cat="sandbox"]').click();
  assert.equal(flows.style.display,'none');assert.equal(d.querySelector('.site-footer').outerHTML,footer);
  tab.click();await w.FlowReport.open();assert.equal(flows.style.display,'block');assert.equal(d.querySelector('.site-footer').outerHTML,footer);
  assert.equal(d.querySelectorAll('#flows-table').length,1);assert.equal(new URL(w.location.href).searchParams.get('app'),'flows');
  assert.deepEqual(errors.map(e=>e.message),[]);
 }finally{dom.window.close();}
});
test('report headings and totals have no independent font size, weight, or family overrides',()=>{
 const css=read('css/flows.css');
 for(const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)){
  if(/(?:track-name|track-header|average-row|tfoot|yield-number|prov-name)/.test(m[1]))assert.doesNotMatch(m[2],/font-(?:family|size|weight|style)\s*:/,m[1]);
 }
 const html=read('index.html');assert.match(html,/js\/flows.js\?v=10[\s\S]*js\/app.js/);
 const ids=[...html.matchAll(/id="([^"]+)"/g)].map(m=>m[1]);for(const id of ['flows-section','flows-table','category-tabs','hero-main-title'])assert.equal(ids.filter(v=>v===id).length,1);
});
