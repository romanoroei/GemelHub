/* Monthly trends use the existing verified provider/product/month cache. */
(function(root,factory){
  const api=factory(typeof module==='object'&&module.exports?require('./flows-core.js'):root.FlowReportCore);
  if(typeof module==='object'&&module.exports)module.exports=api;else root.FlowTrend=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(Core){
  'use strict';
  function createReader(data){
    const index=new Map(),coverage=Object.fromEntries(Core.products.map(p=>[p.id,new Set(data.coverage[p.id]||[])]));
    for(const row of data.rows){
      const key=JSON.stringify([row.provider,row.product,Number(row.period)]);
      if(index.has(key))throw Error('Duplicate provider month in trend source');
      index.set(key,row);
    }
    return function read({providerIds,product,metric,end}){
      if(!Core.products.some(p=>p.id===product))throw Error('Unknown trend product');
      const mi=Core.metrics.findIndex(m=>m.id===metric);if(mi<0)throw Error('Unknown trend metric');
      const ids=[...new Set(providerIds||[])],last=Core.monthIndex(end),stock=metric==='assets';
      const valueAt=period=>{
        if(!coverage[product].has(period))return null;
        let value=0,found=false;
        for(const id of ids){
          const row=index.get(JSON.stringify([id,product,period]));if(!row)continue;
          found=true;
          if(stock){
            const n=Core.number(row.assets);
            if(n===null||row.assetsMissing)return null;
            value+=n;
          }else{
            const n=Core.number(row.values[mi]);
            if(n===null||row.missing[mi])return null;
            value+=n;
          }
        }
        return found?value:null;
      };
      const points=Array.from({length:12},(_,i)=>{const period=Core.periodFromIndex(last-11+i);return {period,value:valueAt(period)};});
      const baseline={period:Core.periodFromIndex(last-12),value:valueAt(Core.periodFromIndex(last-12))};
      const known=points.filter(p=>p.value!==null),latest=points.at(-1).value,previous=points.at(-2).value;
      const annualChange=stock&&latest!==null&&baseline.value!==null?latest-baseline.value:null;
      const monthChange=stock&&latest!==null&&previous!==null?latest-previous:null;
      const total=!stock&&known.length===12?known.reduce((s,p)=>s+p.value,0):null;
      return {product,metric,end:Number(end),start:points[0].period,points,baseline,knownMonths:known.length,latest,
        total,mean:total===null?null:total/12,negativeMonths:known.filter(p=>p.value<0).length,
        annualChange,annualChangePercent:annualChange!==null&&baseline.value>0?annualChange/baseline.value*100:null,
        monthChange,monthChangePercent:monthChange!==null&&previous>0?monthChange/previous*100:null};
    };
  }
  const label=p=>String(p).slice(4)+'/'+String(p).slice(0,4);
  const fmt=new Intl.NumberFormat('he-IL',{minimumFractionDigits:2,maximumFractionDigits:2});
  const axisFmt=new Intl.NumberFormat('he-IL',{maximumFractionDigits:0});
  const signed=n=>(n>0?'+':'')+fmt.format(n);
  function createPopup({table,getContext}){
    const doc=table.ownerDocument,win=doc.defaultView,ns='http://www.w3.org/2000/svg';
    let reader=null,active=null,pinned=false,openTimer=null,closeTimer=null,current=null,restoringFocus=false;
    const card=doc.createElement('section');card.className='flow-trend-popover';card.id='flow-trend-popover';card.hidden=true;
    card.setAttribute('role','dialog');card.setAttribute('aria-modal','false');card.setAttribute('aria-labelledby','flow-trend-title');
    card.innerHTML='<div class="flow-trend-head"><div><h3 id="flow-trend-title"></h3><p class="flow-trend-subtitle"></p></div><button type="button" class="flow-trend-close" aria-label="סגירת גרף המגמה">×</button></div><p class="flow-trend-range"></p><div class="flow-trend-stats"></div><div class="flow-trend-chart"></div><p class="flow-trend-readout" aria-live="polite"></p><p class="flow-trend-note"></p><ol class="sr-only flow-trend-values"></ol>';
    doc.body.append(card);
    const $=selector=>card.querySelector(selector),closeButton=$('.flow-trend-close');
    function clearTimers(){win.clearTimeout(openTimer);win.clearTimeout(closeTimer);}
    function close(restore=false){
      clearTimers();
      const previous=active;
      if(previous){previous.removeAttribute('aria-describedby');previous.setAttribute('aria-expanded','false');previous.classList.remove('flow-trend-active');}
      active=null;pinned=false;current=null;card.hidden=true;
      if(restore&&previous?.isConnected){restoringFocus=true;previous.focus({preventScroll:true});restoringFocus=false;}
    }
    function scheduleClose(){win.clearTimeout(openTimer);if(!pinned)closeTimer=win.setTimeout(()=>close(),180);}
    function position(){
      if(!active||card.hidden)return;
      const width=Math.min(540,win.innerWidth-24),rect=active.getBoundingClientRect();
      card.style.width=width+'px';
      const height=card.getBoundingClientRect().height;
      const left=Math.max(12,Math.min(win.innerWidth-width-12,rect.right-width));
      const below=rect.bottom+9,top=below+height<=win.innerHeight-12?below:Math.max(12,Math.min(rect.top-height-9,win.innerHeight-height-12));
      card.style.left=left+'px';card.style.top=top+'px';
    }
    function node(tag,text,className){
      const e=doc.createElement(tag);if(text!==undefined)e.textContent=text;if(className)e.className=className;return e;
    }
    function stat(title,value,change=false){
      const box=node('div',undefined,'flow-trend-stat');box.append(node('span',title));
      const strong=node('strong',value===null?'—':change?signed(value):fmt.format(value));
      if(change&&value!==null)strong.classList.add(value<0?'is-negative':value>0?'is-positive':'is-neutral');
      box.append(strong);$('.flow-trend-stats').append(box);return box;
    }
    function readout(point){
      $('.flow-trend-readout').textContent=label(point.period)+' · '+(point.value===null?'אין נתון מדווח':fmt.format(point.value)+' מיליון ₪');
    }
    function chart(trend){
      const host=$('.flow-trend-chart');host.replaceChildren();
      const width=Math.max(280,Math.min(500,win.innerWidth-60)),height=214,left=60,right=12,top=16,bottom=44;
      const plotW=width-left-right,plotH=height-top-bottom;
      const values=trend.points.filter(p=>p.value!==null).map(p=>p.value),rawMin=Math.min(0,...values),rawMax=Math.max(0,...values);
      const span=rawMax-rawMin||1,min=rawMin<0?rawMin-span*.08:0,max=rawMax>0?rawMax+span*.08:rawMin<0?0:1;
      const y=v=>top+(max-v)/(max-min)*plotH,zero=y(0),slot=plotW/12;
      const svg=doc.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 '+width+' '+height);svg.setAttribute('role','img');svg.setAttribute('aria-label','מגמה חודשית: '+$('#flow-trend-title').textContent);
      function add(tag,attrs,text,parent=svg){const e=doc.createElementNS(ns,tag);for(const [k,v]of Object.entries(attrs))e.setAttribute(k,String(v));if(text!==undefined)e.textContent=text;parent.append(e);return e;}
      const ticks=[min,0,max].filter((v,i,a)=>a.indexOf(v)===i).sort((a,b)=>a-b);
      const tickFormat=Math.max(Math.abs(min),Math.abs(max))<10?fmt:axisFmt;
      for(const tick of ticks){
        add('line',{x1:left,y1:y(tick),x2:width-right,y2:y(tick),class:tick===0?'flow-trend-zero':'flow-trend-grid'});
        add('text',{x:left-7,y:y(tick)+3,'text-anchor':'end',class:'flow-trend-axis'},tickFormat.format(tick));
      }
      trend.points.forEach((point,i)=>{
        const x=left+i*slot,group=add('g',{'data-trend-period':point.period,tabindex:0,role:'img','aria-label':label(point.period)+': '+(point.value===null?'אין נתונים':fmt.format(point.value)+' מיליון שקלים')});
        add('title',{},label(point.period)+' · '+(point.value===null?'אין נתונים':fmt.format(point.value)),group);
        if(point.value===null)add('text',{x:x+slot/2,y:zero-6,'text-anchor':'middle',class:'flow-trend-axis'},'—',group);
        else{
          const py=y(point.value),barH=Math.abs(py-zero);
          const type=point.value<0?'negative':(trend.metric==='net'||trend.metric==='transfers')&&point.value>0?'positive':'balance';
          add('rect',{x:x+slot*.19,y:point.value===0?zero-.5:Math.min(py,zero),width:slot*.62,height:point.value===0?1:Math.max(1,barH),rx:2,class:'flow-trend-bar '+type},undefined,group);
        }
        add('text',{x:x+slot/2,y:height-23,'text-anchor':'middle',class:'flow-trend-axis'},String(point.period).slice(4),group);
        if(i===0||point.period%100===1||i===11)add('text',{x:x+slot/2,y:height-8,'text-anchor':'middle',class:'flow-trend-year'},String(point.period).slice(0,4),group);
        group.addEventListener('pointerenter',()=>readout(point));group.addEventListener('focus',()=>readout(point));group.addEventListener('click',()=>readout(point));
      });
      host.append(svg);readout(trend.points.at(-1));
    }
    function show(cell,pin=false,focusClose=false){
      clearTimers();
      const context=getContext();if(!reader||!context||!cell?.isConnected)return;
      const product=cell.dataset.product,metric=cell.dataset.metric;
      const providerIds=cell.dataset.trendTotal==='true'?context.providerIds:[cell.dataset.provider];
      const trend=reader({providerIds,product,metric,end:context.end});
      if(active&&active!==cell){active.removeAttribute('aria-describedby');active.setAttribute('aria-expanded','false');active.classList.remove('flow-trend-active');}
      active=cell;pinned=pin;current=trend;
      cell.classList.add('flow-trend-active');cell.setAttribute('aria-expanded','true');cell.setAttribute('aria-describedby',card.id);
      $('#flow-trend-title').textContent=Core.metrics.find(m=>m.id===metric).label+' · '+Core.products.find(p=>p.id===product).label;
      $('.flow-trend-subtitle').textContent=cell.dataset.providerLabel;
      $('.flow-trend-range').textContent='12 חודשים · '+label(trend.start)+'–'+label(trend.end)+' · נתונים חודשיים במיליוני ₪';
      $('.flow-trend-stats').replaceChildren();
      if(metric==='assets'){
        const latestBox=stat('נכסים בחודש הסיום',trend.latest);
        if(trend.monthChange!==null)latestBox.append(node('small','שינוי בחודש האחרון: '+signed(trend.monthChange)));
        const box=stat('שינוי לעומת '+label(trend.baseline.period),trend.annualChange,true);
        box.append(node('small',trend.annualChangePercent===null?'אין בסיס לחישוב שינוי באחוזים':signed(trend.annualChangePercent)+'%'));
      }else{
        const title=metric==='transfers'&&trend.total!==null?(trend.total<0?'פדיון נטו ב־12 חודשים':'גיוס נטו ב־12 חודשים'):'סך המדד ב־12 חודשים';
        stat(title,trend.total,metric==='transfers'||metric==='net');
        if(metric==='transfers'||metric==='net'){
          const box=node('div',undefined,'flow-trend-stat');box.append(node('span','חודשים בנטו שלילי'),node('strong',trend.knownMonths?trend.negativeMonths+' / '+trend.knownMonths:'—'));$('.flow-trend-stats').append(box);
        }else stat('ממוצע לחודש',trend.mean);
      }
      let note=metric==='assets'?'יתרות לסוף כל חודש. השינוי בנכסים כולל גם תשואות, ואינו מעיד לבדו על גיוסים.':'כל עמודה מציגה את הסכום באותו חודש, גם כשהתא בטבלה מסכם טווח ארוך יותר.';
      if(trend.knownMonths<12)note+=' חסרים נתונים ב־'+(12-trend.knownMonths)+' חודשים; חוסר אינו אפס.';
      if(metric!=='assets'&&trend.total===null)note+=' הסיכום השנתי אינו מוצג ללא 12 חודשים מלאים.';
      if(cell.dataset.trendTotal==='true')note+=' הסיכום מתייחס לאותם גופים שמוצגים בטבלה.';
      $('.flow-trend-note').textContent=note;
      $('.flow-trend-values').replaceChildren(...trend.points.map(p=>node('li',label(p.period)+': '+(p.value===null?'אין נתונים':fmt.format(p.value)+' מיליון ₪'))));
      card.hidden=false;chart(trend);position();
      if(focusClose)closeButton.focus({preventScroll:true});
    }
    table.addEventListener('pointerover',event=>{
      if(event.pointerType==='touch'||pinned)return;
      const cell=event.target.closest('td[data-metric]');if(!cell||cell===active||cell.contains(event.relatedTarget))return;
      clearTimers();openTimer=win.setTimeout(()=>show(cell),100);
    });
    table.addEventListener('pointerout',event=>{
      const cell=event.target.closest('td[data-metric]');if(!cell||cell.contains(event.relatedTarget)||card.contains(event.relatedTarget))return;scheduleClose();
    });
    table.addEventListener('focusin',event=>{const cell=event.target.closest('td[data-metric]');if(cell&&!restoringFocus)show(cell);});
    table.addEventListener('focusout',event=>{if(!card.contains(event.relatedTarget)&&!active?.contains(event.relatedTarget))scheduleClose();});
    table.addEventListener('click',event=>{
      const cell=event.target.closest('td[data-metric]');if(!cell)return;
      if(active===cell&&pinned)close();else show(cell,true);
    });
    table.addEventListener('keydown',event=>{
      const cell=event.target.closest('td[data-metric]');
      if(cell&&(event.key==='Enter'||event.key===' ')){event.preventDefault();show(cell,true,true);}
    });
    card.addEventListener('pointerenter',()=>win.clearTimeout(closeTimer));card.addEventListener('pointerleave',scheduleClose);
    closeButton.addEventListener('click',()=>close(true));
    doc.addEventListener('keydown',event=>{if(!card.hidden&&event.key==='Escape'){event.preventDefault();close(pinned);}});
    const outside=event=>{if(active&&!card.contains(event.target)&&!active.contains(event.target))close();};
    doc.addEventListener('pointerdown',outside);doc.addEventListener('click',outside);doc.addEventListener('focusin',outside);
    doc.addEventListener('scroll',event=>{if(!card.hidden&&!card.contains(event.target))close();},true);
    win.addEventListener('resize',()=>close());
    return {setData(data){reader=createReader(data);},close,element:card};
  }
  return {createReader,createPopup};
});
