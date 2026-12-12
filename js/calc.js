// Pure calculation helpers (no browser or Firebase code). Same rules as the planning workbook.

export const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
export const num = (v, d = 0) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };

export function receipts(s) {
  return num(s.members) * num(s.sharePerMember) + num(s.interest);
}

// Budget for one event. override = percent typed by the Treasurer (null/'' = use default)
export function allocation(ev, s, override) {
  const r = receipts(s);
  if (override !== null && override !== undefined && override !== '') return Math.round(r * num(override) / 100);
  if (ev.rule && ev.rule.perMember) return Math.round(num(s.members) * num(s.commonPerMember));
  return Math.round(r * ev.sop / 100);
}

export function defaultAllocation(ev, s) { return allocation(ev, s, null); }

// Context used to turn quantity rules into numbers
export function ctxFor(ev, s, inputs) {
  const members = num(s.members);
  const regs = Math.round(members * (ev.regsPerMember || 1));
  const attDefault = Math.round(regs * (ev.showUp || 0.8));
  const attendees = inputs && inputs.attendees !== undefined && inputs.attendees !== null && inputs.attendees !== '' ? num(inputs.attendees) : attDefault;
  return { members, regs, attendees, attDefault, cpm: num(s.commonPerMember) };
}

export function qtyOf(line, ctx) {
  const q = line.q;
  if (!q) return 0;
  if (q.m === 'fixed') return num(q.n);
  const base = q.m === 'att' ? ctx.attendees : q.m === 'regs' ? ctx.regs : ctx.members;
  const v = base * (q.k === undefined ? 1 : q.k);
  return q.r === 'ceil' ? Math.ceil(v) : q.r === 'round' ? Math.round(v) : v;
}

export function rateOf(line, ctx) { return line.rate === 'cpm' ? ctx.cpm : num(line.rate); }

export function totals(ev, lines, inputs, ctx, budget) {
  let gross = 0;
  for (const l of lines) gross += qtyOf(l, ctx) * rateOf(l, ctx);
  const guests = num(inputs.guests) * num(inputs.charge);
  const sponsor = ev.sponsorAllowed ? num(inputs.sponsor) : 0;
  const net = gross - guests - sponsor;
  const share = inputs.share === undefined || inputs.share === '' ? ev.share : num(inputs.share);
  const netUptown = net * share;
  const headroom = budget - netUptown;
  const cap = budget * 1.1;
  let state = 'ok', msg = 'Within budget';
  if (budget === null || budget === undefined) { state = 'none'; msg = 'Budget not published yet'; }
  else if (budget === 0) { if (netUptown > 0) { state = 'cap'; msg = 'No budget allocated. Needs funding approval'; } else { msg = 'Self-funded'; } }
  else if (netUptown > cap) { state = 'cap'; msg = 'More than 10% over budget. Needs AGM sanction'; }
  else if (netUptown > budget) { state = 'over'; msg = 'Over budget. Needs BOD approval'; }
  return { gross, guests, sponsor, net, netUptown, headroom, cap, state, msg, perHead: ctx.attendees ? netUptown / ctx.attendees : 0 };
}

export function addDays(iso, days) {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

export function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function templateLines(ev) {
  return ev.lines.map((l) => ({ cat: l.cat, item: l.item, basis: l.basis, q: l.q, rate: l.rate, past: l.past || '', tip: l.tip || '' }));
}
