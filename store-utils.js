/**
 * Heraclaus Addon Studio — Shared Store, Cart, Login & Stats Utilities
 */
(function () {
    const CART_KEY = "hera_studio_cart_v1";
    const MEMBER_TOKEN_KEY = "hera_member_token";
    const MEMBER_PROFILE_KEY = "hera_member_profile";

    // Catalog data must come from Supabase. No demo or fallback products are rendered.
    const DEFAULT_ADDONS = [];

    const COUNTRY_NAMES = {
        ID: "Indonesia",
        MY: "Malaysia",
        SG: "Singapore",
        US: "United States",
        PH: "Philippines",
        GB: "United Kingdom",
        AU: "Australia",
        JP: "Japan",
        KR: "South Korea",
        DE: "Germany",
        FR: "France",
        NL: "Netherlands",
        BR: "Brazil",
        IN: "India",
        TH: "Thailand",
        VN: "Vietnam",
        CA: "Canada"
    };

    function getApiUrl() {
        return (window.HERA_CONFIG && window.HERA_CONFIG.API_URL) || "";
    }

    const LANG_KEY = "heraclaus_lang";

    function getLang() {
        try {
            const v = (localStorage.getItem(LANG_KEY) || "id").toLowerCase();
            return v === "en" ? "en" : "id";
        } catch {
            return "id";
        }
    }

    function setLang(lang) {
        const next = lang === "en" ? "en" : "id";
        try { localStorage.setItem(LANG_KEY, next); } catch {}
        document.documentElement.lang = next;
        if (document.body) {
            document.body.classList.remove("lang-id", "lang-en");
            document.body.classList.add("lang-" + next);
        }
        window.dispatchEvent(new CustomEvent("hera:lang-changed", { detail: next }));
        return next;
    }

    function tr(idText, enText) {
        return getLang() === "en" ? enText : idText;
    }

    function formatIdr(amount) {
        const n = Number(amount || 0);
        if (n <= 0) return tr("Gratis", "Free");
        return "Rp " + n.toLocaleString("id-ID");
    }

    function formatUsd(amount) {
        const n = Number(amount || 0);
        if (n <= 0) return tr("Gratis", "Free");
        return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function countryFlag(code) {
        const cc = String(code || "ZZ").toUpperCase();
        if (cc === "ZZ" || cc === "XX" || !/^[A-Z]{2}$/.test(cc)) return "🌐";
        return String.fromCodePoint(...cc.split("").map((c) => 127397 + c.charCodeAt(0)));
    }

    function countryName(code) {
        const cc = String(code || "ZZ").toUpperCase();
        if (cc === "ZZ" || cc === "XX") return tr("Tidak diketahui", "Unknown");
        if (COUNTRY_NAMES[cc]) return COUNTRY_NAMES[cc];
        try {
            const displayNames = new Intl.DisplayNames([getLang() === "en" ? "en" : "id"], { type: "region" });
            const localized = displayNames.of(cc);
            if (localized && localized !== cc) return localized;
        } catch {}
        return cc;
    }

    function getEffectivePrice(addon, currency = "IDR") {
        const isUsd = String(currency).toUpperCase() === "USD";
        const orig = Math.max(0, Number((addon && (isUsd ? addon.price_usd : addon.price_idr)) || 0));
        const disc = Math.max(0, Number((addon && (isUsd ? addon.discount_price_usd : addon.discount_price_idr)) || 0));
        if (disc > 0 && disc < orig) {
            const pct = Math.round(((orig - disc) / orig) * 100);
            return { final: disc, original: orig, hasDiscount: true, percent: pct };
        }
        return { final: orig, original: orig, hasDiscount: false, percent: 0 };
    }

    function getDisplayCurrency() { return getLang() === "en" ? "USD" : "IDR"; }

    function isFreeAddon(addon) {
        return String(addon && addon.addon_type || "").toUpperCase() === "FREE";
    }

    function getAddonPriceAmount(addon, currency = getDisplayCurrency()) {
        if (!addon || isFreeAddon(addon)) return 0;
        return getEffectivePrice(addon, currency).final;
    }

    function formatAddonPrice(addon, currency = getDisplayCurrency()) {
        if (isFreeAddon(addon)) return tr("Gratis", "Free");
        const isUsd = String(currency).toUpperCase() === "USD";
        const price = getEffectivePrice(addon || {}, isUsd ? "USD" : "IDR");
        if (price.final <= 0) {
            return isUsd
                ? tr("Harga USD belum tersedia", "USD price unavailable")
                : tr("Harga belum tersedia", "Price unavailable");
        }
        return isUsd ? formatUsd(price.final) : formatIdr(price.final);
    }

    function escapeHtml(value) {
        return String(value ?? "").replace(/[&<>"']/g, function (m) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m];
        });
    }

    // Cart Helpers
    function getCart() {
        try {
            const raw = localStorage.getItem(CART_KEY);
            const arr = raw ? JSON.parse(raw) : [];
            return Array.isArray(arr) ? arr : [];
        } catch {
            return [];
        }
    }

    function saveCart(items) {
        localStorage.setItem(CART_KEY, JSON.stringify(items));
        window.dispatchEvent(new CustomEvent("hera:cart-updated", { detail: items }));
    }

    function addToCart(addonId) {
        const cart = getCart();
        if (!cart.includes(addonId)) {
            cart.push(addonId);
            saveCart(cart);
        }
        return cart;
    }

    function removeFromCart(addonId) {
        const cart = getCart().filter((id) => id !== addonId);
        saveCart(cart);
        return cart;
    }

    function clearCart() {
        saveCart([]);
    }

    // Shared authentication reader for every page. The dashboard and public
    // storefront must read the same persistent database-backed login record.
    function getAuthSession() {
        try {
            const raw = localStorage.getItem("heraclaus_auth") ||
                localStorage.getItem("heraclaus_session") ||
                sessionStorage.getItem("heraclaus_session");
            const data = raw ? JSON.parse(raw) : null;
            return data && (data.role === "user" || data.role === "admin") ? data : null;
        } catch {
            return null;
        }
    }

    function getSavedMemberLogin() {
        const data = getAuthSession();
        return data && data.role === "user" ? data : null;
    }

    function getMemberToken() {
        const legacy = getSavedMemberLogin();
        return (
            (legacy && legacy.memberToken) ||
            localStorage.getItem(MEMBER_TOKEN_KEY) ||
            ""
        );
    }

    function getMemberProfile() {
        try {
            const raw = localStorage.getItem(MEMBER_PROFILE_KEY);
            if (raw) return JSON.parse(raw);
            const legacy = getSavedMemberLogin();
            if (legacy) {
                return {
                    gamertag: legacy.gamertag,
                    email: legacy.email,
                    accountTier: legacy.accountTier || "FREE",
                    ownedAddonIds: legacy.ownedAddonIds || []
                };
            }
            return null;
        } catch {
            return null;
        }
    }

    function saveMemberSession(token, profile) {
        if (token) localStorage.setItem(MEMBER_TOKEN_KEY, token);
        if (profile) localStorage.setItem(MEMBER_PROFILE_KEY, JSON.stringify(profile));
    }

    function clearMemberSession() {
        localStorage.removeItem(MEMBER_TOKEN_KEY);
        localStorage.removeItem(MEMBER_PROFILE_KEY);
        localStorage.removeItem("heraclaus_session_token");
    }

    async function apiGet(action, params) {
        const base = getApiUrl();
        if (!base) throw new Error("API URL belum dikonfigurasi");
        const query = { ...(params || {}) };
        const memberToken = String(query.memberToken || "");
        delete query.memberToken;
        const qs = new URLSearchParams({ action, ...query });
        const headers = memberToken ? { Authorization: "Bearer " + memberToken } : {};
        const resp = await fetch(`${base}?${qs.toString()}`, { cache: "no-store", headers });
        return await resp.json();
    }

    async function apiPost(payload) {
        const base = getApiUrl();
        if (!base) throw new Error("API URL belum dikonfigurasi");
        const resp = await fetch(base, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
        });
        return await resp.json();
    }

    window.addEventListener("storage", function (e) {
        if (e.key === LANG_KEY && (e.newValue === "id" || e.newValue === "en")) {
            document.documentElement.lang = e.newValue;
            if (document.body) {
                document.body.classList.remove("lang-id", "lang-en");
                document.body.classList.add("lang-" + e.newValue);
            }
            window.dispatchEvent(new CustomEvent("hera:lang-changed", { detail: e.newValue }));
        }
    });

    window.HeraStore = {
        DEFAULT_ADDONS,
        getLang,
        setLang,
        tr,
        getApiUrl,
        formatIdr,
        formatUsd,
        getEffectivePrice,
        getDisplayCurrency,
        isFreeAddon,
        getAddonPriceAmount,
        formatAddonPrice,
        countryFlag,
        countryName,
        escapeHtml,
        getCart,
        saveCart,
        addToCart,
        removeFromCart,
        clearCart,
        getAuthSession,
        getMemberToken,
        getMemberProfile,
        saveMemberSession,
        clearMemberSession,
        apiGet,
        apiPost
    };
})();
