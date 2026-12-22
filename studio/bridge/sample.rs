//! AI Текст: built-in templates in Russian. Our file (studio/bridge/sample.rs), copied over
//! `crates/engine/src/sample.rs` by `studio/build/prepare.py`. Original text, generated in code.

use std::sync::Arc;
use wordcraft_doc::para::InlineObject;
use wordcraft_doc::props::{Align, CharProps, LineSpacing, NumRef, TabAlign, TabLeader, TabStop};
use wordcraft_doc::{Block, Document, ListKind, Paragraph, PartKind, Table, para_block};

/// The width of the text on an A4 page with these margins (30 mm left, 15 mm right), points.
const TEXT_W: f32 = 467.7;

fn para(text: &str) -> Paragraph {
    Paragraph::with_text(text, CharProps::default())
}

fn styled(text: &str, style: &str) -> Paragraph {
    para(text).styled(style)
}

fn aligned(text: &str, align: Align) -> Paragraph {
    let mut p = para(text);
    p.props.align = Some(align);
    p
}

/// A paragraph of running text: justified, first line 1.25 cm.
fn body(text: &str) -> Paragraph {
    let mut p = aligned(text, Align::Justify);
    p.props.indent_first = Some(35.4);
    p.props.space_after = Some(6.0);
    p
}

/// Lines without space after them.
fn tight(mut p: Paragraph) -> Paragraph {
    p.props.space_after = Some(0.0);
    p.props.line_spacing = Some(LineSpacing::Multiple(1.0));
    p
}

/// Append text with formatting to a paragraph.
fn add(p: &mut Paragraph, text: &str, props: CharProps) {
    let at = p.len();
    let _ = p.insert_text(at, text, &props);
}

fn bold() -> CharProps {
    CharProps { bold: Some(true), ..Default::default() }
}

fn bold_line(text: &str, align: Align) -> Paragraph {
    let mut p = Paragraph::new();
    add(&mut p, text, bold());
    p.props.align = Some(align);
    p
}

fn today() -> String {
    crate::cmd::insert::format_date_in("d MMMM yyyy 'г.'", Some("ru-RU"))
}

/// «Left …… right» on one line: the right part ends at the right margin.
fn ends(left: &str, right: &str) -> Paragraph {
    let mut p = para(&format!("{left}\t{right}"));
    p.props.tabs = Some(vec![TabStop { pos: TEXT_W, align: TabAlign::Right, leader: TabLeader::None }]);
    p
}

/// A Russian document on A4 with the margins of GOST R 7.0.97-2016 in common use: 30/15/20/20 mm.
fn a4() -> Document {
    let mut d = Document::new();
    Arc::make_mut(&mut d.styles).default_chr.lang = Some("ru-RU".into());
    let s = &mut d.last_section;
    s.page_w = 595.3;
    s.page_h = 841.9;
    s.margin_left = 85.05;
    s.margin_right = 42.55;
    s.margin_top = 56.7;
    s.margin_bottom = 56.7;
    d
}

fn finish(mut d: Document, blocks: Vec<Block>) -> Document {
    d.body = blocks.into_iter().map(Arc::new).collect();
    d
}

fn paras(d: Document, list: Vec<Paragraph>) -> Document {
    finish(d, list.into_iter().map(Block::Para).collect())
}

fn table(rows: &[&[&str]], cols: usize) -> Table {
    let mut t = Table::new(rows.len(), cols, TEXT_W);
    t.props.style = Some("TableGrid".into());
    for (r, row) in rows.iter().enumerate() {
        for (c, txt) in row.iter().enumerate() {
            if let Some(cell) = t.rows.get_mut(r).and_then(|x| x.cells.get_mut(c)) {
                let p = if r == 0 { bold_line(txt, Align::Center) } else { para(txt) };
                cell.blocks = vec![para_block(tight(p))];
            }
        }
    }
    if let Some(r) = t.rows.first_mut() {
        r.props.header = true;
    }
    t
}

/// A centred page number at the foot of every page.
fn page_numbers(d: &mut Document) {
    let mut f = Paragraph::new().styled("Footer");
    f.props.align = Some(Align::Center);
    let _ = f.insert_object(
        0,
        InlineObject::Field { instr: "PAGE".into(), result: "1".into(), locked: false, dirty: false, code: false, form: String::new() },
        &CharProps::default(),
    );
    let id = d.add_part(PartKind::Footer, vec![para_block(f)]);
    d.last_section.footers.default = Some(id);
}

/// The showcase document: an internal regulation with headings, lists, a table and page numbers.
pub fn sample_document() -> Document {
    let mut d = a4();
    d.core.title = "Регламент работы с документами".into();
    let mut num = (*d.numbering).clone();
    let bullets = num.add_list(ListKind::Bullet);
    let steps = num.add_list(ListKind::Numbered);
    d.numbering = Arc::new(num);
    let item = |text: &str, list| {
        let mut p = para(text).styled("ListParagraph");
        p.props.numbering = Some(NumRef { num: list, level: 0 });
        Block::Para(p)
    };
    let mut b = vec![
        Block::Para(styled("Регламент работы с документами", "Title")),
        Block::Para(styled("Образец: замените текст на свой, оформление останется", "Subtitle")),
        Block::Para(styled("1. Общие положения", "Heading1")),
        Block::Para(body("Регламент устанавливает порядок подготовки, согласования и хранения документов компании. Он обязателен для всех подразделений.")),
        Block::Para(body("Ответственный за документ — сотрудник, который его подготовил. Он следит за сроками согласования и вносит правки.")),
        Block::Para(styled("1.1. Требования к документу", "Heading2")),
    ];
    for s in [
        "у документа есть название, дата и автор;",
        "текст разбит на разделы с заголовками;",
        "таблицы и рисунки подписаны;",
        "страницы пронумерованы.",
    ] {
        b.push(item(s, bullets));
    }
    b.push(Block::Para(styled("2. Согласование", "Heading1")));
    b.push(Block::Para(body("Срок согласования считается в рабочих днях со дня, когда документ поступил согласующему.")));
    b.push(Block::Table(table(
        &[
            &["Документ", "Кто согласует", "Срок"],
            &["Договор", "Юрист, бухгалтерия", "3 дня"],
            &["Служебная записка", "Руководитель отдела", "1 день"],
            &["Приказ", "Директор", "2 дня"],
        ],
        3,
    )));
    b.push(Block::Para(styled("2.1. Порядок действий", "Heading2")));
    for s in [
        "Подготовить проект документа.",
        "Отправить его согласующим.",
        "Внести правки и собрать подписи.",
        "Передать подписанный документ в архив.",
    ] {
        b.push(item(s, steps));
    }
    b.push(Block::Para(styled("3. Хранение", "Heading1")));
    b.push(Block::Para(body("Подписанные документы хранятся в электронном архиве. Доступ к ним открывает руководитель подразделения.")));
    page_numbers(&mut d);
    finish(d, b)
}

/// A business letter.
pub fn letter() -> Document {
    let mut list = Vec::new();
    for s in ["Директору", "ООО «Название компании»", "И. О. Фамилии"] {
        let mut p = tight(para(s));
        p.props.indent_left = Some(270.0);
        list.push(p);
    }
    list.push(para(""));
    list.push(tight(para(&format!("{}  № ____", today()))));
    list.push(tight(para("О чём письмо")));
    list.push(para(""));
    list.push(bold_line("Уважаемый Имя Отчество!", Align::Center));
    list.push(body("В первом абзаце напишите, зачем вы обращаетесь: одно-два предложения."));
    list.push(body("Дальше — подробности: факты, сроки, суммы, ссылки на договор и предыдущую переписку."));
    list.push(body("В конце — чего вы ждёте от получателя и к какому сроку."));
    list.push(para(""));
    list.push(para("С уважением,"));
    list.push(ends("Должность", "И. О. Фамилия"));
    list.push(para(""));
    let mut contact = Paragraph::new();
    add(&mut contact, "Исполнитель: Фамилия И. О., тел. +7 (000) 000-00-00", CharProps { size: Some(10.0), ..Default::default() });
    list.push(contact);
    paras(a4(), list)
}

/// A one-page résumé.
pub fn resume() -> Document {
    let mut b = vec![Block::Para(styled("Фамилия Имя", "Title")), Block::Para(para("Желаемая должность · город · +7 (000) 000-00-00 · почта@example.com"))];
    for (head, items) in [
        ("Опыт работы", vec![("Должность, компания", "2022 — настоящее время"), ("Должность, компания", "2018 — 2022")]),
        ("Образование", vec![("Университет, специальность", "2018")]),
        ("Навыки", vec![("Перечислите то, что важно для этой должности", "")]),
        ("О себе", vec![("Два-три предложения: чем вы полезны и что вам интересно", "")]),
    ] {
        b.push(Block::Para(styled(head, "Heading1")));
        for (what, when) in items {
            b.push(Block::Para(if when.is_empty() { para(what) } else { ends(what, when) }));
        }
    }
    finish(a4(), b)
}

/// A report with a title and sections.
pub fn report() -> Document {
    let mut d = a4();
    page_numbers(&mut d);
    let b = vec![
        Block::Para(styled("Название отчёта", "Title")),
        Block::Para(styled("Период или дата", "Subtitle")),
        Block::Para(styled("Главное", "Heading1")),
        Block::Para(body("Выводы в двух-трёх предложениях.")),
        Block::Para(styled("Что сделано", "Heading1")),
        Block::Para(body("Опишите задачи и результаты.")),
        Block::Para(styled("Показатели", "Heading1")),
        Block::Table(table(&[&["Показатель", "План", "Факт"], &["", "", ""], &["", "", ""], &["", "", ""]], 3)),
        Block::Para(styled("Что дальше", "Heading1")),
        Block::Para(body("Перечислите следующие шаги, сроки и ответственных.")),
    ];
    finish(d, b)
}

/// An internal memo.
pub fn memo() -> Document {
    let mut list = Vec::new();
    for s in ["Начальнику отдела", "И. О. Фамилии", "от должность, И. О. Фамилия"] {
        let mut p = tight(para(s));
        p.props.indent_left = Some(270.0);
        list.push(p);
    }
    list.push(para(""));
    list.push(bold_line("СЛУЖЕБНАЯ ЗАПИСКА", Align::Center));
    list.push(tight(para(&today())));
    list.push(tight(para("О чём записка")));
    list.push(para(""));
    list.push(body("Опишите ситуацию: что произошло или что требуется."));
    list.push(body("Прошу … (что нужно сделать и к какому сроку)."));
    list.push(para(""));
    list.push(ends("Должность", "И. О. Фамилия"));
    paras(a4(), list)
}

/// A supply contract to fill in.
pub fn contract() -> Document {
    let mut d = a4();
    page_numbers(&mut d);
    let mut b = vec![
        Block::Para(bold_line("ДОГОВОР ПОСТАВКИ № ____", Align::Center)),
        Block::Para(ends("г. ____________", &today())),
        Block::Para(body("____________________ (далее — Поставщик) в лице ____________________, действующего на основании ____________________, с одной стороны, и ____________________ (далее — Покупатель) в лице ____________________, действующего на основании ____________________, с другой стороны, заключили настоящий договор о нижеследующем.")),
    ];
    for (head, points) in [
        (
            "1. Предмет договора",
            ["1.1. Поставщик обязуется передать, а Покупатель — принять и оплатить товар согласно спецификации (Приложение № 1).", "1.2. Наименование, количество и цена товара указываются в спецификации."],
        ),
        ("2. Цена и порядок расчётов", ["2.1. Цена договора составляет ____________ рублей.", "2.2. Покупатель оплачивает товар в течение ____ рабочих дней со дня получения счёта."]),
        ("3. Поставка и приёмка", ["3.1. Срок поставки — ____ рабочих дней со дня оплаты.", "3.2. Покупатель проверяет количество и качество товара при приёмке и подписывает накладную."]),
        ("4. Ответственность сторон", ["4.1. За просрочку поставки или оплаты виновная сторона уплачивает пеню в размере ____ % за каждый день.", "4.2. Стороны освобождаются от ответственности при обстоятельствах непреодолимой силы."]),
        ("5. Заключительные положения", ["5.1. Договор действует со дня подписания до полного исполнения обязательств.", "5.2. Споры стороны решают переговорами, а при недостижении согласия — в суде."]),
    ] {
        b.push(Block::Para(bold_line(head, Align::Center)));
        for p in points {
            b.push(Block::Para(body(p)));
        }
    }
    b.push(Block::Para(bold_line("6. Реквизиты и подписи сторон", Align::Center)));
    b.push(Block::Table(table(
        &[&["Поставщик", "Покупатель"], &["Наименование:", "Наименование:"], &["Адрес:", "Адрес:"], &["Счёт:", "Счёт:"], &["Подпись: ______________", "Подпись: ______________"]],
        2,
    )));
    finish(d, b)
}
