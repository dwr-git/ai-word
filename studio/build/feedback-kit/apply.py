#!/usr/bin/env python3
"""Ставит (или обновляет) «жука и лампочку» в программе: apply.py <папка репозитория> <id программы> <название>.

Копирует feedback.php в studio/api/, вставляет блок feedback.js в studio/web/studio.js (перед запуском boot)
и блок feedback.css в конец studio/web/studio.css. Повторный запуск заменяет прежние блоки.
"""
import pathlib
import re
import shutil
import sys

KIT = pathlib.Path(__file__).resolve().parent
BOOT = "  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);"


def main() -> int:
    if len(sys.argv) != 4:
        print(__doc__)
        return 2
    repo, app_id, name = pathlib.Path(sys.argv[1]), sys.argv[2], sys.argv[3]
    js_path = repo / 'studio/web/studio.js'
    css_path = repo / 'studio/web/studio.css'
    block = (KIT / 'feedback.js').read_text(encoding='utf-8').replace('__APP__', app_id).replace('__NAME__', name)
    css = (KIT / 'feedback.css').read_text(encoding='utf-8')

    js = js_path.read_text(encoding='utf-8')
    js = re.sub(r"  // >>> feedback-kit.*?// <<< feedback-kit <<<\n\n?", '', js, flags=re.S)
    if js.count(BOOT) != 1:
        print(f'{repo}: не найдена строка запуска boot')
        return 1
    for need in ('const fromRoot = ', '  async function screenshot(', '  function toast(', '  const esc = '):
        if need not in js:
            print(f'{repo}: в studio.js нет «{need}»')
            return 1
    js = js.replace(BOOT, block + BOOT)
    js_path.write_text(js, encoding='utf-8')

    text = css_path.read_text(encoding='utf-8')
    text = re.sub(r"\n?/\* >>> feedback-kit.*?/\* <<< feedback-kit <<< \*/\n", '', text, flags=re.S)
    css_path.write_text(text.rstrip('\n') + '\n\n' + css, encoding='utf-8')

    shutil.copyfile(KIT / 'feedback.php', repo / 'studio/api/feedback.php')
    print(f'{repo.name}: готово ({app_id}, {name})')
    return 0


if __name__ == '__main__':
    sys.exit(main())
