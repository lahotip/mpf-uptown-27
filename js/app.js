import * as F from './fb.js?v=5';
import { inr, num, receipts, allocation, ctxFor, qtyOf, rateOf, totals, addDays, fmtDate, templateLines } from './calc.js?v=5';

const $app = document.getElementById('app');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = { me: null, eff: null, settings: null, EV: [], EVM: {}, CFG: null, RATES: [] };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

const STAT = { none: ['Not started', 'gray'], draft: ['Draft', 'amber'], submitted: ['Submitted', 'blue'], returned: ['Returned', 'red'], approved: ['Approved', 'green'] };
const pill = (t, c) => `<span class="pill ${c}">${esc(t)}</span>`;
const statPill = (s) => { const [t, c] = STAT[s || 'none']; return pill(t, c); };
const ROLE_LABEL = { president: 'President', past_president: 'Immediate Past President', president_elect: 'President Elect', secretary: 'Secretary', treasurer: 'Treasurer', director: 'Director' };
const ROLE_ORDER = ['president', 'past_president', 'president_elect', 'secretary', 'treasurer', 'director'];
const RO = () => S.eff && S.eff.role === 'past_president';   // read-only role
const OWNS = ['director', 'president_elect', 'secretary'];            // roles that own an event page
const ownedEvent = (role) => (S.EV.find((e) => e.owner === role && role !== 'director') || {}).id || '';
const portfolioOf = (u) => (u.role === 'director' ? ((S.EVM[u.eventId] || {}).name || u.portfolio || 'Director') : ROLE_LABEL[u.role] || u.portfolio || '');

const TABS = {
  director: [['home', 'Home'], ['event', 'My event'], ['calendar', 'Calendar'], ['mom', 'MOM']],
  past_president: [['home', 'Overview'], ['events', 'Events'], ['meetings', 'Meetings'], ['mom', 'MOM'], ['mdr', 'MDR']],
  president_elect: [['home', 'Home'], ['event', 'Ashirwad'], ['mdr', 'MDR'], ['calendar', 'Calendar'], ['mom', 'MOM']],
  secretary: [['home', 'Home'], ['event', 'AGM'], ['calendar', 'Calendar'], ['meetings', 'Meetings'], ['mom', 'MOM']],
  treasurer: [['home', 'Home'], ['year', 'Year plan'], ['budgets', 'Budgets'], ['review', 'Review']],
  president: [['home', 'Overview'], ['events', 'Events'], ['people', 'People'], ['viewas', 'View as']],
};

// ---------- small UI helpers ----------
function toast(msg, bad) {
  const t = document.createElement('div');
  t.className = 'toast' + (bad ? ' bad' : '');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), bad ? 5000 : 2500);
}
const loading = (msg = 'Loading…') => { const b = document.querySelector('.body'); if (b) b.innerHTML = `<div class="lbl">${esc(msg)}</div>`; };
const field = (id, label, val = '', extra = '') => `<div class="field"><label class="lbl" for="${id}">${esc(label)}</label><input class="in" id="${id}" value="${esc(val)}" ${extra}></div>`;
const area = (id, label, val = '', extra = '') => `<div class="field"><label class="lbl" for="${id}">${esc(label)}</label><textarea class="in" id="${id}" ${extra}>${esc(val)}</textarea></div>`;
const val = (id) => (document.getElementById(id) || {}).value || '';
function printDoc(html, title) {
  const old = document.title;
  const prev = document.getElementById('printdoc'); if (prev) prev.remove();
  const d = document.createElement('div'); d.id = 'printdoc'; d.innerHTML = html; document.body.appendChild(d);
  document.title = title; document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); document.title = old; d.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
}
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const csvCell = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
const stamp = () => new Date().toISOString().slice(0, 10);
const safeName = (t) => String(t).replace(/[^\w\-]+/g, '_').replace(/^_+|_+$/g, '');
const list = (arr) => `<ul class="t">${arr.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;

function frame({ title, sub, body, bar = '' }) {
  const eff = S.eff;
  const page = (location.hash.split('/')[1] || 'home');
  const tabs = TABS[eff.role].map(([k, l]) => `<a href="#/${k}" class="${page === k ? 'on' : ''}">${l}</a>`).join('');
  const viewing = S.me.role === 'president' && eff.role !== 'president';
  const who = eff.role === 'director' && eff.eventId ? `Director · ${S.EVM[eff.eventId].name}` : ROLE_LABEL[eff.role];
  const banner = viewing ? `<div class="view"><span>Viewing as ${esc(who)}. You can edit everything.</span><button data-act="exitview">Back to President</button></div>` : '';
  $app.innerHTML = `<div class="app"><header class="top"><div class="row"><div><small>${esc(sub || who)} · FY ${S.CFG.year}</small><h1>${esc(title)}</h1></div><button class="lnk" data-act="signout">Sign out</button></div>${banner}</header><main class="body">${body}</main>${bar}<nav class="tabs">${tabs}</nav></div>`;
  window.scrollTo(0, 0);
}

// ---------- shared data helpers ----------
const defaultInputs = (ev) => ({ attendees: '', guests: ev.guests || 0, charge: ev.guestCharge || 0, sponsor: ev.sponsor || 0, share: ev.share });
function projView(ev, proj, budget) {
  const inputs = { ...defaultInputs(ev), ...((proj && proj.inputs) || {}) };
  const lines = proj && proj.lines ? proj.lines : templateLines(ev);
  const ctx = ctxFor(ev, S.settings, inputs);
  return { inputs, lines, ctx, t: totals(ev, lines, inputs, ctx, budget) };
}
const stateColor = (s) => ({ ok: 'ok', over: 'bad', cap: 'bad', none: '' }[s]);
function budgetCard(ev, budget, t, status) {
  const pct = budget ? Math.min(100, Math.round((t.netUptown / budget) * 100)) : 0;
  return `<div class="card"><div class="row"><span class="lbl">My budget</span>${statPill(status)}</div>
    <div class="big" style="margin:4px 0 12px">${budget === null ? 'Not published yet' : inr(budget)}</div>
    ${budget ? `<div class="bar"><i style="width:${pct}%"></i></div>` : ''}
    <div class="row" style="margin-top:12px"><div><div class="lbl">Projected</div><div class="num">${inr(t.netUptown)}</div></div>
    <div style="text-align:right"><div class="lbl">Headroom</div><div class="num ${stateColor(t.state)}">${budget === null ? '-' : inr(t.headroom)}</div></div></div>
    <div class="hint ${stateColor(t.state)}" style="margin-top:8px">${esc(t.msg)}</div></div>`;
}
async function eventDate(eid) {
  const [pub, cal] = await Promise.all([F.get('calendarPub/' + eid), F.get('calendar/' + eid)]);
  if (pub && pub.date) return { date: pub.date, kind: 'Confirmed' };
  if (cal && cal.proposedDate) return { date: cal.proposedDate, kind: 'Proposed, waiting for Secretary' };
  return { date: S.EVM[eid].date, kind: 'Template date. Propose yours in Calendar' };
}
function roleObjectives(label) {
  const rows = S.CFG.roles.filter((r) => r.portfolio === label);
  if (!rows.length) return '';
  return `<div class="card"><div class="lbl">Suggested objectives for ${esc(label)}</div>${rows.map((r) => `<div class="line"><div style="font-weight:700">${esc(r.objective)}</div><div class="hint"><b>Target:</b> ${esc(r.target)}</div>${r.why ? `<div class="hint"><b>Why:</b> ${esc(r.why)}</div>` : ''}</div>`).join('')}</div>`;
}

// =====================================================================
// DIRECTOR
// =====================================================================
async function dHome() {
  const eid = S.eff.eventId;
  if (!eid) {
    frame({ title: S.me.portfolio || 'Director', body: `<div class="card">No event is assigned to this portfolio. See Calendar and MOM for chapter updates.</div>${roleObjectives(S.me.portfolio)}` });
    return;
  }
  const ev = S.EVM[eid];
  frame({ title: ev.name, body: '' }); loading();
  const [pub, proj, ed, moms, sugg] = await Promise.all([F.get('published/' + eid), F.get('projections/' + eid), eventDate(eid), F.list('mom', 'status', 'published'), F.list('suggestions', 'eventId', eid).catch(() => [])]);
  const budget = pub ? pub.amount : null;
  const { t } = projView(ev, proj, budget);
  const actions = moms.flatMap((m) => (m.actions || []).filter((a) => a.owner === eid).map((a) => ({ ...a, mom: m.title })));
  const status = proj ? proj.status : 'none';
  const next = status === 'returned' ? 'Fix the Treasurer\'s comments' : status === 'approved' ? 'View projection' : status === 'submitted' ? 'View submitted projection' : 'Finish projection';
  frame({
    title: ev.name,
    body: `${budgetCard(ev, budget, t, status)}
    ${proj && proj.comment && status === 'returned' ? `<div class="card" style="background:#FBDFDF"><b>Treasurer's comment:</b> ${esc(proj.comment)}</div>` : ''}
    <a class="btn" href="#/event/projection" style="flex:none">${next}</a>
    <div class="card"><div class="lbl" style="margin-bottom:6px">Action items from published MOM</div>
      ${actions.length ? actions.map((a) => `<div class="row line"><span>${esc(a.text)}</span><span class="lbl">${a.due ? 'by ' + esc(fmtDate(a.due)) : ''}</span></div>`).join('') : '<div class="hint">Nothing assigned to you.</div>'}</div>
    <div class="card row"><div><div class="lbl">Event date</div><div style="font-weight:700">${esc(fmtDate(ed.date))}</div></div>${pill(ed.kind.split(',')[0].split('.')[0], ed.kind.startsWith('Confirmed') ? 'green' : 'blue')}</div>
    <div class="grid2"><a class="tile" href="#/event/bylaws">Bye-laws ›</a><a class="tile" href="#/event/past">Past reference ›</a><a class="tile" href="#/event/ideas">Ideas ›</a><a class="tile" href="#/event/timeline">Timeline ›</a></div>
    <a class="tile" href="#/event/suggest"><span>Suggestions</span>${pill(String(sugg.length), sugg.length ? 'blue' : 'gray')}</a>${S.eff.role === 'president_elect' ? roleObjectives('President Elect') : ''}`,
  });
}

const SUBS = [['bylaws', 'Bye-laws'], ['past', 'Past reference'], ['budget', 'Budget'], ['projection', 'Projection'], ['ideas', 'Ideas'], ['timeline', 'Timeline'], ['suggest', 'Suggestions']];
async function dEvent() {
  const eid = S.eff.eventId;
  if (!eid) { location.hash = RO() ? '#/events' : '#/home'; return; }
  const ev = S.EVM[eid];
  const sub = location.hash.split('/')[2] || 'bylaws';
  const seg = `<nav class="seg" aria-label="Event sections">${SUBS.map(([k, l]) => `<a href="#/event/${k}" class="${k === sub ? 'on' : ''}">${l}</a>`).join('')}</nav>`;
  frame({ title: ev.name, sub: ev.type + (ev.sub ? ' · ' + ev.sub : ''), body: seg + '<div id="sub"></div>' });
  const sb = document.getElementById('sub'); sb.innerHTML = '<div class="lbl">Loading…</div>';
  if (sub === 'bylaws') sb.innerHTML = subBylaws(ev);
  else if (sub === 'past') sb.innerHTML = subPast(ev);
  else if (sub === 'budget') sb.innerHTML = await subBudget(ev);
  else if (sub === 'projection') await subProjection(ev);
  else if (sub === 'ideas') await subIdeas(ev);
  else if (sub === 'timeline') await subTimeline(ev);
  else if (sub === 'suggest') { await subSuggest(ev); return; }
  if (RO()) {
    sb.insertAdjacentHTML('afterbegin', '<div class="card hint">Read-only view.</div>');
    sb.querySelectorAll('input,textarea,select,button').forEach((n) => { n.disabled = true; });
  }
}
async function subSuggest(ev) {
  const sb = document.getElementById('sub');
  const rows = (await F.list('suggestions', 'eventId', ev.id)).sort((a, b) => (b.created || '').localeCompare(a.created || ''));
  const canWrite = ['past_president', 'president'].includes(S.eff.role) || S.me.role === 'president';
  sb.innerHTML = `${canWrite ? `<div class="card">${area('sg-text', 'Your suggestion for ' + ev.name, '', 'style="min-height:100px"')}<div class="hint">Visible to the President and this event's owner. Use roles, not personal names.</div><button class="btn" data-act="sgadd" data-id="${ev.id}" style="flex:none;margin-top:8px">Add suggestion</button></div>` : ''}
  <div class="card"><b>Suggestions (${rows.length})</b>${rows.map((r) => `<div class="line"><div style="white-space:pre-wrap">${esc(r.text)}</div><div class="row"><span class="hint">${esc(ROLE_LABEL[r.role] || r.role)} · ${esc(fmtDate((r.created || '').slice(0, 10)))}</span>${canWrite ? `<button class="lnk bad" data-act="sgdel" data-id="${r.id}" data-ev="${ev.id}">Delete</button>` : ''}</div></div>`).join('') || '<div class="hint">No suggestions yet.</div>'}</div>`;
}

function subBylaws(ev) {
  return `<div class="card"><b>What the bye-laws say about ${esc(ev.name)}</b>${list(ev.bylaws)}</div>
  <div class="card"><b>Money rules for every event</b>${list(S.CFG.finance)}</div>
  <div class="card"><b>Committee and reporting</b>${list(S.CFG.process)}</div>
  <div class="card"><b>Sponsorship</b><div class="hint" style="margin-top:6px">${ev.sponsorAllowed ? 'Sponsorship is allowed for this event.' : 'Sponsorship is not allowed for this event. Only SAMVID, Digital and Referral Connect, and BOP may take sponsors.'}</div></div>`;
}
function subPast(ev) {
  const rows = ev.lines.filter((l) => l.past).map((l) => `<tr><td>${esc(l.item)}</td><td>${esc(l.past)}</td></tr>`).join('');
  return `<div class="card"><b>What past events taught us</b>${list(ev.lessons)}</div>
  <div class="card"><b>What this event spent on</b><div class="hint">Rates seen in past years. Use them as a guide, then get fresh quotes.</div><div class="scroll"><table class="tb"><tr><th>Item</th><th>Past reference</th></tr>${rows}</table></div></div>
  <details class="card"><summary>Common rates from all events</summary><div class="scroll"><table class="tb"><tr><th>Item</th><th>Rate</th><th>Seen</th></tr>${S.RATES.map((r) => `<tr><td>${esc(r.item)}</td><td>${esc(r.rate)} ${esc(r.unit)}</td><td>${esc(r.note)}</td></tr>`).join('')}</table></div></details>`;
}
async function subBudget(ev) {
  const pub = await F.get('published/' + ev.id);
  const proj = await F.get('projections/' + ev.id);
  const budget = pub ? pub.amount : null;
  const { t } = projView(ev, proj, budget);
  return budgetCard(ev, budget, t, proj ? proj.status : 'none') +
    `<div class="card hint">The Treasurer sets this amount. If your projection goes over it, the BOD must approve. More than 10% over needs AGM sanction.</div>`;
}

// ---- projection editor ----
let PJ = null;
async function subProjection(ev) {
  const [pub, proj] = await Promise.all([F.get('published/' + ev.id), F.get('projections/' + ev.id)]);
  const status = proj ? proj.status : 'draft';
  const canEdit = !RO() && (['draft', 'returned'].includes(status) || !OWNS.includes(S.eff.role));
  PJ = { ev, budget: pub ? pub.amount : null, status, comment: proj ? proj.comment : '', canEdit, exists: !!proj };
  const v = projView(ev, proj, PJ.budget);
  PJ.inputs = v.inputs; PJ.lines = JSON.parse(JSON.stringify(v.lines));
  renderProjection();
}
function renderProjection() {
  const { ev, canEdit } = PJ;
  const dis = canEdit ? '' : 'disabled';
  const ctx = ctxFor(ev, S.settings, PJ.inputs);
  const sponsor = ev.sponsorAllowed ? field('in-sponsor', 'Sponsor / in-kind (₹)', PJ.inputs.sponsor, `type="number" inputmode="numeric" data-in="pin" data-k="sponsor" ${dis}`) : `<div class="hint" style="align-self:end">No sponsorship for this event</div>`;
  const lines = PJ.lines.map((l, i) => {
    const auto = l.q && l.q.m !== 'fixed' ? `<span class="hint">auto from ${l.q.m === 'att' ? 'attendees' : l.q.m === 'regs' ? 'registrations' : 'members'}</span>` : '';
    return `<div class="card" id="ln-${i}"><div class="row"><b>${esc(l.item)}</b>${canEdit ? `<button class="lnk bad" data-act="delline" data-i="${i}" aria-label="Remove ${esc(l.item)}">Remove</button>` : ''}</div>
      <div class="hint">${esc(l.cat || '')} · ${esc(l.basis || '')} ${auto}</div>
      <div class="grid3" style="margin-top:8px"><div class="field"><label class="lbl" for="q${i}">Qty</label><input class="in" id="q${i}" type="number" inputmode="decimal" value="${qtyOf(l, ctx)}" data-in="ln" data-k="q" data-i="${i}" ${dis}></div>
      <div class="field"><label class="lbl" for="r${i}">Rate (₹)</label><input class="in" id="r${i}" type="number" inputmode="decimal" value="${rateOf(l, ctx)}" data-in="ln" data-k="rate" data-i="${i}" ${dis}></div>
      <div><div class="lbl">Amount</div><div class="num" id="a${i}" style="padding-top:12px">${inr(qtyOf(l, ctx) * rateOf(l, ctx))}</div></div></div>
      ${l.past ? `<div class="hint" style="margin-top:6px">Past: ${esc(l.past)}</div>` : ''}${l.tip ? `<div class="hint">Tip: ${esc(l.tip)}</div>` : ''}</div>`;
  }).join('');
  const sub = document.getElementById('sub');
  sub.innerHTML = `<div class="card" id="sum"></div>
    ${PJ.status === 'returned' && PJ.comment ? `<div class="card" style="background:#FBDFDF"><b>Treasurer's comment:</b> ${esc(PJ.comment)}</div>` : ''}
    <div class="card"><div class="row"><b>Event inputs</b>${statPill(PJ.exists ? PJ.status : 'none')}</div>
      <div class="grid2" style="margin-top:8px">${field('in-att', `Attendees (auto ${ctx.attDefault})`, PJ.inputs.attendees, `type="number" inputmode="numeric" placeholder="${ctx.attDefault}" data-in="pin" data-k="attendees" ${dis}`)}
      ${field('in-guests', 'Paying guests', PJ.inputs.guests, `type="number" inputmode="numeric" data-in="pin" data-k="guests" ${dis}`)}
      ${field('in-charge', 'Charge per guest (₹)', PJ.inputs.charge, `type="number" inputmode="numeric" data-in="pin" data-k="charge" ${dis}`)}${sponsor}
      ${ev.share !== 1 ? field('in-share', 'Uptown share of cost (%)', Math.round(num(PJ.inputs.share) * 100), `type="number" inputmode="decimal" data-in="pshare" ${dis}`) : ''}</div>
      <div class="hint" style="margin-top:6px">Members ${ctx.members} · expected registrations ${ctx.regs}. Guest charges reduce cost.</div></div>
    ${lines}
    ${canEdit ? '<button class="btn alt" data-act="addline" style="flex:none">+ Add expense line</button>' : ''}
    <div class="hint">Bye-law: overruns need BOD approval; more than 10% over needs AGM sanction.${!canEdit ? ' This projection is locked (' + PJ.status + ').' : ''}</div>`;
  const bar = document.getElementById('pjbar');
  if (bar) bar.remove();
  if (canEdit) {
    document.querySelector('.app').insertAdjacentHTML('beforeend', `<div class="bottom" id="pjbar"><button class="btn alt" data-act="pjsave">Save draft</button><button class="btn" data-act="pjsubmit">${OWNS.includes(S.eff.role) ? 'Submit to Treasurer' : 'Submit'}</button></div>`);
    if (!PJ.exists || PJ.status === 'draft') document.getElementById('sub').insertAdjacentHTML('beforeend', `<button class="btn red" data-act="pjdiscard" style="flex:none;margin-top:8px">${PJ.exists ? 'Discard this draft' : 'Reset to template'}</button><div class="hint">${PJ.exists ? 'Deletes your saved draft and starts again from the template.' : 'Clears what you typed and starts again from the template.'}</div>`);
  }
  recalc();
}
function recalc() {
  const { ev, lines, inputs } = { ev: PJ.ev, lines: PJ.lines, inputs: PJ.inputs };
  const ctx = ctxFor(ev, S.settings, inputs);
  const t = totals(ev, lines, inputs, ctx, PJ.budget);
  lines.forEach((l, i) => {
    const a = document.getElementById('a' + i); if (a) a.textContent = inr(qtyOf(l, ctx) * rateOf(l, ctx));
    if (l.q && l.q.m !== 'fixed') { const q = document.getElementById('q' + i); if (q && document.activeElement !== q) q.value = qtyOf(l, ctx); }
  });
  const sum = document.getElementById('sum');
  if (sum) sum.innerHTML = `<div class="grid3" style="text-align:center"><div><div class="lbl">Budget</div><div class="num">${PJ.budget === null ? 'Pending' : inr(PJ.budget)}</div></div><div><div class="lbl">Projected</div><div class="num">${inr(t.netUptown)}</div></div><div><div class="lbl">Headroom</div><div class="num ${stateColor(t.state)}">${PJ.budget === null ? '-' : inr(t.headroom)}</div></div></div>
    <div class="hint ${stateColor(t.state)}" style="margin-top:8px;text-align:center">${esc(t.msg)} · Gross ${inr(t.gross)} · Per attendee ${inr(t.perHead)}</div>`;
  PJ.t = t;
}
async function saveProjection(status) {
  const { ev } = PJ;
  const ctx = ctxFor(ev, S.settings, PJ.inputs);
  const t = totals(ev, PJ.lines, PJ.inputs, ctx, PJ.budget);
  const data = { status, inputs: PJ.inputs, lines: PJ.lines, gross: Math.round(t.gross), net: Math.round(t.netUptown), by: S.user.email };
  if (status === 'submitted') data.comment = '';
  await F.put('projections/' + ev.id, data);
  PJ.status = status; PJ.exists = true;
}

// ---- ideas / objectives ----
let ID = null;
async function subIdeas(ev) {
  const plan = (await F.get('plans/' + ev.id)) || {};
  const extra = (plan.extra || (plan.custom || []).map((t) => ({ title: t, desc: '', cost: '', short: false }))).map((x) => ({ ...x, id: x.id || uid() }));
  const chosen = plan.chosenKey !== undefined ? plan.chosenKey : (typeof plan.chosen === 'number' && plan.chosen >= 0 ? 'b' + plan.chosen : '');
  ID = { ev, keep: plan.objKeep || ev.objectives.map((_, i) => i), short: plan.shortlist || [], extra, chosen, theme: plan.theme || '', venue: plan.venue || '' };
  renderIdeas();
}
function syncIdeas() {
  if (!ID || !document.querySelector('.ob')) return;
  ID.keep = [...document.querySelectorAll('.ob')].filter((c) => c.checked).map((c) => +c.dataset.i);
  ID.short = [...document.querySelectorAll('.id')].filter((c) => c.checked).map((c) => +c.dataset.i);
  ID.extra = ID.extra.map((x) => ({ ...x, title: val('xt-' + x.id), desc: val('xd-' + x.id), cost: val('xc-' + x.id), short: document.getElementById('xs-' + x.id).checked }));
  const ch = document.querySelector('input[name=chosen]:checked'); ID.chosen = ch ? ch.value : '';
  ID.theme = val('theme'); ID.venue = val('venue');
}
function renderIdeas() {
  const { ev, keep, short, extra, chosen } = ID;
  document.getElementById('sub').innerHTML = `<div class="card"><b>Objectives (suggested, not final)</b><div class="hint">Untick any you do not want. Keep 3 to 5.</div>
    ${ev.objectives.map((o, i) => `<label class="chk"><input type="checkbox" class="ob" data-i="${i}" ${keep.includes(i) ? 'checked' : ''}><span><b>${esc(o.title)}</b><br><span class="hint">${esc(o.target)}</span></span></label>`).join('')}</div>
    <div class="card"><b>Idea options</b><div class="hint">Shortlist the ones you like and mark one as the chosen idea.</div>
    ${ev.ideas.map((o, i) => `<div class="chk"><input type="checkbox" class="id" data-i="${i}" aria-label="Shortlist ${esc(o.title)}" ${short.includes(i) ? 'checked' : ''}><div style="flex:1"><b>${esc(o.title)}</b> ${o.cost ? pill('Cost: ' + o.cost, 'gray') : ''}<div class="hint">${esc(o.desc)}</div>
    <label class="hint"><input type="radio" name="chosen" value="b${i}" ${chosen === 'b' + i ? 'checked' : ''}> Chosen idea</label></div></div>`).join('')}</div>
    <div class="card"><b>Your own ideas</b><div class="hint">Add as many as you like.</div>
    ${extra.map((x) => `<div class="line"><div class="field"><label class="lbl" for="xt-${x.id}">Idea</label><input class="in" id="xt-${x.id}" value="${esc(x.title)}"></div>
      <div class="field" style="margin-top:6px"><label class="lbl" for="xd-${x.id}">Details</label><textarea class="in" id="xd-${x.id}" style="min-height:70px">${esc(x.desc)}</textarea></div>
      <div class="field" style="margin-top:6px"><label class="lbl" for="xc-${x.id}">Rough cost (optional)</label><input class="in" id="xc-${x.id}" value="${esc(x.cost)}"></div>
      <div class="row" style="margin-top:8px"><label class="hint"><input type="checkbox" id="xs-${x.id}" ${x.short ? 'checked' : ''}> Shortlist</label><label class="hint"><input type="radio" name="chosen" value="x${x.id}" ${chosen === 'x' + x.id ? 'checked' : ''}> Chosen idea</label><button class="lnk bad" data-act="delidea" data-id="${x.id}">Remove</button></div></div>`).join('')}
    <button class="btn alt sm" data-act="addidea" style="margin-top:8px">+ Add an idea</button></div>
    <div class="card"><div class="grid2">${field('theme', 'Theme', ID.theme)}${field('venue', 'Venue', ID.venue)}</div>
    <div class="hint" style="margin-top:6px">Use roles, not personal names, in notes.</div></div>
    <button class="btn" data-act="saveideas" style="flex:none">Save</button>`;
}

// ---- timeline ----
async function subTimeline(ev) {
  const [plan, ed] = await Promise.all([F.get('plans/' + ev.id), eventDate(ev.id)]);
  const done = (plan && plan.tasksDone) || {};
  const today = new Date().toISOString().slice(0, 10);
  const sb = document.getElementById('sub');
  sb.innerHTML = `<div class="card"><div class="row"><div><div class="lbl">Event date</div><b>${esc(fmtDate(ed.date))}</b></div>${pill(ed.kind.split(',')[0].split('.')[0], ed.kind.startsWith('Confirmed') ? 'green' : 'blue')}</div></div>
  <div class="card">${ev.tasks.map((t, i) => { const due = ed.date ? addDays(ed.date, t.days) : ''; const late = due && due < today && !done[i]; return `<label class="chk"><input type="checkbox" class="tk" data-i="${i}" ${done[i] ? 'checked' : ''}><span style="flex:1"><b>${esc(t.task)}</b><br><span class="hint">${esc(t.owner)}</span></span><span class="pill ${late ? 'red' : 'gray'}">${due ? esc(fmtDate(due)) : ''}</span></label>`; }).join('')}</div>`;
}

// ---- director calendar and MOM ----
async function dCalendar() {
  const eid = OWNS.includes(S.eff.role) ? S.eff.eventId : '';
  frame({ title: 'Calendar', body: '' }); loading();
  const [pubs, cal] = await Promise.all([F.list('calendarPub'), eid ? F.get('calendar/' + eid) : null]);
  const rows = pubs.filter((p) => p.date).sort((a, b) => a.date.localeCompare(b.date));
  const mine = eid ? `<div class="card"><b>Propose a date for ${esc(S.EVM[eid].name)}</b><div class="hint">The Secretary confirms and publishes it.</div>
    <div class="grid2" style="margin-top:8px;align-items:end"><div class="field"><label class="lbl" for="prop">Date</label><input class="in" id="prop" type="date" value="${esc((cal && cal.proposedDate) || '')}"></div><button class="btn" data-act="propose">Send</button></div></div>` : '';
  frame({ title: 'Calendar', body: `${mine}<div class="card"><b>Published calendar</b>${rows.length ? rows.map((r) => `<div class="row line"><div><div style="font-weight:700">${esc(r.name || S.EVM[r.id]?.name || r.id)}</div></div><span class="pill blue">${esc(fmtDate(r.date))}</span></div>`).join('') : '<div class="hint">The Secretary has not published the calendar yet.</div>'}</div>` });
}
async function momPage() {
  const arg = location.hash.split('/')[2] || '';
  const isEditor = ['secretary', 'president'].includes(S.eff.role);
  if (isEditor) return secMom(arg);
  frame({ title: 'MOM', body: '' }); loading();
  if (arg) {
    const m = await F.get('mom/' + arg);
    if (!m) { location.hash = '#/mom'; return; }
    CURMOM = m;
    frame({ title: m.title, body: momRead(m) + '<button class="btn" data-act="mompdfread" style="flex:none">Print / Save as PDF</button><button class="btn alt" data-act="momdlread" style="flex:none">Download file (Word)</button><a class="btn alt" href="#/mom" style="flex:none">Back</a>' });
    return;
  }
  const rows = (await F.list('mom', 'status', 'published')).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  frame({ title: 'MOM', body: rows.length ? rows.map((m) => `<a class="tile" href="#/mom/${m.id}"><span>${esc(m.title)}<br><span class="hint">${esc(fmtDate(m.date))}</span></span><span>›</span></a>`).join('') : '<div class="card hint">No minutes published yet.</div>' });
}
function momRead(m) {
  const own = (m.actions || []).map((a) => `<div class="row line"><span>${esc(a.text)}<br><span class="hint">${esc(ownerName(a.owner))}</span></span><span class="lbl">${a.due ? esc(fmtDate(a.due)) : ''}</span></div>`).join('');
  return `<div class="card"><div class="lbl">${esc(fmtDate(m.date))}</div>${m.attendees ? `<div class="hint">Present: ${esc(m.attendees)}</div>` : ''}</div>
  ${m.agenda ? `<div class="card"><b>Agenda</b><div style="white-space:pre-wrap;margin-top:6px">${esc(m.agenda)}</div></div>` : ''}
  ${m.decisions ? `<div class="card"><b>Decisions</b><div style="white-space:pre-wrap;margin-top:6px">${esc(m.decisions)}</div></div>` : ''}
  ${own ? `<div class="card"><b>Action items</b>${own}</div>` : ''}`;
}
const ownerName = (o) => (S.EVM[o] ? S.EVM[o].name : ({ secretary: 'Secretary', treasurer: 'Treasurer', president: 'President', president_elect: 'President Elect', all: 'All directors' }[o] || o));

// =====================================================================
// SECRETARY
// =====================================================================
async function sHome() {
  frame({ title: 'Overview', body: '' }); loading();
  const [projs, pubs, cals, moms] = await Promise.all([F.list('projections'), F.list('calendarPub'), F.list('calendar'), F.list('mom')]);
  const P = Object.fromEntries(projs.map((p) => [p.id, p])), C = Object.fromEntries(pubs.map((p) => [p.id, p])), K = Object.fromEntries(cals.map((p) => [p.id, p]));
  const draftMoms = moms.filter((m) => m.status !== 'published').length;
  frame({ title: 'Overview', body: `<div class="grid2"><div class="card"><div class="lbl">Dates to confirm</div><div class="big">${S.EV.filter((e) => !C[e.id]).length}</div></div><div class="card"><div class="lbl">Draft MOM</div><div class="big">${draftMoms}</div></div></div>
  <div class="card"><b>All events</b><div class="scroll"><table class="tb"><tr><th>Event</th><th>Date</th><th>Projection</th></tr>${S.EV.map((e) => `<tr><td>${esc(e.name)}</td><td>${C[e.id] ? esc(fmtDate(C[e.id].date)) : K[e.id] && K[e.id].proposedDate ? esc(fmtDate(K[e.id].proposedDate)) + ' (proposed)' : '-'}</td><td>${statPill(P[e.id] && P[e.id].status)}</td></tr>`).join('')}</table></div></div>
  ${roleObjectives('Secretary')}` });
}
async function sCalendar() {
  frame({ title: 'Event calendar', body: '' }); loading();
  const [pubs, cals] = await Promise.all([F.list('calendarPub'), F.list('calendar')]);
  const C = Object.fromEntries(pubs.map((p) => [p.id, p])), K = Object.fromEntries(cals.map((p) => [p.id, p]));
  frame({ title: 'Event calendar', body: `<div class="card hint">Set the confirmed date for each event, then publish. Directors see only published dates.</div>
  ${S.EV.map((e) => { const k = K[e.id] || {}; const c = C[e.id]; return `<div class="card"><div class="row"><b>${esc(e.name)}</b>${c ? pill(c.date === k.confirmedDate ? 'Published' : 'Changed', c.date === k.confirmedDate ? 'green' : 'amber') : pill('Not published', 'gray')}</div>
  <div class="hint">Director proposed: ${k.proposedDate ? esc(fmtDate(k.proposedDate)) : 'nothing yet'} · Template: ${esc(fmtDate(e.date))}</div>
  <div class="field" style="margin-top:6px"><label class="lbl" for="cd-${e.id}">Confirmed date</label><input class="in cd" id="cd-${e.id}" data-id="${e.id}" type="date" value="${esc(k.confirmedDate || '')}"></div>
  ${c ? `<button class="lnk bad" data-act="calunpub" data-id="${e.id}" style="margin-top:6px">Unpublish this date (published: ${esc(fmtDate(c.date))})</button>` : ''}</div>`; }).join('')}
  <div class="row" style="gap:10px"><button class="btn alt" data-act="calsave">Save dates</button><button class="btn" data-act="calpub">Save and publish</button></div>
  ${pubs.length ? '<button class="btn red" data-act="calunpuball" style="flex:none;margin-top:10px">Unpublish the whole calendar</button><div class="hint">Directors stop seeing the dates. Your confirmed dates stay saved here, so you can publish again later.</div>' : ''}` });
}
async function sMeetings() {
  const arg = location.hash.split('/')[2] || '';
  frame({ title: 'BOD meetings', body: '' }); loading();
  if (arg) {
    const m = arg === 'new' ? { id: uid(), isNew: true } : await F.get('meetings/' + arg).then((x) => ({ ...x, id: arg }));
    frame({ title: arg === 'new' ? 'New meeting' : 'Meeting', body: `<div class="card">${field('m-title', 'Title', m.title || 'BOD meeting')}${field('m-date', 'Date', m.date || '', 'type="date"')}${field('m-where', 'Time and venue', m.where || '')}${area('m-agenda', 'Agenda (one item per line, add the portfolio in brackets)', m.agenda || '', 'style="min-height:160px"')}</div>
    <button class="btn" data-act="meetsave" data-id="${m.id}" style="flex:none">Save meeting</button>
    <button class="btn alt" data-act="meetshare" style="flex:none;background:#E3F6EA;border-color:#9ED7B2;color:#0F5C32">Share on WhatsApp</button>
    ${arg !== 'new' ? `<button class="btn alt" data-act="meetmom" data-id="${m.id}" style="flex:none">Create MOM from this meeting</button><button class="btn red" data-act="meetdel" data-id="${m.id}" style="flex:none">Delete</button>` : ''}
    <a class="btn alt" href="#/meetings" style="flex:none">Back</a>` });
    return;
  }
  const [rows0, mm] = await Promise.all([F.list('meetings'), F.list('memberMeets')]);
  const rows = rows0.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const mmHtml = mm.length ? `<div class="card"><b>New member meets</b><div class="hint">Planned by the President Elect (MDR).</div>${mm.sort((a, b) => (a.date || '').localeCompare(b.date || '')).map((m) => `<div class="row line"><span>${esc(m.title || 'New member meet')}<br><span class="hint">${esc(m.where || '')}</span></span><span class="pill blue">${esc(fmtDate(m.date))}</span></div>`).join('')}</div>` : '';
  frame({ title: 'BOD meetings', body: `<a class="btn" href="#/meetings/new" style="flex:none">+ Plan a meeting</a>${mmHtml}${rows.map((m) => `<a class="tile" href="#/meetings/${m.id}"><span>${esc(m.title)}<br><span class="hint">${esc(fmtDate(m.date))}</span></span><span>›</span></a>`).join('') || '<div class="card hint">No meetings planned.</div>'}` });
}
let MM = null, CURMOM = null;
async function secMom(arg) {
  frame({ title: 'MOM', body: '' }); loading();
  if (arg) {
    const m = arg === 'new' ? { id: uid(), isNew: true, status: 'draft', actions: [] } : await F.get('mom/' + arg).then((x) => ({ ...x, id: arg }));
    MM = { m, actions: (m.actions || []).map((a) => ({ ...a })) };
    renderMomEditor();
    return;
  }
  const rows = (await F.list('mom')).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  frame({ title: 'MOM', body: `<a class="btn" href="#/mom/new" style="flex:none">+ New MOM</a>${rows.map((m) => `<a class="tile" href="#/mom/${m.id}"><span>${esc(m.title)}<br><span class="hint">${esc(fmtDate(m.date))}</span></span>${pill(m.status === 'published' ? 'Published' : 'Draft', m.status === 'published' ? 'green' : 'amber')}</a>`).join('') || '<div class="card hint">No minutes yet.</div>'}` });
}
function renderMomEditor() {
  const { m, actions } = MM;
  const owners = [...S.EV.map((e) => [e.id, e.name]), ['secretary', 'Secretary'], ['treasurer', 'Treasurer'], ['president', 'President'], ['president_elect', 'President Elect'], ['all', 'All directors']];
  frame({ title: m.isNew ? 'New MOM' : 'MOM', body: `<div class="card">${field('mm-title', 'Title', m.title || '')}${field('mm-date', 'Meeting date', m.date || '', 'type="date"')}${area('mm-att', 'Present (portfolios, no personal names)', m.attendees || '')}${area('mm-agenda', 'Agenda', m.agenda || '', 'style="min-height:120px"')}${area('mm-dec', 'Decisions', m.decisions || '', 'style="min-height:140px"')}</div>
  <div class="card"><b>Action items</b>${actions.map((a, i) => `<div class="line"><div class="field"><label class="lbl" for="at${i}">Action</label><input class="in" id="at${i}" value="${esc(a.text)}" data-in="act" data-k="text" data-i="${i}"></div>
    <div class="grid2" style="margin-top:6px"><div class="field"><label class="lbl" for="ao${i}">Owner</label><select class="in" id="ao${i}" data-in="act" data-k="owner" data-i="${i}">${owners.map(([v, n]) => `<option value="${v}" ${a.owner === v ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
    <div class="field"><label class="lbl" for="ad${i}">Due</label><input class="in" id="ad${i}" type="date" value="${esc(a.due || '')}" data-in="act" data-k="due" data-i="${i}"></div></div>
    <button class="lnk bad" data-act="momdelact" data-i="${i}">Remove action</button></div>`).join('')}
    <button class="btn alt sm" data-act="momaddact" style="margin-top:8px">+ Add action</button></div>
  <div class="hint">Status: ${m.status === 'published' ? 'Published. All directors can read it.' : 'Draft. Only office-bearers can see it.'}</div>
  <button class="btn alt" data-act="momsave" style="flex:none">Save draft</button>
  <button class="btn" data-act="mompub" style="flex:none">${m.status === 'published' ? 'Save and keep published' : 'Publish to all directors'}</button>
  <button class="btn alt" data-act="mompdf" style="flex:none">Print / Save as PDF</button>
  <button class="btn alt" data-act="momdl" style="flex:none">Download file (Word)</button>
  ${m.isNew ? '' : '<button class="btn red" data-act="momdel" style="flex:none">Delete this MOM</button>'}
  ${m.status === 'published' ? '<button class="btn red" data-act="momunpub" style="flex:none">Unpublish</button>' : ''}
  <a class="btn alt" href="#/mom" style="flex:none">Back</a>` });
}
function momPrintHtml(m) {
  const rows = (m.actions || []).filter((a) => a.text).map((a) => `<tr><td>${esc(a.text)}</td><td>${esc(ownerName(a.owner))}</td><td>${a.due ? esc(fmtDate(a.due)) : ''}</td></tr>`).join('');
  const sec = (h, t) => (t ? `<h3>${h}</h3><p style="white-space:pre-wrap">${esc(t)}</p>` : '');
  return `<div class="pd"><div class="pdh">MPF Uptown · Minutes of Meeting</div><h1>${esc(m.title || 'Minutes of Meeting')}</h1>
  <p><b>Date:</b> ${esc(fmtDate(m.date))}</p>${m.attendees ? `<p><b>Present:</b> ${esc(m.attendees)}</p>` : ''}
  ${sec('Agenda', m.agenda)}${sec('Decisions', m.decisions)}
  ${rows ? `<h3>Action items</h3><table><tr><th>Action</th><th>Owner</th><th>Due</th></tr>${rows}</table>` : ''}
  <div class="pdf">Printed on ${esc(fmtDate(stamp()))} · FY ${esc(S.CFG.year)}</div></div>`;
}
function momDownload(m) {
  const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc(m.title)}</title><style>body{font-family:Arial;font-size:11pt}table{border-collapse:collapse}td,th{border:1px solid #888;padding:4px 6px}</style></head><body>${momPrintHtml(m)}</body></html>`;
  download('MOM_' + safeName(m.title || 'MOM') + '_' + (m.date || stamp()) + '.doc', html, 'application/msword');
  toast('Downloaded');
}
function readMom() {
  const { m, actions } = MM;
  return { title: val('mm-title') || 'Untitled MOM', date: val('mm-date'), attendees: val('mm-att'), agenda: val('mm-agenda'), decisions: val('mm-dec'), actions: actions.filter((a) => a.text), status: m.status || 'draft' };
}

// =====================================================================
// TREASURER
// =====================================================================
async function tHome() {
  frame({ title: 'Overview', body: '' }); loading();
  const [budgets, projs, pubs] = await Promise.all([F.list('budgets'), F.list('projections'), F.list('published')]);
  const B = Object.fromEntries(budgets.map((b) => [b.id, b]));
  const rec = receipts(S.settings);
  const alloc = S.EV.reduce((s, e) => s + allocation(e, S.settings, B[e.id] ? B[e.id].overridePct : null), 0);
  const pend = projs.filter((p) => p.status === 'submitted').length;
  frame({ title: 'Overview', body: `<div class="card"><div class="grid3" style="text-align:center"><div><div class="lbl">Receipts</div><div class="num">${inr(rec)}</div></div><div><div class="lbl">Allocated</div><div class="num">${inr(alloc)}</div></div><div><div class="lbl">Unallocated</div><div class="num">${inr(rec - alloc)}</div></div></div></div>
  <div class="grid2"><div class="card"><div class="lbl">Published budgets</div><div class="big">${pubs.length}/${S.EV.length}</div></div><div class="card"><div class="lbl">Waiting for review</div><div class="big">${pend}</div></div></div>
  <a class="btn" href="#/review" style="flex:none">Review projections</a>${roleObjectives('Treasurer')}` });
}
async function tYear() {
  const s = S.settings;
  frame({ title: 'Year plan', body: `<div class="card">${field('y-members', 'Members', s.members, 'type="number" inputmode="numeric" data-in="yin"')}${field('y-share', 'Uptown share per member (₹)', s.sharePerMember, 'type="number" inputmode="numeric" data-in="yin"')}${field('y-int', 'Expected interest (₹)', s.interest, 'type="number" inputmode="numeric" data-in="yin"')}${field('y-res', 'Minimum reserve (%)', s.reservePct, 'type="number" inputmode="decimal" data-in="yin"')}${field('y-cpm', 'Common events: ₹ per member (Mahesh Gaurav, Mahesh Idol)', s.commonPerMember, 'type="number" inputmode="numeric" data-in="yin"')}</div>
  <div class="card"><div class="lbl">Total receipts for the year</div><div class="big" id="y-rec">${inr(receipts(s))}</div><div class="hint">Members × share + interest. Budgets use this. Save the Budgets page again after changing it.</div></div>
  <button class="btn" data-act="yearsave" style="flex:none">Save year plan</button>${S.CFG.keyDates.length ? `<div class="card"><b>Key dates</b>${S.CFG.keyDates.map((k) => `<div class="line"><b>${esc(k.when)}</b><div class="hint">${esc(k.what)} · ${esc(k.owner)}</div></div>`).join('')}</div>` : ''}` });
}
let TB = null;
async function tBudgets() {
  frame({ title: 'Event budgets', body: '' }); loading();
  const [budgets, pubs] = await Promise.all([F.list('budgets'), F.list('published')]);
  TB = { B: Object.fromEntries(budgets.map((b) => [b.id, { overridePct: b.overridePct === null || b.overridePct === undefined ? '' : b.overridePct, reason: b.reason || '' }])), pub: Object.fromEntries(pubs.map((p) => [p.id, p.amount])) };
  S.EV.forEach((e) => { if (!TB.B[e.id]) TB.B[e.id] = { overridePct: '', reason: '' }; });
  const bar = `<div class="bottom"><button class="btn alt" data-act="bsave">Save</button><button class="btn" data-act="bpub">Save and publish</button></div>`;
  frame({
    title: 'Event budgets', bar,
    body: `<div class="card" id="bsum"></div><div class="grid2"><button class="btn alt" data-act="bprint">Print / Save as PDF</button><button class="btn alt" data-act="bcsv">Export to Excel (CSV)</button></div><div class="hint">Each event starts at its SOP percentage of receipts. Type a different percentage to override, and give a reason. Common events (Mahesh Gaurav and Mahesh Idol) start at ₹ per member × members.</div>
    ${S.EV.map((e) => `<div class="card" id="bc-${e.id}"><div class="row"><b>${esc(e.name)}</b><span id="bp-${e.id}"></span></div>
      <div class="hint" id="bd-${e.id}"></div>
      <div class="grid2" style="margin-top:8px;align-items:end"><div class="field"><label class="lbl" for="bo-${e.id}">Override %</label><input class="in" id="bo-${e.id}" type="number" inputmode="decimal" step="0.1" value="${esc(TB.B[e.id].overridePct)}" data-in="bov" data-id="${e.id}"></div><div style="text-align:right"><div class="lbl">Final budget</div><div class="num" id="bf-${e.id}" style="font-size:18px"></div></div></div>
      <div class="field" style="margin-top:6px"><label class="lbl" for="br-${e.id}">Reason for override</label><input class="in" id="br-${e.id}" value="${esc(TB.B[e.id].reason)}" data-in="brs" data-id="${e.id}"></div></div>`).join('')}`,
  });
  brecalc();
}
function budgetRows() {
  return S.EV.map((e) => {
    const b = TB.B[e.id], d = allocation(e, S.settings, null), a = allocation(e, S.settings, b.overridePct), pub = TB.pub[e.id];
    return { name: e.name, basis: e.rule ? 'Rs ' + S.settings.commonPerMember + ' x members' : 'SOP ' + e.sop + '%', def: d, ov: b.overridePct === '' ? '' : num(b.overridePct), final: a, reason: b.reason, pub: pub === undefined ? 'Not published' : pub === a ? 'Published' : 'Published ' + pub };
  });
}
function brecalc() {
  let alloc = 0; const rec = receipts(S.settings);
  S.EV.forEach((e) => {
    const b = TB.B[e.id]; const a = allocation(e, S.settings, b.overridePct); alloc += a;
    const d = allocation(e, S.settings, null);
    document.getElementById('bf-' + e.id).textContent = inr(a);
    document.getElementById('bd-' + e.id).textContent = `Default ${e.rule ? 'rule' : 'SOP ' + e.sop + '%'}: ${inr(d)}` + (a !== d ? ` · change ${a - d >= 0 ? '+' : ''}${inr(a - d)}` : '');
    const pub = TB.pub[e.id];
    document.getElementById('bp-' + e.id).innerHTML = pub === undefined ? pill('Not published', 'gray') : pub === a ? pill('Published', 'green') : pill('Published ' + inr(pub), 'amber');
    document.getElementById('bc-' + e.id).classList.toggle('hl', b.overridePct !== '');
  });
  const un = rec - alloc, min = rec * num(S.settings.reservePct) / 100;
  document.getElementById('bsum').innerHTML = `<div class="grid3" style="text-align:center"><div><div class="lbl">Receipts</div><div class="num">${inr(rec)}</div></div><div><div class="lbl">Allocated</div><div class="num">${inr(alloc)}</div></div><div><div class="lbl">Unallocated</div><div class="num ${un < min ? 'bad' : 'ok'}">${inr(un)}</div></div></div><div class="hint ${un < min ? 'bad' : 'ok'}" style="text-align:center;margin-top:6px">${un < 0 ? 'Allocations exceed receipts' : un < min ? 'Below the minimum reserve of ' + inr(min) : 'Reserve is above the minimum of ' + inr(min)}</div>`;
}
async function saveBudgets(publish) {
  for (const e of S.EV) { const b = TB.B[e.id]; if (b.overridePct !== '' && !b.reason.trim()) { toast('Add a reason for the override on ' + e.name, true); return false; } }
  const items = S.EV.map((e) => { const b = TB.B[e.id]; return ['budgets/' + e.id, { overridePct: b.overridePct === '' ? null : num(b.overridePct), reason: b.reason.trim(), amount: allocation(e, S.settings, b.overridePct), by: S.user.email }]; });
  if (publish) S.EV.forEach((e) => items.push(['published/' + e.id, { amount: allocation(e, S.settings, TB.B[e.id].overridePct) }]));
  await F.putMany(items);
  if (publish) S.EV.forEach((e) => { TB.pub[e.id] = allocation(e, S.settings, TB.B[e.id].overridePct); });
  brecalc();
  return true;
}
async function tReview() {
  const arg = location.hash.split('/')[2] || '';
  frame({ title: 'Review', body: '' }); loading();
  const [projs, pubs] = await Promise.all([F.list('projections'), F.list('published')]);
  const P = Object.fromEntries(projs.map((p) => [p.id, p])), U = Object.fromEntries(pubs.map((p) => [p.id, p.amount]));
  if (arg && S.EVM[arg]) {
    const ev = S.EVM[arg], p = P[arg];
    if (!p) { frame({ title: ev.name, body: '<div class="card">No projection yet.</div><a class="btn alt" href="#/review" style="flex:none">Back</a>' }); return; }
    const v = projView(ev, p, U[arg] === undefined ? null : U[arg]);
    const bar = `<div class="bottom"><button class="btn red" data-act="rvreturn" data-id="${arg}">Return</button><button class="btn" data-act="rvapprove" data-id="${arg}">Approve</button></div>`;
    frame({ title: ev.name, bar, body: `${budgetCard(ev, U[arg] === undefined ? null : U[arg], v.t, p.status)}
      <div class="card"><b>Lines</b><div class="scroll"><table class="tb"><tr><th>Item</th><th>Qty × Rate</th><th>₹</th></tr>${v.lines.map((l) => `<tr><td>${esc(l.item)}</td><td>${qtyOf(l, v.ctx)} × ${rateOf(l, v.ctx)}</td><td>${inr(qtyOf(l, v.ctx) * rateOf(l, v.ctx))}</td></tr>`).join('')}</table></div>
      <div class="hint" style="margin-top:8px">Guests ${num(v.inputs.guests)} × ${inr(v.inputs.charge)} = ${inr(v.t.guests)}${ev.sponsorAllowed ? ' · Sponsor ' + inr(v.t.sponsor) : ''} · Attendees ${v.ctx.attendees}</div></div>
      <a class="btn alt" href="#/review" style="flex:none">Back to list</a>` });
    return;
  }
  const order = { submitted: 0, returned: 1, draft: 2, approved: 3 };
  const rows = S.EV.map((e) => ({ e, p: P[e.id] })).sort((a, b) => (order[a.p ? a.p.status : 'draft'] ?? 4) - (order[b.p ? b.p.status : 'draft'] ?? 4));
  frame({ title: 'Review', body: rows.map(({ e, p }) => `<a class="tile" href="#/review/${e.id}"><span>${esc(e.name)}<br><span class="hint">${p ? 'Projected ' + inr(p.net) : 'No projection yet'}${U[e.id] !== undefined ? ' · Budget ' + inr(U[e.id]) : ''}</span></span>${statPill(p && p.status)}</a>`).join('') });
}

// =====================================================================
// PRESIDENT
// =====================================================================
async function pHome() {
  frame({ title: 'Overview', body: '' }); loading();
  const [projs, pubs, cal] = await Promise.all([F.list('projections'), F.list('published'), F.list('calendarPub')]);
  const P = Object.fromEntries(projs.map((p) => [p.id, p])), U = Object.fromEntries(pubs.map((p) => [p.id, p.amount])), C = Object.fromEntries(cal.map((p) => [p.id, p.date]));
  frame({ title: 'Overview', body: `<div class="card"><b>All events</b><div class="scroll"><table class="tb"><tr><th>Event</th><th>Date</th><th>Budget</th><th>Projected</th><th>Status</th></tr>${S.EV.map((e) => `<tr><td>${esc(e.name)}</td><td>${C[e.id] ? esc(fmtDate(C[e.id])) : '-'}</td><td>${U[e.id] === undefined ? '-' : inr(U[e.id])}</td><td>${P[e.id] ? inr(P[e.id].net) : '-'}</td><td>${statPill(P[e.id] && P[e.id].status)}</td></tr>`).join('')}</table></div></div>${roleObjectives(RO() ? 'Immediate Past President' : 'President')}` });
}
function pEvents() {
  frame({ title: 'Events', body: `<div class="card hint">Open any event to see and edit it as its owner.</div>${S.EV.map((e) => `<button class="tile" data-act="viewdir" data-id="${e.id}" style="width:100%;font:inherit;text-align:left"><span>${esc(e.name)}</span><span>›</span></button>`).join('')}` });
}
function pViewAs() {
  frame({ title: 'View as', body: `<div class="card hint">See and use the app as another role. You keep full edit rights.</div>
  <button class="tile" data-act="viewrole" data-role="treasurer" style="width:100%;font:inherit;text-align:left"><span>Treasurer</span><span>›</span></button>
  <button class="tile" data-act="viewrole" data-role="secretary" style="width:100%;font:inherit;text-align:left"><span>Secretary</span><span>›</span></button>
  <button class="tile" data-act="viewrole" data-role="president_elect" style="width:100%;font:inherit;text-align:left"><span>President Elect</span><span>›</span></button>
  <button class="tile" data-act="viewrole" data-role="past_president" style="width:100%;font:inherit;text-align:left"><span>Immediate Past President</span><span>›</span></button>
  <div class="card"><b>A director</b>${S.EV.map((e) => `<button class="tile" data-act="viewdir" data-id="${e.id}" style="width:100%;font:inherit;text-align:left;margin-top:8px"><span>${esc(e.name)}</span><span>›</span></button>`).join('')}</div>` });
}
async function pPeople() {
  frame({ title: 'People and access', body: '' }); loading();
  const users = (await F.list('users')).sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || portfolioOf(a).localeCompare(portfolioOf(b)));
  S.users = users;
  const group = (role) => {
    const g = users.filter((u) => u.role === role); if (!g.length) return '';
    return `<div class="lbl" style="margin-top:6px">${esc(ROLE_LABEL[role])}${role === 'director' ? 's' : ''} (${g.length})</div>` + g.map((u) => `<button class="tile" data-act="pplEdit" data-id="${esc(u.id)}" style="width:100%;font:inherit;text-align:left;height:auto;padding:10px 14px"><span><b>${esc(portfolioOf(u))}</b><br><span>${esc(u.name || 'No name')}</span><br><span class="hint">${esc(u.id)}</span></span>${u.active === false ? pill('Inactive', 'red') : ''}</button>`).join('');
  };
  const known = ROLE_ORDER.map(group).join('');
  frame({ title: 'People and access', body: `<button class="btn" data-act="pplnew" style="flex:none">+ Add person</button><div class="hint">Only people on this list can sign in, with the Google email shown.</div>${known || '<div class="card hint">No one added yet.</div>'}` });
}
function roleChoices() {
  return [['Office-bearers', [['role:president', 'President'], ['role:past_president', 'Immediate Past President (read-only)'], ['role:president_elect', 'President Elect (Ashirwad Samaroh, MDR)'], ['role:secretary', 'Secretary (AGM)'], ['role:treasurer', 'Treasurer']]],
    ['Directors', S.EV.filter((e) => e.owner === 'director').map((e) => ['dir:' + e.id, e.name])]];
}
function personSheet(u) {
  const isNew = !u;
  u = u || { role: 'director', active: true, name: '' };
  const cur = u.role === 'director' ? (S.EVM[u.eventId] ? 'dir:' + u.eventId : '') : 'role:' + u.role;
  const opts = roleChoices().map(([g, items]) => `<optgroup label="${esc(g)}">${items.map(([v, n]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${esc(n)}</option>`).join('')}</optgroup>`).join('');
  document.body.insertAdjacentHTML('beforeend', `<div class="dim" data-act="sheetclose"></div><div class="sheet" role="dialog" aria-label="Person">
  <div class="row"><b style="font-size:18px">${isNew ? 'Add person' : 'Edit person'}</b><button class="lnk" data-act="sheetclose">Close</button></div>
  ${field('p-name', 'Name', u.name)}
  ${field('p-email', 'Google email', u.id || '', `type="email" ${isNew ? '' : 'disabled'}`)}
  <div class="field"><label class="lbl" for="p-role">Role / portfolio</label><select class="in" id="p-role"><option value="" ${cur ? '' : 'selected'} disabled>Choose…</option>${opts}</select>${!isNew && !cur ? `<div class="hint bad">The old portfolio "${esc(u.portfolio || '')}" no longer exists. Choose a new one.</div>` : ''}</div>
  <label class="chk" style="border:0"><input type="checkbox" id="p-active" ${u.active !== false ? 'checked' : ''}><span>Active (can sign in)</span></label>
  <button class="btn" data-act="pplsave" data-new="${isNew ? 1 : 0}" style="flex:none">Save</button>
  ${isNew ? '' : '<button class="btn red" data-act="ppldel" data-id="' + esc(u.id) + '" style="flex:none">Remove access</button>'}</div>`);
}

// =====================================================================
// IMMEDIATE PAST PRESIDENT (read-only)
// =====================================================================
function ppEvents() {
  frame({ title: 'Events', body: `<div class="card hint">Open an event to read its budget, projection, ideas and timeline, and to add your suggestions.</div>${S.EV.map((e) => `<button class="tile" data-act="ppopen" data-id="${e.id}" style="width:100%;font:inherit;text-align:left;height:auto;padding:10px 14px"><span><b>${esc(e.name)}</b>${e.sub ? `<br><span class="hint">${esc(e.sub)}</span>` : ''}</span><span>›</span></button>`).join('')}` });
}
async function ppMeetings() {
  const arg = location.hash.split('/')[2] || '';
  frame({ title: 'BOD meetings', body: '' }); loading();
  if (arg) {
    const m = await F.get('meetings/' + arg);
    frame({ title: m ? m.title : 'Meeting', body: m ? `<div class="card"><div class="lbl">${esc(fmtDate(m.date))}</div>${m.where ? `<div>${esc(m.where)}</div>` : ''}</div>${m.agenda ? `<div class="card"><b>Agenda</b><div style="white-space:pre-wrap;margin-top:6px">${esc(m.agenda)}</div></div>` : ''}<a class="btn alt" href="#/meetings" style="flex:none">Back</a>` : '<div class="card">Not found.</div>' });
    return;
  }
  const [rows0, mm] = await Promise.all([F.list('meetings'), F.list('memberMeets')]);
  const rows = rows0.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  frame({ title: 'BOD meetings', body: `${rows.map((m) => `<a class="tile" href="#/meetings/${m.id}"><span>${esc(m.title)}<br><span class="hint">${esc(fmtDate(m.date))}</span></span><span>›</span></a>`).join('') || '<div class="card hint">No meetings planned.</div>'}
  ${mm.length ? `<div class="card"><b>New member meets</b>${mm.sort((a, b) => (a.date || '').localeCompare(b.date || '')).map((m) => `<div class="row line"><span>${esc(m.title || 'New member meet')}<br><span class="hint">${esc(m.where || '')}</span></span><span class="pill blue">${esc(fmtDate(m.date))}</span></div>`).join('')}</div>` : ''}` });
}

// =====================================================================
// PRESIDENT ELECT: MDR (new member meets and waiting list)
// =====================================================================
const WL_STATUS = { waiting: ['Waiting', 'amber'], invited: ['Invited', 'blue'], joined: ['Joined', 'green'], dropped: ['Dropped', 'gray'] };
async function pMdr() {
  const sub = location.hash.split('/')[2] || 'waitlist';
  const seg = `<nav class="seg" aria-label="MDR sections"><a href="#/mdr/waitlist" class="${sub === 'waitlist' ? 'on' : ''}">Waiting list</a><a href="#/mdr/meets" class="${sub === 'meets' ? 'on' : ''}">New member meets</a></nav>`;
  frame({ title: 'MDR', sub: 'Membership', body: seg + '<div class="lbl">Loading…</div>' });
  const canWait = ['president_elect', 'president', 'past_president'].includes(S.eff.role);
  const ro = RO(), Row = (a, id) => (ro ? 'div' : 'button') + (ro ? '' : ` data-act="${a}" data-id="${id}"`);
  if (sub === 'meets') {
    const rows = (await F.list('memberMeets')).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    S.meets = rows;
    frame({ title: 'MDR', sub: 'Membership', body: `${seg}${ro ? '' : '<button class="btn" data-act="mmnew" style="flex:none">+ Schedule a new member meet</button>'}<div class="hint">Planned with the Secretary and the President. The Secretary can see these under Meetings.</div>
    ${rows.map((m) => `<${Row('mmedit', m.id)} class="tile" style="width:100%;font:inherit;text-align:left;height:auto;padding:10px 14px"><span><b>${esc(m.title || 'New member meet')}</b><br><span class="hint">${esc(fmtDate(m.date))}${m.where ? ' · ' + esc(m.where) : ''}</span></span>${ro ? '' : '<span>›</span>'}</${ro ? 'div' : 'button'}>`).join('') || '<div class="card hint">No meets scheduled.</div>'}` });
    return;
  }
  if (!canWait) { frame({ title: 'MDR', body: '<div class="card hint">The waiting list is not available for this role.</div>' }); return; }
  const rows = (await F.list('waitlist')).sort((a, b) => (a.added || '').localeCompare(b.added || ''));
  S.wait = rows;
  const open = rows.filter((r) => (r.status || 'waiting') === 'waiting').length;
  frame({ title: 'MDR', sub: 'Membership', body: `${seg}<div class="grid2"><div class="card"><div class="lbl">Waiting</div><div class="big">${open}</div></div><div class="card"><div class="lbl">Total on list</div><div class="big">${rows.length}</div></div></div>
  <div class="grid2">${ro ? '' : '<button class="btn" data-act="wlnew">+ Add to list</button>'}<button class="btn alt" data-act="wlcsv">Export (CSV)</button></div>
  <div class="hint">Saved in the chapter database. Only the President Elect, the President and the Immediate Past President (read-only) can open this list. Names and numbers are never put in the public site files.</div>
  ${rows.map((r, i) => { const [t, c] = WL_STATUS[r.status || 'waiting']; return `<${Row('wledit', r.id)} class="tile" style="width:100%;font:inherit;text-align:left;height:auto;padding:10px 14px"><span><b>${i + 1}. ${esc(r.name)}</b><br><span class="hint">${esc(r.mobile || '')}${r.reference ? ' · Ref: ' + esc(r.reference) : ''}</span></span>${pill(t, c)}</${ro ? 'div' : 'button'}>`; }).join('') || '<div class="card hint">The list is empty.</div>'}` });
}
function wlSheet(r) {
  const isNew = !r; r = r || { status: 'waiting' };
  document.body.insertAdjacentHTML('beforeend', `<div class="dim" data-act="sheetclose"></div><div class="sheet" role="dialog" aria-label="Waiting list entry">
  <div class="row"><b style="font-size:18px">${isNew ? 'Add to waiting list' : 'Edit entry'}</b><button class="lnk" data-act="sheetclose">Close</button></div>
  ${field('w-name', 'Name', r.name || '')}${field('w-mobile', 'Mobile number', r.mobile || '', 'type="tel" inputmode="tel"')}${field('w-ref', 'Reference (who referred)', r.reference || '')}
  <div class="field"><label class="lbl" for="w-status">Status</label><select class="in" id="w-status">${Object.entries(WL_STATUS).map(([k, [t]]) => `<option value="${k}" ${(r.status || 'waiting') === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
  ${area('w-note', 'Notes (optional)', r.note || '', 'style="min-height:70px"')}
  <button class="btn" data-act="wlsave" data-id="${r.id || ''}" style="flex:none">Save</button>
  ${isNew ? '' : `<button class="btn red" data-act="wldel" data-id="${r.id}" style="flex:none">Delete entry</button>`}</div>`);
}
function mmSheet(m) {
  const isNew = !m; m = m || {};
  document.body.insertAdjacentHTML('beforeend', `<div class="dim" data-act="sheetclose"></div><div class="sheet" role="dialog" aria-label="New member meet">
  <div class="row"><b style="font-size:18px">${isNew ? 'New member meet' : 'Edit meet'}</b><button class="lnk" data-act="sheetclose">Close</button></div>
  ${field('mm-t', 'Title', m.title || 'New member meet')}${field('mm-d', 'Date', m.date || '', 'type="date"')}${field('mm-w', 'Time and venue', m.where || '')}${area('mm-n', 'Notes', m.note || '', 'style="min-height:80px"')}
  <button class="btn" data-act="mmsave" data-id="${m.id || ''}" style="flex:none">Save</button>
  <button class="btn alt" data-act="mmshare" style="flex:none;background:#E3F6EA;border-color:#9ED7B2;color:#0F5C32">Share on WhatsApp</button>
  ${isNew ? '' : `<button class="btn red" data-act="mmdel" data-id="${m.id}" style="flex:none">Delete</button>`}</div>`);
}

// =====================================================================
// ROUTING AND SESSION
// =====================================================================
const PAGES = {
  past_president: { home: pHome, events: ppEvents, event: dEvent, meetings: ppMeetings, mom: momPage, mdr: pMdr },
  director: { home: dHome, event: dEvent, calendar: dCalendar, mom: momPage },
  president_elect: { home: dHome, event: dEvent, mdr: pMdr, calendar: dCalendar, mom: momPage },
  secretary: { home: sHome, event: dEvent, calendar: sCalendar, meetings: sMeetings, mom: momPage },
  treasurer: { home: tHome, year: tYear, budgets: tBudgets, review: tReview },
  president: { home: pHome, events: pEvents, people: pPeople, viewas: pViewAs },
};
async function route() {
  if (!S.me) return;
  const page = location.hash.split('/')[1] || 'home';
  const fn = PAGES[S.eff.role][page] || PAGES[S.eff.role].home;
  PJ = null;
  document.querySelectorAll('#pjbar').forEach((n) => n.remove());
  try { await fn(); } catch (e) { console.error(e); toast('Something went wrong: ' + (e.code || e.message), true); }
}
window.addEventListener('hashchange', route);

function viewLogin(msg) {
  $app.innerHTML = `<div class="center"><div><div class="lbl" style="letter-spacing:.08em;text-transform:uppercase">MPF Uptown · Pune</div><h1>Chapter planner ${S.CFG ? S.CFG.year : ''}</h1><p class="hint" style="font-size:15px">Budgets, event plans, calendar and meeting minutes for the Board of Directors.</p></div>
  <button class="btn" data-act="signin" style="background:#fff;color:#16213A;border:1.5px solid #C5CDDB;flex:none"><b style="color:#4285F4;margin-right:10px;font-size:18px">G</b> Sign in with Google</button>
  ${msg ? `<div class="card" style="background:#FBDFDF;border-color:#F0B8B8"><b class="bad">${esc(msg.title)}</b><div style="margin-top:4px">${esc(msg.text)}</div>${msg.out ? '<button class="btn alt" data-act="signout" style="margin-top:10px;flex:none">Use another account</button>' : ''}</div>` : ''}
  <div class="hint">Only the President can add or change people and their access.</div></div>`;
}

async function boot(user) {
  S.user = user;
  $app.innerHTML = '<div class="center"><div class="lbl">Signing in…</div></div>';
  let me = null;
  try { me = await F.get('users/' + user.email.toLowerCase()); } catch (e) { console.error(e); }
  if (!me || me.active === false) { viewLogin({ title: 'Access not set up', text: `${user.email} is not on the director list. Ask the President to add this email, then sign in again.`, out: true }); return; }
  me.id = user.email.toLowerCase();
  S.me = me; S.eff = { role: me.role, eventId: me.role === 'director' ? (me.eventId || eventIdFor(me.portfolio)) : ownedEvent(me.role) };
  try { S.settings = { ...S.CFG.defaults, ...((await F.get('settings/year')) || {}) }; } catch (e) { S.settings = { ...S.CFG.defaults }; }
  if (!location.hash) location.hash = '#/home';
  route();
}
const eventIdFor = (portfolio) => (S.EV.find((e) => e.name === portfolio) || {}).id || '';

// =====================================================================
// EVENT HANDLERS
// =====================================================================
const ACT = {
  signin: async () => { try { await F.login(); } catch (e) { if (e.code !== 'auth/popup-closed-by-user') toast('Sign-in failed: ' + e.code, true); } },
  signout: async () => { S.me = null; S.eff = null; location.hash = ''; await F.logout(); },
  exitview: () => { S.eff = { role: 'president', eventId: '' }; location.hash = '#/home'; route(); },
  viewrole: (el) => { S.eff = { role: el.dataset.role, eventId: ownedEvent(el.dataset.role) }; location.hash = '#/home'; route(); },
  viewdir: (el) => { S.eff = { role: 'director', eventId: el.dataset.id }; location.hash = '#/event/projection'; route(); },

  // projection
  addline: () => { PJ.lines.push({ cat: 'Other', item: 'New item', basis: 'fixed', q: { m: 'fixed', n: 1 }, rate: 0, past: '', tip: '' }); renderProjection(); const t = prompt('Name of the new expense line', 'New item'); if (t) { PJ.lines[PJ.lines.length - 1].item = t; renderProjection(); } },
  delline: (el) => { PJ.lines.splice(+el.dataset.i, 1); renderProjection(); },
  pjdiscard: async () => {
    if (!confirm(PJ.exists ? 'Discard this draft projection? It will be deleted and you will start again from the template.' : 'Clear your changes and start again from the template?')) return;
    if (PJ.exists) await F.del('projections/' + PJ.ev.id);
    toast('Draft discarded'); await subProjection(PJ.ev);
  },
  pjsave: async () => { await saveProjection('draft'); toast('Draft saved'); renderProjection(); },
  pjsubmit: async () => {
    if (!PJ.t || PJ.budget === null) { toast('Your budget is not published yet. Save as draft for now.', true); return; }
    if (PJ.t.state === 'cap' && !confirm('This is more than 10% over budget and needs AGM sanction. Submit anyway?')) return;
    if (PJ.t.state === 'over' && !confirm('This is over budget and needs BOD approval. Submit anyway?')) return;
    await saveProjection('submitted'); toast('Submitted to the Treasurer'); location.hash = '#/home';
  },
  addidea: () => { syncIdeas(); const id = uid(); ID.extra.push({ id, title: '', desc: '', cost: '', short: false }); renderIdeas(); const el = document.getElementById('xt-' + id); if (el) el.focus(); },
  delidea: (el) => { syncIdeas(); ID.extra = ID.extra.filter((x) => x.id !== el.dataset.id); if (ID.chosen === 'x' + el.dataset.id) ID.chosen = ''; renderIdeas(); },
  saveideas: async () => {
    syncIdeas();
    const extra = ID.extra.filter((x) => x.title.trim()).map((x) => ({ id: x.id, title: x.title.trim(), desc: x.desc.trim(), cost: x.cost.trim(), short: !!x.short }));
    const chosenKey = ID.chosen.startsWith('x') && !extra.some((x) => 'x' + x.id === ID.chosen) ? '' : ID.chosen;
    await F.put('plans/' + ID.ev.id, { objKeep: ID.keep, shortlist: ID.short, extra, chosenKey, custom: [], theme: ID.theme, venue: ID.venue });
    ID.extra = extra; ID.chosen = chosenKey; renderIdeas(); toast('Saved');
  },
  propose: async () => { const d = val('prop'); if (!d) { toast('Pick a date first', true); return; } await F.put('calendar/' + S.eff.eventId, { proposedDate: d }); toast('Sent to the Secretary'); },

  // secretary
  calunpub: async (el) => { if (!confirm('Unpublish this date? Directors will stop seeing it.')) return; await F.del('calendarPub/' + el.dataset.id); toast('Unpublished'); sCalendar(); },
  calunpuball: async () => {
    if (!confirm('Unpublish the whole calendar? Directors will see no dates until you publish again. Your confirmed dates stay saved.')) return;
    const pubs = await F.list('calendarPub'); for (const p of pubs) await F.del('calendarPub/' + p.id);
    toast('Calendar unpublished'); sCalendar();
  },
  meetshare: () => {
    const t = val('m-title') || 'BOD meeting', d = val('m-date'), w = val('m-where'), a = val('m-agenda').trim();
    const msg = `*${t}*\n${d ? 'Date: ' + fmtDate(d) + '\n' : ''}${w ? 'Time and venue: ' + w + '\n' : ''}${a ? '\nAgenda:\n' + a + '\n' : ''}\n- Secretary, MPF Uptown`;
    window.open('https://wa.me/?text=' + encodeURIComponent(msg), '_blank', 'noopener');
  },
  mompdf: () => { const m = { ...MM.m, ...readMom() }; printDoc(momPrintHtml(m), 'MOM_' + safeName(m.title) + '_' + (m.date || stamp())); },
  momdl: () => { const m = { ...MM.m, ...readMom() }; momDownload(m); },
  momdlread: () => momDownload(CURMOM),
  momdel: async () => {
    if (!confirm('Delete this MOM permanently?' + (MM.m.status === 'published' ? ' It is published, so directors will lose access to it.' : ''))) return;
    await F.del('mom/' + MM.m.id); toast('MOM deleted'); location.hash = '#/mom';
  },
  mompdfread: () => { printDoc(momPrintHtml(CURMOM), 'MOM_' + safeName(CURMOM.title) + '_' + (CURMOM.date || stamp())); },
  calsave: async () => { await saveCal(false); },
  calpub: async () => { await saveCal(true); },
  meetsave: async (el) => { await F.put('meetings/' + el.dataset.id, { title: val('m-title'), date: val('m-date'), where: val('m-where'), agenda: val('m-agenda') }); toast('Saved. Tap Share on WhatsApp to tell the BOD.'); const tg = '#/meetings/' + el.dataset.id; if (location.hash === tg) route(); else location.hash = tg; },
  meetdel: async (el) => { if (confirm('Delete this meeting?')) { await F.del('meetings/' + el.dataset.id); location.hash = '#/meetings'; } },
  meetmom: async (el) => { const id = uid(); await F.put('mom/' + id, { title: 'MOM: ' + val('m-title'), date: val('m-date'), agenda: val('m-agenda'), decisions: '', attendees: '', actions: [], status: 'draft' }); location.hash = '#/mom/' + id; },
  momaddact: () => { Object.assign(MM, { m: { ...MM.m, ...readMom() } }); MM.actions.push({ text: '', owner: 'all', due: '' }); renderMomEditor(); },
  momdelact: (el) => { Object.assign(MM, { m: { ...MM.m, ...readMom() } }); MM.actions.splice(+el.dataset.i, 1); renderMomEditor(); },
  momsave: async () => { await F.put('mom/' + MM.m.id, { ...readMom(), status: MM.m.status === 'published' ? 'published' : 'draft' }); toast('Saved'); location.hash = '#/mom'; },
  mompub: async () => { await F.put('mom/' + MM.m.id, { ...readMom(), status: 'published', publishedAt: new Date().toISOString() }); toast('Published to all directors'); location.hash = '#/mom'; },
  momunpub: async () => { await F.put('mom/' + MM.m.id, { ...readMom(), status: 'draft' }); toast('Unpublished'); location.hash = '#/mom'; },

  // treasurer
  bprint: () => {
    const rows = budgetRows(), rec = receipts(S.settings), tot = rows.reduce((x, r) => x + r.final, 0), min = rec * num(S.settings.reservePct) / 100;
    const html = `<div class="pd"><div class="pdh">MPF Uptown · FY ${esc(S.CFG.year)}</div><h1>Event budgets</h1>
    <p>Members ${esc(S.settings.members)} × ₹${esc(S.settings.sharePerMember)} + interest ₹${esc(S.settings.interest)} = receipts <b>${inr(rec)}</b>. Allocated <b>${inr(tot)}</b>. Unallocated <b>${inr(rec - tot)}</b> (minimum reserve ${inr(min)}).</p>
    <table><tr><th>Event</th><th>Basis</th><th>Default ₹</th><th>Override %</th><th>Final budget ₹</th><th>Reason for override</th><th>Status</th></tr>
    ${rows.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.basis)}</td><td class="r">${inr(r.def)}</td><td class="r">${r.ov === '' ? '' : esc(r.ov) + '%'}</td><td class="r"><b>${inr(r.final)}</b></td><td>${esc(r.reason)}</td><td>${esc(r.pub)}</td></tr>`).join('')}
    <tr><td colspan="4"><b>Total allocated</b></td><td class="r"><b>${inr(tot)}</b></td><td colspan="2"></td></tr></table>
    <div class="pdf">Printed on ${esc(fmtDate(stamp()))} from the planner screen, including any unsaved changes.</div></div>`;
    printDoc(html, 'Event_budgets_FY' + safeName(S.CFG.year) + '_' + stamp());
  },
  bcsv: () => {
    const rows = budgetRows(), rec = receipts(S.settings);
    const lines = [['Event', 'Basis', 'Default budget', 'Override %', 'Final budget', 'Reason for override', 'Status'], ...rows.map((r) => [r.name, r.basis, r.def, r.ov, r.final, r.reason, r.pub]), [], ['Receipts', '', '', '', rec], ['Total allocated', '', '', '', rows.reduce((x, r) => x + r.final, 0)]];
    download('Event_budgets_FY' + safeName(S.CFG.year) + '_' + stamp() + '.csv', '\ufeff' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
    toast('Downloaded');
  },
  yearsave: async () => {
    const s = { members: num(val('y-members')), sharePerMember: num(val('y-share')), interest: num(val('y-int')), reservePct: num(val('y-res')), commonPerMember: num(val('y-cpm')) };
    await F.put('settings/year', s); S.settings = { ...S.settings, ...s }; toast('Year plan saved');
  },
  bsave: async () => { if (await saveBudgets(false)) toast('Budgets saved'); },
  bpub: async () => { if (!confirm('Publish these budgets so each director can see their amount?')) return; if (await saveBudgets(true)) toast('Budgets published'); },
  rvapprove: async (el) => { await F.put('projections/' + el.dataset.id, { status: 'approved', comment: '' }); toast('Approved'); location.hash = '#/review'; },
  rvreturn: async (el) => { const c = prompt('Comment for the director (what to fix)?'); if (c === null) return; await F.put('projections/' + el.dataset.id, { status: 'returned', comment: c }); toast('Returned to the director'); location.hash = '#/review'; },

  ppopen: (el) => { S.eff.eventId = el.dataset.id; location.hash = '#/event/bylaws'; },
  sgadd: async (el) => {
    const text = val('sg-text').trim(); if (!text) { toast('Write your suggestion first', true); return; }
    await F.put('suggestions/' + uid(), { eventId: el.dataset.id, text, role: S.me.role, created: new Date().toISOString() });
    toast('Suggestion added'); await subSuggest(S.EVM[el.dataset.id]);
  },
  sgdel: async (el) => { if (!confirm('Delete this suggestion?')) return; await F.del('suggestions/' + el.dataset.id); toast('Deleted'); await subSuggest(S.EVM[el.dataset.ev]); },

  // MDR
  wlnew: () => wlSheet(null),
  wledit: (el) => wlSheet(S.wait.find((r) => r.id === el.dataset.id)),
  wlsave: async (el) => {
    const name = val('w-name').trim(); if (!name) { toast('Enter a name', true); return; }
    const id = el.dataset.id || uid(); const old = (S.wait || []).find((r) => r.id === id);
    await F.put('waitlist/' + id, { name, mobile: val('w-mobile').trim(), reference: val('w-ref').trim(), status: val('w-status'), note: val('w-note').trim(), added: old ? old.added : new Date().toISOString().slice(0, 10) });
    ACT.sheetclose(); toast('Saved'); pMdr();
  },
  wldel: async (el) => { if (!confirm('Delete this entry?')) return; await F.del('waitlist/' + el.dataset.id); ACT.sheetclose(); toast('Deleted'); pMdr(); },
  wlcsv: () => {
    const lines = [['No', 'Name', 'Mobile', 'Reference', 'Status', 'Added', 'Notes'], ...S.wait.map((r, i) => [i + 1, r.name, r.mobile, r.reference, (WL_STATUS[r.status || 'waiting'] || [''])[0], r.added, r.note])];
    download('Membership_waiting_list_' + stamp() + '.csv', '\ufeff' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n'), 'text/csv;charset=utf-8'); toast('Downloaded');
  },
  mmnew: () => mmSheet(null),
  mmedit: (el) => mmSheet(S.meets.find((m) => m.id === el.dataset.id)),
  mmsave: async (el) => { const id = el.dataset.id || uid(); await F.put('memberMeets/' + id, { title: val('mm-t'), date: val('mm-d'), where: val('mm-w'), note: val('mm-n') }); ACT.sheetclose(); toast('Saved. You can share it on WhatsApp from the meet.'); pMdr(); },
  mmdel: async (el) => { if (!confirm('Delete this meet?')) return; await F.del('memberMeets/' + el.dataset.id); ACT.sheetclose(); toast('Deleted'); pMdr(); },
  mmshare: () => {
    const t = val('mm-t') || 'New member meet', d = val('mm-d'), w = val('mm-w'), n = val('mm-n').trim();
    const msg = `*${t}*\n${d ? 'Date: ' + fmtDate(d) + '\n' : ''}${w ? 'Time and venue: ' + w + '\n' : ''}${n ? '\n' + n + '\n' : ''}\n- President Elect, MPF Uptown`;
    window.open('https://wa.me/?text=' + encodeURIComponent(msg), '_blank', 'noopener');
  },

  // president
  pplnew: () => personSheet(null),
  pplEdit: (el) => personSheet(S.users.find((u) => u.id === el.dataset.id)),
  sheetclose: () => document.querySelectorAll('.dim,.sheet').forEach((n) => n.remove()),
  pplsave: async (el) => {
    const isNew = el.dataset.new === '1';
    const email = (isNew ? val('p-email') : S.users.find((u) => u.id === document.getElementById('p-email').value).id).trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast('Enter a valid Google email', true); return; }
    const pick = val('p-role'); if (!pick) { toast('Choose a role / portfolio', true); return; }
    const [kind, key] = pick.split(':');
    const role = kind === 'dir' ? 'director' : key;
    const eventId = kind === 'dir' ? key : ownedEvent(role);
    const portfolio = kind === 'dir' ? S.EVM[key].name : ROLE_LABEL[role];
    const active = document.getElementById('p-active').checked;
    if (email === S.me.id && (role !== 'president' || !active)) { toast('You cannot remove your own President access', true); return; }
    await F.put('users/' + email, { email, name: val('p-name').trim(), role, portfolio, eventId, active });
    ACT.sheetclose(); toast('Saved'); pPeople();
  },
  ppldel: async (el) => {
    if (el.dataset.id === S.me.id) { toast('You cannot remove yourself', true); return; }
    if (!confirm('Remove this person? They will no longer be able to sign in.')) return;
    await F.del('users/' + el.dataset.id); ACT.sheetclose(); toast('Removed'); pPeople();
  },
};
async function saveCal(publish) {
  const items = [], pubs = [], dels = [];
  document.querySelectorAll('.cd').forEach((i) => {
    const id = i.dataset.id; items.push(['calendar/' + id, { confirmedDate: i.value || null }]);
    if (publish) { if (i.value) pubs.push(['calendarPub/' + id, { date: i.value, name: S.EVM[id].name }]); else dels.push('calendarPub/' + id); }
  });
  await F.putMany([...items, ...pubs]);
  for (const p of dels) { try { await F.del(p); } catch (e) { /* nothing to delete */ } }
  toast(publish ? 'Calendar published' : 'Dates saved');
  sCalendar();
}

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || !ACT[el.dataset.act]) return;
  if (el.tagName === 'BUTTON' || el.classList.contains('btn')) el.disabled = true;
  try { await ACT[el.dataset.act](el, e); } catch (err) { console.error(err); toast(err.code === 'permission-denied' ? 'You do not have permission for that' : 'Failed: ' + (err.code || err.message), true); }
  if (el.isConnected) el.disabled = false;
});
document.addEventListener('input', (e) => {
  const el = e.target.closest('[data-in]'); if (!el) return;
  const d = el.dataset;
  if (d.in === 'pin') { PJ.inputs[d.k] = el.value; recalc(); }
  else if (d.in === 'pshare') { PJ.inputs.share = num(el.value) / 100; recalc(); }
  else if (d.in === 'ln') { const l = PJ.lines[+d.i]; if (d.k === 'q') l.q = { m: 'fixed', n: num(el.value) }; else l.rate = num(el.value); recalc(); }
  else if (d.in === 'act') { MM.actions[+d.i][d.k] = el.value; }
  else if (d.in === 'bov') { TB.B[d.id].overridePct = el.value; brecalc(); }
  else if (d.in === 'brs') { TB.B[d.id].reason = el.value; }
  else if (d.in === 'yin') { const t = { members: num(val('y-members')), sharePerMember: num(val('y-share')), interest: num(val('y-int')) }; document.getElementById('y-rec').textContent = inr(receipts(t)); }
});
document.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.classList.contains('tk')) {
    try { await F.put('plans/' + S.eff.eventId, { tasksDone: { [el.dataset.i]: el.checked } }); } catch (err) { toast('Could not save', true); el.checked = !el.checked; }
  }
});

// =====================================================================
(async function start() {
  try {
    const j = (p) => fetch(p).then((r) => r.json());
    [S.EV, S.CFG, S.RATES] = await Promise.all([j('data/events.json'), j('data/config.json'), j('data/rates.json')]);
    S.EVM = Object.fromEntries(S.EV.map((e) => [e.id, e]));
  } catch (e) { $app.innerHTML = '<div class="center"><div class="card">Could not load the planner data. Check your connection and refresh.</div></div>'; return; }
  F.onUser((u) => { if (u) boot(u); else { S.me = null; viewLogin(); } });
})();
