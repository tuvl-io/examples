const KEY = 'invoices.token';
const SAMPLES = [
  ['Paper order (USD)', `Vendor: Northwind Paper Co.
Invoice #NW-2041
Date: 2026-03-14
Bill to: Sample Trading Ltd

40 x A4 ream           160.00
12 x Envelope box       96.50

Subtotal: 256.50 USD
Tax: 20.52 USD
Total: 277.02 USD
Tax ID: US-00-0000041`],
  ['Freight (EUR)', `Vendor: Blue Harbour Logistics
Invoice #BHL-5530
Date: 2026-04-02

Container haulage, Rotterdam to Utrecht   1,180.00
Waiting time, 2 hours                        90.00

Subtotal: 1270.00 EUR
Tax: 266.70 EUR
Total: 1536.70 EUR
Tax ID: NL-000000000B00`],
  ['Total does not add up (GBP)', `Vendor: Cedar and Pine Studio
Invoice #CPS-0093
Date: 2026-05-21

Design retainer, May    900.00

Subtotal: 900.00 GBP
Tax: 180.00 GBP
Total: 1180.00 GBP
Tax ID: GB-000000093`],
];
const FIELDS = [['vendor_name', 'Vendor'], ['invoice_number', 'Invoice number'], ['invoice_date', 'Date'], ['currency', 'Currency']];
const AMOUNTS = [['subtotal', 'Subtotal'], ['tax', 'Tax'], ['total', 'Total']];

const $ = (id) => document.getElementById(id);
let token = sessionStorage.getItem(KEY);

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}

// The digits as the server sent them, only grouped and padded: no arithmetic on money in the browser.
function money(value) {
  if (value === null || value === undefined) return '–';
  const parts = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(value));
  if (!parts) return String(value);
  return parts[1] + parts[2].replace(/\B(?=(\d{3})+$)/g, ',') + '.' + (parts[3] || '').padEnd(2, '0');
}

async function call(method, path, { json, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (json) headers['Content-Type'] = 'application/json';
  try {
    const res = await fetch(path, { method, headers, body: json ? JSON.stringify(json) : form && new URLSearchParams(form) });
    let data = null;
    try { data = await res.json(); } catch { /* no body */ }
    if (res.status === 401 && token) signOut('Your session ended. Sign in again.');
    return { status: res.status, data, runId: res.headers.get('x-tuvl-run-id') };
  } catch {
    return { status: 0, data: null };
  }
}

const unreachable = (status) => (status === 0 ? 'The server could not be reached. Check your connection and try again.' : `The server answered with an error (${status}). Try again.`);

function show(view, message) {
  $('signin').classList.toggle('hide', view !== 'signin');
  $('app').classList.toggle('hide', view !== 'app');
  $('out').classList.toggle('hide', view !== 'app');
  $('who').textContent = view === 'app' ? 'Demo data only' : '';
  $('signin-error').textContent = message || '';
  $('signin-error').classList.toggle('hide', !message);
  if (view === 'app') loadStored();
}

function signOut(message) {
  token = null;
  sessionStorage.removeItem(KEY);
  $('text').value = '';
  $('status').replaceChildren();
  $('result').replaceChildren(el('div', { className: 'empty' }, 'Nothing extracted yet.'));
  show('signin', message);
}

$('signin-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const f = new FormData(event.target);
  const r = await call('POST', '/auth/token', { form: { username: f.get('email'), password: f.get('password') } });
  if (r.status === 200) {
    token = r.data.access_token;
    sessionStorage.setItem(KEY, token);
    show('app');
  } else if (r.status === 401 || r.status === 400) show('signin', 'That email and password do not match.');
  else if (r.status === 429) show('signin', 'Too many wrong passwords. Wait a few minutes, then try again.');
  else show('signin', unreachable(r.status));
});

// What the run recorded: the fields the model returned, the check's reasons and which step failed.
async function record(runId) {
  const r = await call('GET', `/api/runs/${runId}/export`);
  if (r.status !== 200) return null;
  const fields = Object.assign({}, ...r.data.checkpoints.map((c) => c.context));
  const failed = r.data.events.find((e) => e.type === 'agent_completed' && e.agent_id === 'extract' && e.payload.signal !== 'default');
  return { fields, end: r.data.run.end_name, modelFailed: Boolean(failed) };
}

function table(fields) {
  const rows = FIELDS.map(([k, label]) => el('tr', {}, el('th', { scope: 'row' }, label), el('td', {}, String(fields[k] ?? '–'))));
  for (const [k, label] of AMOUNTS) {
    rows.push(el('tr', { className: k === 'total' ? 'total' : '' }, el('th', { scope: 'row' }, label),
      el('td', { className: 'num amount' }, `${money(fields[k])} ${fields.currency ?? ''}`)));
  }
  return el('table', {}, el('tbody', {}, ...rows));
}

function chip(end) {
  const [tone, label] = { default: ['ok', 'Verified and stored'], rejected: ['bad', 'Stored as rejected'] }[end] || ['warn', 'Not stored'];
  return el('span', { className: `chip ${tone}` }, label);
}

function result(end, ...nodes) {
  $('status').replaceChildren(end ? chip(end) : '');
  $('result').replaceChildren(...nodes.filter(Boolean));
}

const callout = (tone, text) => el('div', { className: `callout ${tone}` }, text);
const reasons = (fields) => (fields.verification?.reasons || []).join('. ').replaceAll('_', ' ');

function showRecord(rec) {
  result(rec.end, table(rec.fields),
    rec.end === 'rejected' ? callout('bad', `The amounts do not add up. ${reasons(rec.fields)}`) : null);
}

// A run that outlives the request answers 202; follow it to its end.
async function finished(r) {
  if (r.status !== 202) return r;
  for (let i = 0; i < 90; i++) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const run = await call('GET', `/api/runs/${r.data.run_id}`);
    if (run.status !== 200) return { status: run.status, data: null };
    if (run.data.output) return { status: run.data.output.status, data: run.data.output.body, runId: run.data.run_id };
    if (['failed', 'cancelled'].includes(run.data.status)) break;
  }
  return { status: 504, data: null };
}

async function extract(text) {
  const r = await finished(await call('POST', '/api/invoices/extract', { json: { raw_text: text } }));
  if (r.status === 200) {
    const rec = r.runId && await record(r.runId);
    if (rec) showRecord(rec);
    else result(r.data.status === 'rejected' ? 'rejected' : 'default', table(r.data));
    loadStored();
  } else if (r.status === 409) {
    result('duplicate', callout('warn', 'An invoice with this number is already stored. Change the invoice number in the text to store another one.'));
  } else if (r.status === 422) {
    const rec = r.runId && await record(r.runId);
    if (rec?.modelFailed) {
      result('failed', callout('bad', 'The model that reads invoices could not be reached, or did not give a usable answer. Nothing was stored. Try again later.'));
    } else {
      result('failed', callout('bad', `This does not read as a complete invoice. Nothing was stored. ${rec ? reasons(rec.fields) : ''}`));
    }
  } else if (r.status === 413) {
    result('failed', callout('bad', 'The text is too long.'));
  } else if (r.status !== 401) {
    result('failed', callout('bad', unreachable(r.status)));
  }
}

$('extract-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const text = $('text').value.trim();
  if (!text) { result(null, callout('warn', 'Paste some invoice text or pick a sample first.')); return; }
  $('go').disabled = true;
  $('busy').textContent = 'Reading the invoice…';
  result(null, el('div', { className: 'empty' }, 'Reading the invoice…'));
  await extract(text);
  $('go').disabled = false;
  $('busy').textContent = '';
});

let loading = 0;
async function loadStored() {
  const mine = ++loading;
  const box = $('stored');
  const r = await call('GET', '/api/runs?workflow=extract_invoice&limit=50');
  if (r.status !== 200) { if (r.status !== 401) box.replaceChildren(callout('bad', unreachable(r.status))); return; }
  const stored = r.data.filter((run) => ['default', 'rejected'].includes(run.end)).slice(0, 20);
  const records = [];
  for (let i = 0; i < stored.length; i += 4) records.push(...await Promise.all(stored.slice(i, i + 4).map((run) => record(run.run_id))));
  if (mine !== loading) return;
  const rows = records.filter(Boolean).map((rec) => {
    const open = el('button', { className: 'btn sm', type: 'button', onclick: () => { showRecord(rec); $('status').scrollIntoView({ block: 'center' }); } }, rec.fields.invoice_number);
    return el('tr', {}, el('td', {}, open), el('td', {}, rec.fields.vendor_name), el('td', {}, rec.fields.invoice_date ?? '–'),
      el('td', { className: 'num amount' }, `${money(rec.fields.total)} ${rec.fields.currency}`), el('td', {}, chip(rec.end)));
  });
  if (!rows.length) { box.replaceChildren(el('div', { className: 'empty' }, 'No stored invoices yet.')); return; }
  box.replaceChildren(el('div', { className: 'table-wrap' }, el('table', {},
    el('thead', {}, el('tr', {}, el('th', {}, 'Number'), el('th', {}, 'Vendor'), el('th', {}, 'Date'), el('th', { className: 'num' }, 'Total'), el('th', {}, 'Status'))),
    el('tbody', {}, ...rows))));
}

for (const [label, text] of SAMPLES) {
  $('samples').append(el('button', { className: 'btn sm', type: 'button', onclick: () => { $('text').value = text; $('text').focus(); } }, label));
}
$('reload').addEventListener('click', loadStored);
$('out').addEventListener('click', () => signOut());
$('theme').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('tuvl.theme', next); } catch { /* private mode */ }
});
if (token) show('app'); else show('signin');
