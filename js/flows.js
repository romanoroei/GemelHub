/* global FlowReportCore, FlowMonthPicker, FlowTrend */
(function () {
  'use strict';
  const Core = FlowReportCore;
  const $ = id => document.getElementById(id);
  const table = $('flows-table');
  if (!table) return;
  const monthPickers = ['start','end'].map(id => FlowMonthPicker.create({input:$(id),trigger:$(id+'-trigger'),panel:$(id+'-picker'),display:$(id+'-display')}));
  const format = new Intl.NumberFormat('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const state = { data: null, start: null, end: null, metric: 'transfers', sort: { product: null, index: 0, direction: -1 }, report: null };
  const trendPopup=FlowTrend.createPopup({table,getContext:()=>state.data&&state.report?{end:state.end,providerIds:state.report.rows.map(row=>row.id)}:null});
  const descriptions = {
    transfers: 'ניוד נטו הוא יתרת ההעברות בין גופים בתקופה שנבחרה. בפנסיה הנתון נלקח ישירות מהדיווח הרשמי ברמת הקרן.',
    deposits: 'הפקדות הן כספים שהופקדו לקופות; הן אינן ניודים נכנסים.',
    withdrawals: 'משיכות הן כספים שנמשכו מהקופות; הן אינן ניודים יוצאים.',
    net: 'תזרים נטו = הפקדות פחות משיכות, בתוספת ניוד נטו. ניוד נטו כולל העברות בלבד.',
    assets: 'סך הנכסים הוא היתרה לסוף חודש הסיום שנבחר. אין לחבר יתרות של כמה חודשים; הנתון כולל גם את השפעת התשואות.',
    detail: 'לכל מוצר מוצגים ניוד נטו, הפקדות, משיכות, תזרים נטו ונכסים. התנועות מצטברות בתקופה שנבחרה; הנכסים הם יתרה לסוף חודש הסיום בלבד.'
  };
  function monthInput(p) { return String(p).slice(0, 4) + '-' + String(p).slice(4); }
  function monthLabel(p) { return String(p).slice(4) + '/' + String(p).slice(0, 4); }
  function inputPeriod(value) {
    if (!/^\d{4}-\d{2}$/.test(value)) throw new Error('יש לבחור חודש התחלה וחודש סיום.');
    const p = Number(value.replace('-', ''));
    Core.monthIndex(p);
    return p;
  }
  function notice(message, error = false) {
    $('notice').textContent = message;
    $('notice').classList.toggle('error', error);
  }
  function metrics() {
    return state.metric === 'detail' ? Core.metrics.map((m, index) => ({ ...m, index })) :
      Core.metrics.map((m, index) => ({ ...m, index })).filter(m => m.id === state.metric);
  }
  function valueFor(entry, product, index) {
    const cell = entry.products[product];
    if (!cell) return null;
    if (Core.metrics[index].id === 'assets') return cell.assets === null || cell.assetsMissing || state.report.missingMonths[product].includes(state.end) ? null : cell.assets;
    if (cell.missing[index] || state.report.missingMonths[product].length) return null;
    return cell.values[index];
  }
  function rowTotal(entry,index) {
    const present=Core.products.filter(p=>entry.products[p.id]);
    const values=present.map(p=>valueFor(entry,p.id,index));
    return !values.length||values.some(v=>v===null)?null:values.reduce((sum,v)=>sum+v,0);
  }
  function sortedRows() {
    const { product, index, direction } = state.sort;
    return [...state.report.rows].sort((a, b) => {
      if (product === 'name') return direction * a.label.localeCompare(b.label, 'he');
      const value = entry => {
        if (product === 'total') return rowTotal(entry,index);
        if (product) return valueFor(entry, product, index);
        const defaultIndex = state.metric === 'detail' ? 0 : Core.metrics.findIndex(m => m.id === state.metric);
        const known = Core.products.map(p => valueFor(entry, p.id, defaultIndex)).filter(v => v !== null);
        return known.length ? known.reduce((sum, v) => sum + v, 0) : null;
      };
      const av = value(a), bv = value(b);
      if (av === null || bv === null) return av === bv ? a.label.localeCompare(b.label, 'he') : av === null ? 1 : -1;
      return direction * (av - bv) || a.label.localeCompare(b.label, 'he');
    });
  }
  function sortable(th, label, product, index) {
    const active = state.sort.product === product && state.sort.index === index;
    th.setAttribute('aria-sort', active ? state.sort.direction === 1 ? 'ascending' : 'descending' : 'none');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label + (active ? state.sort.direction === 1 ? ' ↑' : ' ↓' : ' ↕');
    button.addEventListener('click', () => {
      state.sort = { product, index, direction: active ? -state.sort.direction : -1 };
      renderTable();
    });
    th.append(button);
  }
  function renderTable() {
    trendPopup.close();
    const visible = metrics(), detailed = visible.length > 1;
    table.classList.toggle('flow-detail',detailed);
    table.querySelector('colgroup')?.remove();
    const columns=document.createElement('colgroup');
    const providerColumn=document.createElement('col');providerColumn.className='flow-provider-column';columns.append(providerColumn);
    for(const product of Core.products)for(const metric of visible){
      const col=document.createElement('col');col.dataset.product=product.id;columns.append(col);
    }
    if(!detailed){const col=document.createElement('col');col.className='flow-total-column';columns.append(col);}
    table.insertBefore(columns,table.tHead);
    const head = table.tHead;
    head.replaceChildren();
    const first = head.insertRow();
    const name = document.createElement('th');
    name.scope = 'col'; name.id='flow-provider-heading';
    if (detailed) name.rowSpan = 2;
    sortable(name, 'גוף מנהל', 'name', 0);
    first.append(name);
    const second = detailed ? head.insertRow() : null;
    for (const product of Core.products) {
      const th = document.createElement('th');
      th.scope = detailed ? 'colgroup' : 'col';
      th.dataset.product=product.id;th.classList.add('flow-group-start');
      th.id=detailed?'flow-group-'+product.id:'flow-head-'+product.id+'-'+visible[0].id;
      if (detailed) {
        th.colSpan = visible.length;
        th.classList.add('flow-product-group');
        th.textContent = product.label;
        first.append(th);
        for (const metric of visible) {
          const sub = document.createElement('th');
          sub.scope = 'col';sub.dataset.product=product.id;sub.id='flow-head-'+product.id+'-'+metric.id;
          if(metric.index===visible[0].index)sub.classList.add('flow-group-start');
          sortable(sub, metric.label, product.id, metric.index);
          second.append(sub);
        }
      } else {
        sortable(th, product.label, product.id, visible[0].index);
        first.append(th);
      }
    }
    if(!detailed){const th=document.createElement('th');th.scope='col';th.id='flow-total-heading';th.className='flow-row-total';sortable(th,'סך הכול','total',visible[0].index);first.append(th);}
    table.tBodies[0].replaceChildren();
    table.tFoot.replaceChildren();
    const appendRow = (entry, section) => {
      const row = section.insertRow(), label = document.createElement('td');
      const isTotal = section === table.tFoot;
      if (isTotal) row.className = 'average-row';
      label.scope = 'row';
      label.title = entry.label;
      if (isTotal) label.textContent = entry.label;
      else {
        const provider = document.createElement('div'); provider.className = 'provider-cell';
        const name = document.createElement('div'); name.className = 'prov-name';
        const text = document.createElement('span'); text.className = 'prov-name-text'; text.textContent = entry.label;
        if (typeof CONFIG !== 'undefined' && CONFIG.PROVIDER_COLORS?.[entry.label]) name.style.color = CONFIG.PROVIDER_COLORS[entry.label];
        name.append(text);provider.append(name);label.append(provider);
      }
      row.append(label);
      for (const product of Core.products) for (const metric of visible) {
        const cell = row.insertCell(), value = valueFor(entry, product.id, metric.index);
        cell.className = 'yield-cell flow-metric';cell.dataset.product=product.id;
        cell.dataset.metric=metric.id;cell.dataset.provider=isTotal?'':entry.id;cell.dataset.providerLabel=entry.label;cell.dataset.trendTotal=String(isTotal);
        cell.tabIndex=0;cell.setAttribute('aria-haspopup','dialog');cell.setAttribute('aria-expanded','false');
        cell.setAttribute('aria-label',entry.label+' · '+product.label+' · '+metric.label+' — הצגת מגמת 12 חודשים');
        if(metric.index===visible[0].index)cell.classList.add('flow-group-start');
        cell.setAttribute('headers','flow-provider-heading '+(detailed?'flow-group-'+product.id+' ':'')+'flow-head-'+product.id+'-'+metric.id);
        if (value === null) {
          cell.textContent = '—'; cell.classList.add('missing');
          cell.title = state.report.missingMonths[product.id].length ? 'חסרים חודשי דיווח למוצר בתקופה זו' :
            entry.products[product.id] ? 'חלק מנתוני המדד חסרים בתקופה זו' : 'אין נתונים לגוף ולמוצר בתקופה זו';
        } else {
          const rounded = Math.abs(value) < 0.05 ? 0 : value;
          if (isTotal) cell.textContent = format.format(rounded);
          else {
            const wrap=document.createElement('span');wrap.className='yield-value-wrap';
            const shell=document.createElement('span');shell.className='yield-number-shell';
            const number=document.createElement('span');number.className='yield-number';number.textContent=format.format(rounded);
            shell.append(number);wrap.append(shell);cell.append(wrap);
          }
          if (metric.id === 'transfers' || metric.id === 'net') cell.classList.add(rounded < 0 ? 'negative' : rounded > 0 ? 'positive' : 'neutral');
        }
      }
      if(!detailed){
        const cell=row.insertCell(),value=rowTotal(entry,visible[0].index);
        cell.className='yield-cell flow-metric flow-row-total';
        cell.setAttribute('headers','flow-provider-heading flow-total-heading');
        cell.textContent=value===null?'—':format.format(Math.abs(value)<0.05?0:value);
        cell.title='סך ארבעת המוצרים המוצגים; מוצרים ללא פעילות אינם נכללים. נתון חסר מונע סיכום מלא.';
        if(value===null)cell.classList.add('missing');
        else if(['transfers','net'].includes(visible[0].id))cell.classList.add(value<0?'negative':value>0?'positive':'neutral');
      }
    };
    const rows = sortedRows();
    if (!rows.length) {
      const cell = table.tBodies[0].insertRow().insertCell();
      cell.colSpan = 1 + Core.products.length * visible.length + (detailed?0:1);
      cell.textContent = 'לא נמצאו נתונים התואמים לטווח ולסינון שנבחרו.';
    } else {
      rows.forEach(row => appendRow(row, table.tBodies[0]));
      appendRow(state.report.totals, table.tFoot);
    }
    $('row-count').textContent = rows.length + ' גופים';
    $('export').disabled = !rows.length;
  }
  function render() {
    if (!state.data) return;
    state.report = Core.report(state.data, state.start, state.end, { includeSector: $('sector').checked, search: $('search').value });
    const missing = Core.products.filter(p => state.metric === 'assets' ? state.report.missingMonths[p.id].includes(state.end) : state.report.missingMonths[p.id].length);
    notice(missing.length ? 'חסרים חודשי דיווח עבור ' + missing.map(p => p.label).join(', ') + '. הסכומים החלקיים של מוצרים אלה אינם מוצגים.' : '');
    $('metric-description').textContent = descriptions[state.metric];
    const label = state.metric === 'detail' ? 'כל המדדים' : Core.metrics.find(m => m.id === state.metric).label;
    $('table-title').textContent = label;
    $('range-label').textContent = monthLabel(state.start) + ' – ' + monthLabel(state.end) + ' · ' + state.report.months + ' חודשי דיווח · מיליוני ₪';
    table.caption.textContent = label + ', ' + $('range-label').textContent;
    renderTable();
  }
  function setRange(start, end, preset) {
    if (!state.data) return;
    if (start > end) throw new Error('חודש ההתחלה חייב להיות מוקדם מחודש הסיום או זהה לו.');
    Core.periodsBetween(start, end);
    const commonFirst = Math.max(...Core.products.map(p => state.data.coverage[p.id][0]));
    if (start < commonFirst || end > state.data.latestPeriod) throw new Error('בחרו טווח בין ' + monthLabel(commonFirst) + ' לבין ' + monthLabel(state.data.latestPeriod) + '.');
    state.start = start; state.end = end;
    $('start').value = monthInput(start); $('end').value = monthInput(end);
    monthPickers.forEach(picker => picker.sync());
    document.querySelectorAll('[data-period]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.period === preset)));
    render();
    if (new URLSearchParams(location.search).get('app') === 'flows') {
      const url = new URL(location.href);
      url.searchParams.set('start',String(start));url.searchParams.set('end',String(end));url.searchParams.set('metric',state.metric);
      history.replaceState({app:'flows'},'',url.toString());
    }
  }
  function exportCsv() {
    if (!state.report || !state.report.rows.length) return;
    const visible = metrics();
    const quote = value => '"' + String(value).replace(/"/g, '""') + '"';
    const safeLabel = text => /^[=+\-@\t\r\n]/.test(text) ? "'" + text : text;
    const lines = [
      ['דוח המגייסים והפודים — מיליוני שקלים', monthLabel(state.start), monthLabel(state.end)],
      ['גוף מנהל', ...Core.products.flatMap(p => visible.map(m => p.label + ' — ' + m.label)),...(state.metric==='detail'?[]:['סך הכול'])]
    ];
    for (const entry of [...sortedRows(), state.report.totals]) lines.push([
      safeLabel(entry.label),
      ...Core.products.flatMap(p => visible.map(m => {
        const v = valueFor(entry, p.id, m.index);
        return v === null ? '' : v.toFixed(2);
      })),
      ...(state.metric==='detail'?[]:[rowTotal(entry,visible[0].index)?.toFixed(2)??''])
    ]);
    const blob = new Blob(['\uFEFF', lines.map(row => row.map(quote).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = 'gemelhub-flows-' + state.start + '-' + state.end + '.csv';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function guard(action) { try { action(); } catch (error) { notice(error.message, true); } }
  document.querySelectorAll('[data-period]').forEach(button => {
    button.disabled = true;
    button.addEventListener('click', () => guard(() => {
      if (!state.data) return;
      const range = Core.presetRange(button.dataset.period, state.data.latestPeriod);
      setRange(range.start, range.end, button.dataset.period);
    }));
  });
  $('range-form').addEventListener('submit', event => {
    event.preventDefault();
    guard(() => setRange(inputPeriod($('start').value), inputPeriod($('end').value), null));
  });
  $('metric').addEventListener('change', () => {
    state.metric = $('metric').value;
    state.sort = { product: null, index: 0, direction: -1 };
    if (state.data) guard(() => setRange(state.start, state.end, document.querySelector('[data-period][aria-pressed=true]')?.dataset.period));
  });
  $('search').addEventListener('input', render);
  $('sector').addEventListener('change', render);
  $('export').addEventListener('click', exportCsv);
  let loading = null;
  async function load() {
    try {
      const response = await fetch('data/ckan/flows-report.json', { cache: 'no-cache' });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const data = await response.json();
      if (data.schema !== 3 || data.pensionReportingLevel !== 'fund' || data.unit !== 'NIS_MILLIONS' || !Array.isArray(data.rows) || !Core.latestCommonPeriod(data)) throw new Error('Invalid report data');
      state.data = data;
      trendPopup.setData(data);
      state.data.latestPeriod = Core.latestCommonPeriod(data);
      const first = Math.max(...Core.products.map(p => data.coverage[p.id][0]));
      for (const id of ['start', 'end']) {
        $(id).min = monthInput(first); $(id).max = monthInput(data.latestPeriod);
      }
      monthPickers.forEach(picker => picker.configure(monthInput(first),monthInput(data.latestPeriod)));
      $('latest').textContent = 'חודש הדיווח האחרון: ' + monthLabel(data.latestPeriod);
      document.querySelectorAll('[data-period]').forEach(button => { button.disabled = false; });
      const params = new URLSearchParams(location.search);
      const metric = params.get('metric');
      if ([...Core.metrics.map(m => m.id), 'detail'].includes(metric)) {
        state.metric = metric; $('metric').value = metric;
      }
      const range = Core.presetRange('month', data.latestPeriod);
      if (params.has('start') || params.has('end')) {
        try { setRange(Number(params.get('start')), Number(params.get('end')), null); }
        catch { setRange(range.start, range.end, 'month'); notice('הטווח בקישור אינו זמין. מוצג החודש האחרון.'); }
      } else setRange(range.start, range.end, 'month');
    } catch (error) {
      state.data = null;
      $('latest').textContent = 'הדוח אינו זמין כרגע';
      table.tBodies[0].rows[0].cells[0].textContent = 'לא ניתן לטעון את הדוח.';
      notice('לא ניתן לטעון את נתוני הדוח. נסו לרענן את העמוד בעוד מספר דקות.', true);
      console.error('Flow report load failed', error);
    }
  }
  window.FlowReport = {
    open() {
      if (state.data) { setRange(state.start,state.end,document.querySelector('[data-period][aria-pressed=true]')?.dataset.period); return Promise.resolve(); }
      if (!loading) loading = load().finally(() => { loading = null; });
      return loading;
    }
  };
})();
