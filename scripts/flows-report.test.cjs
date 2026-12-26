const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../js/flows-core.js');
const record = (overrides = {}) => ({
  FUND_ID: 1, FUND_CLASSIFICATION: 'תגמולים ואישית לפיצויים', REPORT_PERIOD: 202611,
  TOTAL_ASSETS: 100, DEPOSITS: 20, WITHDRAWLS: 5, INTERNAL_TRANSFERS: -7, NET_MONTHLY_DEPOSITS: 8,
  HAFKADOT_LLO_HAAVAROT:20,MSHICHOT_LLO_HAAVAROT:5,HAAVAROT_BEIN_HAKRANOT:-7,TZVIRA_NETO:8, ...overrides
});
const provider = r => ({ id: r.provider || 'א', label: r.provider || 'א', commercial: !r.sector });
test('presets include the end month and cross calendar/leap-year boundaries', () => {
  assert.deepEqual(Core.presetRange('month', 202611), {start:202611,end:202611});
  assert.deepEqual(Core.presetRange('ytd', 202611), {start:202601,end:202611});
  assert.deepEqual(Core.presetRange('year', 202611), {start:202512,end:202611});
  assert.deepEqual(Core.presetRange('three', 202611), {start:202312,end:202611});
  assert.deepEqual(Core.presetRange('five', 202611), {start:202112,end:202611});
  assert.equal(Core.periodsBetween(202312, 202402).length, 3);
  assert.throws(() => Core.periodsBetween(202602, 202601));
  assert.throws(() => Core.monthIndex(202613));
});
test('all four metrics stay distinct; intra-provider transfers cancel', () => {
  const c = Core.createCollector(provider);
  c.add([record(), record({FUND_ID:2, INTERNAL_TRANSFERS:7, NET_MONTHLY_DEPOSITS:22})], 'gemel');
  const r = Core.report(c.finish(), 202611, 202611);
  assert.deepEqual(r.rows[0].products.gemel.values, [0, 40, 10, 30]);
  assert.equal(r.rows[0].products.study, undefined);
});
test('null/empty fields remain missing and do not become zero', () => {
  const c = Core.createCollector(provider);
  c.add([record({INTERNAL_TRANSFERS:null}), record({FUND_ID:2, INTERNAL_TRANSFERS:0})], 'gemel');
  const r = Core.report(c.finish(), 202611, 202611);
  assert.equal(r.totals.products.gemel.missing[0], 1);
  assert.equal(Core.number(''), null);
  assert.equal(Core.number('0'), 0);
  assert.equal(Core.number('oops'), null);
});
test('duplicates are deduplicated; conflicting records fail rather than inflate totals', () => {
  const c = Core.createCollector(provider);
  c.add([record(), record()], 'gemel');
  assert.equal(c.finish().rows[0].records, 1);
  assert.throws(() => c.add([record({DEPOSITS:99})], 'gemel'), /Conflicting/);
});
test('classification, family and historical providers are preserved', () => {
  const c = Core.createCollector(provider);
  c.add([record(), record({FUND_ID:2,FUND_CLASSIFICATION:'קופת גמל להשקעה'}),
    record({FUND_ID:3,FUND_CLASSIFICATION:'קרנות השתלמות'}),
    record({FUND_ID:4,FUND_CLASSIFICATION:'מרכזית לפיצויים'})], 'gemel');
  c.add([record({FUND_CLASSIFICATION:'קרנות חדשות',REPORTING_LEVEL:'fund'})], 'pension');
  assert.deepEqual(Object.keys(Core.report(c.finish(),202611,202611).rows[0].products).sort(), ['gemel','investment','pension','study']);
  assert.equal(Core.latestCommonPeriod(c.finish()), 202611);
});
test('range excludes outside months; totals follow search and sector filters', () => {
  const c = Core.createCollector(provider);
  c.add([record(),record({FUND_ID:2,provider:'ב',sector:true}),record({REPORT_PERIOD:202610})], 'gemel');
  const d = c.finish();
  assert.equal(Core.report(d,202611,202611).totals.products.gemel.values[0], -7);
  assert.equal(Core.report(d,202611,202611,{includeSector:true}).totals.products.gemel.values[0], -14);
  assert.equal(Core.report(d,202611,202611,{includeSector:true,search:'ב'}).rows.length, 1);
  assert.deepEqual(Core.report(d,202609,202611).missingMonths.gemel,[202609]);
});
test('latest period must be common to all product families', () => {
  const c = Core.createCollector(provider);
  for (const [i, p] of Core.products.entries()) c.add([record({FUND_ID:i + 1,FUND_CLASSIFICATION:p.classification,REPORTING_LEVEL:p.family === 'pension' ? 'fund' : undefined})], p.family);
  c.add([record({REPORT_PERIOD:202612})], 'gemel');
  assert.equal(Core.latestCommonPeriod(c.finish()),202611);
});

test('Menora November 2026 uses official fund 168 cashflows, never track sums', () => {
  const c = Core.createCollector(provider);
  c.add([record({
    FUND_ID:168,FUND_CLASSIFICATION:'קרנות חדשות',REPORTING_LEVEL:'fund',
    HAAVAROT_BEIN_HAKRANOT:-675.87,HAFKADOT_LLO_HAAVAROT:1612.28,
    MSHICHOT_LLO_HAAVAROT:707.30,TZVIRA_NETO:229.11,
    INTERNAL_TRANSFERS:183.51,WITHDRAWLS:1649.53,NET_MONTHLY_DEPOSITS:146.26
  })], 'pension');
  assert.deepEqual(Core.report(c.finish(),202611,202611).rows[0].products.pension.values,
    [-675.87,1612.28,707.30,229.11]);
  assert.throws(() => c.add([record({FUND_ID:2009,FUND_CLASSIFICATION:'קרנות חדשות'})], 'pension'),
    /official fund-level/);
});

test('assets are an end-of-period stock, while cashflows accumulate across the selected months',()=>{
  const c=Core.createCollector(provider);
  c.add([record({REPORT_PERIOD:202601,TOTAL_ASSETS:100}),
    record({REPORT_PERIOD:202602,TOTAL_ASSETS:150}),
    record({FUND_ID:2,REPORT_PERIOD:202602,TOTAL_ASSETS:60})],'gemel');
  const r=Core.report(c.finish(),202601,202602);
  assert.equal(r.rows[0].products.gemel.assets,210);
  assert.equal(r.rows[0].products.gemel.values[0],-21);
  assert.equal(r.totals.products.gemel.assets,210);
  assert.equal(Core.report(c.finish(),202601,202601).totals.products.gemel.assets,100);
});
test('assets never carry forward a stale balance or turn missing into zero',()=>{
  const c=Core.createCollector(provider);
  c.add([record({provider:'closed',REPORT_PERIOD:202601,TOTAL_ASSETS:50}),
    record({provider:'active',REPORT_PERIOD:202602,TOTAL_ASSETS:100}),
    record({FUND_ID:2,provider:'active',REPORT_PERIOD:202602,TOTAL_ASSETS:null})],'gemel');
  const r=Core.report(c.finish(),202601,202602);
  assert.equal(r.rows.find(r=>r.label==='closed').products.gemel.assets,null);
  assert.equal(r.rows.find(r=>r.label==='active').products.gemel.assetsMissing,1);
  assert.equal(r.totals.products.gemel.assetsMissing,1);
  assert.equal(r.totals.products.gemel.assets,100);
});
test('end balances respect search, sector filters, and conflicting duplicate detection',()=>{
  const c=Core.createCollector(provider);
  c.add([record(),record({FUND_ID:2,provider:'sector',sector:true,TOTAL_ASSETS:500})],'gemel');
  const d=c.finish();
  assert.equal(Core.report(d,202611,202611).totals.products.gemel.assets,100);
  assert.equal(Core.report(d,202611,202611,{includeSector:true}).totals.products.gemel.assets,600);
  assert.equal(Core.report(d,202611,202611,{includeSector:true,search:'sector'}).totals.products.gemel.assets,500);
  assert.throws(()=>c.add([record({TOTAL_ASSETS:101})],'gemel'),/Conflicting/);
});
test('the Phoenix transfer/net distinction follows the published fields, without substituting deposits for transfers',()=>{
  const c=Core.createCollector(provider);
  c.add([record({provider:'הפניקס',INTERNAL_TRANSFERS:3446,DEPOSITS:1081.86,WITHDRAWLS:809.16,NET_MONTHLY_DEPOSITS:3718.7})],'gemel');
  const values=Core.report(c.finish(),202611,202611).rows[0].products.gemel.values;
  assert.deepEqual(values,[3446,1081.86,809.16,3718.7]);
  assert.ok(Math.abs(values[0]+values[1]-values[2]-values[3])<0.00001);
});
