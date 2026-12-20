(function (window, document) {
    "use strict";

    if (window.HeraFormClipboard) return;

    const FIELD_SELECTOR = [
        'input:not([type="hidden"]):not([type="file"]):not([type="password"]):not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]):not([type="range"])',
        'textarea:not(.rich-editor-source)',
        'select',
        '[contenteditable="true"]'
    ].join(",");
    const SENSITIVE = /password|passwd|secret|token|api.?key|private.?key|authorization|session.?key/i;
    let observerStarted = false;
    let toastTimer = 0;

    function isSensitive(field) {
        const type = String(field.type || "").toLowerCase();
        const meta = [field.id, field.name, field.getAttribute("autocomplete"), field.getAttribute("data-sensitive")]
            .filter(Boolean).join(" ");
        return type === "password" || field.hasAttribute("data-sensitive") || SENSITIVE.test(meta);
    }

    function isCopyable(field) {
        if (!field || field.nodeType !== 1 || field.disabled || isSensitive(field)) return false;
        if (field.matches('input[type="hidden"],input[type="file"],input[type="checkbox"],input[type="radio"],input[type="submit"],input[type="button"],input[type="reset"],input[type="image"],input[type="range"]')) return false;
        if (field.matches("textarea.rich-editor-source")) return false;
        if (field.closest(".rich-editor-shell") && field.tagName === "TEXTAREA") return false;
        return true;
    }

    function languageLabels() {
        const lang = String(document.documentElement.lang || "id").toLowerCase();
        const english = document.body?.classList.contains("lang-en") || (lang.startsWith("en") && !document.body?.classList.contains("lang-id"));
        return english
            ? { copy: "Copy", paste: "Paste", copyForm: "Copy form", empty: "There is no content to copy.", copied: "Content copied.", pasted: "Clipboard content pasted.", pasteDenied: "Clipboard access was blocked. Use Ctrl+V or Cmd+V.", pasteNoMatch: "Clipboard text does not match an available option.", failed: "Could not access the clipboard." }
            : { copy: "Salin", paste: "Tempel", copyForm: "Salin Form", empty: "Tidak ada konten untuk disalin.", copied: "Konten berhasil disalin.", pasted: "Konten clipboard berhasil ditempel.", pasteDenied: "Akses clipboard diblokir. Gunakan Ctrl+V atau Cmd+V.", pasteNoMatch: "Teks clipboard tidak cocok dengan pilihan yang tersedia.", failed: "Clipboard tidak dapat diakses." };
    }

    function toast(message) {
        let region = document.getElementById("hera-clip-live-region");
        if (!region) {
            region = document.createElement("div");
            region.id = "hera-clip-live-region";
            region.className = "hera-clip-live-region";
            region.setAttribute("role", "status");
            region.setAttribute("aria-live", "polite");
            document.body.appendChild(region);
        }
        region.textContent = message;
        region.classList.add("is-visible");
        window.clearTimeout(toastTimer);
        toastTimer = window.setTimeout(() => region.classList.remove("is-visible"), 1900);
    }

    function fieldLabel(field, index) {
        if (field.id) {
            const label = document.querySelector(`label[for="${CSS.escape(field.id)}"]`);
            if (label?.textContent.trim()) return label.textContent.trim().replace(/\s+/g, " ");
        }
        const aria = field.getAttribute("aria-label");
        if (aria) return aria.trim();
        const wrappingLabel = field.closest("label");
        if (wrappingLabel?.textContent.trim()) return wrappingLabel.textContent.trim().replace(/\s+/g, " ");
        const prior = field.previousElementSibling;
        if (prior && /^(LABEL|SPAN|STRONG|B)$/i.test(prior.tagName) && prior.textContent.trim()) {
            return prior.textContent.trim().replace(/\s+/g, " ");
        }
        return field.id || field.name || `Field ${index + 1}`;
    }

    function getFieldValue(field) {
        if (field.matches("select")) {
            if (field.multiple) return Array.from(field.selectedOptions).map(option => option.textContent.trim()).join("\n");
            const option = field.selectedOptions?.[0];
            return option ? option.textContent.trim() : String(field.value ?? "");
        }
        if (field.isContentEditable) return String(field.innerText || field.textContent || "").replace(/\u00a0/g, " ").trim();
        return String(field.value ?? "");
    }

    function fallbackCopy(text) {
        const temp = document.createElement("textarea");
        temp.value = String(text);
        temp.setAttribute("readonly", "");
        temp.style.position = "fixed";
        temp.style.left = "-9999px";
        temp.style.top = "0";
        temp.style.opacity = "0";
        document.body.appendChild(temp);
        temp.focus();
        temp.select();
        temp.setSelectionRange(0, temp.value.length);
        let ok = false;
        try { ok = document.execCommand("copy"); } catch (_) { ok = false; }
        temp.remove();
        return ok;
    }

    async function copyText(text, sourceButton) {
        const value = String(text ?? "");
        const labels = languageLabels();
        if (!value.trim()) {
            toast(labels.empty);
            return false;
        }
        let ok = false;
        try {
            if (navigator.clipboard?.writeText && window.isSecureContext) {
                await navigator.clipboard.writeText(value);
                ok = true;
            } else {
                ok = fallbackCopy(value);
            }
        } catch (_) {
            ok = fallbackCopy(value);
        }
        if (!ok) {
            toast(labels.failed);
            return false;
        }
        if (sourceButton) {
            const original = sourceButton.innerHTML;
            sourceButton.innerHTML = "✓";
            sourceButton.classList.add("is-copied");
            window.setTimeout(() => {
                if (sourceButton.isConnected) {
                    sourceButton.innerHTML = original;
                    sourceButton.classList.remove("is-copied");
                }
            }, 1100);
        }
        toast(labels.copied);
        return true;
    }

    function dispatchFieldEvents(field) {
        field.dispatchEvent(new Event("input", { bubbles: true }));
        field.dispatchEvent(new Event("change", { bubbles: true }));
    }

    function sanitizeClipboardHtml(rawHtml) {
        const allowedTags = new Set(["P", "BR", "STRONG", "B", "EM", "I", "U", "S", "DEL", "STRIKE", "H1", "H2", "H3", "H4", "UL", "OL", "LI", "BLOCKQUOTE", "PRE", "CODE", "A", "IMG", "HR", "TABLE", "THEAD", "TBODY", "TFOOT", "TR", "TH", "TD", "CAPTION", "DIV", "SPAN"]);
        const dropTags = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "SVG", "VIDEO", "AUDIO", "FORM", "INPUT", "BUTTON", "TEXTAREA", "SELECT", "OPTION", "META", "LINK"]);
        const parsed = new DOMParser().parseFromString(String(rawHtml || ""), "text/html");
        const output = document.createElement("div");
        const appendClean = (source, parent) => {
            if (source.nodeType === Node.TEXT_NODE) {
                parent.appendChild(document.createTextNode(source.nodeValue || ""));
                return;
            }
            if (source.nodeType !== Node.ELEMENT_NODE) return;
            const tag = source.tagName.toUpperCase();
            if (dropTags.has(tag)) return;
            if (!allowedTags.has(tag)) {
                Array.from(source.childNodes).forEach(child => appendClean(child, parent));
                return;
            }
            const clean = document.createElement(tag.toLowerCase());
            if (tag === "A") {
                const href = String(source.getAttribute("href") || "").trim();
                try {
                    const parsedUrl = new URL(href, window.location.origin);
                    if (["http:", "https:", "mailto:"].includes(parsedUrl.protocol)) clean.setAttribute("href", href);
                } catch (_) { /* Ignore unsafe or malformed links. */ }
                clean.setAttribute("target", "_blank");
                clean.setAttribute("rel", "noopener noreferrer nofollow");
            } else if (tag === "IMG") {
                const src = String(source.getAttribute("src") || "").trim();
                try {
                    const parsedUrl = new URL(src, window.location.origin);
                    if (!["http:", "https:"].includes(parsedUrl.protocol)) return;
                    clean.setAttribute("src", src);
                } catch (_) { return; }
                for (const attr of ["alt", "title"]) {
                    const value = source.getAttribute(attr);
                    if (value) clean.setAttribute(attr, value.slice(0, 300));
                }
                clean.setAttribute("loading", "lazy");
            } else if (tag === "TD" || tag === "TH") {
                for (const attr of ["colspan", "rowspan"]) {
                    const value = Number(source.getAttribute(attr));
                    if (Number.isInteger(value) && value >= 1 && value <= 20) clean.setAttribute(attr, String(value));
                }
            }
            const rawStyle = source.getAttribute("style") || "";
            const safeStyles = [];
            rawStyle.split(";").forEach(declaration => {
                const parts = declaration.split(":");
                if (parts.length < 2) return;
                const property = parts.shift().trim().toLowerCase();
                const value = parts.join(":").trim();
                if (property === "text-align" && /^(left|right|center|justify)$/i.test(value)) safeStyles.push(`text-align:${value.toLowerCase()}`);
                if (property === "color" && (/^#[0-9a-f]{3,8}$/i.test(value) || /^rgba?\([0-9.,%\s]+\)$/i.test(value))) safeStyles.push(`color:${value}`);
            });
            if (safeStyles.length) clean.setAttribute("style", safeStyles.join(";"));
            Array.from(source.childNodes).forEach(child => appendClean(child, clean));
            parent.appendChild(clean);
        };
        Array.from(parsed.body.childNodes).forEach(child => appendClean(child, output));
        return output.innerHTML;
    }

    async function readClipboardPayload() {
        const payload = { text: "", html: "" };
        if (!navigator.clipboard || !window.isSecureContext) throw new Error("Clipboard access unavailable");
        if (navigator.clipboard.read) {
            try {
                const items = await navigator.clipboard.read();
                for (const item of items) {
                    if (item.types.includes("text/html")) {
                        payload.html = await (await item.getType("text/html")).text();
                    }
                    if (item.types.includes("text/plain")) {
                        payload.text = await (await item.getType("text/plain")).text();
                    }
                    if (payload.html || payload.text) break;
                }
            } catch (_) { /* Fall back to readText for browsers with restricted rich clipboard access. */ }
        }
        if (!payload.text && navigator.clipboard.readText) payload.text = await navigator.clipboard.readText();
        return payload;
    }

    async function pasteInto(field, sourceButton) {
        const labels = languageLabels();
        let clipboard;
        try {
            clipboard = await readClipboardPayload();
        } catch (_) {
            field.focus();
            toast(labels.pasteDenied);
            return false;
        }
        const text = String(clipboard.text || "");
        if (field.isContentEditable && clipboard.html) {
            const safeHtml = sanitizeClipboardHtml(clipboard.html);
            if (safeHtml) {
                field.focus();
                let inserted = false;
                try { inserted = document.execCommand("insertHTML", false, safeHtml); } catch (_) { inserted = false; }
                if (!inserted) {
                    const template = document.createElement("template");
                    template.innerHTML = safeHtml;
                    const selection = window.getSelection();
                    if (selection && selection.rangeCount) {
                        const range = selection.getRangeAt(0);
                        range.deleteContents();
                        range.insertNode(template.content);
                        range.collapse(false);
                        selection.removeAllRanges();
                        selection.addRange(range);
                    } else {
                        field.appendChild(template.content);
                    }
                }
            } else if (text) {
                field.focus();
                document.execCommand("insertText", false, text);
            }
        } else if (!text) {
            toast(labels.empty);
            return false;
        }
        if (field.matches("select")) {
            const candidate = Array.from(field.options).find(option =>
                option.value.trim() === text.trim() || option.textContent.trim() === text.trim()
            );
            if (!candidate) {
                toast(labels.pasteNoMatch);
                return false;
            }
            field.value = candidate.value;
        } else if (field.isContentEditable && !clipboard.html) {
            field.focus();
            let inserted = false;
            try { inserted = document.execCommand("insertText", false, text); } catch (_) { inserted = false; }
            if (!inserted) {
                const selection = window.getSelection();
                if (selection && selection.rangeCount) {
                    const range = selection.getRangeAt(0);
                    range.deleteContents();
                    range.insertNode(document.createTextNode(text));
                    range.collapse(false);
                    selection.removeAllRanges();
                    selection.addRange(range);
                } else {
                    field.appendChild(document.createTextNode(text));
                }
            }
        } else if (!field.isContentEditable) {
            field.focus();
            const isTextarea = field.tagName === "TEXTAREA";
            const rangeSupportedInputTypes = new Set(["text", "search", "tel", "url", "password"]);
            const supportsTextRange = isTextarea || (field.tagName === "INPUT" && rangeSupportedInputTypes.has(String(field.type || "text").toLowerCase()));
            if (supportsTextRange && typeof field.setRangeText === "function") {
                const start = typeof field.selectionStart === "number" ? field.selectionStart : String(field.value || "").length;
                const end = typeof field.selectionEnd === "number" ? field.selectionEnd : String(field.value || "").length;
                field.setRangeText(text, start, end, "end");
            } else {
                field.value = text;
            }
        }
        dispatchFieldEvents(field);
        if (sourceButton) {
            const original = sourceButton.innerHTML;
            sourceButton.innerHTML = "✓";
            window.setTimeout(() => { if (sourceButton.isConnected) sourceButton.innerHTML = original; }, 900);
        }
        toast(labels.pasted);
        return true;
    }

    function makeButton(action) {
        const labels = languageLabels();
        const button = document.createElement("button");
        button.type = "button";
        button.className = "hera-clip-btn";
        button.dataset.heraClipAction = action;
        button.title = action === "copy" ? labels.copy : labels.paste;
        button.setAttribute("aria-label", button.title);
        // Keep the caret/selection in the field while pressing a clipboard control.
        button.addEventListener("mousedown", event => event.preventDefault());
        button.innerHTML = action === "copy"
            ? `<span aria-hidden="true">⧉</span><span class="hera-clip-label"><span class="lang-en">Copy</span><span class="lang-id">Salin</span></span>`
            : `<span aria-hidden="true">⇩</span><span class="hera-clip-label"><span class="lang-en">Paste</span><span class="lang-id">Tempel</span></span>`;
        return button;
    }

    function makeActions(field) {
        const actions = document.createElement("span");
        actions.className = "hera-clip-actions";
        const copy = makeButton("copy");
        const paste = makeButton("paste");
        if (field.readOnly) paste.disabled = true;
        copy.dataset.heraClipTarget = field.id || "";
        paste.dataset.heraClipTarget = field.id || "";
        actions.append(copy, paste);
        return actions;
    }

    function enhanceRichEditor(canvas) {
        const shell = canvas.closest(".rich-editor-shell");
        const toolbar = shell?.querySelector(".rich-editor-toolbar");
        if (!shell || !toolbar || toolbar.querySelector(".hera-rich-clip-actions")) return;
        const actions = document.createElement("span");
        actions.className = "hera-rich-clip-actions";
        const copy = makeButton("copy");
        const paste = makeButton("paste");
        copy.dataset.heraClipRichTarget = canvas.id || shell.dataset.editorFor || "";
        paste.dataset.heraClipRichTarget = canvas.id || shell.dataset.editorFor || "";
        actions.append(copy, paste);
        toolbar.appendChild(actions);
    }

    function enhanceField(field) {
        if (!isCopyable(field) || field.dataset.heraClipReady === "true") return;
        if (field.isContentEditable && field.closest(".rich-editor-shell")) {
            field.dataset.heraClipReady = "true";
            enhanceRichEditor(field);
            return;
        }
        if (field.closest(".hera-clip-wrap")) return;

        const parent = field.parentNode;
        if (!parent) return;
        const wrapper = document.createElement("div");
        wrapper.className = "hera-clip-wrap";
        wrapper.dataset.heraClipWrap = "true";
        parent.insertBefore(wrapper, field);
        wrapper.appendChild(field);
        wrapper.appendChild(makeActions(field));
        field.dataset.heraClipReady = "true";
    }

    function collectFormFields(form) {
        return Array.from(form.querySelectorAll(FIELD_SELECTOR)).filter(field =>
            isCopyable(field) && !field.matches('input[type="checkbox"],input[type="radio"]')
        );
    }

    function enhanceForm(form) {
        if (!(form instanceof HTMLFormElement) || form.dataset.heraClipFormReady === "true" || form.hasAttribute("data-no-form-copy")) return;
        const fields = collectFormFields(form);
        if (fields.length < 2) return;
        const toolbar = document.createElement("div");
        toolbar.className = "hera-form-clip-toolbar";
        toolbar.dataset.heraFormClipToolbar = "true";
        const button = makeButton("copy-form");
        const labels = languageLabels();
        button.innerHTML = `<span aria-hidden="true">▤</span><span><span class="lang-en">Copy form</span><span class="lang-id">Salin Form</span></span>`;
        button.title = labels.copyForm;
        button.setAttribute("aria-label", labels.copyForm);
        toolbar.appendChild(button);
        form.insertBefore(toolbar, form.firstChild);
        form.dataset.heraClipFormReady = "true";
    }

    function enhance(root) {
        if (!root) return;
        if (root.matches?.(FIELD_SELECTOR)) enhanceField(root);
        root.querySelectorAll?.(FIELD_SELECTOR).forEach(enhanceField);
        if (root.matches?.("form")) enhanceForm(root);
        root.querySelectorAll?.("form").forEach(enhanceForm);
        // Rich-text editors may have been initialized after the first scan.
        root.querySelectorAll?.(".rich-editor-canvas[contenteditable='true']").forEach(enhanceRichEditor);
    }

    function getFormText(form) {
        const fields = collectFormFields(form);
        const rows = [];
        fields.forEach((field, index) => {
            const value = getFieldValue(field);
            if (value.trim()) rows.push(`${fieldLabel(field, index)}: ${value}`);
        });
        form.querySelectorAll('input[type="checkbox"],input[type="radio"]').forEach((field, index) => {
            if (isSensitive(field)) return;
            const label = fieldLabel(field, index);
            const checked = field.checked ? (document.body.classList.contains("lang-en") ? "Yes" : "Ya") : (document.body.classList.contains("lang-en") ? "No" : "Tidak");
            rows.push(`${label}: ${checked}`);
        });
        return rows.join("\n\n");
    }

    function getTargetFromButton(button) {
        const wrap = button.closest(".hera-clip-wrap");
        if (wrap) return wrap.querySelector("input,textarea,select,[contenteditable='true']");
        const shell = button.closest(".rich-editor-shell");
        if (shell) return shell.querySelector(".rich-editor-canvas[contenteditable='true']");
        const id = button.dataset.heraClipTarget || button.dataset.heraClipRichTarget;
        return id ? document.getElementById(id) : null;
    }

    document.addEventListener("click", async function (event) {
        const button = event.target.closest("[data-hera-clip-action]");
        if (!button) return;
        event.preventDefault();
        event.stopPropagation();
        const action = button.dataset.heraClipAction;
        if (action === "copy-form") {
            const form = button.closest("form");
            if (form) await copyText(getFormText(form), button);
            return;
        }
        const field = getTargetFromButton(button);
        if (!field) return;
        if (action === "copy") {
            if (field.isContentEditable && field.innerHTML) {
                const html = field.innerHTML;
                const plain = getFieldValue(field);
                try {
                    if (navigator.clipboard?.write && window.ClipboardItem && window.isSecureContext) {
                        await navigator.clipboard.write([new ClipboardItem({
                            "text/plain": new Blob([plain], { type: "text/plain" }),
                            "text/html": new Blob([html], { type: "text/html" })
                        })]);
                        toast(languageLabels().copied);
                    } else {
                        await copyText(plain, button);
                    }
                } catch (_) {
                    await copyText(plain, button);
                }
            } else {
                await copyText(getFieldValue(field), button);
            }
        } else if (action === "paste") {
            await pasteInto(field, button);
        }
    });

    function startObserver() {
        if (observerStarted || !document.body) return;
        observerStarted = true;
        enhance(document.body);
        const observer = new MutationObserver(records => {
            for (const record of records) {
                record.addedNodes.forEach(node => {
                    if (node.nodeType === 1) enhance(node);
                });
            }
        });
        observer.observe(document.body, { childList: true, subtree: true });
    }

    window.HeraFormClipboard = {
        copyText,
        toast,
        enhance,
        version: "20261220-1"
    };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", startObserver, { once: true });
    } else {
        startObserver();
    }
})(window, document);
