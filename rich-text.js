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

    function makeToolbarButton(icon, label, command, action) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "rich-editor-tool";
        button.title = label;
        button.setAttribute("aria-label", label);
        if (command) button.dataset.command = command;
        if (action) button.dataset.action = action;
        if (icon === "HTML") button.textContent = "HTML";
        else button.innerHTML = `<i class="fa-solid ${icon}" aria-hidden="true"></i>`;
        button.addEventListener("mousedown", (event) => event.preventDefault());
        return button;
    }

    function buildEditor(textarea) {
        if (!textarea || textarea.dataset.richInitialized === "true") return;
        textarea.dataset.richInitialized = "true";
        const shell = document.createElement("div");
        shell.className = "rich-editor-shell";
        shell.dataset.editorFor = textarea.id;
        const toolbar = document.createElement("div");
        toolbar.className = "rich-editor-toolbar";
        toolbar.setAttribute("role", "toolbar");
        toolbar.setAttribute("aria-label", "Rich text formatting tools");

        const groups = [
            [makeToolbarButton("fa-bold", "Bold", "bold"), makeToolbarButton("fa-italic", "Italic", "italic"), makeToolbarButton("fa-underline", "Underline", "underline"), makeToolbarButton("fa-strikethrough", "Strikethrough", "strikeThrough")],
            [makeToolbarButton("fa-heading", "Heading 2", null, "h2"), makeToolbarButton("H3", "Heading 3", null, "h3"), makeToolbarButton("fa-paragraph", "Paragraph", null, "paragraph"), makeToolbarButton("fa-palette", "Text color", null, "color")],
            [makeToolbarButton("fa-list-ul", "Bulleted list", "insertUnorderedList"), makeToolbarButton("fa-list-ol", "Numbered list", "insertOrderedList"), makeToolbarButton("fa-quote-left", "Quote", null, "quote"), makeToolbarButton("fa-code", "Code block", null, "code"), makeToolbarButton("fa-align-left", "Align left", "justifyLeft"), makeToolbarButton("fa-align-center", "Align center", "justifyCenter"), makeToolbarButton("fa-align-right", "Align right", "justifyRight")],
            [makeToolbarButton("fa-link", "Insert link", null, "link"), makeToolbarButton("fa-link-slash", "Remove link", "unlink"), makeToolbarButton("fa-image", "Insert image by URL", null, "image"), makeToolbarButton("fa-table", "Insert table", null, "table"), makeToolbarButton("fa-minus", "Horizontal line", "insertHorizontalRule")],
            [makeToolbarButton("fa-rotate-left", "Undo", "undo"), makeToolbarButton("fa-rotate-right", "Redo", "redo"), makeToolbarButton("fa-eraser", "Clear formatting", "removeFormat"), makeToolbarButton("HTML", "HTML source", null, "source"), makeToolbarButton("fa-eye", "Preview", null, "preview")]
        ];
        groups.forEach((buttons, index) => {
            const group = document.createElement("span");
            group.className = "rich-editor-tool-group";
            buttons.forEach((button) => group.appendChild(button));
            toolbar.appendChild(group);
            if (index < groups.length - 1) {
                const separator = document.createElement("span");
                separator.className = "rich-editor-separator";
                separator.setAttribute("aria-hidden", "true");
                toolbar.appendChild(separator);
            }
        });

        const canvas = document.createElement("div");
        canvas.className = "rich-editor-canvas";
        canvas.contentEditable = "true";
        canvas.spellcheck = true;
        canvas.setAttribute("role", "textbox");
        canvas.setAttribute("aria-multiline", "true");
        canvas.dataset.placeholder = textarea.getAttribute("placeholder") || "Start writing...";

        const preview = document.createElement("div");
        preview.className = "rich-editor-preview rich-content";
        preview.hidden = true;

        const parent = textarea.parentNode;
        parent.insertBefore(shell, textarea);
        shell.append(toolbar, canvas, preview, textarea);
        textarea.classList.add("rich-editor-source");
        textarea.setAttribute("aria-label", `${textarea.id} HTML source`);

        const setEditorValue = (value) => {
            const html = textToHtml(value);
            canvas.innerHTML = html;
            setNativeValue(textarea, html);
        };
        const getEditorValue = () => sanitizeHtml(textarea.value || canvas.innerHTML);
        const syncCanvasToSource = () => setNativeValue(textarea, canvas.innerHTML);
        const setMode = (mode) => {
            shell.classList.toggle("source-mode", mode === "source");
            shell.classList.toggle("preview-mode", mode === "preview");
            if (mode === "preview") preview.innerHTML = sanitizeHtml(textarea.value || canvas.innerHTML);
            if (mode === "editor") {
                canvas.innerHTML = textToHtml(textarea.value);
                canvas.focus();
            }
        };

        const originalDescriptor = nativeValue;
        try {
            Object.defineProperty(textarea, "value", {
                configurable: true,
                enumerable: true,
                get() { return originalDescriptor.get.call(this); },
                set(value) {
                    originalDescriptor.set.call(this, String(value ?? ""));
                    if (this.__richEditor) this.__richEditor.setEditorValue(value);
                }
            });
        } catch (_) {
            // The explicit HeraRichText.setValue helper remains available if a browser blocks the override.
        }

        textarea.__richEditor = { shell, toolbar, canvas, preview, setEditorValue, getEditorValue, setMode };
        setEditorValue(nativeValue.get.call(textarea));

        canvas.addEventListener("input", syncCanvasToSource);
        canvas.addEventListener("blur", syncCanvasToSource);
        textarea.addEventListener("input", () => {
            if (shell.classList.contains("source-mode")) {
                preview.innerHTML = sanitizeHtml(textarea.value);
            }
        });

        toolbar.addEventListener("click", (event) => {
            const button = event.target.closest("button");
            if (!button) return;
            const command = button.dataset.command;
            const action = button.dataset.action;
            if (action === "source") {
                setMode(shell.classList.contains("source-mode") ? "editor" : "source");
                return;
            }
            if (action === "preview") {
                setMode(shell.classList.contains("preview-mode") ? "editor" : "preview");
                return;
            }
            canvas.focus();
            if (command) {
                document.execCommand(command, false, null);
            } else if (action === "h2" || action === "h3") {
                document.execCommand("formatBlock", false, action);
            } else if (action === "paragraph") {
                document.execCommand("formatBlock", false, "p");
            } else if (action === "quote") {
                document.execCommand("formatBlock", false, "blockquote");
            } else if (action === "code") {
                document.execCommand("formatBlock", false, "pre");
            } else if (action === "link") {
                const url = window.prompt("Enter link URL (https://...):", "https://");
                if (url) {
                    const safe = safeUrl(url, true);
                    if (!safe) { window.alert("Only http, https, and mailto links are allowed."); return; }
                    const selection = String(window.getSelection()?.toString() || "");
                    if (selection) document.execCommand("createLink", false, safe);
                    else document.execCommand("insertHTML", false, `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer">${escapeHtml(safe)}</a>`);
                }
            } else if (action === "image") {
                const url = window.prompt("Enter direct image URL (https://...):", "https://");
                if (url) {
                    const safe = safeUrl(url, false);
                    if (!safe) { window.alert("Images must use an http or https URL."); return; }
                    const alt = window.prompt("Image description (alt text):", "Addon screenshot") || "";
                    document.execCommand("insertHTML", false, `<img src="${escapeHtml(safe)}" alt="${escapeHtml(alt)}" loading="lazy">`);
                }
            } else if (action === "table") {
                document.execCommand("insertHTML", false, "<table><tbody><tr><th>Header 1</th><th>Header 2</th></tr><tr><td>Content</td><td>Content</td></tr></tbody></table><p><br></p>");
            } else if (action === "color") {
                const color = window.prompt("Text color (hex, for example #a5b4fc):", "#a5b4fc");
                if (color && /^#[0-9a-f]{3,8}$/i.test(color.trim())) {
                    const selection = window.getSelection();
                    if (selection && selection.rangeCount && !selection.isCollapsed) {
                        const range = selection.getRangeAt(0);
                        const span = document.createElement("span");
                        span.style.color = color.trim();
                        span.appendChild(range.extractContents());
                        range.insertNode(span);
                        selection.removeAllRanges();
                    }
                } else if (color) {
                    window.alert("Use a hex color such as #a5b4fc.");
                }
            }
            syncCanvasToSource();
        });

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
