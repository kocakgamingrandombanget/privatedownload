const ALLOWED_ORIGINS = new Set([
  "https://heradigital.my.id",
  "https://www.heradigital.my.id",
]);

function validCountry(value) {
  const code = String(value || "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) && !["XX", "A1", "A2", "T1", "ZZ"].includes(code) ? code : "";
}

function cors(origin) {
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.has(origin) ? origin : "https://heradigital.my.id",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (!ALLOWED_ORIGINS.has(origin)) return new Response("Origin not allowed", { status: 403 });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: cors(origin) });
    if (new URL(request.url).pathname !== "/api/visitor-track") return new Response("Not found", { status: 404, headers: cors(origin) });
    if (!env.SUPABASE_API_URL || !env.VISITOR_GEO_PROXY_SECRET) {
      return new Response(JSON.stringify({ status: "error", message: "Visitor geolocation proxy is not configured." }), {
        status: 503, headers: { ...cors(origin), "Content-Type": "application/json" },
      });
    }

    let payload;
    try { payload = await request.json(); }
    catch { return new Response("Invalid JSON", { status: 400, headers: cors(origin) }); }
    if (!payload || payload.action !== "track_visit") {
      return new Response(JSON.stringify({ status: "error", message: "Only visitor tracking is accepted here." }), {
        status: 400, headers: { ...cors(origin), "Content-Type": "application/json" },
      });
    }

    // Cloudflare resolves the visitor country at the edge; no third-party IP lookup is used.
    const country = validCountry(request.cf?.country);
    const headers = new Headers({
      "Content-Type": "application/json",
      "Origin": origin,
      "User-Agent": request.headers.get("User-Agent") || "Heraclaus Visitor Tracker",
      "X-Heraclaus-Geo-Secret": env.VISITOR_GEO_PROXY_SECRET,
      "X-Heraclaus-Geo-Country": country,
    });
    const upstream = await fetch(env.SUPABASE_API_URL, {
      method: "POST", headers, body: JSON.stringify(payload), redirect: "follow",
    });
    const responseHeaders = new Headers(cors(origin));
    responseHeaders.set("Content-Type", upstream.headers.get("Content-Type") || "application/json; charset=utf-8");
    responseHeaders.set("Cache-Control", "no-store");
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  },
};
