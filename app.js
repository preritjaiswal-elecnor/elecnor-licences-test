'use strict';
/* Elecnor ANZ Licence Register — front end */

const $ = s => document.querySelector(s);
const main = $('#main');
const SOON_DAYS = 90;
const CATEGORIES = ['Software', 'Work licence / ticket', 'Certification', 'Other'];
const DEFAULT_STAT = { employees: 'all', licences: 'all', expiring: 'attention', audit: '' };

const S = {
  people: [], types: [], assignments: [], audit: [],
  tab: 'employees', q: '', stat: 'all', fType: '', fDept: '', showFilters: false,
  detail: null, back: null
};

/* ---------- helpers ---------- */
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const byId = (arr, id) => arr.find(x => x.id === id);
const sortByName = (a, b) => (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' });
const uniq = arr => [...new Set(arr.filter(Boolean))].sort((a, b) => a.localeCompare(b));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const personAssign = pid => S.assignments.filter(a => a.personId === pid);
const typeAssign = tid => S.assignments.filter(a => a.typeId === tid);
const typeName = id => byId(S.types, id)?.name || '(deleted licence)';
const personName = id => byId(S.people, id)?.name || '(deleted employee)';

function daysUntil(d) {
  if (!d) return null;
  const t = new Date(d + 'T00:00:00');
  const now = new Date(); now.setHours(0, 0, 0, 0);
  return Math.round((t - now) / 86400000);
}
function status(a) {
  const d = daysUntil(a.expiry);
  if (d === null) return 'none';
  if (d < 0) return 'expired';
  if (d <= SOON_DAYS) return 'soon';
  return 'ok';
}
function expiryText(a) {
  const d = daysUntil(a.expiry);
  if (d === null) return 'No expiry';
  if (d < 0) return `Expired ${plural(-d, 'day')} ago`;
  if (d === 0) return 'Expires today';
  return `Expires in ${plural(d, 'day')}`;
}
const fmtDate = d => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 3000);
}

/* Name shown in the Audit log (no sign-in, so it's just remembered on this device) */
function getName() {
  try { return localStorage.getItem('lr-name') || ''; } catch { return ''; }
}
function askName() {
  const n = (prompt('Your name (shown in the Audit log):', getName()) || '').trim();
  if (n) { try { localStorage.setItem('lr-name', n); } catch { /* storage unavailable */ } }
  showName();
}
function showName() { $('#whoBtn').textContent = getName() || 'Set your name'; }

async function api(path, opts = {}) {
  const [, kind, id] = path.split('/'); // "items/<kind>/<id>"
  const url = '/api?kind=' + encodeURIComponent(kind) + (id ? '&id=' + encodeURIComponent(id) : '');
  const headers = { 'X-User-Name': getName().replace(/[^\x20-\x7E]/g, '') }; // headers allow plain characters only
  if (opts.body) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(url, {
      method: opts.method || 'GET',
      headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin'
    });
  } catch {
    throw new Error('Could not reach the server. Check your connection and reload the page.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) throw new Error((data && data.error) || `Error ${res.status}`);
  if (data === null) throw new Error('Unexpected response from the server — reload the page.');
  return data;
}

async function loadAll() {
  const [p, t, a] = await Promise.all(['people', 'types', 'assignments'].map(k => api('items/' + k)));
  S.people = p; S.types = t; S.assignments = a;
}

/* ---------- shared bits ---------- */
const SEARCH_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
const MOON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
const SUN = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';

const statCard = (key, num, label, color) =>
  `<button class="stat ${color} ${S.stat === key ? 'active' : ''}" data-action="stat" data-key="${key}"><b>${num}</b><span>${label}</span></button>`;

function searchRow(placeholder, withFilters) {
  const n = (S.fType ? 1 : 0) + (S.fDept ? 1 : 0);
  return `<div class="searchrow">
    <label class="search">${SEARCH_ICON}<input id="q" type="search" placeholder="${placeholder}" value="${esc(S.q)}" autocomplete="off" aria-label="Search"></label>
    ${withFilters ? `<button class="btn" data-action="toggleFilters">Filters${n ? ` (${n})` : ''}</button>` : ''}
  </div>`;
}
const empty = (title, text) => `<div class="empty"><b>${title}</b>${text}</div>`;
const options = (list, selected, placeholder) =>
  `<option value="">${placeholder}</option>` + list.map(o => `<option value="${esc(o.value)}" ${o.value === selected ? 'selected' : ''}>${esc(o.label)}</option>`).join('');

/* ---------- Employees tab ---------- */
function viewEmployees() {
  const withLic = new Set(S.assignments.map(a => a.personId)).size;
  const soon = new Set(S.assignments.filter(a => status(a) === 'soon').map(a => a.personId)).size;
  const expired = new Set(S.assignments.filter(a => status(a) === 'expired').map(a => a.personId)).size;
  main.innerHTML = `
    <h1>Employees</h1>
    <div class="actions">
      <button class="btn dark" data-action="assign">+ Assign licence</button>
      <button class="btn" data-action="newPerson">+ New employee</button>
    </div>
    <div class="stats">
      ${statCard('all', S.people.length, 'Employees', '')}
      ${statCard('with', withLic, 'Hold a licence', 'green')}
      ${statCard('soon', soon, `Expiring within ${SOON_DAYS} days`, 'amber')}
      ${statCard('expired', expired, 'Have an expired licence', 'red')}
    </div>
    ${searchRow('Search employees or licences', true)}
    ${S.showFilters ? `<div class="filters">
      <select data-filter="fType" aria-label="Licence">${options([...S.types].sort(sortByName).map(t => ({ value: t.id, label: t.name })), S.fType, 'All licences')}</select>
      <select data-filter="fDept" aria-label="Department">${options(uniq(S.people.map(p => p.department)).map(d => ({ value: d, label: d })), S.fDept, 'All departments')}</select>
    </div>` : ''}
    <div class="meta"><span id="count"></span><button class="linkbtn" data-action="export">Export to Excel</button></div>
    <div id="list"></div>`;
  listEmployees();
}

function listEmployees() {
  const q = S.q.trim().toLowerCase();
  const rows = [...S.people].sort(sortByName).filter(p => {
    const as = personAssign(p.id);
    if (S.stat === 'with' && !as.length) return false;
    if (S.stat === 'soon' && !as.some(a => status(a) === 'soon')) return false;
    if (S.stat === 'expired' && !as.some(a => status(a) === 'expired')) return false;
    if (S.fType && !as.some(a => a.typeId === S.fType)) return false;
    if (S.fDept && p.department !== S.fDept) return false;
    if (q) {
      const hay = [p.name, p.email, p.department, p.location, ...as.map(a => typeName(a.typeId))].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  $('#count').textContent = `Showing ${rows.length} of ${S.people.length}`;
  $('#list').innerHTML = !S.people.length
    ? empty('No employees yet.', 'Add the first one with “+ New employee”.')
    : !rows.length ? empty('No matches.', 'Try a different search or filter.') : rows.map(personCard).join('');
}

function personCard(p) {
  const as = personAssign(p.id).sort((a, b) => typeName(a.typeId).localeCompare(typeName(b.typeId)));
  const sub = [p.department, p.location].filter(Boolean).join(' · ');
  return `<div class="card" role="button" tabindex="0" data-action="openPerson" data-id="${esc(p.id)}">
    <div class="card-top">
      <div><h3>${esc(p.name)}</h3>${sub ? `<div class="sub"><span class="dot"></span>${esc(sub)}</div>` : ''}</div>
      <span class="pill">${as.length ? plural(as.length, 'licence') : 'None'}</span>
    </div>
    ${as.length ? `<div class="chips">${as.map(a => `<span class="chip ${status(a)}">${esc(typeName(a.typeId))}</span>`).join('')}</div>` : ''}
  </div>`;
}

/* ---------- Licences tab ---------- */
function viewLicences() {
  const count = c => S.types.filter(t => t.category === c).length;
  const unused = S.types.filter(t => !typeAssign(t.id).length).length;
  main.innerHTML = `
    <h1>Licences</h1>
    <div class="actions">
      <button class="btn dark" data-action="assign">+ Assign licence</button>
      <button class="btn" data-action="newType">+ New licence type</button>
    </div>
    <div class="stats">
      ${statCard('all', S.types.length, 'Licence types', '')}
      ${statCard('software', count('Software'), 'Software', 'green')}
      ${statCard('work', count('Work licence / ticket'), 'Work licences / tickets', 'amber')}
      ${statCard('unused', unused, 'Nobody holds', 'grey')}
    </div>
    ${searchRow('Search licences or holders', false)}
    <div class="meta"><span id="count"></span><button class="linkbtn" data-action="export">Export to Excel</button></div>
    <div id="list"></div>`;
  listLicences();
}

function listLicences() {
  const q = S.q.trim().toLowerCase();
  const rows = [...S.types].sort(sortByName).filter(t => {
    const holders = typeAssign(t.id);
    if (S.stat === 'software' && t.category !== 'Software') return false;
    if (S.stat === 'work' && t.category !== 'Work licence / ticket') return false;
    if (S.stat === 'unused' && holders.length) return false;
    if (q) {
      const hay = [t.name, t.category, ...holders.map(a => personName(a.personId))].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  $('#count').textContent = `Showing ${rows.length} of ${S.types.length}`;
  $('#list').innerHTML = !S.types.length
    ? empty('No licence types yet.', 'Add one with “+ New licence type” (e.g. “Microsoft 365 E3” or “White card”).')
    : !rows.length ? empty('No matches.', 'Try a different search.') : rows.map(typeCard).join('');
}

function typeCard(t) {
  const holders = typeAssign(t.id);
  const names = uniq(holders.map(a => personName(a.personId)));
  const shown = names.slice(0, 8);
  return `<div class="card" role="button" tabindex="0" data-action="openType" data-id="${esc(t.id)}">
    <div class="card-top">
      <div><h3>${esc(t.name)}</h3>${t.category ? `<div class="sub"><span class="dot"></span>${esc(t.category)}</div>` : ''}</div>
      <span class="pill">${holders.length ? plural(holders.length, 'holder') : 'No holders'}</span>
    </div>
    ${names.length ? `<div class="chips">${shown.map(n => `<span class="chip">${esc(n)}</span>`).join('')}${names.length > 8 ? `<span class="chip">+${names.length - 8} more</span>` : ''}</div>` : ''}
  </div>`;
}

/* ---------- Expiring tab ---------- */
function viewExpiring() {
  const dated = S.assignments.filter(a => a.expiry);
  const expired = dated.filter(a => status(a) === 'expired').length;
  const soon = dated.filter(a => status(a) === 'soon').length;
  main.innerHTML = `
    <h1>Expiring licences</h1>
    <div class="stats">
      ${statCard('attention', expired + soon, 'Need attention', '')}
      ${statCard('expired', expired, 'Expired', 'red')}
      ${statCard('soon', soon, `Within ${SOON_DAYS} days`, 'amber')}
      ${statCard('dated', dated.length, 'Have an expiry date', 'grey')}
    </div>
    ${searchRow('Search employees or licences', false)}
    <div class="meta"><span id="count"></span></div>
    <div id="list"></div>`;
  listExpiring();
}

function listExpiring() {
  const q = S.q.trim().toLowerCase();
  const dated = S.assignments.filter(a => a.expiry);
  const rows = dated.filter(a => {
    const s = status(a);
    if (S.stat === 'attention' && s !== 'expired' && s !== 'soon') return false;
    if (S.stat === 'expired' && s !== 'expired') return false;
    if (S.stat === 'soon' && s !== 'soon') return false;
    if (q && !`${personName(a.personId)} ${typeName(a.typeId)}`.toLowerCase().includes(q)) return false;
    return true;
  }).sort((a, b) => a.expiry.localeCompare(b.expiry));
  $('#count').textContent = `Showing ${rows.length} of ${dated.length}`;
  $('#list').innerHTML = !dated.length
    ? empty('No expiry dates recorded.', 'Add an expiry date when assigning a licence and it will show up here.')
    : !rows.length ? empty('Nothing here.', 'No licences match this view.')
    : rows.map(a => `<div class="card" role="button" tabindex="0" data-action="editAssign" data-id="${esc(a.id)}">
        <div class="card-top">
          <div><h3>${esc(personName(a.personId))}</h3><div class="sub"><span class="dot"></span>${esc(typeName(a.typeId))}</div></div>
          <span class="pill ${status(a)}">${expiryText(a)}</span>
        </div>
        <div class="chips small">Expiry date: ${fmtDate(a.expiry)}${a.number ? ` · No. ${esc(a.number)}` : ''}</div>
      </div>`).join('');
}

/* ---------- Audit tab ---------- */
const KIND_LABEL = { people: 'employee', types: 'licence type', assignments: 'licence record' };
async function viewAudit() {
  main.innerHTML = '<h1>Audit</h1><div class="loading"><div class="spinner"></div><p>Loading history...</p></div>';
  try {
    S.audit = await api('items/audit');
  } catch (e) {
    main.innerHTML = `<h1>Audit</h1>${empty("Couldn't load the history.", esc(e.message))}`;
    return;
  }
  if (S.tab !== 'audit') return;
  main.innerHTML = `<h1>Audit</h1><p class="small">The last 200 changes, newest first.</p>
    ${S.audit.length ? S.audit.map(e => `<div class="list-item"><div><b>${esc(e.action)}</b> ${esc(KIND_LABEL[e.kind] || e.kind)}: ${esc(e.label)}<div class="small">${esc(e.who)}</div></div>
      <span class="small" style="white-space:nowrap">${new Date(e.when).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span></div>`).join('')
    : empty('No changes yet.', 'Every add, edit and delete will be listed here.')}`;
}

/* ---------- render ---------- */
function render() {
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === S.tab));
  if (S.tab === 'employees') viewEmployees();
  else if (S.tab === 'licences') viewLicences();
  else if (S.tab === 'expiring') viewExpiring();
  else viewAudit();
}
function refreshList() {
  if (S.tab === 'employees') listEmployees();
  else if (S.tab === 'licences') listLicences();
  else if (S.tab === 'expiring') listExpiring();
}

/* ---------- modals ---------- */
function openModal(title, html) {
  $('#modalTitle').textContent = title;
  $('#modalBody').innerHTML = html;
  $('#modal').hidden = false;
  $('.modal-card').scrollTop = 0;
}
function closeModal() {
  $('#modal').hidden = true;
  $('#modalBody').innerHTML = '';
  S.detail = null; S.back = null;
}
function openForm(title, html) {
  S.back = S.detail; S.detail = null;
  openModal(title, html);
}
function showDetail(d) {
  if (d && d.kind === 'person' && byId(S.people, d.id)) personDetail(d.id);
  else if (d && d.kind === 'type' && byId(S.types, d.id)) typeDetail(d.id);
  else closeModal();
}
function formDone() {
  const b = S.back;
  S.back = null;
  render();
  if (b) showDetail(b); else closeModal();
}

function assignRow(a, label) {
  const bits = [];
  if (a.number) bits.push('No. ' + esc(a.number));
  bits.push(a.expiry ? `<span class="status ${status(a)}">${expiryText(a)} (${fmtDate(a.expiry)})</span>` : 'No expiry');
  return `<div class="list-item"><div><b>${esc(label)}</b><div class="small">${bits.join(' · ')}</div></div>
    <button class="btn sm" data-action="editAssign" data-id="${esc(a.id)}">Edit</button></div>`;
}

function personDetail(id) {
  const p = byId(S.people, id);
  if (!p) return closeModal();
  const as = personAssign(id).sort((a, b) => typeName(a.typeId).localeCompare(typeName(b.typeId)));
  openModal(p.name, `
    <div class="small">${[p.email, p.department, p.location].filter(Boolean).map(esc).join(' · ') || 'No details yet'}</div>
    ${p.notes ? `<p>${esc(p.notes)}</p>` : ''}
    <h3 class="section">Licences (${as.length})</h3>
    ${as.length ? as.map(a => assignRow(a, typeName(a.typeId))).join('') : '<p class="small">No licences recorded yet.</p>'}
    <div class="form-actions"><button class="btn dark" data-action="assign" data-person="${esc(id)}">+ Assign licence</button></div>
    <div class="form-actions">
      <button class="btn" data-action="editPerson" data-id="${esc(id)}">Edit employee</button>
      <button class="btn danger" data-action="delPerson" data-id="${esc(id)}">Delete</button>
    </div>`);
  S.detail = { kind: 'person', id };
}

function typeDetail(id) {
  const t = byId(S.types, id);
  if (!t) return closeModal();
  const holders = typeAssign(id).sort((a, b) => personName(a.personId).localeCompare(personName(b.personId)));
  openModal(t.name, `
    <div class="small">${esc(t.category || 'No category')}</div>
    ${t.notes ? `<p>${esc(t.notes)}</p>` : ''}
    <h3 class="section">Held by (${holders.length})</h3>
    ${holders.length ? holders.map(a => assignRow(a, personName(a.personId))).join('') : '<p class="small">Nobody holds this licence yet.</p>'}
    <div class="form-actions"><button class="btn dark" data-action="assign" data-type="${esc(id)}">+ Assign to employee</button></div>
    <div class="form-actions">
      <button class="btn" data-action="editType" data-id="${esc(id)}">Edit licence type</button>
      <button class="btn danger" data-action="delType" data-id="${esc(id)}">Delete</button>
    </div>`);
  S.detail = { kind: 'type', id };
}

const field = (label, input) => `<label class="f">${label}${input}</label>`;
const formButtons = (extra = '') => `<div class="form-actions"><button type="button" class="btn" data-action="cancel">Cancel</button><button class="btn dark" type="submit">Save</button></div>${extra}`;

function personForm(p = {}) {
  openForm(p.id ? 'Edit employee' : 'New employee', `<form data-form="people" data-id="${esc(p.id || '')}">
    ${field('Full name *', `<input name="name" required maxlength="200" value="${esc(p.name)}">`)}
    ${field('Email', `<input name="email" type="email" maxlength="200" value="${esc(p.email)}">`)}
    <div class="row2">
      ${field('Department', `<input name="department" list="deptList" maxlength="100" value="${esc(p.department)}">`)}
      ${field('Location', `<input name="location" list="locList" maxlength="100" value="${esc(p.location)}">`)}
    </div>
    <datalist id="deptList">${uniq(S.people.map(x => x.department)).map(d => `<option value="${esc(d)}">`).join('')}</datalist>
    <datalist id="locList">${uniq(S.people.map(x => x.location)).map(d => `<option value="${esc(d)}">`).join('')}</datalist>
    ${field('Notes', `<textarea name="notes" rows="3" maxlength="2000">${esc(p.notes)}</textarea>`)}
    ${formButtons()}
  </form>`);
}

function typeForm(t = {}) {
  openForm(t.id ? 'Edit licence type' : 'New licence type', `<form data-form="types" data-id="${esc(t.id || '')}">
    ${field('Licence name *', `<input name="name" required maxlength="200" placeholder="e.g. Microsoft 365 E3, White card" value="${esc(t.name)}">`)}
    ${field('Category', `<select name="category">${CATEGORIES.map(c => `<option ${c === (t.category || 'Software') ? 'selected' : ''}>${c}</option>`).join('')}</select>`)}
    ${field('Notes', `<textarea name="notes" rows="3" maxlength="2000" placeholder="e.g. cost, renewal process, who to contact">${esc(t.notes)}</textarea>`)}
    ${formButtons()}
  </form>`);
}

function assignForm(a = {}, preset = {}) {
  if (!S.people.length || !S.types.length) {
    openForm('Assign licence', `<p>${!S.people.length ? 'Add an employee first.' : 'Add a licence type first.'}</p>
      <div class="form-actions"><button class="btn" data-action="cancel">Close</button>
      <button class="btn dark" data-action="${!S.people.length ? 'newPerson' : 'newType'}">${!S.people.length ? '+ New employee' : '+ New licence type'}</button></div>`);
    return;
  }
  const personId = a.personId || preset.personId || '';
  const typeId = a.typeId || preset.typeId || '';
  openForm(a.id ? 'Edit licence record' : 'Assign licence', `<form data-form="assignments" data-id="${esc(a.id || '')}">
    ${field('Employee *', `<select name="personId" required>${options([...S.people].sort(sortByName).map(p => ({ value: p.id, label: p.name })), personId, 'Choose an employee')}</select>`)}
    ${field('Licence *', `<select name="typeId" required>${options([...S.types].sort(sortByName).map(t => ({ value: t.id, label: t.name })), typeId, 'Choose a licence')}</select>`)}
    ${field('Licence / card number', `<input name="number" maxlength="100" value="${esc(a.number)}">`)}
    <div class="row2">
      ${field('Issued', `<input name="issued" type="date" value="${esc(a.issued)}">`)}
      ${field('Expiry', `<input name="expiry" type="date" value="${esc(a.expiry)}">`)}
    </div>
    ${field('Notes', `<textarea name="notes" rows="3" maxlength="2000">${esc(a.notes)}</textarea>`)}
    ${a.updatedBy ? `<p class="small">Last changed by ${esc(a.updatedBy)}</p>` : ''}
    ${formButtons(a.id ? `<div class="form-actions"><button type="button" class="btn danger" data-action="delAssign" data-id="${esc(a.id)}">Remove this licence from the employee</button></div>` : '')}
  </form>`);
}

/* ---------- saving & deleting ---------- */
function upsert(kind, item) {
  const arr = S[kind];
  const i = arr.findIndex(x => x.id === item.id);
  if (i >= 0) arr[i] = item; else arr.push(item);
}

async function removeItem(kind, id, question) {
  if (!confirm(question)) return false;
  try {
    await api(`items/${kind}/${id}`, { method: 'DELETE' });
  } catch (e) { toast(e.message); return false; }
  S[kind] = S[kind].filter(x => x.id !== id);
  if (kind === 'people') S.assignments = S.assignments.filter(a => a.personId !== id);
  if (kind === 'types') S.assignments = S.assignments.filter(a => a.typeId !== id);
  toast('Deleted');
  return true;
}

document.addEventListener('submit', async e => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  const kind = f.dataset.form, id = f.dataset.id;
  const data = Object.fromEntries(new FormData(f));
  if (kind === 'assignments' && data.issued && data.expiry && data.expiry < data.issued) {
    toast('The expiry date is before the issued date.'); return;
  }
  const btn = f.querySelector('[type=submit]');
  btn.disabled = true; btn.textContent = 'Saving...';
  try {
    const item = id
      ? await api(`items/${kind}/${id}`, { method: 'PUT', body: data })
      : await api(`items/${kind}`, { method: 'POST', body: data });
    upsert(kind, item);
    toast('Saved');
    formDone();
  } catch (err) {
    toast(err.message);
    btn.disabled = false; btn.textContent = 'Save';
  }
});

/* ---------- export ---------- */
function exportCsv() {
  const cell = v => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = "'" + s; // stop Excel treating text as a formula
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [['Employee', 'Email', 'Department', 'Location', 'Licence', 'Category', 'Licence number', 'Issued', 'Expiry', 'Status', 'Notes']];
  const label = { expired: 'Expired', soon: 'Expiring soon', ok: 'Current', none: 'No expiry' };
  for (const p of [...S.people].sort(sortByName)) {
    const as = personAssign(p.id);
    if (!as.length) rows.push([p.name, p.email, p.department, p.location, '', '', '', '', '', '', '']);
    for (const a of as) {
      const t = byId(S.types, a.typeId) || {};
      rows.push([p.name, p.email, p.department, p.location, t.name, t.category, a.number, a.issued, a.expiry, label[status(a)], a.notes]);
    }
  }
  const csv = '﻿' + rows.map(r => r.map(cell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `licence-register-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- theme ---------- */
function applyTheme(dark) {
  document.body.classList.toggle('dark', dark);
  $('#themeBtn').innerHTML = dark ? SUN : MOON;
  try { localStorage.setItem('lr-theme', dark ? 'dark' : 'light'); } catch { /* storage unavailable */ }
}

/* ---------- events ---------- */
const actions = {
  tab: el => { S.tab = el.dataset.tab; S.q = ''; S.fType = ''; S.fDept = ''; S.showFilters = false; S.stat = DEFAULT_STAT[S.tab]; render(); window.scrollTo(0, 0); },
  stat: el => { S.stat = el.dataset.key; render(); },
  toggleFilters: () => { S.showFilters = !S.showFilters; render(); },
  theme: () => applyTheme(!document.body.classList.contains('dark')),
  newPerson: () => personForm(),
  newType: () => typeForm(),
  assign: el => assignForm({}, { personId: el.dataset.person, typeId: el.dataset.type }),
  openPerson: el => personDetail(el.dataset.id),
  openType: el => typeDetail(el.dataset.id),
  editPerson: el => personForm(byId(S.people, el.dataset.id)),
  editType: el => typeForm(byId(S.types, el.dataset.id)),
  editAssign: el => { const a = byId(S.assignments, el.dataset.id); if (a) assignForm(a); },
  delPerson: async el => {
    const p = byId(S.people, el.dataset.id); if (!p) return;
    const n = personAssign(p.id).length;
    if (await removeItem('people', p.id, `Delete ${p.name}?${n ? ` Their ${plural(n, 'licence record')} will also be removed.` : ''}`)) { closeModal(); render(); }
  },
  delType: async el => {
    const t = byId(S.types, el.dataset.id); if (!t) return;
    const n = typeAssign(t.id).length;
    if (await removeItem('types', t.id, `Delete the licence type “${t.name}”?${n ? ` It will be removed from ${plural(n, 'employee')}.` : ''}`)) { closeModal(); render(); }
  },
  delAssign: async el => {
    const a = byId(S.assignments, el.dataset.id); if (!a) return;
    if (await removeItem('assignments', a.id, `Remove ${typeName(a.typeId)} from ${personName(a.personId)}?`)) formDone();
  },
  cancel: () => formDone(),
  close: () => closeModal(),
  export: () => exportCsv(),
  reload: () => location.reload(),
  setName: () => askName()
};

document.addEventListener('click', e => {
  if (e.target === $('#modal')) { closeModal(); return; }
  const el = e.target.closest('[data-action]');
  if (el && actions[el.dataset.action]) actions[el.dataset.action](el);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('#modal').hidden) closeModal();
  if (e.key === 'Enter' && e.target.matches('.card[data-action]')) e.target.click();
});
document.addEventListener('input', e => {
  if (e.target.id === 'q') { S.q = e.target.value; refreshList(); }
});
document.addEventListener('change', e => {
  const f = e.target.dataset && e.target.dataset.filter;
  if (f) { S[f] = e.target.value; render(); }
});

/* ---------- start ---------- */
(async () => {
  let dark = false;
  try { dark = localStorage.getItem('lr-theme') === 'dark'; } catch { /* storage unavailable */ }
  applyTheme(dark);
  showName();
  if (!getName()) askName();
  try {
    await loadAll();
    $('#tabs').hidden = false;
    render();
  } catch (e) {
    main.innerHTML = `<div class="empty"><b>Couldn't open the licence register.</b><p>${esc(e.message)}</p>
      <button class="btn" data-action="reload">Try again</button></div>`;
  }
})();
