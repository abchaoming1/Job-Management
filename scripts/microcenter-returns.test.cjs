const test = require("node:test");
const assert = require("node:assert/strict");
const {normalize,stats,monthly,productRates} = require("../microcenter/returns.js");
const MC = require("../microcenter/data-core.js");
const header = ["Date","SKU","RQST QTY","RCV QTY","Price","QTY Variance","RQST AMT","RCV AMT"];
const rows = (...lines) => normalize([header,...lines].map((cells,i)=>({cells,sourceRow:i+1})));

test("current sales schema distinguishes SKU, model, price and actual REV", () => {
  const [r] = MC.normalizeRows([{sourceRow:1,cells:["Y&M","年份","月份","渠道","Model","SKU","QTY","Price","REV"]},
    {sourceRow:2,cells:["",2026,11,"MC","S820","S820-ST-BK-US",3,104.37,"$313.11"]}]);
  assert.deepEqual([r.model,r.sku,r.qty,r.revenue],["S820","S820-ST-BK-US",3,313.11]);
});
test("blank receipts are excluded, zero is a posted receipt and variance uses paired lines", () => {
  const list = rows(["45753","S803-ST-BK-US",3,null,75.37],["45753","T921",2,0,104.37],["45753","T921",null,1,104.37]);
  assert.equal(list[0].date,"2025-04-06");
  const t = stats(list);
  assert.deepEqual([t.q.qty,t.q.amount,t.r.qty,t.r.count,t.paired,t.delta],[5,434.85,1,2,1,-2]);
  assert.equal(stats(list.slice(0,1)).r.qty,null);
});
test("unknown dates and missing sales never enter the comparable months", () => {
  const list = rows([null,"S820",3,null,104.37],[46112,"T921","f",1,119.97],[46141,"S803",0,2,null],[46371,"T010",1,null,149.97]);
  assert.deepEqual(list.map(r=>r.issues),[["日期"],["申请量"],["单价"],[]]);
  const months = monthly(list,[{year:2026,month:4,qty:50}],2026);
  assert.deepEqual(months.filter(m=>m.comparable).map(m=>m.month),[4]);
  assert.equal(months[3].r.amount,null);
  assert.equal(months[11].q.qty,1);
  assert.equal(months.reduce((s,m)=>s+m.count,0),3);
});
test("product comparison uses the same months and exact SKU or base SKU", () => {
  const list = rows([45734,"S820-B",3,null,10],[46112,"S820-A",2,0,10],[46371,"S820-A",9,null,10]);
  const sales = [{year:2026,month:3,qty:20,baseSku:"S820",sku:"S820-A"},{year:2025,month:3,qty:30,baseSku:"S820",sku:"S820-B"}];
  const rates = productRates(list,sales,2026,0,"model");
  assert.deepEqual(rates.months,[3]);
  assert.deepEqual(rates.current.get("S820"),{units:20,requested:2});
  assert.deepEqual(rates.prior.get("S820"),{units:30,requested:3});
  assert.equal(productRates(list,sales,2026,3,"sku").prior.has("S820-A"),false);
});
