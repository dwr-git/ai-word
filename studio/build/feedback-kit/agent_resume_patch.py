#!/usr/bin/env python3
"""«Сделай» по умолчанию, 50 шагов, и «продолжи» продолжает ту же просьбу: agent_resume_patch.py <репозиторий>…"""
import pathlib, re, sys

def once(s, old, new, what):
    if s.count(old) != 1:
        raise SystemExit(f'{what}: найдено {s.count(old)} раз')
    return s.replace(old, new)

for repo in sys.argv[1:]:
    R = pathlib.Path(repo)
    p = R / 'studio/web/studio.js'
    s = p.read_text(encoding='utf-8')
    if 'CONTINUE_RE' in s:
        print(R.name, 'уже'); continue
    # 1. режим по умолчанию — «Сделай» (новый ключ: прежний хранил «Совет» у всех, кто просто открывал программу)
    s = once(s, "let mode = store.get('mode', 'advice');", "let mode = store.get('mode2', CFG.defaultMode === 'advice' ? 'advice' : 'act');", 'mode')
    s = once(s, "store.set('mode', mode);", "store.set('mode2', mode);", 'setMode')
    s = re.sub(r'(\n    maxSteps: )\d+(,)', r'\g<1>50\2', s, count=1)
    # 2. как закончилась прошлая просьба
    s = once(s, "  let seen = new Map();\n", "  let seen = new Map();\n"
        "  // Чем закончилась последняя просьба: '' — её не было, 'done' — модель закончила сама, 'limit' — кончились шаги,\n"
        "  // 'stopped' — остановил человек, 'open' — оборвалась ошибкой. После всего, кроме 'done', «продолжи» — это\n"
        "  // та же просьба: модель должна видеть свои прошлые шаги, иначе она начинает заново поверх сделанного.\n"
        "  let turnEnd = '';\n"
        "  const CONTINUE_RE = /^\\s*(ну[ ,]+)?(да[ ,]+)?(продолж|дальше|далее|ещ[её]\\b|доделай|доделывай|закончи|заверши|давай|continue|go on|keep going)/i;\n"
        "  const RESUME_NOTE = '\\n\\n[Это продолжение той же просьбы: её начало и твои шаги — выше. Всё сделанное уже в документе (состояние ниже). '\n"
        "    + 'Не начинай заново и не повторяй сделанное: сверь состояние с просьбой и выполни только то, что осталось.]';\n"
        "  const UNFINISHED_NOTE = '\\n\\n[Прошлая просьба была прервана на полпути. Всё, что ты успел сделать, осталось в документе — оно в состоянии ниже. '\n"
        "    + 'Если новая просьба с ней связана, продолжай с того, что есть; уже сделанное заново не создавай.]';\n"
        "  const callBrief = (c) => {\n"
        "    const f = (c && c.function) || {};\n"
        "    if (!f.name || READ_TOOLS.has(f.name)) return '';\n"
        "    let a = f.arguments;\n"
        "    if (typeof a === 'string') { try { a = JSON.parse(a || '{}'); } catch { a = {}; } }\n"
        "    const args = clip(JSON.stringify(a || {}), 170);\n"
        "    return f.name === 'run_command' ? args : f.name + ' ' + args;\n"
        "  };\n"
        "  const squeeze = (t, max) => (t.length > max ? t.slice(0, Math.round(max * 0.25)) + '\\n…[часть шагов опущена]…\\n' + t.slice(-Math.round(max * 0.7)) : t);\n", 'seen')
    s = once(s, "    seen = new Map();\n", 
        "    const resume = mode === 'act' && convo.length > turnStart && turnEnd !== '' && turnEnd !== 'done' && text.length < 90 && CONTINUE_RE.test(text);\n"
        "    const unfinished = !resume && convo.length > 0 && turnEnd !== '' && turnEnd !== 'done';\n"
        "    if (!resume) seen = new Map();\n", 'send seen')
    s = once(s, "      turnStart = convo.length;\n", "      if (!resume) turnStart = convo.length;\n", 'turnStart')
    s = once(s, "content: MODE_TAG[mode] + '\\n' + text + ", "content: MODE_TAG[mode] + '\\n' + text + (resume ? RESUME_NOTE : unfinished ? UNFINISHED_NOTE : '') + ", 'content')
    s = once(s, "    const limit = agentSteps();\n    for (let step = 0; ; step++) {\n", "    const limit = agentSteps();\n    turnEnd = 'open';\n    for (let step = 0; ; step++) {\n", 'runSteps')
    s = once(s, "if (stopRequested) { msg('bot', 'Остановлено.'); break; }", "if (stopRequested) { turnEnd = 'stopped'; msg('bot', 'Остановлено.'); break; }", 'stop')
    s = once(s, "        const d = msg('note', `Сделал ${limit} шагов подряд и остановился (так задано: «Настройки» внизу панели). `);",
        "        turnEnd = 'limit';\n        const d = msg('note', `Сделал ${limit} шагов подряд и остановился (так задано: «Настройки» внизу панели). Нажмите кнопку или напишите «продолжи» — продолжу с этого места. `);", 'limit')
    s = once(s, "        if (!calls.length) break;\n", "        if (!calls.length) { turnEnd = 'done'; break; }\n", 'done')
    # 3. прошлые просьбы в памяти — с перечнем сделанного, а не только с названиями инструментов
    s = once(s, "        const line = text ? clip(text, 1200) : (names.length ? '[Выполнено: ' + names.join(', ') + ']' : '');\n",
        "        const acts = (m.tool_calls || []).map(callBrief).filter(Boolean);\n"
        "        const line = [text ? clip(text, 1200) : '', acts.length ? '[Сделано: ' + clip(acts.join('; '), 700) + ']' : (!text && names.length ? '[Смотрел: ' + names.join(', ') + ']' : '')].filter(Boolean).join('\\n');\n", 'line')
    s = once(s, "last.content = clip(last.content + '\\n' + line, 2400);", "last.content = squeeze(last.content + '\\n' + line, 5000);", 'merge')
    p.write_text(s, encoding='utf-8')
    c = R / 'studio/web/config.js'
    t = c.read_text(encoding='utf-8')
    t = re.sub(r'(\n  maxSteps: )\d+(,)', r'\g<1>50\2', t, count=1)
    c.write_text(t, encoding='utf-8')
    print(R.name, 'ok')
