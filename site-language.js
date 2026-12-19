/* Heraclaus Studio — shared bilingual state for every page. */
(function () {
    "use strict";
    const KEY = "heraclaus_lang";
    const normalize = (value) => String(value || "").toLowerCase() === "en" ? "en" : "id";
    const read = () => {
        try { return normalize(localStorage.getItem(KEY)); }
        catch (_) { return "id"; }
    };
    let current = read();
    let lastBodyLang = current;

    function syncBody(lang) {
        const next = normalize(lang);
        document.documentElement.lang = next;
        if (document.body) {
            const hasExpected = document.body.classList.contains("lang-" + next);
            const hasOther = document.body.classList.contains("lang-" + (next === "en" ? "id" : "en"));
            if (!hasExpected || hasOther) {
                document.body.classList.remove("lang-id", "lang-en");
                document.body.classList.add("lang-" + next);
            }
        }
        return next;
    }

    function syncSelects(lang) {
        const next = normalize(lang);
        document.querySelectorAll("select").forEach(select => {
            select.classList.add("hera-select");
            if (!select.dataset.heraUiReady) {
                select.dataset.heraUiReady = "1";
                if (!select.hasAttribute("aria-label") && select.labels && select.labels.length) {
                    const label = select.labels[0].textContent.trim();
                    if (label) select.setAttribute("aria-label", label);
                }
            }
            select.querySelectorAll("option[data-en][data-id]").forEach(option => {
                const label = next === "en" ? option.dataset.en : option.dataset.id;
                if (label !== undefined) option.textContent = label;
            });
        });
    }

    function apply(lang, persist) {
        current = normalize(lang);
        syncBody(current);
        lastBodyLang = current;
        if (persist !== false) {
            try { localStorage.setItem(KEY, current); } catch (_) {}
        }
        syncSelects(current);
        return current;
    }

    function safeCall(name, args) {
        try {
            const fn = window[name];
            if (typeof fn === "function") return fn.apply(window, args || []);
        } catch (error) {
            console.warn("Language refresh failed for " + name + ":", error);
        }
        return undefined;
    }

    // Re-render only page-specific dynamic sections. Each call is isolated so
    // a failure in one component cannot prevent the rest of the page updating.
    function refreshPage(lang, deep) {
        apply(lang, false);
        safeCall("applyIndexLang");
        safeCall("applyPayLang");
        safeCall("applyToolsLang");
        safeCall("setLanguage", [lang]);
        safeCall("updatePrices", [lang]);
        safeCall("updateDynamicTexts");
        safeCall("updateVoucherCurrencyLabels");
        safeCall("updateSelectTexts");
        safeCall("applyAdminDocsLang");
        safeCall("applyArrayLang");
        safeCall("updatePortfolioSelectTexts");
        safeCall("renderCarousel");
        safeCall("renderCatalog");
        safeCall("renderCart");
        safeCall("renderSummary");
        if (typeof window.renderPortfolio === "function") {
            const activeFilter = document.querySelector('.filter-btn.active')?.getAttribute('data-filter') || 'all';
            safeCall("renderPortfolio", [activeFilter]);
            safeCall("renderAdminTable");
        }
        // Admin/member sections contain database-backed text. Re-fetching only
        // on external-tab changes prevents stale language in an already-open tab.
        if (deep) {
            safeCall("loadMemberStudioLibrary");
            safeCall("loadAdminOrders");
            safeCall("loadAdminVouchers");
        }
        syncSelects(lang);
    }

    window.HeraLanguage = {
        get: () => current,
        set: (lang) => {
            const next = apply(lang, true);
            window.dispatchEvent(new CustomEvent("hera:lang-changed", { detail: { lang: next, source: "HeraLanguage" } }));
            return next;
        },
        toggle: () => window.HeraLanguage.set(current === "en" ? "id" : "en"),
        refresh: () => refreshPage(current, false)
    };

    apply(current, false);

    // Legacy page toggles still exist in a few tools. Observe only the language
    // classes, persist their changes, and keep the shared state in agreement.
    if (document.body && "MutationObserver" in window) {
        const classObserver = new MutationObserver(() => {
            const bodyLang = document.body.classList.contains("lang-en") ? "en" :
                document.body.classList.contains("lang-id") ? "id" : read();
            if (bodyLang !== current) {
                current = bodyLang;
                lastBodyLang = bodyLang;
                try { localStorage.setItem(KEY, bodyLang); } catch (_) {}
                document.documentElement.lang = bodyLang;
                syncSelects(bodyLang);
            }
        });
        classObserver.observe(document.body, { attributes: true, attributeFilter: ["class"] });

        const contentObserver = new MutationObserver((records) => {
            if (records.some(record => [...record.addedNodes].some(node =>
                node.nodeType === 1 && (
                    node.matches?.("select, option[data-en][data-id]") ||
                    node.querySelector?.("select, option[data-en][data-id]")
                )))) {
                syncSelects(current);
            }
        });
        contentObserver.observe(document.body, { childList: true, subtree: true });
    }

    // Legacy components may call HeraStore.setLang or HeraLanguage.set. Keep the
    // shared state current without allowing an event loop between the two APIs.
    window.addEventListener("hera:lang-changed", (event) => {
        const requested = normalize(event.detail?.lang || read());
        apply(requested, false);
    });

    window.addEventListener("storage", (event) => {
        if (event.key !== KEY) return;
        const next = normalize(event.newValue);
        apply(next, false);
        refreshPage(next, true);
    });

    // Pages restored from the back/forward cache may have missed a storage event.
    function reconcile() {
        const saved = read();
        if (saved !== current || saved !== lastBodyLang) refreshPage(saved, false);
    }
    window.addEventListener("pageshow", reconcile);
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) reconcile();
    });
})();
