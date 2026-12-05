  // >>> feedback-kit 1 >>> (общий для всех программ: правится в ai-word/studio/build/feedback-kit, ставится apply.py)
  // ------------------------------------------------------------------ жук и лампочка: сообщения разработчику
  // «Жук» — сообщить об ошибке (со снимком экрана), «лампочка» — предложить идею. Сообщения уходят в
  // api/feedback.php и видны разработчику на его странице; ответы приходят в «Мои обращения».
  // Выключить: feedback: false в studio/config.js. Убрать кнопки поверх редактора: feedbackDock: false.
  const FB_APP = { id: '__APP__', name: '__NAME__' };
  const FB_URL = CFG.feedback === false || CFG.feedback === '' ? '' : fromRoot(CFG.feedback || 'api/feedback.php');
  const FB_ICON = {
    bug: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="7" width="8" height="12" rx="4"/><path d="M9.5 7a2.5 2.5 0 0 1 5 0M12 11v8M8 11H4.5M8 15H4M8.6 17.8 5.5 20M16 11h3.5M16 15h4M15.4 17.8l3.1 2.2M9 5 7.5 3.5M15 5l1.5-1.5"/></svg>',
    idea: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/></svg>',
  };
  const fbErrors = []; // последние ошибки страницы — прикладываются к сообщению об ошибке
  const fbNoteError = (text) => { if (text) { fbErrors.push(new Date().toISOString().slice(11, 19) + ' ' + String(text).slice(0, 400)); if (fbErrors.length > 12) fbErrors.shift(); } };
  window.addEventListener('error', (e) => fbNoteError((e.message || 'ошибка') + (e.filename ? ' @ ' + String(e.filename).split('/').pop() + ':' + e.lineno : '')));
  window.addEventListener('unhandledrejection', (e) => fbNoteError('promise: ' + ((e.reason && (e.reason.message || e.reason)) || '')));
  let fbUnread = 0;

  const fbFetch = (body) => fetch(FB_URL + (body ? '' : '?action=mine'), body
    ? { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Studio': '1' }, body: JSON.stringify(body) }
    : { credentials: 'same-origin', cache: 'no-store' }).then(async (r) => {
    const j = await r.json().catch(() => null);
    if (!j || !j.ok) throw new Error((j && j.error) || 'сервер ответил ' + r.status);
    return j;
  });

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
    box.addEventListener('mousedown', (e) => { if (e.target === box) close(); });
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
      <p class="st-fb-hint">Сообщение${bug ? ', снимок и сведения о браузере' : ''} получит разработчик ${esc(FB_APP.name)}. Если на экране документ, который нельзя показывать посторонним, снимите галочку.</p>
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
    fbShot().then((s) => { shot = s || false; if (box.isConnected) showShot(); });
    q('withShot').onchange = showShot;
    box.querySelectorAll('[data-fb="close"]').forEach((b) => { b.onclick = close; });
    q('mine').onclick = () => { close(); fbMine(); };
    q('send').onclick = async () => {
      const text = q('text').value.trim();
      if (text.length < 3) { q('text').focus(); toast('Напишите пару слов', true); return; }
      q('send').disabled = true;
      q('send').textContent = 'Отправляю…';
      try {
        const j = await fbFetch({
          action: 'send', kind, text, app: FB_APP.id, appName: FB_APP.name,
          build: document.documentElement.dataset.build || '',
          shot: q('withShot').checked && shot ? shot : '',
          meta: fbMeta(),
        });
        close();
        toast(bug ? 'Спасибо! Сообщение об ошибке отправлено' : 'Спасибо! Идея отправлена');
        fbErrors.length = 0;
        void j;
      } catch (e) {
        q('send').disabled = false;
        q('send').textContent = 'Отправить';
        toast('Не отправилось: ' + e.message, true);
      }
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
    try {
      const j = await fbFetch();
      const day = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }); };
      list.innerHTML = j.items.length ? j.items.map((it) => `
        <div class="st-fb-item${it.reply && !it.replySeen ? ' fresh' : ''}">
          <div class="st-fb-meta"><span class="st-fb-ico ${it.kind === 'idea' ? 'idea' : 'bug'}">${FB_ICON[it.kind === 'idea' ? 'idea' : 'bug']}</span><span>${esc(it.appName || '')} · ${esc(day(it.created))}</span>
            <span class="st-fb-state${it.reply ? ' ' + esc(it.reply.status) : ''}">${it.reply ? esc(j.statuses[it.reply.status] || 'Ответ') : 'Получено, ждёт ответа'}</span></div>
          <div class="st-fb-text">${esc(it.text)}</div>
          ${it.reply && (it.reply.text || it.reply.build) ? `<div class="st-fb-reply"><b>Ответ разработчика${it.reply.build ? ' · ' + esc(it.reply.build) : ''}</b>${esc(it.reply.text || '')}</div>` : ''}
        </div>`).join('') : '<p class="st-fb-hint">Пока ничего. Нашли ошибку — нажмите «жука», есть идея — «лампочку»: сообщение уйдёт разработчику, а ответ появится здесь.</p>';
      const fresh = j.items.filter((it) => it.reply && !it.replySeen).map((it) => it.id);
      if (fresh.length) fbFetch({ action: 'seen', ids: fresh }).then(() => fbBadge(0)).catch(() => {});
    } catch (e) {
      list.innerHTML = `<p class="st-fb-hint">Не удалось загрузить: ${esc(e.message)}</p>`;
    }
  }

  function fbBadge(n) {
    fbUnread = n;
    root.querySelectorAll('.st-fb-badge').forEach((b) => { b.hidden = !n; b.textContent = n > 9 ? '9+' : String(n); });
  }

  function fbCheck() {
    if (!FB_URL || document.hidden) return;
    fbFetch().then((j) => {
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
  })(0);
  // <<< feedback-kit <<<

