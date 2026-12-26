const fs=require('node:fs'),path=require('node:path');const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const data=JSON.parse(read('data/ckan/flows-report.json'));
if(data.schema!==3||data.pensionReportingLevel!=='fund')throw Error('Expected official fund-level flows and assets');
const escapeScript=s=>s.replace(/<\/script/gi,'<\\/script');
let html=read('index.html');
html=html.replace(/<link\b[^>]*rel="stylesheet"[^>]*>/g,tag=>{
 if(tag.includes('fonts.googleapis.com'))return '<style>'+read('css/flows-font.css')+'</style>';
 if(tag.includes('@fortawesome'))return '<style>'+read('css/flows-preview-icons.css')+'</style>';
 if(tag.includes('css/style.css'))return '<style>'+read('css/style.css')+'</style>';
 if(tag.includes('css/flows.css'))return '<style>'+read('css/flows.css')+'</style>';
 return tag;
});
const bootstrap=`
window.__GEMELHUB_PREVIEW_APP__='flows';
for(const key of ['localStorage','sessionStorage']){
 try{window[key].getItem('gemelhub-preview-storage');}
 catch(e){
  const values=new Map();
  Object.defineProperty(window,key,{configurable:true,value:{
   getItem:k=>values.has(String(k))?values.get(String(k)):null,
   setItem:(k,v)=>values.set(String(k),String(v)),
   removeItem:k=>values.delete(String(k)),clear:()=>values.clear(),
   key:i=>[...values.keys()][i]??null,get length(){return values.size;}
  }});
 }
}
window.gemelhubPreviewReplaceState=function(){try{return history.replaceState.apply(history,arguments);}catch(e){}};
const previewFetch=window.fetch&&window.fetch.bind(window);
window.fetch=function(url,options){return previewFetch(new URL(String(url),'https://romanoroei.github.io/GemelHub/').href,options);};
`;
html=html.replace('<head>','<head><script>'+escapeScript(bootstrap)+'</script><!-- Heebo license\n'+read('assets/fonts/Heebo-OFL.txt').replace(/--/g,'\u2014')+'\nFont Awesome license\n'+read('assets/fonts/Font-Awesome-LICENSE.txt').replace(/--/g,'\u2014')+'\n-->');
html=html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/g,(tag,attrs,body)=>{
 const src=attrs.match(/\bsrc="([^"]+)"/)?.[1];
 if(src){
  if(!src.startsWith('js/')||src.startsWith('js/analytics.js'))return '';
  const file=src.split('?')[0];let code=read(file);
  if(file==='js/app.js')code=code.replace("const urlApp = urlParams.get('app');","const urlApp = window.__GEMELHUB_PREVIEW_APP__ || urlParams.get('app');");
  if(file==='js/flows.js')code=code.replace("const params = new URLSearchParams(location.search);","const params = new URLSearchParams(location.search); if(!params.has('start')){params.set('start','202601');params.set('end','202609');params.set('metric','assets');}").replace(
   "const response = await fetch('data/ckan/flows-report.json', { cache: 'no-cache' });",
   "const response = {ok:true,json:async()=>JSON.parse(document.getElementById('preview-data').textContent)};");
  code=code.replaceAll('history.replaceState(','window.gemelhubPreviewReplaceState(');
  return '<script>'+escapeScript(code)+'</script>';
 }
 if(body.includes('gtag(')||body.includes('window.dataLayer'))return '';
 if(body.includes('gemelhubPreviewReplaceState=function'))return tag;
 return '<script'+attrs+'>'+body.replaceAll('history.replaceState(','window.gemelhubPreviewReplaceState(')+'</script>';
});
html=html.replace(/<img\b[^>]*>/g,tag=>{
 return tag.replace(/src="assets\/([^"?]+)(?:\?[^"]*)?"/,(attr,file)=>{
  if(file==='gemelhub-logo-print.svg'||file==='gemelhub-logo-transparent.svg')return 'src="data:image/svg+xml;base64,'+Buffer.from(read('assets/'+file)).toString('base64')+'"';
  return 'src="https://romanoroei.github.io/GemelHub/assets/'+file+'"';
 });
});
html=html.replace(/href="(?:assets\/[^"]+|manifest.json)"/g,'href="#"');
html=html.replace(/href="((?:disclosure|privacy|terms|accessibility)\.html)"/g,'href="https://romanoroei.github.io/GemelHub/$1"');
html=html.replace('<div class="meta">','<div class="meta"><span>תצוגה מקדימה · טרם פורסם באתר</span>');
html=html.replace('</body>','<script id="preview-data" type="application/json">'+JSON.stringify(data).replace(/</g,'\\u003c')+'</script></body>');
fs.writeFileSync(path.join(root,'gemelhub-flows-preview.html'),html);
console.log('Native app preview created: '+Buffer.byteLength(html)+' bytes');

