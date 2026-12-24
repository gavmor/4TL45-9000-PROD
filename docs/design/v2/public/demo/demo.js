/* DEMO ONLY — not part of the handoff. Switches page states, language, REDUCE FX and TEXT SIZE.
   URL params: ?state=<id>&lang=es&fx=reduced&text=2&demo=0 (demo=0 hides the bar). */
(() => {
  const html = document.documentElement;
  const params = new URLSearchParams(location.search);
  const states = (html.dataset.states || '').split(/\s+/).filter(Boolean);
  let sel;

  const applyState = (s) => {
    if (!s) return;
    html.dataset.state = s;
    document.querySelectorAll('[data-when]').forEach((el) => { el.hidden = !el.dataset.when.split(/\s+/).includes(s); });
    document.querySelectorAll('[data-when-not]').forEach((el) => { el.hidden = el.dataset.whenNot.split(/\s+/).includes(s); });
    if (sel) sel.value = s;
  };

  const setLang = (l) => {
    html.lang = l;
    document.querySelectorAll('[data-es]').forEach((el) => {
      if (!('en' in el.dataset)) el.dataset.en = el.textContent;
      el.textContent = l === 'es' ? el.dataset.es : el.dataset.en;
    });
    document.querySelectorAll('[data-es-placeholder]').forEach((el) => {
      if (!('enPlaceholder' in el.dataset)) el.dataset.enPlaceholder = el.placeholder;
      el.placeholder = l === 'es' ? el.dataset.esPlaceholder : el.dataset.enPlaceholder;
    });
    document.querySelectorAll('[data-action="set-lang"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === l)));
  };

  const init = () => {
    applyState(params.get('state') || html.dataset.state || states[0]);
    if (params.get('lang')) setLang(params.get('lang'));
    if (params.get('fx')) html.dataset.fx = params.get('fx');
    if (params.get('text')) html.dataset.text = params.get('text');
    if (params.get('contrast')) html.dataset.contrast = params.get('contrast');

    document.addEventListener('click', (e) => {
      const lang = e.target.closest('[data-action="set-lang"]');
      if (lang) { setLang(lang.dataset.lang); return; }
      const go = e.target.closest('[data-demo-goto]');
      if (go) {
        e.preventDefault();
        applyState(go.dataset.demoGoto);
        if (go.dataset.demoThen) setTimeout(() => applyState(go.dataset.demoThen), 1400);
        return;
      }
      const a = e.target.closest('a[href="#"]');
      if (a) e.preventDefault();
    });
    document.addEventListener('submit', (e) => e.preventDefault());

    if (params.get('demo') === '0') return;
    const css = document.createElement('style');
    css.textContent = `
      .demo-bar{position:fixed;right:12px;bottom:12px;z-index:9999;display:flex;flex-wrap:wrap;box-sizing:border-box;gap:6px;align-items:center;max-width:calc(100vw - 24px);
        padding:8px;background:#0b1118;color:#eef1f4;border:1px solid #94bce3;font:12px/1.2 system-ui,sans-serif;box-shadow:0 8px 24px rgb(0 0 0/.5)}
      .demo-bar b{font-weight:700;letter-spacing:.1em;color:#94bce3}
      .demo-bar select,.demo-bar button{white-space:nowrap;flex:none;font:inherit;color:#eef1f4;background:#1d2d3d;border:1px solid #597ea3;padding:4px 6px;cursor:pointer}
      .demo-bar button[aria-pressed="true"]{background:#94bce3;color:#1d2d3d}
      .demo-bar .demo-sep{width:1px;height:18px;background:#597ea3}
      .demo-bar[data-collapsed] > :not(.demo-toggle){display:none}`;
    document.head.appendChild(css);
    const bar = document.createElement('div');
    bar.className = 'demo-bar';
    bar.setAttribute('aria-label', 'Demo controls (not part of the design)');
    const mk = (label, pressed, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.setAttribute('aria-pressed', String(pressed)); b.onclick = fn; return b; };
    const toggle = mk('DEMO', false, () => bar.toggleAttribute('data-collapsed'));
    toggle.className = 'demo-toggle';
    bar.append(toggle);
    const title = document.createElement('b'); title.textContent = html.dataset.page || ''; bar.append(title);
    if (states.length > 1) {
      sel = document.createElement('select');
      sel.setAttribute('aria-label', 'Page state');
      states.forEach((s) => { const o = document.createElement('option'); o.value = s; o.textContent = s; sel.append(o); });
      sel.value = html.dataset.state; sel.onchange = () => applyState(sel.value);
      bar.append(sel);
    }
    const sep = () => { const s = document.createElement('span'); s.className = 'demo-sep'; return s; };
    const group = (items, cur, set) => {
      const btns = items.map(([label, val]) => mk(label, val === cur(), () => { set(val); btns.forEach((b, i) => b.setAttribute('aria-pressed', String(items[i][1] === val))); }));
      return btns;
    };
    bar.append(sep(), ...group([['EN', 'en'], ['ES', 'es']], () => html.lang, setLang));
    bar.append(sep(), ...group([['FX', 'full'], ['REDUCED', 'reduced']], () => html.dataset.fx || 'full', (v) => { html.dataset.fx = v; }));
    bar.append(sep(), ...group([['A', '1'], ['A+', '2'], ['A++', '3']], () => html.dataset.text || '1', (v) => { html.dataset.text = v; }));
    document.body.append(bar);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
