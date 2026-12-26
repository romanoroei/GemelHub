/* Provider flows in NIS millions. Pension cashflows must be official FUND-level exports. */
(function (root) {
  'use strict';
  const products = [
    { id: 'gemel', label: 'גמל', family: 'gemel', classification: 'תגמולים ואישית לפיצויים' },
    { id: 'study', label: 'השתלמות', family: 'gemel', classification: 'קרנות השתלמות' },
    { id: 'investment', label: 'גמל להשקעה', family: 'gemel', classification: 'קופת גמל להשקעה' },
    { id: 'pension', label: 'פנסיה מקיפה', family: 'pension', classification: 'קרנות חדשות' }
  ];
  const metrics = [
    { id: 'transfers', field: 'INTERNAL_TRANSFERS', label: 'ניוד נטו' },
    { id: 'deposits', field: 'DEPOSITS', label: 'הפקדות' },
    { id: 'withdrawals', field: 'WITHDRAWLS', label: 'משיכות' },
    { id: 'net', field: 'NET_MONTHLY_DEPOSITS', label: 'תזרים נטו' },
    { id: 'assets', field: 'TOTAL_ASSETS', label: 'נכסים לסוף התקופה', aggregation: 'end' }
  ];
  const flowMetrics = metrics.filter(m => m.aggregation !== 'end');
  function number(value) {
    if (value === null || value === undefined || String(value).trim() === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  function monthIndex(period) {
    const s = String(period);
    if (!/^\d{6}$/.test(s) || +s.slice(4) < 1 || +s.slice(4) > 12) throw new Error('Invalid month: ' + s);
    return +s.slice(0, 4) * 12 + +s.slice(4) - 1;
  }
  function periodFromIndex(index) {
    return Math.floor(index / 12) * 100 + index % 12 + 1;
  }
  function periodsBetween(start, end) {
    const a = monthIndex(start), b = monthIndex(end);
    if (a > b) throw new Error('Start month must precede end month');
    return Array.from({ length: b - a + 1 }, (_, i) => periodFromIndex(a + i));
  }
  function presetRange(key, end) {
    const index = monthIndex(end);
    const count = { month: 1, ytd: index % 12 + 1, year: 12, three: 36, five: 60 }[key];
    if (!count) throw new Error('Unknown period');
    return { start: periodFromIndex(index - count + 1), end: Number(end) };
  }
  function createCollector(providerForRecord) {
    const cells = new Map(), seen = new Map();
    const coverage = Object.fromEntries(products.map(p => [p.id, new Set()]));
    function add(records, family) {
      for (const r of records) {
        if (family === 'pension' && r.REPORTING_LEVEL !== 'fund') {
          throw new Error('Pension flows require official fund-level records; investment-track sums are invalid');
        }
        const product = products.find(p => p.family === family && p.classification === String(r.FUND_CLASSIFICATION || '').trim());
        if (!product) continue;
        const period = Number(r.REPORT_PERIOD);
        monthIndex(period);
        const fund = String(r.FUND_ID || '').trim();
        if (!fund) throw new Error('Missing FUND_ID');
        const provider = providerForRecord(r);
        if (!provider || !provider.id || !provider.label) throw new Error('Missing provider');
        const pensionFields = { transfers: 'HAAVAROT_BEIN_HAKRANOT', deposits: 'HAFKADOT_LLO_HAAVAROT', withdrawals: 'MSHICHOT_LLO_HAAVAROT', net: 'TZVIRA_NETO' };
        const values = flowMetrics.map(m => number(r[family === 'pension' ? pensionFields[m.id] : m.field]));
        if (family === 'pension' && values.some(v => v === null)) throw new Error('Missing official pension fund cashflow field');
        const assets = number(r.TOTAL_ASSETS);
        if (family === 'pension' && assets === null) throw new Error('Missing official pension fund assets');
        const fingerprint = JSON.stringify([provider.id, product.id, values, assets]);
        const sourceKey = family + ':' + fund + ':' + period;
        if (seen.has(sourceKey)) {
          if (seen.get(sourceKey) !== fingerprint) throw new Error('Conflicting duplicate: ' + sourceKey);
          continue;
        }
        seen.set(sourceKey, fingerprint);
        coverage[product.id].add(period);
        const key = JSON.stringify([provider.id, product.id, period]);
        if (!cells.has(key)) cells.set(key, {
          provider: provider.id, label: provider.label, commercial: !!provider.commercial,
          product: product.id, period, values: [0, 0, 0, 0], missing: [0, 0, 0, 0], assets: 0, assetsMissing: 0, records: 0
        });
        const cell = cells.get(key);
        cell.records++;
        if (assets === null) cell.assetsMissing++; else cell.assets += assets;
        values.forEach((v, i) => v === null ? cell.missing[i]++ : cell.values[i] += v);
      }
    }
    function finish() {
      return {
        schema: 3, unit: 'NIS_MILLIONS', generatedAt: new Date().toISOString(),
        coverage: Object.fromEntries(Object.entries(coverage).map(([k, v]) => [k, [...v].sort((a, b) => a - b)])),
        rows: [...cells.values()].sort((a, b) => a.period - b.period || a.label.localeCompare(b.label, 'he') || a.product.localeCompare(b.product))
      };
    }
    return { add, finish };
  }
  function latestCommonPeriod(data) {
    const sets = products.map(p => new Set(data.coverage[p.id] || []));
    return Math.max(0, ...[...sets[0]].filter(p => sets.every(s => s.has(p))));
  }
  function report(data, start, end, options = {}) {
    const selected = periodsBetween(start, end), selectedSet = new Set(selected);
    const missingMonths = Object.fromEntries(products.map(p => {
      const available = new Set(data.coverage[p.id] || []);
      return [p.id, selected.filter(m => !available.has(m))];
    }));
    const byProvider = new Map();
    for (const row of data.rows) {
      if (!selectedSet.has(row.period) || (!options.includeSector && !row.commercial)) continue;
      if (options.search && !row.label.includes(options.search.trim())) continue;
      if (!byProvider.has(row.provider)) byProvider.set(row.provider, { id: row.provider, label: row.label, products: {} });
      const entry = byProvider.get(row.provider);
      if (!entry.products[row.product]) entry.products[row.product] = { values: [0, 0, 0, 0], missing: [0, 0, 0, 0], assets: null, assetsMissing: 0, assetRecords: 0, records: 0 };
      const cell = entry.products[row.product];
      cell.records += row.records;
      if (row.period === Number(end)) {
        if (cell.assets === null) cell.assets = 0;
        cell.assets += row.assets;
        cell.assetsMissing += row.assetsMissing;
        cell.assetRecords += row.records;
      }
      row.values.forEach((v, i) => cell.values[i] += v);
      row.missing.forEach((v, i) => cell.missing[i] += v);
    }
    const rows = [...byProvider.values()];
    const totals = { label: 'סך הכול לגופים המוצגים', products: {} };
    for (const p of products) {
      for (const entry of rows) {
        const cell = entry.products[p.id];
        if (!cell) continue;
        if (!totals.products[p.id]) totals.products[p.id] = { values: [0, 0, 0, 0], missing: [0, 0, 0, 0], assets: null, assetsMissing: 0, assetRecords: 0, records: 0 };
        const sum = totals.products[p.id];
        sum.records += cell.records;
        if (cell.assets !== null) {
          if (sum.assets === null) sum.assets = 0;
          sum.assets += cell.assets;
          sum.assetsMissing += cell.assetsMissing;
          sum.assetRecords += cell.assetRecords;
        }
        cell.values.forEach((v, i) => sum.values[i] += v);
        cell.missing.forEach((v, i) => sum.missing[i] += v);
      }
    }
    return { rows, totals, missingMonths, months: selected.length };
  }
  const api = { products, metrics, number, monthIndex, periodFromIndex, periodsBetween, presetRange, createCollector, latestCommonPeriod, report };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FlowReportCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
