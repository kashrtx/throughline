/* Throughline — memory keeper for Gemini, ChatGPT and Claude
 * Copyright 2026 Kaushal Bhingaradia
 * SPDX-License-Identifier: Apache-2.0
 */
/* Throughline — HTML to Markdown
 * Turns a message body into readable Markdown so the anchor file is
 * plain text a model can re-read without tripping over markup.
 */
(() => {
  const TL = (window.__throughline ||= {});

  // Tags that should sit on their own line even when we don't handle them by name.
  const BLOCKISH = new Set([
    'DIV', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'ASIDE',
    'FIGURE', 'FIGCAPTION', 'DL', 'DD', 'DT', 'FORM', 'ADDRESS'
  ]);

  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'PATH', 'CANVAS']);

  function text(node) {
    return (node.nodeValue || '').replace(/\u00a0/g, ' ');
  }

  function children(el) {
    let out = '';
    for (const child of el.childNodes) out += render(child);
    return out;
  }

  function fenceLang(pre) {
    if (pre.dataset && pre.dataset.tlLang) return pre.dataset.tlLang;
    const code = pre.querySelector('code');
    const m = code && /(?:language|lang)-([\w+#.-]+)/.exec(code.className || '');
    return m ? m[1] : '';
  }

  function list(el, depth) {
    const ordered = el.tagName === 'OL';
    let counter = parseInt(el.getAttribute('start') || '1', 10);
    if (!Number.isFinite(counter)) counter = 1;
    const pad = '  '.repeat(depth);
    const lines = [];

    for (const li of Array.from(el.children)) {
      if (li.tagName !== 'LI') continue;
      const clone = li.cloneNode(true);
      const nested = [];
      for (const sub of Array.from(clone.querySelectorAll(':scope > ul, :scope > ol'))) {
        nested.push(sub);
        sub.remove();
      }
      const marker = ordered ? `${counter++}. ` : '- ';
      const body = children(clone).trim().replace(/\n{2,}/g, '\n');
      const indented = body.split('\n').join('\n' + pad + ' '.repeat(marker.length));
      lines.push(pad + marker + indented);
      for (const sub of nested) {
        lines.push(list(sub, depth + 1).replace(/^\n+|\n+$/g, ''));
      }
    }
    return lines.length ? '\n' + lines.join('\n') + '\n\n' : '';
  }

  function table(el) {
    const rows = Array.from(el.querySelectorAll('tr'));
    if (!rows.length) return '';
    const cells = (row) =>
      Array.from(row.children).map((c) =>
        children(c).trim().replace(/\n+/g, ' ').replace(/\|/g, '\\|')
      );
    const head = cells(rows[0]);
    if (!head.length) return '';
    let out = '\n| ' + head.join(' | ') + ' |\n|' + head.map(() => ' --- ').join('|') + '|\n';
    for (const row of rows.slice(1)) {
      const c = cells(row);
      while (c.length < head.length) c.push('');
      out += '| ' + c.join(' | ') + ' |\n';
    }
    return out + '\n';
  }

  function wrap(el, marks) {
    const inner = children(el).trim();
    return inner ? marks + inner + marks : '';
  }

  function render(node) {
    if (node.nodeType === Node.TEXT_NODE) return text(node);
    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    const el = node;
    const tag = el.tagName;
    if (SKIP.has(tag)) return '';

    switch (tag) {
      case 'BR':
        return '\n';
      case 'HR':
        return '\n---\n\n';
      case 'STRONG':
      case 'B':
        return wrap(el, '**');
      case 'EM':
      case 'I':
        return wrap(el, '*');
      case 'DEL':
      case 'S':
      case 'STRIKE':
        return wrap(el, '~~');
      case 'CODE': {
        if (el.closest('pre')) return el.textContent;
        const inner = el.textContent.trim();
        return inner ? '`' + inner + '`' : '';
      }
      case 'PRE': {
        const code = el.querySelector('code');
        const body = (code ? code.textContent : el.textContent).replace(/\s+$/, '');
        if (!body.trim()) return '';
        return '\n```' + fenceLang(el) + '\n' + body + '\n```\n\n';
      }
      case 'H1':
      case 'H2':
      case 'H3':
      case 'H4':
      case 'H5':
      case 'H6': {
        const inner = children(el).trim();
        return inner ? '\n' + '#'.repeat(Number(tag[1])) + ' ' + inner + '\n\n' : '';
      }
      case 'BLOCKQUOTE': {
        const inner = children(el).trim();
        if (!inner) return '';
        return '\n' + inner.split('\n').map((l) => (l ? '> ' + l : '>')).join('\n') + '\n\n';
      }
      case 'UL':
      case 'OL':
        return list(el, 0);
      case 'LI':
        return children(el);
      case 'A': {
        const inner = children(el).trim();
        if (!inner) return '';
        const href = el.getAttribute('href') || '';
        return href && !/^javascript:/i.test(href) ? `[${inner}](${href})` : inner;
      }
      case 'IMG': {
        const alt = (el.getAttribute('alt') || '').trim();
        return alt ? `[image: ${alt}]` : '[image]';
      }
      case 'TABLE':
        return table(el);
      case 'P': {
        const inner = children(el).trim();
        return inner ? '\n' + inner + '\n\n' : '';
      }
      case 'SPAN': {
        // ChatGPT's newer renderer styles inline text with data attributes
        // rather than <em>/<strong>, so the emphasis lives on the span itself.
        const d = el.dataset || {};
        const italic = d.dFontStyle === 'italic';
        const bold = d.dDefaultStrong !== undefined || /^(bold|semibold|extrabold)$/.test(d.dWeight || '');
        if (!italic && !bold) return children(el);
        const marks = (bold ? '**' : '') + (italic ? '*' : '');
        const inner = children(el);
        const trimmed = inner.trim();
        if (!trimmed) return inner;
        // Keep surrounding spaces outside the markers so Markdown still parses.
        const lead = inner.match(/^\s*/)[0];
        const tail = inner.match(/\s*$/)[0];
        return lead + marks + trimmed + marks.split('').reverse().join('') + tail;
      }
      default: {
        const inner = children(el);
        if (BLOCKISH.has(tag)) {
          const trimmed = inner.trim();
          return trimmed ? '\n' + trimmed + '\n\n' : '';
        }
        return inner;
      }
    }
  }

  /**
   * Neaten spacing without disturbing anything meaningful. Indentation carries
   * structure in nested lists and code, so runs of spaces are only collapsed
   * mid-line, and fenced blocks are left exactly as they came out.
   */
  function tidy(s) {
    const parts = s.replace(/\r/g, '').split(/(```[\s\S]*?```)/g);
    return parts
      .map((part, i) => {
        if (i % 2 === 1) return part; // odd slices are the fenced blocks
        return part
          .replace(/[ \t]+\n/g, '\n')
          .replace(/\n{3,}/g, '\n\n')
          .replace(/(\S)[ \t]{2,}/g, '$1 ');
      })
      .join('')
      .trim();
  }

  TL.htmlToMarkdown = (el) => (el ? tidy(children(el)) : '');
})();
