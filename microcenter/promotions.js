(function (root) {
  "use strict";
  const base = "https://docs.google.com/spreadsheets/d/1FEICDD73pkOQ3JVSHO3uDx8GXc-oJS6xjHdLmbzt1fg";
  const year = 2027;
  const headers = ["活动", "开始时间", "结束时间", "产品", "SKU", "折前价", "取整折后价", "折扣力度"];
  const clean = value => String(value ?? "").trim();
  function date(value, defaultYear) {
    const raw = clean(value);
    // The source uses decimal-looking month.day numbers, not fractions of a month.
    const parts = raw.match(/^(?:(\d{4})[.\/年-])?(\d{1,2})[.\/月-](\d{1,2})日?$/);
    if (!parts) {
      // A Google Sheets date exported as an Excel serial.
      if (/^\d{5}$/.test(raw)) return new Date(Date.UTC(1899, 11, 30 + Number(raw))).toISOString().slice(0, 10);
      return null;
    }
    const y = Number(parts[1] || defaultYear), m = Number(parts[2]), d = Number(parts[3]);
    const result = new Date(Date.UTC(y, m - 1, d));
    if (result.getUTCMonth() !== m - 1 || result.getUTCDate() !== d) return null;
    return result.toISOString().slice(0, 10);
  }
  function number(value) {
    const s = clean(value).replace(/[$,]/g, "");
    return s && Number.isFinite(Number(s)) ? Number(s) : null;
  }
  function normalize({ grid, merges = [] }) {
    const header = grid.find(row => headers.every(label => row.cells.some(cell => clean(cell) === label)));
    if (!header) throw new Error("促销原表缺少必要的表头。");
    const names = header.cells.map(clean);
    const columns = headers.map(label => names.indexOf(label));
    const yearIndex = names.indexOf("年份");
    const titles = new Map(), years = new Map();
    for (const ref of merges) {
      const match = /^([A-Z])(\d+):\1(\d+)$/.exec(ref);
      if (!match) continue;
      const col = match[1].charCodeAt(0) - 65;
      if (col !== columns[0] && col !== yearIndex) continue;
      const value = clean(grid.find(row => row.sourceRow === Number(match[2]))?.cells[col]);
      const map = col === yearIndex ? years : titles;
      if (value) for (let i = Number(match[2]); i <= Number(match[3]); i++) map.set(i, value);
    }
    const items = [], skipped = [];
    for (const { sourceRow, cells } of grid) {
      if (sourceRow <= header.sourceRow) continue;
      const values = columns.map(i => clean(cells[i]));
      if (!values.slice(1, 7).some(Boolean)) continue;
      const [name, from, to, product, sku, before, after, rate] = values;
      const rowYear = Number(clean(cells[yearIndex]) || years.get(sourceRow) || year);
      if (!Number.isInteger(rowYear) || rowYear < 1900 || rowYear > 9999) { skipped.push(sourceRow); continue; }
      const start = date(from, rowYear);
      let end = start && date(to, Number(start.slice(0, 4)));
      if (end && end < start && start.slice(5, 7) === "12" && end.slice(5, 7) === "01" && /^\d{1,2}[.\/月-]/.test(to)) {
        end = date(to, Number(start.slice(0, 4)) + 1);
      }
      if (!start || !end || end < start || !sku) { skipped.push(sourceRow); continue; }
      const discount = number(rate.replace(/%$/, ""));
      items.push({
        title: name || titles.get(sourceRow) || "未命名活动", start, end, product, sku,
        before: number(before), after: number(after),
        discount: discount === null ? null : rate.endsWith("%") ? discount / 100 : discount
      });
    }
    if (!items.length && skipped.length) throw new Error("促销表缺少有效日期或 SKU，请检查原表。");
    items.sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
    return { items, skipped };
  }
  const api = { normalize, url: base + "/edit?gid=0#gid=0", exportUrl: base + "/export?format=xlsx&gid=0" };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MC_PROMOS = api;
})(typeof window !== "undefined" ? window : globalThis);
