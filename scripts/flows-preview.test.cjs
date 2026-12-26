const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test');
const {JSDOM,VirtualConsole}=require(process.env.FLOW_TEST_JSDOM||'jsdom');
const root=path.resolve(__dirname,'..');
test('the delivered self-contained preview boots the real app shell even with opaque-origin storage',async()=>{
 const html=fs.readFileSync(path.join(root,'gemelhub-flows-preview.html'),'utf8');
 const errors=[],vc=new VirtualConsole();
 vc.on('jsdomError',e=>{if(!/Not implemented|Could not parse CSS stylesheet/.test(e.message))errors.push(e.message);});
 const dom=new JSDOM(html,{url:'about:blank',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
  w.matchMedia=query=>({matches:/min-width/.test(query),media:query,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}});
  w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=function(){};
  w.CSS={escape:value=>String(value).replace(/[^a-zA-Z0-9_-]/g,c=>'\\'+c),supports:()=>false};
  w.ResizeObserver=class{observe(){}unobserve(){}disconnect(){}};
  w.IntersectionObserver=class{observe(){}unobserve(){}disconnect(){}};
  w.fetch=async url=>{
   const u=new URL(String(url),'https://example.test/');
   const relative=u.pathname.replace(/^\/GemelHub\//,'').replace(/^\//,'');
   if(!relative.startsWith('data/ckan/'))return {ok:false,status:404,json:async()=>({})};
   const filename=path.join(root,relative);
   if(!fs.existsSync(filename))return {ok:false,status:404,json:async()=>({})};
   const text=fs.readFileSync(filename,'utf8');return {ok:true,status:200,json:async()=>JSON.parse(text),text:async()=>text,headers:{get:()=>null}};
  };
 }});
 try{
  for(let i=0;i<100&&!dom.window.document.querySelector('#flows-table tfoot .average-row');i++)await new Promise(r=>setTimeout(r,10));
  const d=dom.window.document;
  assert.deepEqual(errors,[]);
  assert.equal(d.getElementById('flows-section').style.display,'block');
  assert.equal(d.querySelector('.category-action-nav .flows-tab').previousElementSibling.dataset.cat,'h2h');
  assert.equal(d.querySelectorAll('#category-tabs').length,1);
  assert.match(d.querySelector('.footer-disclaimer').textContent,/המידע באתר נועד לספק/);
  assert.ok(d.querySelector('#flows-table tfoot .average-row'));
  assert.equal(d.getElementById('start').value,'2026-11');assert.equal(d.getElementById('end').value,'2026-11');
  assert.equal(d.getElementById('metric').value,'transfers');
  assert.match(d.getElementById('table-title').textContent,/ניוד נטו/);
  assert.match(d.querySelector('#flows-table thead th:first-child').textContent,/גוף מנהל/);
  assert.ok(d.querySelectorAll('.category-primary-nav [data-cat]').length>=8);
  const cell=d.querySelector('#flows-table tbody td[data-metric]');cell.click();
  const popup=d.getElementById('flow-trend-popover');assert.equal(popup.hidden,false);
  assert.equal(popup.querySelectorAll('[data-trend-period]').length,12);
  popup.querySelector('button').click();assert.equal(popup.hidden,true);
 }finally{dom.window.close();}
});
