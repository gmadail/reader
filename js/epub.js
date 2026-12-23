import { openZip } from './zip.js';

const xml = (s) => new DOMParser().parseFromString(s, 'application/xml');
const all = (n, tag) => [...n.getElementsByTagNameNS('*', tag)];
// caminho relativo a um ficheiro dentro do EPUB
const resolve = (base, href) => {
  const u = new URL(href, 'http://x/' + base.split('/').map(encodeURIComponent).join('/'));
  if (u.origin !== 'http://x') return null;
  let path = u.pathname.slice(1); try { path = decodeURIComponent(path); } catch {}
  let id = u.hash.slice(1); try { id = decodeURIComponent(id); } catch {}
  return { path, id };
};
const parse = (s) => {
  let d = new DOMParser().parseFromString(s, 'application/xhtml+xml');
  if (d.getElementsByTagName('parsererror').length || !d.body) d = new DOMParser().parseFromString(s, 'text/html');
  d.querySelectorAll('script,iframe,object,embed,form,base,meta[http-equiv]').forEach((n) => n.remove());
  return d;
};
// só o texto que se vê: a posição na leitura conta-se nestas letras
export const textNodes = (body) => {
  const w = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT), out = [];
  for (let n; (n = w.nextNode());) if (n.data.trim() && !n.parentNode.closest('style,title')) out.push(n);
  return out;
};

export async function openEpub(blob) {
  const zip = await openZip(blob);
  const enc = await zip.text('META-INF/encryption.xml');
  if (enc && all(xml(enc), 'EncryptionMethod').some((m) => !/idpf\.org|adobe\.com/.test(m.getAttribute('Algorithm')))) throw new Error('drm');
  const container = await zip.text('META-INF/container.xml');
  if (!container) throw new Error('not-epub');
  const opfPath = all(xml(container), 'rootfile')[0]?.getAttribute('full-path');
  const opf = xml(await zip.text(opfPath) ?? '');
  const items = new Map(all(opf, 'item').map((i) => [i.getAttribute('id'), {
    path: resolve(opfPath, i.getAttribute('href'))?.path, type: i.getAttribute('media-type'), props: i.getAttribute('properties') || '',
  }]));
  const spine = all(opf, 'itemref').filter((r) => r.getAttribute('linear') !== 'no').map((r) => items.get(r.getAttribute('idref'))).filter((i) => i?.path && zip.has(i.path)).map((i) => i.path);
  if (!spine.length) throw new Error('not-epub');
  const meta = (t) => all(opf, t).map((n) => n.textContent.trim()).filter(Boolean);
  const list = [...items.values()];
  const urls = new Map();
  const typeOf = new Map(list.map((i) => [i.path, i.type]));

  const url = async (path) => {
    if (!urls.has(path)) urls.set(path, zip.read(path).then((b) => b && URL.createObjectURL(new Blob([b], { type: typeOf.get(path) || '' }))));
    return urls.get(path);
  };
  const css = async (text, base) => {
    const found = [...text.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)];
    for (const [whole, , ref] of found) {
      if (/^(data|blob):/.test(ref)) continue;
      const r = resolve(base, ref), u = r && zip.has(r.path) && await url(r.path);
      text = text.split(whole).join(u ? `url("${u}")` : 'none');
    }
    return text.replace(/@import[^;]+;/g, '');
  };

  return {
    title: meta('title')[0] || '', author: meta('creator').join(', '), lang: meta('language')[0] || '', spine,
    async cover() {
      const id = all(opf, 'meta').find((m) => m.getAttribute('name') === 'cover')?.getAttribute('content');
      const it = list.find((i) => i.props.split(' ').includes('cover-image')) || items.get(id) || list.find((i) => /^image\//.test(i.type) && /cover|capa/i.test(i.path));
      return it?.path && /^image\//.test(it.type) ? new Blob([await zip.read(it.path)], { type: it.type }) : null;
    },
    async counts(tick) {
      const out = [];
      for (const p of spine) { out.push(textNodes(parse(await zip.text(p)).body).reduce((s, n) => s + n.length, 0)); tick?.(out.length / spine.length); }
      return out;
    },
    async toc() {
      const nav = list.find((i) => i.props.split(' ').includes('nav'));
      const out = [], add = (label, base, href, depth) => {
        const r = href && resolve(base, href), at = r ? spine.indexOf(r.path) : -1;
        if (at >= 0 && label.trim()) out.push({ label: label.trim().replace(/\s+/g, ' '), at, id: r.id, depth });
      };
      if (nav && zip.has(nav.path)) {
        const d = parse(await zip.text(nav.path));
        const root = [...d.querySelectorAll('nav')].find((n) => /toc/.test(n.getAttribute('epub:type') || n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || '')) || d.querySelector('nav');
        root?.querySelectorAll('a').forEach((a) => { let depth = -1; for (let n = a; n && n !== root; n = n.parentElement) if (n.localName === 'ol') depth++; add(a.textContent, nav.path, a.getAttribute('href'), Math.max(0, depth)); });
      }
      const ncx = list.find((i) => i.type === 'application/x-dtbncx+xml');
      if (!out.length && ncx && zip.has(ncx.path)) all(xml(await zip.text(ncx.path)), 'navPoint').forEach((p) => {
        let depth = 0; for (let n = p.parentNode; n; n = n.parentNode) if (n.localName === 'navPoint') depth++;
        add(all(p, 'text')[0]?.textContent || '', ncx.path, all(p, 'content')[0]?.getAttribute('src'), depth);
      });
      return out;
    },
    // em que letra do ficheiro começa cada capítulo (há livros com vários capítulos no mesmo ficheiro)
    async locate(toc) {
      for (const at of new Set(toc.map((c) => c.at))) {
        const here = toc.filter((c) => c.at === at); here.forEach((c) => { c.off = 0; });
        if (!here.some((c) => c.id)) continue;
        const d = parse(await zip.text(spine[at])), nodes = textNodes(d.body), ids = new Map();
        for (const n of d.querySelectorAll('[id],a[name]')) for (const k of [n.id, n.getAttribute('name')]) if (k && !ids.has(k)) ids.set(k, n);
        let sum = 0; const starts = nodes.map((n) => (sum += n.length) - n.length);
        for (const c of here) {
          const a = ids.get(c.id); if (!a) continue;
          let lo = 0, hi = nodes.length; // primeiro texto dentro ou depois da marca
          while (lo < hi) { const m = (lo + hi) >> 1; a.compareDocumentPosition(nodes[m]) & Node.DOCUMENT_POSITION_FOLLOWING ? hi = m : lo = m + 1; }
          c.off = lo < nodes.length ? starts[lo] : sum;
        }
      }
      return toc;
    },
    // prepara um capítulo: estilos e imagens passam a vir de dentro do ficheiro
    async section(i) {
      const path = spine[i], d = parse(await zip.text(path)), styles = [];
      for (const n of d.querySelectorAll('link[rel~=stylesheet],style')) {
        if (n.localName === 'style') styles.push(await css(n.textContent, path));
        else { const r = resolve(path, n.getAttribute('href') || ''), t = r && await zip.text(r.path); if (t) styles.push(await css(t, r.path)); }
        n.remove();
      }
      for (const n of d.body.querySelectorAll('[src],image,[srcset],[style*="url("]')) {
        n.removeAttribute('srcset');
        const XL = 'http://www.w3.org/1999/xlink', svg = n.localName === 'image';
        const ref = svg ? n.getAttribute('href') || n.getAttributeNS(XL, 'href') || n.getAttribute('xlink:href') : n.getAttribute('src');
        if (ref && !/^data:/.test(ref)) {
          const r = resolve(path, ref), u = r && zip.has(r.path) && await url(r.path);
          if (svg) { n.removeAttributeNS(XL, 'href'); n.setAttribute('href', u || ''); } else if (u) n.setAttribute('src', u); else n.removeAttribute('src');
        }
        if (n.style?.cssText.includes('url(')) n.setAttribute('style', await css(n.getAttribute('style'), path));
      }
      return { body: d.body, styles, lang: d.documentElement.getAttribute('lang') || d.documentElement.getAttribute('xml:lang') || '' };
    },
    link(i, href) {
      const r = resolve(spine[i], href);
      return r && { at: r.path === spine[i] ? i : spine.indexOf(r.path), id: r.id };
    },
    close() { urls.forEach((p) => p.then((u) => u && URL.revokeObjectURL(u))); urls.clear(); },
  };
}
