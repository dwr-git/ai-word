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

print('prepare.py:', NAME)
for d in done:
    print('  ', d)
