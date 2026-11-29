/**
 * agy-russifier — in-page translator.
 *
 * Переводит только подписи интерфейса: текстовые узлы и атрибуты
 * (title / aria-label / placeholder / alt). Содержимое чата, код,
 * редактор и терминал пропускаются.
 */
(function () {
  'use strict';

  const DATA = window.__AGY_RU__;
  if (!DATA) return;

  if (window.__agyRu) {
    if (window.__agyRu.version === DATA.version) {
      window.__agyRu.setEnabled(DATA.enabled !== false);
      return;
    }
    try { window.__agyRu.destroy(); } catch (e) {}
  }

  const VERSION = DATA.version;
  const DICT = DATA.dict || {};
  const COLLECT = DATA.collect !== false;
  const RULES = (DATA.rules || []).map((r) => {
    try { return { re: new RegExp(r[0], r[1] || ''), ru: r[2] }; } catch (e) { return null; }
  }).filter(Boolean);

  /* Полностью пропускаем: код, редактор, терминал, сообщения чата, браузер. */
  const SKIP_SELECTOR = [
    'script', 'style', 'noscript', 'code', 'pre', 'kbd', 'samp', 'var', 'textarea',
    '.monaco-editor', '.monaco-diff-editor', '.xterm', '.terminal',
    '.markdown-body', '.markdown', '.prose', '.cm-editor',
    '[contenteditable="true"]', '[contenteditable=""]',
    '[role="log"]', '[class*="chat-message"]', '[class*="message-content"]',
    '[data-testid="planner-response-text"]',
    '[data-testid="user-message"]', '[data-testid="user-input-step"]',
    '[data-testid="user-message-bubble"]', '[data-testid="user-message-content"]',
    '[data-testid="builtin-browser-pane"]', '[data-testid="wcv-browser-proxy"]',
    '[data-testid="browser-subagent-row"]', '[data-testid="browser-subagent-incoming-message-row"]'
  ].join(',');

  /* Только текст пропускаем: пользовательские названия и пути. */
  const TEXT_SKIP_SELECTOR = [
    '[data-testid="conversation-row-sidebar"]',
    '[data-testid="project-header-container"]',
    '[data-testid="breadcrumb-segment"]',
    '[data-testid="conversation-navigator-turn"]',
    '[data-testid="conversation-navigator"]',
    '[data-testid="browser-url-input"]',
    '[data-testid="browser-url-display"]',
    '[data-testid="browser-omnibox-pill"]',
    '[data-testid="sidebar-search-button"]'
  ].join(',');

  const textRecords = new Map();
  const attrRecords = new Map();
  const missesSeen = new Set();

  const STYLES = Array.isArray(DATA.styles) ? DATA.styles : [];
  const styleIds = [];

  let enabled = DATA.enabled !== false;
  let observer = null;
  let scheduled = false;
  let stats = { text: 0, attrs: 0 };

  function plural(n, forms) {
    const a = Math.abs(n) % 100;
    const b = a % 10;
    if (a > 10 && a < 20) return forms[2];
    if (b === 1) return forms[0];
    if (b >= 2 && b <= 4) return forms[1];
    return forms[2];
  }

  function applyRule(rule, m) {
    let out = rule.ru;
    if (Array.isArray(out)) {
      const n = parseInt(m[1], 10);
      out = plural(Number.isFinite(n) ? n : 0, out);
    }
    return String(out).replace(/\$(\d)/g, (_, i) =>
      m[Number(i)] !== undefined ? m[Number(i)] : '');
  }

  function translateCore(core) {
    if (!core) return null;
    if (core.length > 320) return null;
    if (/[А-Яа-яЁё]/.test(core)) return null;
    const hit = DICT[core];
    if (typeof hit === 'string' && hit !== core) return hit;
    for (const r of RULES) {
      const m = core.match(r.re);
      if (m) return applyRule(r, m);
    }
    return null;
  }

  function skipped(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.isContentEditable) return true;
    if (el.closest && el.closest(SKIP_SELECTOR)) return true;
    return false;
  }

  function skippedText(el) {
    if (!el || el.nodeType !== 1) return false;
    if (skipped(el)) return true;
    try { return !!(el.closest && el.closest(TEXT_SKIP_SELECTOR)); } catch (e) { return false; }
  }

  function maybeCollect(core) {
    if (!COLLECT || core.length > 80) return;
    if (!/[A-Za-z]/.test(core)) return;
    if (missesSeen.has(core) || missesSeen.size > 400) return;
    missesSeen.add(core);
    try { console.log('[agy-ru-miss]', core); } catch (e) {}
  }

  function translateText(node) {
    const parent = node.parentElement;
    if (!parent || skippedText(parent)) return;
    const value = node.nodeValue;
    if (!value || !value.trim()) return;
    const m = value.match(/^(\s*)([\s\S]*?)(\s*)$/);
    if (!m) return;
    const core = m[2];
    if (!core) return;
    const rec = textRecords.get(node);
    if (rec && value === rec.lead + rec.ru + rec.trail) return;
    const out = translateCore(core);
    if (out === null) { maybeCollect(core); return; }
    textRecords.set(node, { orig: core, ru: out, lead: m[1], trail: m[3] });
    node.nodeValue = m[1] + out + m[3];
    stats.text++;
  }

  function translateAttr(el, attr) {
    if (skipped(el)) return;
    const value = el.getAttribute(attr);
    if (!value) return;
    const rec = attrRecords.get(el);
    if (rec && rec[attr] === value) return;
    const out = translateCore(value.trim());
    if (out === null) return;
    const target = rec || {};
    if (!rec) attrRecords.set(el, target);
    target[attr] = value;
    el.setAttribute(attr, out);
    stats.attrs++;
  }

  function scan(root) {
    if (!root) return;
    if (root.nodeType === 3) { translateText(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    const doc = root.nodeType === 9 ? root : (root.ownerDocument || document);
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode(node) {
        if (node.nodeType === 3) {
          if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
        if (node.nodeType === 1 && skipped(node)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let n = walker.currentNode;
    while (n) {
      if (n.nodeType === 3) {
        translateText(n);
      } else if (n.nodeType === 1) {
        translateAttr(n, 'title');
        translateAttr(n, 'aria-label');
        translateAttr(n, 'placeholder');
        translateAttr(n, 'alt');
        if (n.tagName === 'INPUT' && /^(button|submit|reset)$/i.test(n.type)) {
          translateAttr(n, 'value');
        }
        if (n.shadowRoot) {
          observeRoot(n.shadowRoot);
          scan(n.shadowRoot);
        }
      }
      n = walker.nextNode();
    }
  }

  function restore() {
    for (const [node, rec] of textRecords) {
      try { node.nodeValue = rec.lead + rec.orig + rec.trail; } catch (e) {}
    }
    textRecords.clear();
    for (const [el, rec] of attrRecords) {
      for (const [attr, value] of Object.entries(rec)) {
        try { el.setAttribute(attr, value); } catch (e) {}
      }
    }
    attrRecords.clear();
  }

  function schedule() {
    if (!enabled || scheduled) return;
    scheduled = true;
    const run = () => {
      scheduled = false;
      if (!enabled) return;
      scan(document.body || document.documentElement);
    };
    // setTimeout, а не requestAnimationFrame: в неактивных iframe rAF не тикает.
    setTimeout(run, 40);
  }

  function observeRoot(root) {
    if (!observer || !root) return;
    try {
      observer.observe(root, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['title', 'aria-label', 'placeholder', 'alt', 'value'],
      });
    } catch (e) {}
  }

  function applyStyles() {
    STYLES.forEach((s, i) => {
      if (!s || !s.match || !s.css) return;
      if (!String(location.href).includes(s.match)) return;
      const id = 'agy-ru-style-' + i;
      styleIds.push(id);
      let el = document.getElementById(id);
      if (!el) {
        el = document.createElement('style');
        el.id = id;
        (document.head || document.documentElement).appendChild(el);
      }
      el.textContent = s.css;
    });
  }

  function clearStyles() {
    for (const id of styleIds) {
      const el = document.getElementById(id);
      if (el) el.remove();
    }
    styleIds.length = 0;
  }

  function start() {
    enabled = true;
    applyStyles();
    observer = new MutationObserver((mutations) => {
      let needScan = false;
      for (const mut of mutations) {
        if (mut.type === 'characterData') {
          translateText(mut.target);
        } else if (mut.type === 'attributes') {
          translateAttr(mut.target, mut.attributeName);
        } else if (mut.type === 'childList') {
          for (const node of mut.addedNodes) {
            if (node.nodeType === 3) translateText(node);
            else if (node.nodeType === 1) needScan = true;
          }
        }
      }
      if (needScan) schedule();
    });
    observeRoot(document.documentElement);
    scan(document.body || document.documentElement);
    document.querySelectorAll('iframe').forEach((frame) => {
      try {
        if (frame.contentDocument) {
          observeRoot(frame.contentDocument.documentElement);
          scan(frame.contentDocument.body);
        }
      } catch (e) {}
    });
  }

  function stop() {
    enabled = false;
    if (observer) {
      try { observer.disconnect(); } catch (e) {}
      observer = null;
    }
    clearStyles();
    restore();
  }

  function destroy() {
    stop();
    try { delete window.__agyRu; } catch (e) {}
  }

  window.__agyRu = {
    version: VERSION,
    setEnabled(v) {
      if (v && !enabled) start();
      else if (!v && enabled) stop();
    },
    destroy,
    stats: () => ({ ...stats, enabled }),
  };

  if (enabled) start();
})();
