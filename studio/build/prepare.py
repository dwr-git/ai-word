#!/usr/bin/env python3
"""Готовит исходный проект (WordCraft) к сборке AI Текст. Запускается перед trunk (packaging/web/package.sh).

Исходный код в репозитории лежит БЕЗ наших правок — ровно как в storytold/wordcraft (ревизия в
studio/UPSTREAM). Всё, чем AI Текст отличается внутри редактора, — точечные замены ниже; они делаются в
рабочей копии на машине сборки. Обновление на свежий исходный проект: заменить дерево исходников, оставить
studio/, apps/wordcraft-web-boot/ и .github/, запустить сборку. Если исходный проект изменил место,
которое мы правим, сборка остановится здесь и назовёт его.

Переводы интерфейса исходный проект берёт из отдельного хранилища (storytold/craft-i18n, ревизия в
craft-i18n.rev); его копия передаётся переменной CRAFT_I18N_DIR — в ней меняется название программы и
добавляются наши строки перевода (studio/i18n/ru.tsv).

Мост страницы не нужен: свежий исходный проект сам даёт странице window.wordcraft (команды) и режим
«хозяина» (data-host="page" на холсте) — ими пользуется studio.js.

Повторный запуск ничего не портит: сделанная замена распознаётся и пропускается.
"""
import os
import pathlib
import shutil
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
NAME = 'AI Текст'
UPSTREAM_NAME = 'WordCraft'
# Адрес-метка: по нему страница (studio/web/studio.js) узнаёт «Все приложения» и уходит на homeUrl.
HOME_MARK = 'https://studio.invalid/home'
done = []


def stop(path, what, detail):
    sys.exit(f'prepare.py: {path}: «{what}» — {detail}. Исходный проект изменил это место: поправьте studio/build/prepare.py.')


def edit(path, old, new, what, count=1):
    p = ROOT / path
    s = p.read_text(encoding='utf-8')
    grows = old in new  # замена дописывает к старому тексту: сделана, если новый текст уже есть
    if (new in s) if grows else (old not in s and (not new or new in s)):
        done.append(f'= {what}')
        return
    if s.count(old) != count:
        stop(path, what, f'ожидалось {count} вхождений, найдено {s.count(old)}')
    p.write_text(s.replace(old, new), encoding='utf-8')
    done.append(f'+ {what}')



U = 'crates/ui-egui/src/'

# 1. Русский интерфейс, пока язык не выбран в настройках.
edit(U + 'i18n.rs', 'Lang::from_code(pref).unwrap_or_else(system_lang)', 'Lang::from_code(pref).or_else(|| Lang::from_code("ru")).unwrap_or_else(system_lang)',
     'русский по умолчанию')

# Новые документы — на русском (орфография, переносы, дата): словарь у нас есть, в исходном проекте русского в этом списке нет.
edit(U + 'app.rs', '            Some(t) => Some(t.to_string()),\n', '            Some(t) => Some(t.to_string()),\n            None if lang.code() == "ru" => Some("ru-RU".to_string()),\n',
     'новые документы на русском')
# Даты — по-русски («22 декабря 2026 г.»), в окне «Дата и время» — русские образцы вместо португальских.
D = 'crates/engine/src/cmd/insert/items.rs'
edit(D, '/// Choose month and weekday names from the language tag:', '''/// Russian: months in the genitive, as dates write them (`22 декабря 2026`), and `dd.MM.yyyy` for a field without a picture.
const RUSSIAN: DateNames = DateNames {
    months: ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"],
    months_short: ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"],
    days: ["четверг", "пятница", "суббота", "воскресенье", "понедельник", "вторник", "среда"],
    days_short: ["чт", "пт", "сб", "вс", "пн", "вт", "ср"],
    default: "dd.MM.yyyy",
    default_time: "HH:mm",
};

/// Choose month and weekday names from the language tag:''', 'русские месяцы и дни недели')
edit(D, '        &PORTUGUESE\n    } else if', '        &PORTUGUESE\n    } else if primary.eq_ignore_ascii_case("ru") {\n        &RUSSIAN\n    } else if', 'русские даты включены')
T = U + 'dialogs/dialogs_insert/date_time.rs'
_t = ROOT / T
_s = _t.read_text(encoding='utf-8')
if 'RU_DATE_FORMATS' not in _s:
    _head, _rest = _s.split('const PT_DATE_FORMATS: &[&str] = &[', 1)
    _old, _tail = _rest.split('];', 1)
    if _s.count('"pt-BR"') < 6 or 'word("Portuguese (Brazil)")' not in _s:
        stop(T, 'русские образцы дат', 'не нашёл португальских образцов')
    _body, _tests = _tail.split('#[cfg(test)]\nmod tests', 1) if '#[cfg(test)]\nmod tests' in _tail else (_tail, None)
    _new = _head + 'const RU_DATE_FORMATS: &[&str] = &[' + '''
    "dd.MM.yyyy",
    "d MMMM yyyy 'г.'",
    "«dd» MMMM yyyy 'г.'",
    "dddd, d MMMM yyyy 'г.'",
    "d MMMM yyyy",
    "dd.MM.yy",
    "yyyy-MM-dd",
    "d MMM yyyy",
    "dd.MM.yyyy HH:mm",
    "dd.MM.yyyy HH:mm:ss",
    "HH:mm",
    "HH:mm:ss",
''' + '];' + _body
    _new = _new.replace('PT_DATE_FORMATS', 'RU_DATE_FORMATS').replace('"pt-BR"', '"ru-RU"').replace('starts_with("pt")', 'starts_with("ru")').replace('Portuguese (Brazil)', 'Russian')
    _t.write_text(_new, encoding='utf-8')
    done.append('+ русские образцы дат')
else:
    done.append('= русские образцы дат')
edit(D, '!matches!(l, "en-US" | "pt-BR")', '!matches!(l, "en-US" | "pt-BR" | "ru-RU")', 'дата по-русски в команде вставки')
edit('crates/engine/src/cmd/controls.rs', 'format: "M/d/yyyy".into(), lid: "en-US".into()', 'format: "dd.MM.yyyy".into(), lid: "ru-RU".into()', 'поле с датой — по-русски')
# Шаблоны — русские и полезные на работе; новый документ — Times New Roman: такой шрифт есть у получателя, а Inter — нет.
shutil.copyfile(ROOT / 'studio/bridge/sample.rs', ROOT / 'crates/engine/src/sample.rs')
edit('crates/engine/src/cmd/file.rs', '        "report" => crate::sample::report(),\n', '        "report" => crate::sample::report(),\n        "memo" => crate::sample::memo(),\n        "contract" => crate::sample::contract(),\n', 'шаблоны: записка и договор')
edit(U + 'backstage.rs', '''const TEMPLATES: [(&str, &str); 5] =
    [("Blank document", "blank"), ("Studio handbook", "sample"), ("Letter", "letter"), ("Résumé", "resume"), ("Report", "report")];''',
     '''const TEMPLATES: [(&str, &str); 7] = [
    ("Blank document", "blank"),
    ("Письмо", "letter"),
    ("Служебная записка", "memo"),
    ("Договор", "contract"),
    ("Отчёт", "report"),
    ("Регламент", "sample"),
    ("Резюме", "resume"),
];''', 'список шаблонов')
edit(U + 'backstage.rs', 'const HOME_TEMPLATES: usize = 4;', 'const HOME_TEMPLATES: usize = 7;', 'шаблоны на главной')
for _c in ('BODY_FONT', 'HEADING_FONT'):
    edit('crates/doc/src/styles.rs', f'pub const {_c}: &str = "Inter";', f'pub const {_c}: &str = "Times New Roman";', f'шрифт нового документа: {_c}')
# «Все приложения» — свой значок (плитка), а не значок сообщества.
for _n, _fill in (('discord', '#1E6FD9" class="accent'), ('discordPill', 'currentColor')):
    (ROOT / U / f'../icons/{_n}.svg').write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" width="20" height="20">\n  <path d="M4.5 3 H7.5 A1.5 1.5 0 0 1 9 4.5 V7.5 A1.5 1.5 0 0 1 7.5 9 H4.5 A1.5 1.5 0 0 1 3 7.5 V4.5 A1.5 1.5 0 0 1 4.5 3 Z M12.5 3 H15.5 A1.5 1.5 0 0 1 17 4.5 V7.5 A1.5 1.5 0 0 1 15.5 9 H12.5 A1.5 1.5 0 0 1 11 7.5 V4.5 A1.5 1.5 0 0 1 12.5 3 Z M4.5 11 H7.5 A1.5 1.5 0 0 1 9 12.5 V15.5 A1.5 1.5 0 0 1 7.5 17 H4.5 A1.5 1.5 0 0 1 3 15.5 V12.5 A1.5 1.5 0 0 1 4.5 11 Z M12.5 11 H15.5 A1.5 1.5 0 0 1 17 12.5 V15.5 A1.5 1.5 0 0 1 15.5 17 H12.5 A1.5 1.5 0 0 1 11 15.5 V12.5 A1.5 1.5 0 0 1 12.5 11 Z" fill="{_fill}" fill-rule="evenodd"/>\n</svg>\n', encoding='utf-8')
edit('crates/engine/src/session/lifecycle.rs', 'author: "WordCraft User".into(),', 'author: "Пользователь".into(),', 'имя автора')

# 2. Наружу программа не ссылается.
edit(U + 'credits.rs',
     """            AboutLink::new(tl!("getartcraft.com/apps/wordcraft").to_string(), "https://getartcraft.com/apps/wordcraft"),
            AboutLink::new(tl!("Join us on Discord: discord.gg/artcraft").to_string(), "https://discord.gg/artcraft"),
            AboutLink::new(tl!("Source code: github.com/storytold/wordcraft").to_string(), "https://github.com/storytold/wordcraft"),
""",
     f"""            AboutLink::new("Все приложения".to_string(), "{HOME_MARK}"),
            AboutLink::new("Основан на WordCraft (github.com/storytold/wordcraft), MIT OR Apache-2.0".to_string(), "{HOME_MARK}/source"),
""", 'ссылки в «О программе»')
edit(U + 'app/commands.rs', 'self.canvas.open_url = Some("https://discord.gg/artcraft".into());', f'self.canvas.open_url = Some("{HOME_MARK}".into());',
     'кнопка сообщества → «Все приложения»')

# 3. Значок и название программы (id, имена файлов и ключи настроек не трогаем).
edit(U + 'lib.rs', '../../../assets/app-icon/hicolor/128x128/apps/ai.storyteller.wordcraft.png', '../../../studio/web/apple-touch-icon.png', 'значок программы')
for path, old in [
    ('os_window.rs', 'LaunchIdentity::Stable => "WordCraft",'),
    ('chrome/title_bar.rs', 'Title::new("WordCraft")'),
    ('lib.rs', 'AppInfo { id: "wordcraft", name: "WordCraft",'),
]:
    edit(U + path, old, old.replace('"WordCraft"', f'"{NAME}"'), f'название: {path}')

# 4. Список шрифтов. В браузере нет фоновых потоков, и каталог, из которого строится поле «Шрифт», никогда не считался
# прочитанным: поле навсегда оставалось «Загрузка шрифтов…» и было выключено. Читаем каталог сразу и кладём в него
# шрифты, которые есть у редактора (свои, переданные страницей, загруженные с компьютера).
edit(U + 'widgets/font_box.rs', '        Arc::clone(Catalog::global())\n    }\n',
     '        #[cfg(target_arch = "wasm32")]\n        sync_web_catalog();\n        Arc::clone(Catalog::global())\n    }\n', 'список шрифтов в браузере')
edit(U + 'widgets/font_box.rs', 'impl WordApp {\n    /// The font catalog every font box lists',
     '''/// The browser has no threads to scan on and no font folders: mark the catalog read, and list the faces the app's own
/// font database holds, again whenever that database changes.
#[cfg(target_arch = "wasm32")]
fn sync_web_catalog() {
    use craft::font_manager::Source;
    use craft::font_manager::craft_font_catalog::Limits;
    static SEEN: Mutex<Option<u64>> = Mutex::new(None);
    let db = wordcraft_fonts::FontDb::global();
    let catalog = Catalog::global();
    if !catalog.is_ready() {
        let _ = catalog.rescan();
    }
    let now = db.generation();
    let mut seen = SEEN.lock().unwrap_or_else(PoisonError::into_inner);
    if *seen == Some(now) {
        return;
    }
    *seen = Some(now);
    let key = |family: &str, style: &str| (family.to_lowercase(), style.to_lowercase());
    let known: std::collections::HashSet<_> = catalog.faces().iter().map(|f| key(&f.family, &f.style)).collect();
    let mut files = std::collections::HashSet::new();
    for family in db.families() {
        for style in db.styles(&family) {
            let face = db.face(&family, &style);
            if known.contains(&key(&face.family, &face.style)) || !files.insert(face.data().as_ptr() as usize) {
                continue;
            }
            if let Err(e) = catalog.add_bytes(face.data().to_vec(), Source::Bundled, &Limits::default()) {
                log::warn!("font list: {family} {style}: {e}");
            }
        }
    }
}

impl WordApp {
    /// The font catalog every font box lists''', 'шрифты редактора — в списке')

# 5. Мост страницы: шрифты организации, двойники шрифтов Microsoft и русский словарь (studio/bridge/studio_bridge.rs).
W = 'apps/wordcraft-web/src/'
shutil.copyfile(ROOT / 'studio/bridge/studio_bridge.rs', ROOT / W / 'studio_bridge.rs')
edit(W + 'main.rs', '#[cfg(target_arch = "wasm32")]\nmod web;', '#[cfg(target_arch = "wasm32")]\nmod studio_bridge;\n#[cfg(target_arch = "wasm32")]\nmod web;', 'мост страницы')
edit(W + 'web.rs', '                    font_store::load_all(ctx.clone());\n', '                    font_store::load_all(ctx.clone());\n                    crate::studio_bridge::install(ctx.clone());\n', 'мост страницы включён')

# 5а. Копирование и вставка с оформлением. Браузерная сборка исходного проекта передавала только голый текст: таблица из
# Word или Excel вставлялась строками, а скопированное внутри документа теряло жирный шрифт и таблицы.
C = U + 'system_clipboard.rs'
edit(C, 'pub(crate) enum PasteFill {', '''/// What the browser page knows about the clipboard (AI Текст): the browser gives a paste event's formats only while the
/// event runs, and lets a button read the clipboard only through the page.
pub mod page {
    use std::sync::{Mutex, PoisonError};

    /// One paste event's text and markup.
    #[derive(Clone, Debug, Default)]
    pub struct Rich {
        pub text: String,
        pub html: String,
        pub rtf: String,
    }

    type Ask = Box<dyn Fn(&str) + Send>;

    static RICH: Mutex<Option<Rich>> = Mutex::new(None);
    static ASK: Mutex<Option<Ask>> = Mutex::new(None);

    /// Keeps the formats of the paste event that is about to reach the app.
    pub fn set(rich: Rich) {
        *RICH.lock().unwrap_or_else(PoisonError::into_inner) = Some(rich);
    }

    pub(super) fn take() -> Option<Rich> {
        RICH.lock().unwrap_or_else(PoisonError::into_inner).take()
    }

    /// Installs the page's clipboard reader: it gets the paste command's id and runs that command with what it read.
    pub fn on_ask(ask: impl Fn(&str) + Send + 'static) {
        *ASK.lock().unwrap_or_else(PoisonError::into_inner) = Some(Box::new(ask));
    }

    pub(super) fn ask(id: &str) -> bool {
        match ASK.lock().unwrap_or_else(PoisonError::into_inner).as_ref() {
            Some(ask) => {
                ask(id);
                true
            }
            None => false,
        }
    }
}

/// [`fill`] in the browser. `None` leaves the params to the usual path (a late paste of a picture or of markup alone).
fn fill_from_page(app: &WordApp, id: &str, o: &mut serde_json::Map<String, Value>, event_text: Option<&str>) -> Option<PasteFill> {
    let given = |o: &serde_json::Map<String, Value>, k: &str| o.get(k).and_then(Value::as_str).filter(|t| !t.is_empty()).map(str::to_owned);
    let explicit = ["html", "rtf", "picture"].iter().any(|k| o.contains_key(*k));
    let Some(text) = event_text.map(str::to_owned).or_else(|| given(o, "text")) else {
        let arrived = handle(app).is_some_and(|clip| clip.read_text().ok().flatten().is_some() || !clip.formats().is_empty());
        if explicit || arrived || o.contains_key("privateClipboard") || id == "edit.pasteSpecial" {
            return None;
        }
        return page::ask(id).then_some(PasteFill::Handled(Ok(Value::Null)));
    };
    let rich = event_text.and_then(|_| page::take()).filter(|r| event_matches_live(&r.text, &text));
    let same = |a: &str, b: &str| {
        let line = |s: &str| s.replace("\\r\\n", "\\n").replace('\\u{a0}', " ").trim_end().to_owned();
        line(a) == line(b)
    };
    let own = app.session.clipboard.is_some() && (same(&app.session.clipboard_text, &text) || event_matches_live(&app.session.clipboard_text, &text));
    let own = o.get("privateClipboard").and_then(Value::as_bool).unwrap_or(own);
    o.insert("privateClipboard".into(), Value::Bool(own));
    if own {
        o.insert("text".into(), Value::String(app.session.clipboard_text.clone()));
        o.remove("html");
        o.remove("rtf");
        return Some(PasteFill::Continue);
    }
    let full = rich.as_ref().map_or(text, |r| r.text.clone());
    o.insert("text".into(), Value::String(full.replace("\\r\\n", "\\n")));
    if let Some(r) = rich.filter(|_| id != "edit.pasteText" && !explicit) {
        for (key, data) in [("html", r.html), ("rtf", r.rtf)] {
            if !data.trim().is_empty() && data.len() <= MAX_PASTE_BYTES {
                o.insert(key.into(), Value::String(data));
            }
        }
    }
    Some(PasteFill::Continue)
}

pub(crate) enum PasteFill {''', 'вставка с оформлением: форматы со страницы')
edit(C, '''and_then(|v| v.as_str().map(str::to_owned));
    let Some(clip) = handle(app) else {''', '''and_then(|v| v.as_str().map(str::to_owned));
    if cfg!(target_arch = "wasm32")
        && let Some(done) = fill_from_page(app, id, o, raw_event_text.as_deref())
    {
        return done;
    }
    let Some(clip) = handle(app) else {''', 'вставка с оформлением: включена в браузере')
W = 'apps/wordcraft-web/src/'
edit(W + 'web.rs', '''        if !data.get_data("text").unwrap_or_default().is_empty() {
            return;
        }
''', '''        let get = |mime: &str| data.get_data(mime).unwrap_or_default();
        let (text, html) = (get("text"), get("text/html"));
        if !text.is_empty() {
            let rtf = get("text/rtf");
            wordcraft_ui_egui::system_clipboard::page::set(wordcraft_ui_egui::system_clipboard::page::Rich { text, html, rtf });
            return;
        }
        if !html.trim().is_empty() && data.files().is_none_or(|f| f.length() == 0) {
            late.offer(vec![Flavor::new(craft::platform::clipboard::HTML, html.into_bytes())]);
            return;
        }
''', 'вставка с оформлением: чтение события')
edit(W + 'web.rs', '''    let (index, text) = flavors.iter().enumerate().find(|(_, f)| f.mime == TEXT).ok_or(ClipboardError::NoFormat)?;
''', '''    let find = |mime: &str| flavors.iter().enumerate().find(|(_, f)| f.mime == mime);
    if let Some((at, html)) = find(craft::platform::clipboard::HTML) {
        let text = find(TEXT).map(|(_, f)| String::from_utf8_lossy(&f.data).into_owned()).unwrap_or_default();
        if crate::studio_bridge::copy_rich(&text, &String::from_utf8_lossy(&html.data)) {
            return Ok(find(TEXT).map_or(at, |(i, _)| i));
        }
    }
    let (index, text) = find(TEXT).ok_or(ClipboardError::NoFormat)?;
''', 'копирование с оформлением')

# 6. Переводы: название программы и наши строки, которых нет в общем каталоге.
i18n = os.environ.get('CRAFT_I18N_DIR', '')
cat = pathlib.Path(i18n) / 'locales/ru/wordcraft.tsv' if i18n else None
if not cat or not cat.is_file():
    sys.exit('prepare.py: CRAFT_I18N_DIR не задан или в нём нет locales/ru/wordcraft.tsv — без него интерфейс был бы английским.')


def rows(text):
    for line in text.split('\n'):
        if line.startswith('#') or line.count('\t') < 2:
            continue
        ctx, src, tr = line.split('\t', 2)
        yield ctx, src, tr


changed = added = 0
for f in (cat, cat.with_name('common.tsv')):
    if not f.is_file():
        continue
    lines = f.read_text(encoding='utf-8').split('\n')
    for i, line in enumerate(lines):
        if line.startswith('#') or line.count('\t') < 2:
            continue
        ctx, src, tr = line.split('\t', 2)
        if 'Discord' in src and ctx == '':
            # Ссылка на сообщество исходного проекта у нас ведёт на главную страницу со всеми приложениями.
            tr = 'Все\\nприложения' if '\\n' in src else 'Все приложения'
            lines[i] = '\t'.join([ctx, src, tr])
            changed += 1
        elif UPSTREAM_NAME in tr:
            lines[i] = '\t'.join([ctx, src, tr.replace(UPSTREAM_NAME, NAME)])
            changed += 1
    if f == cat:
        have = {(c, s) for c, s, _ in rows('\n'.join(lines))}
        common = cat.with_name('common.tsv')
        if common.is_file():
            have |= {(c, s) for c, s, _ in rows(common.read_text(encoding='utf-8'))}
        extra = [(c, s, t.replace(UPSTREAM_NAME, NAME)) for c, s, t in rows((ROOT / 'studio/i18n/ru.tsv').read_text(encoding='utf-8'))
                 if t and (c, s) not in have]
        extra += [e for e in [('', UPSTREAM_NAME, NAME)] if (e[0], e[1]) not in have and e[:2] not in {x[:2] for x in extra}]
        if extra:
            while lines and lines[-1] == '':
                lines.pop()
            lines += ['\t'.join(e) for e in extra] + ['']
            added = len(extra)
    f.write_text('\n'.join(lines), encoding='utf-8')
done.append(f'+ переводы: название в {changed} строках, добавлено наших строк: {added}')

# === Фирменная тема внутри редактора ===

# Фирменная тема внутри редактора (studio/bridge/dwr_theme.rs, один на все наши программы): тёмная тема получает
# графитовые поверхности и приглушённый фиолетовый акцент, пока на странице выбрана «Фирменная».
U = 'crates/ui-egui/src/'
shutil.copyfile(ROOT / 'studio/bridge/dwr_theme.rs', ROOT / U / 'dwr_theme.rs')
edit(U + 'lib.rs', 'pub mod theme;\n', 'pub mod theme;\npub mod dwr_theme;\n', 'фирменная тема: модуль')
PAGE_BRAND = 'eframe::web_sys::window().and_then(|w| w.document()).and_then(|d| d.document_element()).is_some_and(|e| e.class_name().split_whitespace().any(|c| c == "studio-brand"))'


def brand_tokens(path, keep=(), **kinds):
    """Метод Tokens::brand(): каждое поле-цвет перекрашивается само (auto), кроме перечисленных."""
    s = (ROOT / path).read_text(encoding='utf-8')
    body = s.split('pub struct Tokens {', 1)[1].split('\n}', 1)[0]
    fields = [l.split(':')[0].replace('pub', '').strip() for l in body.splitlines() if l.strip().startswith('pub ') and l.strip().endswith(': Color32,')]
    how = {f: k for k, fs in kinds.items() for f in fs}
    lost = [f for f in list(how) + list(keep) if f not in fields]
    if lost or len(fields) < 15:
        stop(path, 'фирменная тема: цвета', f'нет полей: {lost}, всего {len(fields)}')
    fixed = {'solid': 'crate::dwr_theme::VIOLET', 'hover': 'crate::dwr_theme::VIOLET_HOVER', 'white': 'Color32::WHITE', 'ink': 'Color32::from_rgb(0x16, 0x12, 0x28)'}
    rows = ''.join(f'            {f}: ' + (fixed.get(how.get(f)) or f'crate::dwr_theme::{how.get(f, "auto")}(self.{f})') + ',\n' for f in fields if f not in keep)
    (ROOT / path).write_text(s + f"""
impl Tokens {{
    /// Эти же цвета в фирменной теме (crate::dwr_theme).
    pub(crate) fn brand(self) -> Self {{
        Tokens {{
{rows}            ..self
        }}
    }}
}}
""", encoding='utf-8')
    done.append(f'+ фирменная тема: {len(fields)} цветов')


edit(U + 'app.rs', '        env.sizes = std::sync::Arc::clone(&APP_SIZES);\n        env\n', """        env.sizes = std::sync::Arc::clone(&APP_SIZES);
        if crate::dwr_theme::on()
            && let Some(def) = crate::dwr_theme::theme(craft::theme::ThemeId::suite_default().as_str())
        {
            env = env.library_theme(def);
        }
        env
""", 'фирменная тема: корень')
edit(W + 'web.rs', '    fn raw_input_hook(&mut self, ctx: &egui::Context, raw: &mut egui::RawInput) {\n', '    fn raw_input_hook(&mut self, ctx: &egui::Context, raw: &mut egui::RawInput) {\n        if wordcraft_ui_egui::dwr_theme::set(' + PAGE_BRAND + ') {\n            ctx.request_repaint();\n        }\n', 'фирменная тема: со страницы')

print('prepare.py:', NAME)
for d in done:
    print('  ', d)
