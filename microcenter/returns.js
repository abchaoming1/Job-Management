(() => {
  "use strict";
  const numeric = value => value == null || !String(value).trim() || !Number.isFinite(Number(value)) ? null : Number(value);
  function normalize(grid) {
    const header = ["Date", "SKU", "RQST QTY", "RCV QTY", "Price"];
    if (!grid.length || !header.every((name, i) => grid[0].cells[i]?.trim() === name)) throw Error("Return Data 表头与预期不符");
    const rows = [];
    for (const {cells, sourceRow} of grid.slice(1)) {
      if (!cells.slice(0, 5).some(x => x != null && String(x).trim())) continue;
      const [raw, code, q, r, p] = cells;
      const serial = numeric(raw);
      const date = serial != null && serial > 30000 && serial < 90000
        ? new Date((Math.floor(serial) - 25569) * 86400000).toISOString().slice(0, 10) : "";
      const sku = String(code || "").trim();
      const model = /^[A-Z]+\d+/i.test(sku) ? sku.split("-")[0] : "SKU 待核对";
      const qty = numeric(q), received = numeric(r), price = numeric(p);
      const issues = [];
      if (!date) issues.push("日期");
      if (model === "SKU 待核对") issues.push("SKU");
      if (qty == null) issues.push("申请量");
      if (price == null) issues.push("单价");
      if (r && received == null) issues.push("实收量");
      rows.push({ sourceRow, date, year: +date.slice(0, 4), month: +date.slice(5, 7), sku, model, qty, received, price, issues });
    }
    return rows;
  }
  function stats(rows) {
    const sum = key => {
      const known = rows.filter(r => r[key] != null);
      const priced = known.filter(r => r.price != null);
      return {
        count: known.length,
        qty: known.length ? known.reduce((s, r) => s + r[key], 0) : null,
        amount: priced.length ? priced.reduce((s, r) => s + Math.round(r[key] * r.price * 100), 0) / 100 : null,
        unpriced: known.length - priced.length,
      };
    };
    const paired = rows.filter(r => r.qty != null && r.received != null);
    return { count: rows.length, q: sum("qty"), r: sum("received"), paired: paired.length,
      delta: paired.length ? paired.reduce((s, r) => s + r.received - r.qty, 0) : null };
  }
  function monthly(rows, sales, year) {
    return Array.from({length:12}, (_, i) => {
      const month = i + 1;
      const result = stats(rows.filter(r => r.year === year && r.month === month));
      const shipments = sales.filter(s => s.year === year && s.month === month);
      const units = shipments.length && shipments.every(s => Number.isFinite(s.qty)) ? shipments.reduce((s, r) => s + r.qty, 0) : null;
      return { month, ...result, units, comparable: units > 0 && result.q.qty != null };
    });
  }
  function productRates(rows, sales, year, month, field) {
    const periods = monthly(rows, sales, year).filter(m => m.comparable && (!month || m.month === month));
    const previous = monthly(rows, sales, year - 1);
    const comparable = periods.length && periods.every(m => previous[m.month - 1].comparable);
    const months = new Set(periods.map(m => m.month));
    function calculate(y) {
      const rates = new Map();
      for (const s of sales) {
        if (s.year !== y || !months.has(s.month)) continue;
        const name = field === "model" ? s.baseSku : s.sku;
        if (!rates.has(name)) rates.set(name, {units:0, requested:0});
        rates.get(name).units += s.qty;
      }
      for (const r of rows) {
        if (r.year !== y || !months.has(r.month) || !rates.has(r[field])) continue;
        const rate = rates.get(r[field]);
        if (r.qty == null) rate.incomplete = true;
        else rate.requested += r.qty;
      }
      return rates;
    }
    return {months:[...months], current:calculate(year), prior:comparable ? calculate(year - 1) : new Map()};
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = {normalize, stats, monthly, productRates};
    return;
  }

  const $ = id => document.getElementById(id);
  const cache = "mc-return-data-v1";
  const fmt = n => n == null ? "—" : n.toLocaleString("en-US");
  const money = n => n == null ? "—" : "$" + n.toLocaleString("en-US", {minimumFractionDigits:2, maximumFractionDigits:2});
  const pct = (n, d) => n != null && d > 0 ? (n / d * 100).toFixed(1) + "%" : "—";
  const cover = t => t.count ? t.r.count + " / " + t.count : "—";
  const link = "https://docs.google.com/spreadsheets/d/" + MC.SOURCE.sheetId + "/edit?gid=2124105231#gid=2124105231";
  $("returnLink").href = link;
  let snapshot, sales = [], year, lastSalesYear, salesLive = false, message = "正在核对原表";
  const add = (parent, name, value) => {
    const node = document.createElement(name);
    node.textContent = value;
    parent.append(node);
    return node;
  };
  function row(body, values) {
    const tr = body.insertRow();
    values.forEach(v => tr.insertCell().textContent = v);
    return tr;
  }
  function groups(rows, field) {
    return [...MC.group(rows, field)].map(([name, list]) => ({name, ...stats(list)}))
      .sort((a,b) => (b.q.qty ?? -1) - (a.q.qty ?? -1));
  }
  function products() {
    const month = +$("returnMonth").value;
    const list = snapshot.rows.filter(r => r.year === year && (!month || r.month === month));
    const body = $("returnProducts"), total = stats(list), search = $("returnSearch").value.trim().toUpperCase();
    body.replaceChildren();
    const field = $("returnLevel").value;
    const rates = productRates(snapshot.rows, sales, year, month, field);
    const rateText = r => !r || r.incomplete || r.units <= 0 ? "—" : pct(r.requested, r.units) + " (" + fmt(r.requested) + "/" + fmt(r.units) + ")";
    $("returnScope").textContent = rates.months.length ? "比值按 " + rates.months.join("、") + " 月已录数据计算，括号内为申请量 / 出货量。缺申请量或无对应出货时显示 —。" : "所选月份没有可对比的出货和申请数据。";
    for (const t of groups(list, field)) {
      if (!t.name.toUpperCase().includes(search)) continue;
      row(body, [t.name || "SKU 待核对", fmt(t.q.qty), pct(t.q.qty,total.q.qty), money(t.q.amount), rateText(rates.current.get(t.name)), rateText(rates.prior.get(t.name)), fmt(t.r.qty), money(t.r.amount),
        (t.delta > 0 ? "+" : "") + fmt(t.delta), cover(t)]);
    }
    if (!body.rows.length) row(body, ["未找到对应的退货记录"]).cells[0].colSpan = 10;
  }
  function render() {
    const status = $("returnStatus");
    status.textContent = message;
    if (!snapshot) return;
    const {rows, fetchedAt} = snapshot;
    const undated = rows.filter(r => !r.year);
    status.textContent += " · " + new Date(fetchedAt).toLocaleString("zh-CN",{hour12:false}) + " · 全表 " + rows.length + " 行 · 缺日期 " + undated.length + " 行" + (salesLive ? "" : " · 销售数据为缓存");
    $("returnReport").hidden = false;
    const years = [...new Set(rows.map(r => r.year).filter(Boolean))].sort((a,b) => b-a);
    if (!years.includes(year)) year = years[0];
    const options = $("returnYear");
    options.replaceChildren(...years.map(y => new Option(y + " 年", y)));
    options.value = year;
    const list = rows.filter(r => r.year === year), t = stats(list);
    const months = monthly(rows, sales, year), both = months.filter(m => m.comparable);
    const requested = both.reduce((s,m) => s + m.q.qty, 0), shipped = both.reduce((s,m) => s + m.units, 0);
    const cards = $("returnKpis");
    cards.replaceChildren();
    const values = [
      ["已录申请量", fmt(t.q.qty), t.q.count + " / " + t.count + " 行有申请数量"],
      ["申请金额", money(t.q.amount), "按已填数量及单价计算"],
      ["已录实收量", fmt(t.r.qty), "实收已填 " + cover(t) + " 行"],
      ["实收金额", money(t.r.amount), t.r.unpriced + " 行有实收但缺单价"],
      ["同期申请量 / 出货量", pct(requested, shipped), both.length + " 个月 · " + fmt(requested) + " / " + fmt(shipped) + " 台"],
    ];
    for (const [label,value,note] of values) {
      const card = add(cards, "div", "");
      add(card,"span",label); add(card,"strong",value); add(card,"small",note);
    }
    const top = groups(list,"model")[0], peak = months.filter(m => m.q.qty != null).sort((a,b) => b.q.qty - a.q.qty)[0];
    const insight = [];
    const previous = monthly(rows, sales, year - 1);
    if (both.length && both.every(m => previous[m.month - 1].comparable)) {
      const priorQ = both.reduce((s,m) => s + previous[m.month - 1].q.qty, 0);
      const priorUnits = both.reduce((s,m) => s + previous[m.month - 1].units, 0);
      const points = 100 * (requested / shipped - priorQ / priorUnits);
      const period = both.every((m,i) => m.month === i + 1) ? (both.length === 1 ? "1 月" : "1–" + both.length + " 月") : both.map(m => m.month).join("、") + " 月";
      insight.push(period + "申请量占出货量的比例为 " + pct(requested, shipped) + "，上年同期为 " + pct(priorQ, priorUnits) + "，" + (Math.abs(points) < 0.05 ? "基本持平" : (points > 0 ? "上升 " : "下降 ") + Math.abs(points).toFixed(1) + " 个百分点") + "。");
    }
    if (peak && top && t.q.qty > 0) insight.push(year + " 年申请量最高的是 " + peak.month + " 月（" + fmt(peak.q.qty) + " 台）。" + top.name + " 申请 " + fmt(top.q.qty) + " 台，占 " + pct(top.q.qty, t.q.qty) + "。");
    if (t.paired) insight.push(t.paired + " 行可核对，实收" + (t.delta === 0 ? "与申请总量一致" : (t.delta < 0 ? "净少 " : "净多 ") + fmt(Math.abs(t.delta)) + " 台") + "。");
    if (t.r.count < t.count) insight.push((t.count - t.r.count) + " 行未填实收，不能据此判断短收。");
    if (undated.length) insight.push("全表另有 " + fmt(stats(undated).q.qty) + " 台申请缺日期，未计入年度和月度。");
    $("returnInsight").textContent = insight.join(" ");
    const body = $("returnMonths");
    body.replaceChildren();
    const max = Math.max(1, ...months.flatMap(m => [m.q.qty, m.r.qty]));
    for (const m of months) {
      const tr = row(body, [m.month + " 月", "", fmt(m.q.qty), money(m.q.amount), fmt(m.r.qty), money(m.r.amount), cover(m), fmt(m.units), m.comparable ? pct(m.q.qty, m.units) : "—"]);
      tr.cells[1].className = "return-bars";
      for (const n of [m.q.qty, m.r.qty]) add(tr.cells[1], "i", "").style.width = Math.max(0, n / max * 100) + "%";
    }
    products();
    const checks = rows.filter(r => r.issues.length);
    $("returnIssues").textContent = "全表待核对 · " + checks.length + " 行存在字段缺失或异常";
    $("returnCheck").replaceChildren();
    for (const r of checks) {
      const tr = row($("returnCheck"), ["",r.date || "—",r.sku,fmt(r.qty),fmt(r.received),r.issues.join("、")]);
      const anchor = add(tr.cells[0],"a","第 " + r.sourceRow + " 行 ↗");
      anchor.href = link + "&range=A" + r.sourceRow + ":H" + r.sourceRow;
      anchor.target = "_blank"; anchor.rel = "noopener noreferrer";
    }
  }
  $("returnMonth").add(new Option("全年", "0"));
  for (const m of MC.MONTHS) $("returnMonth").add(new Option(m + " 月", m));
  $("returnYear").onchange = event => { year = +event.target.value; render(); };
  $("returnMonth").onchange = $("returnLevel").onchange = $("returnSearch").oninput = products;
  $("returnRefresh").onclick = () => $("refreshData").click();
  document.addEventListener("mc:sales", ({detail}) => {
    sales = detail.records; salesLive = detail.live;
    if (lastSalesYear !== detail.year) year = detail.year;
    lastSalesYear = detail.year;
    render();
  });
  document.addEventListener("mc:refresh", () => {
    message = "正在读取退货表";
    $("returnRefresh").disabled = true;
    $("returnStatus").textContent = message;
  });
  function failed() {
    message = snapshot ? "退货同步失败 · 显示上次缓存" : "未读取到退货数据，请检查 Return Data";
    $("returnRefresh").disabled = false;
    render();
  }
  document.addEventListener("mc:unavailable", () => { salesLive = false; failed(); });
  document.addEventListener("mc:workbook", async ({detail}) => {
    try {
      const {grid} = await MC_SOURCE.readGrid(detail, "Return Data");
      snapshot = {rows:normalize(grid), fetchedAt:Date.now()};
      try { localStorage.setItem(cache, JSON.stringify(snapshot)); } catch { /* Online data is still usable. */ }
      message = "Return Data 已同步";
      $("returnRefresh").disabled = false;
      render();
    } catch { failed(); }
  });
  try {
    const saved = JSON.parse(localStorage.getItem(cache));
    if (Array.isArray(saved?.rows)) snapshot = saved;
  } catch { /* Ignore unavailable cache. */ }
})();
