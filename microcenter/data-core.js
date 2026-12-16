(function (root) {
  "use strict";
  const SOURCE = {
    sheetId: "1tetkgHxxY_2ci3O72AGX_yK2PRwfYQ5459p7LEmmvbs",
    gid: "0",
    sheetName: "Sales Data",
    channel: "MC",
  };
  SOURCE.url = `https://docs.google.com/spreadsheets/d/${SOURCE.sheetId}/edit?gid=${SOURCE.gid}#gid=${SOURCE.gid}`;
  SOURCE.exportUrl = `https://docs.google.com/spreadsheets/d/${SOURCE.sheetId}/export?format=xlsx`;
  const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

  function numeric(value) {
    if (value === null || value === undefined || String(value).trim() === "") return null;
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    const clean = String(value).trim().replace(/USD|US\$/gi, "").replace(/[$,\s]/g, "").replace(/^\((.*)\)$/, "-$1");
    if (!clean || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(clean)) return null;
    return Number(clean);
  }

  function normalizeRows(grid) {
    const labels = ["年份", "月份", "渠道", "SKU", "MODEL", "QTY", "REV"];
    const normalizeLabel = v => String(v ?? "").trim().toUpperCase();
    const header = grid.find(({ cells }) => {
      const names = cells.map(normalizeLabel);
      return labels.every(name => names.includes(name));
    });
    if (!header) {
      throw new Error("销售表列结构已变化，请检查年份、月份、渠道、SKU、Model、QTY、REV 列。");
    }
    const names = header.cells.map(normalizeLabel);
    const [yearCol, monthCol, channelCol, skuCol, modelCol, qtyCol, revCol, priceCol, periodCol] =
      [...labels, "PRICE", "Y&M"].map(name => {
        if (names.indexOf(name) !== names.lastIndexOf(name)) throw new Error(`销售表列结构异常，${name} 列重复。`);
        return names.indexOf(name);
      });
    const records = [];
    for (const { sourceRow, cells } of grid) {
      if (sourceRow <= header.sourceRow || String(cells[channelCol] || "").trim().toUpperCase() !== SOURCE.channel) continue;
      const year = numeric(cells[yearCol]), month = numeric(cells[monthCol]);
      if (!Number.isInteger(year) || year < 2000 || !Number.isInteger(month) || month < 1 || month > 12) {
        throw new Error(`原表第 ${sourceRow} 行的 MC 年份或月份无效。`);
      }
      const qty = numeric(cells[qtyCol]), revenue = numeric(cells[revCol]), price = numeric(cells[priceCol]);
      for (const [index, value, name] of [[qtyCol, qty, "QTY"], [revCol, revenue, "REV"]]) {
        if (cells[index] !== null && cells[index] !== undefined && String(cells[index]).trim() !== "" && value === null) {
          throw new Error(`原表第 ${sourceRow} 行的 ${name} 无法识别：${cells[index]}`);
        }
      }
      const sku = String(cells[skuCol] || "").trim() || "未归属调整";
      const baseSku = sku.split("-")[0];
      const model = String(cells[modelCol] || "").trim();
      const period = String(cells[periodCol] ?? "").trim();
      records.push({ sourceRow, period, year, month, channel: SOURCE.channel, sku, baseSku, model, qty, price, revenue });
    }
    if (!records.length) throw new Error("未读取到 MC 明细，已保留最近一次数据。");
    return records;
  }

  function total(rows) {
    return {
      rows: rows.length,
      qty: rows.reduce((s, r) => s + (r.qty ?? 0), 0),
      revenue: rows.reduce((s, r) => s + (r.revenue ?? 0), 0),
      qtyKnown: rows.filter(r => r.qty !== null).length,
      revenueKnown: rows.filter(r => r.revenue !== null).length,
      qtyComplete: rows.length > 0 && rows.every(r => r.qty !== null),
      revenueComplete: rows.length > 0 && rows.every(r => r.revenue !== null),
    };
  }
  function group(rows, key) {
    const groups = new Map();
    for (const row of rows) { const k = typeof key === "function" ? key(row) : row[key]; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(row); }
    return groups;
  }
  function monthly(records, year) {
    const groups = group(records.filter(r => r.year === year), "month");
    return MONTHS.map(month => ({ month, ...total(groups.get(month) || []) }));
  }
  function annual(records, year) {
    const rows = records.filter(r => r.year === year), months = monthly(records, year);
    return { year, ...total(rows), months, qtyMonths: months.filter(m => m.qtyComplete).map(m => m.month), revenueMonths: months.filter(m => m.revenueComplete).map(m => m.month), skuCount: new Set(rows.filter(r => r.qty !== 0 || r.revenue !== 0).map(r => r.sku)).size };
  }
  function growth(current, prior) { return Number.isFinite(current) && Number.isFinite(prior) && prior > 0 ? (current - prior) / prior : null; }
  function compareMonths(current, previous, metric) {
    const complete = metric + "Complete";
    const months = current.filter(m => m[complete]).map(m => m.month);
    const sum = list => list.filter(m => months.includes(m.month)).reduce((s, m) => s + m[metric], 0);
    const prior = months.length && months.every(n => previous.some(m => m.month === n && m[complete])) ? sum(previous) : null;
    return { value: growth(sum(current), prior), prior, months };
  }
  function comparison(records, year, metric) {
    return compareMonths(monthly(records, year), monthly(records, year - 1), metric);
  }
  function quarters(current, previous = []) {
    return [1, 2, 3, 4].map(q => {
      const period = current.filter(m => Math.ceil(m.month / 3) === q && m.rows);
      const summarize = metric => {
        const known = period.filter(m => m[metric + "Known"]);
        const total = known.length ? known.reduce((s, m) => s + m[metric], 0) : null;
        return { total, ...compareMonths(period, previous, metric) };
      };
      return { q, recorded: period.map(m => m.month), revenue: summarize("revenue"), qty: summarize("qty") };
    });
  }
  function byProduct(rows, level = "sku") {
    return [...group(rows, level)].map(([key, items]) => ({ key, ...total(items), items, skus: new Set(items.map(r => r.sku)).size })).sort((a, b) => b.revenue - a.revenue || b.qty - a.qty || a.key.localeCompare(b.key));
  }
  function prices(items) {
    return [...group(items, r => r.price == null ? null : Math.round(r.price * 100) / 100)]
      .map(([price, lines]) => ({ price, ...total(lines) }))
      .sort((a,b) => (b.price ?? -Infinity) - (a.price ?? -Infinity));
  }
  const api = { SOURCE, MONTHS, numeric, normalizeRows, total, group, monthly, annual, growth, comparison, quarters, byProduct, prices };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MC = api;
})(typeof window !== "undefined" ? window : globalThis);
