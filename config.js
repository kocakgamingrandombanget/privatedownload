/**
 * Heraclaus Digital — Centralized Runtime Configuration
 *
 * Ganti nilai SUPABASE_URL di bawah dengan Project URL Supabase kamu
 * (mis. "https://abcdefghijklm.supabase.co").
 * Semua halaman HTML akan otomatis mengarah ke Edge Function API yang sama.
 */
(function () {
    const SUPABASE_URL = "https://rjapsznwuyklxezfufea.supabase.co";
    const API_URL = `${SUPABASE_URL.replace(/\/+$/, "")}/functions/v1/api`;

    window.HERA_CONFIG = {
        SUPABASE_URL: SUPABASE_URL,
        API_URL: API_URL,
        // Fill this after deploying cloudflare/visitor-geo (workers.dev endpoint).
        // Example: https://heraclaus-visitor-geo.<account-subdomain>.workers.dev/api/visitor-track
        VISITOR_GEO_URL: "",
        GOOGLE_WEB_CLIENT_ID: "577180714230-0bmcac66dmibo3de7ddkjnrr9il0gt0u.apps.googleusercontent.com",
        SITE_URL: "https://heradigital.my.id",
        CLIENT_PORTAL_URL: "https://heradigital.my.id/client.html"
    };
})();
