(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const key = "microcenter.operations.v1";
  const dates = [["start", "开始日期", "date", true], ["end", "结束日期", "date"]];
  const store = ["store", "门店 / 区域"];
  const progress = ["progress", "进度", "select"];
  const modules = {
    promo: { title: "促销", fields: [["title", "促销名称", "text", true], ...dates, ["sku", "参与 SKU"], ["offer", "优惠方案"]] },
    pop: { title: "POP 动作", fields: [store, ["position", "POP 位置"], ["title", "执行内容", "text", true], ["start", "计划日期", "date"], progress] },
    marketing: { title: "市场活动", fields: [["title", "活动名称", "text", true], ...dates, store, ["format", "活动形式"], ["product", "参与产品"], progress] }
  };
  const dialog = $("opsDialog"), form = $("opsForm");
  const pad = n => String(n).padStart(2, "0");
  const dateKey = d => [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join("-");
  const range = r => r.end && r.end !== r.start ? r.start + " 至 " + r.end : r.start;
  let month = new Date(), editing, records;
  let snapshot, manualMonth = false, syncing = false, selectedDay = "";
  const cacheKey = "microcenter.promoSheet.2027.v1";
  const usd = value => value == null ? "—" : "$" + value.toFixed(2);
  const shortRange = r => r.start.slice(5) + " 至 " + r.end.slice(5);
  $("promoLink").href = MC_PROMOS.url;
  function showSheet(data, live, error = "") {
    snapshot = data;
    const status = $("promoStatus");
    status.classList.toggle("sync-warning", !live || !!data?.skipped.length);
    if (data) {
      const stamp = new Date(data.fetchedAt).toLocaleString("zh-CN", { hour12: false });
      const warning = data.skipped.length ? " · 未纳入原表第 " + data.skipped.join("、") + " 行，请检查日期和 SKU" : "";
      status.textContent = (live ? "同步成功" : error + " · 显示缓存") + " · " + stamp + " · 全表 " + data.items.length + " 条明细 · 页面可见时每 60 分钟同步" + warning;
      if (!manualMonth && data.items.length) {
        const today = dateKey(new Date());
        const nearest = data.items.find(r => r.end >= today) || data.items.at(-1);
        month = new Date((nearest.start > today ? nearest.start : nearest.end < today ? nearest.end : today) + "T12:00:00");
      }
    } else status.textContent = error + " · 暂无缓存，请点击刷新促销重试。";
    renderCalendar();
  }
  async function refreshPromos() {
    if (syncing) return;
    syncing = true;
    $("refreshPromos").disabled = true;
    $("refreshPromos").textContent = "同步中…";
    try {
      const buffer = await MC_SOURCE.download(MC_PROMOS.exportUrl);
      const grid = await MC_SOURCE.readGrid(buffer, "Sheet1", 26);
      const next = { ...MC_PROMOS.normalize(grid), fetchedAt: Date.now() };
      showSheet(next, true);
      try { localStorage.setItem(cacheKey, JSON.stringify(next)); } catch { /* Live results still work. */ }
    } catch (error) {
      showSheet(snapshot || null, false, error.message.includes("促销") ? error.message.replace(/。$/, "") : "促销原表同步失败");
    } finally {
      $("refreshPromos").disabled = false;
      $("refreshPromos").textContent = "刷新促销";
      syncing = false;
    }
  }

  function read() {
    try {
      const value = JSON.parse(localStorage.getItem(key) || "[]");
      if (Array.isArray(value) && value.every(r => r && Object.hasOwn(modules, r.type) && typeof r.title === "string")) return value;
    } catch { /* Keep the existing records intact if the browser blocks storage. */ }
    return null;
  }
  function append(parent, tag, text, className) {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    parent.append(node);
    return node;
  }
  function editButton(parent, record) {
    const button = append(parent, "button", "编辑", "text-button");
    button.setAttribute("aria-label", "编辑 " + record.title);
    button.onclick = () => openEditor(record);
  }
  function renderCalendar() {
    const y = month.getFullYear(), m = month.getMonth();
    const first = new Date(y, m, 1), last = new Date(y, m + 1, 0);
    const overlaps = r => r.start <= dateKey(last) && (r.end || r.start) >= dateKey(first);
    const promos = (snapshot?.items || []).filter(overlaps);
    const local = (records || []).filter(r => r.type === "promo" && overlaps(r));
    const all = [...promos, ...local];
    const onDay = (r, date) => r.start <= date && (r.end || r.start) >= date;
    if (!promos.some(r => onDay(r, selectedDay))) selectedDay = "";
    const groups = new Map();
    for (const r of promos) {
      const id = [r.start, r.end, r.title].join("|");
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(r);
    }
    const days = $("promoDays"), list = $("promoItems"), today = dateKey(new Date());
    $("promoMonth").textContent = y + " 年 " + (m + 1) + " 月";
    $("promoCount").textContent = snapshot ? groups.size + " 个档期 · " + new Set(promos.map(r => r.sku)).size + " 款 SKU" : "";
    days.replaceChildren();
    for (const day of "一二三四五六日") append(days, "span", day, "weekday");
    for (let i = 0; i < (first.getDay() + 6) % 7; i++) append(days, "span", "");
    for (let i = 1; i <= last.getDate(); i++) {
      const date = dateKey(new Date(y, m, i));
      const active = all.filter(r => onDay(r, date));
      const selectable = promos.some(r => onDay(r, date));
      const cell = append(days, selectable ? "button" : "time", i);
      if (selectable) {
        cell.type = "button";
        cell.setAttribute("aria-pressed", String(date === selectedDay));
        cell.onclick = () => {
          manualMonth = true;
          selectedDay = selectedDay === date ? "" : date;
          renderCalendar();
          days.querySelectorAll("time,button")[i - 1].focus({ preventScroll: true });
        };
      } else cell.dateTime = date;
      if (date === today) cell.setAttribute("aria-current", "date");
      if (active.length) {
        cell.className = "on-promo";
        cell.title = [...new Set(active.map(r => r.title))].join("、") + " · " + active.length + " 条明细";
        cell.setAttribute("aria-label", date + " " + cell.title);
      }
    }
    list.replaceChildren();
    if (!all.length) append(list, "p", snapshot ? "本月暂无促销安排" : snapshot === undefined ? "正在读取促销原表…" : "暂时无法读取促销原表", "ops-empty");
    for (const rows of groups.values()) {
      const r = rows[0];
      const item = append(list, "div", "", "promo-item");
      append(item, "strong", r.title);
      append(item, "span", shortRange(r), "promo-range");
      append(item, "p", rows.length === 1 ? r.sku + " · " + r.product + " · " + usd(r.after) : rows.length + " 条明细 · " + rows.map(row => row.sku).join("、"));
    }
    const body = $("promoRows");
    body.replaceChildren();
    $("promoDetail").hidden = !promos.length;
    const visible = selectedDay ? promos.filter(r => onDay(r, selectedDay)) : promos;
    $("promoFilter").textContent = selectedDay ? selectedDay + " · " + visible.length + " 条促销明细" : "本月促销明细 · 点击日历中高亮的日期可查看当天价格";
    $("clearPromoDay").hidden = !selectedDay;
    for (const r of visible) {
      const row = body.insertRow();
      const saving = r.before == null || r.after == null ? null : r.before - r.after;
      const discount = r.discount == null ? "—" : Number((r.discount * 100).toFixed(1)) + "%";
      [r.title, shortRange(r), r.product, r.sku, usd(r.before), usd(r.after), usd(saving), discount]
        .forEach(value => row.insertCell().textContent = value || "—");
    }
    for (const r of local) {
      const item = append(list, "div", "", "promo-item");
      append(item, "strong", "本机记录 · " + r.title);
      append(item, "p", range(r));
      if (r.sku) append(item, "p", r.sku);
      if (r.offer) append(item, "p", r.offer);
      editButton(item, r);
    }
  }
  function render() {
    records = read();
    records?.sort((a, b) => (a.start || "9999-12-31").localeCompare(b.start || "9999-12-31"));
    renderCalendar();
    for (const type of ["pop", "marketing"]) {
      const body = $(type + "Items"), empty = $(type + "Empty");
      body.replaceChildren();
      for (const r of (records || []).filter(r => r.type === type)) {
        const row = body.insertRow();
        const values = type === "pop" ? [r.store, r.position, r.title, r.start, r.progress]
          : [r.title, range(r), r.store, r.format, r.product, r.progress];
        values.forEach(value => row.insertCell().textContent = value || "—");
        editButton(row.insertCell(), r);
      }
      empty.hidden = !!body.rows.length;
      empty.textContent = records ? (type === "pop" ? "暂无 POP 动作，待补充" : "暂无市场活动，待补充") : "无法读取本机记录";
    }
  }
  function openEditor(record) {
    editing = record;
    const config = modules[record.type];
    $("opsTitle").textContent = (record.id ? "编辑" : "新增") + config.title;
    $("opsDelete").hidden = !record.id;
    $("opsError").hidden = true;
    $("opsFields").replaceChildren();
    for (const [name, label, type = "text", required = false] of config.fields) {
      const wrapper = append($("opsFields"), "label", label + (required ? " *" : name === "end" ? "（单日可留空）" : ""));
      const field = append(wrapper, type === "select" ? "select" : "input", "");
      if (type === "select") {
        for (const status of ["待确认", "已排期", "执行中", "已完成", "已取消"]) field.add(new Option(status));
      } else {
        field.type = type;
        field.maxLength = 200;
      }
      field.name = name;
      field.required = required;
      if (record[name]) field.value = record[name];
    }
    if (form.elements.end) {
      const updateMin = () => form.elements.end.min = form.elements.start.value;
      form.elements.start.oninput = updateMin;
      updateMin();
    }
    dialog.showModal();
  }
  function fail(message) {
    $("opsError").textContent = message;
    $("opsError").hidden = false;
  }
  function save(record) {
    const current = read();
    if (!current) return fail("无法读取本机记录，请检查浏览器的网站存储权限。");
    if (editing.id && JSON.stringify(current.find(r => r.id === editing.id)) !== JSON.stringify(editing)) {
      return fail("此记录已在其他页面变更，请关闭窗口后重新编辑。");
    }
    const next = current.filter(r => r.id !== editing.id);
    if (record) next.push(record);
    try { localStorage.setItem(key, JSON.stringify(next)); }
    catch { return fail("保存失败，请检查浏览器的网站存储权限和剩余空间。"); }
    if (record?.type === "promo") { manualMonth = true; month = new Date(record.start + "T12:00:00"); }
    dialog.close();
    render();
  }
  form.onsubmit = event => {
    event.preventDefault();
    const record = { type: editing.type, id: editing.id || crypto.randomUUID() };
    for (const [name, value] of new FormData(form)) record[name] = value.trim();
    if (!record.title) return fail("请填写" + (editing.type === "pop" ? "执行内容" : "名称") + "。");
    save(record);
  };
  $("opsCancel").onclick = () => dialog.close();
  $("opsDelete").onclick = () => { if (confirm("确定删除「" + editing.title + "」吗？")) save(null); };
  document.querySelectorAll("[data-add]").forEach(button => {
    button.onclick = () => openEditor({ type: button.dataset.add });
  });
  function moveMonth(offset) {
    selectedDay = "";
    manualMonth = true;
    month = offset ? new Date(month.getFullYear(), month.getMonth() + offset, 1) : new Date();
    renderCalendar();
  }
  $("prevPromoMonth").onclick = () => moveMonth(-1);
  $("currentPromoMonth").onclick = () => moveMonth(0);
  $("nextPromoMonth").onclick = () => moveMonth(1);
  $("clearPromoDay").onclick = () => { selectedDay = ""; renderCalendar(); };
  window.addEventListener("storage", event => { if (!event.key || event.key === key) render(); });
  $("refreshPromos").onclick = refreshPromos;
  document.addEventListener("mc:refresh", refreshPromos);
  try {
    const data = JSON.parse(localStorage.getItem(cacheKey));
    if (Array.isArray(data?.items) && Array.isArray(data.skipped)) showSheet(data, false, "正在核对原表");
  } catch { snapshot = null; }
  render();
})();
