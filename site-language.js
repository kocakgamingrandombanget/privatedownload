/* Shared Heraclaus language state for every public and admin page. */
(function () {
    "use strict";
    const KEY = "heraclaus_lang";
    const normalize = (value) => String(value || "").toLowerCase() === "en" ? "en" : "id";
    const read = () => {
        try {
            const saved = localStorage.getItem(KEY);
            return saved === "en" || saved === "id" ? saved : "id";
        } catch (_) { return "id"; }
    };
    let current = read();

    function apply(lang, persist = true) {
        current = normalize(lang);
        document.documentElement.lang = current;
        if (document.body) {
            document.body.classList.remove("lang-id", "lang-en");
            document.body.classList.add("lang-" + current);
        }
        if (persist) {
            try { localStorage.setItem(KEY, current); } catch (_) {}
        }
        return current;
    }

    window.HeraLanguage = {
        get: () => current,
        set: (lang) => apply(lang, true),
        toggle: () => apply(current === "en" ? "id" : "en", true)
    };

    apply(current, false);

    // Keep the document language and shared preference in sync with legacy page toggles.
    if (document.body && "MutationObserver" in window) {
        let last = current;
        const observer = new MutationObserver(() => {
            const next = document.body.classList.contains("lang-en") ? "en" :
                document.body.classList.contains("lang-id") ? "id" : read();
            document.documentElement.lang = next;
            if (next !== last) {
                last = current = next;
                try { localStorage.setItem(KEY, next); } catch (_) {}
            }
        });
        observer.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    }

    // Keep already-open tabs aligned when the language is changed in another tab.
    window.addEventListener("storage", (event) => {
        if (event.key !== KEY || (event.newValue !== "id" && event.newValue !== "en")) return;
        apply(event.newValue, false);
        const lang = current;
        try {
            if (typeof window.applyIndexLang === "function") {
                window.applyIndexLang();
                if (typeof window.renderCarousel === "function") window.renderCarousel();
                if (typeof window.renderCatalog === "function") window.renderCatalog();
                if (typeof window.renderCart === "function") window.renderCart();
            }
            if (typeof window.applyPayLang === "function") {
                window.applyPayLang();
                if (typeof window.renderSummary === "function") window.renderSummary();
            }
            if (typeof window.applyToolsLang === "function") window.applyToolsLang();
            if (typeof window.setLanguage === "function") window.setLanguage(lang);
            if (typeof window.updatePrices === "function") window.updatePrices(lang);
            if (typeof window.updateDynamicTexts === "function") window.updateDynamicTexts();
            if (typeof window.updateSelectTexts === "function") window.updateSelectTexts();
            if (typeof window.applyAdminDocsLang === "function") window.applyAdminDocsLang();
            if (typeof window.applyArrayLang === "function") window.applyArrayLang();
            if (typeof window.updatePortfolioSelectTexts === "function") window.updatePortfolioSelectTexts();
            if (typeof window.renderPortfolio === "function") {
                const activeFilter = document.querySelector('.filter-btn.active')?.getAttribute('data-filter') || 'all';
                window.renderPortfolio(activeFilter);
                if (typeof window.renderAdminTable === "function") window.renderAdminTable();
            }
            if (typeof window.loadMemberStudioLibrary === "function") window.loadMemberStudioLibrary();
            if (typeof window.loadAdminOrders === "function") window.loadAdminOrders();
            if (typeof window.loadAdminVouchers === "function") window.loadAdminVouchers();
        } catch (error) {
            console.warn("Language synchronization could not refresh every dynamic section:", error);
        }
    });
})();
