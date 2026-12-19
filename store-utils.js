/**
 * Heraclaus Addon Studio — Shared Store, Cart, Login & Stats Utilities
 */
(function () {
    const CART_KEY = "hera_studio_cart_v1";
    const MEMBER_TOKEN_KEY = "hera_member_token";
    const MEMBER_PROFILE_KEY = "hera_member_profile";

    const DEFAULT_ADDONS = [
        {
            id: "heraclaus-suite",
            slug: "heraclaus-suite",
            title: "Heraclaus Admin Suite Pro",
            subtitle: "Sistem administrasi, moderasi, dan keamanan server Bedrock all-in-one.",
            description: "Addon flagship dengan proteksi anti-cheat ringan, manajemen pemain, log aktivitas, sistem whitelist, serta pembaruan versi berkelanjutan. Pemilik akun Suite lama otomatis memiliki addon ini di Library.",
            category: "Suite",
            addon_type: "PAID",
            price_idr: 75000,
            discount_price_idr: 59000,
            price_usd: 5.0,
            version: "v4.0",
            mc_version: "1.21+",
            image_url: "https://images.unsplash.com/photo-1614850523296-d8c1af93d400?auto=format&fit=crop&w=900&q=80",
            banner_url: "https://images.unsplash.com/photo-1614850523459-c254e0100a24?auto=format&fit=crop&w=1600&q=80",
            download_url: "client.html",
            tags: ["Flagship", "Anti-Cheat", "Auto Update", "Lifetime Update"],
            is_featured: true,
            is_suite_legacy: true,
            is_active: true,
            downloads_count: 1240
        },
        {
            id: "hera-essential-hud",
            slug: "hera-essential-hud",
            title: "Hera Minimalist HUD",
            subtitle: "Tampilan koordinat, FPS, arah mata angin, dan status armor super ringan.",
            description: "Add-on UI bersih tanpa mengganggu layar permainan. Mendukung mode survival dan multiplayer realms dengan konsumsi performa sangat rendah.",
            category: "UI",
            addon_type: "FREE",
            price_idr: 0,
            price_usd: 0,
            version: "v1.3",
            mc_version: "1.21+",
            image_url: "https://images.unsplash.com/photo-1550745165-9bc0b252726f?auto=format&fit=crop&w=900&q=80",
            banner_url: "https://images.unsplash.com/photo-1511512578047-dfb367046420?auto=format&fit=crop&w=1600&q=80",
            download_url: "changelog.html",
            tags: ["Gratis", "UI Clean", "Ringan", "Multiplayer"],
            is_featured: true,
            is_suite_legacy: false,
            is_active: true,
            downloads_count: 890
        },
        {
            id: "hera-world-backup",
            slug: "hera-world-backup",
            title: "Hera Region Guard",
            subtitle: "Proteksi lahan dan klaim wilayah untuk server komunitas Bedrock.",
            description: "Beri pemain kebebasan melindungi base mereka dari griefing. Dilengkapi sistem batas blok, trusted member, dan notifikasi batas wilayah otomatis.",
            category: "Gameplay",
            addon_type: "PAID",
            price_idr: 35000,
            discount_price_idr: 25000,
            price_usd: 2.5,
            version: "v2.1",
            mc_version: "1.21+",
            image_url: "https://images.unsplash.com/photo-1538481199705-c710c4e965fc?auto=format&fit=crop&w=900&q=80",
            banner_url: "https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=1600&q=80",
            download_url: "client.html",
            tags: ["Proteksi", "SMP", "Claim Land"],
            is_featured: true,
            is_suite_legacy: false,
            is_active: true,
            downloads_count: 430
        },
        {
            id: "hera-dynamic-torch",
            slug: "hera-dynamic-torch",
            title: "Hera Soft Glow Pack",
            subtitle: "Pencahayaan halus dan partikel atmosferik untuk eksplorasi gua.",
            description: "Addon visual ringan yang membuat obor, lentera, dan lava terlihat lebih hangat tanpa menurunkan FPS di perangkat mobile.",
            category: "Visual",
            addon_type: "FREE",
            price_idr: 0,
            price_usd: 0,
            version: "v1.0",
            mc_version: "1.20.80+",
            image_url: "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=900&q=80",
            banner_url: "",
            download_url: "changelog.html",
            tags: ["Gratis", "Visual", "Mobile Friendly"],
            is_featured: false,
            is_suite_legacy: false,
            is_active: true,
            downloads_count: 615
        },
        {
            id: "hera-economy-core",
            slug: "hera-economy-core",
            title: "Hera Economy & Shop Core",
            subtitle: "Sistem mata uang, toko UI, lelang, dan transfer antar pemain.",
            description: "Solusi lengkap ekonomi untuk server SMP dan Realm. Sudah terintegrasi dengan form UI rapi dan proteksi duplikasi item.",
            category: "Utility",
            addon_type: "PAID",
            price_idr: 50000,
            price_usd: 3.5,
            version: "v1.5",
            mc_version: "1.21+",
            image_url: "https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=900&q=80",
            banner_url: "",
            download_url: "client.html",
            tags: ["Economy", "Shop UI", "SMP Ready"],
            is_featured: false,
            is_suite_legacy: false,
            is_active: true,
            downloads_count: 275
        },
        {
            id: "hera-quick-waypoints",
            slug: "hera-quick-waypoints",
            title: "Hera Quick Waypoints",
            subtitle: "Simpan koordinat penting dan navigasi cepat dalam game.",
            description: "Tambah waypoint rumah, portal, atau dungeon tanpa perlu mencatat manual di luar game. Gratis untuk semua akun Heraclaus.",
            category: "Utility",
            addon_type: "FREE",
            price_idr: 0,
            price_usd: 0,
            version: "v1.2",
            mc_version: "1.21+",
            image_url: "https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?auto=format&fit=crop&w=900&q=80",
            banner_url: "",
            download_url: "changelog.html",
            tags: ["Gratis", "Navigasi", "Survival"],
            is_featured: false,
            is_suite_legacy: false,
            is_active: true,
            downloads_count: 512
        }
    ];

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
        const cc = String(code || "ID").toUpperCase();
        if (!/^[A-Z]{2}$/.test(cc)) return "🌐";
        return String.fromCodePoint(...cc.split("").map((c) => 127397 + c.charCodeAt(0)));
    }

    function countryName(code) {
        const cc = String(code || "ID").toUpperCase();
        return COUNTRY_NAMES[cc] || cc;
    }

    function getEffectivePrice(addon) {
        const orig = Number((addon && addon.price_idr) || 0);
        const disc = Number((addon && addon.discount_price_idr) || 0);
        if (disc > 0 && disc < orig) {
            const pct = Math.round(((orig - disc) / orig) * 100);
            return { final: disc, original: orig, hasDiscount: true, percent: pct };
        }
        return { final: orig, original: orig, hasDiscount: false, percent: 0 };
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
                    accountTier: legacy.accountTier || "SUITE",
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
        const qs = new URLSearchParams({ action, ...(params || {}) });
        const resp = await fetch(`${base}?${qs.toString()}`);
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
