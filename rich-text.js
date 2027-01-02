(function (window, document) {
    "use strict";

    const ALLOWED_TAGS = new Set([
        "P", "BR", "STRONG", "B", "EM", "I", "U", "S", "DEL", "STRIKE",
        "H1", "H2", "H3", "H4", "UL", "OL", "LI", "BLOCKQUOTE", "PRE", "CODE",
        "A", "IMG", "HR", "TABLE", "THEAD", "TBODY", "TFOOT", "TR", "TH", "TD", "CAPTION", "DIV", "SPAN"
    ]);
    const DROP_CONTENT_TAGS = new Set([
        "SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "FORM", "INPUT", "BUTTON",
        "TEXTAREA", "SELECT", "OPTION", "VIDEO", "AUDIO", "SOURCE", "SVG", "MATH",
        "TEMPLATE", "NOSCRIPT", "META", "LINK"
    ]);
    const textareas = new Map();
    const nativeValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");

    function escapeHtml(value) {
        return String(value ?? "").replace(/[&<>"']/g, (char) => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
        })[char]);
    }

    function safeUrl(value, allowMailto) {
        const raw = String(value ?? "").trim();
        if (!raw || /[\u0000-\u001f\u007f]/.test(raw)) return "";
        if (raw.startsWith("#") || raw.startsWith("/") && !raw.startsWith("//")) return raw;
        try {
            const parsed = new URL(raw, window.location.origin);
            const allowed = allowMailto ? ["http:", "https:", "mailto:"] : ["http:", "https:"];
            return allowed.includes(parsed.protocol) ? raw : "";
        } catch (_) {
            return "";
        }
    }

    function appendSafeNode(source, targetDocument, parent) {
        if (source.nodeType === Node.TEXT_NODE) {
            parent.appendChild(targetDocument.createTextNode(source.nodeValue || ""));
            return;
        }
        if (source.nodeType !== Node.ELEMENT_NODE) return;
        const tag = source.tagName.toUpperCase();
        if (DROP_CONTENT_TAGS.has(tag)) return;
        if (!ALLOWED_TAGS.has(tag)) {
            Array.from(source.childNodes).forEach((child) => appendSafeNode(child, targetDocument, parent));
            return;
        }

        const clean = targetDocument.createElement(tag.toLowerCase());
        if (tag === "A") {
            const href = safeUrl(source.getAttribute("href"), true);
            if (href) clean.setAttribute("href", href);
            const title = source.getAttribute("title");
            if (title) clean.setAttribute("title", title.slice(0, 240));
            clean.setAttribute("target", "_blank");
            clean.setAttribute("rel", "noopener noreferrer nofollow");
        } else if (tag === "IMG") {
            const src = safeUrl(source.getAttribute("src"), false);
            if (!src) return;
            clean.setAttribute("src", src);
            clean.setAttribute("loading", "lazy");
            clean.setAttribute("decoding", "async");
            for (const attr of ["alt", "title"]) {
                const value = source.getAttribute(attr);
                if (value) clean.setAttribute(attr, value.slice(0, 300));
            }
            for (const attr of ["width", "height"]) {
                const value = Number(source.getAttribute(attr));
                if (Number.isFinite(value) && value > 0 && value <= 2400) clean.setAttribute(attr, String(Math.round(value)));
            }
        } else if (tag === "TD" || tag === "TH") {
            for (const attr of ["colspan", "rowspan"]) {
                const value = Number(source.getAttribute(attr));
                if (Number.isInteger(value) && value >= 1 && value <= 20) clean.setAttribute(attr, String(value));
            }
        }
        const rawStyle = source.getAttribute("style") || "";
        const safeStyles = [];
        rawStyle.split(";").forEach((declaration) => {
            const split = declaration.split(":");
            if (split.length < 2) return;
            const property = split.shift().trim().toLowerCase();
            const value = split.join(":").trim();
            if (property === "text-align" && /^(left|right|center|justify)$/i.test(value)) safeStyles.push(`text-align:${value.toLowerCase()}`);
            if (property === "color" && (/^#[0-9a-f]{3,8}$/i.test(value) || /^rgba?\([0-9.,%\s]+\)$/i.test(value))) safeStyles.push(`color:${value}`);
        });
        if (safeStyles.length) clean.setAttribute("style", safeStyles.join(";"));

        Array.from(source.childNodes).forEach((child) => appendSafeNode(child, targetDocument, clean));
        parent.appendChild(clean);
    }

    function sanitizeHtml(input) {
        const raw = String(input ?? "");
        if (!raw) return "";
        const parsed = new DOMParser().parseFromString(raw, "text/html");
        const output = document.createElement("div");
        Array.from(parsed.body.childNodes).forEach((child) => appendSafeNode(child, document, output));
        return output.innerHTML;
    }

    function textToHtml(input) {
        const raw = String(input ?? "").replace(/\r\n?/g, "\n");
        if (!raw.trim()) return "";
        if (/<\s*(p|br|strong|b|em|i|u|h[2-4]|ul|ol|li|blockquote|pre|code|a|img|hr|table|div)\b/i.test(raw)) {
            return sanitizeHtml(raw);
        }
        return raw.split(/\n{2,}/).map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, "<br>")}</p>`).join("");
    }

    function toPlainText(input) {
        const clean = sanitizeHtml(textToHtml(input));
        const parsed = new DOMParser().parseFromString(clean, "text/html");
        return String(parsed.body.textContent || "").replace(/\s+/g, " ").trim();
    }

    function setNativeValue(textarea, value) {
        if (nativeValue?.set) nativeValue.set.call(textarea, String(value ?? ""));
        else textarea.setAttribute("value", String(value ?? ""));
    }

    function buildEditor(textarea) {
        if (!textarea || textarea.dataset.richInitialized === "true") return;
        textarea.dataset.richInitialized = "true";

        const shell = document.createElement("div");
        shell.className = "rich-editor-shell";
        shell.dataset.editorFor = textarea.id;

        const canvas = document.createElement("div");
        canvas.className = "rich-editor-canvas";
        canvas.contentEditable = "true";
        canvas.spellcheck = true;
        canvas.setAttribute("role", "textbox");
        canvas.setAttribute("aria-multiline", "true");
        canvas.setAttribute("aria-label", textarea.getAttribute("aria-label") || textarea.getAttribute("placeholder") || "Formatted content");
        canvas.dataset.placeholder = textarea.getAttribute("placeholder") || "Start writing...";
        canvas.style.cssText = "width:100%;min-height:120px;padding:.7rem 1rem;background:rgba(0,0,0,.4);border:1px solid var(--border-light);border-radius:8px;color:var(--text-primary);font:inherit;line-height:1.6;outline:none;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text;";
        
        const parent = textarea.parentNode;
        parent.insertBefore(shell, textarea);
        shell.append(canvas, textarea);
        textarea.hidden = true;
        textarea.setAttribute("aria-hidden", "true");
        textarea.tabIndex = -1;

        const setEditorValue = (value) => {
            const html = textToHtml(value);
            canvas.innerHTML = html;
            setNativeValue(textarea, sanitizeHtml(html));
        };
        const syncCanvasToSource = () => {
            const clean = sanitizeHtml(canvas.innerHTML);
            setNativeValue(textarea, clean);
            if (canvas.innerHTML !== clean) {
                const selection = window.getSelection();
                const hadFocus = document.activeElement === canvas;
                canvas.innerHTML = clean;
                if (hadFocus && selection) {
                    const range = document.createRange();
                    range.selectNodeContents(canvas);
                    range.collapse(false);
                    selection.removeAllRanges();
                    selection.addRange(range);
                }
            }
        };

        try {
            Object.defineProperty(textarea, "value", {
                configurable: true,
                enumerable: true,
                get() { return nativeValue.get.call(this); },
                set(value) {
                    nativeValue.set.call(this, String(value ?? ""));
                    if (this.__richEditor) this.__richEditor.setEditorValue(value);
                }
            });
        } catch (_) {
            // HeraRichText.setValue remains available as a fallback.
        }

        textarea.__richEditor = { shell, canvas, setEditorValue, getEditorValue: () => sanitizeHtml(canvas.innerHTML) };
        setEditorValue(nativeValue.get.call(textarea));

        canvas.addEventListener("input", syncCanvasToSource);
        canvas.addEventListener("blur", syncCanvasToSource);
        canvas.addEventListener("paste", () => queueMicrotask(syncCanvasToSource));

        const form = textarea.closest("form");
        if (form && !form.dataset.richResetBound) {
            form.dataset.richResetBound = "true";
            form.addEventListener("reset", () => {
                queueMicrotask(() => {
                    form.querySelectorAll("textarea[data-richtext='true']").forEach((field) => {
                        const editor = field.__richEditor;
                        if (editor) editor.setEditorValue(field.defaultValue || "");
                    });
                });
            });
        }
        textareas.set(textarea.id, textarea);
    }

    function initEditors(root) {
        const scope = root || document;
        scope.querySelectorAll("textarea[data-richtext='true']").forEach(buildEditor);
    }

    function setValue(id, value) {
        const textarea = textareas.get(id) || document.getElementById(id);
        if (!textarea) return;
        textarea.value = String(value ?? "");
        if (textarea.__richEditor) textarea.__richEditor.setEditorValue(value);
    }

    function getValue(id) {
        const textarea = textareas.get(id) || document.getElementById(id);
        if (!textarea) return "";
        return sanitizeHtml(textarea.value || "");
    }

    window.HeraRichText = {
        sanitizeHtml,
        textToHtml,
        toPlainText,
        initEditors,
        setValue,
        getValue,
        escapeHtml
    };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => initEditors());
    } else {
        initEditors();
    }
})(window, document);
