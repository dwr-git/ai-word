//! AI Текст: what the page hands the editor besides documents. Our file (studio/bridge/studio_bridge.rs), copied into
//! `apps/wordcraft-web/src/` by `studio/build/prepare.py`; the upstream sources stay untouched.
//!
//! Installs `window.__aiwordNative` for the assistant panel (`studio/web/studio.js`):
//! - `addFont(name, bytes)` adds a font file for this visit (the organisation's fonts and the metric twins of
//!   Microsoft's); returns the families it brought, one per line, or an empty string.
//! - `addDictionary(lang, aff, dic)` installs a Hunspell dictionary (`ru`); returns whether it was taken.

use wasm_bindgen::{JsCast as _, JsValue, closure::Closure};

/// Hands a copy with formatting to the page (`window.__aiwordCopy(text, html)`); false when it can't take it.
pub fn copy_rich(text: &str, html: &str) -> bool {
    let Some(window) = web_sys::window() else { return false };
    let Ok(f) = js_sys::Reflect::get(&window, &JsValue::from_str("__aiwordCopy")) else { return false };
    let Some(f) = f.dyn_ref::<js_sys::Function>() else { return false };
    f.call2(&JsValue::NULL, &JsValue::from_str(text), &JsValue::from_str(html)).is_ok_and(|r| r.is_truthy())
}

/// The largest font file taken from the page.
const MAX_FONT_BYTES: u32 = 64 << 20;

/// Installs `window.__aiwordNative`.
pub fn install(ctx: egui::Context) {
    let Some(window) = web_sys::window() else { return };
    let font_ctx = ctx.clone();
    let add_font = Closure::<dyn FnMut(String, js_sys::Uint8Array) -> String>::new(move |name: String, bytes: js_sys::Uint8Array| {
        if bytes.length() == 0 || bytes.length() > MAX_FONT_BYTES {
            return String::new();
        }
        match wordcraft_fonts::FontDb::global().install_font(&name, &bytes.to_vec()) {
            Ok(installed) => {
                font_ctx.request_repaint();
                installed.font.families().join("\n")
            }
            Err(e) => {
                log::info!("font {name}: {e}");
                String::new()
            }
        }
    });
    let add_dictionary = Closure::<dyn FnMut(String, String, String) -> bool>::new(move |lang: String, aff: String, dic: String| {
        if lang != "ru" {
            return false;
        }
        match wordcraft_engine::proof::ru::install_dictionary(&aff, &dic) {
            Ok(()) => {
                ctx.request_repaint();
                true
            }
            Err(e) => {
                log::warn!("dictionary {lang}: {e}");
                false
            }
        }
    });
    // The ribbon's and the menu's Paste: the page reads the clipboard and runs the command with what it finds.
    wordcraft_ui_egui::system_clipboard::page::on_ask(|id: &str| {
        let Some(window) = web_sys::window() else { return };
        if let Ok(f) = js_sys::Reflect::get(&window, &JsValue::from_str("__aiwordPaste"))
            && let Some(f) = f.dyn_ref::<js_sys::Function>()
        {
            let _ = f.call1(&JsValue::NULL, &JsValue::from_str(id));
        }
    });
    let api = js_sys::Object::new();
    let _ = js_sys::Reflect::set(&api, &JsValue::from_str("addFont"), add_font.as_ref().unchecked_ref());
    let _ = js_sys::Reflect::set(&api, &JsValue::from_str("addDictionary"), add_dictionary.as_ref().unchecked_ref());
    let _ = js_sys::Reflect::set(&window, &JsValue::from_str("__aiwordNative"), &api);
    // The page lives as long as the app: the closures are never dropped.
    add_font.forget();
    add_dictionary.forget();
}
