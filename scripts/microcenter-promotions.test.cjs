const test = require("node:test");
const assert = require("node:assert/strict");
const { normalize } = require("../microcenter/promotions.js");
const header = ["活动", "开始时间", "结束时间", "产品", "SKU", "折前价", "取整折后价", "折扣力度"];
const grid = (...rows) => [[...header], ...rows].map((cells, i) => ({ cells, sourceRow: i + 1 }));

test("honor the year column, blank year-only rows and merged titles in column B", () => {
  const rows = grid(["A","1.1","1.18","P","S",160,130,"19%"], ["","1.10","1.20","Q","T"], []);
  rows.forEach((row, i) => row.cells.unshift(i === 0 ? "年份" : "2028.0"));
  const { items, skipped } = normalize({ grid: rows, merges: ["B2:B3"] });
  assert.deepEqual(skipped, []);
  assert.deepEqual(items.map(r => [r.start, r.title]), [["2028-01-01", "A"], ["2028-01-10", "A"]]);
  assert.equal(items[0].discount, 0.19);
});

test("use only merged titles, preserve overlapping SKU dates and read source discounts", () => {
  const { items, skipped } = normalize({
    grid: grid(
      ["平销","1.21","2.3","OpenRun Pro","S810","159.95","109.95","0.31"],
      ["","1.1","1.18","OpenDots ONE","E310","169.95","129.95","24%"],
      ["情人节","2.4","2.15","OpenRun Pro 2","S820","179.95","139.95","0.22"],
      [], ["","2.15","2.28","OpenDots ONE","E310","169.95","139.95","0.18"]
    ), merges: ["A2:A3", "A4:A5"]
  });
  assert.deepEqual(skipped, []);
  assert.equal(items[0].title, "平销");
  assert.equal(items[0].start, "2027-01-01");
  assert.equal(items[0].discount, 0.24);
  assert.equal(items[1].end, "2027-02-03");
  assert.equal(items[1].after, 109.95);
  assert.equal(items[3].title, "未命名活动");
  assert.equal(items.filter(r => r.start <= "2027-02-15" && r.end >= "2027-02-15").length, 2);
});
test("retain explicit dates, flag incomplete rows and reject schema changes", () => {
  const { items, skipped } = normalize({ grid: grid(
    ["A","12.28","1.2","P","S"],
    ["B","2028-02-29","2028-03-01","P","T"],
    ["C","2.29","3.1","P","U"]
  ) });
  assert.equal(items[0].end, "2028-01-02");
  assert.equal(items[1].start, "2028-02-29");
  assert.equal(items[1].discount, null);
  assert.deepEqual(skipped, [4]);
  assert.throws(() => normalize({ grid: [] }), /表头/);
});
