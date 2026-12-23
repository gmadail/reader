import { openEpub } from './epub.js';
import { openZip, makeZip } from './zip.js';
import { allBooks, getFile, saveBook, addBook, removeBook, prefs } from './store.js';
import { Reader, THEMES, FONTS, PAGE } from './reader.js';

const native = window.Android; // só existe dentro da app Android
const $ = (s) => document.querySelector(s);
const el = (tag, p = {}, ...kids) => { const { on, ...a } = p, n = document.createElement(tag); for (const k in a) if (a[k] != null && a[k] !== false) k in n && k !== 'list' ? (n[k] = a[k]) : n.setAttribute(k, a[k]); if (on) n.onclick = on; n.append(...kids.filter((k) => k != null)); return n; };
const ICON = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.3-4.3"/>', add: '<path d="M12 5v14M5 12h14"/>', back: '<path d="m14.5 18-6-6 6-6"/>',
  list: '<path d="M4 6.5h16M4 12h16M4 17.5h16"/>', gallery: '<rect x="8" y="4" width="8" height="11" rx=".5"/><path d="M4 19.5h3M10.5 19.5h3M17 19.5h3"/>',
  more: '<g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/></g>',
};
const icon = (b, k) => { b.innerHTML = `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`; };
let books = [], look = prefs.get(), current = null, epub = null, back = 0;
const dark = matchMedia('(prefers-color-scheme: dark)');
const lookNow = () => ({ ...look, theme: look.theme === 'auto' ? (dark.matches ? 'black' : 'white') : look.theme });

let toastT;
const toast = (t, ms = 3500) => { $('#toast').textContent = t; $('#toast').classList.add('on'); clearTimeout(toastT); if (ms) toastT = setTimeout(() => $('#toast').classList.remove('on'), ms); };

/* Capas */
const covers = new Map();
const PALETTE = [['#22384A', '#E9E4D6'], ['#D8D3C8', '#2A2723'], ['#6F7C74', '#F3F1EA'], ['#EFEDE8', '#1F3A5C'], ['#B9C4C9', '#16262E'], ['#2B2B2B', '#D9D2C5'], ['#7B2E35', '#F2E6DF'], ['#C9BE9F', '#2F3324']];
const NS = 'http://www.w3.org/2000/svg';
function drawnCover(b) {
  const seed = parseInt(b.id.slice(0, 6), 16) || 0, [bg, fg] = PALETTE[seed % PALETTE.length];
  const s = (t, a, txt) => { const n = document.createElementNS(NS, t); for (const k in a) n.setAttribute(k, a[k]); if (txt) n.textContent = txt; return n; };
  const svg = s('svg', { viewBox: '0 0 200 300', 'aria-hidden': 'true' }); svg.append(s('rect', { width: 200, height: 300, fill: bg }));
  const rows = ['']; for (const w of b.title.split(' ')) { if ((rows.at(-1) + ' ' + w).length > 15 && rows.at(-1)) rows.push(w); else rows[rows.length - 1] = (rows.at(-1) + ' ' + w).trim(); }
  const f = 'Newsreader,Georgia,serif', cut = (t, n) => t.length > n ? t.slice(0, n - 1) + '…' : t;
  rows.slice(0, 4).forEach((r, i) => svg.append(s('text', { x: 18, y: 38 + i * 23, 'font-size': 21, fill: fg, 'font-family': f }, cut(i === 3 && rows.length > 4 ? r + '…' : r, 17))));
  const top = 60 + Math.min(4, rows.length) * 23, k = (seed >> 4) % 3;
  for (let i = 0; i < 7; i++) {
    const y = top + 20 + i * 13;
    svg.append(k === 0 ? s('path', { d: `M18 ${y}q41-22 82 0t82 0`, fill: 'none', stroke: fg, 'stroke-width': 1.5 }) : k === 1 ? s('path', { d: `M${34 + i * 22} ${top + 10}V${top + 104}`, stroke: fg, 'stroke-width': 1.5 }) : s('circle', { cx: 100, cy: top + 56, r: 8 + i * 7, fill: 'none', stroke: fg, 'stroke-width': 1.5 }));
  }
  svg.append(s('text', { x: 18, y: 282, 'font-size': 12.5, fill: fg, 'font-family': f }, cut(b.author, 28)));
  return svg;
}
function cover(b) {
  const box = el('span', { className: 'cv' });
  if (!b.cover) box.append(drawnCover(b));
  else { if (!covers.has(b.id)) covers.set(b.id, URL.createObjectURL(new Blob([b.cover], { type: 'image/jpeg' }))); box.append(el('img', { src: covers.get(b.id), alt: '', loading: 'lazy', decoding: 'async' })); }
  return box;
}
async function smallCover(blob) {
  if (!blob) return null;
  const u = URL.createObjectURL(blob);
  try {
    const m = new Image(); m.src = u; await m.decode();
    const w = Math.min(560, m.naturalWidth || 560), h = Math.round(w * (m.naturalHeight || 840) / (m.naturalWidth || 560)), c = el('canvas', { width: w, height: h }), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(m, 0, 0, w, h);
    return await (await new Promise((r) => c.toBlob(r, 'image/jpeg', .85)))?.arrayBuffer() ?? null;
  } catch { return null; } finally { URL.revokeObjectURL(u); }
}

/* Biblioteca */
const byRecent = (a, b) => (b.opened || b.added) - (a.opened || a.added);
function press(b) {
  let t, held = false;
  const n = el('button', { 'aria-label': `${b.title}, ${b.author}`, on: () => { if (!held) openBook(b); held = false; } });
  n.oncontextmenu = (e) => { e.preventDefault(); clearTimeout(t); held = true; bookSheet(b); setTimeout(() => { held = false; }, 700); };
  n.onpointerdown = (e) => { held = false; if (e.pointerType === 'touch') t = setTimeout(() => { held = true; bookSheet(b); }, 550); };
  n.onpointerup = n.onpointercancel = n.onpointerleave = () => clearTimeout(t);
  return n;
}
function render() {
  const q = $('#q').value.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(), shelf = $('#shelf');
  const list = books.filter((b) => (b.title + ' ' + b.author).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().includes(q)).sort(byRecent);
  icon($('#bView'), look.view === 'gallery' ? 'list' : 'gallery'); $('#bView').ariaLabel = look.view === 'gallery' ? 'Ver em lista' : 'Ver em galeria';
  for (const s of ['#bSearch', '#bView']) $(s).hidden = !books.length;
  shelf.replaceChildren();
  if (!books.length) return shelf.append(el('div', { className: 'empty' }, el('b', {}, 'Ainda não há livros'), 'Escolhe ficheiros EPUB deste aparelho.', el('br'), el('button', { on: () => $('#fBooks').click() }, 'Juntar livros')));
  if (!list.length) return shelf.append(el('div', { className: 'empty' }, 'Nenhum livro com esse nome.'));
  if (look.view === 'gallery' && !q) {
    const [h, ...rest] = list, b = press(h); b.className = 'hero';
    const fill = el('i'); fill.style.width = (h.pct || 0) + '%';
    b.append(cover(h), el('b', {}, h.title), el('span', { className: 'a' }, h.author), el('div', { className: 'bar' }, fill));
    shelf.append(b, el('div', { className: 'grid' }, ...rest.map((r) => { const n = press(r); n.append(cover(r)); return n; })));
  } else {
    const box = el('div', { className: 'list' });
    for (const [name, f] of [['A ler', (b) => b.opened && b.pct < 100], ['Por ler', (b) => !b.opened], ['Lidos', (b) => b.opened && b.pct === 100]]) {
      const part = list.filter(f); if (!part.length) continue;
      box.append(el('h2', {}, name), ...part.map((b) => { const n = press(b); n.className = 'row'; n.append(cover(b), el('span', {}, el('b', {}, b.title), el('span', { className: 'a' }, b.author)), el('em', {}, name === 'A ler' ? b.pct + '%' : '')); return n; }));
    }
    shelf.append(box);
  }
}
const why = { drm: 'está protegido e só abre na app da loja', 'not-zip': 'não é um EPUB', 'not-epub': 'não é um EPUB válido' };
async function idOf(file) {
  const h = await crypto.subtle.digest('SHA-256', await new Blob([file.slice(0, 262144), file.slice(-65536), String(file.size)]).arrayBuffer());
  return [...new Uint8Array(h)].slice(0, 12).map((x) => x.toString(16).padStart(2, '0')).join('');
}
async function importFiles(files) {
  let ok = 0, last = null; const bad = [];
  navigator.storage?.persist?.();
  for (const f of files) {
    try {
      toast(`A juntar ${f.name}`, 0);
      const id = await idOf(f); const have = books.find((b) => b.id === id); if (have) { last = have; ok++; continue; }
      const e = await openEpub(f), counts = await e.counts((p) => toast(`A juntar ${f.name}, ${Math.round(p * 100)}%`, 0));
      const b = { id, title: e.title || f.name.replace(/\.epub$/i, ''), author: e.author, cover: await smallCover(await e.cover().catch(() => null)), counts, toc: await e.toc().then(e.locate).catch(() => []), added: Date.now(), opened: 0, pct: 0, pos: null };
      e.close(); await addBook(b, f); books.push(b); last = b; ok++;
    } catch (err) { console.warn(err); bad.push(`${f.name} ${err?.name === 'QuotaExceededError' ? 'não cabe no espaço livre' : why[err?.message] || 'não abriu'}`); }
  }
  render(); toast(bad.length ? bad.join('. ') + '.' : ok === 1 ? 'Livro junto.' : `${ok} livros juntos.`, bad.length ? 7000 : 2500);
  return ok === 1 && !bad.length ? last : null;
}

/* Painéis. Cada painel conta como um passo, para o "voltar" do aparelho o fechar primeiro */
let lastFocus;
function sheet(label, ...kids) { lastFocus = document.activeElement; const s = $('#sheet'); s.ariaLabel = label; s.replaceChildren(...kids); s.hidden = $('#veil').hidden = false; s.scrollTop = 0; s.style.animation = 'none'; s.offsetHeight; s.style.animation = ''; s.focus({ preventScroll: true }); if (!history.state?.sheet) history.pushState({ ...history.state, sheet: 1 }, ''); }
function closeSheet() { hideSheet(); if (history.state?.sheet) history.back(); }
function exitBook() { const n = history.state?.sheet ? 2 : 1; hideSheet(); history.go(-n); }
function hideSheet() { if ($('#sheet').hidden) return; $('#sheet').hidden = $('#veil').hidden = true; $('#reader').classList.remove('chrome'); lastFocus?.focus?.({ preventScroll: true }); }
const item = (label, on, extra, now) => el('button', { className: 'item', on, 'aria-current': now ? 'true' : null }, el('span', {}, ...[label].flat()), extra ? el('em', {}, extra) : null);
function bookSheet(b) {
  sheet(b.title, el('h3', {}, b.title), item('Abrir', () => { hideSheet(); openBook(b); }), b.opened ? item('Marcar como por ler', async () => { Object.assign(b, { opened: 0, pct: 0, pos: null }); await saveBook(b); closeSheet(); render(); }) : null,
    item('Apagar deste aparelho', () => sheet('Apagar', el('h3', {}, `Apagar "${b.title}"?`), el('p', {}, 'O livro e a página onde ias saem deste aparelho.'), item('Apagar', async () => { await removeBook(b.id); books = books.filter((x) => x !== b); closeSheet(); render(); }), item('Cancelar', closeSheet))));
}
function moreSheet() {
  sheet('Mais opções', books.length ? item(['Guardar cópia', el('small', {}, 'Todos os livros e a página de cada um, num ficheiro')], backup) : null, item(['Abrir uma cópia', el('small', {}, 'Traz de volta os livros guardados')], () => { closeSheet(); $('#fBackup').click(); }));
}
async function backup() {
  closeSheet(); toast('A preparar a cópia', 0);
  try {
    const entries = [], b64 = (b) => b && new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.readAsDataURL(new Blob([b])); });
    entries.push(['library.json', new Blob([JSON.stringify(await Promise.all(books.map(async (b) => ({ ...b, cover: await b64(b.cover) }))))])]);
    for (const b of books) entries.push([`books/${b.id}.epub`, await getFile(b.id)]);
    const zip = await makeZip(entries), name = `books-${new Date().toISOString().slice(0, 10)}.zip`;
    if (native) {
      let good = native.saveBegin(name);
      for (let i = 0; good && i < zip.size; i += 1572864) good = native.saveChunk(await b64(zip.slice(i, i + 1572864)));
      if (!native.saveEnd(good)) throw new Error('save');
      return toast('Cópia guardada na pasta Download.');
    }
    const u = URL.createObjectURL(zip), a = el('a', { href: u, download: name });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); toast('Cópia pronta.');
  } catch (e) { console.warn(e); toast('A cópia não ficou feita. Tenta outra vez.'); }
}
async function restore(file) {
  try {
    toast('A abrir a cópia', 0);
    const z = await openZip(file), list = JSON.parse(await z.text('library.json')); let n = 0;
    for (const b of list) {
      const f = /^[0-9a-f]{24}$/.test(b.id) && await z.read(`books/${b.id}.epub`); if (!f) continue;
      const c = { ...b, title: String(b.title), author: String(b.author), pct: +b.pct || 0, cover: b.cover ? Uint8Array.from(atob(b.cover), (x) => x.charCodeAt(0)).buffer : null };
      const old = books.find((x) => x.id === c.id); if (old && (old.opened || 0) >= (c.opened || 0)) { n++; continue; }
      await addBook(c, f); books = [...books.filter((x) => x.id !== c.id), c]; n++;
    }
    render(); toast(n === 1 ? '1 livro na cópia.' : `${n} livros na cópia.`);
  } catch (e) { console.warn(e); toast('Este ficheiro não é uma cópia dos livros.', 6000); }
}

/* Leitor */
let state = null, saveT, lock;
const reader = new Reader($('#pages'), (s) => {
  state = s; $('#rPage').textContent = `${s.page} de ${reader.pageCount}`;
  const c = chapterAt(s.at, s.last); $('#rTitle span').textContent = c?.label || current.title;
  Object.assign(current, { pos: { at: s.at, off: s.off, page: s.page }, pct: s.pct, opened: Date.now() });
  clearTimeout(saveT); saveT = setTimeout(() => current && saveBook(current), 400);
});
const chapterAt = (at, off) => current.toc.filter((c) => c.at < at || (c.at === at && c.off <= off)).at(-1);
function paint() { const t = THEMES[lookNow().theme], r = $('#reader').style; r.setProperty('--rb', t.bg); r.setProperty('--ri', t.ink); r.setProperty('--rm', t.mute); }
const awake = async () => { try { if (current && !document.hidden) lock = await navigator.wakeLock?.request('screen'); } catch {} };
async function openBook(b) {
  if (current) return; current = b; $('#toast').classList.remove('on');
  try {
    paint(); $('#rTitle span').textContent = b.title; $('#rPage').textContent = ''; $('#reader').hidden = false; $('#library').inert = true;
    history[history.state?.sheet ? 'replaceState' : 'pushState']({ reading: 1 }, '');
    epub = await openEpub(await getFile(b.id)); if (current !== b) return epub.close();
    native?.reading(true);
    if (b.toc.some((c) => c.off == null)) await epub.locate(b.toc); // livros juntos antes de isto existir
    if (current !== b) return epub.close();
    await reader.open(epub, b.counts, lookNow(), b.pos); awake();
  } catch (e) { console.warn(e); toast('Este livro não abriu.'); if (current) exitBook(); }
}
function leave() {
  if (!current) return; clearTimeout(saveT); if (state) saveBook(current);
  $('#reader').hidden = true; $('#library').inert = false; $('#rReturn').hidden = true; back = 0;
  reader.close(); current = state = epub = null; lock?.release?.(); lock = null; native?.reading(false); render();
}
function jumpFrom(fn) { const from = state.page; closeSheet(); document.activeElement?.blur(); fn().then(() => { if (!state || state.page === from) return; back = from; $('#rReturn').textContent = `Voltar à página ${from}`; $('#rReturn').hidden = false; }); }
function settings() {
  $('#reader').classList.add('chrome');
  const change = (p) => { look = { ...look, ...p }; prefs.set(p); paint(); draw(); reader.relook(lookNow()); };
  const draw = () => {
    const pick = (o, key, name) => Object.keys(o).map((k) => { const n = el('button', { 'aria-pressed': String(look[key] === k), on: () => change({ [key]: k }) }, el('b', {}, name ? name(k) : o[k])); if (key === 'font') n.style.fontFamily = `"${FONTS[k]}"`; return n; });
    const r = el('input', { type: 'range', min: .7, max: 2, step: .1, 'aria-label': 'Tamanho da letra' }); r.value = look.size;
    const v = () => r.style.setProperty('--v', (r.value - .7) / 1.3 * 100 + '%'); v(); r.oninput = v; r.onchange = () => change({ size: +r.value });
    const step = (d) => () => change({ size: Math.round(Math.min(2, Math.max(.7, look.size + d)) * 10) / 10 });
    const small = el('button', { 'aria-label': 'Letra mais pequena', on: step(-.1) }, 'A'), big = el('button', { 'aria-label': 'Letra maior', on: step(.1) }, 'A'); small.style.fontSize = '17px'; big.style.fontSize = '30px';
    const names = { auto: 'Automático', white: 'Branco', sepia: 'Sépia', grey: 'Cinzento', black: 'Preto' };
    const dots = el('div', { className: 'dots' }, ...Object.keys(names).map((k) => { const t = THEMES[k], n = el('button', { 'aria-label': names[k], 'aria-pressed': String(look.theme === k), on: () => change({ theme: k }) }, k === 'auto' ? '' : 'Aa'); n.style.cssText = t ? `background:${t.bg};color:${t.ink}` : 'background:linear-gradient(115deg,#fff 50%,#0C0C0C 50%)'; return n; }));
    $('#sheet').replaceChildren(el('div', { className: 'set' }, el('div', { className: 'size' }, small, r, big), dots, el('div', { className: 'opts' }, ...pick(FONTS, 'font', (k) => k)), el('div', { className: 'opts s' }, el('span', {}, 'Mudar de página'), ...pick({ slide: 'Deslizar', none: 'Imediato' }, 'turn'))));
  };
  sheet('Ajustes de leitura'); draw();
}
function chapters() {
  const now = chapterAt(state.at, state.last);
  sheet('Capítulos', el('h3', {}, current.title), ...(current.toc.length ? current.toc.map((c) => { const n = item(c.label, () => jumpFrom(() => reader.goId(c.at, c.id, reader.pageNumber(c.at, c.off))), String(reader.pageNumber(c.at, c.off)), c === now); n.style.paddingLeft = Math.min(3, c.depth) * 18 + 'px'; return n; }) : [el('p', {}, 'Este livro não traz lista de capítulos.')]));
  $('#sheet [aria-current=true]')?.scrollIntoView({ block: 'center' });
}
function pages() {
  const max = reader.pageCount, num = el('input', { type: 'text', inputMode: 'numeric', maxLength: 6, 'aria-label': 'Número da página' }), r = el('input', { type: 'range', min: 1, max, step: 1, 'aria-label': 'Escolher página' }), where = el('div', { className: 'where' });
  const fit = (n) => Math.max(1, Math.min(max, parseInt(n) || state.page));
  const sync = (n, from) => { if (from !== num) num.value = n; if (from !== r) r.value = n; r.style.setProperty('--v', (max > 1 ? (r.value - 1) / (max - 1) : 1) * 100 + '%'); const p = reader.place(fit(n)); where.textContent = chapterAt(p.at, p.off + PAGE - 1)?.label || '\u00a0'; };
  const go = () => { const n = fit(num.value); jumpFrom(() => reader.goPage(n)); };
  num.oninput = () => sync(fit(num.value), num); r.oninput = () => sync(+r.value, r); num.onfocus = () => num.select(); num.onkeydown = (e) => { if (e.key === 'Enter') go(); };
  sync(state.page); sheet('Ir para uma página', el('div', { className: 'jump' }, num, `de ${max}`), where, r, el('button', { className: 'go', on: go }, 'Ir para a página'));
}

/* Toques: lados mudam de página, meio abre os ajustes */
{
  const t = $('#touch'); let s = null;
  t.onpointerdown = (e) => { if (!e.isPrimary || !state) return; s = { x: e.clientX, y: e.clientY, at: e.timeStamp, dx: 0, move: false }; t.setPointerCapture(e.pointerId); };
  t.onpointermove = (e) => { if (!s) return; s.dx = e.clientX - s.x; if (!s.move && Math.abs(s.dx) > 10) s.move = true; if (s.move) reader.drag(s.dx); };
  // o toque que abre um painel não pode carregar também no que aparece por baixo do dedo
  t.addEventListener('touchend', (e) => e.preventDefault(), { passive: false });
  t.onpointercancel = () => { if (s?.move) reader.drop(); s = null; };
  t.onpointerup = (e) => {
    if (!s) return; const { dx, move, at } = s; s = null;
    if (move) return Math.abs(dx) > innerWidth * .2 || (Math.abs(dx) > 24 && e.timeStamp - at < 300) ? next(dx < 0 ? 1 : -1, dx) : reader.drop();
    const l = reader.linkAt(e.clientX, e.clientY);
    if (l?.out) return void open(l.out, '_blank', 'noopener');
    if (l) return l.at >= 0 ? jumpFrom(() => reader.goId(l.at, l.id)) : undefined;
    const f = e.clientX / innerWidth; f < .3 ? next(-1) : f > .7 ? next(1) : settings();
  };
}
let turned = 0;
const next = (d, dx) => { if (!$('#rReturn').hidden && ++turned > 3) { turned = 0; $('#rReturn').hidden = true; } reader.turn(d, dx); };
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') return $('#sheet').hidden ? current && exitBook() : closeSheet();
  if (!current || !$('#sheet').hidden) return;
  if (['ArrowRight', 'PageDown', ' '].includes(e.key) && e.target.tagName !== 'BUTTON' || e.key === 'ArrowRight') { e.preventDefault(); next(1); } else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); next(-1); }
});
// o teclado não pode tapar o painel
visualViewport?.addEventListener('resize', () => { const v = visualViewport; document.documentElement.style.setProperty('--kb', (v.scale > 1.01 ? 0 : Math.max(0, Math.round(innerHeight - v.height))) + 'px'); });
let sizeT, wide = innerWidth;
addEventListener('resize', () => { clearTimeout(sizeT); sizeT = setTimeout(() => { if (state && (innerWidth !== wide || !(document.activeElement instanceof HTMLInputElement))) reader.relook(lookNow()); wide = innerWidth; }, 200); });
dark.addEventListener('change', () => { if (current && look.theme === 'auto') { paint(); reader.relook(lookNow()); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (current && state) saveBook(current); } else awake(); });
addEventListener('popstate', (e) => { if (!e.state?.sheet) hideSheet(); if (!e.state?.reading) leave(); });

for (const [id, k] of [['#bSearch', 'search'], ['#bAdd', 'add'], ['#bMore', 'more'], ['#bBack', 'back']]) icon($(id), k);
// o véu tapa o botão de voltar: vê se o toque foi em cima dele
let veilDown = false;
$('#veil').onpointerdown = () => { veilDown = true; };
$('#veil').onclick = (e) => { if (!veilDown) return; veilDown = false; $('#reader').classList.contains('chrome') && e.clientX < 72 && e.clientY < 90 ? exitBook() : closeSheet(); };
$('#bAdd').onclick = () => $('#fBooks').click(); $('#bMore').onclick = moreSheet;
$('#bView').onclick = () => { look.view = look.view === 'gallery' ? 'list' : 'gallery'; prefs.set({ view: look.view }); render(); };
$('#bSearch').onclick = () => { const q = $('#q'); q.hidden = !q.hidden; q.value = ''; q.hidden ? render() : q.focus(); };
$('#q').oninput = render;
$('#bBack').onclick = exitBook;
$('#rTitle').onclick = () => state && chapters(); $('#rPage').onclick = () => state && pages();
$('#rReturn').onclick = () => { $('#rReturn').hidden = true; reader.goPage(back); };
$('#fBooks').onchange = (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) importFiles(f); };
$('#fBackup').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) restore(f); };
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); if (!current && e.dataTransfer.files.length) importFiles([...e.dataTransfer.files]); });

if (history.state) history.replaceState(null, '');
books = await allBooks(); render();
if (native) {
  document.documentElement.classList.add('native');
  window.nativeInsets = () => { const [t, b] = native.insets().split(','), s = document.documentElement.style; s.setProperty('--st', t + 'px'); s.setProperty('--sb', b + 'px'); };
  nativeInsets();
  // livros abertos a partir de outra app (Ficheiros, email...): juntam-se e, se for só um, abre logo
  window.takeFiles = async () => {
    const list = JSON.parse(native.take()); if (!list.length) return;
    if (current) { exitBook(); for (let i = 0; current && i < 40; i++) await new Promise((r) => setTimeout(r, 25)); }
    const files = [];
    for (const f of list) { const r = await fetch('/_in/' + f.i).catch(() => null); if (r?.ok) files.push(new File([await r.blob()], f.name)); else toast(`${f.name} não abriu.`); }
    const b = files.length && await importFiles(files); if (b) openBook(b);
  };
  takeFiles();
} else if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
