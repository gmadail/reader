import { textNodes } from './epub.js';

export const PAGE = 1500; // letras por página: assim o número é o mesmo em qualquer aparelho e tamanho de letra
export const THEMES = {
  white: { bg: '#ffffff', ink: '#161616', mute: '#757575' }, sepia: { bg: '#F1E9D8', ink: '#3A3226', mute: '#7A6D58' },
  grey: { bg: '#4A4A4A', ink: '#E6E6E6', mute: '#BDBDBD' }, black: { bg: '#0C0C0C', ink: '#EDEDED', mute: '#929292' },
};
export const FONTS = { Newsreader: 'Newsreader', Garamond: 'EB Garamond', Atkinson: 'Atkinson Hyperlegible' };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let fontCss;
const fonts = () => fontCss ??= (async () => (await Promise.all([
  ['Newsreader', 'newsreader', 'normal'], ['Newsreader', 'newsreader-italic', 'italic'], ['EB Garamond', 'ebgaramond', 'normal'], ['EB Garamond', 'ebgaramond-italic', 'italic'],
  ['Atkinson Hyperlegible', 'atkinson', 'normal'], ['Atkinson Hyperlegible', 'atkinson-italic', 'italic'],
].map(async ([fam, file, style]) => {
  try {
    const r = await fetch(`fonts/${file}.woff2`); if (!r.ok) return '';
    return `@font-face{font-family:"${fam}";font-style:${style};font-weight:${fam[0] === 'A' ? '400' : '400 700'};src:url("${URL.createObjectURL(await r.blob())}") format("woff2")}`;
  } catch { return ''; }
}))).join(''))();

// Um capítulo aberto, partido em páginas. Sem scripts e sem acesso à internet.
class View {
  static async make(host, book, i, look) {
    const v = new View(); v.i = i; v.x = 0; v.page = 0;
    v.el = document.createElement('iframe');
    v.el.setAttribute('sandbox', 'allow-same-origin'); v.el.tabIndex = -1; v.el.title = 'Texto do livro';
    v.el.style.visibility = 'hidden';
    v.el.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src blob: data:; style-src 'unsafe-inline' blob:; font-src blob: data:; media-src blob:"></head><body></body></html>`;
    const [s] = await Promise.all([book.section(i), new Promise((r) => { v.el.onload = r; host.append(v.el); })]);
    const d = v.doc = v.el.contentDocument;
    d.documentElement.lang = s.lang || book.lang || 'pt';
    for (const c of [await fonts(), ...s.styles]) { const n = d.createElement('style'); n.textContent = c; d.head.append(n); }
    v.style = d.createElement('style'); d.head.append(v.style);
    for (const a of s.body.attributes) if (/^(class|id|dir)$/.test(a.name)) d.body.setAttribute(a.name, a.value);
    d.body.append(...[...s.body.childNodes].map((n) => d.importNode(n, true)));
    v.layout(look);
    await Promise.race([Promise.all([d.fonts.ready, ...[...d.images].map((m) => m.decode().catch(() => {}))]), wait(2500)]);
    v.layout(look);
    v.nodes = textNodes(d.body); let c = 0; v.starts = v.nodes.map((n) => (c += n.length) - n.length); v.chars = c;
    return v;
  }
  layout({ size, theme, font }) {
    const W = this.W = innerWidth, H = innerHeight, n = W >= 900 && W > H ? 2 : 1;
    const m = Math.round(n === 2 ? W * .06 : W < 500 ? W * .08 : W * .13), top = W < 500 ? 104 : 88, bottom = W < 500 ? 92 : 80;
    const col = W / n - 2 * m, h = H - top - bottom, t = THEMES[theme], px = (W < 500 ? 20 : 22) * size;
    this.style.textContent = `
html{margin:0!important;padding:0!important;height:100%!important;overflow:hidden!important;background:${t.bg}!important;font-size:${px}px!important}
body{position:absolute!important;box-sizing:content-box!important;left:${m}px!important;top:${top}px!important;margin:0!important;padding:0!important;border:0!important;width:${W - 2 * m}px!important;max-width:none!important;height:${h}px!important;column-width:${col}px!important;column-gap:${2 * m}px!important;column-fill:auto!important;color:${t.ink}!important;background:none!important;font-size:${px}px!important;line-height:1.58!important;text-align:justify;hyphens:auto;-webkit-hyphens:auto;overflow-wrap:break-word;-webkit-text-size-adjust:none;will-change:transform}
body *:not(code):not(pre):not(kbd){font-family:"${FONTS[font]}",Georgia,serif!important}body{font-family:"${FONTS[font]}",Georgia,serif!important}
body *{color:inherit!important;background-color:transparent!important;max-width:100%!important;float:none}
p,li,blockquote,dd{line-height:inherit!important;orphans:2;widows:2}
h1,h2,h3,h4,h5,h6{font-weight:400!important;line-height:1.25!important;hyphens:none;break-after:avoid;text-align:center}
img,svg,video{max-width:100%!important;max-height:${h - 8}px!important;object-fit:contain;break-inside:avoid;height:auto}
a{text-decoration-thickness:1px;text-underline-offset:.15em}pre{white-space:pre-wrap!important}
table{display:block;overflow:hidden}`;
    this.pages = Math.max(1, Math.ceil(Math.round((this.doc.body.scrollWidth + 2 * m) / (col + 2 * m)) / n));
    this.m = m;
  }
  pageAt(rect) { return Math.min(this.pages - 1, Math.max(0, Math.floor((rect.left - this.x + 1) / this.W))); }
  charPage(k, c) {
    const n = this.nodes[k], r = this.doc.createRange();
    for (let i = Math.min(c, n.length - 1); i < n.length; i++) { r.setStart(n, i); r.setEnd(n, i + 1); const b = r.getClientRects()[0]; if (b && (b.width || b.height)) return this.pageAt(b); }
    for (let i = Math.min(c, n.length - 1); i >= 0; i--) { r.setStart(n, i); r.setEnd(n, i + 1); const b = r.getClientRects()[0]; if (b) return this.pageAt(b); }
    return 0;
  }
  // letra com que começa uma página
  offsetAt(page) {
    if (page <= 0 || !this.nodes.length) return 0;
    if (page >= this.pages) return this.chars;
    let a = 0, b = this.nodes.length - 1;
    while (a < b) { const k = (a + b) >> 1; this.charPage(k, this.nodes[k].length - 1) >= page ? b = k : a = k + 1; }
    let lo = 0, hi = this.nodes[a].length - 1;
    while (lo < hi) { const c = (lo + hi) >> 1; this.charPage(a, c) >= page ? hi = c : lo = c + 1; }
    return this.starts[a] + lo;
  }
  pageOf(off) {
    if (!this.nodes.length) return 0;
    if (off >= this.chars) return this.pages - 1;
    let a = 0, b = this.nodes.length - 1;
    while (a < b) { const k = (a + b + 1) >> 1; this.starts[k] <= off ? a = k : b = k - 1; }
    return this.charPage(a, off - this.starts[a]);
  }
  pageOfId(id) { const n = id && (this.doc.getElementById(id) || this.doc.getElementsByName(id)[0]); const r = n && (n.getClientRects()[0] || n.getBoundingClientRect()); return r ? this.pageAt(r) : 0; }
  move(x, ms) { this.x = x; const s = this.doc.body.style; s.transition = ms ? `transform ${ms}ms cubic-bezier(.2,.7,.3,1)` : 'none'; s.transform = `translate3d(${x}px,0,0)`; }
  slide(x, ms) { const s = this.el.style; s.transition = ms ? `transform ${ms}ms cubic-bezier(.2,.7,.3,1)` : 'none'; s.transform = `translate3d(${x}px,0,0)`; }
  show(page) { this.page = Math.max(0, Math.min(this.pages - 1, page)); this.move(-this.page * this.W); this.slide(0); }
}

export class Reader {
  constructor(host, on) { this.host = host; this.on = on; this.near = {}; this.busy = Promise.resolve(); }
  async open(book, counts, look, pos) {
    this.book = book; this.look = look; this.counts = counts;
    let c = 0; this.before = counts.map((n) => (c += n) - n); this.total = Math.max(1, c);
    this.pageCount = Math.max(1, Math.ceil(c / PAGE));
    this.want = pos?.page <= this.pageCount ? pos.page : 0; // o número não muda por reabrir ou mudar a letra
    await this.to(pos?.at ?? 0, (v) => v.pageOf(pos?.off ?? 0));
  }
  // os pedidos fazem-se um de cada vez, para toques rápidos não se atropelarem
  queue(fn) { const b = this.book; return this.busy = this.busy.then(() => b && this.book === b && fn()).catch((e) => console.error(e)); }
  view(i) { return this.near[i] ??= View.make(this.host, this.book, i, this.look); }
  to(i, page) { return this.queue(async () => { await this.set(i, page); }); }
  async set(i, page) {
    i = Math.max(0, Math.min(this.book.spine.length - 1, i));
    const b = this.book, v = await this.view(i); if (this.book !== b) return;
    v.show(typeof page === 'function' ? page(v) : page);
    this.cur = v; this.settle();
  }
  settle() {
    const c = this.cur;
    for (const k of Object.keys(this.near)) {
      const j = +k, p = this.near[k];
      if (Math.abs(j - c.i) > 1) { delete this.near[k]; p.then((v) => v.el.remove()); } else p.then((v) => { v.el.style.visibility = v === this.cur ? 'visible' : 'hidden'; });
    }
    clearTimeout(this.idle);
    this.idle = setTimeout(() => { for (const j of [c.i + 1, c.i - 1]) if (this.book && this.cur === c && j >= 0 && j < this.book.spine.length) this.view(j); }, 250);
    this.off = c.offsetAt(c.page);
    this.on({ at: c.i, off: this.off, last: Math.max(this.off, c.offsetAt(c.page + 1) - 1), page: this.num = this.number(), pct: this.percent(), end: this.isEnd() });
  }
  isEnd() { return this.cur.i === this.book.spine.length - 1 && this.cur.page === this.cur.pages - 1; }
  number() {
    const w = this.want; this.want = 0;
    if (this.isEnd()) return this.pageCount;
    if (w) return w;
    return Math.min(this.pageCount, Math.floor((this.before[this.cur.i] + this.off) / PAGE) + 1);
  }
  percent() { return this.isEnd() ? 100 : Math.min(99, Math.floor((this.before[this.cur.i] + this.off) / this.total * 100)); }
  place(n) { const c = Math.min(this.total - 1, (n - 1) * PAGE); let i = 0; while (i < this.before.length - 1 && this.before[i + 1] <= c) i++; return { at: i, off: c - this.before[i] }; }
  goPage(n) { n = Math.max(1, Math.min(this.pageCount, n | 0)); const p = this.place(n); return this.queue(async () => { this.want = n; await this.set(p.at, (v) => v.pageOf(p.off)); this.want = 0; }); }
  pageNumber(i, off) { return Math.min(this.pageCount, Math.floor((this.before[i] + off) / PAGE) + 1); }
  goId(i, id, n = 0) { return this.queue(async () => { this.want = n; await this.set(i, (v) => v.pageOfId(id)); this.want = 0; }); }
  relook(look) {
    this.look = look;
    return this.queue(async () => {
      const c = this.cur, off = this.off, b = this.book;
      for (const k of Object.keys(this.near)) if (+k !== c.i) { const p = this.near[k]; delete this.near[k]; p.then((v) => v.el.remove()); }
      c.move(0); c.layout(look); await c.doc.fonts.ready; if (this.book !== b) return; c.layout(look);
      c.show(c.pageOf(off)); this.want = this.num; this.settle(); this.off = off;
    });
  }
  neighbour(dir) { const c = this.cur, p = c.page + dir; if (p >= 0 && p < c.pages) return c; const j = c.i + dir; return j >= 0 && j < this.book.spine.length ? j : null; }
  turn(dir, dx = 0) {
    return this.queue(async () => {
      const b = this.book, c = this.cur, W = c.W, n = this.neighbour(dir), ms = this.look.turn === 'slide' && !calm.matches ? 240 : 0;
      if (n === null) { c.move(-c.page * W, 160); return; }
      if (n === c) {
        c.page += dir; c.move(-c.page * W, ms); if (ms) await wait(ms); if (this.book !== b) return; c.move(-c.page * W); this.settle(); return;
      }
      const v = await this.view(n); if (this.book !== b) return;
      v.show(dir > 0 ? 0 : v.pages - 1);
      if (ms) {
        c.move(-c.page * W); c.slide(dx); v.slide(dx + dir * W); v.el.style.visibility = 'visible';
        v.el.getBoundingClientRect(); c.slide(-dir * W, ms); v.slide(0, ms); await wait(ms); if (this.book !== b) return;
      }
      this.cur = v; this.settle();
    });
  }
  drag(dx) {
    const c = this.cur; if (!c || this.look.turn !== 'slide') return;
    const n = this.neighbour(dx < 0 ? 1 : -1);
    c.move(-c.page * c.W + (n === null ? dx * .25 : dx));
  }
  drop() { const c = this.cur; c?.move(-c.page * c.W, 160); }
  linkAt(x, y) { const a = this.cur?.doc.elementFromPoint(x, y)?.closest('a[href],a'); const h = a && (a.getAttribute('href') || a.getAttributeNS('http://www.w3.org/1999/xlink', 'href')); return h ? (/^(https?|mailto):/i.test(h) ? { out: h } : this.book.link(this.cur.i, h)) : null; }
  // um capítulo fechado a meio nunca acaba de carregar: a fila recomeça do zero
  close() { clearTimeout(this.idle); this.busy = Promise.resolve(); this.want = 0; this.book?.close(); this.book = null; this.cur = null; this.near = {}; this.host.replaceChildren(); }
}
