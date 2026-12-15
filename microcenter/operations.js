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
    const promos = (records || []).filter(r => r.type === "promo" && r.start <= dateKey(last) && (r.end || r.start) >= dateKey(first));
    const days = $("promoDays"), list = $("promoItems"), today = dateKey(new Date());
    $("promoMonth").textContent = y + " 年 " + (m + 1) + " 月";
    $("promoCount").textContent = records ? promos.length + " 场" : "";
    days.replaceChildren();
    for (const day of "一二三四五六日") append(days, "span", day, "weekday");
    for (let i = 0; i < (first.getDay() + 6) % 7; i++) append(days, "span", "");
    for (let i = 1; i <= last.getDate(); i++) {
      const date = dateKey(new Date(y, m, i));
      const active = promos.filter(r => r.start <= date && (r.end || r.start) >= date);
      const cell = append(days, "time", i);
      cell.dateTime = date;
      if (date === today) cell.setAttribute("aria-current", "date");
      if (active.length) {
        cell.className = "on-promo";
        cell.title = active.map(r => r.title).join("、");
        cell.setAttribute("aria-label", date + " " + cell.title);
      }
    }
    list.replaceChildren();
    if (!promos.length) append(list, "p", records ? "本月暂无促销安排" : "无法读取本机记录", "ops-empty");
    for (const r of promos) {
      const item = append(list, "div", "", "promo-item");
      append(item, "strong", r.title);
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
    if (record?.type === "promo") month = new Date(record.start + "T12:00:00");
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
    month = offset ? new Date(month.getFullYear(), month.getMonth() + offset, 1) : new Date();
    renderCalendar();
  }
  $("prevPromoMonth").onclick = () => moveMonth(-1);
  $("currentPromoMonth").onclick = () => moveMonth(0);
  $("nextPromoMonth").onclick = () => moveMonth(1);
  window.addEventListener("storage", event => { if (!event.key || event.key === key) render(); });
  render();
})();
