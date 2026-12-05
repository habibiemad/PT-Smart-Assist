'use strict';
/* ---------- state ---------- */
const KEY = 'researchbuddy_v1';
const blankRD = () => ({ topic: '', dept: '', author: '', q: '', searchResults: [], ethics: '', tasks: {}, chapters: {} });
const blank = () => ({ step: 0, track: '', p: {}, lib: [], sections: {}, f: {}, chk: {}, out: {}, tables: [], slides: null, sugs: [], lastRes: [], rd: blankRD() });
let S = blank();
try { const r = localStorage.getItem(KEY); if (r) S = Object.assign(blank(), JSON.parse(r)); } catch (e) { /* storage blocked */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ignore */ } };
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600); }

/* ---------- AI ---------- */
const SYS = 'คุณเป็นอาจารย์ที่ปรึกษางานวิจัยทางการแพทย์และสาธารณสุขในประเทศไทย อธิบายภาษาไทยง่ายๆ สำหรับบุคลากรโรงพยาบาลที่ไม่มีพื้นฐานวิจัย ห้ามแต่งเอกสารอ้างอิงเอง ให้อ้างเฉพาะรายการที่ผู้ใช้ให้มาเท่านั้น และบอกเมื่อข้อมูลไม่พอ';
const AIKEY = 'researchbuddy_ai';
const getCfg = () => { try { const c = JSON.parse(localStorage.getItem(AIKEY)); return c && c.key && c.base && c.model ? c : null; } catch (e) { return null; } };
function parseJSONLoose(t) {
  const s = String(t).replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/g, '').trim();
  try { return JSON.parse(s); } catch (e) {
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a >= 0 && b > a) return JSON.parse(s.slice(a, b + 1));
    throw new Error('AI ตอบกลับในรูปแบบที่อ่านไม่ได้ ลองกดอีกครั้ง');
  }
}
async function ownAI(cfg, prompt, json) {
  const sys = json ? SYS + ' ตอบเป็น JSON ล้วนเท่านั้น ไม่มีข้อความอื่น' : SYS;
  let r;
  try {
    r = await fetch(cfg.base.replace(/\/+$/, '') + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.key },
      body: JSON.stringify({ model: cfg.model, messages: [{ role: 'system', content: sys }, { role: 'user', content: prompt }] })
    });
  } catch (e) { throw new Error('เชื่อมต่อผู้ให้บริการ AI ไม่ได้ ตรวจ Base URL และอินเทอร์เน็ต (หรือผู้ให้บริการไม่รองรับการเรียกจากเบราว์เซอร์)'); }
  if (!r.ok) {
    let detail = '';
    try { const t = await r.text(); detail = t.replace(/\s+/g, ' ').slice(0, 200); } catch (e) { /* ignore */ }
    if (r.status === 401 || r.status === 403) throw new Error('API Key ไม่ถูกต้องหรือไม่มีสิทธิ์ใช้โมเดลนี้ ' + detail);
    if (r.status === 404) throw new Error('ไม่พบโมเดลหรือ URL (HTTP 404): ตรวจชื่อโมเดลและ Base URL (ปกติลงท้าย /v1) ' + detail);
    if (r.status === 429) throw new Error('ใช้งานเกินโควตาหรือเรียกถี่เกินไป (HTTP 429) ' + detail);
    throw new Error('ผู้ให้บริการ AI ตอบกลับผิดพลาด (HTTP ' + r.status + ') ' + detail);
  }
  const d = await r.json();
  const text = d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content;
  if (!text) throw new Error('ผู้ให้บริการ AI ไม่ส่งข้อความกลับมา');
  return json ? parseJSONLoose(text) : text;
}
async function ai(prompt, json) {
  const cfg = getCfg();
  if (cfg) return ownAI(cfg, prompt, json);
  if (!window.kyber || !kyber.ai) {
    if (window.openAISettings) window.openAISettings();
    throw new Error('ยังไม่ได้เชื่อมต่อ AI กรอก API Key ในหน้าต่างที่เปิดขึ้น แล้วกดปุ่มอีกครั้ง');
  }
  return kyber.ai(prompt, { system: SYS, json: !!json });
}
const PROVIDERS = {
  gemini: { base: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-flash-latest', url: 'https://aistudio.google.com/apikey' },
  openai: { base: 'https://api.openai.com/v1', model: 'gpt-4o-mini', url: 'https://platform.openai.com/api-keys' },
  openrouter: { base: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini', url: 'https://openrouter.ai/keys' },
  groq: { base: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', url: 'https://console.groq.com/keys' }
};
function guessProvider(k) {
  if (/^AIza/.test(k)) return 'gemini';
  if (/^sk-or-/.test(k)) return 'openrouter';
  if (/^gsk_/.test(k)) return 'groq';
  if (/^sk-/.test(k)) return 'openai';
  return '';
}
function initAISettings() {
  const dlg = $('#aiDlg'), btn = $('#aiBtn'), msg = $('#aiMsg');
  const connected = !!getCfg();
  const paint = () => { const ok = !!getCfg(); btn.textContent = ok ? 'AI: เชื่อมต่อแล้ว' : 'ตั้งค่า AI'; btn.classList.toggle('attn', !ok && !(window.kyber && kyber.ai)); };
  const preset = () => {
    const p = PROVIDERS[$('#aiPreset').value];
    if (p) { $('#aiBase').value = p.base; $('#aiModel').value = p.model; $('#aiGet').href = p.url; }
  };
  const open = () => {
    const c = getCfg(); msg.textContent = '';
    if (c) {
      $('#aiBase').value = c.base; $('#aiModel').value = c.model; $('#aiKey').value = c.key;
      const found = Object.keys(PROVIDERS).find(n => PROVIDERS[n].base === c.base);
      $('#aiPreset').value = found || 'custom';
    } else { $('#aiPreset').value = 'gemini'; preset(); $('#aiKey').value = ''; }
    if (dlg.open) return;
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    $('#aiKey').focus();
  };
  window.openAISettings = open;
  $('#aiPreset').onchange = preset;
  $('#aiShow').onchange = e => { $('#aiKey').classList.toggle('masked', !e.target.checked); };
  $('#aiKey').oninput = () => {
    const g = guessProvider($('#aiKey').value.trim());
    if (g && $('#aiPreset').value !== g) { $('#aiPreset').value = g; preset(); msg.textContent = 'ตรวจพบผู้ให้บริการ: ' + $('#aiPreset').selectedOptions[0].textContent; }
  };
  $('#aiForm').onsubmit = e => { e.preventDefault(); $('#aiSave').click(); };
  btn.onclick = open;
  if (!connected && !(window.kyber && kyber.ai)) setTimeout(() => toast('กดปุ่ม "ตั้งค่า AI" เพื่อใส่ API Key ก่อนใช้ฟีเจอร์ AI'), 800);
  $('#aiClose').onclick = () => dlg.close();
  $('#aiClear').onclick = () => { try { localStorage.removeItem(AIKEY); } catch (e) { /* ignore */ } $('#aiKey').value = ''; msg.textContent = 'ลบแล้ว'; paint(); };
  $('#aiSave').onclick = async () => {
    const cfg = { base: $('#aiBase').value.trim(), model: $('#aiModel').value.trim(), key: $('#aiKey').value.trim() };
    if (!/^https:\/\/[^\s]+$/.test(cfg.base) || !cfg.model || !cfg.key) { msg.textContent = 'กรอก Base URL (https), ชื่อโมเดล และ API Key ให้ครบ'; return; }
    msg.textContent = 'กำลังทดสอบ...';
    try {
      await ownAI(cfg, 'ตอบสั้นๆ ว่า OK', false);
      localStorage.setItem(AIKEY, JSON.stringify(cfg));
      msg.textContent = 'เชื่อมต่อสำเร็จ'; paint(); toast('เชื่อมต่อ AI ของคุณแล้ว');
      setTimeout(() => { if (dlg.open) dlg.close(); }, 900);
    } catch (e) { msg.textContent = e.message; }
  };
  paint();
}
function ctx() {
  if (S.track === 'rd') return rdContext();
  const p = S.p;
  return `[บริบทโครงการ]\nหัวข้อ: ${p.topic || '-'}\nคำถามวิจัย: ${p.question || '-'}\nPICO: P=${p.pop || '-'} I=${p.int || '-'} C=${p.cmp || '-'} O=${p.out || '-'}\nรูปแบบ: ${p.design || '-'}\nสถานที่: ${p.dept || '-'}\nช่องว่างความรู้: ${p.gap || '-'}\nสถิติย้อนหลัง 3 ปี: ${p.stats || '-'}\nปัญหาที่ยังแก้ไม่ได้: ${p.unsolved || '-'}`;
}
const outKey = el => S.track + ':' + S.step + ':' + (el.id || el.dataset.o || '');
async function runAI(btn, outEl, prompt) {
  btn.disabled = true; const old = btn.textContent; btn.textContent = 'กำลังคิด...';
  try {
    const r = await ai(prompt), t = typeof r === 'string' ? r : JSON.stringify(r);
    outEl.textContent = t; S.out[outKey(outEl)] = t; save(); return r;
  }
  catch (e) { outEl.textContent = '⚠ ' + e.message; }
  finally { btn.disabled = false; btn.textContent = old; }
}

/* ---------- literature search ---------- */
function absFromIndex(ix) {
  if (!ix) return '';
  const w = []; for (const [k, ps] of Object.entries(ix)) ps.forEach(i => { w[i] = k; }); return w.filter(Boolean).join(' ');
}
async function getJSON(url) { const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }
async function searchOpenAlex(q, thai) {
  const f = thai ? '&filter=language:th' : '';
  const d = await getJSON(`https://api.openalex.org/works?search=${encodeURIComponent(q)}&per-page=15${f}`);
  return d.results.map(w => ({
    id: 'oa:' + w.id, title: w.display_name || w.title || '(ไม่มีชื่อ)',
    authors: (w.authorships || []).map(a => a.author.display_name),
    year: w.publication_year, journal: w.primary_location?.source?.display_name || '',
    doi: (w.doi || '').replace('https://doi.org/', ''), url: w.doi || w.id,
    abstract: absFromIndex(w.abstract_inverted_index), lang: w.language, src: 'OpenAlex', cited: w.cited_by_count
  }));
}
async function searchPubMed(q) {
  const b = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/';
  const s = await getJSON(`${b}esearch.fcgi?db=pubmed&retmode=json&retmax=15&sort=relevance&term=${encodeURIComponent(q)}`);
  const ids = s.esearchresult.idlist; if (!ids.length) return [];
  const d = await getJSON(`${b}esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(',')}`);
  return ids.map(i => d.result[i]).filter(Boolean).map(r => {
    const doi = (r.articleids || []).find(a => a.idtype === 'doi');
    return { id: 'pm:' + r.uid, title: (r.title || '').replace(/\.$/, ''), authors: (r.authors || []).map(a => a.name),
      year: parseInt(r.pubdate, 10) || '', journal: r.source || '', doi: doi ? doi.value : '',
      url: 'https://pubmed.ncbi.nlm.nih.gov/' + r.uid + '/', abstract: '', lang: 'en', src: 'PubMed', pmid: r.uid };
  });
}
async function fetchAbstract(pmid) {
  const r = await fetch(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id=${pmid}&retmode=xml`);
  const x = new DOMParser().parseFromString(await r.text(), 'text/xml');
  return [...x.querySelectorAll('AbstractText')].map(n => n.textContent).join(' ');
}
const inLib = id => S.lib.some(l => l.id === id);
function vancouver(l, i) {
  const a = l.authors.length > 6 ? l.authors.slice(0, 6).join(', ') + ', et al' : l.authors.join(', ');
  return `${i}. ${a ? a + '. ' : ''}${l.title}. ${l.journal ? l.journal + '. ' : ''}${l.year || ''}.${l.doi ? ' doi:' + l.doi : (l.url ? ' ' + l.url : '')}`;
}
function refCard(r, added) {
  return `<div class="item"><h4>${esc(r.title)}</h4>
  <div class="meta">${esc(r.authors.slice(0, 4).join(', '))}${r.authors.length > 4 ? ' และคณะ' : ''} · ${esc(r.journal)} · ${esc(r.year)}</div>
  <div><span class="tag ${r.lang === 'th' ? 'th' : ''}">${r.lang === 'th' ? 'ไทย' : esc(r.src)}</span>${r.cited != null ? `<span class="tag">อ้างอิง ${r.cited}</span>` : ''}
  ${r.doi ? `<a href="https://doi.org/${encodeURI(r.doi)}" target="_blank" rel="noopener">DOI</a> · ` : ''}<a href="${esc(r.url)}" target="_blank" rel="noopener">เปิดต้นฉบับ</a></div>
  ${r.abstract ? `<details><summary>บทคัดย่อ</summary><p>${esc(r.abstract)}</p></details>` : ''}
  <div class="row"><button class="sm" data-add="${esc(r.id)}" ${added ? 'disabled' : ''}>${added ? '✓ อยู่ในคลังแล้ว' : '+ เพิ่มเข้าคลัง'}</button></div></div>`;
}

/* ---------- sample size ---------- */
const Z = { a05: 1.96, a01: 2.576, p80: 0.8416, p90: 1.2816 };
const ceil = n => Math.ceil(n);
/* ค่า noncentrality (lambda) ของ F/chi-square ที่ df 1-5 ใช้หา N = lambda / effect size */
const LAM = { '0.05': { 80: [7.85, 9.64, 10.9, 11.94, 12.83], 90: [10.51, 12.65, 14.17, 15.41, 16.47] }, '0.01': { 80: [11.68, 13.88, 15.46, 16.75, 17.87], 90: [14.88, 17.43, 19.35, 20.91, 22.25] } };
function effectSize(kind, v, za, zb) {
  const lam = df => LAM[v.alpha === '0.01' ? '0.01' : '0.05'][v.power === '90' ? 90 : 80][Math.round(df) - 1], zz = (za + zb) ** 2;
  if (kind === 'td') return ceil(2 * zz / (v.es ** 2) + za * za / 4);
  if (kind === 'tp') return ceil(zz / (v.es ** 2) + za * za / 2);
  if (kind === 'cr') return ceil(zz / (Math.atanh(v.es) ** 2) + 3);
  if (kind === 'an') { const k = Math.round(v.k); return ceil(ceil(lam(k - 1) / (v.es ** 2)) / k) * k; }
  if (kind === 'rg') return ceil(lam(v.u) / v.es + Math.round(v.u) + 1);
  return ceil(lam(v.df) / (v.es ** 2));
}
function sampleSize(kind, v) {
  const za = v.alpha === '0.01' ? Z.a01 : Z.a05, zb = v.power === '90' ? Z.p90 : Z.p80;
  if (kind === 'ym') return ceil(v.N / (1 + v.N * v.es * v.es));
  if (['td', 'tp', 'cr', 'an', 'rg', 'chi'].includes(kind)) return effectSize(kind, v, za, zb);
  if (kind === 'prop') return ceil(za * za * v.p * (1 - v.p) / (v.d * v.d));
  if (kind === 'mean') return ceil(za * za * v.sd * v.sd / (v.d * v.d));
  if (kind === 'p2') { const pb = (v.p1 + v.p2) / 2; return ceil(2 * ((za + zb) ** 2) * pb * (1 - pb) / ((v.p1 - v.p2) ** 2)); }
  return ceil(2 * ((za + zb) ** 2) * v.sd * v.sd / (v.d * v.d));
}

/* ---------- steps ---------- */
const bind = el => el.querySelectorAll('[data-k]').forEach(i => {
  i.value = S.p[i.dataset.k] || '';
  i.addEventListener('input', () => { S.p[i.dataset.k] = i.value; save(); });
});
const field = (k, label, ph, tag = 'input') => {
  const close = tag === 'textarea' ? '</textarea>' : '';
  return `<label for="f_${k}">${label}</label><${tag} id="f_${k}" data-k="${k}" placeholder="${esc(ph || '')}">${close}`;
};

/* ---------- helpers: DOM, files, tables, Word ---------- */
const mk = (tag, props, ...kids) => { const e = document.createElement(tag); Object.assign(e, props || {}); e.append(...kids); return e; };
function dl(name, content, mime) {
  const blob = new Blob(['\uFEFF', content], { type: mime + ';charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const qList = () => String(S.p.qitems || '').split('\n').map(s => s.trim()).filter(Boolean);
const tablesText = () => S.tables.map(t => t.title + '\n' + [t.cols].concat(t.rows).map(r => r.join(' | ')).join('\n')).join('\n\n');
function parseDelim(txt) {
  const first = txt.split('\n')[0] || '';
  const d = [['\t', first.split('\t').length], [',', first.split(',').length], [';', first.split(';').length]].sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < txt.length; i++) {
    const c = txt[i];
    if (q) { if (c === '"' && txt[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === d) { row.push(cur.trim()); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && txt[i + 1] === '\n') i++; row.push(cur.trim()); if (row.some(Boolean)) rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  row.push(cur.trim()); if (row.some(Boolean)) rows.push(row);
  return rows;
}
function htmlTables(txt) {
  const doc = new DOMParser().parseFromString(txt, 'text/html');
  return [...doc.querySelectorAll('table')].map(t => [...t.querySelectorAll('tr')].map(tr => [...tr.children].map(c => c.textContent.trim())));
}
function wordHtml(body, o) {
  o = o || {};
  const size = o.land ? 'size:841.9pt 595.3pt;mso-page-orientation:landscape;margin:56pt 56pt 56pt 56pt' : 'size:595.3pt 841.9pt;margin:72pt 72pt 72pt 108pt';
  const css = '@page Section1{' + size + ';mso-footer:f1}div.Section1{page:Section1}'
    + 'body{font-family:"TH Sarabun New","Sarabun",sans-serif;font-size:16pt;line-height:1.3}'
    + 'h1{font-size:20pt;text-align:center;margin:0 0 12pt}h2{font-size:18pt;margin:12pt 0 6pt}h3{font-size:16pt}'
    + 'p{margin:0 0 6pt;text-align:justify}p.t{text-indent:36pt}p.c{text-align:center;text-indent:0}p.ref{padding-left:36pt;text-indent:-36pt}'
    + 'table{border-collapse:collapse;width:100%}td,th{border:1px solid #000;padding:3pt 5pt;font-size:14pt;vertical-align:top}th{background:#e8e8e8}'
    + 'p.cap{text-align:left;font-weight:bold;margin:10pt 0 4pt}';
  const foot = '<div style="mso-element:footer" id="f1"><p align="center" style="text-align:center"><span style="mso-field-code:\' PAGE \'"><span style="mso-no-proof:yes">1</span></span></p></div>';
  return '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>' + esc(o.title || 'เอกสาร') + '</title><style>' + css + '</style></head><body><div class="Section1">' + body + foot + '</div></body></html>';
}
const paras = t => String(t || '').split(/\n+/).map(s => s.trim()).filter(Boolean).map(s => '<p class="t">' + esc(s) + '</p>').join('') || '<p class="t">___</p>';
const thaiYear = () => new Date().getFullYear() + 543;
function buildBook() {
  const p = S.p, sec = S.sections, title = p.topic || 'รายงานวิจัย';
  const pb = '<h1 style="page-break-before:always">';
  const chapters = [['บทที่ 1 บทนำ'], ['บทที่ 2 การทบทวนวรรณกรรม'], ['บทที่ 3 วิธีดำเนินการวิจัย'], ['บทที่ 4 ผลการวิจัย'], ['บทที่ 5 สรุป อภิปรายผล และข้อเสนอแนะ'], ['บรรณานุกรม']];
  const cover = '<p class="c" style="margin-top:60pt;font-size:20pt"><b>' + esc(title) + '</b></p><p class="c" style="margin-top:120pt">โดย</p><p class="c"><b>' + esc(p.author || '(ชื่อผู้วิจัย)') + '</b></p>'
    + (p.advisor ? '<p class="c">อาจารย์/ที่ปรึกษา: ' + esc(p.advisor) + '</p>' : '')
    + '<p class="c" style="margin-top:140pt">' + esc(p.org || p.dept || '(หน่วยงาน)') + '</p><p class="c">พ.ศ. ' + thaiYear() + '</p>';
  const abs = pb + 'บทคัดย่อ</h1>' + paras(sec.abs);
  const toc = pb + 'สารบัญ</h1>' + chapters.map(c => '<p style="text-align:left">' + esc(c[0]) + '</p>').join('')
    + '<p style="font-size:13pt;text-align:left">(หัวข้อบทเรียงตามลำดับ เมื่อเปิดใน Word ให้แทรกสารบัญอัตโนมัติ: อ้างอิง > สารบัญ เพราะหัวข้อบทใช้สไตล์ Heading 1)</p>';
  const c1 = pb + chapters[0][0] + '</h1>' + paras(sec.intro)
    + (p.question ? '<h2>คำถามวิจัย</h2>' + paras(p.question) : '') + (p.objective ? '<h2>วัตถุประสงค์การวิจัย</h2>' + paras(p.objective) : '');
  const c2 = pb + chapters[1][0] + '</h1>' + paras(sec.lit);
  const meta = [['รูปแบบการวิจัย', p.design], ['ประชากรและเกณฑ์คัดเข้า', p.popn], ['เกณฑ์คัดออก', p.excl], ['เครื่องมือ', p.tool], ['ขนาดตัวอย่าง', p.sample]].filter(x => x[1]).map(x => '<p><b>' + x[0] + ':</b> ' + esc(x[1]) + '</p>').join('');
  const c3 = pb + chapters[2][0] + '</h1>' + meta + paras(sec.method);
  const tbs = S.tables.map(t => '<p class="cap">' + esc(t.title) + '</p><table><tr>' + t.cols.map(c => '<th>' + esc(c) + '</th>').join('') + '</tr>'
    + t.rows.map(r => '<tr>' + r.map(c => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') + '</table><p> </p>').join('');
  const c4 = pb + chapters[3][0] + '</h1>' + tbs + paras(sec.result);
  const c5 = pb + chapters[4][0] + '</h1><h2>อภิปรายผล</h2>' + paras(sec.disc) + '<h2>สรุปและข้อเสนอแนะ</h2>' + paras(sec.conc);
  const bib = pb + chapters[5][0] + '</h1>' + (S.lib.length ? S.lib.map((l, i) => '<p class="ref">' + esc(vancouver(l, i + 1)) + '</p>').join('') : '<p>ยังไม่มีรายการในคลัง</p>');
  return wordHtml(cover + abs + toc + c1 + c2 + c3 + c4 + c5 + bib, { title });
}
function defaultSlides() {
  const s = S.sections, p = S.p;
  const pts = (t, n) => String(t || '').split(/(?<=[.!?。])\s+|\n+/).map(x => x.trim()).filter(Boolean).slice(0, n || 3).map(x => x.length > 160 ? x.slice(0, 157) + '...' : x);
  const blk = (title, arr) => '# ' + title + '\n' + (arr.length ? arr : ['___']).map(x => '- ' + x).join('\n');
  return [
    blk('ความเป็นมาและความสำคัญ', pts(s.intro, 3)),
    blk('คำถามและวัตถุประสงค์', pts((p.question || '') + '\n' + (p.objective || ''), 4)),
    blk('ระเบียบวิธีวิจัย', [p.design, p.popn, p.tool, p.sample].filter(Boolean).map(x => String(x).slice(0, 160))),
    blk('ผลการวิจัย', pts(s.result, 4)),
    blk('อภิปรายผล', pts(s.disc, 3)),
    blk('สรุปและข้อเสนอแนะ', pts(s.conc, 4))
  ].join('\n\n');
}
const parseSlides = t => String(t || '').split(/\n(?=# )/).map(b => {
  const L = b.split('\n').map(x => x.trim()).filter(Boolean);
  return { title: (L[0] || '').replace(/^#\s*/, ''), bullets: L.slice(1).map(x => x.replace(/^[-•]\s*/, '')) };
}).filter(x => x.title);
function slidesHtml() {
  const p = S.p, list = parseSlides(S.slides || defaultSlides());
  const sl = [];
  sl.push('<section class="cover"><h1>' + esc(p.topic || 'งานวิจัย') + '</h1><p>' + esc(p.author || '') + '</p><p class="sm">' + esc(p.org || p.dept || '') + ' · ' + thaiYear() + '</p></section>');
  list.forEach(x => sl.push('<section><h2>' + esc(x.title) + '</h2><ul>' + x.bullets.map(b => '<li>' + esc(b) + '</li>').join('') + '</ul></section>'));
  S.tables.forEach(t => sl.push('<section><h2>' + esc(t.title) + '</h2><div class="tw"><table><tr>' + t.cols.map(c => '<th>' + esc(c) + '</th>').join('') + '</tr>'
    + t.rows.slice(0, 8).map(r => '<tr>' + r.map(c => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') + '</table></div></section>'));
  sl.push('<section class="cover"><h1>ขอบคุณครับ/ค่ะ</h1><p class="sm">เอกสารอ้างอิง ' + S.lib.length + ' รายการ</p></section>');
  const css = '*{box-sizing:border-box}body{margin:0;background:#0d1530;font-family:Sarabun,"TH Sarabun New",sans-serif;color:#1c2333}'
    + '#st{position:fixed;inset:0;display:grid;place-items:center}.sl{width:min(96vw,calc(96vh*16/9));aspect-ratio:16/9;background:#fff;border-radius:10px;position:relative;overflow:hidden}'
    + 'section{display:none;position:absolute;inset:0;padding:6% 7%;flex-direction:column}section.on{display:flex}'
    + 'section::before{content:"";position:absolute;left:0;top:0;bottom:0;width:1.2%;background:#131d3b}'
    + 'h2{font-size:clamp(20px,4.2vw,52px);color:#131d3b;margin:0 0 3%;border-bottom:3px solid #b4531a;padding-bottom:1.5%}'
    + 'ul{font-size:clamp(14px,2.5vw,32px);line-height:1.6;margin:0;padding-left:1.4em}li{margin-bottom:1.5%}'
    + '.cover{justify-content:center;background:#131d3b;color:#fff}.cover::before{background:#b4531a}.cover h1{font-size:clamp(22px,4.6vw,58px);line-height:1.3;margin:0 0 3%}.cover p{font-size:clamp(14px,2.4vw,30px);margin:0}.sm{color:#c3c9db}'
    + '.tw{overflow:hidden}table{border-collapse:collapse;width:100%;font-size:clamp(11px,1.8vw,22px)}td,th{border:1px solid #999;padding:.4em .6em;text-align:left}th{background:#eceff6}'
    + '#bar{position:fixed;bottom:8px;left:0;right:0;text-align:center;color:#c3c9db;font-size:14px}#bar button{background:#1d2a55;color:#fff;border:1px solid #c3c9db;border-radius:6px;padding:6px 14px;margin:0 4px;cursor:pointer}';
  const js = 'var s=[].slice.call(document.querySelectorAll("section")),i=0,c=document.getElementById("c");function g(n){i=Math.max(0,Math.min(s.length-1,n));s.forEach(function(x,k){x.classList.toggle("on",k===i)});c.textContent=(i+1)+" / "+s.length}'
    + 'document.getElementById("p").onclick=function(){g(i-1)};document.getElementById("n").onclick=function(){g(i+1)};'
    + 'document.getElementById("f").onclick=function(){var d=document.documentElement;if(document.fullscreenElement)document.exitFullscreen();else if(d.requestFullscreen)d.requestFullscreen()};'
    + 'document.addEventListener("keydown",function(e){if(["ArrowRight","PageDown"," "].indexOf(e.key)>-1)g(i+1);if(["ArrowLeft","PageUp"].indexOf(e.key)>-1)g(i-1)});g(0);';
  return '<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(p.topic || 'สไลด์นำเสนอ') + '</title><link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;700&display=swap" rel="stylesheet"><style>' + css + '</style></head><body><div id="st"><div class="sl">'
    + sl.join('') + '</div></div><div id="bar"><button id="p">← ก่อนหน้า</button><span id="c"></span><button id="n">ถัดไป →</button><button id="f">เต็มจอ</button></div><scr' + 'ipt>' + js + '</scr' + 'ipt></body></html>';
}
function persistUI(root) {
  const pre = S.track + ':' + S.step + ':';
  const pass = () => root.querySelectorAll('input,textarea,select').forEach(e => {
    if (e._pu || !e.id || e.type === 'file' || e.dataset.k || e.dataset.s || e.oninput || ['q', 'src', 'tpl'].includes(e.id)) return;
    e._pu = true;
    const k = pre + e.id;
    if (S.f[k] !== undefined) { e.value = S.f[k]; if (e.tagName === 'SELECT') e.dispatchEvent(new Event('change')); }
    e.addEventListener('input', () => { S.f[k] = e.value; save(); });
    e.addEventListener('change', () => { S.f[k] = e.value; save(); });
  });
  pass(); pass();
  root.querySelectorAll('.out[id],.out[data-o]').forEach(o => { const t = S.out[outKey(o)]; if (t) { o.hidden = false; o.textContent = t; } });
}

/* ---------- academic checks: PICO, reporting guidelines, consistency ---------- */
const COMPARE = /Randomized|Quasi|Cohort|Case-control/i;
const EQ = 'https://www.equator-network.org/reporting-guidelines/';
const GUIDES = {
  strobe: { name: 'STROBE', url: EQ + 'strobe/', when: 'ใช้กับการวิจัยเชิงสังเกต: พรรณนา, cross-sectional, case-control, cohort, ทบทวนเวชระเบียน', items: [
    'ระบุรูปแบบการศึกษาในชื่อเรื่องหรือบทคัดย่อ', 'อธิบายบริบท สถานที่ และช่วงเวลาเก็บข้อมูล', 'ระบุเกณฑ์คัดเข้า คัดออก และวิธีเลือกผู้เข้าร่วม',
    'นิยามตัวแปรผลลัพธ์ ปัจจัยที่ศึกษา และตัวแปรกวน', 'ระบุแหล่งข้อมูลและวิธีวัดแต่ละตัวแปร', 'อธิบายวิธีลดอคติ (bias)', 'อธิบายการคำนวณขนาดตัวอย่าง',
    'อธิบายวิธีทางสถิติและการจัดการข้อมูลที่หายไป', 'รายงานจำนวนผู้เข้าร่วมในแต่ละขั้นและเหตุผลที่ไม่ได้เข้า/ออกจากการศึกษา', 'รายงานผลหลักพร้อมช่วงเชื่อมั่น 95% (95% CI)',
    'อภิปรายข้อจำกัดของการศึกษา', 'ระบุแหล่งทุนและความขัดแย้งทางผลประโยชน์'] },
  consort: { name: 'CONSORT', url: EQ + 'consort/', when: 'ใช้กับการทดลองแบบสุ่มและมีกลุ่มควบคุม (RCT)', items: [
    'ระบุว่าเป็น randomised trial ในชื่อเรื่อง', 'ระบุเกณฑ์คัดเข้าและสถานที่ทำการทดลอง', 'อธิบายสิ่งที่แทรกแซงละเอียดพอให้ผู้อื่นทำซ้ำได้',
    'นิยามผลลัพธ์หลักและรอง รวมเวลาที่วัด', 'อธิบายการคำนวณขนาดตัวอย่าง', 'อธิบายวิธีสุ่มและการปกปิดลำดับการจัดกลุ่ม (allocation concealment)',
    'ระบุว่าใครถูกปกปิดข้อมูล (blinding) และอย่างไร', 'อธิบายวิธีทางสถิติ', 'มีแผนภาพ CONSORT flow diagram แสดงจำนวนผู้เข้าร่วมแต่ละขั้น',
    'มีตารางลักษณะพื้นฐานของแต่ละกลุ่ม', 'รายงานผลต่างระหว่างกลุ่มพร้อมขนาดผลและ 95% CI', 'รายงานอันตรายหรือเหตุการณ์ไม่พึงประสงค์',
    'อภิปรายข้อจำกัด', 'ระบุเลขทะเบียนการทดลองและที่มาของโปรโตคอล'] },
  trend: { name: 'TREND', url: EQ + 'trend/', when: 'ใช้กับการทดลองที่ไม่สุ่มกลุ่ม (quasi-experimental) เช่น ก่อน-หลัง หรือเทียบ 2 กลุ่มที่ไม่ได้สุ่ม', items: [
    'ระบุว่าเป็นการศึกษาแบบไม่สุ่มในชื่อเรื่องหรือบทคัดย่อ', 'อธิบายวิธีจัดผู้เข้าร่วมเข้ากลุ่ม และเหตุผล', 'อธิบายสิ่งที่แทรกแซงละเอียดพอให้ทำซ้ำได้',
    'ระบุผู้เก็บข้อมูลและวิธีลดอคติจากการรู้กลุ่ม', 'นิยามผลลัพธ์หลักและเวลาที่วัด', 'รายงานวิธีจัดการความต่างของกลุ่มตั้งแต่เริ่มต้น (ตัวแปรกวน)',
    'รายงานลักษณะพื้นฐานของแต่ละกลุ่ม', 'อธิบายวิธีทางสถิติและหน่วยของการวิเคราะห์', 'อภิปรายข้อจำกัดและสิ่งที่คุกคามความตรงของผล'] },
  coreq: { name: 'COREQ', url: EQ + 'coreq/', when: 'ใช้กับการวิจัยเชิงคุณภาพ (สัมภาษณ์เชิงลึก, สนทนากลุ่ม)', items: [
    'ระบุผู้สัมภาษณ์ คุณสมบัติ และความสัมพันธ์กับผู้ให้ข้อมูล', 'ระบุกรอบแนวคิดหรือแนวทางวิธีวิทยา', 'อธิบายวิธีเลือกผู้ให้ข้อมูลและวิธีเข้าถึง',
    'ระบุจำนวนผู้ให้ข้อมูลและเกณฑ์ข้อมูลอิ่มตัว (data saturation)', 'ระบุสถานที่ ระยะเวลาสัมภาษณ์ และผู้ที่อยู่ร่วม', 'แนบแนวคำถามสัมภาษณ์และอธิบายการทดลองใช้',
    'ระบุการบันทึกเสียง/ภาพ และการถอดเทป', 'อธิบายวิธีวิเคราะห์ เช่น การให้รหัส การสร้างประเด็น และจำนวนผู้ให้รหัส', 'อธิบายการตรวจสอบความน่าเชื่อถือ เช่น การให้ผู้ให้ข้อมูลตรวจ',
    'ยกคำพูดประกอบแต่ละประเด็นและระบุรหัสผู้ให้ข้อมูล'] },
  squire: { name: 'SQUIRE 2.0', url: EQ + 'squire/', when: 'ใช้กับรายงานการพัฒนาคุณภาพ (CQI/QI) ใช้เป็นโครงรายงานและเช็กลิสต์', items: [
    'ระบุปัญหาและความสำคัญต่อผู้ป่วยหรือระบบ', 'สรุปความรู้เดิมและข้อมูลพื้นฐาน (baseline)', 'ระบุวัตถุประสงค์ที่วัดได้พร้อมเป้าหมายและกรอบเวลา',
    'อธิบายบริบทของหน่วยงานที่มีผลต่อการเปลี่ยนแปลง', 'อธิบายสิ่งที่ทำในแต่ละวงล้อ PDCA ละเอียดพอให้ทำซ้ำได้', 'ระบุตัวชี้วัดผลลัพธ์ กระบวนการ และตัวชี้วัดสมดุล พร้อมนิยามตัวตั้ง/ตัวหาร',
    'อธิบายวิธีวิเคราะห์ข้อมูล เช่น run chart ตามเวลา', 'พิจารณาด้านจริยธรรมและความเป็นส่วนตัวของข้อมูล', 'รายงานการเปลี่ยนแปลงของตัวชี้วัดตามเวลาในแต่ละวงล้อ',
    'รายงานผลข้างเคียงหรือผลที่ไม่คาดคิด', 'อภิปรายข้อจำกัดและปัจจัยที่อาจทำให้ผลเปลี่ยน', 'สรุปความยั่งยืนและการขยายผล'] }
};
const guideFor = d => {
  d = d || '';
  return /Randomized/i.test(d) ? 'consort' : /Quasi/i.test(d) ? 'trend' : /Qualitative|คุณภาพ/i.test(d) ? 'coreq' : /Descriptive|Cross|Case-control|Cohort|chart/i.test(d) ? 'strobe' : '';
};
function guidePanel(box, key) {
  S.chk = S.chk || {}; box.replaceChildren();
  const g = GUIDES[key];
  if (!g) { box.append(mk('div', { className: 'tip', textContent: 'เลือกรูปแบบการวิจัยเพื่อดูเช็กลิสต์การรายงานที่เหมาะสม (การวิจัยและพัฒนาไม่มีแนวทางเดียวที่ใช้ร่วมกัน ให้ปรึกษาที่ปรึกษา)' })); return; }
  const prog = mk('span', { className: 'meta' });
  const upd = () => { prog.textContent = 'ครบ ' + g.items.filter((_, i) => S.chk[key + i]).length + ' / ' + g.items.length + ' ข้อ'; };
  const link = mk('a', { href: g.url, target: '_blank', textContent: 'ดูแนวทางฉบับเต็ม' }); link.rel = 'noopener';
  box.append(mk('h3', { textContent: 'เช็กลิสต์การรายงาน ' + g.name }), mk('p', { className: 'meta', textContent: g.when }), prog, ' ', link);
  g.items.forEach((t, i) => {
    const cb = mk('input', { type: 'checkbox', checked: !!S.chk[key + i] }); cb.setAttribute('aria-label', t);
    cb.onchange = () => { S.chk[key + i] = cb.checked; save(); upd(); };
    box.append(mk('label', { className: 'chkrow' }, cb, mk('span', { textContent: t })));
  });
  upd();
}
function picoIssues() {
  const p = S.p, r = [], has = k => String(p[k] || '').trim();
  [['pop', 'P (ประชากร)'], ['int', 'I (สิ่งที่ศึกษา)'], ['out', 'O (ผลลัพธ์)']].forEach(([k, n]) => { if (!has(k)) r.push('ยังไม่ได้กรอก ' + n); });
  if (!has('question')) r.push('ยังไม่ได้เขียนคำถามวิจัย');
  else if (p.question.length > 300) r.push('คำถามวิจัยยาวเกินไป ควรเป็น 1 ประโยคที่ตอบได้');
  if (!has('objective')) r.push('ยังไม่ได้เขียนวัตถุประสงค์');
  return r;
}
function consistency() {
  const p = S.p, sec = S.sections, r = [], add = (w, t) => r.push([w, t]), has = k => String(p[k] || '').trim();
  picoIssues().forEach(t => add(1, t));
  if (!has('design')) add(1, 'ยังไม่ได้เลือกรูปแบบการวิจัย');
  else if (COMPARE.test(p.design) && !has('cmp')) add(1, 'รูปแบบ "' + p.design + '" ต้องมีกลุ่มเปรียบเทียบ แต่ช่อง C ว่าง');
  [['popn', 'ประชากรและเกณฑ์คัดเข้า'], ['vars', 'ตัวแปรหลัก'], ['tool', 'เครื่องมือเก็บข้อมูล'], ['sample', 'ขนาดตัวอย่าง']].forEach(([k, n]) => { if (!has(k)) add(1, 'ยังไม่ได้กรอก ' + n); });
  const hasRes = String(sec.result || '').trim();
  if (hasRes && !S.tables.length) add(1, 'มีข้อความผลการวิจัย แต่ยังไม่มีตารางผล');
  if (S.tables.length && !hasRes) add(0, 'มีตารางผล แต่ยังไม่มีข้อความบรรยายผล');
  if (!S.lib.length) add(1, 'คลังงานวิจัยว่าง ทบทวนวรรณกรรมและบรรณานุกรมจะไม่มีแหล่งอ้างอิง');
  const bad = new Set(); let blanks = 0;
  Object.values(sec).forEach(t => {
    String(t || '').replace(/\[(\d+)\]/g, (m, n) => { if (+n < 1 || +n > S.lib.length) bad.add(m); return m; });
    blanks += (String(t || '').match(/___/g) || []).length;
  });
  if (bad.size) add(1, 'อ้างอิงเลขที่ไม่มีในคลัง: ' + [...bad].join(' '));
  if (blanks) add(1, 'ยังมีช่องว่าง ___ ในข้อความรายงาน ' + blanks + ' จุด ต้องใส่ข้อมูลจริง');
  const noSrc = S.lib.filter(l => !l.doi && !l.pmid && !l.url).length;
  if (noSrc) add(0, noSrc + ' รายการในคลังไม่มี DOI/PMID/ลิงก์ จึงตรวจสอบแหล่งที่มาไม่ได้');
  const gk = guideFor(p.design), g = GUIDES[gk];
  if (g) { const n = g.items.filter((_, i) => (S.chk || {})[gk + i]).length; if (n < g.items.length) add(0, 'เช็กลิสต์ ' + g.name + ' ครบ ' + n + '/' + g.items.length + ' ข้อ'); }
  return r;
}
function paintConsistency(box) {
  const list = consistency(); box.replaceChildren();
  if (!list.length) box.append(mk('div', { className: 'tip', textContent: 'ไม่พบจุดขัดแย้งจากการตรวจเบื้องต้น ควรให้ AI ตรวจเนื้อหาต่อ และให้ที่ปรึกษาตรวจอีกครั้ง' }));
  list.forEach(([w, t]) => box.append(mk('div', { className: w ? 'warn' : 'tip', textContent: (w ? 'ควรแก้: ' : 'ควรตรวจ: ') + t })));
}

const R2R = [
  { t: 'เริ่มต้น & หาหัวข้อ', r: el => {
    el.innerHTML = `<h2>1. หาหัวข้อวิจัย</h2><p class="lead">เล่าปัญหาที่เจอในงานประจำ แล้วให้ AI ช่วยคิดหัวข้อที่ทำได้จริงในโรงพยาบาล</p>
    <div class="tip">งานวิจัยที่ดีมักเริ่มจากปัญหาหน้างาน เช่น ผู้ป่วยกลับมานอนซ้ำบ่อย แผลกดทับ ความพึงพอใจ ระยะเวลารอคอย</div>
    <div class="grid2">${field('dept', 'หน่วยงาน/สาขาของคุณ', 'เช่น หอผู้ป่วยอายุรกรรม')}${field('role', 'วิชาชีพ', 'เช่น พยาบาลวิชาชีพ')}</div>
    ${field('interest', 'ปัญหาหรือสิ่งที่สนใจ', 'เช่น ผู้ป่วยเบาหวานขาดนัดมาก อยากรู้สาเหตุ', 'textarea')}
    <div class="row"><button class="pri" id="go">ให้ AI เสนอหัวข้อ 5 ข้อ</button></div><div id="sug"></div>
    ${field('topic', 'หัวข้อที่เลือก (แก้ไขได้)', 'ชื่อเรื่องวิจัย')}`;
    bind(el);
    const drawSug = force => {
      const list = S.sugs || [], out = $('#sug', el);
      if (!list.length && !force) return;
      const card = (t, i) => '<button class="sug" data-i="' + i + '"><b>' + esc(t.title) + '</b><br><span class="meta">' + esc(t.why) + ' · รูปแบบ: ' + esc(t.design) + '</span></button>';
      out.innerHTML = list.length ? list.map(card).join('') : '<div class="warn">ไม่ได้ผลลัพธ์ ลองใหม่</div>';
      out.querySelectorAll('.sug').forEach(b => b.onclick = () => { S.p.topic = list[b.dataset.i].title; S.p.design = list[b.dataset.i].design; save(); bind(el); toast('เลือกหัวข้อแล้ว'); });
    };
    drawSug();
    $('#go', el).onclick = async e => {
      const out = $('#sug', el); out.innerHTML = '<div class="spin">กำลังคิดหัวข้อ...</div>'; e.target.disabled = true;
      try {
        const r = await ai(`หน่วยงาน: ${S.p.dept}\nวิชาชีพ: ${S.p.role}\nปัญหา: ${S.p.interest}\nเสนอหัวข้อวิจัย 5 หัวข้อที่ทำได้จริงในโรงพยาบาล ใช้เวลา 3-6 เดือน ตอบเป็น JSON: {"topics":[{"title":"","why":"","design":""}]}`, true);
        S.sugs = r.topics || []; save(); drawSug(true);
      } catch (err) { out.innerHTML = `<div class="warn">${esc(err.message)}<br>ระหว่างนี้พิมพ์หัวข้อเองในช่องด้านล่างได้</div>`; }
      e.target.disabled = false;
    };
  } },
  { t: 'คำถามวิจัย (PICO)', r: el => {
    el.innerHTML = `<h2>2. ตั้งคำถามวิจัยและวัตถุประสงค์</h2><p class="lead">คำถามที่ชัดเจนทำให้ทุกขั้นตอนต่อจากนี้ง่ายขึ้น ใช้กรอบ PICO</p>
    <div class="tip"><b>P</b> = ใคร (ประชากร) · <b>I</b> = ทำอะไร/ปัจจัยอะไร · <b>C</b> = เทียบกับอะไร · <b>O</b> = วัดผลอะไร</div>
    <div class="grid2">${field('pop', 'P ประชากร/ผู้ป่วย', 'ผู้ป่วยเบาหวานชนิดที่ 2 อายุ ≥ 40 ปี')}${field('int', 'I สิ่งที่ศึกษา', 'โปรแกรมโทรติดตามทุกสัปดาห์')}
    ${field('cmp', 'C เปรียบเทียบกับ', 'การดูแลปกติ (ถ้าไม่มีให้เว้นว่าง)')}${field('out', 'O ผลลัพธ์', 'ค่า HbA1c, อัตราขาดนัด')}</div>
    ${field('question', 'คำถามวิจัย', 'ในผู้ป่วย... การ... ส่งผลต่อ... หรือไม่', 'textarea')}
    ${field('objective', 'วัตถุประสงค์ (หลัก/รอง)', '', 'textarea')}
    <h3>ข้อมูลสนับสนุนความสำคัญของปัญหา</h3>
    ${field('gap', 'ช่องว่างความรู้ (Knowledge gap): สิ่งที่งานวิจัยเดิมยังไม่ตอบ', 'เช่น ยังไม่มีการศึกษาในบริบทโรงพยาบาลชุมชน', 'textarea')}
    ${field('stats', 'สถิติที่เกี่ยวข้อง 3 ปีย้อนหลัง พร้อมแหล่งที่มา', 'เช่น ปี 2565: ___ ราย, ปี 2566: ___ ราย, ปี 2567: ___ ราย (ที่มา: ระบบ HDC / สถิติโรงพยาบาล)', 'textarea')}
    ${field('unsolved', 'ปัญหาที่ยังแก้ไม่ได้', 'เช่น อัตราขาดนัดยังสูงแม้มีการโทรเตือนแล้ว', 'textarea')}
    <div class="warn">AI ไม่มีข้อมูลสถิติจริงของโรงพยาบาลคุณ จึงจะแนะนำแหล่งข้อมูลและโครงตาราง ให้ใส่ตัวเลขจากเวชสถิติ, HDC กระทรวงสาธารณสุข, กรมควบคุมโรค หรือ WHO ที่ตรวจสอบได้เอง</div>
    <div class="row"><button class="ghost" id="gp">ให้ AI ช่วยร่างช่องว่าง สถิติ และปัญหา</button></div><div id="gpm" class="meta"></div>
    <div class="row"><button class="pri" id="go">ให้ AI ช่วยเขียนคำถามและวัตถุประสงค์</button></div><div class="out" id="o" hidden></div>
    <h3>ตรวจคำถามวิจัย</h3><div class="row"><button class="ghost" id="pc">ตรวจ PICO และคำถามวิจัย</button></div><div class="out" id="pcr" hidden></div>`;
    bind(el);
    $('#pc', el).onclick = async e => {
      const b = e.target, o = $('#pcr', el), old = b.textContent, loc = picoIssues(); b.disabled = true; b.textContent = 'กำลังตรวจ...'; o.hidden = false;
      const head = 'ตรวจเบื้องต้น:\n' + (loc.length ? loc.map(x => '- ' + x).join('\n') : '- ช่อง P, I, O และคำถามครบ') + '\n\n';
      o.textContent = head + 'AI กำลังตรวจ...';
      try {
        const r = await ai(ctx() + '\nวัตถุประสงค์: ' + (S.p.objective || '-') + '\n\nตรวจตามหลักวิชาการเป็นข้อๆ: 1) P I C O แต่ละข้อชัดเจนพอที่จะวัดหรือระบุกลุ่มได้หรือไม่ 2) คำถามวิจัยตรงกับ PICO และเป็น 1 ประโยคที่ตอบได้หรือไม่ 3) วัตถุประสงค์วัดได้ (มีตัวแปร กลุ่ม และเวลา) และสอดคล้องกับคำถามหรือไม่ 4) เสนอคำถามและวัตถุประสงค์ฉบับปรับปรุง 5) แนะนำรูปแบบการวิจัยที่เหมาะสมพร้อมเหตุผล ห้ามแต่งตัวเลขหรือเอกสารอ้างอิง');
        o.textContent = head + String(r);
      } catch (err) { o.textContent = head + err.message; }
      S.out[outKey(o)] = o.textContent; save(); b.disabled = false; b.textContent = old;
    };
    $('#gp', el).onclick = async e => {
      const b = e.target, m = $('#gpm', el); b.disabled = true; m.textContent = 'กำลังคิด...';
      const refs = S.lib.map((l, i) => `[${i + 1}] ${l.title} (${l.year}) ${(l.abstract || '').slice(0, 500)}`).join('\n');
      try {
        const r = await ai(`${ctx()}\nงานวิจัยในคลัง:\n${refs || '(ไม่มี)'}\n\nร่างข้อมูลสนับสนุนหัวข้อวิจัยนี้ ตอบเป็น JSON: {"gap":"ช่องว่างความรู้ จากงานในคลังถ้ามี อ้างด้วย [n]","stats":"โครงสถิติ 3 ปีย้อนหลัง (ปี พ.ศ. ล่าสุด 3 ปี) ที่ควรหา พร้อมแหล่งข้อมูลที่ตรวจสอบได้ ใส่ ___ แทนตัวเลขที่ไม่ทราบ ห้ามแต่งตัวเลข","unsolved":"ปัญหาที่ยังแก้ไม่ได้หรือแก้ไม่ครบในปัจจุบัน"}`, true);
        ['gap', 'stats', 'unsolved'].forEach(k => { if (r[k]) { S.p[k] = String(r[k]); const f = $('#f_' + k, el); if (f) f.value = S.p[k]; } });
        save(); m.textContent = 'เติมให้แล้ว กรุณาแก้ไขและใส่ตัวเลขจริงจากแหล่งที่ตรวจสอบได้';
      } catch (err) { m.textContent = err.message; }
      b.disabled = false;
    };
    $('#go', el).onclick = async e => {
      const o = $('#o', el); o.hidden = false;
      await runAI(e.target, o, `${ctx()}\nช่วยเขียนตามลำดับนี้ ข้อ 1 คำถามวิจัย 1 ประโยค ข้อ 2 วัตถุประสงค์หลัก 1 ข้อและวัตถุประสงค์รอง 2 ข้อ ข้อ 3 สมมติฐาน ข้อ 4 ตรวจเกณฑ์ FINER แล้วสรุปสั้นๆ`);
    };
  } },
  { t: 'ค้นงานวิจัย', r: el => {
    el.innerHTML = `<h2>3. ค้นงานวิจัยไทยและต่างประเทศ</h2><p class="lead">ค้นจาก OpenAlex (ครอบคลุมวารสารไทยและสากล) และ PubMed แล้วกดเพิ่มเข้าคลัง ทุกรายการมีลิงก์ต้นฉบับ/DOI ให้ตรวจสอบ</p>
    <form class="row" id="sf"><input id="q" aria-label="คำค้น" placeholder="เช่น diabetes telephone follow-up adherence" value="${esc(S.p.q || '')}">
    <select id="src" aria-label="แหล่งข้อมูล"><option value="oa">OpenAlex (ทั่วโลก)</option><option value="th">OpenAlex เฉพาะภาษาไทย</option><option value="pm">PubMed (การแพทย์)</option></select>
    <button class="pri">ค้นหา</button></form>
    <div class="row"><button class="ghost" id="kw">ให้ AI แนะนำคำค้น</button></div><div class="out" id="kwo" hidden></div>
    <div class="meta">แหล่งไทยเพิ่มเติม: <a href="https://www.thaijo.org/" target="_blank" rel="noopener">ThaiJO</a> · <a href="https://scholar.google.com/" target="_blank" rel="noopener">Google Scholar</a> · <a href="https://www.tci-thailand.org/" target="_blank" rel="noopener">TCI</a></div>
    <div id="res"></div>`;
    const res = $('#res', el); let cache = S.lastRes || [];
    const draw = () => {
      res.innerHTML = cache.length ? cache.map(r => refCard(r, inLib(r.id))).join('') : '';
      res.querySelectorAll('[data-add]').forEach(b => b.onclick = async () => {
        const r = cache.find(x => x.id === b.dataset.add); b.disabled = true;
        if (r.pmid && !r.abstract) { try { r.abstract = await fetchAbstract(r.pmid); } catch (e) { /* abstract optional */ } }
        S.lib.push({ ...r, note: '' }); save(); updCount(); draw(); toast('เพิ่มเข้าคลังแล้ว');
      });
    };
    $('#kw', el).onclick = async e => { const o = $('#kwo', el); o.hidden = false; await runAI(e.target, o, `${ctx()}\nแนะนำคำค้นภาษาอังกฤษ 5 ชุด (ใช้ AND/OR) สำหรับ PubMed และคำค้นภาษาไทย 3 ชุด สำหรับ ThaiJO`); };
    $('#sf', el).onsubmit = async ev => {
      ev.preventDefault(); const q = $('#q', el).value.trim(); if (!q) return;
      S.p.q = q; save(); res.innerHTML = '<div class="spin">กำลังค้นหา...</div>';
      try {
        const s = $('#src', el).value;
        cache = s === 'pm' ? await searchPubMed(q) : await searchOpenAlex(q, s === 'th');
        S.lastRes = cache; save();
        if (!cache.length) res.innerHTML = '<div class="warn">ไม่พบผลลัพธ์ ลองเปลี่ยนคำค้นหรือใช้ภาษาอังกฤษ</div>'; else draw();
      } catch (err) { res.innerHTML = `<div class="warn">ค้นหาไม่สำเร็จ: ${esc(err.message)} (ตรวจอินเทอร์เน็ตแล้วลองใหม่)</div>`; }
    };
    draw();
  } },
  { t: 'คลังงานวิจัย', r: el => {
    el.innerHTML = `<h2>4. คลังงานวิจัยของคุณ (${S.lib.length})</h2><p class="lead">อ่านบทคัดย่อ จดโน้ต และให้ AI สรุปเปรียบเทียบจากรายการที่คุณเลือกเท่านั้น</p>
    ${S.lib.length ? '' : '<div class="warn">คลังยังว่าง ไปที่ขั้น "ค้นงานวิจัย" แล้วกดเพิ่มเข้าคลัง</div>'}
    <h3>อัปโหลดไฟล์งานวิจัยเข้าคลัง</h3>
    <div class="tip">เลือกไฟล์ (PDF, Word, TXT ฯลฯ) แล้วกรอกรายละเอียดเพื่อใช้อ้างอิง ไฟล์ .txt .md .csv ระบบอ่านเนื้อหาให้ ส่วน PDF/Word ให้วางบทคัดย่อเอง เว็บเก็บเฉพาะรายละเอียด ไม่เก็บตัวไฟล์</div>
    <label for="upf">ไฟล์งานวิจัย</label><input type="file" id="upf" accept=".pdf,.doc,.docx,.txt,.md,.csv">
    <div class="grid2">${field('up_title', 'ชื่อเรื่อง', '')}${field('up_authors', 'ผู้แต่ง (คั่นด้วย ,)', 'สมชาย ใจดี, สมหญิง รักงาน')}${field('up_year', 'ปีที่พิมพ์', '2566')}${field('up_journal', 'วารสาร/แหล่งที่มา', '')}</div>
    ${field('up_doi', 'DOI (ถ้ามี)', '10.xxxx/xxxx')}${field('up_abs', 'บทคัดย่อ/สรุปสาระสำคัญ', '', 'textarea')}
    <div class="row"><button class="pri" id="upadd">เพิ่มเข้าคลัง</button></div><div id="upm" class="meta"></div>
    <div id="lib">${S.lib.map((l, i) => `<div class="item"><h4>${esc(l.title)}</h4><div class="meta">${esc(l.authors.slice(0, 3).join(', '))} · ${esc(l.journal)} · ${esc(l.year)} · ${esc(l.src)}</div>
    ${(l.doi || l.url) ? '<a href="' + esc(l.doi ? 'https://doi.org/' + l.doi : l.url) + '" target="_blank" rel="noopener">เปิดต้นฉบับ</a>' : (l.file ? '<span class="meta">ไฟล์: ' + esc(l.file) + '</span>' : '')}
    ${l.abstract ? `<details><summary>บทคัดย่อ</summary><p>${esc(l.abstract)}</p></details>` : ''}
    <label for="n${i}">โน้ตของฉัน (ผลหลัก/ข้อจำกัด/ใช้ตรงไหน)</label><textarea id="n${i}" data-n="${i}" style="min-height:60px">${esc(l.note)}</textarea>
    <div class="row"><button class="sm" data-del="${i}">นำออก</button></div></div>`).join('')}</div>
    ${S.lib.length ? `<div class="row"><button class="pri" id="syn">ให้ AI สรุปภาพรวม + หาช่องว่างงานวิจัย</button><button class="ghost" id="cp">คัดลอกบรรณานุกรม</button></div><div class="out" id="o" hidden></div>` : ''}`;
    el.querySelectorAll('[data-n]').forEach(t => t.oninput = () => { S.lib[t.dataset.n].note = t.value; save(); });
    el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { S.lib.splice(b.dataset.del, 1); save(); updCount(); go(S.step); });
    bind(el);
    const upf = $('#upf', el), upm = $('#upm', el);
    upf.onchange = async () => {
      const f = upf.files[0]; if (!f) return;
      if (f.size > 20e6) { upm.textContent = 'ไฟล์ใหญ่เกิน 20 MB'; upf.value = ''; return; }
      if (!S.p.up_title) { S.p.up_title = f.name.replace(/\.[^.]+$/, ''); $('#f_up_title', el).value = S.p.up_title; }
      if (/\.(txt|md|csv)$/i.test(f.name)) { S.p.up_abs = (await f.text()).slice(0, 6000); $('#f_up_abs', el).value = S.p.up_abs; }
      S.p.up_file = f.name; save(); upm.textContent = 'เลือกไฟล์: ' + f.name;
    };
    $('#upadd', el).onclick = () => {
      const p = S.p, title = (p.up_title || '').trim();
      if (!title) { upm.textContent = 'กรอกชื่อเรื่องก่อน'; return; }
      S.lib.push({ id: 'up:' + Date.now(), title, authors: (p.up_authors || '').split(',').map(s => s.trim()).filter(Boolean), year: parseInt(p.up_year, 10) || '',
        journal: p.up_journal || '', doi: (p.up_doi || '').trim().replace(/^https?:\/\/doi\.org\//, ''), url: '', abstract: p.up_abs || '',
        lang: /[\u0E00-\u0E7F]/.test(title) ? 'th' : 'en', src: 'อัปโหลด', file: p.up_file || '', note: '' });
      ['up_title', 'up_authors', 'up_year', 'up_journal', 'up_doi', 'up_abs', 'up_file'].forEach(k => { delete p[k]; });
      save(); updCount(); toast('เพิ่มเข้าคลังแล้ว'); go(S.step);
    };
    if (S.lib.length) {
      $('#cp', el).onclick = () => navigator.clipboard.writeText(S.lib.map((l, i) => vancouver(l, i + 1)).join('\n')).then(() => toast('คัดลอกแล้ว'), () => toast('คัดลอกไม่ได้'));
      $('#syn', el).onclick = async e => {
        const o = $('#o', el); o.hidden = false;
        const items = S.lib.map((l, i) => `[${i + 1}] ${l.title} (${l.year}) ${l.abstract ? '\nบทคัดย่อ: ' + l.abstract.slice(0, 1200) : '(ไม่มีบทคัดย่อ)'}\nโน้ต: ${l.note}`).join('\n\n');
        await runAI(e.target, o, `${ctx()}\n\nงานวิจัยในคลัง:\n${items}\n\nสรุปเป็นตารางเปรียบเทียบ (ผู้แต่ง/ปี, ประชากร, วิธี, ผลหลัก) ตามด้วยสรุปภาพรวม และช่องว่างองค์ความรู้ที่งานของเรากรอกได้ อ้างอิงด้วยเลข [n] ตามรายการ ห้ามเพิ่มแหล่งอื่น`);
      };
    }
  } },
  { t: 'บทนำ', r: el => {
    const p = S.p, v = x => esc(x || 'ยังไม่ได้กรอก');
    el.innerHTML = `<h2>บทนำ</h2><p class="lead">AI จะนำข้อมูลจากขั้นก่อนหน้ามาเรียบเรียงเป็นบทนำ 3 ย่อหน้า ภาษาวิชาการ</p>
    <div class="tip"><b>ย่อหน้า 1</b> ความสำคัญและสถานการณ์ของปัญหา (พร้อมสถิติ) · <b>ย่อหน้า 2</b> ช่องว่างความรู้ ปัญหาที่ยังแก้ไม่ได้ และงานวิจัยที่เกี่ยวข้อง · <b>ย่อหน้า 3</b> วัตถุประสงค์ ความจำเป็นของการวิจัยและประโยชน์ที่คาดว่าจะได้รับ</div>
    <h3>ข้อมูลที่ใช้เขียน</h3>
    <table><tr><th>หัวข้อ</th><td>${v(p.topic)}</td></tr><tr><th>คำถามวิจัย</th><td>${v(p.question)}</td></tr><tr><th>วัตถุประสงค์</th><td>${v(p.objective)}</td></tr>
    <tr><th>ช่องว่างความรู้</th><td>${v(p.gap)}</td></tr><tr><th>สถิติ 3 ปี</th><td>${v(p.stats)}</td></tr><tr><th>ปัญหาที่ยังแก้ไม่ได้</th><td>${v(p.unsolved)}</td></tr>
    <tr><th>งานในคลัง</th><td>${S.lib.length} รายการ</td></tr></table>
    <div class="warn">ข้อมูลที่ยังไม่ได้กรอกจะเป็นช่องว่าง ___ ให้ผู้วิจัยเติมเอง AI จะไม่แต่งตัวเลขหรือเอกสารอ้างอิง</div>
    <label for="intro">ข้อความบทนำ (แก้ไขได้)</label><textarea id="intro" style="min-height:300px">${esc(S.sections.intro || '')}</textarea>
    <div class="row"><button class="pri" id="wr">ให้ AI เรียบเรียงบทนำ 3 ย่อหน้า</button><button class="ghost" id="pl">ขัดเกลาข้อความที่แก้ไขแล้ว</button></div><div id="im" class="meta"></div>`;
    const ta = $('#intro', el), m = $('#im', el);
    ta.oninput = () => { S.sections.intro = ta.value; save(); };
    const refs = () => S.lib.map((l, i) => `[${i + 1}] ${l.authors.slice(0, 3).join(', ')} (${l.year}). ${l.title}. ${(l.abstract || '').slice(0, 700)}\nโน้ต: ${l.note || '-'}`).join('\n');
    const run = async (btn, prompt) => {
      const old = btn.textContent; btn.disabled = true; btn.textContent = 'กำลังเขียน...'; m.textContent = '';
      try { const r = await ai(prompt); ta.value = String(r); S.sections.intro = ta.value; save(); m.textContent = 'เสร็จแล้ว ตรวจสอบตัวเลขและการอ้างอิงกับต้นฉบับก่อนใช้'; }
      catch (e) { m.textContent = e.message; }
      btn.disabled = false; btn.textContent = old;
    };
    const rules = 'เขียนเป็นภาษาไทยทางวิชาการ ต่อเนื่อง สละสลวย ใช้คำเชื่อมระหว่างย่อหน้า ไม่ใช้หัวข้อย่อยหรือสัญลักษณ์ ใช้ประโยคแบบเล่าเรื่องต่อเนื่อง อ้างอิงด้วยเลข [n] เฉพาะแหล่งที่อยู่ในรายการที่ให้ ห้ามแต่งตัวเลขหรือเอกสารอ้างอิง ถ้าข้อมูลไม่พอให้ใส่ ___';
    $('#wr', el).onclick = e => run(e.target, `${ctx()}\nวัตถุประสงค์: ${p.objective || '-'}\nงานวิจัยในคลัง:\n${refs() || '(ไม่มี)'}\n\nเรียบเรียงบทนำของโครงร่างวิจัยให้ครบ 3 ย่อหน้า ย่อหน้าที่หนึ่ง ความสำคัญและสถานการณ์ของปัญหา ระดับโลก ประเทศ และหน่วยงาน พร้อมสถิติย้อนหลัง 3 ปีที่ผู้ใช้ให้ ย่อหน้าที่สอง ปัญหาที่ยังแก้ไม่ได้ ผลงานวิจัยที่เกี่ยวข้องจากคลัง และช่องว่างความรู้ ย่อหน้าที่สาม ความจำเป็นที่ต้องทำวิจัยนี้ คำถามและวัตถุประสงค์ และประโยชน์ที่คาดว่าจะได้รับ ${rules}`);
    $('#pl', el).onclick = e => { if (!ta.value.trim()) { m.textContent = 'ยังไม่มีข้อความให้ขัดเกลา'; return; } run(e.target, `${ctx()}\nงานวิจัยในคลัง:\n${refs() || '(ไม่มี)'}\n\nขัดเกลาข้อความบทนำต่อไปนี้ให้ต่อเนื่อง สละสลวย เป็นภาษาวิชาการ คงเนื้อหา ตัวเลข และเลขอ้างอิงเดิม จัดเป็น 3 ย่อหน้า ${rules}\n\n${ta.value}`); };
  } },
  { t: 'ระเบียบวิธีวิจัย', r: el => {
    el.innerHTML = `<h2>5. ออกแบบวิธีวิจัย</h2><p class="lead">เลือกรูปแบบการศึกษา กำหนดกลุ่มตัวอย่างและเครื่องมือ</p>
    <label for="f_design">รูปแบบการวิจัย</label><select id="f_design" data-k="design"><option value="">-- เลือก --</option>
    <option>การวิจัยเชิงพรรณนา (Descriptive)</option><option>Cross-sectional analytic</option><option>Case-control</option><option>Cohort</option>
    <option>Quasi-experimental</option><option>Randomized controlled trial</option><option>การวิจัยและพัฒนา (R&D)</option><option>เชิงคุณภาพ (Qualitative)</option><option>Retrospective chart review</option></select><div id="gd"></div>
    <div class="grid2">${field('popn', 'ประชากรและเกณฑ์คัดเข้า', '', 'textarea')}${field('excl', 'เกณฑ์คัดออก', '', 'textarea')}
    ${field('tool', 'เครื่องมือเก็บข้อมูล', 'แบบสอบถาม, แบบบันทึก, เวชระเบียน', 'textarea')}${field('vars', 'ตัวแปรหลัก', '', 'textarea')}</div>
    <h3>คำนวณขนาดตัวอย่าง</h3>
    <div class="grid2"><div><label for="sk">สถานการณ์</label><select id="sk"><option value="prop">ประมาณสัดส่วน (เช่น ความชุก)</option><option value="mean">ประมาณค่าเฉลี่ย</option><option value="p2">เปรียบเทียบ 2 สัดส่วน</option><option value="m2">เปรียบเทียบ 2 ค่าเฉลี่ย</option>
    <option value="ym">สูตร Yamane (ประชากรจำกัด ทราบจำนวน N)</option><optgroup label="คำนวณจากขนาดอิทธิพล (effect size) เหมือน G*Power"><option value="td">t-test 2 กลุ่มอิสระ (d)</option><option value="tp">Paired t-test ก่อน-หลัง (d)</option><option value="an">ANOVA ทางเดียว 3-6 กลุ่ม (f)</option><option value="cr">สหสัมพันธ์ (r)</option><option value="rg">ถดถอยพหุคูณ (f²)</option><option value="chi">ไคสแควร์ (w)</option></optgroup></select></div>
    <div><label for="sa">ระดับนัยสำคัญ (α)</label><select id="sa"><option value="0.05">0.05</option><option value="0.01">0.01</option></select></div></div>
    <div id="sin" class="grid2"></div><div class="meta" id="sh"></div><div class="row"><button class="pri" id="sc">คำนวณ</button><span class="res" id="sr"></span></div>
    <div class="tip">ควรบวกเผื่อสูญหาย/ตอบไม่ครบอีก 10–20% และให้ที่ปรึกษาหรือนักสถิติตรวจสอบก่อนเก็บข้อมูลจริง ค่า p, SD ควรอ้างจากงานในคลัง</div>
    <h3>ออกแบบเครื่องมือวิจัย</h3>
    <div class="grid2"><div><label for="tk">ประเภทเครื่องมือ</label><select id="tk">
    <option value="intervention">เครื่องมือทดลอง: โปรแกรม/นวัตกรรม/สื่อที่ใช้กับกลุ่มทดลอง</option>
    <option value="model">โมเดล/รูปแบบการดูแล (Care model, Clinical pathway, Nursing model)</option>
    <option value="outcome">เครื่องมือวัดผลการทดลอง (แบบวัด/แบบประเมิน)</option>
    <option value="knowledge">แบบทดสอบความรู้ (ถูก-ผิด)</option>
    <option value="questionnaire">แบบสอบถาม (มาตราส่วนประมาณค่า)</option>
    <option value="interview">แนวคำถามสัมภาษณ์เชิงลึก</option>
    <option value="record">แบบบันทึกข้อมูล/เวชระเบียน</option></select></div>
    <div><label for="tn">สิ่งที่ต้องการวัด/สร้าง</label><input id="tn" placeholder="เช่น ความรู้การดูแลเท้าผู้ป่วยเบาหวาน"></div></div>
    <label for="td">รายละเอียดเพิ่มเติม (กลุ่มเป้าหมาย จำนวนครั้ง ระยะเวลา)</label><textarea id="td" style="min-height:70px"></textarea>
    <div class="row"><button class="pri" id="tg">ให้ AI ออกแบบเครื่องมือพร้อมใช้งาน</button></div><div class="out" id="to" hidden></div>
    <h3>รายการข้อคำถามสำหรับตรวจสอบเครื่องมือ (IOC)</h3>
    <div class="tip">พิมพ์ข้อคำถามของเครื่องมือข้อละ 1 บรรทัด หรือให้ AI ดึงจากเครื่องมือที่ออกแบบไว้ แล้วส่งออกเป็นแบบประเมินความสอดคล้อง (IOC) ใน Word ให้ผู้เชี่ยวชาญลงคะแนน</div>
    <label for="qitems">ข้อคำถามของเครื่องมือ (ข้อละบรรทัด)</label><textarea id="qitems" data-k="qitems" style="min-height:160px"></textarea>
    <div class="grid2">${field('nexp', 'จำนวนผู้เชี่ยวชาญ', '5')}${field('qobj', 'วัตถุประสงค์ที่ใช้เทียบความสอดคล้อง', 'เช่น วัดความรู้การดูแลเท้า')}</div>
    <div class="row"><button class="ghost" id="qx">ให้ AI สร้างข้อคำถามจากเครื่องมือของฉัน</button><button class="pri" id="qw">ส่งออกแบบประเมิน IOC (.doc)</button></div><div id="qm" class="meta"></div>
    <h3>ตรวจคุณภาพเครื่องมือ</h3>
    <div class="tip"><b>ความตรง (Validity)</b> ให้ผู้เชี่ยวชาญ 3–5 ท่านให้คะแนนแต่ละข้อ แล้วหาค่า IOC · <b>ความเที่ยง (Reliability)</b> ทดลองใช้กับกลุ่มที่คล้ายกลุ่มจริง 20–30 คน แล้วหาค่าสัมประสิทธิ์แอลฟาของครอนบาค (Cronbach alpha) (ข้อมูล 0/1 ได้ค่าเท่ากับ KR-20)</div>
    <label for="ioc">ส่วนที่ 1 IOC: ข้อละ 1 บรรทัด ใส่คะแนนผู้เชี่ยวชาญ (+1 สอดคล้อง, 0 ไม่แน่ใจ, -1 ไม่สอดคล้อง) คั่นด้วยเว้นวรรคหรือ ,</label>
    <textarea id="ioc" placeholder="1 1 1&#10;1 0 1&#10;0 0 1"></textarea>
    <div class="row"><button class="ghost" id="ic">คำนวณ IOC</button></div><div class="out" id="ir" hidden></div>
    <label for="alp">ส่วนที่ 2 Cronbach alpha: ผู้ตอบ 1 คนต่อ 1 บรรทัด คะแนนแต่ละข้อคั่นด้วยเว้นวรรคหรือ ,</label>
    <textarea id="alp" placeholder="4 5 4 3&#10;3 3 4 3&#10;5 5 5 4&#10;2 3 2 2"></textarea>
    <div class="row"><button class="ghost" id="ac">คำนวณ alpha</button></div><div class="out" id="ar" hidden></div>
    <div class="row"><button class="ghost" id="qg">ให้ AI แนะนำแผนตรวจคุณภาพเครื่องมือของฉัน</button></div><div class="out" id="qo" hidden></div>
    <h3>ระเบียบวิธีวิจัย (ข้อความ)</h3>
    <label for="methodtxt">ข้อความระเบียบวิธีวิจัย พิมพ์เองหรือให้ AI ร่างให้ แล้วแก้ไขได้ (ใช้ในบทที่ 3 ของรูปเล่ม)</label><textarea id="methodtxt" data-s="method" style="min-height:260px"></textarea>
    <div class="row"><button class="ghost" id="go">ให้ AI ร่างระเบียบวิธีวิจัย</button></div>`;
    bind(el);
    guidePanel($('#gd', el), guideFor(S.p.design));
    $('#f_design', el).addEventListener('change', () => guidePanel($('#gd', el), guideFor(S.p.design)));
    const mt = $('#methodtxt', el); mt.value = S.sections.method || ''; mt.oninput = () => { S.sections.method = mt.value; save(); };
    const draftMethod = async (b, prompt) => {
      const old = b.textContent; b.disabled = true; b.textContent = 'กำลังเขียน...';
      try { mt.value = String(await ai(prompt)); S.sections.method = mt.value; save(); toast('ร่างแล้ว ตรวจและแก้ไขในช่องข้อความได้'); }
      catch (err) { toast(err.message); }
      b.disabled = false; b.textContent = old;
    };
    $('#qx', el).onclick = async e => {
      const b = e.target, m = $('#qm', el), old = b.textContent; b.disabled = true; b.textContent = 'กำลังคิด...'; m.textContent = '';
      try {
        const r = await ai(ctx() + '\nเครื่องมือ: ' + (S.p.tool || '-') + '\nตัวแปร: ' + (S.p.vars || '-') + '\nเครื่องมือที่ออกแบบไว้:\n' + ($('#to', el).textContent || '-') + '\n\nสกัดหรือร่างข้อคำถามของเครื่องมือเป็นรายข้อ ข้อละ 1 บรรทัด ไม่ต้องใส่เลขข้อและไม่ต้องมีข้อความอื่น ภาษาไทย');
        S.p.qitems = (S.p.qitems ? S.p.qitems + '\n' : '') + String(r).trim(); $('#qitems', el).value = S.p.qitems; save();
        m.textContent = 'เพิ่มข้อคำถามแล้ว ตรวจและแก้ไขก่อนส่งผู้เชี่ยวชาญ';
      } catch (err) { m.textContent = err.message; }
      b.disabled = false; b.textContent = old;
    };
    $('#qw', el).onclick = () => {
      const q = qList(), m = $('#qm', el);
      if (!q.length) { m.textContent = 'ยังไม่มีข้อคำถาม'; return; }
      const n = Math.min(Math.max(parseInt(S.p.nexp, 10) || 5, 1), 15);
      const head = '<tr><th rowspan="2">ข้อที่</th><th rowspan="2">ข้อคำถาม</th><th colspan="' + n + '">ความเห็นผู้เชี่ยวชาญ (+1 / 0 / -1)</th><th rowspan="2">ข้อเสนอแนะ</th></tr><tr>' + Array.from({ length: n }, (_, i) => '<th>' + (i + 1) + '</th>').join('') + '</tr>';
      const rows = q.map((t, i) => '<tr><td align="center">' + (i + 1) + '</td><td>' + esc(t) + '</td>' + '<td></td>'.repeat(n) + '<td></td></tr>').join('');
      const body = '<p class="cap" style="font-size:18pt">แบบประเมินความสอดคล้องของข้อคำถาม (IOC)</p><p>เรื่อง: ' + esc(S.p.topic || '___') + '</p>'
        + (S.p.qobj ? '<p>วัตถุประสงค์: ' + esc(S.p.qobj) + '</p>' : '')
        + '<p>คำชี้แจง: โปรดพิจารณาว่าแต่ละข้อสอดคล้องกับวัตถุประสงค์หรือไม่ แล้วใส่ +1 (สอดคล้อง) 0 (ไม่แน่ใจ) หรือ -1 (ไม่สอดคล้อง)</p><p> </p><table>' + head + rows + '</table>'
        + '<p> </p><p>ชื่อผู้เชี่ยวชาญ ...................................................... ตำแหน่ง ......................................</p>';
      dl('ioc-form.doc', wordHtml(body, { land: true, title: 'IOC' }), 'application/msword');
      m.textContent = 'ดาวน์โหลดแล้ว';
    };
    const grid = id => $(id, el).value.split('\n').map(l => l.split(/[\s,]+/).filter(Boolean).map(Number)).filter(r => r.length);
    const show = (id, t) => { const o = $(id, el); o.hidden = false; o.textContent = t; S.out[outKey(o)] = t; save(); };
    $('#tg', el).onclick = async e => {
      const k = $('#tk', el), label = k.options[k.selectedIndex].text, o = $('#to', el); o.hidden = false;
      await runAI(e.target, o, ctx() + '\nประเภทเครื่องมือ: ' + label + '\nสิ่งที่ต้องการวัด/สร้าง: ' + $('#tn', el).value + '\nรายละเอียด: ' + $('#td', el).value + '\n\nออกแบบเครื่องมือฉบับพร้อมนำไปใช้จริง ภาษาไทย ประกอบด้วยหัวข้อตามลำดับ ได้แก่ ชื่อและวัตถุประสงค์ เนื้อหาเต็ม วิธีใช้ ข้อควรระวัง โดยถ้าเป็นแบบวัดให้เขียนข้อคำถามครบทุกข้อ พร้อมตัวเลือก เกณฑ์ให้คะแนน และการแปลผล ถ้าเป็นโมเดล/รูปแบบการดูแลให้เขียนเป็น ชื่อโมเดล กรอบแนวคิดหรือทฤษฎีที่รองรับ (ให้ผู้วิจัยตรวจสอบต้นฉบับ) องค์ประกอบของโมเดล ขั้นตอนการดำเนินงานตามลำดับ บทบาทผู้เกี่ยวข้อง ตัวชี้วัดผลลัพธ์ และเกณฑ์ประเมินความเหมาะสมโดยผู้เชี่ยวชาญ ถ้าเป็นโปรแกรมทดลองให้เขียนเป็นกิจกรรมรายครั้ง ระยะเวลา อุปกรณ์ ผู้ดำเนินการ และแบบตรวจสอบความครบถ้วนของการดำเนินการ อีกข้อคือถ้าแนะนำเครื่องมือมาตรฐานที่มีอยู่แล้ว ให้ระบุชื่อเครื่องมือและบอกให้ผู้วิจัยตรวจสอบต้นฉบับและขออนุญาตใช้ อย่าแต่งเอกสารอ้างอิงเอง');
    };
    $('#ic', el).onclick = () => {
      const g = grid('#ioc');
      if (!g.length || g.some(r => r.length !== g[0].length || r.some(v => ![-1, 0, 1].includes(v)))) return show('#ir', 'กรอกให้ถูกต้อง: ทุกบรรทัดมีจำนวนผู้เชี่ยวชาญเท่ากัน และใช้ได้เฉพาะ -1, 0, 1');
      const m = g.map(r => r.reduce((a, b) => a + b, 0) / r.length);
      const lines = m.map((v, i) => 'ข้อ ' + (i + 1) + ': IOC = ' + v.toFixed(2) + ' ' + (v >= 0.5 ? 'ผ่าน' : 'ควรปรับปรุง'));
      show('#ir', lines.join('\n') + '\nค่าเฉลี่ยทั้งฉบับ = ' + (m.reduce((a, b) => a + b, 0) / m.length).toFixed(2) + ' (เกณฑ์ผ่านรายข้อ ≥ 0.50)');
    };
    $('#ac', el).onclick = () => {
      const g = grid('#alp'), n = g.length, k = n ? g[0].length : 0;
      if (n < 3 || k < 2 || g.some(r => r.length !== k || r.some(Number.isNaN))) return show('#ar', 'ต้องมีผู้ตอบอย่างน้อย 3 คน อย่างน้อย 2 ข้อ และทุกบรรทัดมีจำนวนข้อเท่ากัน');
      const vr = a => { const mu = a.reduce((x, y) => x + y, 0) / a.length; return a.reduce((x, y) => x + (y - mu) ** 2, 0) / (a.length - 1); };
      const tot = vr(g.map(r => r.reduce((x, y) => x + y, 0)));
      if (tot === 0) return show('#ar', 'คะแนนรวมของทุกคนเท่ากัน คำนวณไม่ได้');
      let sum = 0; const items = [];
      for (let j = 0; j < k; j++) sum += vr(g.map(r => r[j]));
      const a = (k / (k - 1)) * (1 - sum / tot);
      for (let j = 0; j < k; j++) {
        const s = sum - vr(g.map(r => r[j])), t2 = vr(g.map(r => r.reduce((x, y) => x + y, 0) - r[j]));
        items.push(k > 2 && t2 > 0 ? ((k - 1) / (k - 2)) * (1 - s / t2) : NaN);
      }
      const lv = a >= 0.9 ? 'ดีมาก' : a >= 0.7 ? 'ยอมรับได้ (≥ 0.70)' : 'ต่ำกว่าเกณฑ์ ควรปรับข้อคำถาม';
      const itl = items.map((v, i) => 'ข้อ ' + (i + 1) + ': ' + (Number.isNaN(v) ? '-' : v.toFixed(3))).join('\n');
      show('#ar', 'Cronbach alpha = ' + a.toFixed(3) + ' (' + lv + ') จาก ' + n + ' คน ' + k + ' ข้อ\nalpha เมื่อตัดข้อนั้นออก:\n' + itl);
    };
    $('#qg', el).onclick = async e => {
      const o = $('#qo', el); o.hidden = false;
      await runAI(e.target, o, ctx() + '\nเครื่องมือ: ' + (S.p.tool || $('#tn', el).value || '-') + '\nแนะนำแผนตรวจคุณภาพเครื่องมือ: ความตรงเชิงเนื้อหา (IOC/CVI จำนวนผู้เชี่ยวชาญ คุณสมบัติ) ความตรงเชิงโครงสร้าง ความเที่ยง (Cronbach alpha, KR-20, test-retest, inter-rater/Kappa เลือกให้เหมาะกับเครื่องมือชนิดนี้) การทดลองใช้ (pilot) กลุ่มและขนาด เกณฑ์ผ่าน และวิธีเขียนรายงานในบทที่ 3 พร้อมตัวอย่างประโยค ใช้ช่องว่าง ___ แทนตัวเลขที่ยังไม่มี');
    };
    const F = { prop: [['p', 'สัดส่วนที่คาด (0-1)', .5], ['d', 'ความคลาดเคลื่อนที่ยอมรับ (เช่น 0.05)', .05]], mean: [['sd', 'SD ที่คาด', 10], ['d', 'ความคลาดเคลื่อนที่ยอมรับ', 2]],
      p2: [['p1', 'สัดส่วนกลุ่ม 1', .4], ['p2', 'สัดส่วนกลุ่ม 2', .2], ['power', 'อำนาจการทดสอบ (80 หรือ 90)', 80]], m2: [['sd', 'SD รวม', 10], ['d', 'ผลต่างค่าเฉลี่ยที่ต้องการตรวจพบ', 5], ['power', 'อำนาจการทดสอบ (80 หรือ 90)', 80]],
      ym: [['N', 'จำนวนประชากรทั้งหมด (N)', 500], ['es', 'ความคลาดเคลื่อนที่ยอมรับได้ (e) เช่น 0.05', 0.05]],
      td: [['es', 'Cohen d', .5], ['power', 'อำนาจการทดสอบ (80 หรือ 90)', 80]], tp: [['es', 'Cohen d ของผลต่างก่อน-หลัง', .5], ['power', 'อำนาจการทดสอบ (80 หรือ 90)', 80]],
      an: [['es', 'Cohen f', .25], ['k', 'จำนวนกลุ่ม (3-6)', 3], ['power', 'อำนาจการทดสอบ (80 หรือ 90)', 80]], cr: [['es', 'ค่า r ที่ต้องการตรวจพบ (0-1)', .3], ['power', 'อำนาจการทดสอบ (80 หรือ 90)', 80]],
      rg: [['es', 'f²', .15], ['u', 'จำนวนตัวแปรทำนาย (1-5)', 5], ['power', 'อำนาจการทดสอบ (80 หรือ 90)', 80]], chi: [['es', 'Cohen w', .3], ['df', 'df (1-5)', 2], ['power', 'อำนาจการทดสอบ (80 หรือ 90)', 80]] };
    const HINT = { td: 'd: เล็ก 0.2 / กลาง 0.5 / ใหญ่ 0.8', tp: 'd: เล็ก 0.2 / กลาง 0.5 / ใหญ่ 0.8', an: 'f: เล็ก 0.10 / กลาง 0.25 / ใหญ่ 0.40', cr: 'r: เล็ก 0.1 / กลาง 0.3 / ใหญ่ 0.5',
      rg: 'f²: เล็ก 0.02 / กลาง 0.15 / ใหญ่ 0.35', chi: 'w: เล็ก 0.1 / กลาง 0.3 / ใหญ่ 0.5 (df = (แถว-1)×(คอลัมน์-1) หรือ จำนวนกลุ่ม-1)' };
    HINT.ym = 'Yamane: n = N / (1 + N·e²) ที่ความเชื่อมั่น 95% e = 0.05 คือคลาดเคลื่อนได้ ±5%';
    const UNIT = { ym: ' คน (รวมทั้งหมด)', p2: ' ต่อกลุ่ม', m2: ' ต่อกลุ่ม', td: ' ต่อกลุ่ม', tp: ' คู่', an: ' รวมทุกกลุ่ม' };
    const inp = () => {
      const k0 = $('#sk', el).value;
      $('#sin', el).innerHTML = F[k0].map(([k, l, v]) => '<div><label for="s_' + k + '">' + l + '</label><input id="s_' + k + '" type="number" step="any" value="' + v + '"></div>').join('');
      $('#sr', el).textContent = '';
      $('#sh', el).textContent = HINT[k0] ? HINT[k0] + (k0 === 'ym' ? ' · ใช้ประมาณสัดส่วนหรือความชุกเท่านั้น ต้องทราบจำนวนประชากรทั้งหมด และไม่ได้คำนึงถึงอำนาจการทดสอบ' : ' · ค่า effect size ควรอ้างจากงานในคลังหรือค่าต่ำสุดที่สำคัญทางคลินิก (ถ้าไม่ทราบใช้ค่ากลาง) · เป็นค่าประมาณ ตรวจซ้ำด้วย G*Power') : '';
    };
    $('#sk', el).onchange = inp; inp();
    $('#sc', el).onclick = () => {
      const k = $('#sk', el).value, v = { alpha: $('#sa', el).value };
      for (const [f] of F[k]) v[f] = parseFloat($('#s_' + f, el).value);
      v.power = String(v.power);
      const bad = F[k].some(([f]) => f !== 'power' && !(v[f] > 0)) || (['prop', 'p2'].includes(k) && [v.p, v.p1, v.p2].some(x => x !== undefined && (x <= 0 || x >= 1))) || (k === 'p2' && v.p1 === v.p2) || (k === 'cr' && v.es >= 1) || (k === 'an' && !(v.k >= 3 && v.k <= 6)) || (k === 'rg' && !(v.u >= 1 && v.u <= 5)) || (k === 'chi' && !(v.df >= 1 && v.df <= 5)) || (k === 'ym' && !(v.N >= 1 && v.es > 0 && v.es < 1));
      if (bad) { $('#sr', el).textContent = 'กรอกค่าให้ถูกต้อง'; return; }
      const n = sampleSize(k, v);
      $('#sr', el).textContent = 'n = ' + n + (UNIT[k] || '') + ' (เผื่อสูญหาย 15% ≈ ' + ceil(n / 0.85) + ')';
      S.p.sample = $('#sr', el).textContent; save();
    };
    $('#go', el).onclick = async e => { await draftMethod(e.target, ctx() + '\nประชากร: ' + S.p.popn + '\nเกณฑ์คัดออก: ' + S.p.excl + '\nเครื่องมือ: ' + S.p.tool + '\nขนาดตัวอย่าง: ' + (S.p.sample || '-') + '\nร่างหัวข้อระเบียบวิธีวิจัย: รูปแบบ ประชากร การสุ่ม ตัวแปร เครื่องมือและการตรวจคุณภาพ ขั้นตอนเก็บข้อมูล ข้อจำกัด'); };
  } },
  { t: 'จริยธรรม & เก็บข้อมูล', r: el => {
    el.innerHTML = [
      '<h2>6. จริยธรรมการวิจัยและการเก็บข้อมูล</h2><p class="lead">งานวิจัยในคนต้องผ่านคณะกรรมการจริยธรรมการวิจัยของโรงพยาบาลก่อนเก็บข้อมูล</p>',
      '<div class="warn"><b>ห้ามเก็บข้อมูลก่อนได้รับอนุมัติ</b> ติดต่อฝ่ายวิจัย/IRB ของโรงพยาบาลเพื่อขอแบบฟอร์มและรอบประชุมที่ถูกต้อง</div>',
      '<h3>รายการเอกสารที่ต้องเตรียม</h3><div id="chk"></div>',
      '<h3>ข้อควรปฏิบัติ</h3><ul><li>ไม่ใส่ชื่อ/HN/เลขบัตรในไฟล์ข้อมูล ใช้รหัสแทนและเก็บตารางรหัสแยก</li><li>ตามกฎหมาย PDPA เก็บข้อมูลเท่าที่จำเป็น ใส่รหัสป้องกันไฟล์</li><li>ออกแบบตารางบันทึกข้อมูล (Excel) หนึ่งแถว = หนึ่งผู้ร่วมวิจัย หนึ่งคอลัมน์ = หนึ่งตัวแปร ใช้รหัสตัวเลขสม่ำเสมอ</li><li>ทดสอบเครื่องมือกับกลุ่มเล็ก (pilot) 10–30 คนก่อน</li><li>ตรวจข้อมูลซ้ำ/หายไปก่อนวิเคราะห์</li></ul>',
      '<div class="row"><button class="ghost" id="go">ให้ AI ร่างข้อความขอเข้าร่วมวิจัย (Information sheet)</button></div><div class="out" id="o" hidden></div>'
    ].join('\n');
    const items = ['โครงร่างวิจัยฉบับสมบูรณ์', 'เอกสารชี้แจงผู้เข้าร่วมวิจัย', 'ใบยินยอม (หรือขอยกเว้นกรณี chart review)', 'เครื่องมือเก็บข้อมูลทุกชุด', 'ประวัติและใบรับรองอบรมจริยธรรม (GCP/CITI) ของผู้วิจัย', 'หนังสืออนุญาตจากหัวหน้าหน่วยงาน'];
    S.p.chk = S.p.chk || {};
    $('#chk', el).innerHTML = items.map((t, i) => '<label style="font-weight:400"><input type="checkbox" data-c="' + i + '" style="width:auto"' + (S.p.chk[i] ? ' checked' : '') + '> ' + t + '</label>').join('');
    el.querySelectorAll('[data-c]').forEach(c => c.onchange = () => { S.p.chk[c.dataset.c] = c.checked; save(); });
    $('#go', el).onclick = async e => { const o = $('#o', el); o.hidden = false; await runAI(e.target, o, ctx() + '\nร่างเอกสารชี้แจงผู้เข้าร่วมวิจัยภาษาไทยที่อ่านง่าย: วัตถุประสงค์ ขั้นตอน ความเสี่ยง ประโยชน์ การรักษาความลับ สิทธิถอนตัว ช่องทางติดต่อ (ใช้ช่องว่างให้กรอก)'); };
  } },
  { t: 'วิเคราะห์สถิติ', r: el => {
    el.innerHTML = [
      '<h2>7. เลือกสถิติวิเคราะห์</h2><p class="lead">ตอบ 3 คำถามเพื่อดูสถิติที่เหมาะสม</p>',
      '<div class="grid2"><div><label for="t1">เป้าหมาย</label><select id="t1"><option value="d">บรรยายลักษณะข้อมูล</option><option value="c">เปรียบเทียบกลุ่ม</option><option value="r">หาความสัมพันธ์</option></select></div>',
      '<div><label for="t2">ชนิดตัวแปรผลลัพธ์</label><select id="t2"><option value="num">ตัวเลขต่อเนื่อง (เช่น ความดัน)</option><option value="cat">กลุ่ม/ใช่-ไม่ใช่</option></select></div>',
      '<div id="t3w"><label for="t3">จำนวน/ลักษณะกลุ่ม</label><select id="t3"><option value="2i">2 กลุ่มอิสระ</option><option value="2p">2 กลุ่มคู่ (ก่อน-หลัง)</option><option value="3">3 กลุ่มขึ้นไป</option></select></div>',
      '<div><label for="t4">การแจกแจงปกติ?</label><select id="t4"><option value="y">ปกติ / n ≥ 30 ต่อกลุ่ม</option><option value="n">ไม่ปกติ / n น้อย</option></select></div></div>',
      '<div class="out" id="ans"></div>',
      '<h3>ข้อควรจำ</h3><ul><li>รายงานทั้งค่า p และช่วงเชื่อมั่น 95% (95% CI) ไม่ใช่แค่ p &lt; 0.05</li><li>โปรแกรมฟรี: jamovi, JASP, R; หรือ Excel สำหรับสถิติพื้นฐาน</li><li>ผลสำคัญทางสถิติ ≠ สำคัญทางคลินิก</li></ul>',
      '<div class="row"><button class="ghost" id="go">ให้ AI ร่างแผนวิเคราะห์ข้อมูล</button></div><div class="out" id="o" hidden></div>'
    ].join('\n');
    const upd = () => {
      const g = $('#t1', el).value, y = $('#t2', el).value, c = $('#t3', el).value, n = $('#t4', el).value === 'y'; let a;
      if (g === 'd') a = y === 'num' ? (n ? 'ค่าเฉลี่ย ± SD' : 'มัธยฐาน (IQR) หรือ min-max') : 'ความถี่ และร้อยละ';
      else if (g === 'r') a = y === 'num' ? (n ? 'Pearson correlation / Linear regression' : 'Spearman correlation') : 'Chi-square / Odds ratio / Logistic regression';
      else if (y === 'cat') a = c === '2p' ? 'McNemar test' : 'Chi-square test (ถ้า expected count < 5 ใช้ Fisher\'s exact)';
      else if (c === '2i') a = n ? 'Independent t-test' : 'Mann-Whitney U test';
      else if (c === '2p') a = n ? 'Paired t-test' : 'Wilcoxon signed-rank test';
      else a = n ? 'One-way ANOVA (+ post hoc)' : 'Kruskal-Wallis test';
      $('#ans', el).textContent = 'แนะนำ: ' + a; $('#t3w', el).style.opacity = g === 'c' && y === 'num' || g === 'c' ? 1 : .4;
    };
    ['t1', 't2', 't3', 't4'].forEach(i => $('#' + i, el).onchange = upd); upd();
    $('#go', el).onclick = async e => { const o = $('#o', el); o.hidden = false; await runAI(e.target, o, ctx() + '\nตัวแปร: ' + S.p.vars + '\nร่างแผนวิเคราะห์ข้อมูล: สถิติบรรยาย สถิติอนุมาน ตามวัตถุประสงค์แต่ละข้อ และการตรวจ assumption'); };
  } },
  { t: 'การกระจายตัวของข้อมูล', r: el => {
    el.innerHTML = [
      '<h2>8. การวัดการกระจายตัวของข้อมูล</h2><p class="lead">อัปโหลดไฟล์ข้อมูลของคุณเพื่อดูค่ากลาง การกระจาย และทดสอบว่าการแจกแจงเป็นปกติหรือไม่ ก่อนเลือกสถิติอนุมาน</p>',
      '<div class="warn">ไฟล์ถูกอ่านในเบราว์เซอร์เครื่องนี้ ไม่ส่งไปที่ใด ห้ามมีชื่อ เลขบัตร หรือ HN ผู้ป่วยในไฟล์ ไฟล์ .xlsx ให้ Save As เป็น CSV UTF-8 ก่อน</div>',
      '<label for="dsf">ไฟล์ข้อมูล (CSV, TSV, TXT หรือ .xls ที่ส่งออกจากเว็บนี้ แถวแรกเป็นชื่อตัวแปร)</label><input type="file" id="dsf" accept=".csv,.tsv,.txt,.xls,.htm,.html">',
      '<div class="meta" id="dsm"></div><div class="tscroll" id="dsr"></div><div id="dsv"></div>',
      '<div class="row"><button class="ghost" id="dsa">ให้ AI อธิบายผลและแนะนำสถิติ</button><button class="pri" id="dst">ส่งเข้าตารางผลการวิจัย</button></div><div class="out" id="dso" hidden></div>'
    ].join('\n');
    const COLS = ['ตัวแปร', 'n', 'Mean ± SD', 'Median (Q1–Q3)', 'Min–Max', 'Skewness', 'Kurtosis', 'การแจกแจง'];
    const f2 = x => Number.isFinite(x) ? x.toFixed(2) : '-';
    const describe = (name, a) => {
      const n = a.length, s = a.slice().sort((x, y) => x - y), m = a.reduce((x, y) => x + y, 0) / n;
      const q = f => { const i = (n - 1) * f, l = Math.floor(i); return s[l] + (s[Math.min(l + 1, n - 1)] - s[l]) * (i - l); };
      const sd = n > 1 ? Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (n - 1)) : NaN;
      let sk = NaN, ku = NaN, dist = 'n น้อยเกินไปที่จะทดสอบ';
      if (n > 3 && !(sd > 0)) dist = 'ค่าคงที่';
      else if (n > 3) {
        sk = n / ((n - 1) * (n - 2)) * a.reduce((x, y) => x + ((y - m) / sd) ** 3, 0);
        ku = n * (n + 1) / ((n - 1) * (n - 2) * (n - 3)) * a.reduce((x, y) => x + ((y - m) / sd) ** 4, 0) - 3 * (n - 1) ** 2 / ((n - 2) * (n - 3));
        if (n >= 8) {
          const se = Math.sqrt(6 * n * (n - 1) / ((n - 2) * (n + 1) * (n + 3))), sek = 2 * se * Math.sqrt((n * n - 1) / ((n - 3) * (n + 5))), lim = n < 50 ? 1.96 : 3.29;
          const ok = n > 300 ? Math.abs(sk) <= 2 && Math.abs(ku) <= 7 : Math.abs(sk / se) < lim && Math.abs(ku / sek) < lim;
          dist = ok ? 'ใกล้เคียงปกติ' : 'ไม่ปกติ';
        }
      }
      return [name, String(n), f2(m) + ' ± ' + f2(sd), f2(q(0.5)) + ' (' + f2(q(0.25)) + '–' + f2(q(0.75)) + ')', f2(s[0]) + '–' + f2(s[n - 1]), f2(sk), f2(ku), dist];
    };
    const analyze = rows => {
      const out = [], skipped = [];
      rows[0].forEach((h, c) => {
        const name = h || ('คอลัมน์ ' + (c + 1));
        const raw = rows.slice(1).map(r => String(r[c] == null ? '' : r[c]).replace(/,/g, '').trim()).filter(x => x !== '');
        const nums = raw.map(Number).filter(Number.isFinite);
        if (raw.length < 3 || nums.length < raw.length * 0.8) skipped.push(name); else out.push(describe(name, nums));
      });
      return { out, skipped };
    };
    const draw = () => {
      const box = $('#dsr', el), adv = $('#dsv', el), d = S.disp || [];
      box.replaceChildren(); adv.replaceChildren(); $('#dsm', el).textContent = S.dispNote || '';
      if (!d.length) { box.append(mk('div', { className: 'tip', textContent: 'ยังไม่มีผล อัปโหลดไฟล์เพื่อเริ่ม' })); return; }
      const t = mk('table', { className: 'dtab' });
      t.append(mk('tr', {}, ...COLS.map(c => mk('th', { textContent: c }))));
      d.forEach(r => t.append(mk('tr', {}, ...r.map(c => mk('td', { textContent: c })))));
      box.append(t);
      const ok = d.filter(r => r[7] === 'ใกล้เคียงปกติ').length, bad = d.filter(r => r[7] === 'ไม่ปกติ').length;
      adv.append(mk('div', { className: 'tip', textContent: 'ใกล้เคียงปกติ ' + ok + ' ตัวแปร, ไม่ปกติ ' + bad + ' ตัวแปร · ตัวแปรปกติรายงาน Mean ± SD และใช้ t-test, ANOVA, Pearson · ตัวแปรไม่ปกติรายงาน Median (IQR) และใช้ Mann-Whitney U, Wilcoxon, Kruskal-Wallis, Spearman · เกณฑ์: n < 50 ใช้ |z| < 1.96, n 50-300 ใช้ |z| < 3.29, n > 300 ใช้ |skew| ≤ 2 และ |kurtosis| ≤ 7 ควรดูกราฟ histogram ร่วมด้วย' }));
    };
    $('#dsf', el).onchange = async e => {
      const f = e.target.files[0]; if (!f) return; const m = $('#dsm', el);
      try {
        if (f.size > 5e6) throw new Error('ไฟล์ใหญ่เกิน 5 MB');
        const txt = (await f.text()).replace(/^\uFEFF/, '');
        if (/^PK/.test(txt)) throw new Error('อ่านไฟล์ .xlsx ตรงๆ ไม่ได้ ให้ Save As เป็น CSV UTF-8 แล้วอัปโหลดใหม่');
        const rows = (/<table/i.test(txt) ? htmlTables(txt)[0] : parseDelim(txt)) || [];
        if (rows.length < 4) throw new Error('ข้อมูลน้อยเกินไป ต้องมีชื่อตัวแปรและอย่างน้อย 3 แถว');
        const r = analyze(rows);
        if (!r.out.length) throw new Error('ไม่พบคอลัมน์ที่เป็นตัวเลข');
        S.disp = r.out;
        S.dispNote = f.name + ' · ' + (rows.length - 1) + ' แถว' + (r.skipped.length ? ' · ข้ามคอลัมน์ที่ไม่ใช่ตัวเลข: ' + r.skipped.join(', ') : '');
        save(); draw();
      } catch (err) { $('#dsm', el).textContent = err.message; }
      e.target.value = '';
    };
    $('#dst', el).onclick = () => {
      if (!(S.disp || []).length) { $('#dsm', el).textContent = 'ยังไม่มีผลให้ส่งเข้าตาราง'; return; }
      S.tables.push({ title: 'ตารางที่ ' + (S.tables.length + 1) + ' สถิติบรรยายและการแจกแจงของตัวแปร', cols: COLS.slice(), rows: S.disp.map(r => r.slice()) });
      save(); toast('เพิ่มเข้าตารางผลการวิจัยแล้ว');
    };
    $('#dsa', el).onclick = e => {
      if (!(S.disp || []).length) { $('#dsm', el).textContent = 'อัปโหลดไฟล์ก่อน'; return; }
      const o = $('#dso', el); o.hidden = false;
      const txt = [COLS.join(' | ')].concat(S.disp.map(r => r.join(' | '))).join('\n');
      return runAI(e.target, o, ctx() + '\nวัตถุประสงค์: ' + (S.p.objective || '-') + '\nตัวแปร: ' + (S.p.vars || '-') + '\n\nผลสถิติบรรยายจากข้อมูลจริง:\n' + txt + '\n\nอธิบายเป็นภาษาไทยง่ายๆ ว่าแต่ละตัวแปรแจกแจงอย่างไร ควรรายงานด้วยค่าอะไร และแนะนำสถิติอนุมานที่เหมาะสมกับวัตถุประสงค์ ใช้เฉพาะตัวเลขในตาราง ห้ามแต่งตัวเลข');
    };
    draw();
  } },
  { t: 'ตารางผลการวิจัย', r: el => {
    const TPL = {
      gen: ['ข้อมูลทั่วไปของกลุ่มตัวอย่าง', ['ข้อมูล', 'จำนวน (คน)', 'ร้อยละ']],
      cmp: ['เปรียบเทียบระหว่าง 2 กลุ่ม', ['ตัวแปร', 'กลุ่มที่ 1 (Mean ± SD)', 'กลุ่มที่ 2 (Mean ± SD)', 'ผลต่าง (95% CI)', 'p-value']],
      pre: ['เปรียบเทียบก่อนและหลัง', ['ตัวแปร', 'ก่อน (Mean ± SD)', 'หลัง (Mean ± SD)', 'ผลต่าง (95% CI)', 'p-value']],
      blank: ['ผลการวิจัย', ['รายการ', 'ค่าที่ 1', 'ค่าที่ 2']]
    };
    el.innerHTML = [
      '<h2>9. ตารางผลการวิจัย</h2><p class="lead">สร้างตารางสรุปผลจากข้อมูลจริงของคุณ ส่งออกเป็น Excel หรืออัปโหลดตารางที่มีอยู่แล้วเข้ามาแก้ไขต่อได้ ทุกตารางจะอยู่ในบทที่ 4 ของรูปเล่ม</p>',
      '<div class="warn">กรอกเฉพาะตัวเลขจริงจากการวิเคราะห์ข้อมูลของคุณ ระบบไม่สร้างตัวเลขให้</div>',
      '<div class="row"><select id="tpl" aria-label="แม่แบบตาราง"><option value="gen">แม่แบบ: ข้อมูลทั่วไป (จำนวน/ร้อยละ)</option><option value="cmp">แม่แบบ: เปรียบเทียบ 2 กลุ่ม</option><option value="pre">แม่แบบ: ก่อน-หลัง</option><option value="blank">ตารางเปล่า</option></select><button class="pri" id="tadd">+ เพิ่มตาราง</button></div>',
      '<label for="tup">อัปโหลดผลการวิจัย (CSV, TSV, .xls ที่ส่งออกจากเว็บนี้ หรือไฟล์ HTML) ไฟล์ .xlsx ให้บันทึกเป็น CSV ก่อน</label><input type="file" id="tup" accept=".csv,.tsv,.txt,.xls,.htm,.html">',
      '<div class="meta" id="tm"></div><div id="tbs"></div>',
      '<div class="row"><button class="pri" id="tx">ส่งออกเป็น Excel (.xls)</button></div>',
      '<h3>ข้อความบรรยายผลการวิจัย</h3><div class="row"><button class="ghost" id="tai">ให้ AI เขียนบรรยายผลจากตาราง</button></div>',
      '<label for="restxt">ข้อความผลการวิจัย (แก้ไขได้ ใช้ในบทที่ 4)</label><textarea id="restxt" data-s="result" style="min-height:200px"></textarea>'
    ].join('\n');
    const box = $('#tbs', el), tm = $('#tm', el), rs = $('#restxt', el);
    rs.value = S.sections.result || ''; rs.oninput = () => { S.sections.result = rs.value; save(); };
    const draw = () => {
      box.replaceChildren();
      if (!S.tables.length) { box.append(mk('div', { className: 'warn', textContent: 'ยังไม่มีตาราง เลือกแม่แบบแล้วกด "เพิ่มตาราง" หรืออัปโหลดไฟล์' })); return; }
      S.tables.forEach((t, ti) => {
        const tt = mk('input', { value: t.title, placeholder: 'ชื่อตาราง' }); tt.setAttribute('aria-label', 'ชื่อตาราง');
        tt.oninput = () => { t.title = tt.value; save(); };
        const tbl = mk('table'), hr = mk('tr');
        t.cols.forEach((c, ci) => {
          const i = mk('input', { value: c }); i.setAttribute('aria-label', 'หัวคอลัมน์ ' + (ci + 1)); i.style.fontWeight = '700';
          i.oninput = () => { t.cols[ci] = i.value; save(); }; hr.append(mk('th', {}, i));
        });
        tbl.append(hr);
        t.rows.forEach((r, ri) => {
          const tr = mk('tr');
          r.forEach((v, ci) => {
            const i = mk('input', { value: v }); i.setAttribute('aria-label', 'แถว ' + (ri + 1) + ' คอลัมน์ ' + (ci + 1));
            i.oninput = () => { r[ci] = i.value; save(); }; tr.append(mk('td', {}, i));
          });
          tbl.append(tr);
        });
        const act = (label, fn) => mk('button', { className: 'sm', textContent: label, onclick: () => { fn(); save(); draw(); } });
        box.append(mk('div', { className: 'item tbl' }, tt, mk('div', { className: 'tscroll' }, tbl), mk('div', { className: 'row' },
          act('+ แถว', () => t.rows.push(t.cols.map(() => ''))),
          act('+ คอลัมน์', () => { t.cols.push('คอลัมน์ใหม่'); t.rows.forEach(r => r.push('')); }),
          act('ลบแถวสุดท้าย', () => { if (t.rows.length > 1) t.rows.pop(); }),
          act('ลบคอลัมน์สุดท้าย', () => { if (t.cols.length > 1) { t.cols.pop(); t.rows.forEach(r => r.pop()); } }),
          act('ลบตาราง', () => { if (confirm('ลบตารางนี้?')) S.tables.splice(ti, 1); }))));
      });
    };
    $('#tadd', el).onclick = () => {
      const [name, cols] = TPL[$('#tpl', el).value];
      S.tables.push({ title: 'ตารางที่ ' + (S.tables.length + 1) + ' ' + name, cols: cols.slice(), rows: [0, 1, 2].map(() => cols.map(() => '')) });
      save(); draw();
    };
    const toTable = (rows, name) => {
      let title = name;
      if (rows.length > 1 && rows[0].length === 1 && rows[1].length > 1) title = rows.shift()[0] || name;
      const w = Math.min(Math.max(...rows.map(r => r.length)), 30), fix = r => Array.from({ length: w }, (_, i) => r[i] || '');
      return { title, cols: fix(rows[0]), rows: rows.slice(1, 201).map(fix) };
    };
    $('#tup', el).onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try {
        if (f.size > 5e6) throw new Error('ไฟล์ใหญ่เกิน 5 MB');
        const txt = (await f.text()).replace(/^\uFEFF/, '');
        if (/^(PK|\uFFFD)/.test(txt)) throw new Error('อ่านไฟล์ Excel แบบไบนารี/.xlsx ตรงๆ ไม่ได้ ให้เปิดใน Excel แล้ว Save As เป็น CSV UTF-8 แล้วอัปโหลดใหม่');
        const base = f.name.replace(/\.[^.]+$/, '');
        const found = (/<table/i.test(txt) ? htmlTables(txt) : [parseDelim(txt)]).filter(r => r.length && r[0].length);
        if (!found.length) throw new Error('ไม่พบข้อมูลตารางในไฟล์');
        found.forEach(rows => S.tables.push(toTable(rows, found.length > 1 ? base + ' (' + (S.tables.length + 1) + ')' : base)));
        save(); draw(); tm.textContent = 'นำเข้า ' + found.length + ' ตารางแล้ว ตรวจความถูกต้องก่อนใช้';
      } catch (err) { tm.textContent = err.message; }
      e.target.value = '';
    };
    $('#tx', el).onclick = () => {
      if (!S.tables.length) { tm.textContent = 'ยังไม่มีตารางให้ส่งออก'; return; }
      const body = S.tables.map(t => '<table border="1"><tr><td colspan="' + t.cols.length + '"><b>' + esc(t.title) + '</b></td></tr><tr>' + t.cols.map(c => '<th>' + esc(c) + '</th>').join('') + '</tr>'
        + t.rows.map(r => '<tr>' + r.map(c => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') + '</table><br>').join('');
      dl('research-results.xls', '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="utf-8"></head><body>' + body + '</body></html>', 'application/vnd.ms-excel');
      tm.textContent = 'ดาวน์โหลดแล้ว (Excel อาจเตือนเรื่องรูปแบบไฟล์ ให้กดเปิดได้)';
    };
    $('#tai', el).onclick = async e => {
      if (!S.tables.length) { tm.textContent = 'เพิ่มตารางก่อน'; return; }
      const b = e.target, old = b.textContent; b.disabled = true; b.textContent = 'กำลังเขียน...'; tm.textContent = '';
      try {
        rs.value = String(await ai(ctx() + '\n\nตารางผลการวิจัย:\n' + tablesText() + '\n\nเขียนบรรยายผลการวิจัยเป็นภาษาไทยทางวิชาการ อ้างถึงตารางตามชื่อ ใช้เฉพาะตัวเลขที่อยู่ในตาราง ห้ามแต่งตัวเลขหรือสรุปเกินข้อมูล ช่องที่ว่างให้ใส่ ___'));
        S.sections.result = rs.value; save(); tm.textContent = 'เขียนแล้ว ตรวจให้ตรงกับตารางก่อนใช้';
      } catch (err) { tm.textContent = err.message; }
      b.disabled = false; b.textContent = old;
    };
    draw();
  } },
  { t: 'เขียนรายงาน & ส่งออก', r: el => {
    const secs = [['intro', 'บทนำ (ความเป็นมา/เหตุผล)'], ['lit', 'การทบทวนวรรณกรรม'], ['method', 'วิธีการวิจัย'], ['result', 'ผลการวิจัย'], ['disc', 'อภิปรายผล'], ['conc', 'สรุปและข้อเสนอแนะ'], ['abs', 'บทคัดย่อ']];
    const secHtml = ([k, t]) => '<h3>' + t + '</h3><textarea data-s="' + k + '" aria-label="' + t + '" style="min-height:130px">' + esc(S.sections[k] || '') + '</textarea><div class="row"><button class="sm" data-ai="' + k + '">ร่างด้วย AI</button></div>';
    const refText = esc(S.lib.map((l, i) => vancouver(l, i + 1)).join('\n')) || 'ยังไม่มีรายการในคลัง';
    el.innerHTML = '<h2>10. เขียนรายงาน รูปเล่ม และสไลด์</h2><p class="lead">AI ร่างให้เป็นจุดเริ่มต้น ผู้วิจัยต้องตรวจแก้เองและยืนยันทุกการอ้างอิงจากต้นฉบับ</p>'
      + '<h3>ข้อมูลหน้าปก</h3><div class="grid2">' + field('author', 'ชื่อผู้วิจัย', 'เช่น นางสาวสมหญิง ใจดี') + field('advisor', 'อาจารย์/ที่ปรึกษา (ถ้ามี)', '') + field('org', 'หน่วยงาน/โรงพยาบาล', '') + '</div>'
      + '<div class="warn">การอ้างอิงในร่างจะใช้เฉพาะรายการในคลัง (' + S.lib.length + ' รายการ) ส่วนผลการวิจัยต้องมาจากข้อมูลจริงของคุณ ห้ามให้ AI สร้างตัวเลข</div>'
      + secs.map(secHtml).join('')
      + '<h3>บรรณานุกรม (Vancouver)</h3><div class="out" id="refs">' + refText + '</div>'
      + '<div id="gd"></div><h3>ตรวจความสอดคล้องของงานวิจัย</h3><div id="cs"></div>'
      + '<div class="row"><button class="ghost" id="csb">ตรวจอีกครั้ง</button><button class="pri" id="csa">ให้ AI ตรวจความสอดคล้อง</button></div><div class="out" id="cso" hidden></div>'
      + '<h3>ส่งออก</h3><div class="row"><button class="pri" id="ex">ดาวน์โหลดรูปเล่มสมบูรณ์ (Word)</button></div>'
      + '<p class="meta">รูปเล่ม: ปก, บทคัดย่อ, สารบัญ, บทที่ 1-5 (รวมตารางผล), บรรณานุกรม, เลขหน้า, กระดาษ A4 ขอบซ้าย 1.5 นิ้ว ฟอนต์ TH Sarabun New 16 pt</p>'
      + '<h3>สไลด์นำเสนอ</h3><p class="meta">ร่างเป็นข้อความรูปแบบ "# หัวข้อ" แล้วตามด้วย "- ข้อความ" แก้ไขได้ ระบบสร้างสไลด์ปกและสไลด์ตารางผลให้อัตโนมัติ</p>'
      + '<textarea id="sltxt" aria-label="เนื้อหาสไลด์" style="min-height:220px"></textarea>'
      + '<div class="row"><button class="ghost" id="slai">ให้ AI สรุปเป็นสไลด์</button><button class="ghost" id="slauto">สร้างจากรายงานโดยไม่ใช้ AI</button><button class="ghost" id="slpv">ดูตัวอย่าง</button><button class="pri" id="sldl">ดาวน์โหลดสไลด์ (.html)</button></div><div id="slm" class="meta"></div><div id="slbox"></div>';
    bind(el);
    guidePanel($('#gd', el), guideFor(S.p.design));
    const csBox = $('#cs', el); paintConsistency(csBox);
    $('#csb', el).onclick = () => paintConsistency(csBox);
    $('#csa', el).onclick = e => {
      const p = S.p, s = S.sections, o = $('#cso', el); o.hidden = false;
      return runAI(e.target, o, ctx() + '\nวัตถุประสงค์: ' + (p.objective || '-') + '\nประชากร: ' + (p.popn || '-') + '\nตัวแปร: ' + (p.vars || '-') + '\nเครื่องมือ: ' + (p.tool || '-') + '\nขนาดตัวอย่าง: ' + (p.sample || '-')
        + '\nตารางผล:\n' + (tablesText().slice(0, 3000) || '-') + '\nผลการวิจัย: ' + String(s.result || '-').slice(0, 1500) + '\nอภิปราย: ' + String(s.disc || '-').slice(0, 1500) + '\nสรุป: ' + String(s.conc || '-').slice(0, 1000)
        + '\n\nตรวจความสอดคล้องเป็นข้อๆ แต่ละข้อตอบ ผ่าน / ไม่ผ่าน / ข้อมูลไม่พอ พร้อมเหตุผลและวิธีแก้: 1) คำถามวิจัย ↔ วัตถุประสงค์ 2) วัตถุประสงค์ ↔ ตัวแปรและเครื่องมือ 3) รูปแบบการวิจัย ↔ กลุ่มตัวอย่างและขนาดตัวอย่าง 4) ตัวแปร ↔ ตารางผล 5) ผล ↔ การอภิปราย ↔ สรุป (สรุปเกินกว่าข้อมูลหรือไม่) ใช้เฉพาะข้อมูลข้างต้น ห้ามแต่งตัวเลขหรือเอกสารอ้างอิง');
    };
    const slt = $('#sltxt', el), slm = $('#slm', el);
    slt.value = S.slides || ''; slt.oninput = () => { S.slides = slt.value; save(); };
    $('#slauto', el).onclick = () => { slt.value = S.slides = defaultSlides(); save(); slm.textContent = 'สร้างแล้ว แก้ไขได้'; };
    $('#slai', el).onclick = async e => {
      const b = e.target, old = b.textContent; b.disabled = true; b.textContent = 'กำลังคิด...'; slm.textContent = '';
      const src = ['intro', 'method', 'result', 'disc', 'conc'].map(k => k + ': ' + String(S.sections[k] || '-').slice(0, 1500)).join('\n') + '\nตาราง:\n' + tablesText().slice(0, 2500);
      try {
        const r = await ai(ctx() + '\n' + src + '\n\nสรุปเป็นสไลด์นำเสนอ 7-9 สไลด์ (ไม่รวมปก) สะอาด อ่านง่าย แต่ละสไลด์มี 3-4 ข้อความสั้นไม่เกิน 15 คำ ใช้เฉพาะข้อมูลข้างต้น ห้ามแต่งตัวเลข ตอบ JSON: {"slides":[{"title":"","bullets":[""]}]}', true);
        const arr = (r.slides || []).filter(x => x && x.title);
        if (!arr.length) throw new Error('AI ไม่ส่งสไลด์กลับมา');
        slt.value = S.slides = arr.map(x => '# ' + x.title + '\n' + (x.bullets || []).map(y => '- ' + y).join('\n')).join('\n\n'); save();
        slm.textContent = 'สร้างแล้ว ตรวจและแก้ไขได้';
      } catch (err) { slm.textContent = err.message; }
      b.disabled = false; b.textContent = old;
    };
    if (!S.slides) slt.placeholder = 'กด "สร้างจากรายงาน" หรือให้ AI สรุป';
    $('#slpv', el).onclick = () => {
      const f = mk('iframe', { srcdoc: slidesHtml(), title: 'ตัวอย่างสไลด์' }); f.setAttribute('sandbox', 'allow-scripts'); f.style.cssText = 'width:100%;height:440px;border:1px solid #dfe2e8;border-radius:8px;margin-top:8px';
      $('#slbox', el).replaceChildren(f);
    };
    $('#sldl', el).onclick = () => { dl('presentation.html', slidesHtml(), 'text/html'); slm.textContent = 'ดาวน์โหลดแล้ว เปิดด้วยเบราว์เซอร์ กดเต็มจอเพื่อนำเสนอ'; };
    el.querySelectorAll('[data-s]').forEach(t => t.oninput = () => { S.sections[t.dataset.s] = t.value; save(); });
    const hint = { intro: 'ร่างบทนำแบบกรวย: ปัญหาใหญ่ → ช่องว่าง → วัตถุประสงค์', lit: 'ร่างทบทวนวรรณกรรมจัดตามประเด็น', method: 'ร่างวิธีการวิจัยจากข้อมูลโครงการ', result: 'ให้โครงสร้างตารางและประโยคตัวอย่างสำหรับรายงานผล โดยใส่ช่องว่าง ___ แทนตัวเลข', disc: 'ร่างโครงอภิปราย: สรุปผลหลัก เทียบกับงานในคลัง จุดแข็ง ข้อจำกัด', conc: 'ร่างสรุปและข้อเสนอแนะ', abs: 'ร่างบทคัดย่อโครงสร้าง Background/Objective/Methods/Results/Conclusion โดยผลให้ใส่ ___' };
    el.querySelectorAll('[data-ai]').forEach(b => b.onclick = async () => {
      const k = b.dataset.ai, ta = $('[data-s="' + k + '"]', el);
      const refs = S.lib.map((l, i) => '[' + (i + 1) + '] ' + l.title + ' (' + l.year + '). ' + (l.abstract || '').slice(0, 600)).join('\n');
      b.disabled = true; b.textContent = 'กำลังเขียน...';
      const q = [ctx(), 'ประชากร: ' + S.p.popn, 'เครื่องมือ: ' + S.p.tool, 'ขนาดตัวอย่าง: ' + (S.p.sample || '-'), 'แหล่งอ้างอิงที่ใช้ได้:', refs || '(ไม่มี)', '', hint[k] + ' ภาษาวิชาการไทย อ้างด้วย [n] เฉพาะแหล่งที่มี'].join('\n');
      try { const r = await ai(q); ta.value = String(r); S.sections[k] = ta.value; save(); }
      catch (e) { toast(e.message); }
      b.disabled = false; b.textContent = 'ร่างด้วย AI';
    });
    $('#ex', el).onclick = () => { dl('research-report.doc', buildBook(), 'application/msword'); toast('ดาวน์โหลดรูปเล่มแล้ว'); };
  } }
];

/* ---------- CQI track (PDCA 3 cycles) ---------- */
const PH = [['plan', 'P', 'Plan'], ['do', 'D', 'Do'], ['check', 'C', 'Check'], ['act', 'A', 'Act']];
const FOCUS = ['', 'วงล้อที่ 1: ทดลองนำร่องแก้สาเหตุหลักในขอบเขตเล็ก', 'วงล้อที่ 2: ปรับปรุงจากบทเรียนวงล้อที่ 1 และขยายผล', 'วงล้อที่ 3: ทำให้เสถียร จัดทำเป็นมาตรฐาน (SOP) และวางแผนความยั่งยืน'];
const CQI_RULE = 'ตอบภาษาไทย กระชับ ใช้ข้อๆ อ้างอิง [n] เฉพาะงานในคลัง ห้ามแต่งตัวเลขผลลัพธ์หรือเอกสารอ้างอิง ถ้าข้อมูลของผู้ใช้ยังไม่พอ ให้ระบุคำถามที่ผู้ใช้ต้องตอบก่อน';
const refsText = () => S.lib.map((l, i) => '[' + (i + 1) + '] ' + l.authors.slice(0, 3).join(', ') + ' (' + l.year + '). ' + l.title + '. ' + (l.abstract || '').slice(0, 500)).join('\n');
const cycleText = m => PH.map(([x, l, nm]) => l + ' (' + nm + '): ' + (S.p['cq' + m + '_' + x] || '-')).join('\n');
const prevCycles = n => { let t = ''; for (let m = 1; m < n; m++) t += 'วงล้อที่ ' + m + '\n' + cycleText(m) + '\n\n'; return t; };
function cqiCtx() {
  const p = S.p;
  return ['[ข้อมูลโครงการ CQI ที่ผู้ใช้กรอกเอง]', 'เรื่อง: ' + (p.topic || '-'), 'หน่วยงาน: ' + (p.dept || '-'), 'วิชาชีพ: ' + (p.role || '-'),
    'ปัญหาที่พบ: ' + (p.cq_problem || '-'), 'ผลกระทบ: ' + (p.cq_impact || '-'), 'ข้อมูลปัจจุบัน (baseline): ' + (p.cq_data || '-'),
    'ขั้นตอนการทำงานปัจจุบัน: ' + (p.cq_process || '-'), 'สิ่งที่เคยทำแล้ว: ' + (p.cq_tried || '-'), 'ข้อจำกัด: ' + (p.cq_limit || '-'),
    'สาเหตุที่คิดว่าเป็นไปได้: ' + (p.cq_cause || '-'), 'ตัวชี้วัด: ' + (p.cq_kpi || '-'), 'เป้าหมาย: ' + (p.cq_target || '-'), 'ทีมงาน: ' + (p.cq_team || '-')].join('\n');
}
const askBtn = (key, label) => '<div class="row"><button class="ghost" data-ask="' + key + '">' + label + '</button></div><div class="out" data-o="' + key + '" hidden></div>';
async function askInto(btn, outEl, prompt, ta) {
  outEl.hidden = false;
  const old = outEl.nextElementSibling; if (old && old.classList.contains('ins')) old.remove();
  const r = await runAI(btn, outEl, prompt);
  if (typeof r !== 'string' || !ta) return;
  const b = document.createElement('button'); b.className = 'sm ins'; b.textContent = 'นำข้อความนี้ไปต่อท้ายในช่องด้านบน';
  b.onclick = () => { ta.value = (ta.value ? ta.value + '\n\n' : '') + r; S.p[ta.dataset.k] = ta.value; save(); toast('ใส่ในช่องแล้ว ตรวจและแก้ไขได้'); };
  outEl.after(b);
}
const wireAsk = (el, prompts, targets) => el.querySelectorAll('[data-ask]').forEach(b => b.onclick = () => {
  const key = b.dataset.ask;
  askInto(b, $('[data-o="' + key + '"]', el), prompts[key](), targets[key] ? $('#f_' + targets[key], el) : null);
});
/* ---------- ตารางและกราฟตัวชี้วัด ---------- */
const KL = ['Baseline', 'วงล้อ 1', 'วงล้อ 2', 'วงล้อ 3'];
const num = x => (x === '' || x == null) ? NaN : Number(x);
const kpiList = () => (Array.isArray(S.kpis) ? S.kpis : (S.kpis = []));
function kpiText(upto) {
  const L = kpiList();
  if (!L.length) return '(ยังไม่มีตารางตัวชี้วัด)';
  return L.map(k => (k.name || 'ตัวชี้วัด') + ': Baseline=' + (k.base || '-') + ', ' + KL.slice(1, upto + 1).map((l, i) => l + '=' + ((k.v || [])[i] || '-')).join(', ') + ', เป้าหมาย=' + (k.target || '-')).join('\n');
}
function svgEl(tag, attrs, text) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.keys(attrs || {}).forEach(a => e.setAttribute(a, attrs[a]));
  if (text != null) e.textContent = text;
  return e;
}
function kpiChart(k, upto, type) {
  const W = 380, H = 220, L = 44, R = 12, T = 20, B = 40;
  const vals = [num(k.base)].concat(KL.slice(1, upto + 1).map((l, i) => num((k.v || [])[i])));
  const tg = num(k.target), fin = vals.concat([tg]).filter(Number.isFinite);
  const svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'กราฟ ' + (k.name || 'ตัวชี้วัด') });
  if (!fin.length) { svg.append(svgEl('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle', fill: '#555', 'font-size': 13 }, 'ยังไม่มีตัวเลข')); return svg; }
  const hi = Math.max(0, ...fin) || 1, lo = Math.min(0, ...fin), span = hi - lo;
  const y = v => T + (H - T - B) * (1 - (v - lo) / span), slot = (W - L - R) / vals.length, cx = i => L + slot * (i + 0.5);
  svg.append(svgEl('line', { x1: L, y1: y(0), x2: W - R, y2: y(0), stroke: '#999' }), svgEl('line', { x1: L, y1: T, x2: L, y2: H - B, stroke: '#999' }));
  [lo, (lo + hi) / 2, hi].forEach(v => svg.append(svgEl('text', { x: L - 4, y: y(v) + 4, 'text-anchor': 'end', 'font-size': 10, fill: '#444' }, String(+v.toFixed(2)))));
  if (type === 'line') {
    const pts = vals.map((v, i) => Number.isFinite(v) ? cx(i) + ',' + y(v) : null).filter(Boolean);
    svg.append(svgEl('polyline', { points: pts.join(' '), fill: 'none', stroke: '#131d3b', 'stroke-width': 2 }));
  }
  vals.forEach((v, i) => {
    if (Number.isFinite(v)) {
      if (type === 'line') svg.append(svgEl('circle', { cx: cx(i), cy: y(v), r: 4, fill: '#131d3b' }));
      else svg.append(svgEl('rect', { x: cx(i) - slot * 0.3, y: Math.min(y(v), y(0)), width: slot * 0.6, height: Math.abs(y(v) - y(0)), fill: i === 0 ? '#8a94a8' : '#131d3b' }));
      svg.append(svgEl('text', { x: cx(i), y: y(v) - 5, 'text-anchor': 'middle', 'font-size': 11, fill: '#111' }, String(v)));
    }
    svg.append(svgEl('text', { x: cx(i), y: H - B + 16, 'text-anchor': 'middle', 'font-size': 11, fill: '#333' }, KL[i]));
  });
  if (Number.isFinite(tg)) {
    svg.append(svgEl('line', { x1: L, y1: y(tg), x2: W - R, y2: y(tg), stroke: '#b3261e', 'stroke-dasharray': '5 4', 'stroke-width': 1.5 }),
      svgEl('text', { x: W - R, y: y(tg) - 4, 'text-anchor': 'end', 'font-size': 10, fill: '#b3261e' }, 'เป้าหมาย ' + tg));
  }
  return svg;
}
function kpiPanel(box, upto) {
  const L = kpiList();
  const type = () => (S.chartType === 'line' ? 'line' : 'bar');
  const charts = mk('div', { className: 'kcharts' });
  const drawCharts = () => {
    charts.replaceChildren();
    if (!L.length) { charts.append(mk('div', { className: 'tip', textContent: 'ยังไม่มีตัวชี้วัด กด "เพิ่มตัวชี้วัด" แล้วกรอกตัวเลขจริงของคุณ' })); return; }
    L.forEach(k => charts.append(mk('figure', { className: 'kfig' }, mk('figcaption', { textContent: k.name || 'ตัวชี้วัด' }), kpiChart(k, upto, type()))));
  };
  const cell = (k, get, set, ph, isNum) => {
    const i = mk('input', { type: isNum ? 'number' : 'text', value: get() == null ? '' : get(), placeholder: ph });
    if (isNum) i.step = 'any';
    i.setAttribute('aria-label', ph);
    i.oninput = () => { set(i.value); save(); drawCharts(); };
    return mk('td', {}, i);
  };
  const draw = () => {
    box.replaceChildren();
    const sel = mk('select', { id: 'kct' }, mk('option', { value: 'bar', textContent: 'กราฟแท่ง' }), mk('option', { value: 'line', textContent: 'กราฟเส้น' }));
    sel.value = type();
    sel.onchange = () => { S.chartType = sel.value; save(); drawCharts(); };
    const t = mk('table', { className: 'dtab' });
    t.append(mk('tr', {}, mk('th', { textContent: 'ตัวชี้วัด' }), ...KL.slice(0, upto + 1).map(l => mk('th', { textContent: l })), mk('th', { textContent: 'เป้าหมาย' }), mk('th', { textContent: '' })));
    L.forEach((k, idx) => {
      k.v = Array.isArray(k.v) ? k.v : ['', '', ''];
      const del = mk('button', { className: 'sm', textContent: 'ลบ', type: 'button' });
      del.onclick = () => { L.splice(idx, 1); save(); draw(); };
      t.append(mk('tr', {}, cell(k, () => k.name, v => { k.name = v; }, 'ชื่อตัวชี้วัด', false), cell(k, () => k.base, v => { k.base = v; }, 'Baseline', true),
        ...[0, 1, 2].slice(0, upto).map(i => cell(k, () => k.v[i], v => { k.v[i] = v; }, KL[i + 1], true)),
        cell(k, () => k.target, v => { k.target = v; }, 'เป้าหมาย', true), mk('td', {}, del)));
    });
    const add = mk('button', { className: 'ghost', type: 'button', textContent: 'เพิ่มตัวชี้วัด' });
    add.onclick = () => { L.push({ name: '', base: '', v: ['', '', ''], target: '' }); save(); draw(); };
    box.append(mk('h3', { textContent: 'ตารางและกราฟตัวชี้วัด' }), mk('p', { className: 'meta', textContent: 'ใส่ตัวเลขจริงเท่านั้น ข้อมูลชุดเดียวกันใช้ร่วมทุกวงล้อและหัวข้อผลลัพธ์รวม ช่องที่ยังไม่มีให้เว้นว่าง' }),
      mk('div', { className: 'row' }, mk('label', { htmlFor: 'kct', textContent: 'รูปแบบกราฟ' }), sel, add), mk('div', { className: 'tscroll' }, t), charts);
    drawCharts();
  };
  draw();
}
const cycle = n => ({ t: 'วงล้อที่ ' + n + ' (PDCA)', r: el => {
  const k = x => 'cq' + n + '_' + x;
  const ph = {
    plan: ['P (Plan) วางแผน: สิ่งที่จะทำในวงล้อนี้', 'กิจกรรม ผู้รับผิดชอบ ระยะเวลา กลุ่มเป้าหมาย วิธีเก็บข้อมูล', 'AI เสนอแนวทางแก้ไขและกิจกรรมให้เลือก'],
    do: ['D (Do) ลงมือทำ: บันทึกสิ่งที่ทำจริง', 'วันที่ ใครทำ ทำได้ตามแผนหรือไม่ ปัญหาที่เจอ', 'AI ทำรายการตรวจสอบการดำเนินงาน (checklist)'],
    check: ['C (Check) ตรวจสอบผล: ข้อมูลจริงที่เก็บได้', 'ตัวชี้วัดก่อน-หลัง ใส่ตัวเลขจริงของคุณ เช่น ก่อน ___ % หลัง ___ %', 'AI ช่วยวิเคราะห์ผลจากข้อมูลของฉัน'],
    act: ['A (Act) ปรับปรุง: บทเรียนและสิ่งที่จะทำต่อ', 'อะไรได้ผล อะไรไม่ได้ผล จะปรับอะไรในวงล้อถัดไป หรือทำเป็นมาตรฐาน', 'AI ช่วยสรุปบทเรียนและเสนอการปรับ']
  };
  const nextNote = n < 3 ? 'ผลในช่อง A จะถูกใช้เป็นฐานวางแผนวงล้อที่ ' + (n + 1) : 'วงล้อสุดท้าย ให้เน้นทำเป็นมาตรฐานและความยั่งยืน';
  el.innerHTML = '<h2>' + (n + 4) + '. วงล้อที่ ' + n + ' (PDCA)</h2><p class="lead">' + FOCUS[n] + '</p>'
    + '<div class="tip">กรอกข้อมูลจริงของคุณในแต่ละช่อง แล้วกดให้ AI ช่วยเสนอไอเดียหรือวิเคราะห์ ผลที่ AI เสนอเป็นแนวทาง ต้องตรวจสอบและตัดสินใจเอง · ' + nextNote + '</div>'
    + PH.map(([x]) => field(k(x), ph[x][0], ph[x][1], 'textarea') + (x === 'check' ? '<div id="kp"></div>' : '') + askBtn(x, ph[x][2])).join('');
  bind(el);
  kpiPanel($('#kp', el), n);
  const base = () => cqiCtx() + '\n\n' + (n > 1 ? 'ผลวงล้อก่อนหน้า:\n' + prevCycles(n) : '') + 'ข้อมูลวงล้อที่ ' + n + ' ที่ผู้ใช้กรอก:\n' + cycleText(n) + '\n\nงานวิจัยในคลัง:\n' + (refsText() || '(ไม่มี)') + '\n\nเป้าหมาย ' + FOCUS[n] + '\n';
  const prompts = {
    plan: () => base() + 'เสนอ 3-4 แนวทางแก้ไขที่ตรงกับสาเหตุของปัญหาและเหมาะกับข้อจำกัดของผู้ใช้ แต่ละแนวทางระบุ กิจกรรมหลัก ผู้รับผิดชอบ (ใช้ ___ ถ้าไม่ทราบ) ระยะเวลา ตัวชี้วัดและวิธีเก็บข้อมูล ความเสี่ยง และข้อดีข้อเสีย แล้วแนะนำว่าควรเลือกข้อใดในวงล้อนี้ ' + (n > 1 ? 'ต้องปรับจากบทเรียน (A) ของวงล้อก่อนหน้า ไม่ทำซ้ำสิ่งที่ไม่ได้ผล ' : '') + CQI_RULE,
    do: () => base() + 'จากแผนในช่อง P ทำรายการตรวจสอบการดำเนินงาน (checklist) ที่ใช้ติดตามว่าทำครบตามแผน พร้อมตารางบันทึกที่ควรจดระหว่างทำ (วันที่ ผู้ทำ ปัญหา) และสิ่งที่ควรระวัง ' + CQI_RULE,
    check: () => base() + 'ตารางตัวชี้วัด:\n' + kpiText(n) + '\n\nวิเคราะห์ผลจากข้อมูลในช่อง C และตารางตัวชี้วัดที่ผู้ใช้กรอกเท่านั้น: เทียบกับ baseline และเป้าหมาย บอกว่าถึงเป้าหรือไม่ สถิติที่เหมาะสมกับข้อมูลชนิดนี้ (เช่น ร้อยละ ค่าเฉลี่ย run chart) ข้อควรระวังในการตีความ ถ้าช่อง C ว่างให้บอกว่าต้องเก็บข้อมูลอะไร อย่างไร ' + CQI_RULE,
    act: () => base() + 'จากผลในช่อง C สรุปบทเรียน: อะไรได้ผล อะไรไม่ได้ผล และเพราะอะไร เสนอสิ่งที่ควรปรับ' + (n < 3 ? 'สำหรับวงล้อที่ ' + (n + 1) : 'และแนวทางทำเป็นมาตรฐาน (SOP) การติดตามต่อเนื่อง') + ' ' + CQI_RULE
  };
  wireAsk(el, prompts, { plan: k('plan'), do: k('do'), check: k('check'), act: k('act') });
} });
const CQI = [
  { t: 'ปัญหาของฉัน', r: el => {
    el.innerHTML = '<h2>1. ปัญหาที่ต้องการพัฒนา</h2><p class="lead">CQI เริ่มจากปัญหาจริงในหน่วยงานของคุณ กรอกข้อมูลตามจริงให้มากที่สุด AI จะใช้ข้อมูลนี้เสนอไอเดียและช่วยวิเคราะห์</p>'
      + '<div class="warn">ห้ามใส่ชื่อ HN หรือข้อมูลที่ระบุตัวผู้ป่วย ใช้ตัวเลขสรุปเท่านั้น ส่วนตัวเลขที่ไม่ทราบให้ใส่ ___ AI จะไม่แต่งตัวเลขให้</div>'
      + '<div class="grid2">' + field('dept', 'หน่วยงาน', 'เช่น หอผู้ป่วยศัลยกรรม') + field('role', 'วิชาชีพ/บทบาท', 'เช่น พยาบาลวิชาชีพ หัวหน้าเวร') + '</div>'
      + field('cq_problem', 'ปัญหาที่พบ (เกิดอะไร ที่ไหน บ่อยแค่ไหน)', 'เช่น ผู้ป่วยเกิดแผลกดทับหลังนอนโรงพยาบาลเกิน 7 วัน', 'textarea')
      + field('cq_impact', 'ผลกระทบ/ความเสี่ยง', 'เช่น วันนอนเพิ่ม ค่าใช้จ่ายเพิ่ม ญาติร้องเรียน', 'textarea')
      + field('cq_data', 'ข้อมูลปัจจุบัน (baseline) พร้อมช่วงเวลาและแหล่งที่มา', 'เช่น ม.ค.-มี.ค. เกิด ___ ราย จาก ___ ราย (ที่มา: รายงานอุบัติการณ์)', 'textarea')
      + field('cq_process', 'ขั้นตอนการทำงานปัจจุบัน', 'เล่าตั้งแต่ผู้ป่วยเข้าจนจบกระบวนการ', 'textarea')
      + field('cq_tried', 'สิ่งที่เคยทำแล้วและผลที่ได้', '', 'textarea')
      + field('cq_limit', 'ข้อจำกัด (คน งบประมาณ เวลา อุปกรณ์)', '', 'textarea')
      + askBtn('an', 'AI ช่วยวิเคราะห์ปัญหาและเสนอไอเดียเบื้องต้น')
      + field('topic', 'ชื่อเรื่อง CQI (แก้ไขได้)', 'เช่น การลดอุบัติการณ์แผลกดทับในผู้ป่วยศัลยกรรมด้วยการพัฒนาระบบประเมินและพลิกตะแคงตัว')
      + askBtn('ti', 'AI เสนอชื่อเรื่อง 3 แบบ');
    bind(el);
    wireAsk(el, {
      an: () => cqiCtx() + '\n\nวิเคราะห์ปัญหาที่ผู้ใช้เล่า: 1) ปัญหาชัดเจนและวัดได้พอหรือยัง 2) ข้อมูลที่ยังขาดและคำถามที่ผู้ใช้ควรตอบเพิ่ม 3) จุดในกระบวนการที่น่าจะเป็นต้นเหตุ 4) ไอเดียแก้ไขเบื้องต้น 3-5 ข้อที่ทำได้ในข้อจำกัดนี้ 5) ตัวชี้วัดที่ควรใช้ ' + CQI_RULE,
      ti: () => cqiCtx() + '\n\nเสนอชื่อเรื่อง CQI 3 แบบ ภาษาไทย ชัดเจน ระบุปัญหา กลุ่มเป้าหมาย และวิธีการ ไม่ใส่ตัวเลขที่ผู้ใช้ไม่ได้ให้'
    }, { ti: 'topic' });
  } },
  { t: 'สาเหตุ & ตัวชี้วัด', r: el => {
    el.innerHTML = '<h2>2. วิเคราะห์สาเหตุ ตัวชี้วัด และเป้าหมาย</h2><p class="lead">แก้ให้ตรงสาเหตุจึงจะได้ผล ลองคิดเองก่อนแล้วให้ AI ช่วยต่อยอด</p>'
      + '<div class="tip">เครื่องมือหาสาเหตุ: <b>5 Whys</b> (ถามว่าทำไมซ้ำ 5 ครั้ง) · <b>ก้างปลา</b> (คน วิธีการ อุปกรณ์ สิ่งแวดล้อม ระบบ) · <b>Pareto</b> (เลือกสาเหตุที่พบบ่อยสุด)</div>'
      + field('cq_cause', 'สาเหตุที่คุณคิดว่าเป็นไปได้ (จัดกลุ่มตามก้างปลาได้)', '', 'textarea')
      + askBtn('ca', 'AI ช่วยวิเคราะห์สาเหตุ (5 Whys / ก้างปลา) จากปัญหาของฉัน')
      + field('cq_kpi', 'ตัวชี้วัด พร้อมสูตรคำนวณ', 'เช่น อัตราแผลกดทับ = จำนวนรายที่เกิดแผลกดทับ ÷ จำนวนผู้ป่วยทั้งหมด × 100', 'textarea')
      + field('cq_target', 'เป้าหมาย (เจาะจง วัดได้ มีเวลา)', 'เช่น ลดจาก ___ % เหลือไม่เกิน ___ % ภายใน ___ เดือน', 'textarea')
      + askBtn('kp', 'AI ช่วยกำหนดตัวชี้วัดและเป้าหมายแบบ SMART')
      + field('cq_team', 'ทีมงานและบทบาท', 'เช่น หัวหน้าทีม พยาบาล เภสัชกร ผู้ช่วยเหลือคนไข้', 'textarea');
    bind(el);
    wireAsk(el, {
      ca: () => cqiCtx() + '\n\nงานวิจัยในคลัง:\n' + (refsText() || '(ไม่มี)') + '\n\nวิเคราะห์สาเหตุของปัญหานี้ด้วย 5 Whys และก้างปลา เติมสาเหตุที่ผู้ใช้อาจมองข้าม ระบุสาเหตุที่น่าจะสำคัญสุด 2-3 ข้อพร้อมเหตุผล และบอกว่าผู้ใช้ควรเก็บข้อมูลอะไรมายืนยันสาเหตุ (เช่น Pareto) ' + CQI_RULE,
      kp: () => cqiCtx() + '\n\nเสนอตัวชี้วัดผลลัพธ์ 1-2 ตัว ตัวชี้วัดกระบวนการ 1-2 ตัว ตัวชี้วัดสมดุล (ผลข้างเคียง) 1 ตัว พร้อมสูตร ตัวตั้งตัวหาร วิธีและความถี่เก็บข้อมูล และเสนอรูปแบบเป้าหมายแบบ SMART โดยใช้ ___ แทนตัวเลขที่ผู้ใช้ต้องกำหนดเอง ' + CQI_RULE
    }, { ca: 'cq_cause', kp: 'cq_kpi' });
  } },
  R2R[2], R2R[3], cycle(1), cycle(2), cycle(3),
  { t: 'สรุปผล & รายงาน', r: el => {
    const sec = S.sections;
    el.innerHTML = '<h2>8. สรุปผลและรายงาน CQI</h2><p class="lead">รวมผลจาก 3 วงล้อ สรุปบทเรียน แล้วให้ AI เรียบเรียงรายงานจากข้อมูลที่คุณกรอก</p>'
      + '<div class="warn">ถ้าต้องการนำผลไปตีพิมพ์หรือเผยแพร่ ควรปรึกษาคณะกรรมการจริยธรรมการวิจัยของโรงพยาบาลว่าต้องขอรับรองหรือขอยกเว้นหรือไม่ ตัวเลขทุกตัวต้องมาจากข้อมูลจริงของคุณ</div>'
      + field('cq_intro', 'บทนำ (3 องค์ประกอบ: สภาพปัญหาและความสำคัญ / ช่องว่างและงานที่เกี่ยวข้อง / วัตถุประสงค์)', 'กดให้ AI เรียบเรียงจากข้อมูลปัญหาและงานวิจัยในคลัง แล้วตรวจแก้เอง', 'textarea')
      + askBtn('in', 'AI เรียบเรียงบทนำสำนวนวิชาการ จากปัญหาและงานวิจัยในคลัง')
      + '<div id="kp"></div>'
      + field('cq_result', 'ผลลัพธ์รวม: ตัวชี้วัดก่อน-หลังแต่ละวงล้อเทียบเป้าหมาย (อธิบายเพิ่มเติม)', 'เช่น ผลเป็นไปตามเป้าหมายหรือไม่ เพราะอะไร', 'textarea')
      + field('cq_lesson', 'บทเรียนที่ได้ ปัจจัยสำเร็จ และอุปสรรค', '', 'textarea')
      + askBtn('ls', 'AI ช่วยสรุปบทเรียนจากทั้ง 3 วงล้อ')
      + field('cq_sustain', 'แนวทางทำให้ยั่งยืน (มาตรฐาน SOP การติดตาม การขยายผล)', '', 'textarea')
      + askBtn('su', 'AI ช่วยวางแผนความยั่งยืนและการขยายผล')
      + '<div id="gd"></div><h3>รายงาน CQI ฉบับเต็ม</h3><label for="cqrep">ข้อความรายงาน (แก้ไขได้)</label><textarea id="cqrep" style="min-height:320px">' + esc(sec.cqi || '') + '</textarea>'
      + '<div class="row"><button class="pri" id="cw">ให้ AI เรียบเรียงรายงาน CQI</button><button class="ghost" id="cx">ดาวน์โหลดเป็น Word (.doc)</button></div><div id="cm" class="meta"></div>';
    bind(el);
    guidePanel($('#gd', el), 'squire');
    kpiPanel($('#kp', el), 3);
    const all = () => cqiCtx() + '\n\n' + prevCycles(4) + 'ตารางตัวชี้วัด:\n' + kpiText(3) + '\nบทนำที่ผู้ใช้เขียน: ' + (S.p.cq_intro || '-') + '\nผลรวม: ' + (S.p.cq_result || '-') + '\nบทเรียน: ' + (S.p.cq_lesson || '-') + '\nความยั่งยืน: ' + (S.p.cq_sustain || '-') + '\n\nงานวิจัยในคลัง:\n' + (refsText() || '(ไม่มี)') + '\n';
    wireAsk(el, {
      in: () => all() + '\nเขียนบทนำรายงาน CQI ภาษาไทยสำนวนวิชาการ (ประโยคเป็นทางการ บุรุษที่สาม ไม่ใช้คำว่า ฉัน/เรา ใช้ "ผู้ศึกษา") เป็นย่อหน้าต่อเนื่อง ครบ 3 องค์ประกอบตามลำดับ: (1) สภาพปัญหาและความสำคัญ จากกว้างไปเฉพาะ ใช้ข้อมูลปัญหา ผลกระทบ และ baseline ที่ผู้ใช้กรอก (2) ช่องว่างและงานที่เกี่ยวข้อง สรุปงานวิจัยในคลังพร้อมอ้างอิง [n] และสิ่งที่เคยทำแล้วในหน่วยงานว่าเหตุใดจึงยังไม่เพียงพอ (3) วัตถุประสงค์และเป้าหมายของการพัฒนาคุณภาพ ใช้เฉพาะข้อมูลที่ผู้ใช้กรอกและงานในคลัง ห้ามแต่งตัวเลขหรืออ้างอิง ใส่ ___ ถ้าข้อมูลไม่พอ ' + CQI_RULE,
      ls: () => all() + '\nสรุปบทเรียนจาก PDCA 3 วงล้อ: การเปลี่ยนแปลงของตัวชี้วัด สิ่งที่ได้ผล สิ่งที่ไม่ได้ผล ปัจจัยสำเร็จ อุปสรรค ใช้เฉพาะข้อมูลที่ผู้ใช้กรอก ' + CQI_RULE,
      su: () => all() + '\nวางแผนความยั่งยืน: ร่าง SOP ขั้นตอนมาตรฐาน ผู้รับผิดชอบ (ใช้ ___) การติดตามตัวชี้วัดต่อเนื่อง การอบรมบุคลากรใหม่ และแนวทางขยายผลไปหน่วยอื่น ' + CQI_RULE
    }, { in: 'cq_intro', ls: 'cq_lesson', su: 'cq_sustain' });
    const ta = $('#cqrep', el), m = $('#cm', el);
    ta.oninput = () => { S.sections.cqi = ta.value; save(); };
    $('#cw', el).onclick = async e => {
      const b = e.target, old = b.textContent; b.disabled = true; b.textContent = 'กำลังเขียน...'; m.textContent = '';
      try {
        const r = await ai(all() + '\nเรียบเรียงรายงาน CQI ภาษาไทยทางวิชาการ ตามหัวข้อ: ชื่อเรื่อง, บทนำ (ครบ 3 องค์ประกอบ: สภาพปัญหาและความสำคัญ, ช่องว่างและงานที่เกี่ยวข้องจากงานในคลังพร้อม [n], วัตถุประสงค์ โดยปรับปรุงจากบทนำที่ผู้ใช้เขียนถ้ามี ใช้สำนวนวิชาการ บุรุษที่สาม), วัตถุประสงค์, การวิเคราะห์สาเหตุ, ตัวชี้วัดและเป้าหมาย, วิธีดำเนินการตาม PDCA วงล้อที่ 1-3, ผลการดำเนินงาน, อภิปรายผล, ข้อเสนอแนะและความยั่งยืน, เอกสารอ้างอิง (เฉพาะงานในคลัง) ใช้เฉพาะข้อมูลที่ผู้ใช้กรอก ห้ามแต่งตัวเลขหรือเอกสารอ้างอิง ใส่ ___ เมื่อข้อมูลไม่พอ อ้างอิง [n] เฉพาะงานในคลัง');
        ta.value = String(r); S.sections.cqi = ta.value; save(); m.textContent = 'เสร็จแล้ว ตรวจสอบตัวเลขและการอ้างอิงกับข้อมูลจริงก่อนใช้';
      } catch (err) { m.textContent = err.message; }
      b.disabled = false; b.textContent = old;
    };
    $('#cx', el).onclick = () => {
      const refP = (l, i) => '<p>' + esc(vancouver(l, i + 1)) + '</p>';
      const kt = kpiList().length ? '<h2>ตารางตัวชี้วัด</h2><table border="1" cellspacing="0" cellpadding="4"><tr><th>ตัวชี้วัด</th>' + KL.map(l => '<th>' + l + '</th>').join('') + '<th>เป้าหมาย</th></tr>'
        + kpiList().map(k => '<tr><td>' + esc(k.name || '') + '</td><td>' + esc(k.base || '') + '</td>' + [0, 1, 2].map(i => '<td>' + esc((k.v || [])[i] || '') + '</td>').join('') + '<td>' + esc(k.target || '') + '</td></tr>').join('') + '</table>' : '';
      const body = '<h1>' + esc(S.p.topic || 'รายงาน CQI') + '</h1><p>' + esc(ta.value).split('\n').join('<br>') + '</p>' + kt + (S.lib.length ? '<h2>เอกสารอ้างอิง</h2>' + S.lib.map(refP).join('') : '');
      const blob = new Blob(['<html><head><meta charset="utf-8"></head><body style="font-family:TH Sarabun New,sans-serif;font-size:16pt">' + body + '</body></html>'], { type: 'application/msword' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'cqi-report.doc'; a.click(); URL.revokeObjectURL(a.href);
    };
  } }
];

/* ---------- shell ---------- */
/* ส่งต่อข้อมูลที่กรอกแล้วไปขั้นถัดไป ไม่ต้องกรอกซ้ำ */
function carryForward() {
  const p = S.p, set = (k, v) => { if (v && !String(p[k] || '').trim()) p[k] = v; };
  set('popn', p.pop);
  set('vars', [p.int && ('ตัวแปรต้น/สิ่งที่ศึกษา: ' + p.int), p.out && ('ตัวแปรตาม/ผลลัพธ์: ' + p.out)].filter(Boolean).join('\n'));
  save();
}
function showCarry(m, i) {
  if (S.track !== 'r2r' || i < 1) return;
  const rows = [['หัวข้อ', 'topic'], ['คำถามวิจัย', 'question'], ['วัตถุประสงค์', 'objective'], ['รูปแบบการวิจัย', 'design'], ['ขนาดตัวอย่าง', 'sample']].filter(x => String(S.p[x[1]] || '').trim());
  if (!rows.length) return;
  m.prepend(mk('details', { className: 'carry' }, mk('summary', { textContent: 'ข้อมูลที่กรอกไว้แล้ว (ไม่ต้องกรอกซ้ำ)' }),
    ...rows.map(x => mk('p', { className: 'meta', textContent: x[0] + ': ' + S.p[x[1]] }))));
}
/* ---------- การวิจัยและพัฒนา: 17 กิจกรรมตามตารางแนบ ---------- */
const RD_PHASES = [
  { code: 'R1', title: 'ศึกษาปัญหาและความต้องการ', tasks: [
    ['1.1', 'กำหนดโจทย์และวัตถุประสงค์', 'ระบุปัญหาและผลกระทบ ตั้งคำถามและวัตถุประสงค์ กำหนดขอบเขตด้านประชากร สถานที่ และระยะเวลา', 'โครงร่างโจทย์วิจัยและวัตถุประสงค์'],
    ['1.2', 'ทบทวนวรรณกรรมและงานวิจัย', 'สังเคราะห์ทฤษฎี งานวิจัยไทยและต่างประเทศ ช่องว่างความรู้ และหลักฐานที่ใช้เลือกองค์ประกอบนวัตกรรม', 'ตารางสังเคราะห์หลักฐานและกรอบทฤษฎี'],
    ['1.3', 'ศึกษาสภาพปัจจุบันและความต้องการจำเป็น', 'เลือกวิธีสำรวจ สัมภาษณ์ หรือสนทนากลุ่มให้เหมาะกับบริบท จัดลำดับความต้องการด้วย PNI modified เมื่อข้อมูลรองรับ', 'รายงานการวิเคราะห์ความต้องการจำเป็น'],
    ['1.4', 'สังเคราะห์กรอบแนวคิดการวิจัย', 'เชื่อมหลักฐานกับข้อมูลหน้างาน ระบุองค์ประกอบนวัตกรรม ตัวแปร กลไก และผลลัพธ์ที่คาดหวัง', 'กรอบแนวคิดและข้อกำหนดนวัตกรรม']
  ] },
  { code: 'D1', title: 'พัฒนาและทดลองใช้ต้นแบบ', tasks: [
    ['2.1', 'ออกแบบและสร้างต้นแบบ', 'ระบุผู้ใช้ ขั้นตอนใช้งาน องค์ประกอบ และเลขรุ่นต้นแบบ พร้อมร่างคู่มือ', 'นวัตกรรมและคู่มือฉบับร่าง'],
    ['2.2', 'พัฒนาเครื่องมือเก็บข้อมูล', 'กำหนดนิยามตัวแปรและเครื่องมือให้ตรงวัตถุประสงค์ เช่น แบบประเมินผล แบบสังเกต หรือแบบสอบถามความพึงพอใจ', 'ชุดเครื่องมือวิจัยฉบับร่าง'],
    ['2.3', 'ตรวจคุณภาพโดยผู้เชี่ยวชาญ', 'กำหนดคุณสมบัติผู้เชี่ยวชาญ วิธีตรวจความตรงและเกณฑ์ที่กำหนดล่วงหน้า เช่น IOC เมื่อเหมาะสม บันทึกการแก้ไขตามข้อเสนอแนะ', 'ผลตรวจคุณภาพและต้นแบบฉบับปรับปรุง'],
    ['2.4', 'ทดลองใช้รายบุคคล (Tryout 1:1)', 'ตรวจความชัดเจนของภาษาและขั้นตอนกับผู้ใช้ลักษณะใกล้เคียงกลุ่มเป้าหมาย บันทึกปัญหาและการแก้ไข', 'ผลทดลองใช้รายบุคคลและรายการแก้ไข'],
    ['2.5', 'ทดลองใช้กลุ่มเล็ก (Tryout 1:10)', 'ประเมินความเป็นไปได้ เวลาที่ใช้ และปัญหาการใช้งาน บันทึกผลเบื้องต้นและสิ่งที่ต้องปรับ', 'ผลทดลองใช้กลุ่มเล็กและต้นแบบฉบับถัดไป'],
    ['2.6', 'ทดลองใช้ภาคสนาม (Tryout 1:100)', 'ตรวจความพร้อมในบริบทใกล้เคียงงานจริง ใช้เกณฑ์ที่เหมาะกับนวัตกรรม เช่น E1/E2 สำหรับสื่อหรือการเรียนรู้เมื่อมีเหตุผลรองรับ', 'ต้นแบบพร้อมประเมินผลจริงและหลักฐานภาคสนาม']
  ] },
  { code: 'R2', title: 'ประเมินผลนวัตกรรม', tasks: [
    ['3.1', 'กำหนดกลุ่มตัวอย่างและแบบแผนการศึกษา', 'ระบุประชากร เกณฑ์คัดเข้า–ออก วิธีเลือกและเหตุผลของขนาดตัวอย่าง แยกจากกลุ่มทดลองใช้เมื่อแบบแผนกำหนด เลือกแบบประเมินตามคำถามวิจัย', 'แผนประเมินผลและแผนเลือกกลุ่มตัวอย่าง'],
    ['3.2', 'ดำเนินการศึกษาและเก็บข้อมูล', 'บันทึกสิ่งที่ดำเนินการจริง ช่วงเวลาวัดก่อน–หลังหรือกลุ่มเปรียบเทียบตามแบบแผน การเบี่ยงเบนจากแผน และข้อมูลสูญหาย', 'บันทึกการดำเนินงานและสรุปข้อมูลแบบไม่ระบุตัวบุคคล'],
    ['3.3', 'วิเคราะห์และตีความผล', 'เชื่อมผลกับวัตถุประสงค์ ใช้สถิติตามแบบแผนและระดับการวัด หรือวิเคราะห์เชิงคุณภาพตามวิธีที่ระบุ บันทึกผลและข้อจำกัด', 'ตารางผลการประเมินและข้อค้นพบ']
  ] },
  { code: 'D2', title: 'ปรับปรุงและเผยแพร่', tasks: [
    ['4.1', 'ประเมินและรับฟังข้อเสนอแนะ', 'รวบรวมความพึงพอใจ ความเหมาะสม ความเป็นไปได้ ความยั่งยืน และข้อเสนอแนะจากผู้ใช้หรือผู้มีส่วนเกี่ยวข้อง', 'ผลประเมินจากผู้ใช้และข้อเสนอแนะ'],
    ['4.2', 'ปรับปรุงนวัตกรรมฉบับสมบูรณ์', 'เชื่อมผลประเมินกับรายการแก้ไข ระบุรุ่นสุดท้าย วิธีใช้ ข้อจำกัด และเงื่อนไขการนำไปใช้', 'นวัตกรรมฉบับสมบูรณ์และคู่มือ'],
    ['4.3', 'จัดทำรายงานวิจัย 5 บท', 'ไปที่ขั้นรายงาน R&D เพื่อเรียบเรียงบทนำ วรรณกรรม วิธีดำเนินการ ผล สรุปและอภิปราย แล้วตรวจความสอดคล้องและอ้างอิง', 'รายงานวิจัยฉบับสมบูรณ์'],
    ['4.4', 'เผยแพร่และนำผลงานไปใช้', 'ระบุช่องทางเผยแพร่ แผนถ่ายทอด และการติดตามผลหลังนำไปใช้ พิจารณาทรัพย์สินทางปัญญาเมื่อเกี่ยวข้อง', 'แผนเผยแพร่และนำผลงานไปใช้ประโยชน์']
  ] }
];
const RD_STATUS = { todo: 'ยังไม่เริ่ม', doing: 'กำลังดำเนินการ', done: 'เสร็จแล้ว', na: 'ไม่ใช้ (ระบุเหตุผล)' };
const rdTasks = RD_PHASES.flatMap(phase => phase.tasks);
const rdRecord = id => S.rd.tasks[id] || {};
const rdPercent = () => {
  const finished = rdTasks.filter(([id]) => rdRecord(id).status === 'done').length;
  const running = rdTasks.filter(([id]) => rdRecord(id).status === 'doing').length;
  const skipped = rdTasks.filter(([id]) => rdRecord(id).status === 'na').length;
  const applicable = rdTasks.length - skipped;
  return { finished, running, skipped, applicable, percent: applicable ? Math.round(100 * finished / applicable) : 0 };
};
function rdProgress() {
  const { finished, running, skipped, applicable, percent } = rdPercent();
  const bar = mk('progress', { max: 100, value: percent });
  bar.setAttribute('aria-label', 'ความคืบหน้าโครงการ R&D');
  const summary = 'เสร็จ ' + finished + '/' + applicable + ' ขั้น (' + percent + '%) · กำลังดำเนินการ ' + running
    + ' · ไม่ใช้ ' + skipped + ' จากทั้งหมด ' + rdTasks.length + ' ขั้น';
  return mk('div', { className: 'rd-progress' }, bar, mk('p', { className: 'meta', textContent: summary }));
}
function rdInput(parent, label, obj, key, multiline = false) {
  const input = mk(multiline ? 'textarea' : 'input', { value: obj[key] || '' });
  input.oninput = () => { obj[key] = input.value; save(); };
  parent.append(mk('label', {}, label, input));
  return input;
}
function rdPhaseText(phases) {
  return phases.flatMap(phase => phase.tasks.map(([id, title]) => {
    const task = rdRecord(id);
    return task.work?.trim() ? phase.code + ' ' + id + ' ' + title + ' (สถานะ: ' + (RD_STATUS[task.status] || RD_STATUS.todo) + ')\n' + task.work.trim() : '';
  })).filter(Boolean).join('\n\n');
}
function rdContext() {
  return ['[โครงการวิจัยและพัฒนา R&D]', 'หัวข้อ: ' + (S.rd.topic || '-'), 'หน่วยงาน: ' + (S.rd.dept || '-'),
    'ข้อมูลจริยธรรมที่ผู้วิจัยบันทึก: ' + (S.rd.ethics || '-'), rdPhaseText(RD_PHASES) || '(ยังไม่มีข้อมูลรายระยะ)'].join('\n');
}
function rdPhasePage(phase, index, el) {
  el.replaceChildren(mk('h2', { textContent: phase.code + ' · ' + phase.title }));
  if (S.rd.topic.trim()) el.append(mk('p', { className: 'lead', textContent: S.rd.topic }));
  const progress = mk('div', {}, rdProgress());
  el.append(progress);
  const upstream = rdPhaseText(RD_PHASES.slice(0, index));
  if (upstream) el.append(mk('details', { className: 'carry' }, mk('summary', { textContent: 'ข้อมูลจากระยะก่อนหน้า' }), mk('p', { className: 'rd-context', textContent: upstream })));
  if (index === 0) {
    el.append(mk('p', { className: 'tip', textContent: 'ค้นงานวิจัยและเพิ่มเข้าคลังเพื่อใช้ในข้อ 1.2 ทำแผนและตรวจสถานะจริยธรรมก่อนเก็บข้อมูลภาคสนามตามข้อกำหนดของหน่วยงาน' }));
  }
  phase.tasks.forEach(([id, title, guide, output]) => {
    const record = S.rd.tasks[id] ||= {};
    const card = mk('section', { className: 'item rd-task' }, mk('h3', { textContent: id + ' ' + title }),
      mk('p', { textContent: guide }), mk('p', { className: 'meta', textContent: 'ผลผลิตที่คาดหวัง · ' + output }));
    rdInput(card, 'วิธีดำเนินงาน / ผลที่ได้ / เอกสารประกอบ', record, 'work', true);
    const controls = mk('div', { className: 'grid2' });
    const select = mk('select', {}, ...Object.entries(RD_STATUS).map(([value, textContent]) => mk('option', { value, textContent })));
    select.value = record.status || 'todo';
    controls.append(mk('label', {}, 'สถานะ', select));
    const note = rdInput(controls, 'หมายเหตุ / ผู้รับผิดชอบ', record, 'note');
    note.placeholder = 'ระบุเหตุผลเมื่อไม่ใช้ขั้นนี้';
    const statusMessage = mk('p', { className: 'meta', role: 'status' });
    select.onchange = () => {
      if (select.value === 'na' && !note.value.trim()) {
        statusMessage.textContent = 'กรอกเหตุผลในช่องหมายเหตุก่อนเลือกสถานะไม่ใช้';
        select.value = record.status || 'todo';
        note.focus();
        return;
      }
      statusMessage.textContent = '';
      record.status = select.value;
      save();
      progress.replaceChildren(rdProgress());
    };
    card.append(controls, statusMessage, rdAiBox(phase, id, title, guide, output, record, card.querySelector('textarea')));
    el.append(card);
  });
}
function rdAiBox(phase, id, title, guide, output, record, area) {
  const out = mk('div', { className: 'item', hidden: true });
  const msg = mk('span', { className: 'meta', role: 'status' });
  const buttons = [['ช่วยคิด/ร่างขั้นนี้', 'draft'], ['ตรวจงานที่กรอก', 'review']].map(([label, mode]) => {
    const b = mk('button', { className: 'ghost', type: 'button', textContent: label });
    b.onclick = async () => {
      const work = (record.work || '').trim();
      if (mode === 'review' && !work) { msg.textContent = 'กรอกงานในขั้นนี้ก่อนให้ AI ตรวจ'; return; }
      buttons.forEach(x => { x.disabled = true; });
      msg.textContent = 'AI กำลังทำงาน…';
      const project = S.rd;
      try {
        const task = 'ขั้น ' + phase.code + ' ' + id + ' ' + title + '\nแนวทาง: ' + guide + '\nผลผลิตที่คาดหวัง: ' + output;
        const how = mode === 'draft'
          ? 'ช่วยคิดและร่างเนื้อหาของขั้นนี้เป็นภาษาไทย แยกเป็นหัวข้อสั้นๆ ใช้ข้อมูลจากระยะก่อนหน้าให้ต่อเนื่อง ถ้าข้อมูลไม่พอให้ถามหรือใส่ [รอข้อมูล] ห้ามแต่งตัวเลข ผลการทดลอง หรือเลขอนุมัติจริยธรรม'
          : 'ตรวจงานที่ผู้วิจัยกรอก บอกจุดแข็ง สิ่งที่ขาด ความไม่สอดคล้องกับระยะก่อนหน้า และข้อเสนอแก้ไขเป็นข้อๆ ไม่ต้องเขียนใหม่ทั้งหมด';
        const result = await ai([rdContext(), 'งานวิจัยในคลัง:\n' + (refsText() || '(ไม่มี)'), task,
          work ? 'งานที่กรอกไว้:\n' + work : '', how, 'อ้างอิงเฉพาะ [n] ในคลัง ห้ามแต่งอ้างอิง'].filter(Boolean).join('\n\n'));
        if (S.rd !== project) return;
        const text = String(result).trim();
        if (!text) throw new Error('ยังไม่ได้รับคำตอบจาก AI');
        out.replaceChildren(mk('p', { className: 'rd-context', textContent: text }));
        if (mode === 'draft') {
          const use = mk('button', { className: 'ghost', type: 'button', textContent: 'เพิ่มลงช่องงาน' });
          use.onclick = () => {
            record.work = (record.work ? record.work + '\n\n' : '') + text;
            area.value = record.work;
            save();
            use.disabled = true;
            msg.textContent = 'เพิ่มแล้ว ตรวจและแก้ไขก่อนใช้งาน';
          };
          out.append(use);
        }
        out.hidden = false;
        msg.textContent = 'AI ช่วยร่าง ต้องตรวจความถูกต้องเอง';
      } catch (error) { msg.textContent = error.message; }
      finally { buttons.forEach(x => { x.disabled = false; }); }
    };
    return b;
  });
  return mk('div', {}, mk('div', { className: 'row' }, ...buttons, msg), out);
}
const RD_CHAPTERS = [
  ['intro', 'บทที่ 1 บทนำ', 'สังเคราะห์ปัญหา ความสำคัญ ช่องว่าง และวัตถุประสงค์จาก R1 ให้ต่อเนื่อง'],
  ['lit', 'บทที่ 2 เอกสารและงานวิจัยที่เกี่ยวข้อง', 'สังเคราะห์แนวคิดและหลักฐานที่รองรับองค์ประกอบนวัตกรรมจากงานในคลังและ R1'],
  ['method', 'บทที่ 3 วิธีดำเนินการวิจัย', 'เรียง R1 → D1 → R2 → D2 ระบุแผนและสิ่งที่ทำจริงแยกกัน พร้อมบอกเครื่องมือ กลุ่มตัวอย่าง การตรวจคุณภาพ การวิเคราะห์ และจริยธรรมตามที่มีข้อมูล'],
  ['result', 'บทที่ 4 ผลการวิจัย', 'นำเสนอข้อค้นพบตามระยะและวัตถุประสงค์ แยกผลทดลองใช้ต้นแบบจากผลประเมินจริง และรายงานการปรับปรุงที่เกิดขึ้น'],
  ['discussion', 'บทที่ 5 สรุป อภิปรายผล และข้อเสนอแนะ', 'เชื่อมผลที่บันทึกกับวัตถุประสงค์และงานในคลัง อภิปรายข้อจำกัด แล้วสรุปข้อเสนอแนะและแผนการนำไปใช้จาก D2']
];
function rdReport(el) {
  const project = S.rd;
  el.replaceChildren(mk('h2', { textContent: 'รายงาน R&D 5 บท' }), mk('p', { className: 'lead', textContent: 'ร่างจากข้อมูลที่กรอกทั้งสี่ระยะและงานในคลัง ตรวจเนื้อหาและแหล่งอ้างอิงก่อนส่งออก' }), rdProgress());
  RD_CHAPTERS.forEach(([key, title, hint]) => {
    const sec = mk('section', { className: 'item' });
    const input = rdInput(sec, title, project.chapters, key, true);
    const button = mk('button', { className: 'ghost', type: 'button', textContent: 'ให้ AI ร่างบทนี้' });
    const message = mk('span', { className: 'meta', role: 'status' });
    button.onclick = async () => {
      if (!project.topic.trim() && !rdPhaseText(RD_PHASES)) { message.textContent = 'กรอกหัวข้อหรือข้อมูลรายระยะก่อนร่าง'; return; }
      button.disabled = true;
      message.textContent = 'กำลังร่าง…';
      const original = input.value;
      try {
        const result = await ai([rdContext(), 'งานวิจัยในคลัง:\n' + (refsText() || '(ไม่มี)'), title + ' — ' + hint,
          'เขียนภาษาไทยเชิงวิชาการ ให้หัวข้อและเนื้อหาต่อเนื่อง ใช้ข้อมูลที่บันทึกเท่านั้น ห้ามแต่งผล ตัวเลข สถานะอนุมัติ หรือการอ้างอิง ใช้ [n] ตามรายการในคลังและระบุส่วนที่ยังขาดเป็น [รอข้อมูล]',
          original ? 'ร่างเดิมเพื่อใช้ปรับปรุง:\n' + original : ''].join('\n\n'));
        if (S.rd !== project) return;
        const text = String(result).trim();
        if (!text) throw new Error('ยังไม่ได้รับร่างเนื้อหา');
        if ((project.chapters[key] || '') !== original || !input.isConnected) {
          message.textContent = 'ยังไม่บันทึกร่าง เนื่องจากมีการแก้ไขหรือออกจากหน้านี้';
          return;
        }
        input.value = text;
        project.chapters[key] = text;
        save();
        message.textContent = 'บันทึกร่างแล้ว';
      } catch (error) { message.textContent = error.message; }
      finally { button.disabled = false; }
    };
    sec.append(mk('div', { className: 'row' }, button, message));
    el.append(sec);
  });
  const exportButton = mk('button', { className: 'pri', type: 'button', textContent: 'ดาวน์โหลดรายงาน Word (.doc)' });
  exportButton.onclick = () => {
    if (!RD_CHAPTERS.some(([key]) => project.chapters[key]?.trim())) { toast('กรอกหรือร่างรายงานอย่างน้อยหนึ่งบทก่อนดาวน์โหลด'); return; }
    const title = project.topic.trim() || 'รายงานการวิจัยและพัฒนา';
    const cover = '<h1>' + esc(title) + '</h1><p class="c">' + esc(project.author) + '</p><p class="c">' + esc(project.dept) + '</p>';
    const chapters = RD_CHAPTERS.map(([key, heading]) => '<h1 style="page-break-before:always">' + esc(heading) + '</h1>' + paras(project.chapters[key])).join('');
    const references = S.lib.map((ref, i) => '<p class="ref">' + esc(vancouver(ref, i + 1)) + '</p>').join('');
    dl('rd-report.doc', wordHtml(cover + chapters + '<h1 style="page-break-before:always">บรรณานุกรม</h1>' + (references || '<p>ยังไม่มีรายการอ้างอิงในคลัง</p>'), { title }), 'application/msword');
  };
  el.append(mk('div', { className: 'row' }, exportButton));
}
const RD = [
  { t: 'ภาพรวมโครงการ R&D', r: el => {
    const project = S.rd;
    el.replaceChildren(mk('h2', { textContent: 'การวิจัยและพัฒนา (R&D)' }), mk('p', { className: 'lead', textContent: 'พัฒนานวัตกรรมจากปัญหาหน้างาน ทดลองใช้ ประเมินผล และปรับปรุงก่อนนำไปใช้' }), rdProgress());
    const details = mk('section', { className: 'item' }, mk('h3', { textContent: 'ข้อมูลโครงการ' }));
    rdInput(details, 'ชื่อโครงการ / นวัตกรรม', project, 'topic');
    rdInput(details, 'หน่วยงาน / โรงพยาบาล', project, 'dept');
    rdInput(details, 'ผู้วิจัย / คณะผู้วิจัย', project, 'author');
    const ethics = rdInput(details, 'จริยธรรมการวิจัยและแผนคุ้มครองข้อมูล', project, 'ethics', true);
    ethics.placeholder = 'เช่น แผนยื่นพิจารณา มติหรือเลขที่รับรองเมื่อได้รับ และวิธีจัดการข้อมูล';
    details.append(mk('p', { className: 'meta', textContent: 'ปรึกษาคณะกรรมการจริยธรรมของหน่วยงานก่อนกิจกรรมที่เกี่ยวข้องกับคนหรือข้อมูลผู้ป่วย รวมถึงการสำรวจและทดลองใช้ต้นแบบ กรุณาใช้ข้อมูลสรุปที่ไม่ระบุตัวบุคคล' }));
    const phaseItems = RD_PHASES.map(phase => mk('li', {
      textContent: phase.code + ' ' + phase.title + ' (' + phase.tasks.length + ' ขั้น)'
    }));
    el.append(details, mk('ol', {}, ...phaseItems));
  } },
  R2R[2], R2R[3],
  ...RD_PHASES.map((phase, index) => ({ t: phase.code + ' ' + phase.title, r: el => rdPhasePage(phase, index, el) })),
  { t: 'รายงาน R&D 5 บท', r: rdReport }
];
const steps = () => S.track === 'rd' ? RD : S.track === 'cqi' ? CQI : R2R;
function chooser() {
  $('.layout').classList.add('choose'); $('#steps').innerHTML = ''; $('#trackBtn').hidden = true;
  const m = $('#main');
  m.innerHTML = '<h2>เลือกประเภทงานของคุณ</h2><p class="lead">เลือกหมวดที่ตรงกับงานที่จะทำ เปลี่ยนหมวดภายหลังได้ที่ปุ่ม "เปลี่ยนหมวด" ด้านบน ข้อมูลที่กรอกและคลังงานวิจัยจะยังอยู่</p>'
    + '<div class="grid2"><button class="sug" data-t="r2r"><b>R2R (Routine to Research)</b><br><span class="meta">พัฒนางานประจำให้เป็นงานวิจัย ตั้งแต่หาหัวข้อ ค้นวรรณกรรม ระเบียบวิธี จริยธรรม สถิติ จนถึงเขียนรายงาน</span></button>'
    + '<button class="sug" data-t="cqi"><b>CQI (พัฒนาคุณภาพอย่างต่อเนื่อง)</b><br><span class="meta">แก้ปัญหาหน้างานด้วย PDCA 3 วงล้อ เริ่มจากข้อมูลปัญหาของคุณ AI ช่วยเสนอไอเดีย วิเคราะห์ผล และเขียนรายงาน</span></button>'
    + '<button class="sug" data-t="rd"><b>R&amp;D (การวิจัยและพัฒนา)</b><br><span class="meta">ศึกษาปัญหาและความต้องการ พัฒนาและทดลองใช้ต้นแบบ ประเมินผล ปรับปรุงนวัตกรรม และจัดทำรายงานวิจัย 5 บท</span></button></div>';
  m.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { S.track = b.dataset.t; S.step = 0; save(); go(0); });
}
function updCount() { $('#libCount').textContent = 'คลัง ' + S.lib.length + ' รายการ'; }
function go(i) {
  if (!S.track) { chooser(); updCount(); return; }
  const STEPS = steps();
  $('.layout').classList.remove('choose'); $('#trackBtn').hidden = false;
  S.step = i; save();
  const stepBtn = (s, j) => {
    const cls = j === i ? 'on' : j < i ? 'done' : '';
    const cur = j === i ? ' aria-current="step"' : '';
    return '<button class="' + cls + '" data-i="' + j + '"' + cur + '><span class="n">' + (j + 1) + '</span>' + s.t + '</button>';
  };
  $('#steps').innerHTML = STEPS.map(stepBtn).join('');
  $('#steps').querySelectorAll('button').forEach(b => b.onclick = () => go(+b.dataset.i));
  if (S.track === 'r2r') carryForward();
  const m = $('#main'); STEPS[i].r(m); persistUI(m); showCarry(m, i);
  const offPrev = i === 0 ? 'disabled' : '';
  const offNext = i === STEPS.length - 1 ? 'disabled' : '';
  m.insertAdjacentHTML('beforeend', '<div class="nav"><button class="ghost" id="pv" ' + offPrev + '>← ย้อนกลับ</button><button class="pri" id="nx" ' + offNext + '>ขั้นถัดไป →</button></div>');
  $('#pv').onclick = () => go(i - 1); $('#nx').onclick = () => go(i + 1);
  updCount(); window.scrollTo(0, 0);
}
initAISettings();
$('#trackBtn').onclick = () => { S.track = ''; S.step = 0; save(); go(0); };
$('#resetBtn').onclick = () => { if (confirm('ล้างข้อมูลโครงการและคลังทั้งหมด?')) { S = blank(); save(); go(0); } };
go(S.track ? Math.min(S.step || 0, steps().length - 1) : 0);
