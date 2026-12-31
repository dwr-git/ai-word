/* AI Текст — помощник и файлы на сервере внутри текстового редактора.
 *
 * Панель в браузере разговаривает с моделью через api/assistant.php, а действия
 * выполняет в самом редакторе через window.aiword (apps/wordcraft-web/src/web/bridge.rs):
 * те же методы, что у десктопного канала управления (crates/ui-egui/src/control.rs).
 * Файлы хранятся на вашем сервере (api/files.php), у каждого пользователя свои.
 * Шрифты: двойники шрифтов Microsoft из папки fonts/ и шрифты организации с сервера.
 *
 * Без сборщиков и зависимостей: один файл, подключается из index.html.
 */
(() => {
  'use strict';

  const CFG = Object.assign({
    api: 'api/assistant.php',
    files: 'api/files.php',
    fonts: 'fonts/manifest.json',
    homeUrl: '../',
    labels: 'studio/ru-labels.json',
    autosaveSeconds: 60,       // автосохранение на сервер файла, который там уже лежит (0 — выключить)
    maxSteps: 50,              // шагов подряд в «Сделай» по умолчанию (в панели: шестерёнка → 10…без ограничений)
    screenshotMax: 1280,       // длинная сторона снимка экрана для модели, px
    openOnStart: false,
    filesOnStart: true,
    gost: { font: 'Times New Roman', size: 14, lineSpacing: 1.5, indentCm: 1.25, marginsMm: { left: 30, right: 15, top: 20, bottom: 20 }, pageNumbers: 'bottom-center' },
  }, window.STUDIO_CONFIG || {});
  // Страница сборки лежит в b/<номер>/ (studio/build/versioned.sh); адреса из настроек — от папки приложения.
  const fromRoot = (p) => { try { return new URL(p, window.STUDIO_ROOT || document.baseURI).href; } catch { return p; } };
  CFG.api = fromRoot(CFG.api);
  CFG.files = CFG.files ? fromRoot(CFG.files) : CFG.files;
  // Домик ведёт в панель управления ('../' — прежнее значение из старых настроек).
  CFG.homeUrl = fromRoot(!CFG.homeUrl || CFG.homeUrl === '../' ? '/dashboard' : CFG.homeUrl);
  // Редактор сам читает адрес домика из настроек.
  window.STUDIO_CONFIG = Object.assign(window.STUDIO_CONFIG || {}, { homeUrl: CFG.homeUrl });

  const READ_TOOLS = new Set(['find_commands', 'get_state', 'read_document', 'paragraph_details', 'look_at_screen']);
  // Никогда: файлы (их делает панель), служебное и интерфейс, печать, макросы, внешние сервисы.
  const DENY = /^(app\.|ui\.|help\.|file\.|print|zotero|tools\.macros|options\.|account\.|document\.setText)/i;
  // Только после подтверждения пользователя.
  const CONFIRM = /^(edit\.replaceAll|review\.(acceptAll|rejectAll)|text\.delete|edit\.cut|edit\.delete)/i;
  const PT_PER_CM = 28.3465;

  // ------------------------------------------------------------------ мост к редактору
  // Свежий редактор сам даёт странице window.wordcraft (команды, как у настольного канала управления) и режим
  // «хозяина» (data-host="page" на холсте): файлы открываются и сохраняются событиями wordcraft:* на холсте.
  // Здесь из них собирается прежний window.aiword, которым пользуется остальная панель.
  const HOME_MARK = 'https://studio.invalid/home';
  const nativeOpen = window.open.bind(window);
  window.open = function (url, ...rest) {
    const u = String(url || '');
    if (/studio\.invalid\/bug|storytold\/[\w-]+\/issues/i.test(u)) { fbOpen('bug'); return null; }
    if (u.startsWith(HOME_MARK)) { location.href = (window.STUDIO_CONFIG && window.STUDIO_CONFIG.homeUrl) || '../'; return null; }
    if (/^(https?:)?\/\//i.test(u) && !u.startsWith(location.origin)) return null;
    return nativeOpen(url, ...rest);
  };
  const CANVAS = () => document.getElementById('wordcraft_canvas');
  function bridge() {
    const g = window.wordcraft, c = CANVAS();
    if (window.aiword || !g || typeof g.request !== 'function' || !c) return window.aiword;
    c.addEventListener('wordcraft:save', (e) => {
      const d = e.detail || {};
      const bytes = d.bytes instanceof Uint8Array ? d.bytes.slice() : (d.bytes ? new Uint8Array(d.bytes) : null);
      if (!bytes) return;
      const name = String(d.name || 'file');
      // Документ — в «Мои файлы»; экспорт (PDF, картинки и другое) — на компьютер.
      if (d.export || !/\.(docx|docm|dotx|dotm|doc|odt|rtf|txt|md|html?)$/i.test(name)) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([bytes]));
        a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
        return;
      }
      window.dispatchEvent(new CustomEvent('aiword:save', { detail: { name, saveAs: !!d.saveAs, bytes } }));
    });
    c.addEventListener('wordcraft:dirty', (e) => window.dispatchEvent(new CustomEvent('aiword:dirty', { detail: { dirty: !!(e.detail && e.detail.dirty) } })));
    c.addEventListener('wordcraft:failed', (e) => { try { toast((e.detail && e.detail.error) || 'Не удалось открыть файл', true); } catch { /* панель ещё не готова */ } });
    window.aiword = {
      request: (method, params) => g.request(method, params ?? {}),
      screenshot: async () => { try { return await g.screenshot(); } catch { return g.request('ui.screenshot', {}); } },
      open: async (name, bytes) => { c.dispatchEvent(new CustomEvent('wordcraft:open', { detail: { name, bytes } })); },
      takesSaves: true,
      // Шрифты и словарь передаёт наш мост (studio/bridge/studio_bridge.rs).
      addFont: (name, bytes) => { const n = window.__aiwordNative; return { families: n && n.addFont ? String(n.addFont(name, bytes) || '').split('\n').filter(Boolean) : [] }; },
      addDictionary: (lang, aff, dic) => { const n = window.__aiwordNative; return !!(n && n.addDictionary && n.addDictionary(lang, aff, dic)); },
    };
    return window.aiword;
  }
  const VC = () => window.aiword || bridge();
  const PC = {
    ready: () => !!(VC() && typeof VC().request === 'function'),
    async call(method, params) {
      if (!PC.ready()) throw new Error('Редактор ещё загружается');
      return VC().request(method, params ?? {});
    },
    exec(id, params) {
      const p = params && typeof params === 'object' && !Array.isArray(params) ? params : {};
      return PC.call('engine.execute', { command: id, params: p });
    },
  };
  // Буфер обмена с оформлением: копия уходит в Word, Excel и почту как текст и как HTML; кнопка «Вставить» читает буфер.
  let lastPaste = 0;
  window.addEventListener('paste', () => { lastPaste = Date.now(); }, true);
  window.__aiwordCopy = (text, html) => {
    if (!window.isSecureContext || !navigator.clipboard || !navigator.clipboard.write || !window.ClipboardItem) return false;
    const parts = { 'text/html': new Blob([html], { type: 'text/html' }) };
    if (text) parts['text/plain'] = new Blob([text], { type: 'text/plain' });
    navigator.clipboard.write([new window.ClipboardItem(parts)]).catch(() => { if (text) navigator.clipboard.writeText(text).catch(() => {}); });
    return true;
  };
  window.__aiwordPaste = async (id) => {
    const asked = Date.now();
    await new Promise((r) => setTimeout(r, 250));
    if (lastPaste > asked - 400) return; // это было Ctrl+V: вставит само событие
    const p = {};
    try {
      for (const item of await navigator.clipboard.read()) {
        for (const [type, key] of [['text/plain', 'text'], ['text/html', 'html']]) {
          if (!p[key] && item.types.includes(type)) p[key] = await (await item.getType(type)).text();
        }
        const pic = !p.text && item.types.find((t) => t.startsWith('image/'));
        if (pic) {
          const bytes = new Uint8Array(await (await item.getType(pic)).arrayBuffer());
          let bin = ''; for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
          await PC.exec('insert.picture', { data: btoa(bin) });
          return;
        }
      }
    } catch { /* браузер не дал прочитать буфер */ }
    try { await PC.exec(id, p.text || p.html ? p : { privateClipboard: true }); } catch { toast('Браузер не дал прочитать буфер обмена. Нажмите Ctrl+V.', true); }
  };

  // Для своих скриптов и отладки из консоли: await aiwordStudio.exec('text.insert', {text: '…'})
  window.aiwordStudio = { call: PC.call, exec: PC.exec };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const withTimeout = (p, ms, what) => Promise.race([p, sleep(ms).then(() => { throw new Error(what + ': нет ответа'); })]);
  const clip = (s, n) => (s.length > n ? s.slice(0, n) + '…[обрезано]' : s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem('aiword.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('aiword.' + k, JSON.stringify(v)); } catch { /* приватный режим */ } },
  };
  const round = (n, k = 10) => (typeof n === 'number' ? Math.round(n * k) / k : n);

  // ------------------------------------------------------------------ русские названия
  let L = { text: {}, id: {} };
  const labelsLoaded = fetch(CFG.labels).then((r) => (r.ok ? r.json() : L)).then((j) => { L = j; }).catch(() => {});
  function ru(label) {
    if (!label) return '';
    if (L.text[label]) return L.text[label];
    const bare = label.replace(/…$/, '');
    if (bare !== label && L.text[bare]) return L.text[bare] + '…';
    return label;
  }
  const menuOf = (c) => String(c.location || c.menu || '').split('›').map((x) => x.trim()).filter(Boolean);
  const ruName = (c) => L.id[c.id] || ru(c.label);
  const ruPath = (c) => [...menuOf(c).map(ru), ruName(c)].join(' › ');

  // ------------------------------------------------------------------ поиск команд
  let catalog = null;
  let catalogAt = 0;
  async function commands() {
    if (!catalog || Date.now() - catalogAt > 30000) {
      const r = await PC.call('engine.commands');
      catalog = Array.isArray(r) ? r : (r && Array.isArray(r.commands) ? r.commands : []);
      catalogAt = Date.now();
    }
    return catalog;
  }
  // Частые просьбы → слова, которыми такие команды называются.
  const SYN = [
    [/интервал|межстроч/, 'line spacing para'], [/отступ|красн[аяой]+ строк|абзацн/, 'indent firstLine para'],
    [/выровн|по ширине|по центру|по левому|по правому/, 'align justify center left right para'],
    [/пол[яеи]|поля страниц/, 'margins layout'], [/ориентац|альбомн|книжн/, 'orientation'], [/размер бумаги|формат листа|а4/, 'size layout'],
    [/шрифт|гарнитур/, 'font format'], [/кегль|размер шрифта/, 'size font format'], [/жирн/, 'bold'], [/курсив/, 'italic'], [/подчерк/, 'underline'],
    [/стил/, 'style styles'], [/заголов/, 'heading style'], [/спис|маркир|нумерованн/, 'bullets numbering list'],
    [/таблиц/, 'table insert'], [/колонтитул|верхн|нижн/, 'header footer'], [/номер[а]? страниц|нумерац/, 'page number'],
    [/оглавлен|содержан/, 'toc table of contents references'], [/сноск/, 'footnote'], [/разрыв/, 'break page section'],
    [/найти|поиск/, 'find'], [/замен/, 'replace'], [/рисун|картин|изображен/, 'picture insert'], [/ссылк|гиперссыл/, 'link hyperlink'],
    [/рецензир|исправлен|правк/, 'track changes review'], [/примечан|комментар/, 'comment'], [/орфограф|правопис/, 'spelling proofing'],
    [/колонк/, 'columns'], [/подложк|водян/, 'watermark'], [/регистр|прописн|заглавн/, 'change case'], [/отмен/, 'undo'], [/масштаб/, 'zoom'],
  ];
  const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е');
  async function findCommands(query) {
    const all = await commands();
    await labelsLoaded;
    const q = norm(query).trim();
    if (!q) return { results: [], hint: 'Пустой запрос' };
    const terms = new Set(q.split(/[^\p{L}\p{N}.]+/u).filter((t) => t.length > 1));
    for (const [re, words] of SYN) if (re.test(q)) words.split(' ').forEach((w) => terms.add(w));
    const scored = [];
    for (const c of all) {
      if (DENY.test(c.id)) continue;
      const name = norm(ruName(c));
      const en = norm(c.label);
      const path = norm(menuOf(c).map(ru).join(' ') + ' ' + menuOf(c).join(' '));
      const id = norm(c.id);
      let s = 0;
      if (name === q || en === q) s += 20;
      else if (name.includes(q) || en.includes(q)) s += 10;
      for (const t of terms) {
        if (name.includes(t)) s += name.startsWith(t) ? 7 : 5;
        if (en.includes(t)) s += en.startsWith(t) ? 6 : 4;
        if (id.includes(t)) s += 3;
        if (path.includes(t)) s += 1;
      }
      if (s > 0) scored.push([s + (c.params && c.params !== '{}' ? 1 : 0), c]);
    }
    scored.sort((a, b) => b[0] - a[0]);
    const results = scored.slice(0, 10).map(([, c]) => ({
      id: c.id,
      name: ruName(c),
      menu: ruPath(c),
      shortcut: c.shortcut || undefined,
      params: c.params && c.params !== '{}' ? clip(String(c.params), 600) : undefined,
    }));
    return results.length ? { results } : { results: [], hint: 'Ничего не найдено. Попробуй другие слова, можно по-английски (например: spacing, indent, margins, style, table).' };
  }

  // ------------------------------------------------------------------ состояние и снимок экрана
  const ALIGN_RU = { left: 'по левому', center: 'по центру', right: 'по правому', justify: 'по ширине', both: 'по ширине', distribute: 'распределённое' };
  function paraSummary(b) {
    const o = { i: b.index, style: b.style };
    if (b.type === 'table') return { i: b.index, table: `${b.rows}×${b.cols}`, text: clip((b.cells || []).map((r) => r.join(' | ')).join(' / '), 120) };
    o.text = clip(String(b.text || ''), 90);
    const p = b.props || {};
    if (p.align) o.align = ALIGN_RU[p.align] || p.align;
    if (p.indentFirst != null) o.firstLineCm = round(p.indentFirst / PT_PER_CM, 100);
    if (p.indentLeft) o.leftCm = round(p.indentLeft / PT_PER_CM, 100);
    if (p.lineSpacing) o.lineSpacing = p.lineSpacing;
    if (p.spaceBefore != null) o.before = p.spaceBefore;
    if (p.spaceAfter != null) o.after = p.spaceAfter;
    const fonts = new Set(), sizes = new Set();
    for (const r of b.runs || []) { if (r.props && r.props.font) fonts.add(r.props.font); if (r.props && r.props.size) sizes.add(r.props.size); }
    if (fonts.size) o.fonts = [...fonts].slice(0, 3);
    if (sizes.size) o.sizes = [...sizes].slice(0, 3);
    if (b.list) o.list = b.list.level;
    return o;
  }
  async function snapshot() {
    const state = {};
    try {
      const ui = await PC.call('ui.inspect');
      state.title = ui.title;
      state.unsaved = !!ui.dirty;
      state.onServer = !!Files.current() && Files.current() === ui.title + Files.ext();
    } catch { /* не важно */ }
    try {
      const d = await PC.call('document.inspect', { text: true });
      state.pages = d.pages;
      state.words = d.words;
      const sec = (d.sections || [])[0];
      if (sec && sec.props) {
        const sp = sec.props;
        const mm = (v) => (typeof v === 'number' ? round(v / 2.83465, 1) : undefined);
        state.pageMm = { width: mm(sp.pageW), height: mm(sp.pageH), top: mm(sp.marginTop), bottom: mm(sp.marginBottom), left: mm(sp.marginLeft), right: mm(sp.marginRight) };
        if ((d.sections || []).length > 1) state.sections = d.sections.length;
      }
      const blocks = Array.isArray(d.blocks) ? d.blocks : [];
      state.paragraphs = blocks.length;
      state.blocks = blocks.slice(0, 40).map(paraSummary);
      if (blocks.length > 40) state.more = `ещё ${blocks.length - 40} абзацев — read_document {from: 40}`;
      if (d.selection && d.selection.text) state.selection = clip(d.selection.text, 300);
      if (d.trackChanges) state.trackChanges = true;
    } catch (e) {
      state.note = 'Документ не открыт (начальный экран). Можно создать новый: Файл › Создать.';
    }
    return state;
  }
  async function readDocument(from, count) {
    const d = await PC.call('document.inspect', { text: true });
    const blocks = Array.isArray(d.blocks) ? d.blocks : [];
    const start = Math.max(0, parseInt(from, 10) || 0);
    const n = Math.max(1, Math.min(400, parseInt(count, 10) || 400));
    const out = [];
    let size = 0;
    for (const b of blocks.slice(start, start + n)) {
      const line = b.type === 'table'
        ? `[${b.index}] (таблица ${b.rows}×${b.cols}) ` + (b.cells || []).map((r) => r.join(' | ')).join(' / ')
        : `[${b.index}]${b.style && b.style !== 'Normal' ? ' (' + b.style + ')' : ''} ${b.text || ''}`;
      size += line.length;
      if (size > 24000) { out.push(`…дальше — read_document {from: ${b.index}}`); break; }
      out.push(line);
    }
    return { paragraphs: blocks.length, text: out.join('\n') };
  }

  function downscale(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, CFG.screenshotMax / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * k));
        c.height = Math.max(1, Math.round(img.height * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.75).split(',')[1]);
      };
      img.onerror = () => reject(new Error('не удалось прочитать снимок'));
      img.src = src;
    });
  }
  async function screenshot() {
    if (!PC.ready()) return null;
    try {
      const r = await withTimeout(VC().screenshot(), 9000, 'снимок');
      const b64 = r && (r.png || r.pngBase64 || r.data || r.base64);
      if (typeof b64 === 'string' && b64.length > 100) return await downscale('data:image/png;base64,' + b64);
    } catch { /* ниже */ }
    return null;
  }

  // ------------------------------------------------------------------ интерфейс
  const ICON = {
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/></svg>',
    spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9z"/><path d="M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/></svg>',
    bulb: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/></svg>',
    hand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4l6 6-9 9H5v-6z"/><path d="M12.5 5.5l6 6"/></svg>',
    sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    palette: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22a10 10 0 1 1 10-10c0 2.8-2.2 4-4 4h-2.2a2 2 0 0 0-1.4 3.4A1.6 1.6 0 0 1 12 22z"/><circle cx="7.5" cy="10.5" r="1.2"/><circle cx="12" cy="7.5" r="1.2"/><circle cx="16.5" cy="10.5" r="1.2"/></svg>',
    moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M13 5l7 7-7 7M5 5l7 7-7 7"/></svg>',
    eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h13M13 6l6 6-6 6"/></svg>',
    stop: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>',
    // Мозг — контур из набора Tabler Icons (MIT), нарисованный градиентом #st-brain-grad.
    brain: '<svg class="st-brain-svg" viewBox="0 0 24 24" fill="none" stroke="url(#st-brain-grad)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15.5 13a3.5 3.5 0 0 0 -3.5 3.5v1a3.5 3.5 0 0 0 7 0v-1.8"/><path d="M8.5 13a3.5 3.5 0 0 1 3.5 3.5v1a3.5 3.5 0 0 1 -7 0v-1.8"/><path d="M17.5 16a3.5 3.5 0 0 0 0 -7h-.5"/><path d="M19 9.3v-2.8a3.5 3.5 0 0 0 -7 0"/><path d="M6.5 16a3.5 3.5 0 0 1 0 -7h.5"/><path d="M5 9.3v-2.8a3.5 3.5 0 0 1 7 0v10"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    layout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></svg>',
    folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
    file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/></svg>',
    bolt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M13 3l-8 11h6l-1 7 8-11h-6z"/></svg>',
  };
  // Живой контур: мозг градиентом и три точки на орбите, пока помощник работает.
  const BRAIN = `${ICON.brain}<b class="st-orbit" aria-hidden="true"><i></i><i></i><i></i></b>`;

  const root = document.createElement('div');
  root.id = 'studio-root';
  root.dataset.theme = 'light';
  root.innerHTML = `
    <svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><linearGradient id="st-brain-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8fa2ff"/><stop offset=".55" stop-color="#9b7cf0"/><stop offset="1" stop-color="#ff77c6"/></linearGradient></defs></svg>
    <div class="st-veil" aria-hidden="true"></div>
    <div class="st-drop" aria-hidden="true"><span>Отпустите, чтобы открыть в редакторе</span></div>
    <aside class="st-panel" aria-label="Помощник">
      <div class="st-top"><b>AI Текст</b><button type="button" class="st-ver" data-ref="ver" hidden><i></i><span></span></button><button type="button" class="st-home" data-ref="homeBtn" title="В панель управления" aria-label="Домой, в панель управления"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8 1.9 11.6h2.9v8.2c0 .7.5 1.2 1.2 1.2h4v-6.2h4V21h4c.7 0 1.2-.5 1.2-1.2v-8.2h2.9z"/></svg></button></div>
      <header class="st-head">
        <div class="st-logo st-brain st-raised-sm" aria-hidden="true">${BRAIN}</div>
        <div class="st-title"><b>Помощник</b><small data-ref="sub">Загрузка редактора…</small></div>
        <button class="st-icon-btn" data-ref="galleryBtn" title="Быстрые задачи: ГОСТ, интервалы, оглавление…" aria-label="Быстрые задачи">${ICON.layout}</button>
        <button class="st-icon-btn" data-ref="filesBtn" title="Мои файлы (на сервере)" aria-label="Мои файлы">${ICON.folder}</button>
        <button class="st-icon-btn" data-ref="barBtn" title="Быстрая строка (Ctrl+Shift+Пробел)" aria-label="Быстрая строка">${ICON.bolt}</button>
        <div class="st-theme-wrap">
          <button class="st-icon-btn" data-ref="theme" title="Тема оформления" aria-label="Тема оформления" aria-haspopup="menu" aria-expanded="false">${ICON.palette}</button>
          <div class="st-theme-menu" data-ref="themeMenu" role="menu" hidden></div>
        </div>
        <button class="st-icon-btn" data-ref="hide" title="Свернуть панель" aria-label="Свернуть панель">${ICON.close}</button>
      </header>
      <div class="st-seg st-pressed" role="group" aria-label="Режим помощника">
        <button data-mode="advice" aria-pressed="true">${ICON.bulb}Совет</button>
        <button data-mode="act" aria-pressed="false">${ICON.hand}Сделай</button>
      </div>
      <div class="st-mode-hint" data-ref="hint"></div>
      <div class="st-log" data-ref="log" role="log" aria-live="polite"></div>
      <div class="st-composer">
        <div class="st-input st-pressed">
          <button class="st-icon-btn" data-ref="eye" aria-pressed="true" title="Показывать помощнику экран" aria-label="Показывать помощнику экран">${ICON.eye}</button>
          <textarea data-ref="input" rows="1" placeholder="Спросите или попросите…" aria-label="Сообщение помощнику"></textarea>
          <button class="st-send" data-ref="send" title="Отправить (Enter)" aria-label="Отправить">${ICON.send}</button>
        </div>
        <div class="st-foot"><span>Ctrl+Z — отменить</span><span class="st-agent-wrap"><button data-ref="agentBtn" title="Сколько шагов подряд делать и спрашивать ли перед удалением" aria-haspopup="menu" aria-expanded="false">${ICON.gear}Настройки</button><span class="st-theme-menu st-agent-menu" data-ref="agentMenu" role="menu" hidden></span></span><button data-ref="clear">Новый разговор</button></div>
      </div>
    </aside>
    <div class="st-files" data-ref="files" role="dialog" aria-modal="true" aria-label="Мои файлы" hidden>
      <div class="st-files-box">
        <header class="st-files-head">
          <b>Мои документы</b><small data-ref="filesWho"></small>
          <button class="st-icon-btn" data-ref="filesClose" title="Закрыть (Esc)" aria-label="Закрыть">${ICON.x}</button>
        </header>
        <div class="st-files-tools">
          <input data-ref="filesSearch" type="search" placeholder="Поиск по имени" aria-label="Поиск по имени">
          <button class="st-mini" data-ref="filesNew">Новый файл</button>
          <button class="st-mini" data-ref="filesUpload" title=".docx, .doc, .odt, .rtf">С компьютера…</button>
        </div>
        <div class="st-files-list" data-ref="filesList"></div>
        <footer class="st-files-foot">
          <span data-ref="filesCurrent"></span>
          <button class="st-mini" data-ref="filesDownload" title="Скачать открытый документ на этот компьютер (.docx)">На компьютер</button>
          <button class="st-mini" data-ref="filesSaveAs">Сохранить как…</button>
          <button class="st-mini primary" data-ref="filesSave">Сохранить</button>
        </footer>
      </div>
    </div>
    <div class="st-files st-gallery" data-ref="gallery" role="dialog" aria-modal="true" aria-label="Быстрые задачи" hidden>
      <div class="st-files-box st-gallery-box">
        <header class="st-files-head">
          <b>Быстрые задачи</b>
          <small>В одно нажатие. Действуют на выделенное, а если ничего не выделено — на весь документ.</small>
          <button class="st-icon-btn" data-ref="galleryClose" title="Закрыть (Esc)" aria-label="Закрыть">${ICON.x}</button>
        </header>
        <div class="st-gpane"><div class="st-gtasks" data-ref="gTasks"></div></div>
      </div>
    </div>
    <div class="st-ask" data-ref="ask" role="dialog" aria-modal="true" hidden>
      <form class="st-ask-box">
        <b data-ref="askTitle"></b>
        <input data-ref="askInput" type="text" maxlength="120">
        <small data-ref="askNote"></small>
        <div class="st-row"><button type="button" class="st-mini" data-ref="askCancel">Отмена</button><button type="submit" class="st-mini primary" data-ref="askOk">OK</button></div>
      </form>
    </div>
    <button type="button" class="st-fab-home" data-ref="fabHome" title="В панель управления" aria-label="Домой, в панель управления"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8 1.9 11.6h2.9v8.2c0 .7.5 1.2 1.2 1.2h4v-6.2h4V21h4c.7 0 1.2-.5 1.2-1.2v-8.2h2.9z"/></svg></button>
    <button class="st-fab st-brain" data-ref="fab" title="Помощник" aria-label="Открыть помощника">${BRAIN}<span class="st-badge" aria-hidden="true"></span></button>
    <div class="st-bar" data-ref="bar" role="dialog" aria-label="Быстрая строка помощника">
      <div class="st-bar-answer" data-ref="barAnswer"></div>
      <div class="st-bar-row">
        <button class="st-bar-mode" data-ref="barMode" title="Режим: Совет или Сделай"></button>
        <input data-ref="barInput" type="text" placeholder="Что написать или поправить? Enter — отправить, Esc — закрыть" aria-label="Запрос помощнику">
        <button class="st-send" data-ref="barSend" aria-label="Отправить">${ICON.send}</button>
      </div>
    </div>`;
  const $ = (name) => root.querySelector(`[data-ref="${name}"]`);
  $('homeBtn').onclick = $('fabHome').onclick = () => { location.href = CFG.homeUrl; };
  const log = $('log');
  const input = $('input');

  // Клавиши, набранные в панели, не должны доходить до редактора (иначе «B» выберет кисть).
  for (const type of ['keydown', 'keyup', 'keypress', 'paste', 'copy', 'cut']) {
    root.addEventListener(type, (e) => e.stopPropagation());
  }
  // Окно с именем закрылось: клавиатура снова у редактора.
  function backToEditor() {
    setTimeout(() => {
      const a = document.activeElement;
      if (a && a !== document.body && !root.contains(a)) return;
      const c = [...document.querySelectorAll('canvas')].filter((x) => !root.contains(x)).sort((x, y) => y.clientWidth * y.clientHeight - x.clientWidth * x.clientHeight)[0];
      if (!c) return;
      if (c.tabIndex < 0 && !c.hasAttribute('tabindex')) c.tabIndex = 0;
      c.focus({ preventScroll: true });
    }, 0);
  }
  // Щелчок по редактору возвращает ему клавиатуру: иначе Delete, Ctrl+Z и горячие клавиши попадали в поле помощника.
  document.addEventListener('pointerdown', (e) => {
    const c = e.target;
    if (!(c instanceof HTMLCanvasElement) || root.contains(c) || !root.contains(document.activeElement)) return;
    document.activeElement.blur();
    if (c.tabIndex < 0 && !c.hasAttribute('tabindex')) c.tabIndex = 0;
    c.focus({ preventScroll: true });
  }, true);

  let mode = store.get('mode2', CFG.defaultMode === 'advice' ? 'advice' : 'act');
  let attachScreen = store.get('eye', true);
  let busy = false;
  let stopRequested = false;
  let convo = [];

  const HINTS = {
    advice: 'Объясняю и подсказываю, ничего не меняю в документе.',
    act: 'Делаю сам: пишу и правлю текст, оформляю по ГОСТ, ставлю интервалы, отступы, стили, оглавление. Всё отменяется Ctrl+Z.',
  };
  // Модель видит всю переписку. Если раньше она писала «я в режиме Совет», то по инерции продолжает
  // так отвечать и после переключения. Поэтому смена режима отмечается прямо в разговоре,
  // а каждое сообщение пользователя несёт текущий режим.
  const MODE_NOTE = {
    act: '[Режим переключён на «Сделай». Теперь ты сам выполняешь просьбы инструментами (read_document, run_command, apply_gost…). Всё, что ты раньше писал про режим «Совет», больше не действует.]',
    advice: '[Режим переключён на «Совет». Теперь только объясняй и подсказывай, ничего не меняй в документе.]',
  };
  const MODE_TAG = {
    act: '[Режим сейчас: «Сделай» — выполни это сам, инструментами]',
    advice: '[Режим сейчас: «Совет» — объясни, как сделать, ничего не меняя]',
  };
  function setMode(m) {
    const next = m === 'act' ? 'act' : 'advice';
    if (next !== mode && convo.length) convo.push({ role: 'user', content: MODE_NOTE[next] });
    mode = next;
    store.set('mode2', mode);
    root.querySelectorAll('.st-seg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    $('hint').textContent = HINTS[mode];
    const bm = root.querySelector('[data-ref="barMode"]');
    if (bm) bm.textContent = mode === 'act' ? 'Сделай' : 'Совет';
  }
  function setEye(on) {
    attachScreen = !!on;
    store.set('eye', attachScreen);
    $('eye').setAttribute('aria-pressed', String(attachScreen));
    $('eye').title = attachScreen ? 'Помощник видит экран' : 'Помощник не видит экран';
  }
  function setOpen(open) {
    root.classList.toggle('open', open);
    document.body.classList.toggle('studio-open', open);
    setTimeout(syncBackdrop, 60);
    setTimeout(syncBackdrop, 400);
    store.set('open', open);
    // eframe подхватывает новый размер canvas на следующем кадре
    window.dispatchEvent(new Event('resize'));
    if (open) { setTimeout(() => input.focus(), 200); root.classList.remove('has-hints'); }
  }
  function setBusy(on) {
    busy = on;
    root.classList.toggle('busy', on);
    $('send').innerHTML = on ? ICON.stop : ICON.send;
    $('send').title = on ? 'Остановить' : 'Отправить (Enter)';
  }
  function scroll() { log.scrollTop = log.scrollHeight; }

  function format(text) {
    // Строки списка «- …» / «* …» — с точкой; короткая строка, оканчивающаяся двоеточием, — заголовок.
    text = text.trim().split('\n').map((line) => {
      const li = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
      if (li) return '\u0001' + (/^\s*\d/.test(line) ? line.trim().match(/^\d+[.)]/)[0] + ' ' : '• ') + li[1] + '\u0002';
      const head = line.match(/^\s*(?:#{1,4}\s*)?\**([^*:]{2,60}):\**\s*$/);
      if (head) return '\u0003' + head[1] + ':\u0004';
      return line.replace(/^#{1,4}\s+/, '');
    }).join('\n').replace(/\u0002\n/g, '\u0002');  // пункт списка — блок: перенос после него лишний
    let h = esc(text);
    h = h.replace(/`([^`\n]+)`/g, '<code>$1</code>');
    h = h.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
    h = h.replace(/\((Ctrl|Shift|Alt|Cmd|⌘|⇧|⌥)([^)\n]{0,24})\)/g, '(<kbd>$1$2</kbd>)');
    // «Изображение › Коррекция › Кривые» — путь в меню
    // Сегменты — слова через одиночные пробелы: конечный пробел не должен «съедать» разделитель.
    const C = '[^\\s›«»"():.,!?;<>&]';
    const word = `${C}+`;
    const path = new RegExp(`([А-ЯЁA-Z]${C}*(?: ${word}){0,2}(?: › ${word}(?: ${word}){0,3}){1,4})`, 'g');
    h = h.replace(path, '<span class="st-path">$1</span>');
    h = h.replace(/\u0001/g, '<span class="st-li">').replace(/\u0002/g, '</span>')
      .replace(/\u0003/g, '<span class="st-h">').replace(/\u0004/g, '</span>');
    return h;
  }
  function add(el) { log.querySelector('.st-empty')?.remove(); log.appendChild(el); scroll(); return el; }
  function msg(cls, html) { const d = document.createElement('div'); d.className = 'st-msg ' + cls; d.innerHTML = html; return add(d); }
  function typing(on) {
    log.querySelector('.st-typing')?.remove();
    if (on) { const t = document.createElement('div'); t.className = 'st-typing st-raised-sm'; t.innerHTML = '<i></i><i></i><i></i>'; add(t); }
  }

  const ACTION_TEXT = {
    find_commands: (a) => ['Ищу команду', a.query],
    get_state: () => ['Смотрю документ', ''],
    read_document: (a) => ['Читаю текст', a.from ? 'с абзаца ' + a.from : ''],
    paragraph_details: (a) => ['Смотрю оформление абзаца', String(a.index ?? '')],
    look_at_screen: () => ['Смотрю на экран', ''],
    undo: (a) => ['Отменяю', `${a.steps || 1} шаг(а)`],
  };
  function card(name, args, label) {
    const d = document.createElement('div');
    const [title, detail] = label || (ACTION_TEXT[name] ? ACTION_TEXT[name](args) : [name, '']);
    d.className = 'st-act' + (READ_TOOLS.has(name) ? ' read' : '');
    d.innerHTML = `<span class="st-dot"></span><div class="st-act-text"><b>${esc(title)}</b>${detail ? `<small>${esc(detail)}</small>` : ''}</div>`;
    return add(d);
  }
  // Ошибки редактора приходят по-английски: человеку — словами, модели — как есть.
  function ruError(text) {
    const t = String(text || '');
    if (/no (active |open )?(document|drawing|workbook|presentation|project|session)|document (is )?not open/i.test(t)) return 'Сначала откройте файл';
    if (/no (active )?selection|nothing (is )?selected|needs a selection/i.test(t)) return 'Сначала нужно что-то выделить';
    if (/is disabled|not available|unavailable|cannot run now/i.test(t)) return 'Эта команда сейчас недоступна';
    if (/invalid param|missing param|unknown param|must be|expected/i.test(t) && !/[а-яё]/i.test(t)) return 'Не подошли настройки команды, пробую иначе';
    if (/unknown command|no such command|not found/i.test(t) && !/[а-яё]/i.test(t)) return 'Такой команды нет, ищу другую';
    return t;
  }
  function cardResult(d, ok, error, undoable) {
    if (!ok) {
      d.classList.add('fail');
      const s = d.querySelector('small') || d.querySelector('.st-act-text').appendChild(document.createElement('small'));
      s.textContent = ruError(error);
      s.title = String(error || '');
      return;
    }
    if (undoable) {
      const b = document.createElement('button');
      b.className = 'st-mini';
      b.textContent = 'Отменить';
      b.onclick = async () => {
        b.disabled = true;
        try { await PC.exec('edit.undo'); b.textContent = 'Отменено'; } catch (e) { b.textContent = 'Не вышло'; b.title = e.message; }
      };
      d.appendChild(b);
    }
  }
  // ------------------------------------------------------------------ настройки помощника
  // Сколько шагов подряд делать в «Сделай» (потом — кнопка «Продолжить») и спрашивать ли перед
  // удалением, закрытием, сбросом. Хранятся в этом браузере; меню — «Настройки» внизу панели.
  const STEP_CHOICES = [10, 30, 50, 100, 0]; // 0 — без ограничений
  const stepSetting = () => { const v = Number(store.get('agentSteps', CFG.maxSteps)); return Number.isFinite(v) && v >= 0 ? v : CFG.maxSteps; };
  const agentSteps = () => (stepSetting() > 0 ? stepSetting() : Infinity);
  const askBeforeRisky = () => store.get('agentConfirm', true) !== false;
  function renderAgentMenu() {
    const menu = $('agentMenu');
    if (!menu) return;
    const cur = stepSetting();
    menu.innerHTML = '<div class="st-menu-title">Шагов подряд в «Сделай»</div>'
      + STEP_CHOICES.map((n) => `<button role="menuitemradio" aria-checked="${n === cur}" data-steps="${n}">${n ? n : 'Без ограничений'}</button>`).join('')
      + '<hr><label class="st-menu-check"><input type="checkbox" data-k="agentConfirm"' + (askBeforeRisky() ? ' checked' : '') + '><span>Спрашивать перед удалением, закрытием и сбросом</span></label>'
      + '<label class="st-menu-check"><input type="checkbox" data-k="agentLook"' + (store.get('agentLook', true) ? ' checked' : '') + '><span>Смотреть на результат после каждой серии шагов (если включён «глаз»)</span></label>'
      + (typeof window.queryLocalFonts === 'function' ? '<button class="st-mini" data-fonts>Подключить шрифты моего компьютера</button>' : '');
    const fontsBtn = menu.querySelector('[data-fonts]');
    if (fontsBtn) fontsBtn.onclick = async () => {
      try { await PC.exec('font.loadSystem'); toast('Шрифты загружаются — они появятся в списке «Шрифт» через несколько секунд.'); } catch (e) { toast('Не удалось подключить шрифты: ' + e.message, true); }
    };
    menu.querySelectorAll('[data-steps]').forEach((b) => { b.onclick = () => { store.set('agentSteps', Number(b.dataset.steps)); renderAgentMenu(); }; });
    menu.querySelectorAll('input[data-k]').forEach((c) => { c.onchange = () => store.set(c.dataset.k, c.checked); });
  }
  function toggleAgentMenu(open) {
    const menu = $('agentMenu');
    if (!menu) return;
    const show = open == null ? menu.hidden : open;
    if (show) renderAgentMenu();
    menu.hidden = !show;
    $('agentBtn').setAttribute('aria-expanded', String(show));
  }
  function initAgentMenu() {
    const btn = $('agentBtn');
    if (!btn) return;
    btn.onclick = (e) => { e.stopPropagation(); toggleAgentMenu(); };
    document.addEventListener('pointerdown', (e) => {
      const menu = $('agentMenu');
      if (menu && !menu.hidden && !menu.contains(e.target) && e.target !== btn && !btn.contains(e.target)) toggleAgentMenu(false);
    }, true);
  }
  let allowAllThisTurn = false;
  let autoAllowNoted = false;
  function confirmAction(text) {
    if (!askBeforeRisky() || allowAllThisTurn) {
      if (!autoAllowNoted) {
        autoAllowNoted = true;
        msg('note', 'Необратимые действия выполняю без вопроса — так выбрано. Вернуть вопросы: «Настройки» внизу панели. Отменить шаг — Ctrl+Z.');
      }
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      const d = document.createElement('div');
      d.className = 'st-confirm st-raised';
      d.innerHTML = `<p>${esc(text)}</p>`
        + '<label class="st-confirm-check"><input type="checkbox"> Больше не спрашивать (вернуть — «Настройки» внизу панели)</label>'
        + '<div class="st-row"><button class="st-mini danger" data-a="no">Не надо</button>'
        + '<button class="st-mini" data-a="all" title="Не спрашивать до конца этой просьбы">Разрешать всё в этой задаче</button>'
        + '<button class="st-mini" data-a="yes">Разрешить</button></div>';
      add(d);
      d.querySelectorAll('button').forEach((b) => {
        b.onclick = () => {
          const yes = b.dataset.a !== 'no';
          if (yes && d.querySelector('input').checked) store.set('agentConfirm', false);
          if (b.dataset.a === 'all') allowAllThisTurn = true;
          d.remove();
          resolve(yes);
        };
      });
    });
  }

  function showEmpty() {
    log.innerHTML = `<div class="st-empty">
      <h3>Чем помочь?</h3>
      <p>Спросите, где найти функцию в AI Текст, или попросите оформить, проверить или написать текст за вас.</p>
      <button class="st-mini primary st-start-tpl">Быстрые задачи</button>
      <div class="st-chips">
        <button class="st-chip" data-act="1">Оформи документ по ГОСТ: Times New Roman 14, интервал 1,5, отступ 1,25 см, поля 30/15/20/20</button>
        <button class="st-chip" data-act="1">Проверь оформление по методичке и исправь, что не так</button>
        <button class="st-chip">Кратко перескажи документ</button>
        <button class="st-chip">Как сделать автоматическое оглавление?</button>
        <button class="st-chip" data-act="1">Составь служебную записку о переносе совещания</button>
      </div></div>`;
    const st = log.querySelector('.st-start-tpl');
    if (st) st.onclick = () => Gallery.show(true);
    log.querySelectorAll('.st-chip').forEach((c) => {
      c.onclick = () => {
        if (c.dataset.act) setMode('act');
        input.value = c.textContent;
        send();
      };
    });
  }

  // ------------------------------------------------------------------ инструменты для модели
  async function commandById(id) {
    const c = (await commands()).find((x) => x.id === id);
    if (!c) throw new Error(`Нет команды «${id}». Найди нужную через find_commands.`);
    if (DENY.test(id)) throw new Error('Эту команду помощнику выполнять нельзя (файлы, интерфейс и служебное делает панель или сам пользователь).');
    return c;
  }
  const short = (v) => (v === undefined || v === null ? { ok: true } : { ok: true, result: v });

  // Оформление по ГОСТ: стиль «Обычный» (шрифт, кегль, интервал, отступ, по ширине), поля, номера страниц.
  async function applyGost(a) {
    const g = Object.assign({}, CFG.gost, a || {});
    const m = Object.assign({}, CFG.gost.marginsMm, (a && a.marginsMm) || {});
    const mm = (v) => Math.round(Number(v) * 2.83465 * 100) / 100;
    const para = { align: 'justify', indentFirst: Math.round(Number(g.indentCm) * PT_PER_CM * 100) / 100, lineSpacing: { rule: 'multiple', value: Number(g.lineSpacing) }, spaceBefore: 0, spaceAfter: 0 };
    await PC.exec('styles.modify', { style: 'Normal', chr: { font: String(g.font), size: Number(g.size) }, para });
    // Абзацы, у которых интервал, отступ или шрифт заданы вручную, — тоже по ГОСТ (заголовки и подписи не трогаем).
    const d = await PC.call('document.inspect', { text: false });
    const blocks = (d.blocks || []).filter((b) => b.type === 'paragraph' && (!b.style || b.style === 'Normal'));
    if (blocks.length) {
      const first = blocks[0].index, last = blocks[blocks.length - 1].index;
      const lastLen = blocks[blocks.length - 1].len || 0;
      await PC.exec('select.range', { anchor: { story: 'body', path: [first], off: 0 }, focus: { story: 'body', path: [last], off: lastLen } }).catch(() => {});
      await PC.exec('para.set', { props: { lineSpacing: para.lineSpacing, spaceBefore: 0, spaceAfter: 0 } }).catch(() => {});
      await PC.exec('format.font', { name: String(g.font) }).catch(() => {});
      await PC.exec('format.size', { size: Number(g.size) }).catch(() => {});
      await PC.exec('select.range', { anchor: { story: 'body', path: [first], off: 0 }, focus: { story: 'body', path: [first], off: 0 } }).catch(() => {});
    }
    await PC.exec('layout.size', { name: 'A4' }).catch(() => {});
    await PC.exec('layout.margins', { top: mm(m.top), bottom: mm(m.bottom), left: mm(m.left), right: mm(m.right) });
    const pn = String(g.pageNumbers || 'bottom-center');
    if (pn !== 'none') {
      const [position, align] = pn.split('-');
      await PC.exec('insert.pageNumber', { position: position === 'top' ? 'top' : 'bottom', align: ['left', 'center', 'right'].includes(align) ? align : 'center' }).catch(() => {});
    }
    return { ok: true, note: `Шрифт ${g.font} ${g.size}, интервал ${g.lineSpacing}, отступ ${g.indentCm} см, по ширине; поля ${m.left}/${m.right}/${m.top}/${m.bottom} мм.` };
  }

  async function runTool(name, args) {
    if (mode !== 'act' && !READ_TOOLS.has(name)) {
      return { ok: false, error: 'Сейчас режим «Совет»: действия выключены. Объясни пользователю, как сделать это самому, или предложи переключиться в «Сделай».' };
    }
    switch (name) {
      case 'find_commands': {
        const d = card(name, args);
        const r = await findCommands(String(args.query || ''));
        cardResult(d, true);
        return r;
      }
      case 'get_state': {
        card(name, args);
        return await snapshot();
      }
      case 'read_document': {
        const d = card(name, args);
        try { const r = await readDocument(args.from, args.count); cardResult(d, true); return r; } catch (e) { cardResult(d, false, e.message); return { ok: false, error: e.message }; }
      }
      case 'paragraph_details': {
        const d = card(name, args);
        try {
          const r = await PC.exec('document.paragraph', { path: [Math.max(0, parseInt(args.index, 10) || 0)] });
          cardResult(d, true);
          return short(JSON.parse(clip(JSON.stringify(r), 5000).replace(/…\[обрезано\]$/, '') || 'null'));
        } catch (e) { cardResult(d, false, e.message); return { ok: false, error: e.message }; }
      }
      case 'look_at_screen': {
        const d = card(name, args);
        const img = await screenshot();
        cardResult(d, !!img, 'Снимок не получился');
        return img ? { ok: true, note: 'Снимок приложен следующим сообщением.', __image: img } : { ok: false, error: 'Снимок экрана не получился' };
      }
      case 'run_command': {
        const c = await commandById(String(args.id || ''));
        if (CONFIRM.test(c.id) && !(await confirmAction(`Помощник хочет выполнить «${ruPath(c)}». Разрешить?`))) {
          card(name, args, ['Пропущено пользователем', ruPath(c)]).classList.add('fail');
          return { ok: false, error: 'Пользователь не разрешил это действие. Не повторяй его, спроси, как поступить.' };
        }
        const d = card(name, args, ['Выполняю', ruPath(c)]);
        root.classList.add('acting');
        try {
          const r = await PC.exec(c.id, args.params && typeof args.params === 'object' ? args.params : null);
          cardResult(d, true, '', !/^(select\.|document\.|edit\.find|view\.|format\.state)/.test(c.id));
          return short(r && typeof r === 'object' ? (JSON.stringify(r).length > 3000 ? clip(JSON.stringify(r), 3000) : r) : r);
        } catch (e) {
          cardResult(d, false, e.message);
          return { ok: false, error: e.message, params_doc: c.params ? clip(String(c.params), 800) : undefined };
        } finally {
          root.classList.remove('acting');
        }
      }
      case 'apply_gost': {
        const d = card(name, args, ['Оформляю по ГОСТ', '']);
        root.classList.add('acting');
        try { const r = await applyGost(args); cardResult(d, true, '', true); return r; }
        catch (e) { cardResult(d, false, e.message); return { ok: false, error: e.message }; }
        finally { root.classList.remove('acting'); }
      }
      case 'undo': {
        const n = Math.max(1, Math.min(20, parseInt(args.steps, 10) || 1));
        const d = card(name, { steps: n });
        try { for (let i = 0; i < n; i++) await PC.exec('edit.undo'); cardResult(d, true); return { ok: true }; } catch (e) { cardResult(d, false, e.message); return { ok: false, error: e.message }; }
      }
      default:
        return { ok: false, error: `Инструмента «${name}» нет. Доступны только: ${TOOL_NAMES.join(', ')}. Кликов по координатам нет: найди команду через find_commands и выполни её run_command.` };
    }
  }

  // Модель иногда пишет вызов инструмента текстом вместо tool_calls — подхватываем его.
  const TOOL_NAMES = ['find_commands', 'get_state', 'read_document', 'paragraph_details', 'look_at_screen', 'run_command', 'apply_gost', 'undo'];
  function inlineCalls(text) {
    if (!text || !/[{[]/.test(text)) return [];
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return [];
    try {
      const o = JSON.parse(m[0]);
      const list = Array.isArray(o) ? o : [o];
      return list
        .filter((x) => x && TOOL_NAMES.includes(x.name))
        .map((x) => ({ function: { name: x.name, arguments: x.arguments || x.parameters || {} } }));
    } catch { return []; }
  }

  // ------------------------------------------------------------------ разговор с моделью
  // Память разговора. У модели ограниченный контекст (CTX токенов, сервер сообщает его при запуске);
  // если история не влезает, сервер модели молча отрезает её начало — вместе с задачей, и помощник
  // начинает ходить по кругу. Поэтому прошлые просьбы уходят сжато (просьба и итог, без шагов и
  // снимков), текущая — целиком; если и она не влезает, сначала сокращаются старые результаты шагов,
  // потом выпадают самые ранние шаги, но сама просьба остаётся всегда.
  let CTX = 32768;
  let turnStart = 0;
  const AUTO_STATE = /\n\n\[Состояние [^\]]*— автоматически\][\s\S]*$/;
  const AUTO_MSG = /^\[(Снимок экрана|Состояние|Подсказка панели)[^\]]*автоматически\]/;
  const plainText = (t) => String(t || '').replace(/<tool_call>[\s\S]*?<\/tool_call>/g, '').replace(/<think>[\s\S]*?<\/think>/g, '')
    .replace(/<?function=[\w.-]+>[\s\S]*?(<\/function>|$)/g, '').replace(/<\/?tool_call>/g, '').trim();
  const sizeOf = (m) => String(m.content || '').length + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0) + (m.images ? m.images.length * 3500 : 0);
  function outgoing() {
    const start = Math.min(Math.max(0, turnStart), convo.length);
    const older = [];
    // Что сделано по прошлой просьбе, дописывается к следующему сообщению человека: свои слова модель повторяет
    // как образец, и вместо вызова инструмента начинала писать «[Сделано: …]».
    const journal = [];
    let carry = '';
    const closeJournal = () => { if (journal.length) carry = '[Журнал панели — автоматически. По прошлой просьбе выполнено: ' + clip(journal.join('; '), 900) + ']\n\n'; journal.length = 0; };
    for (const m of convo.slice(0, start)) {
      if (m.role === 'tool') continue;
      if (m.role === 'user') {
        if (AUTO_MSG.test(String(m.content || ''))) continue;
        closeJournal();
        older.push({ role: 'user', content: carry + clip(String(m.content || '').replace(AUTO_STATE, ''), 1500) });
        carry = '';
      } else if (m.role === 'assistant') {
        const text = plainText(m.content);
        const acts = (m.tool_calls || []).map(callBrief).filter(Boolean);
        if (acts.length) journal.push(...acts);
        const line = text ? clip(text, 1200) : '';
        if (!line) continue;
        const last = older[older.length - 1];
        if (last && last.role === 'assistant') last.content = squeeze(last.content + '\n' + line, 5000);
        else older.push({ role: 'assistant', content: line });
      }
    }
    closeJournal();
    const recent = older.slice(-16);
    while (recent.length && recent[0].role !== 'user') recent.shift();
    const now = convo.slice(start).map((m) => ({ ...m }));
    if (carry && now[0] && now[0].role === 'user') now[0].content = carry + now[0].content;
    const out = recent.concat(now);
    // Только последний снимок экрана: картинки тяжёлые.
    let images = 0;
    for (let i = out.length - 1; i >= 0; i--) {
      if (!out[i].images) continue;
      if (images >= 1) delete out[i].images; else images += out[i].images.length;
    }
    const budget = Math.max(12000, Math.round(CTX * 2.6) - 27500);
    let total = out.reduce((n, m) => n + sizeOf(m), 0);
    let task = out.length - (convo.length - start); // где в out начинается текущая просьба
    // 1) прошлые просьбы, начиная с самых старых
    while (total > budget && task > 0) {
      total -= sizeOf(out.shift());
      task--;
      while (task > 0 && out[0].role !== 'user') { total -= sizeOf(out.shift()); task--; }
    }
    // 2) старые результаты шагов и устаревшие состояния текущей просьбы
    for (let i = task + 1; total > budget && i < out.length - 6; i++) {
      const m = out[i];
      if ((m.role === 'tool' || AUTO_MSG.test(String(m.content || ''))) && String(m.content || '').length > 400) {
        total -= sizeOf(m);
        m.content = clip(String(m.content), 300);
        delete m.images;
        total += sizeOf(m);
      }
    }
    // 3) самые ранние шаги текущей просьбы (целыми группами: ответ модели и результаты его шагов)
    let dropped = 0;
    while (total > budget && out.length - (task + 1) > 8) {
      let end = task + 2;
      while (end < out.length - 8 && out[end].role !== 'assistant') end++;
      const removed = out.splice(task + 1, end - (task + 1));
      if (!removed.length) break;
      dropped += removed.length;
      total -= removed.reduce((n, m) => n + sizeOf(m), 0);
    }
    if (dropped) {
      out.splice(task + 1, 0, { role: 'user', content: `[Ранние шаги этой просьбы (${dropped} сообщ.) убраны, чтобы уместиться в память модели. Что уже сделано — смотри по последнему состоянию.]` });
      if (out[task + 2] && out[task + 2].role === 'tool') out.splice(task + 2, 0, { role: 'assistant', content: '[продолжаю]' });
    }
    return out;
  }

  // Запрос к серверу помощника. Если сервер не принимает запрос со снимком экрана (nginx по
  // умолчанию берёт не больше 1 МБ и при большем просто обрывает соединение — браузер пишет
  // «Failed to fetch»), запрос повторяется без снимка, и дальше снимки не отправляются.
  const BODY_LIMIT = 900 * 1024;
  let imagesBlocked = false;
  const withoutImages = (payload) => ({ ...payload, messages: payload.messages.map((m) => { const { images, ...rest } = m; void images; return rest; }) });
  const hasImages = (payload) => payload.messages.some((m) => m.images && m.images.length);
  function tellImagesBlocked() {
    if (imagesBlocked) return;
    imagesBlocked = true;
    msg('note', 'Сервер не принял запрос со снимком экрана, поэтому помощник отвечает без него. ' +
      'Чтобы он видел экран, добавьте в nginx для api/assistant.php строку <code>client_max_body_size 20m;</code> (готовый блок — в nginx.conf.example).');
  }
  async function explainNoAnswer(seconds) {
    try {
      const r = await fetch(CFG.api, { credentials: 'same-origin', cache: 'no-store' });
      if (r.ok) {
        const when = seconds >= 1 ? ` через ${Math.round(seconds)} с` : ' сразу';
        const why = seconds >= 45
          ? 'Похоже, сервер не дождался модели: для api/assistant.php нужна строка fastcgi_read_timeout 200s; (и такой же таймаут у прокси перед сервером, если он есть).'
          : 'Обычно так бывает, когда запрос больше, чем разрешает сервер (client_max_body_size 20m; для api/assistant.php), или его блокирует защита сервера.';
        return `Сервер оборвал соединение${when} и ничего не ответил, хотя сам помощник доступен. ${why} Готовый блок — в nginx.conf.example.`;
      }
      return `Сервер помощника ответил «${r.status}». Проверьте, что PHP обрабатывает файлы в папке api/.`;
    } catch {
      return 'Нет связи с сервером помощника: страница не может достучаться до api/assistant.php. Проверьте подключение и обновите страницу.';
    }
  }
  async function postApi(payload) {
    const post = (p) => fetch(CFG.api, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) });
    if (imagesBlocked && hasImages(payload)) payload = withoutImages(payload);
    if (hasImages(payload) && JSON.stringify(payload).length > BODY_LIMIT) payload = withoutImages(payload);
    let r;
    const t0 = performance.now();
    const took = () => (performance.now() - t0) / 1000;
    try {
      r = await post(payload);
    } catch (e) {
      console.warn('AI Текст: запрос к помощнику оборвался', e);
      if (!hasImages(payload)) throw new Error(await explainNoAnswer(took()));
      try { r = await post(withoutImages(payload)); } catch { throw new Error(await explainNoAnswer(took())); }
      tellImagesBlocked();
      return r;
    }
    if (r.status === 413 && hasImages(payload)) {
      r = await post(withoutImages(payload));
      tellImagesBlocked();
    }
    return r;
  }
  async function readAnswer(r) {
    let j;
    try { j = await r.json(); } catch {
      if (r.status === 413) throw new Error('Сервер не принял такой большой запрос (413). Нужна строка client_max_body_size 20m; в nginx — см. nginx.conf.example.');
      if (r.status === 502 || r.status === 504) throw new Error(`Сервер не дождался ответа модели (${r.status}). Нужна строка fastcgi_read_timeout 200s; в nginx — см. nginx.conf.example.`);
      throw new Error(`Сервер помощника ответил не JSON (HTTP ${r.status}). Проверьте, что PHP работает в папке api/.`);
    }
    return j;
  }
  // Шлюз модели не передаёт инструменты штатно (вызовы приходят текстом) — запоминаем это.
  // Только на время этой страницы: один случайный вызов текстом не должен навсегда менять способ общения.
  let textTools = false;
  async function ask() {
    const r = await postApi({ mode, messages: outgoing(), textTools });
    const j = await readAnswer(r);
    if (j && j.ok && j.textTools) textTools = true;
    if (!j.ok) {
      const e = new Error(j.error || 'Ошибка помощника');
      e.noVision = !!j.noVision;
      throw e;
    }
    return j;
  }

  async function send(fromBar) {
    if (busy) { stopRequested = true; return; }
    const field = typeof fromBar === 'string' ? null : input;
    const text = (typeof fromBar === 'string' ? fromBar : input.value).trim();
    if (!text) return;
    if (field) { field.value = ''; autosize(); }
    setBusy(true);
    stopRequested = false;
    allowAllThisTurn = false;
    autoAllowNoted = false;
    const resume = mode === 'act' && convo.length > turnStart && turnEnd !== '' && turnEnd !== 'done' && text.length < 90 && CONTINUE_RE.test(text);
    const unfinished = !resume && convo.length > 0 && turnEnd !== '' && turnEnd !== 'done';
    if (!resume) seen = new Map();
    msg('user', esc(text));
    try {
      let state = null;
      let image = null;
      if (PC.ready()) {
        state = await snapshot().catch((e) => ({ error: e.message }));
        if (attachScreen) image = await screenshot();
      }
      if (!resume) turnStart = convo.length;
      convo.push({
        role: 'user',
        content: MODE_TAG[mode] + '\n' + text + (resume ? RESUME_NOTE : unfinished ? UNFINISHED_NOTE : '') + '\n\n[Состояние редактора — автоматически]\n' + clip(JSON.stringify(state ?? { note: 'Редактор ещё загружается' }), 4000),
        ...(image ? { images: [image] } : {}),
      });
      await runSteps();
    } catch (e) {
      turnFailed(e);
    } finally {
      turnDone();
    }
  }
  // Продолжить ту же просьбу после остановки по числу шагов (без нового сообщения).
  async function continueTurn() {
    if (busy) return;
    setBusy(true);
    stopRequested = false;
    try { await runSteps(); } catch (e) { turnFailed(e); } finally { turnDone(); }
  }
  function turnFailed(e) {
    typing(false);
    if (e.noVision) setEye(false);
    const [text, more] = String(e.message || e).split('\n\nПодробности: ');
    msg('err', esc(text) + (more ? `<details><summary>Подробности для разработчика</summary><div>${esc(more)}</div></details>` : ''));
  }
  function turnDone() {
    typing(false);
    setBusy(false);
    root.classList.remove('acting');
    updateBarAnswer();
  }
  // Повторы считаются за всю просьбу, в том числе после «Продолжить».
  let seen = new Map();
  // Чем закончилась последняя просьба: '' — её не было, 'done' — модель закончила сама, 'limit' — кончились шаги,
  // 'stopped' — остановил человек, 'open' — оборвалась ошибкой. После всего, кроме 'done', «продолжи» — это
  // та же просьба: модель должна видеть свои прошлые шаги, иначе она начинает заново поверх сделанного.
  let turnEnd = '';
  const CONTINUE_RE = /^\s*(ну[ ,]+)?(да[ ,]+)?(продолж|дальше|далее|ещ[её]\b|доделай|доделывай|закончи|заверши|давай|continue|go on|keep going)/i;
  const RESUME_NOTE = '\n\n[Это продолжение той же просьбы: её начало и твои шаги — выше. Всё сделанное уже в документе (состояние ниже). '
    + 'Не начинай заново и не повторяй сделанное: сверь состояние с просьбой и выполни только то, что осталось.]';
  const UNFINISHED_NOTE = '\n\n[Прошлая просьба была прервана на полпути. Всё, что ты успел сделать, осталось в документе — оно в состоянии ниже. '
    + 'Если новая просьба с ней связана, продолжай с того, что есть; уже сделанное заново не создавай.]';
  const callBrief = (c) => {
    const f = (c && c.function) || {};
    if (!f.name || READ_TOOLS.has(f.name)) return '';
    let a = f.arguments;
    if (typeof a === 'string') { try { a = JSON.parse(a || '{}'); } catch { a = {}; } }
    const args = clip(JSON.stringify(a || {}), 170);
    return f.name === 'run_command' ? args : f.name + ' ' + args;
  };
  const squeeze = (t, max) => (t.length > max ? t.slice(0, Math.round(max * 0.25)) + '\n…[часть шагов опущена]…\n' + t.slice(-Math.round(max * 0.7)) : t);
  // Последние ответы модели как есть — прикладываются к сообщению об ошибке, чтобы было видно, что пошло не так.
  const agentTrace = [];
  const noteTrace = (j, calls) => {
    agentTrace.push({ t: new Date().toISOString().slice(11, 19), finish: j.finish || '', ...(j.broken ? { broken: true } : {}), ...(j.debug ? { debug: clip(String(j.debug), 600) } : {}), text: clip(String(j.rawText || (j.message || {}).content || ''), 700), calls: calls.map((c) => clip(((c.function || {}).name || '') + ' ' + JSON.stringify((c.function || {}).arguments || {}), 300)) });
    if (agentTrace.length > 12) agentTrace.shift();
  };
  // Модель иногда вместо действия пишет человеку «код» или только обещает сделать. Возвращает, что ей ответить.
  const ASKED_CODE = /код|скрипт|json|python|питон|макрос|script|html|css|svg|sql|vba|формул|lisp|лисп|выражени/i;
  const NUDGE = '[Подсказка панели — автоматически] ';
  const turnAsk = () => String((convo[turnStart] || {}).content || '').replace(AUTO_STATE, '');
  const looksCode = (t) => /```[\s\S]*?(```|$)/.test(t) || /^\s*[[{][\s\S]*"[\w.-]+"\s*:/m.test(t);
  function nudgeFor(j, content) {
    if (!content && j.finish !== 'length' && !j.broken) return NUDGE + 'Ответ пришёл пустым: ни вызова инструмента, ни текста. Выполни просьбу: вызови нужный инструмент; если всё уже сделано — напиши итог одной фразой.';
    if (j.finish === 'length') return NUDGE + 'Твой ответ не поместился и оборвался. Раздели работу на части: один короткий вызов инструмента за раз, без длинных списков и пояснений.';
    if (j.broken) return NUDGE + 'Вызов инструмента написан с ошибкой и не выполнен. Вызови его ещё раз штатно: одно имя инструмента и правильные параметры, без пояснений вокруг.';
    if (content && !/[а-яё]/i.test(content) && /[а-яё]/i.test(turnAsk())) return NUDGE + 'Пользователь этого не поймёт. Если собирался вызвать инструмент — вызови его штатно; если задача выполнена — напиши итог одной фразой по-русски.';
    if (mode === 'act' && looksCode(content) && !ASKED_CODE.test(turnAsk())) return NUDGE + 'Пользователь не просил код и не сможет им воспользоваться. Сделай это сам инструментами (run_command) или, если задача уже выполнена, заверши одной фразой без кода.';
    return '';
  }
  // «Сейчас добавлю лучи…» — и ни одного вызова: обещание без дела.
  const promised = (t) => mode === 'act' && !/\?\s*$/.test(t) && /(^|[.!\n]\s*)(сейчас|теперь|далее|затем|приступаю|начинаю|начн[уё]|продолжаю|продолжу|перехожу|добавляю|добавлю|создаю|создам|рисую|нарисую|делаю|сделаю|исправляю|исправлю|выполняю|выполню)(?![а-яё])[^.!?\n]*[.…:!]*\s*$/i.test(t);

  async function runSteps() {
    const limit = agentSteps();
    let nudges = 0;
    let promiseNudged = false;
    turnEnd = 'open';
    for (let step = 0; ; step++) {
      if (stopRequested) { turnEnd = 'stopped'; msg('bot', 'Остановлено.'); break; }
      if (step >= limit) {
        turnEnd = 'limit';
        const d = msg('note', `Сделал ${limit} шагов подряд и остановился (так задано: «Настройки» внизу панели). Нажмите кнопку или напишите «продолжи» — продолжу с этого места. `);
        const b = document.createElement('button');
        b.className = 'st-mini';
        b.textContent = 'Продолжить';
        b.onclick = () => { b.disabled = true; continueTurn(); };
        d.appendChild(b);
        break;
      }
      typing(true);
      const j = await ask();
      typing(false);
        const m = j.message || {};
        let calls = Array.isArray(m.tool_calls) ? m.tool_calls : [];
        let content = (m.content || '').replace(/<tool_call>[\s\S]*?<\/tool_call>/g, '').replace(/<think>[\s\S]*?<\/think>/g, '')
          .replace(/<?function=[\w.-]+>[\s\S]*?(<\/function>|$)/g, '').replace(/<\/?tool_call>/g, '').trim();
        if (!calls.length) {
          calls = inlineCalls(content);
          if (calls.length) content = content.replace(/\{[\s\S]*\}/, '').trim();
        }
        content = content.replace(/\[(?:Сделано|Смотрел|Журнал панели)[^\]\n]*(?:\]|$)/gm, '').trim();
        noteTrace(j, calls);
        if (calls.length) nudges = 0;
        else {
          const hint = nudgeFor(j, content);
          if (hint) {
            nudges += 1;
            // Непонятный ответ человеку не показываем: он не для него.
            if (nudges <= 3) {
              convo.push({ role: 'assistant', content: clip(m.content || '', 1200) });
              convo.push({ role: 'user', content: hint });
              continue;
            }
            const d = msg('note', 'Модель несколько раз ответила непонятными командами вместо действия, поэтому я остановился. Всё сделанное осталось в документе. ');
            const b = document.createElement('button');
            b.className = 'st-mini';
            b.textContent = 'Попробовать ещё раз';
            b.onclick = () => { b.disabled = true; continueTurn(); };
            d.appendChild(b);
            break;
          }
          if (content && !promiseNudged && promised(content)) {
            promiseNudged = true;
            msg('bot', format(content));
            convo.push({ role: 'assistant', content: m.content || '' });
            convo.push({ role: 'user', content: NUDGE + 'Ты написал, что сделаешь, но инструмент не вызвал. Вызови его сейчас. Если всё уже готово — заверши одной фразой.' });
            continue;
          }
        }
        // «Сделай», а модель всё равно ответила как в «Совете» — одна попытка её поправить.
        if (mode === 'act' && !calls.length && step === 0 && /режим\S*\s*«?Совет/i.test(content)) {
          convo.push({ role: 'assistant', content: m.content || '' });
          convo.push({ role: 'user', content: MODE_NOTE.act + ' Выполни просьбу сейчас.' });
          continue;
        }
        convo.push({ role: 'assistant', content: m.content || '', ...(calls.length ? { tool_calls: calls } : {}) });
        if (content) msg('bot', format(content));
        if (!calls.length) { turnEnd = 'done'; break; }
        let pendingImage = null;
        let acted = false;
        for (const c of calls) {
          if (stopRequested) break;
          const fname = c.function && c.function.name;
          let a = (c.function && c.function.arguments) || {};
          if (typeof a === 'string') { try { a = JSON.parse(a || '{}'); } catch { a = {}; } }
          if (a && Array.isArray(a.params) && !a.params.length) a.params = {};
          const sig = fname + ' ' + JSON.stringify(a || {});
          const times = (seen.get(sig) || 0) + 1;
          seen.set(sig, times);
          let result;
          try { result = await runTool(fname, a || {}); } catch (e) { result = { ok: false, error: e.message || String(e) }; }
          if (result && result.__image) { pendingImage = result.__image; delete result.__image; }
          const reading = READ_TOOLS.has(fname);
          if (!reading) acted = true;
          // Одно и то же действие по кругу — подсказываем модели остановиться и проверить результат.
          if (times >= (reading ? 4 : 3)) {
            const warning = `Ты уже ${times} раз(а) вызывал ${fname} с теми же параметрами. Не повторяй. `
              + (reading ? 'Всё нужное уже получено — действуй или заверши ответ.' : 'Проверь результат (get_state или look_at_screen) и переходи к следующей части задачи; если задача выполнена — заверши её коротким итогом.');
            result = (result && typeof result === 'object' && !Array.isArray(result)) ? { ...result, warning } : { result, warning };
          }
          convo.push({ role: 'tool', tool_name: fname, content: clip(JSON.stringify(result ?? { ok: true }), 6000) });
        }
        // После действий — свежее состояние документа (и снимок, если помощнику можно смотреть
        // на экран): модель видит, что уже сделано, и не рисует одно и то же заново.
        if (acted && !stopRequested && PC.ready()) {
          const st = await snapshot().catch(() => null);
          if (!pendingImage && attachScreen && store.get('agentLook', true)) pendingImage = await screenshot().catch(() => null);
          convo.push({
            role: 'user',
            content: '[Состояние после этих шагов — автоматически]\n' + clip(JSON.stringify(st ?? {}), 3500) + (pendingImage ? '\n(снимок экрана приложен)' : ''),
            ...(pendingImage ? { images: [pendingImage] } : {}),
          });
        } else if (pendingImage) {
          convo.push({ role: 'user', content: '[Снимок экрана после действий — прислан автоматически]', images: [pendingImage] });
        }
    }
  }

  // ------------------------------------------------------------------ быстрая строка
  // Ctrl+Shift+Пробел: поле внизу над холстом. Ответ всплывает над ним; вся история — в панели.
  const bar = $('bar');
  const barInput = $('barInput');
  const barAnswer = $('barAnswer');
  function setBar(open) {
    root.classList.toggle('bar-open', open);
    if (open) { setTimeout(() => barInput.focus(), 30); updateBarAnswer(); }
  }
  function updateBarAnswer() {
    if (!root.classList.contains('bar-open')) return;
    if (busy) { barAnswer.innerHTML = '<div class="st-typing"><i></i><i></i><i></i></div>'; barAnswer.hidden = false; return; }
    const last = [...log.querySelectorAll('.st-msg.bot, .st-msg.err')].pop();
    if (!last || !barSent) { barAnswer.hidden = true; return; }
    barAnswer.hidden = false;
    barAnswer.innerHTML = `<div class="st-bar-text ${last.classList.contains('err') ? 'err' : ''}">${last.innerHTML}</div><button class="st-link" data-a="panel">Открыть в панели</button>`;
    barAnswer.querySelector('[data-a="panel"]').onclick = () => { setBar(false); setOpen(true); };
  }
  let barSent = false;
  async function sendFromBar() {
    const text = barInput.value.trim();
    if (!text || busy) return;
    barInput.value = '';
    barSent = true;
    const done = send(text);
    updateBarAnswer();
    await done;
    updateBarAnswer();
  }
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && e.shiftKey && (e.ctrlKey || e.metaKey) && !e.altKey) {
      e.preventDefault();
      e.stopImmediatePropagation();
      setBar(!root.classList.contains('bar-open'));
    }
  }, true);

  // ------------------------------------------------------------------ сообщения и перетаскивание
  function setBadge(on) { root.classList.toggle('has-hints', on); }
  function toast(text, error) {
    let t = root.querySelector('.st-toast');
    if (!t) { t = document.createElement('div'); t.className = 'st-toast'; root.appendChild(t); }
    t.textContent = text;
    t.classList.toggle('err', !!error);
    t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove('show'), 3200);
  }

  // Файлы, брошенные на документ, редактор принимает сам. Брошенные на панель помощника или край
  // страницы браузер открыл бы вместо редактора — передаём их редактору.
  const isFileDrag = (e) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  let dropHideTimer = 0;
  function showDrop(on) {
    root.classList.toggle('dropping', on);
    clearTimeout(dropHideTimer);
    if (on) dropHideTimer = setTimeout(() => root.classList.remove('dropping'), 400);
  }
  window.addEventListener('dragover', (e) => {
    if (!isFileDrag(e)) return;
    const canvas = document.getElementById('wordcraft_canvas');
    if (canvas && e.target === canvas) return;
    e.preventDefault();
    showDrop(true);
  });
  window.addEventListener('drop', async (e) => {
    showDrop(false);
    if (!isFileDrag(e)) return;
    const canvas = document.getElementById('wordcraft_canvas');
    if (canvas && e.target === canvas) return;
    e.preventDefault();
    const f = [...e.dataTransfer.files][0];
    if (!f || !PC.ready()) return;
    try { VC().open(f.name, new Uint8Array(await f.arrayBuffer())); Files.forget(); toast('Открываю ' + f.name); }
    catch (err) { toast('Не удалось открыть ' + f.name + ': ' + (err.message || err), true); }
  });

  // ------------------------------------------------------------------ файлы на сервере
  // Новый пустой документ — и сразу к нему (закрыть «Файл › Главная»).
  async function newDocument() {
    await PC.exec('file.new');
    await PC.call('ui.backstage', { value: false }).catch(() => {});
  }
  const fmtSize = (n) => (n < 1024 ? n + ' Б' : n < 1048576 ? Math.round(n / 1024) + ' КБ' : (n / 1048576).toFixed(1).replace('.', ',') + ' МБ');
  const fmtDate = (t) => {
    if (!t) return '';
    const d = new Date(t * 1000), now = new Date();
    const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) return 'сегодня, ' + time;
    return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' }) + ', ' + time;
  };
  const DOC_EXT = /\.(docx|docm|dotx|dotm|doc|dot|odt|rtf|txt|md|html?)$/i;

  // ------------------------------------------------------------------ сохранение на этот компьютер
  // Chrome и Edge дают выбрать папку и потом писать в тот же файл; остальные браузеры скачивают файл в «Загрузки».
  const Disk = (() => {
    const files = new Map(); // документ → файл на диске, выбранный человеком
    const key = (n) => String(n || '').split(/[\\/]/).pop().replace(/\.[a-z0-9]{2,12}$/i, '').trim().toLowerCase();
    function download(name, bytes) {
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
    async function write(h, bytes) { const w = await h.createWritable(); await w.write(bytes); await w.close(); }
    return {
      knows: (n) => files.has(key(n)),
      forget: (n) => files.delete(key(n)),
      // Спрашивает папку и имя. Возвращает имя файла или null, если человек передумал.
      async saveAs(name, bytes) {
        if (typeof window.showSaveFilePicker === 'function') {
          let h = null;
          try { h = await window.showSaveFilePicker({ suggestedName: name }); } catch (e) {
            if (e && e.name === 'AbortError') return null;
            h = null; // браузер не дал выбрать папку — скачиваем
          }
          if (h) {
            await write(h, bytes);
            files.set(key(h.name), h);
            files.set(key(name), h); // в окне браузера имя могли поменять, а вкладка редактора помнит прежнее
            toast(`Сохранено на компьютер: «${h.name}». Ctrl+S теперь сохраняет в этот же файл.`);
            return h.name;
          }
        }
        download(name, bytes);
        toast(`Файл «${name}» скачан. Он в папке загрузок браузера.`);
        return name;
      },
      // Повторное сохранение в тот же файл.
      async save(name, bytes, quiet) {
        const h = files.get(key(name));
        await write(h, bytes);
        if (!quiet) toast(`Сохранено на компьютер: «${h.name}»`);
        return h.name;
      },
    };
  })();

  // Окно с одним полем: имя файла. Возвращает имя или null (Отмена). С where = true окно ещё спрашивает,
  // куда сохранить: имя — «Мои файлы» на сервере, { disk: имя } — этот компьютер.
  const PLACE_KEY = 'studio-save-place';
  const PLACE_ICONS = {
    disk: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
    server: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 18a4.5 4.5 0 0 1-.6-8.96 6 6 0 0 1 11.5 1.3A3.9 3.9 0 0 1 17.5 18z"/></svg>',
  };
  function askName(title, value, note, where) {
    return new Promise((resolve) => {
      const box = $('ask');
      const form = box.querySelector('form');
      const field = $('askInput');
      const ok = $('askOk');
      let places = form.querySelector('.st-places');
      if (!places) {
        places = document.createElement('div');
        places.className = 'st-places';
        places.innerHTML = `
          <button type="button" data-place="disk">${PLACE_ICONS.disk}<span><b>На компьютер</b><small>${typeof window.showSaveFilePicker === 'function' ? 'папку выберете сами' : 'в папку загрузок'}</small></span></button>
          <button type="button" data-place="server">${PLACE_ICONS.server}<span><b>В «Мои документы»</b><small>на сервере, видны с любого устройства</small></span></button>`;
        form.querySelector('.st-row').before(places);
      }
      const alt = form.querySelector('[data-ref="askAlt"]');
      if (alt) alt.hidden = true;
      $('askTitle').textContent = title;
      $('askNote').textContent = where ? '' : (note || '');
      places.hidden = !where;
      ok.hidden = !!where;
      field.hidden = where === 'place';
      let last = 'disk';
      try { last = localStorage.getItem(PLACE_KEY) || last; } catch { /* память браузера закрыта */ }
      for (const b of places.children) b.classList.toggle('primary', b.dataset.place === last);
      field.value = value || '';
      box.hidden = false;
      // Выделено имя без расширения: его обычно и меняют.
      setTimeout(() => { if (where === 'place') { (places.querySelector('.primary') || places.firstElementChild).focus(); return; } field.focus(); const dot = field.value.lastIndexOf('.'); field.setSelectionRange(0, dot > 0 ? dot : field.value.length); }, 30);
      const done = (v) => { box.hidden = true; backToEditor(); form.onsubmit = null; places.onclick = null; $('askCancel').onclick = null; box.onkeydown = null; resolve(v); };
      const pick = (place) => {
        const name = field.value.trim();
        if (!name) { field.focus(); return; }
        if (!where) { done(name); return; }
        try { localStorage.setItem(PLACE_KEY, place); } catch { /* не запомнится */ }
        done(place === 'disk' ? { disk: name } : name);
      };
      form.onsubmit = (e) => { e.preventDefault(); pick(last); };
      places.onclick = (e) => { const b = e.target.closest('[data-place]'); if (b) pick(b.dataset.place); };
      $('askCancel').onclick = () => done(null);
      box.onkeydown = (e) => { if (e.key === 'Escape') { e.preventDefault(); done(null); } };
    });
  }

  // Копия в браузере, если сохранить на сервер не вышло (нет связи, сервер не принял файл).
  const Recovery = (() => {
    const open = () => new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error('нет IndexedDB')); return; }
      const r = indexedDB.open('aiword', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('recovery');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const run = async (mode, fn) => {
      const db = await open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('recovery', mode);
        const req = fn(tx.objectStore('recovery'));
        tx.oncomplete = () => { db.close(); resolve(req && req.result); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      });
    };
    return {
      put: (v) => run('readwrite', (s) => s.put(v, 'last')).catch(() => {}),
      get: () => run('readonly', (s) => s.get('last')).catch(() => null),
      clear: () => run('readwrite', (s) => s.delete('last')).catch(() => {}),
    };
  })();

  const Files = (() => {
    let list = [];
    let server = null;        // имя открытого документа на сервере (с расширением), если он оттуда
    let dirty = false;
    let saveAsNext = false;   // «Сохранить как» из панели
    let quietNext = false;    // автосохранение
    let saving = false;
    const api = (q) => CFG.files + (q ? '?' + q : '');
    async function json(r) {
      let j = null;
      try { j = await r.json(); } catch { /* ниже */ }
      if (!j) throw new Error(r.status === 413 ? 'Файл слишком большой для сервера: увеличьте client_max_body_size в nginx и post_max_size в PHP.' : `Сервер ответил ${r.status}: проверьте, что PHP обрабатывает api/files.php.`);
      if (!j.ok) { const e = new Error(j.error || 'Ошибка сервера'); e.exists = !!j.exists; e.login = !!j.login; throw e; }
      return j;
    }
    async function refresh() {
      const j = await json(await fetch(api(''), { credentials: 'same-origin', cache: 'no-store' }));
      list = Array.isArray(j.files) ? j.files : [];
      $('filesWho').textContent = j.user && j.user !== 'local' ? 'на сервере · пользователь ' + j.user : 'на сервере';
      return list;
    }
    const stem = (n) => String(n || '').replace(DOC_EXT, '');
    const extOf = (n) => { const m = String(n || '').match(DOC_EXT); return m ? m[0].toLowerCase() : '.docx'; };
    function render() {
      const q = norm($('filesSearch').value).trim();
      const rows = list.filter((f) => !q || norm(f.name).includes(q));
      const box = $('filesList');
      if (!list.length) { box.innerHTML = '<p class="st-files-empty">Здесь будут ваши документы. Сохраните открытый документ кнопкой «Сохранить» или Ctrl+S.</p>'; return; }
      if (!rows.length) { box.innerHTML = '<p class="st-files-empty">Ничего не найдено.</p>'; return; }
      box.innerHTML = rows.map((f, i) => `<div class="st-file" data-i="${i}" tabindex="0">
          <span class="st-file-icon">${ICON.file}</span>
          <span class="st-file-name">${esc(f.name)}</span>
          <span class="st-file-meta">${esc(fmtDate(f.modified))} · ${esc(fmtSize(f.size))}</span>
          <span class="st-file-acts"><button class="st-link" data-a="down" title="Скачать на компьютер">Скачать</button><button class="st-link" data-a="rename">Переименовать</button><button class="st-link danger" data-a="delete">Удалить</button></span>
        </div>`).join('');
      box.querySelectorAll('.st-file').forEach((row) => {
        const f = rows[+row.dataset.i];
        row.onclick = (e) => { if (!e.target.closest('button')) load(f.name); };
        row.onkeydown = (e) => { if (e.key === 'Enter') load(f.name); };
        row.querySelector('[data-a="down"]').onclick = () => {
          const a = document.createElement('a');
          a.href = api('action=load&name=' + encodeURIComponent(f.name));
          a.download = f.name;
          document.body.appendChild(a);
          a.click();
          a.remove();
        };
        row.querySelector('[data-a="rename"]').onclick = () => rename(f.name);
        row.querySelector('[data-a="delete"]').onclick = () => remove(f.name);
      });
    }
    function updateFoot() {
      $('filesCurrent').textContent = server ? `Открыт «${server}»` + (dirty ? ' · есть изменения' : '') : (dirty ? 'Документ ещё не сохранён на сервере' : '');
    }
    async function show(on = true) {
      $('files').hidden = !on;
      if (!on) return;
      $('filesList').innerHTML = '<p class="st-files-empty">Загружаю список…</p>';
      updateFoot();
      try { await refresh(); render(); } catch (e) { $('filesList').innerHTML = `<p class="st-files-empty err">${esc(e.message)}</p>`; }
      setTimeout(() => $('filesSearch').focus(), 30);
    }
    async function load(name) {
      try {
        toast('Открываю «' + name + '»…');
        const r = await fetch(api('action=load&name=' + encodeURIComponent(name)), { credentials: 'same-origin', cache: 'no-store' });
        if (!r.ok) await json(r);
        const bytes = new Uint8Array(await r.arrayBuffer());
        VC().open(name, bytes);
        server = name;
        show(false);
        PC.call('ui.backstage', { value: false }).catch(() => {});
      } catch (e) { toast('Не удалось открыть: ' + e.message, true); }
    }
    async function upload(name, bytes, overwrite) {
      const r = await fetch(api('action=save&name=' + encodeURIComponent(name) + (overwrite ? '&overwrite=1' : '')), {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes,
      });
      return json(r);
    }
    // Сохранение из редактора (Ctrl+S, Файл › Сохранить, «Сохранить как»): документ приходит сюда.
    async function onSave(detail) {
      const quiet = quietNext;
      const asked = saveAsNext || !!detail.saveAs;
      quietNext = false;
      saveAsNext = false;
      const bytes = detail.bytes;
      // Путь у документа в браузере пустой: его узнаём по имени (file.rename ставит имя файла на сервере).
      const path = String(detail.path || detail.name || '');
      if (!asked && Disk.knows(path)) {
        try { await Disk.save(path, bytes, quiet); Recovery.clear(); return; } catch (e) { Disk.forget(path); console.warn('Файл на диске', e); }
      }
      let name = server && (path === server || stem(path) === stem(server)) && !asked ? server : null;
      let overwrite = !!name;
      try {
        saving = true;
        if (!name) {
          if (quiet) return;
          const suggest = stem(server || detail.name || 'Документ') + extOf(detail.name);
          name = await askName('Сохранить как', suggest, '', true);
          if (name && name.disk) {
            const put = await Disk.saveAs(DOC_EXT.test(name.disk) ? name.disk : name.disk + extOf(detail.name), bytes);
            if (!put) { dirty = true; return; }
            await PC.exec('file.rename', { name: stem(put) }).catch(() => {});
            Recovery.clear();
            return;
          }
          if (!name) { dirty = true; return; }
          if (!DOC_EXT.test(name)) name += extOf(detail.name);
          if (!list.length) await refresh().catch(() => {});
          if (list.some((f) => f.name === name) && name !== server && !window.confirm(`Документ «${name}» уже есть. Заменить его?`)) { dirty = true; return; }
          overwrite = true;
        }
        const r = await upload(name, bytes, overwrite);
        if (server !== r.name || stem(path) !== stem(r.name)) await PC.exec('file.rename', { name: stem(r.name) }).catch(() => {});
        server = r.name;
        Disk.forget(r.name);
        Recovery.clear();
        if (!quiet) toast('Сохранено: «' + r.name + '»');
        if (!$('files').hidden) { await refresh().catch(() => {}); render(); updateFoot(); }
      } catch (e) {
        Recovery.put({ name: name || detail.name, data: bytes, time: Date.now() });
        // Документ не должен пропасть: если сервер не принял его, файл сразу скачивается на компьютер.
        if (!quiet) downloadBytes(name || detail.name || 'Документ.docx', bytes);
        if (e.login) toast('Войдите в систему, чтобы сохранять документы на сервере. Файл скачан на компьютер.', true);
        else toast((quiet ? 'Автосохранение не удалось: ' + e.message + '. Копия осталась в браузере.' : 'Не удалось сохранить на сервере: ' + e.message + '. Файл скачан на компьютер.'), true);
      } finally { saving = false; }
    }
    function downloadBytes(name, bytes) {
      try {
        const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } catch (e) { console.warn('AI Текст: скачивание не удалось', e); }
    }
    // Копия открытого документа на компьютер пользователя (.docx), без сохранения на сервере.
    async function downloadCopy() {
      if (!PC.ready()) return;
      let title = server ? stem(server) : '';
      if (!title) { try { title = String((await PC.call('ui.inspect')).title || '').replace(/\s*[•*]?\s*-\s*AI Текст$/, '').trim(); } catch { /* имя по умолчанию */ } }
      try { await PC.exec('file.saveAs', { path: (title || 'Документ') + '.docx', copy: true }); toast('Документ скачан на компьютер.'); } catch (e) { toast('Не удалось скачать: ' + e.message, true); }
    }
    async function save(saveAs) {
      if (!PC.ready()) return;
      saveAsNext = !!saveAs;
      try { await PC.exec('file.save'); } catch (e) { saveAsNext = false; toast('Не удалось сохранить: ' + e.message, true); }
    }
    async function rename(name) {
      const to0 = await askName('Переименовать', name);
      if (!to0 || to0 === name) return;
      const to = DOC_EXT.test(to0) ? to0 : to0 + extOf(name);
      try {
        await json(await fetch(api('action=rename'), { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, to }) }));
        if (server === name) { server = to; await PC.exec('file.rename', { name: stem(to) }).catch(() => {}); }
        await refresh(); render(); updateFoot();
      } catch (e) { toast('Не удалось переименовать: ' + e.message, true); }
    }
    async function remove(name) {
      if (!window.confirm(`Удалить «${name}»? Файл уйдёт в корзину на сервере.`)) return;
      try {
        await json(await fetch(api('action=delete'), { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) }));
        if (server === name) server = null;
        await refresh(); render();
      } catch (e) { toast('Не удалось удалить: ' + e.message, true); }
    }
    function pickLocal() {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.docx,.docm,.dotx,.dotm,.doc,.dot,.odt,.rtf,.txt,.md,.html,.htm';
      input.onchange = async () => {
        const f = input.files && input.files[0];
        if (!f) return;
        try { VC().open(f.name, new Uint8Array(await f.arrayBuffer())); server = null; show(false); toast('Открыт «' + f.name + '». Сохраните его (Ctrl+S), чтобы он появился в «Моих файлах».'); }
        catch (e) { toast('Не удалось открыть ' + f.name + ': ' + e.message, true); }
      };
      input.click();
    }
    async function offerRecovery() {
      const r = await Recovery.get();
      if (!r || !r.data) return;
      const when = new Date(r.time).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      const d = msg('note', `Документ «${esc(r.name)}» от ${esc(when)} не удалось сохранить на сервер — его копия осталась в браузере. ` +
        '<span class="st-row"><button class="st-mini" data-a="open">Открыть копию</button><button class="st-mini danger" data-a="drop">Удалить копию</button></span>');
      d.querySelector('[data-a="open"]').onclick = () => {
        try { VC().open(r.name, r.data); server = null; d.remove(); toast('Копия открыта. Сохраните её (Ctrl+S).'); }
        catch (e) { toast('Не удалось открыть копию: ' + e.message, true); }
      };
      d.querySelector('[data-a="drop"]').onclick = () => { Recovery.clear(); d.remove(); };
      setOpen(true);
    }
    // Раз в autosaveSeconds: документ, который уже лежит на сервере, сохраняется туда сам.
    async function tick() {
      for (;;) {
        await sleep(Math.max(15, CFG.autosaveSeconds || 60) * 1000);
        if (!CFG.autosaveSeconds || document.hidden || !PC.ready() || saving || !server || !dirty) continue;
        if (VC().wantsKeyboard && VC().wantsKeyboard() === false) { /* ок */ }
        quietNext = true;
        await PC.exec('file.save').catch(() => { quietNext = false; });
      }
    }
    function start() {
      VC().takesSaves = true;
      window.addEventListener('aiword:save', (e) => onSave(e.detail || {}));
      window.addEventListener('aiword:dirty', (e) => { dirty = !!(e.detail && e.detail.dirty); if (!$('files').hidden) updateFoot(); });
      $('filesBtn').onclick = () => show(true);
      $('filesClose').onclick = () => show(false);
      $('files').addEventListener('pointerdown', (e) => { if (e.target === $('files')) show(false); });
      $('files').addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('ask').hidden) { e.preventDefault(); show(false); } });
      $('filesSearch').addEventListener('input', render);
      $('filesNew').onclick = async () => { try { await newDocument(); server = null; show(false); } catch (e) { toast(e.message, true); } };
      $('filesUpload').onclick = pickLocal;
      $('filesSave').onclick = () => save(false);
      $('filesSaveAs').onclick = () => save(true);
      $('filesDownload').onclick = downloadCopy;
      // Браузер не должен предлагать «Сохранить страницу как…».
      window.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 's' || e.key === 'S' || e.code === 'KeyS')) e.preventDefault(); }, true);
      offerRecovery();
      tick();
      if (CFG.filesOnStart) refresh().then((l) => { if (l.length) show(true); }).catch(() => {});
    }
    return { start, show, save, current: () => server, ext: () => extOf(server), forget: () => { server = null; } };
  })();

  // ------------------------------------------------------------------ шрифты
  // Двойники шрифтов Microsoft (fonts/manifest.json) и шрифты организации с сервера (api/files.php?action=fonts):
  // строки и страницы верстаются по тем же размерам букв, что в Word.
  const Fonts = (() => {
    let loaded = [];
    async function add(name, url) {
      const r = await fetch(url, { credentials: 'same-origin' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const res = VC().addFont(name, new Uint8Array(await r.arrayBuffer()));
      if (res && Array.isArray(res.families)) loaded.push(...res.families);
    }
    async function start() {
      // Сначала шрифты организации (настоящие Times New Roman, Arial…), потом двойники.
      try {
        const j = await (await fetch(CFG.files + '?action=fonts', { credentials: 'same-origin', cache: 'no-store' })).json();
        for (const f of (j && j.ok && j.fonts) || []) {
          await add(f.name, CFG.files + '?action=font&name=' + encodeURIComponent(f.name)).catch((e) => console.warn('AI Текст: шрифт ' + f.name, e));
        }
      } catch { /* нет входа или сервера — только двойники */ }
      try {
        const m = await (await fetch(CFG.fonts, { cache: 'no-cache' })).json();
        for (const f of (m && m.fonts) || []) {
          await add(f.file, 'fonts/' + encodeURIComponent(f.file)).catch((e) => console.warn('AI Текст: шрифт ' + f.file, e));
        }
      } catch { /* сборка без шрифтов */ }
      // Русская орфография: словарь Hunspell из папки dictionaries/ (в браузере системных словарей нет).
      try {
        const [aff, dic] = await Promise.all(['ru_RU.aff', 'ru_RU.dic'].map((f) => fetch('dictionaries/' + f).then((r) => (r.ok ? r.text() : Promise.reject(new Error('HTTP ' + r.status))))));
        if (typeof VC().addDictionary === 'function') VC().addDictionary('ru', aff, dic);
      } catch (e) { console.warn('AI Текст: русский словарь не загрузился', e); }
      // Шрифты компьютера: разрешение браузера уже дано — подключаем при каждом открытии.
      try {
        if (typeof window.queryLocalFonts === 'function' && (await navigator.permissions.query({ name: 'local-fonts' })).state === 'granted') await PC.exec('font.loadSystem');
      } catch { /* браузер без доступа к шрифтам */ }
      return loaded;
    }
    return { start, families: () => loaded.slice() };
  })();

  // ------------------------------------------------------------------ быстрые задачи и новые документы
  const cm = (v) => Math.round(v * PT_PER_CM * 100) / 100;
  const needDoc = async () => {
    try { await PC.call('document.inspect', { text: false }); } catch { throw new Error('Сначала откройте или создайте документ.'); }
  };
  // Весь текст или выделенное: команды абзаца действуют на выделение.
  const onAll = async (fn) => {
    await needDoc();
    const d = await PC.call('document.inspect', { text: false });
    const hadSelection = !!(d.selection && d.selection.text);
    if (!hadSelection) await PC.exec('select.all');
    try { await fn(); } finally { if (!hadSelection) await PC.exec('select.range', { anchor: { story: 'body', path: [0], off: 0 }, focus: { story: 'body', path: [0], off: 0 } }).catch(() => {}); }
  };
  // Быстрые задачи: те, что делаются командами, — сразу; остальные — через помощника (! — сделать, ? — объяснить).
  const TASKS = [
    ['Оформление', [
      ['Оформить по ГОСТ', 'Поля 30/15/20/20 мм, Times New Roman 14, интервал 1,5, отступ 1,25 см, по ширине, номера страниц', async () => { await needDoc(); await applyGost({}); }],
      ['Межстрочный 1,5', 'Для выделенного или всего текста', () => onAll(() => PC.exec('para.set', { props: { lineSpacing: { rule: 'multiple', value: 1.5 } } }))],
      ['Одинарный интервал', 'Для выделенного или всего текста', () => onAll(() => PC.exec('para.set', { props: { lineSpacing: { rule: 'multiple', value: 1 } } }))],
      ['Абзацный отступ 1,25 см', 'Красная строка у выделенного или всего текста', () => onAll(() => PC.exec('para.set', { props: { indentFirst: cm(1.25) } }))],
      ['Выровнять по ширине', 'Выделенное или весь текст', () => onAll(() => PC.exec('para.set', { props: { align: 'justify' } }))],
      ['Times New Roman 14', 'Шрифт и кегль выделенного или всего текста', () => onAll(async () => { await PC.exec('format.font', { name: 'Times New Roman' }); await PC.exec('format.size', { size: 14 }); })],
      ['Убрать интервалы между абзацами', 'Перед и после — 0 пт', () => onAll(() => PC.exec('para.set', { props: { spaceBefore: 0, spaceAfter: 0 } }))],
      ['Поля по ГОСТ', 'Левое 30, правое 15, верхнее и нижнее 20 мм', async () => { await needDoc(); await PC.exec('layout.margins', { left: 85.04, right: 42.52, top: 56.69, bottom: 56.69 }); }],
    ]],
    ['Вставка', [
      ['Номера страниц', 'Внизу по центру', async () => { await needDoc(); await PC.exec('insert.pageNumber', { position: 'bottom', align: 'center' }); }],
      ['Оглавление', 'По заголовкам документа, в место курсора', async () => { await needDoc(); await PC.exec('references.toc', {}); }],
      ['Обновить оглавление', 'Номера страниц и пункты', async () => { await needDoc(); await PC.exec('references.updateToc', {}); }],
      ['Таблица 3×3', 'В место курсора', async () => { await needDoc(); await PC.exec('insert.table', { rows: 3, cols: 3 }); }],
      ['Разрыв страницы', 'Следующий текст — с новой страницы', async () => { await needDoc(); await PC.exec('text.pageBreak'); }],
    ]],
    ['Файл', [
      ['Сохранить на сервер', 'Ctrl+S', async () => { await Files.save(false); }],
      ['Сохранить как…', 'Под другим именем в «Моих файлах»', async () => { await Files.save(true); }],
      ['Скачать PDF', 'Как будет напечатано', async () => { await needDoc(); await PC.exec('file.exportPdf'); }],
      ['Новый документ', 'Пустой лист', async () => { await newDocument(); Files.forget(); }],
    ]],
    ['Попросить помощника', [
      ['Проверить по методичке', 'Найти отступы, интервалы и шрифты не по ГОСТ и исправить', '!Проверь оформление документа по ГОСТ (поля, шрифт, кегль, интервалы, отступы, выравнивание, заголовки) и исправь всё, что не так. Перечисли, что поправил.'],
      ['Проверить текст', 'Опечатки, ошибки, повторы', '?Проверь текст документа на опечатки, грамматические ошибки и повторы. Перечисли найденное с номерами абзацев.'],
      ['Кратко пересказать', 'О чём документ, главное', '?Кратко перескажи документ: о чём он, ключевые сроки, суммы и ответственные.'],
      ['Деловой стиль', 'Переписать выделенное официально', '!Перепиши выделенный текст официально-деловым стилем, сохранив смысл.'],
      ['Служебная записка', 'Новый документ по образцу', '!Составь служебную записку на тему: '],
      ['Приказ', 'Новый документ по образцу', '!Составь проект приказа о: '],
      ['Письмо', 'Деловое письмо', '!Составь деловое письмо: '],
      ['Перевести на английский', 'Выделенное или весь документ', '!Переведи выделенный текст на английский (если ничего не выделено — весь документ) и замени им исходный.'],
    ]],
  ];
  const Gallery = (() => {
    function show(on = true) {
      $('gallery').hidden = !on;
      if (on) renderTasks();
    }
    function renderTasks() {
      $('gTasks').innerHTML = TASKS.map(([group, items], gi) => `<section><h4>${esc(group)}</h4><div>${items.map(([n, d], i) => `<button class="st-task" data-g="${gi}" data-i="${i}"><b>${esc(n)}</b><small>${esc(d)}</small></button>`).join('')}</div></section>`).join('');
      $('gTasks').querySelectorAll('.st-task').forEach((b) => {
        const [, , run] = TASKS[+b.dataset.g][1][+b.dataset.i];
        b.onclick = async () => {
          if (typeof run === 'string') {
            show(false);
            setOpen(true);
            setMode(run.startsWith('?') ? 'advice' : 'act');
            const text = run.replace(/^[!?]/, '');
            input.value = text;
            if (/[.:]\s*$/.test(text) && text.endsWith(': ')) { autosize(); input.focus(); input.setSelectionRange(text.length, text.length); }
            else send();
            return;
          }
          b.disabled = true;
          try { await run(); show(false); toast('Готово: ' + b.querySelector('b').textContent + '. Ctrl+Z — отменить.'); }
          catch (e) { toast(e.message, true); }
          finally { b.disabled = false; }
        };
      });
    }
    function start() {
      $('galleryBtn').onclick = () => show(true);
      $('galleryClose').onclick = () => show(false);
      $('gallery').addEventListener('pointerdown', (e) => { if (e.target === $('gallery')) show(false); });
      $('gallery').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); show(false); } });
    }
    return { start, show };
  })();

  // ------------------------------------------------------------------ ИИ у выделения
  // Кнопка «ИИ» у выделенного текста (рядом с мини-панелью форматирования) и «ИИ-помощник…» в
  // контекстном меню редактора присылают событие aiword:ai; Ctrl+Alt+Пробел открывает то же меню у
  // курсора. Модель видит весь документ (большой — частями, см. api/context.php), а меняет только
  // выделенное. Результат не попадает в документ сам: его можно заменить, вставить ниже или скопировать.
  const AI_MENU = [
    ['Переработка', [['improve', 'Улучшить текст'], ['fix_grammar', 'Исправить ошибки'], ['rephrase', 'Переформулировать'], ['simplify', 'Упростить'], ['shorten', 'Сократить'], ['expand', 'Развернуть']]],
    ['Стиль', [['formalize', 'Официально-деловой'], ['academic', 'Научный'], ['casualize', 'Разговорный'], ['marketing', 'Рекламный']]],
    ['Перевод', [['translate_ru', 'На русский'], ['translate_en', 'На английский'], ['translate_be', 'На белорусский'], ['translate_de', 'На немецкий'], ['translate_fr', 'На французский'], ['translate_es', 'На испанский'], ['translate_zh', 'На китайский']]],
    ['Анализ', [['summarize', 'Краткое содержание'], ['tldr', 'Суть в двух словах'], ['explain', 'Объяснить'], ['key_points', 'Ключевые тезисы'], ['atomic_meaning', 'Главный смысл'], ['questions', 'Вопросы по тексту'], ['title', 'Варианты заголовка']]],
    ['Проверка', [['check_spelling', 'Орфография и пунктуация'], ['check_style', 'Стилистика'], ['check_logic', 'Логика'], ['check_cohesion', 'Связность'], ['check_facts', 'Что проверить']]],
    ['Структура', [['to_list', 'В список'], ['to_table', 'В таблицу'], ['steps', 'По шагам'], ['fix_format', 'Подзаголовки и абзацы']]],
    ['Дописать', [['continue', 'Продолжить текст'], ['counterargument', 'Контраргумент'], ['examples', 'Примеры']]],
  ];
  // Эти операции переписывают выделенное: главная кнопка результата — «Заменить».
  const AI_REWRITES = /^(improve|fix_grammar|rephrase|simplify|shorten|expand|formalize|academic|casualize|marketing|translate_|to_list|to_table|steps|fix_format|custom)/;
  const AI_LABEL = Object.fromEntries(AI_MENU.flatMap((g) => g[1]));

  // Markdown модели → простой HTML: абзацы, подзаголовки, списки, таблицы, полужирный и курсив.
  function mdToHtml(md) {
    const inline = (s) => esc(s)
      .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
      .replace(/(^|[\s(«])\*([^*\s][^*\n]*?)\*(?=[\s.,;:!?)»]|$)/g, '$1<i>$2</i>')
      .replace(/`([^`\n]+)`/g, '$1');
    const out = [];
    let list = null;
    let rows = null;
    const close = () => {
      if (list) { out.push(`<${list.tag}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`); list = null; }
      if (rows) {
        const [head, ...body] = rows;
        const cells = (r, t) => r.map((c) => `<${t}>${inline(c)}</${t}>`).join('');
        out.push(`<table border="1" style="border-collapse:collapse"><thead><tr>${cells(head, 'th')}</tr></thead><tbody>${body.map((r) => `<tr>${cells(r, 'td')}</tr>`).join('')}</tbody></table>`);
        rows = null;
      }
    };
    for (const raw of String(md).replace(/\r/g, '').split('\n')) {
      const line = raw.trimEnd();
      let m;
      if (/^\s*\|.*\|\s*$/.test(line)) {
        if (list) close();
        if (/^\s*\|?[\s:|-]+\|?\s*$/.test(line) && line.includes('-')) continue; // строка-разделитель
        rows = rows || [];
        rows.push(line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
      } else if ((m = line.match(/^\s*[-*•–]\s+(.*)$/))) {
        if (rows || (list && list.tag !== 'ul')) close();
        list = list || { tag: 'ul', items: [] };
        list.items.push(m[1]);
      } else if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) {
        if (rows || (list && list.tag !== 'ol')) close();
        list = list || { tag: 'ol', items: [] };
        list.items.push(m[1]);
      } else if ((m = line.match(/^(#{1,6})\s+(.*)$/))) {
        close();
        const level = Math.min(4, Math.max(2, m[1].length));
        out.push(`<h${level}>${inline(m[2].replace(/#+\s*$/, ''))}</h${level}>`);
      } else if (!line.trim()) {
        close();
      } else {
        close();
        out.push(`<p>${inline(line.trim())}</p>`);
      }
    }
    close();
    return out.join('');
  }
  const mdPlain = (md) => String(md).replace(/\*\*([^*\n]+)\*\*/g, '$1').replace(/^#{1,6}\s+/gm, '').trim();
  const mdStructured = (md) => /^\s*([-*•–]\s|\d+[.)]\s|#{1,6}\s|\|)/m.test(md);

  const ai = { pop: null, sel: null, op: null, custom: '', result: '', abort: null };
  const posKey = (p) => [...(p.path || []), p.off || 0];
  const posLess = (a, b) => {
    const x = posKey(a); const y = posKey(b);
    for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] < y[i];
    return x.length < y.length;
  };
  const selEnd = (s) => (posLess(s.anchor, s.focus) ? s.focus : s.anchor);

  function aiClose() {
    if (ai.abort) ai.abort.abort();
    ai.abort = null;
    ai.pop?.remove();
    ai.pop = null;
  }
  function aiPlace(x, y) {
    const pop = ai.pop;
    const w = pop.offsetWidth; const h = pop.offsetHeight;
    const left = Math.max(8, Math.min(x, window.innerWidth - w - 8));
    const top = y + h + 8 <= window.innerHeight ? y : Math.max(8, Math.min(y - h - 12, window.innerHeight - h - 8));
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
  }
  async function aiOpen(x, y) {
    aiClose();
    if (!PC.ready()) return;
    let sel;
    try { sel = await PC.exec('document.selection'); } catch { toast('Сначала откройте или создайте документ.', true); return; }
    ai.sel = sel;
    const text = (sel.text || '').trim();
    const words = text ? text.split(/\s+/).length : 0;
    const pop = document.createElement('div');
    pop.className = 'st-ai-pop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'ИИ-помощник');
    pop.innerHTML = `
      <div class="st-ai-head">
        <span class="st-ai-mark">${ICON.spark}</span>
        <input class="st-ai-input" type="text" placeholder="${text ? 'Что сделать с выделенным?' : 'Что сделать с документом?'}" aria-label="Свой запрос или поиск по меню" autocomplete="off">
        <button class="st-ai-x" title="Закрыть (Esc)" aria-label="Закрыть">${ICON.x}</button>
      </div>
      <div class="st-ai-scope">${text ? `Выделено: <b>${esc(text.length > 70 ? text.slice(0, 70) + '…' : text)}</b> · ${words} ${plural(words, 'слово', 'слова', 'слов')}` : 'Ничего не выделено — работаю с документом целиком'}</div>
      <div class="st-ai-body"></div>
      <div class="st-ai-foot">Enter — свой запрос · Esc — закрыть · Ctrl+Alt+Пробел — открыть у курсора</div>`;
    root.appendChild(pop);
    ai.pop = pop;
    const input = pop.querySelector('.st-ai-input');
    pop.querySelector('.st-ai-x').onclick = aiClose;
    input.addEventListener('input', () => aiMenu(input.value));
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); aiClose(); }
      if (e.key === 'Enter' && input.value.trim()) { e.preventDefault(); aiRun('custom', input.value.trim()); }
      if (e.key === 'ArrowDown') { e.preventDefault(); pop.querySelector('.st-ai-item')?.focus(); }
    });
    pop.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); aiClose(); }
      const items = [...pop.querySelectorAll('.st-ai-item')];
      const i = items.indexOf(document.activeElement);
      if (i >= 0 && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault(); e.stopPropagation();
        (items[i + (e.key === 'ArrowDown' ? 1 : -1)] || (e.key === 'ArrowUp' ? input : items[i])).focus();
      }
    });
    aiMenu('');
    ai.anchor = [x, y];
    aiPlace(x, y);
    input.focus();
  }
  function plural(n, one, few, many) {
    const d = n % 10; const h = n % 100;
    return d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
  }
  function aiMenu(query) {
    const body = ai.pop?.querySelector('.st-ai-body');
    if (!body) return;
    const q = query.trim().toLowerCase();
    const groups = AI_MENU.map(([g, items]) => [g, items.filter(([, label]) => !q || label.toLowerCase().includes(q) || g.toLowerCase().includes(q))]).filter((g) => g[1].length);
    body.innerHTML = groups.length
      ? groups.map(([g, items]) => `<div class="st-ai-group"><div class="st-ai-gt">${esc(g)}</div><div class="st-ai-items">${items.map(([id, label]) => `<button class="st-ai-item" data-op="${id}">${esc(label)}</button>`).join('')}</div></div>`).join('')
      : `<button class="st-ai-item st-ai-custom" data-op="custom">${ICON.send}<span>Выполнить: «${esc(query.trim())}»</span></button>`;
    body.querySelectorAll('.st-ai-item').forEach((b) => {
      b.onclick = () => (b.dataset.op === 'custom' ? aiRun('custom', query.trim()) : aiRun(b.dataset.op, ''));
    });
    if (ai.anchor) aiPlace(...ai.anchor);
  }
  async function aiRun(op, custom) {
    if (!ai.pop) return;
    ai.op = op; ai.custom = custom;
    const body = ai.pop.querySelector('.st-ai-body');
    const title = op === 'custom' ? custom : (AI_LABEL[op] || op);
    body.innerHTML = `<div class="st-ai-res"><div class="st-ai-rt">${esc(title)}</div><div class="st-ai-wait"><div class="st-typing"><i></i><i></i><i></i></div><span>Думаю над текстом…</span><button class="st-mini" data-a="stop">Отменить</button></div></div>`;
    ai.pop.querySelector('.st-ai-foot').hidden = true;
    body.querySelector('[data-a="stop"]').onclick = () => { ai.abort?.abort(); aiMenu(ai.pop.querySelector('.st-ai-input').value); ai.pop.querySelector('.st-ai-foot').hidden = false; };
    aiPlace(...ai.anchor);
    let doc = '';
    try { doc = (await PC.exec('document.text')).text || ''; } catch { /* без контекста */ }
    ai.abort = new AbortController();
    const payload = { mode: 'text', op: op === 'custom' ? '' : op, custom: op === 'custom' ? custom : '', selection: ai.sel?.text || '', document: doc };
    let j;
    try {
      const r = await fetch(CFG.api, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: ai.abort.signal });
      j = await readAnswer(r);
    } catch (e) {
      if (e.name === 'AbortError') return;
      j = { ok: false, error: e.message };
    }
    ai.abort = null;
    if (!ai.pop) return;
    if (!j || !j.ok) {
      body.innerHTML = `<div class="st-ai-res"><div class="st-ai-rt">${esc(title)}</div><p class="st-ai-err">${esc((j && j.error) || 'Модель не ответила.')}</p><div class="st-ai-acts"><button class="st-mini" data-a="back">Назад</button><button class="st-mini" data-a="again">Ещё раз</button></div></div>`;
    } else {
      ai.result = String(j.message?.content || '').trim();
      const rewrite = AI_REWRITES.test(op) && !!(ai.sel?.text || '').trim();
      const ctxNote = j.context === 'windowed' ? 'документ большой: учтены начало, оглавление и текст вокруг' : 'учтён весь документ';
      body.innerHTML = `<div class="st-ai-res">
        <div class="st-ai-rt">${esc(title)}<small>${esc(ctxNote)}</small></div>
        <div class="st-ai-out">${mdToHtml(ai.result) || '<p>(пустой ответ)</p>'}</div>
        <div class="st-ai-acts">
          ${rewrite ? '<button class="st-mini primary" data-a="replace">Заменить выделенное</button>' : ''}
          <button class="st-mini ${rewrite ? '' : 'primary'}" data-a="below">${ai.sel?.text ? 'Вставить ниже' : 'Вставить у курсора'}</button>
          <button class="st-mini" data-a="copy">Копировать</button>
          <button class="st-mini" data-a="again" title="Другой вариант">Ещё вариант</button>
          <button class="st-mini" data-a="back">Назад</button>
        </div></div>`;
    }
    body.querySelectorAll('[data-a]').forEach((b) => { b.onclick = () => aiAction(b.dataset.a); });
    aiPlace(...ai.anchor);
    body.querySelector('.primary, [data-a="again"]')?.focus();
  }
  async function aiPaste(md) {
    const html = mdToHtml(md);
    // Обычный текст принимает оформление места вставки (как «Сохранить только текст» + выделения);
    // списки, таблицы и подзаголовки вставляются со своей разметкой.
    await PC.exec(mdStructured(md) ? 'edit.paste' : 'edit.pasteMerge', { html, text: mdPlain(md) });
  }
  async function aiAction(a) {
    if (a === 'back') { aiMenu(ai.pop.querySelector('.st-ai-input').value); ai.pop.querySelector('.st-ai-foot').hidden = false; return; }
    if (a === 'again') { aiRun(ai.op, ai.custom); return; }
    if (a === 'copy') {
      const text = mdPlain(ai.result);
      try { await navigator.clipboard.writeText(text); } catch {
        const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select();
        try { document.execCommand('copy'); } catch { /* нет доступа к буферу */ }
        t.remove();
      }
      toast('Скопировано');
      return;
    }
    const sel = ai.sel;
    try {
      if (a === 'replace') {
        await PC.exec('select.range', { anchor: sel.anchor, focus: sel.focus });
        await aiPaste(ai.result);
      } else if (a === 'below') {
        if ((sel.text || '').trim()) {
          // Новый абзац после абзаца, где кончается выделение.
          const end = selEnd(sel);
          await PC.exec('select.range', { anchor: end, focus: end });
          const before = await PC.exec('document.selection');
          await PC.exec('caret.paraDown');
          const after = await PC.exec('document.selection');
          if (JSON.stringify(after.focus.path) !== JSON.stringify(before.focus.path)) await PC.exec('caret.left');
          else await PC.exec('caret.end');
          await PC.exec('text.newParagraph');
        }
        await aiPaste(ai.result);
      }
      aiClose();
      toast('Готово. Отменить — Ctrl+Z');
    } catch (e) {
      toast('Не получилось вставить: ' + e.message, true);
    }
  }
  window.addEventListener('aiword:ai', (e) => {
    const c = document.getElementById('wordcraft_canvas');
    const r = c ? c.getBoundingClientRect() : { left: 0, top: 0 };
    const d = e.detail || {};
    aiOpen(r.left + (Number(d.x) || 0), r.top + (Number(d.y) || 0));
  });
  window.addEventListener('keydown', async (e) => {
    if (e.code === 'Space' && e.altKey && (e.ctrlKey || e.metaKey) && !e.shiftKey) {
      e.preventDefault();
      e.stopImmediatePropagation();
      let x = 120; let y = 120;
      try {
        const st = await PC.call('ui.inspect');
        const c = document.getElementById('wordcraft_canvas');
        const r = c ? c.getBoundingClientRect() : { left: 0, top: 0 };
        if (st.caret) { x = r.left + st.caret.x; y = r.top + st.caret.y + (st.caret.h || 16) + 6; }
      } catch { /* у левого верхнего угла */ }
      aiOpen(x, y);
    }
  }, true);
  document.addEventListener('pointerdown', (e) => { if (ai.pop && !ai.pop.contains(e.target) && !ai.abort) aiClose(); }, true);

  // ------------------------------------------------------------------ тема
  // Тема редактора: фирменная (по умолчанию), светлая (как Word), тёмная или как в системе. Панель — в тон.
  const THEMES = [['brand', 'Фирменная'], ['light', 'Светлая'], ['dark', 'Тёмная'], ['system', 'Как в системе']];
  const systemDark = () => !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  function applyPanelTheme(themeId) {
    root.dataset.theme = themeId === 'brand' ? 'brand' : (themeId === 'dark' || (themeId === 'system' && systemDark()) ? 'dark' : 'light');
    document.documentElement.classList.toggle('studio-brand', themeId === 'brand');
    renderThemeMenu(themeId);
  }
  const syncBackdrop = () => {};
  function renderThemeMenu(current) {
    const menu = $('themeMenu');
    if (!menu) return;
    menu.innerHTML = THEMES.map((t) => `<button role="menuitemradio" aria-checked="${t[0] === current}" data-theme-id="${t[0]}">${esc(t[1])}</button>`).join('');
    menu.querySelectorAll('button').forEach((b) => { b.onclick = () => { toggleThemeMenu(false); setTheme(b.dataset.themeId); }; });
  }
  function toggleThemeMenu(open) {
    const menu = $('themeMenu');
    if (!menu) return;
    const show = open == null ? menu.hidden : open;
    menu.hidden = !show;
    $('theme').setAttribute('aria-expanded', String(show));
  }
  async function setTheme(themeId) {
    applyPanelTheme(themeId);
    store.set('theme', themeId);
    // Фирменная: панель и рамка страницы в цветах Dewiar, сам редактор — тёмный.
    if (PC.ready()) await PC.exec('ui.theme', { value: themeId === 'brand' ? 'dark' : themeId }).catch(() => {});
  }
  // Тема, которая сейчас в редакторе, как бы её ни выбрали (Файл › Параметры, список в панели).
  async function watchTheme() {
    for (;;) {
      if (!document.hidden && PC.ready()) {
        try {
          const ui = await PC.call('ui.inspect');
          const id = ui && ui.ui && ui.ui.theme;
          if (typeof id === 'string') { const t = id.toLowerCase(); applyPanelTheme(t === 'dark' && store.get('theme', 'brand') === 'brand' ? 'brand' : t); }
          // Заголовок вкладки браузера — имя документа (окно браузера редактор сам не переименует).
          if (ui && typeof ui.title === 'string') document.title = ui.title ? `${ui.title}${ui.dirty ? ' •' : ''} — AI Текст` : 'AI Текст';
        } catch { /* не важно */ }
      }
      await sleep(2000);
    }
  }

  // ------------------------------------------------------------------ версия программы
  // Номер сборки — рядом с названием. Зелёная точка — открыта последняя сборка с сервера; если там уже новее,
  // номер превращается в кнопку «обновить».
  const Version = (() => {
    const mine = Number(document.documentElement.dataset.build) || 0;
    let date = '';
    let newest = mine;
    let asked = 0;
    const b = $('ver');
    function paint() {
      if (!mine) return;
      const old = newest > mine;
      b.hidden = false;
      b.classList.toggle('old', old);
      b.querySelector('span').textContent = old ? `${mine} → ${newest} обновить` : String(mine);
      b.title = old ? `Открыта сборка ${mine}, на сервере уже ${newest}. Нажмите, чтобы обновить страницу.` : `Сборка ${mine}${date ? ' от ' + date : ''}. Это последняя сборка на сервере.`;
      b.setAttribute('aria-label', b.title);
      $('fab').title = `AI Текст, сборка ${mine}. Открыть помощника`;
    }
    async function check() {
      if (Date.now() - asked < 60000) return;
      asked = Date.now();
      try {
        const r = await fetch(fromRoot('index.php'), { cache: 'no-store', credentials: 'same-origin' });
        const m = r.ok && /data-build="(\d+)"/.exec(await r.text());
        if (m) { newest = Math.max(mine, Number(m[1])); paint(); }
      } catch { /* нет связи: проверим в другой раз */ }
    }
    b.onclick = () => {
      if (newest > mine) location.reload();
      else { asked = 0; check().then(() => { if (newest <= mine) toast(b.title); }); }
    };
    paint();
    fetch('studio/version.json', { cache: 'no-store' }).then((v) => (v.ok ? v.json() : null)).then((v) => { if (v && v.date) { date = String(v.date).split('-').reverse().join('.'); paint(); } }).catch(() => {});
    setTimeout(check, 4000);
    setInterval(check, 600000);
    window.addEventListener('focus', check);
    return { mine };
  })();

  async function status() {
    try {
      const r = await fetch(CFG.api, { credentials: 'same-origin' });
      const j = await r.json();
      if (j.ok) {
        if (Number(j.ctx) > 0) CTX = Number(j.ctx);
        if (j.source) $('sub').title = 'Откуда взята модель: ' + j.source;
        $('sub').textContent = 'Модель: ' + j.model;
      }
      else $('sub').textContent = j.login ? 'Нужно войти в систему' : (j.error || 'Нет связи с помощником');
    } catch {
      $('sub').textContent = 'Нет связи с сервером помощника';
    }
  }

  function autosize() { input.style.height = 'auto'; input.style.height = Math.min(160, input.scrollHeight) + 'px'; }

  function mount() {
    document.body.appendChild(root);
    root.querySelectorAll('.st-seg button').forEach((b) => { b.onclick = () => setMode(b.dataset.mode); });
    $('eye').onclick = () => setEye(!attachScreen);
    initAgentMenu();
    $('hide').onclick = () => setOpen(false);
    $('fab').onclick = () => { setOpen(true); setBadge(false); };
    $('send').onclick = () => send();
    $('barBtn').onclick = () => setBar(!root.classList.contains('bar-open'));
    $('barSend').onclick = () => (busy ? send() : sendFromBar());
    $('barMode').onclick = () => setMode(mode === 'act' ? 'advice' : 'act');
    barInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); sendFromBar(); }
      if (e.key === 'Escape') { e.preventDefault(); setBar(false); }
    });
    $('clear').onclick = () => { if (!busy) { convo = []; showEmpty(); } };
    // Луна/солнце — между светлой и тёмной неоморфными; из фирменной — в светлую.
    $('theme').onclick = (e) => { e.stopPropagation(); toggleThemeMenu(); };
    document.addEventListener('pointerdown', (e) => { if (!e.target.closest || !e.target.closest('.st-theme-wrap')) toggleThemeMenu(false); }, true);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleThemeMenu(false); });
    input.addEventListener('input', autosize);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
    });
    setMode(mode);
    setEye(attachScreen);
    applyPanelTheme('brand');
    showEmpty();
    status();
  }

  async function boot() {
    mount();
    // Ждём, пока WebAssembly загрузится и поставит window.aiword.
    while (!PC.ready()) await sleep(200);
    Files.start();
    // Шрифты — до того, как пользователь откроет документ (потом перевёрстка тоже сработает).
    const fonts = Fonts.start();
    await sleep(300);
    root.classList.add('ready');
    if (store.get('open', CFG.openOnStart)) setOpen(true);
    commands().catch(() => {});
    setTheme(store.get('theme', 'brand'));
    watchTheme();
    Gallery.start();
    fonts.then((f) => { if (f.length) console.info('AI Текст: шрифты', f.join(', ')); });
  }

  // >>> paste-kit 1 >>> (общий для всех программ, кроме AI Фото, где свой: /studio/web/studio.js)
  // Снимок экрана или скопированная картинка: Ctrl+V вставляет её в документ, даже если курсор стоит в поле помощника.
  (() => {
    const drop = (file, x, y) => {
      const c = document.getElementById('wordcraft_canvas');
      if (!c) throw new Error('редактор ещё не загрузился');
      const dt = new DataTransfer();
      dt.items.add(file);
      const r = c.getBoundingClientRect();
      const o = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + r.width * x, clientY: r.top + r.height * y };
      for (const t of ['dragenter', 'dragover', 'drop']) c.dispatchEvent(new DragEvent(t, o));
    };
    const NAME = 'Снимок экрана.png';
    const put = (data) => PC.exec('insert.picture', { data });
    const DONE = '';
    async function png(file) {
      if (file.type === 'image/png') return new File([file], NAME, { type: 'image/png' });
      const bmp = await createImageBitmap(file);
      const c = document.createElement('canvas');
      c.width = bmp.width; c.height = bmp.height;
      c.getContext('2d').drawImage(bmp, 0, 0);
      const b = await new Promise((done) => c.toBlob(done, 'image/png'));
      if (!b) throw new Error('картинку не удалось прочитать');
      return new File([b], NAME, { type: 'image/png' });
    }
    const b64 = (file) => new Promise((done, fail) => {
      const r = new FileReader();
      r.onload = () => done(String(r.result).split(',')[1] || '');
      r.onerror = () => fail(new Error('картинку не удалось прочитать'));
      r.readAsDataURL(file);
    });
    async function insert(file) {
      try {
        const f = await png(file);
        const data = await b64(f);
        try { await put(data, f); } catch (e) {
          // Документа ещё нет: создаём чистый и вставляем в него.
          if (!/no (open |active )?(document|drawing|workbook|presentation)|документ|disabled|not available|unavailable/i.test(String((e && e.message) || e))) throw e;
          await PC.exec('file.new', {});
          await sleep(400);
          await put(data, f);
        }
        await PC.exec('ui.backstage', { value: false }).catch(() => {}); // первый экран закрывает документ
        if (DONE) toast(DONE);
        backToEditor();
      } catch (e) { toast('Не удалось вставить картинку: ' + ((e && e.message) || e), true); }
    }
    // Редактор узнаёт о Ctrl+V, только если в буфере не картинка: иначе он искал бы её в своём пустом буфере и ругался.
    let held = null;
    let swallow = false;
    let timer = 0;
    const flush = () => {
      clearTimeout(timer);
      const h = held;
      held = null;
      if (h) h.target.dispatchEvent(new KeyboardEvent('keydown', h.init));
    };
    window.addEventListener('keydown', (e) => {
      if (!e.isTrusted || e.code !== 'KeyV' || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || !PC.ready() || root.contains(e.target)) return;
      e.stopImmediatePropagation();
      held = { target: e.target, init: { key: e.key, code: e.code, keyCode: e.keyCode, which: e.which, ctrlKey: e.ctrlKey, metaKey: e.metaKey, repeat: e.repeat, bubbles: true, cancelable: true, composed: true } };
      swallow = false;
      clearTimeout(timer);
      timer = setTimeout(flush, 150);
    }, true);
    window.addEventListener('keyup', (e) => {
      if (e.code !== 'KeyV' || !swallow) return;
      swallow = false;
      e.stopImmediatePropagation();
    }, true);
    window.addEventListener('paste', (e) => {
      const cd = e.clipboardData;
      if (!cd || !PC.ready() || (e.target.closest && e.target.closest('.st-fb, .st-ask, .st-files'))) { flush(); return; }
      // Скопировано вместе с текстом (из Word, Excel, с сайта) — вставляет сам редактор.
      const item = [...cd.types].includes('text/plain') ? null : [...cd.items].find((i) => i.kind === 'file' && i.type.startsWith('image/'));
      const file = item && item.getAsFile();
      if (!file) { flush(); return; }
      clearTimeout(timer);
      swallow = !!held;
      held = null;
      e.preventDefault();
      e.stopImmediatePropagation();
      insert(file);
    }, true);
  })();
  // <<< paste-kit 1 <<<

  // >>> feedback-kit 2 >>> (общий для всех программ: правится в ai-word/studio/build/feedback-kit, ставится apply.py)
  // ------------------------------------------------------------------ жук и лампочка: сообщения разработчику
  // «Жук» — сообщить об ошибке (со снимком экрана), «лампочка» — предложить идею. Сообщения уходят в
  // api/feedback.php и видны разработчику на его странице; ответы приходят в «Мои обращения».
  // Выключить: feedback: false в studio/config.js. Убрать кнопки поверх редактора: feedbackDock: false.
  const FB_APP = { id: 'ai-word', name: 'AI Текст' };
  const FB_URL = CFG.feedback === false || CFG.feedback === '' ? '' : fromRoot(CFG.feedback || 'api/feedback.php');
  const FB_ICON = {
    bug: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="7" width="8" height="12" rx="4"/><path d="M9.5 7a2.5 2.5 0 0 1 5 0M12 11v8M8 11H4.5M8 15H4M8.6 17.8 5.5 20M16 11h3.5M16 15h4M15.4 17.8l3.1 2.2M9 5 7.5 3.5M15 5l1.5-1.5"/></svg>',
    idea: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/></svg>',
  };
  const fbErrors = []; // последние ошибки страницы — прикладываются к сообщению об ошибке
  const fbNoteError = (text) => { if (text) { fbErrors.push(new Date().toISOString().slice(11, 19) + ' ' + String(text).slice(0, 400)); if (fbErrors.length > 12) fbErrors.shift(); } };
  window.addEventListener('error', (e) => fbNoteError((e.message || 'ошибка') + (e.filename ? ' @ ' + String(e.filename).split('/').pop() + ':' + e.lineno : '')));
  window.addEventListener('unhandledrejection', (e) => fbNoteError('promise: ' + ((e.reason && (e.reason.message || e.reason)) || '')));
  // Падение редактора (panic) видно только в консоли: холст просто замирает. Говорим об этом человеку.
  const fbConsoleError = console.error.bind(console);
  console.error = (...a) => {
    fbConsoleError(...a);
    try {
      const t = a.map((x) => (x && x.message) || String(x)).join(' ');
      if (/panicked at|RuntimeError: unreachable/.test(t)) { fbNoteError('редактор упал: ' + t.slice(0, 600)); fbCrashed(); }
    } catch { /* журнал не должен мешать работе */ }
  };
  let fbUnread = 0;

  // Запрос к серверу сообщений. Ошибка несёт причину: login — кончился вход, big — сервер не принял такой размер,
  // hard — повторять бесполезно (сервер понял запрос и отказал).
  async function fbFetch(body) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 45000);
    const fail = (text, extra) => Object.assign(new Error(text), extra);
    let r;
    try {
      r = await fetch(FB_URL + (body ? '' : '?action=mine'), body
        ? { method: 'POST', credentials: 'same-origin', signal: stop.signal, headers: { 'Content-Type': 'application/json', 'X-Studio': '1' }, body: JSON.stringify(body) }
        : { credentials: 'same-origin', cache: 'no-store', signal: stop.signal });
    } catch { throw fail(navigator.onLine === false ? 'нет сети' : 'сервер не ответил', { net: true }); } finally { clearTimeout(timer); }
    const j = await r.json().catch(() => null);
    if (j && j.ok) return j;
    if (r.status === 401 || (r.redirected && /login/i.test(r.url))) throw fail('закончился вход в систему', { login: true });
    if (r.status === 413) throw fail('сообщение велико для сервера (413)', { big: true });
    throw fail((j && j.error) || 'сервер ответил ' + r.status, { hard: r.status === 400, big: !j && r.status === 400 });
  }

  // ---- неотправленные сообщения. Лежат в браузере и уходят сами, как только сервер снова их принимает; ящик общий
  // для всех наших программ (один сайт), поэтому сообщение дойдёт, даже если открыть потом другую программу.
  const FB_BOX = 'ai.feedback.outbox';
  let fbMemory = null;                                 // хранилище браузера недоступно или переполнено
  const fbBox = () => { if (fbMemory) return fbMemory; try { const a = JSON.parse(localStorage.getItem(FB_BOX) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
  function fbBoxSave(list) {
    fbMemory = null;
    for (const cut of [0, 1]) {
      try { localStorage.setItem(FB_BOX, JSON.stringify(cut ? list.map((x) => ({ ...x, body: { ...x.body, shot: '' } })) : list)); return; } catch { /* мало места — ещё раз без снимков */ }
    }
    fbMemory = list;
  }
  const fbDraft = (kind, text) => {
    const key = 'ai.feedback.draft.' + FB_APP.id + '.' + kind;
    try { if (text === undefined) return localStorage.getItem(key) || ''; if (text) localStorage.setItem(key, text); else localStorage.removeItem(key); } catch { /* без черновика */ }
    return '';
  };
  let fbMe = '';

  /** Уменьшает снимок так, чтобы всё сообщение прошло через обычный предел веб-сервера в 1 МБ. */
  async function fbFit(b64, limit) {
    let out = b64;
    for (const [side, q] of [[1600, 0.62], [1280, 0.55], [1000, 0.45], [760, 0.4]]) {
      if (!out || out.length <= limit) break;
      out = await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          const k = Math.min(1, side / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL('image/jpeg', q).split(',')[1] || '');
        };
        img.onerror = () => resolve('');
        img.src = 'data:image/jpeg;base64,' + b64;
      });
    }
    return out && out.length <= limit ? out : '';
  }

  /** Отправляет сообщение; если мешает размер — ещё раз с маленьким снимком и без него. */
  async function fbDeliver(body) {
    try { return await fbFetch(body); } catch (e) {
      if (!e.big && !(e.net && body.shot)) throw e;
      if (body.shot) {
        try { return await fbFetch({ ...body, shot: await fbFit(body.shot, 120000) }); } catch (e2) { if (!e2.big && !e2.net) throw e2; }
      }
      return fbFetch({ ...body, shot: '', chat: [], trace: [], meta: { ...body.meta, cut: 'снимок и разговор не прошли: ' + e.message } });
    }
  }

  let fbFlushing = false;
  async function fbFlush(loud) {
    if (fbFlushing || !FB_URL) return;
    const wait = fbBox();
    if (!wait.length) return;
    fbFlushing = true;
    let sent = 0;
    try {
      for (const it of wait) {
        if (it.me && fbMe && it.me !== fbMe) continue;   // писал другой человек за этим же компьютером
        try {
          await fbDeliver({ ...it.body, meta: { ...it.body.meta, delayed: `написано ${it.at}, не уходило: ${it.why} (попыток: ${it.tries})` } });
          sent += 1;
          fbBoxSave(fbBox().filter((x) => x.body.cid !== it.body.cid));
        } catch (e) {
          fbBoxSave(fbBox().map((x) => (x.body.cid === it.body.cid ? { ...x, tries: x.tries + 1, why: e.message } : x)).filter((x) => !(e.hard && x.body.cid === it.body.cid && x.tries > 5)));
          if (loud) toast('Пока не отправляется: ' + e.message, true);
          break;
        }
      }
    } finally { fbFlushing = false; }
    if (sent) toast(sent === 1 ? 'Сохранённое сообщение отправлено' : 'Сохранённые сообщения отправлены: ' + sent);
  }

  let fbCrashShown = false;
  function fbCrashed() {
    if (fbCrashShown || !FB_URL) return;
    fbCrashShown = true;
    root.classList.add('st-fb-late');
    const bar = document.createElement('div');
    bar.className = 'st-fb-crash';
    bar.setAttribute('role', 'alert');
    bar.innerHTML = '<span><b>Редактор остановился из-за внутренней ошибки.</b> Расскажите, что вы делали перед этим, — так мы её исправим.</span><button data-c="bug" class="st-fb-primary">Сообщить</button><button data-c="again">Перезагрузить</button><button data-c="hide" aria-label="Скрыть">×</button>';
    bar.onclick = (e) => {
      const c = e.target.closest('[data-c]');
      if (!c) return;
      if (c.dataset.c === 'bug') fbOpen('bug');
      else if (c.dataset.c === 'again') location.reload();
      else bar.remove();
    };
    root.appendChild(bar);
  }

  /** Разговор с помощником, как его видел человек, — последние реплики и шаги. */
  const fbChat = () => [...root.querySelectorAll('.st-msg, .st-act')].slice(-24).map((e) => ({
    who: e.classList.contains('user') ? 'человек' : e.classList.contains('st-act') ? (e.classList.contains('fail') ? 'шаг (ошибка)' : 'шаг') : e.classList.contains('err') ? 'ошибка' : 'помощник',
    text: e.textContent.trim().slice(0, 900),
  })).filter((x) => x.text);

  /** Снимок окна редактора покрупнее, чем для модели: на нём должны читаться подписи. */
  async function fbShot() {
    const keep = CFG.screenshotMax;
    CFG.screenshotMax = 1920;
    // Окно целиком средствами редактора (там, где помощнику обычно показывают не окно, а кадр или холст).
    const whole = async () => {
      try {
        const r = await withTimeout(PC.call('ui.screenshot', {}), 9000, 'снимок');
        const b64 = r && (r.png || r.pngBase64 || r.png_base64 || r.base64 || r.data);
        return typeof b64 === 'string' && b64.length > 100 ? await downscale('data:image/png;base64,' + b64) : null;
      } catch { return null; }
    };
    const usual = async () => { try { return await screenshot(); } catch { return null; } };
    try {
      const first = FB_APP.id === 'ai-aftereffects' ? whole : usual;
      return (await first()) || (await (first === whole ? usual : whole)());
    } finally { CFG.screenshotMax = keep; }
  }

  function fbMeta() {
    const sub = root.querySelector('[data-ref="sub"]');
    const lastErr = [...root.querySelectorAll('.st-msg.err')].pop();
    return {
      url: location.pathname + location.search,
      browser: navigator.userAgent,
      window: window.innerWidth + '×' + window.innerHeight + ' @' + (window.devicePixelRatio || 1),
      language: navigator.language || '',
      theme: root.dataset.theme || '',
      panel: root.classList.contains('open') ? 'открыта' : 'свёрнута',
      assistant: sub ? sub.textContent : '',
      assistantError: lastErr ? lastErr.textContent.slice(0, 400) : '',
      pageErrors: fbErrors.slice(),
    };
  }

  function fbDialog(html, label) {
    root.querySelector('.st-fb')?.remove();
    const box = document.createElement('div');
    box.className = 'st-fb';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', label);
    box.innerHTML = `<div class="st-fb-box">${html}</div>`;
    const close = () => box.remove();
    // Щелчок мимо окна закрывает его, только если терять нечего.
    box.addEventListener('mousedown', (e) => { const t = box.querySelector('textarea'); if (e.target === box && !(t && t.value.trim())) close(); });
    box.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') close(); });
    box.addEventListener('keyup', (e) => e.stopPropagation());
    box.addEventListener('keypress', (e) => e.stopPropagation());
    for (const ev of ['paste', 'copy', 'cut', 'wheel']) box.addEventListener(ev, (e) => e.stopPropagation());
    root.appendChild(box);
    return { box, close };
  }

  function fbOpen(kind) {
    if (!FB_URL) return;
    const bug = kind === 'bug';
    const { box, close } = fbDialog(`
      <div class="st-fb-head"><span class="st-fb-ico ${kind}">${FB_ICON[kind]}</span><b>${bug ? 'Сообщить об ошибке' : 'Предложить идею'}</b><button class="st-fb-x" data-fb="close" aria-label="Закрыть">×</button></div>
      <textarea data-fb="text" rows="5" maxlength="6000" placeholder="${bug ? 'Что вы делали и что пошло не так? Чем подробнее, тем быстрее исправим.' : 'Чего не хватает или что сделать удобнее?'}"></textarea>
      <label class="st-fb-check"><input type="checkbox" data-fb="withShot" ${bug ? 'checked' : ''}> Приложить снимок экрана</label>
      <div class="st-fb-shot" data-fb="shot"><span>Делаю снимок…</span></div>
      <label class="st-fb-check" data-fb="chatRow" hidden><input type="checkbox" data-fb="withChat" ${bug ? 'checked' : ''}> Приложить разговор с помощником (последние сообщения)</label>
      <p class="st-fb-hint">Сообщение${bug ? ', снимок и сведения о браузере' : ''} получит разработчик ${esc(FB_APP.name)}. Если на экране или в разговоре есть то, что нельзя показывать посторонним, снимите галочки.</p>
      <p class="st-fb-err" data-fb="err" hidden></p>
      <div class="st-fb-actions"><button data-fb="mine" class="st-fb-link">Мои обращения</button><span></span><button data-fb="close">Отмена</button><button data-fb="send" class="st-fb-primary">Отправить</button></div>`,
    bug ? 'Сообщить об ошибке' : 'Предложить идею');
    const q = (name) => box.querySelector(`[data-fb="${name}"]`);
    let shot = null;
    const showShot = () => {
      const on = q('withShot').checked;
      q('shot').hidden = !on;
      if (on) q('shot').innerHTML = shot ? `<img alt="Снимок экрана" src="data:image/jpeg;base64,${shot}">` : (shot === false ? '<span>Снимок сделать не удалось — опишите словами, что на экране.</span>' : '<span>Делаю снимок…</span>');
    };
    showShot();
    // Снимок не должен задерживать отправку: редактор мог и зависнуть.
    withTimeout(fbShot(), 12000, 'снимок').catch(() => null).then((s) => (s ? fbFit(s, 560000) : null)).then((s) => { shot = s || false; if (box.isConnected) showShot(); });
    const chat = fbChat();
    q('chatRow').hidden = !chat.length;
    q('text').value = fbDraft(kind);
    q('text').oninput = () => fbDraft(kind, q('text').value.trim());
    q('withShot').onchange = showShot;
    box.querySelectorAll('[data-fb="close"]').forEach((b) => { b.onclick = close; });
    q('mine').onclick = () => { close(); fbMine(); };
    q('send').onclick = async () => {
      const text = q('text').value.trim();
      if (text.length < 3) { q('text').focus(); toast('Напишите пару слов', true); return; }
      q('send').disabled = true;
      q('send').textContent = 'Отправляю…';
      q('err').hidden = true;
      const talk = q('withChat').checked && chat.length;
      const body = {
        action: 'send', kind, text, app: FB_APP.id, appName: FB_APP.name, cid: Date.now().toString(36) + Math.random().toString(36).slice(2, 10),
        build: document.documentElement.dataset.build || '',
        shot: q('withShot').checked && shot ? shot : '',
        chat: talk ? chat : [],
        trace: talk && typeof agentTrace !== 'undefined' ? agentTrace.slice(-8) : [],
        meta: fbMeta(),
      };
      try {
        await fbDeliver(body);
        close();
        toast(bug ? 'Спасибо! Сообщение об ошибке отправлено' : 'Спасибо! Идея отправлена');
      } catch (e) {
        if (e.hard) {
          q('send').disabled = false;
          q('send').textContent = 'Отправить';
          q('err').textContent = 'Не отправилось: ' + e.message;
          q('err').hidden = false;
          return;
        }
        fbBoxSave([...fbBox(), { me: fbMe, at: new Date().toLocaleString('ru-RU'), tries: 1, why: e.message, body }].slice(-20));
        box.querySelector('.st-fb-box').innerHTML = `<div class="st-fb-head"><b>Сообщение сохранено</b></div>
          <p>Сейчас оно не ушло: ${esc(e.message)}. Ничего писать заново не нужно — отправлю само, ${e.login ? 'как только вы снова войдёте в систему' : 'как только сервер его примет'}.</p>
          <div class="st-fb-actions">${e.login ? '<a href="/login" target="_blank" rel="noopener">Войти в новой вкладке</a>' : ''}<span></span><button data-fb="ok" class="st-fb-primary">Понятно</button></div>`;
        box.querySelector('[data-fb="ok"]').onclick = close;
      }
      fbDraft(kind, '');
      fbErrors.length = 0;
    };
    setTimeout(() => q('text').focus(), 30);
  }

  async function fbMine() {
    if (!FB_URL) return;
    const { box, close } = fbDialog(`
      <div class="st-fb-head"><b>Мои обращения</b><button class="st-fb-x" data-fb="close" aria-label="Закрыть">×</button></div>
      <div class="st-fb-list" data-fb="list"><p class="st-fb-hint">Загрузка…</p></div>
      <div class="st-fb-actions"><button data-fb="bug">${FB_ICON.bug} Ошибка</button><button data-fb="idea">${FB_ICON.idea} Идея</button><span></span><button data-fb="close">Закрыть</button></div>`, 'Мои обращения');
    box.querySelectorAll('[data-fb="close"]').forEach((b) => { b.onclick = close; });
    box.querySelector('[data-fb="bug"]').onclick = () => { close(); fbOpen('bug'); };
    box.querySelector('[data-fb="idea"]').onclick = () => { close(); fbOpen('idea'); };
    const list = box.querySelector('[data-fb="list"]');
    const waiting = () => fbBox().map((x) => `<div class="st-fb-item"><div class="st-fb-meta"><span>${esc(x.body.appName || '')} · ${esc(x.at)}</span><span class="st-fb-state question">Ждёт отправки: ${esc(x.why)}</span></div><div class="st-fb-text">${esc(x.body.text)}</div></div>`).join('');
    try {
      await fbFlush(true);
      const j = await fbFetch();
      const day = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }); };
      list.innerHTML = waiting() + (j.items.length ? j.items.map((it) => `
        <div class="st-fb-item${it.reply && !it.replySeen ? ' fresh' : ''}">
          <div class="st-fb-meta"><span class="st-fb-ico ${it.kind === 'idea' ? 'idea' : 'bug'}">${FB_ICON[it.kind === 'idea' ? 'idea' : 'bug']}</span><span>${esc(it.appName || '')} · ${esc(day(it.created))}</span>
            <span class="st-fb-state${it.reply ? ' ' + esc(it.reply.status) : ''}">${it.reply ? esc(j.statuses[it.reply.status] || 'Ответ') : 'Получено, ждёт ответа'}</span></div>
          <div class="st-fb-text">${esc(it.text)}</div>
          ${it.reply && (it.reply.text || it.reply.build) ? `<div class="st-fb-reply"><b>Ответ разработчика${it.reply.build ? ' · ' + esc(it.reply.build) : ''}</b>${esc(it.reply.text || '')}</div>` : ''}
        </div>`).join('') : fbBox().length ? '' : '<p class="st-fb-hint">Пока ничего. Нашли ошибку — нажмите «жука», есть идея — «лампочку»: сообщение уйдёт разработчику, а ответ появится здесь.</p>');
      const fresh = j.items.filter((it) => it.reply && !it.replySeen).map((it) => it.id);
      if (fresh.length) fbFetch({ action: 'seen', ids: fresh }).then(() => fbBadge(0)).catch(() => {});
    } catch (e) {
      list.innerHTML = waiting() + `<p class="st-fb-hint">Не удалось загрузить: ${esc(e.message)}</p>`;
    }
  }

  function fbBadge(n) {
    fbUnread = n;
    root.querySelectorAll('.st-fb-badge').forEach((b) => { b.hidden = !n; b.textContent = n > 9 ? '9+' : String(n); });
  }

  function fbCheck() {
    if (!FB_URL || document.hidden) return;
    fbFetch().then((j) => {
      fbMe = j.me || fbMe;
      fbFlush();
      const was = fbUnread;
      fbBadge(j.unread || 0);
      if (j.unread > was) toast(j.unread === 1 ? 'Разработчик ответил на ваше обращение' : 'Есть ответы на ваши обращения');
    }).catch(() => {});
  }

  (function fbInit(attempt) {
    if (!FB_URL) return;
    const foot = root && root.querySelector('.st-foot');
    if (!foot) { if (attempt < 40) setTimeout(() => fbInit(attempt + 1), 250); return; }
    if (root.querySelector('.st-fb-row')) return;
    const row = document.createElement('div');
    row.className = 'st-fb-row';
    row.innerHTML = `<button data-fb="bug" title="Сообщить об ошибке: снимок экрана и ваш комментарий уйдут разработчику">${FB_ICON.bug}<span>Ошибка</span></button>`
      + `<button data-fb="idea" title="Предложить идею: чего не хватает, что сделать удобнее">${FB_ICON.idea}<span>Идея</span></button>`
      + '<button data-fb="mine" class="st-fb-link" title="Ваши сообщения и ответы разработчика">Мои обращения<i class="st-fb-badge" hidden></i></button>';
    foot.insertAdjacentElement('afterend', row);
    // Пара кнопок поверх редактора — пока панель свёрнута.
    if (CFG.feedbackDock !== false) {
      const dock = document.createElement('div');
      dock.className = 'st-fb-dock';
      dock.innerHTML = `<button data-fb="bug" title="Сообщить об ошибке" aria-label="Сообщить об ошибке">${FB_ICON.bug}<i class="st-fb-badge" hidden></i></button>`
        + `<button data-fb="idea" title="Предложить идею" aria-label="Предложить идею">${FB_ICON.idea}</button>`;
      root.appendChild(dock);
    }
    root.addEventListener('click', (e) => {
      const b = e.target.closest('.st-fb-row [data-fb], .st-fb-dock [data-fb]');
      if (!b) return;
      if (b.dataset.fb === 'mine' || (fbUnread > 0 && b.closest('.st-fb-dock') && b.dataset.fb === 'bug')) fbMine();
      else fbOpen(b.dataset.fb);
    });
    setTimeout(fbCheck, 4000);
    setInterval(fbCheck, 10 * 60 * 1000);
    // Неотправленное — чаще: каждую минуту, при возвращении на вкладку и когда появилась сеть.
    setInterval(() => { if (fbBox().length) fbFlush(); }, 60000);
    for (const ev of ['online', 'focus']) window.addEventListener(ev, () => { if (fbBox().length) fbFlush(); });
    // Редактор так и не загрузился — «жук» нужен именно сейчас.
    setTimeout(() => { if (!root.classList.contains('ready')) root.classList.add('st-fb-late'); }, 25000);
  })(0);
  // <<< feedback-kit <<<

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
