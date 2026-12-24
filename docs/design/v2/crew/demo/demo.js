/* DEMO ONLY — not part of the handoff. Crew copy (batch C): adds programs (F1–F4, ?program=), ?stress=0…20,
   R for the roll panel, STRESS FEEDBACK, and a stress + program group in the demo bar. Batch B notes follow. Switches page states, language, REDUCE FX, HIGH CONTRAST, TEXT SIZE,
   and imitates keyboard behavior (1–8 modules, Esc, [ rail) so the static pages can be reviewed.
   URL params: ?state=<id>&lang=es&fx=reduced&text=3&contrast=high&demo=0 (demo=0 hides the bar). */
(() => {
  const html = document.documentElement;
  const params = new URLSearchParams(location.search);
  const states = (html.dataset.states || '').split(/\s+/).filter(Boolean);
  const A = '../../warden/pages/';
  const MODULE_PAGES = { 1: A + 'W-03.html', 2: A + 'W-04.html', 3: 'W-05.html', 4: 'W-06.html', 5: 'W-07.html', 6: 'W-08.html', 7: 'W-09.html', 8: A + 'W-02.html' };
  let sel, lastFocus = null;
  const term = () => document.querySelector('.terminal');
  const setProgram = (p) => {
    const t = term(); if (!t || !p) return;
    t.dataset.program = p;
    document.querySelectorAll('[data-action="open-program"]').forEach((b) => b.setAttribute('aria-current', String(b.dataset.program === p)));
    if (innerWidth >= 1024) document.getElementById('program-' + p)?.focus({ preventScroll: true });
  };
  const setStress = (n) => { html.dataset.stress = String(n); };

  const visible = (el) => !el.closest('[hidden]');
  const focusables = (root) => [...root.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])')].filter(visible);

  const applyState = (s) => {
    if (!s) return;
    html.dataset.state = s;
    document.querySelectorAll('[data-when]').forEach((el) => { el.toggleAttribute('hidden', !el.dataset.when.split(/\s+/).includes(s)); });
    document.querySelectorAll('[data-when-not]').forEach((el) => { el.toggleAttribute('hidden', el.dataset.whenNot.split(/\s+/).includes(s)); });
    document.querySelectorAll('[data-disabled-when]').forEach((el) => { el.disabled = el.dataset.disabledWhen.split(/\s+/).includes(s); });
    document.querySelectorAll('[data-inert-when]').forEach((el) => { el.inert = el.dataset.inertWhen.split(/\s+/).includes(s); });
    document.querySelectorAll('[data-action="toggle-menu"]').forEach((b) => b.setAttribute('aria-expanded', String(s === 'menu-open')));
    if (sel) sel.value = s;
    const panel = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].find(visible);
    if (panel) {
      if (!lastFocus) lastFocus = document.activeElement;
      const target = panel.querySelector('[data-autofocus]') || focusables(panel)[0];
      if (target && params.get('demo') !== '0') setTimeout(() => target.focus({ preventScroll: true }), 30);
    } else if (lastFocus) { lastFocus.focus?.({ preventScroll: true }); lastFocus = null; }
  };

  const swap = (l, attr, prop) => {
    const esKey = 'es' + attr, enKey = 'en' + attr;
    document.querySelectorAll(`[data-es-${attr.toLowerCase()}]`).forEach((el) => {
      if (!(enKey in el.dataset)) el.dataset[enKey] = el.getAttribute(prop) || '';
      el.setAttribute(prop, l === 'es' ? el.dataset[esKey] : el.dataset[enKey]);
    });
  };
  const setLang = (l) => {
    html.lang = l;
    document.querySelectorAll('[data-es]').forEach((el) => {
      if (!('en' in el.dataset)) el.dataset.en = el.textContent;
      el.textContent = l === 'es' ? el.dataset.es : el.dataset.en;
    });
    swap(l, 'Label', 'aria-label'); swap(l, 'Title', 'title'); swap(l, 'Placeholder', 'placeholder');
    document.querySelectorAll('[data-action="set-lang"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === l)));
  };
  const setRail = (collapsed) => {
    document.querySelectorAll('.console').forEach((c) => { c.dataset.rail = collapsed ? 'collapsed' : 'expanded'; });
    document.querySelectorAll('[data-action="toggle-rail"]').forEach((b) => b.setAttribute('aria-expanded', String(!collapsed)));
  };
  const keep = (href) => { const q = new URLSearchParams(params); q.delete('state'); const s = q.toString(); return href + (s ? '?' + s : ''); };

  const init = () => {
    window.__demo = { applyState, setLang, setRail, states, setProgram, setStress };
    if (params.get('program')) setProgram(params.get('program'));
    if (params.get('stress')) setStress(params.get('stress'));
    if (params.get('feedback') === 'off') html.dataset.stressFeedback = 'off';
    if (params.get('lang')) setLang(params.get('lang'));
    applyState(params.get('state') || html.dataset.state || states[0]);
    ['fx', 'text', 'contrast'].forEach((k) => { if (params.get(k)) html.dataset[k] = params.get(k); });
    if (params.get('rail') === 'collapsed') setRail(true);

    document.addEventListener('click', (e) => {
      const t = e.target.closest('[data-action], [data-demo-goto], a[href="#"]');
      if (!t) return;
      const a = t.dataset.action;
      if (a === 'set-lang') { setLang(t.dataset.lang); return; }
      if (a === 'toggle-rail') { setRail(document.querySelector('.console')?.dataset.rail !== 'collapsed'); return; }
      if (a === 'toggle-menu') { applyState(html.dataset.state === 'menu-open' ? states[0] : (states.includes('menu-open') ? 'menu-open' : html.dataset.state)); return; }
      if (a === 'set-text') { html.dataset.text = t.dataset.text; }
      if (a === 'open-program' && term()) { e.preventDefault(); setProgram(t.dataset.program); return; }
      if (a === 'open-config' && term()) { e.preventDefault(); setProgram(term().dataset.program === 'config' ? 'crew' : 'config'); return; }
      if (a === 'toggle-stress-feedback') { html.dataset.stressFeedback = html.dataset.stressFeedback === 'off' ? 'on' : 'off'; t.setAttribute('aria-checked', String(html.dataset.stressFeedback !== 'off')); }
      if (/^(toggle-fx|toggle-contrast|toggle-stress-feedback|toggle-mute)$/.test(a) && t.getAttribute('role') === 'switch') { const st = t.querySelector('.switch__state'); if (st) { const on = t.getAttribute('aria-checked') === 'true'; st.textContent = on ? 'ON' : 'OFF'; } }
      if (a === 'toggle-fx') { html.dataset.fx = html.dataset.fx === 'reduced' ? 'full' : 'reduced'; t.setAttribute('aria-checked', String(html.dataset.fx === 'reduced')); }
      if (a === 'toggle-contrast') { html.dataset.contrast = html.dataset.contrast === 'high' ? 'normal' : 'high'; t.setAttribute('aria-checked', String(html.dataset.contrast === 'high')); }
      if (t.dataset.demoGoto) {
        e.preventDefault();
        applyState(t.dataset.demoGoto);
        if (t.dataset.demoThen) setTimeout(() => applyState(t.dataset.demoThen), 1400);
        return;
      }
      if (t.tagName === 'A' && t.getAttribute('href') === '#') e.preventDefault();
    });
    document.addEventListener('submit', (e) => e.preventDefault());

    document.addEventListener('keydown', (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
      if (e.key === 'Escape') {
        const panel = [...document.querySelectorAll('[data-esc], [data-esc-href]')].find(visible);
        if (panel?.dataset.escHref) { e.preventDefault(); location.href = keep(panel.dataset.escHref); }
        else if (panel) { e.preventDefault(); applyState(panel.dataset.esc); }
        else if (html.dataset.state === 'menu-open') applyState(states[0]);
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '[') { setRail(document.querySelector('.console')?.dataset.rail !== 'collapsed'); return; }
      const fk = { F1: 'crew', F2: 'nav', F3: 'comms', F4: 'log' }[e.key];
      if (fk && term()) { e.preventDefault(); setProgram(fk); return; }
      if ((e.key === 'r' || e.key === 'R') && term() && !document.querySelector('.layer:not([hidden])')) { location.href = keep('C-03-roll.html'); return; }
      if (/^[1-8]$/.test(e.key) && document.querySelector('.rail') && !document.querySelector('[inert]')) {
        const href = MODULE_PAGES[e.key];
        if (href && !location.pathname.endsWith(href)) location.href = keep(href);
      }
    });

    if (params.get('demo') === '0') return;
    const css = document.createElement('style');
    css.textContent = `
      .demo-bar{position:fixed;left:12px;bottom:12px;z-index:9999;display:flex;flex-wrap:wrap;gap:6px;align-items:center;box-sizing:border-box;max-width:calc(100vw - 24px);
        padding:8px;background:#0b1118;color:#eef1f4;border:1px solid #f0c040;font:12px/1.2 system-ui,sans-serif;box-shadow:0 8px 24px rgb(0 0 0/.5)}
      .demo-bar b{font-weight:700;letter-spacing:.1em;color:#f0c040}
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
    bar.append(sep(), ...group([['NORMAL', 'normal'], ['HIGH', 'high']], () => html.dataset.contrast || 'normal', (v) => { html.dataset.contrast = v; }));
    bar.append(sep(), ...group([['A', '1'], ['A+', '2'], ['A++', '3']], () => html.dataset.text || '1', (v) => { html.dataset.text = v; }));
    if (term()) {
      bar.append(sep(), ...group([['S0', '0'], ['S4', '4'], ['S12', '12'], ['S20', '20']], () => html.dataset.stress || '0', setStress));
      bar.append(sep(), ...group([['F1', 'crew'], ['F2', 'nav'], ['F3', 'comms'], ['F4', 'log'], ['CFG', 'config']], () => term().dataset.program, setProgram));
    }
    document.body.append(bar);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
