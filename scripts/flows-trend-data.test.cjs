const {test}=require('node:test'),assert=require('node:assert/strict'),Core=require('../js/flows-core.js'),{createReader}=require('../js/flows-trend.js');
function fixture(){
 const periods=Core.periodsBetween(202511,202611);
 const rows=periods.flatMap((period,i)=>['A','B'].map(provider=>({provider,product:'gemel',period,values:provider==='A'?[i%2?20:-10,100+i,30,70+i+(i%2?20:-10)]:[1,10,3,8],missing:[0,0,0,0],assets:provider==='A'?100+i*5:50+i,assetsMissing:0,records:1})));
 return {schema:3,unit:'NIS_MILLIONS',coverage:{gemel:periods,study:[],investment:[],pension:[]},rows};
}
test('monthly flow trend has exactly the twelve reporting months and preserves signs',()=>{
 const read=createReader(fixture()),trend=read({providerIds:['A'],product:'gemel',metric:'transfers',end:202611});
 assert.equal(trend.start,202512);assert.equal(trend.end,202611);assert.equal(trend.points.length,12);
 assert.equal(trend.total,60);assert.equal(trend.negativeMonths,6);assert.equal(trend.knownMonths,12);
 assert.equal(trend.points[0].value,20);assert.equal(trend.points.at(-1).value,-10);
 const net=read({providerIds:['A'],product:'gemel',metric:'net',end:202611});
 assert.notEqual(net.total,trend.total);
});
test('asset trend uses ending balances and the thirteenth baseline for a real annual change',()=>{
 const trend=createReader(fixture())({providerIds:['A'],product:'gemel',metric:'assets',end:202611});
 assert.equal(trend.latest,160);assert.equal(trend.baseline.period,202511);assert.equal(trend.baseline.value,100);
 assert.equal(trend.annualChange,60);assert.equal(trend.annualChangePercent,60);assert.equal(trend.monthChange,5);
 assert.equal(trend.total,null);assert.equal(trend.mean,null);assert.equal(trend.points[0].value,105);
});
test('missing data remains a gap and prevents a partial cashflow total from looking annual',()=>{
 const data=fixture(),row=data.rows.find(r=>r.provider==='A'&&r.period===202604);
 row.missing[0]=1;row.assetsMissing=1;
 const read=createReader(data),flow=read({providerIds:['A'],product:'gemel',metric:'transfers',end:202611});
 assert.equal(flow.points.find(p=>p.period===202604).value,null);assert.equal(flow.total,null);assert.equal(flow.knownMonths,11);
 assert.equal(read({providerIds:['A'],product:'gemel',metric:'assets',end:202611}).points.find(p=>p.period===202604).value,null);
 data.coverage.gemel=data.coverage.gemel.filter(p=>p!==202605);
 assert.equal(createReader(data)({providerIds:['A'],product:'gemel',metric:'net',end:202611}).points.find(p=>p.period===202605).value,null);
});
test('zero is kept as zero; a zero asset baseline never produces an infinite percentage',()=>{
 const data=fixture();data.rows.find(r=>r.provider==='A'&&r.period===202511).assets=0;
 data.rows.find(r=>r.provider==='A'&&r.period===202604).values[0]=0;
 const read=createReader(data),assets=read({providerIds:['A'],product:'gemel',metric:'assets',end:202611});
 assert.equal(assets.annualChange,160);assert.equal(assets.annualChangePercent,null);
 const flow=read({providerIds:['A'],product:'gemel',metric:'transfers',end:202611});
 assert.equal(flow.points.find(p=>p.period===202604).value,0);assert.equal(flow.knownMonths,12);
});
test('footer trends use exactly the displayed provider cohort without duplicate counting',()=>{
 const read=createReader(fixture()),args={product:'gemel',metric:'transfers',end:202611};
 const a=read({...args,providerIds:['A']}),b=read({...args,providerIds:['B']}),both=read({...args,providerIds:['A','B','A']});
 assert.equal(both.total,a.total+b.total);both.points.forEach((p,i)=>assert.equal(p.value,a.points[i].value+b.points[i].value));
 const none=read({...args,providerIds:['unknown']});assert.equal(none.knownMonths,0);assert.equal(none.total,null);
});
test('new or closed providers have missing months, never invented zero history or carried-forward assets',()=>{
 const data=fixture();data.rows=data.rows.filter(r=>r.provider!=='A'||r.period>=202609);
 const read=createReader(data),args={providerIds:['A'],product:'gemel',end:202611};
 assert.equal(read({...args,metric:'net'}).knownMonths,3);assert.equal(read({...args,metric:'net'}).total,null);
 assert.equal(read({...args,metric:'assets'}).annualChange,null);
 data.rows=data.rows.filter(r=>r.provider!=='A'||r.period!==202611);
 assert.equal(createReader(data)({...args,metric:'assets'}).latest,null);
});
test('conflicting monthly cache identity is rejected instead of inflating a chart',()=>{
 const data=fixture();data.rows.push({...data.rows[0]});assert.throws(()=>createReader(data),/Duplicate/);
});
