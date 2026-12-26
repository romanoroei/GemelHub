/* Hebrew month selection with deterministic RTL ordering; no native date dialog. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.FlowMonthPicker=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const months=['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'];
  function parse(value){
    const match=String(value||'').match(/^(\d{4})-(\d{2})$/);
    if(!match||Number(match[2])<1||Number(match[2])>12)return null;
    return {year:Number(match[1]),month:Number(match[2]),index:Number(match[1])*12+Number(match[2])-1};
  }
  function create({input,trigger,panel,display}){
    const doc=input.ownerDocument,win=doc.defaultView,grid=panel.querySelector('.month-grid'),yearSelect=panel.querySelector('select');
    const previous=panel.querySelector('[data-year-step="-1"]'),next=panel.querySelector('[data-year-step="1"]');
    let first=null,last=null,year=null;
    function allowed(y,m){const i=y*12+m-1;return first&&last&&i>=first.index&&i<=last.index;}
    function selected(){return parse(input.value);}
    function sync(){
      const p=selected();
      display.textContent=p?months[p.month-1]+' '+p.year:'בחרו חודש';
      if(!panel.hidden){year=p?.year??last.year;render();}
    }
    function close(restoreFocus=true){
      if(panel.hidden)return;
      panel.hidden=true;trigger.setAttribute('aria-expanded','false');
      if(restoreFocus)trigger.focus();
    }
    function render(){
      yearSelect.value=String(year);previous.disabled=year<=first.year;next.disabled=year>=last.year;
      grid.replaceChildren();
      const p=selected();
      months.forEach((label,index)=>{
        const month=index+1,button=doc.createElement('button');
        button.type='button';button.textContent=label;button.dataset.month=String(month);
        button.disabled=!allowed(year,month);
        button.setAttribute('aria-label',label+' '+year);
        button.setAttribute('aria-pressed',String(p?.year===year&&p?.month===month));
        button.addEventListener('click',()=>{
          input.value=year+'-'+String(month).padStart(2,'0');sync();
          input.dispatchEvent(new win.Event('change',{bubbles:true}));close();
        });
        button.addEventListener('keydown',event=>{
          let index=year*12+month-1;
          if(event.key==='ArrowLeft')index++;
          else if(event.key==='ArrowRight')index--;
          else if(event.key==='ArrowDown')index+=3;
          else if(event.key==='ArrowUp')index-=3;
          else if(event.key==='Home')index=year*12;
          else if(event.key==='End')index=year*12+11;
          else return;
          event.preventDefault();index=Math.max(first.index,Math.min(last.index,index));
          year=Math.floor(index/12);render();grid.querySelector('[data-month="'+(index%12+1)+'"]').focus();
        });
        grid.append(button);
      });
    }
    function open(){
      if(!first||!last||trigger.disabled)return;
      doc.querySelectorAll('.month-picker:not([hidden])').forEach(other=>{
        if(other!==panel)other.dispatchEvent(new win.Event('month-picker-dismiss'));
      });
      year=selected()?.year??last.year;year=Math.max(first.year,Math.min(last.year,year));
      panel.hidden=false;trigger.setAttribute('aria-expanded','true');render();
      (grid.querySelector('[aria-pressed="true"]:not(:disabled)')||grid.querySelector('button:not(:disabled)')).focus();
    }
    trigger.addEventListener('click',()=>panel.hidden?open():close());
    previous.addEventListener('click',()=>{if(year>first.year){year--;render();}});
    next.addEventListener('click',()=>{if(year<last.year){year++;render();}});
    yearSelect.addEventListener('change',()=>{year=Number(yearSelect.value);render();});
    panel.querySelector('.month-picker-close').addEventListener('click',()=>close());
    panel.addEventListener('month-picker-dismiss',()=>close(false));
    panel.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();close();}});
    doc.addEventListener('click',event=>{if(!panel.hidden&&!panel.parentElement.contains(event.target))close(false);});
    doc.addEventListener('focusin',event=>{if(!panel.hidden&&!panel.parentElement.contains(event.target))close(false);});
    input.addEventListener('change',sync);
    function configure(min,max){
      first=parse(min);last=parse(max);
      if(!first||!last||first.index>last.index)throw Error('Invalid month picker bounds');
      yearSelect.replaceChildren();
      for(let y=first.year;y<=last.year;y++){const option=doc.createElement('option');option.value=String(y);option.textContent=String(y);yearSelect.append(option);}
      trigger.disabled=false;sync();
    }
    return {configure,sync,close};
  }
  return {create};
});
