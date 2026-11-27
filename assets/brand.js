'use strict';
/* =========================================================
   Nhiều thương hiệu: chọn / thêm / đổi tên / xóa thương hiệu,
   bảng tổng hợp các thương hiệu trên CEO Dashboard.
   Dữ liệu từng thương hiệu nằm ở khóa riêng (xem workspaces() trong app.js).
   ========================================================= */
const wsInitials = name => (String(name).trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2) || 'FS').toUpperCase();
function wsSwitch(id) { wsWrite(WS_CUR_KEY, id); location.hash = '#dashboard'; location.reload(); }

function renderBrandSwitcher() {
  const cur = currentWs(), list = workspaces(), box = $('.brand');
  document.title = `${cur.name} – Quản trị bán hàng`;
  box.innerHTML = `<span class="logo">${esc(wsInitials(cur.name))}</span>
    <div class="ws-box"><select id="ws-select" aria-label="Chọn thương hiệu">
      ${list.map(w => `<option value="${esc(w.id)}" ${w.id === cur.id ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}
      <option disabled>──────────</option><option value="__add">+ Thêm thương hiệu…</option><option value="__manage">Quản lý thương hiệu…</option>
    </select><small>Bảng quản trị</small></div>`;
  $('#ws-select').addEventListener('change', e => {
    const v = e.target.value; e.target.value = cur.id;
    if (v === '__add') return wsAdd();
    if (v === '__manage') return wsManage();
    if (v !== cur.id) wsSwitch(v);
  });
}
function wsAdd() {
  const name = (prompt('Tên thương hiệu mới (VD: GRITON):') || '').trim(); if (!name) return;
  const list = workspaces();
  if (list.some(w => w.name.toLowerCase() === name.toLowerCase())) { toast('Đã có thương hiệu này'); return; }
  const id = name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + Date.now().toString(36);
  list.push({ id, name, key: BASE_KEY + ':' + id }); wsWrite(WS_LIST_KEY, JSON.stringify(list));
  wsSwitch(id);
}
function wsManage() {
  const list = workspaces(), cur = currentWs();
  openModal('Quản lý thương hiệu', `
    <p class="muted">Mỗi thương hiệu có dữ liệu riêng (đơn hàng, giá vốn, thuế, Ads, kho, workflow…). Sao lưu từng thương hiệu ở <b>Xuất báo cáo → Tải file sao lưu</b> khi đang mở thương hiệu đó.</p>
    <form id="f-ws" class="form">${list.map(w => `<label>${w.id === cur.id ? 'Đang mở' : 'Thương hiệu'}<input name="${esc(w.id)}" value="${esc(w.name)}" required></label>
      <div style="align-self:end">${w.key === BASE_KEY ? '<span class="muted small">Thương hiệu gốc (không xóa)</span>' : `<button type="button" class="btn ghost danger sm" data-action="wsDelete" data-id="${esc(w.id)}">Xóa thương hiệu & dữ liệu</button>`}</div>`).join('')}
      <div class="form-actions"><button type="button" class="btn ghost" data-action="closeModal">Đóng</button><button class="btn primary">Lưu tên</button></div></form>`, body => {
    $('#f-ws', body).addEventListener('submit', e => {
      e.preventDefault(); const fd = new FormData(e.target);
      wsWrite(WS_LIST_KEY, JSON.stringify(workspaces().map(w => ({ ...w, name: String(fd.get(w.id) || w.name).trim() || w.name }))));
      closeModal(); renderBrandSwitcher(); toast('Đã lưu tên thương hiệu');
    });
  });
}

// Đọc dữ liệu một thương hiệu khác rồi tính số liệu bằng chính các hàm của app (đổi tạm state)
function withWorkspace(w, fn) {
  if (w.key === STORE_KEY) return fn();
  let d = null; try { d = JSON.parse(wsRead(w.key) || 'null'); } catch (e) { }
  const saved = state;
  try { state = normalize(d && Array.isArray(d.orders) ? d : {}); return fn(); }
  finally { state = saved; }
}
function brandSummaryHtml(r) {
  const list = workspaces(); if (list.length < 2) return '';
  const rows = list.map(w => ({ w, d: withWorkspace(w, () => ceoData(r, '')) }));
  const t = rows.reduce((s, { d }) => ({ net: s.net + d.net, gp: s.gp + d.grossProfit, np: s.np + d.netProfit, n: s.n + d.orders.length, v: s.v + d.valid.length, bad: s.bad + d.cancelled.length + d.returned.length }), { net: 0, gp: 0, np: 0, n: 0, v: 0, bad: 0 });
  const cur = currentWs();
  return `<div class="card flush"><div class="card-h" style="padding:14px 16px 0"><h3>Tổng hợp các thương hiệu · ${rangeLabel(r)}</h3><span class="muted small">Bấm vào dòng để chuyển sang thương hiệu đó</span></div>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>Thương hiệu</th><th class="num">Doanh thu thực tế</th><th class="num">Tỷ trọng</th><th class="num">Lợi nhuận gộp</th><th class="num">Lãi ròng</th><th class="num">Biên lãi ròng</th><th class="num">Đơn</th><th class="num">Tỷ lệ hủy & hoàn</th></tr></thead><tbody>
    ${rows.map(({ w, d }) => `<tr ${w.id === cur.id ? 'class="ws-cur"' : `data-action="wsSwitch" data-id="${esc(w.id)}"`}><td><span class="logo logo-sm">${esc(wsInitials(w.name))}</span> <b>${esc(w.name)}</b>${w.id === cur.id ? ' <span class="chip">đang xem</span>' : ''}</td>
      <td class="num">${money(d.net)}</td><td class="num">${t.net ? pct(d.net / t.net) : '—'}</td><td class="num">${money(d.grossProfit)}</td><td class="num"><b>${money(d.netProfit)}</b></td>
      <td class="num">${d.net ? pct(d.netProfit / d.net) : '—'}</td><td class="num">${d.orders.length}</td><td class="num">${pct(d.badRate)}</td></tr>`).join('')}
    <tr class="cr-total"><td><b>Tổng ${rows.length} thương hiệu</b></td><td class="num"><b>${money(t.net)}</b></td><td class="num">100%</td><td class="num"><b>${money(t.gp)}</b></td><td class="num"><b>${money(t.np)}</b></td>
      <td class="num">${t.net ? pct(t.np / t.net) : '—'}</td><td class="num">${t.n}</td><td class="num">${t.n ? pct(t.bad / t.n) : '—'}</td></tr>
    </tbody></table></div></div>`;
}

Object.assign(ACTIONS, {
  wsSwitch: d => wsSwitch(d.id),
  wsDelete: d => {
    const w = workspaces().find(x => x.id === d.id); if (!w || w.key === BASE_KEY) return;
    if (!confirm(`Xóa thương hiệu "${w.name}" và TOÀN BỘ dữ liệu của nó? Không thể hoàn tác – nên tải file sao lưu trước.`)) return;
    if (prompt(`Gõ chính xác tên "${w.name}" để xác nhận xóa:`) !== w.name) { toast('Tên không khớp – đã hủy'); return; }
    try { localStorage.removeItem(w.key); } catch (e) { }
    wsWrite(WS_LIST_KEY, JSON.stringify(workspaces().filter(x => x.id !== w.id)));
    if (currentWs().id === w.id || wsRead(WS_CUR_KEY) === w.id) wsSwitch(workspaces()[0].id); else { closeModal(); renderBrandSwitcher(); toast('Đã xóa thương hiệu'); }
  },
});
renderBrandSwitcher();
