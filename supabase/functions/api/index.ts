import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import sanitizeHtml from "https://esm.sh/sanitize-html@2.18.2?target=deno";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const GOOGLE_WEB_CLIENT_ID =
  Deno.env.get("GOOGLE_WEB_CLIENT_ID") ??
  "577180714230-0bmcac66dmibo3de7ddkjnrr9il0gt0u.apps.googleusercontent.com";

const ADMIN_PASSWORD = Deno.env.get("ADMIN_PASSWORD") ?? "";
const HERA_LICENSE_RSA_PRIVATE_PKCS8_B64 =
  Deno.env.get("HERA_LICENSE_RSA_PRIVATE_PKCS8_B64") ?? "";

const DISCORD_WEBHOOK = Deno.env.get("DISCORD_WEBHOOK") ?? "";
const DISCORD_WEBHOOK_UPDATE = Deno.env.get("DISCORD_WEBHOOK_UPDATE") ?? "";
const DISCORD_WEBHOOK_CHAT = Deno.env.get("DISCORD_WEBHOOK_CHAT") ?? "";

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const RESEND_FROM =
  Deno.env.get("RESEND_FROM") ?? "Heraclaus Digital <onboarding@resend.dev>";

const CLIENT_PORTAL_URL =
  Deno.env.get("CLIENT_PORTAL_URL") ?? "https://heradigital.my.id/client.html";
const SITE_URL = Deno.env.get("SITE_URL") ?? "https://heradigital.my.id";

const ALLOWED_ORIGINS = new Set(
  (Deno.env.get("ALLOWED_ORIGINS") ??
    "https://heradigital.my.id,https://www.heradigital.my.id,http://localhost:3000,http://127.0.0.1:5500,http://localhost:5500")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
);

const RECEIPT_BUCKET = "receipts";
const MEMBER_AVATAR_BUCKET = "member-avatars";
const ADDON_THUMBNAIL_BUCKET = "addon-thumbnails";

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function corsHeaders(origin: string | null): Record<string, string> {
  const allowOrigin =
    origin && (ALLOWED_ORIGINS.has(origin) || origin.startsWith("http://localhost"))
      ? origin
      : "*";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey, x-client-info",
    "Vary": "Origin",
  };
}

function jsonResponse(payload: unknown, origin: string | null, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders(origin),
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case "&": return "&amp;";
      case "<": return "&lt;";
      case ">": return "&gt;";
      case '"': return "&quot;";
      case "'": return "&#39;";
      default: return ch;
    }
  });
}

const RICH_TEXT_SANITIZER_OPTIONS = {
  allowedTags: [
    "p", "br", "strong", "b", "em", "i", "u", "s", "del", "strike",
    "h1", "h2", "h3", "h4", "ul", "ol", "li", "blockquote", "pre", "code",
    "a", "img", "hr", "table", "thead", "tbody", "tfoot", "tr", "th", "td", "caption", "div", "span",
  ],
  allowedAttributes: {
    a: ["href", "title", "target", "rel", "style"],
    img: ["src", "alt", "title", "width", "height", "loading", "style"],
    th: ["colspan", "rowspan", "style"],
    td: ["colspan", "rowspan", "style"],
    p: ["style"], h1: ["style"], h2: ["style"], h3: ["style"], h4: ["style"],
    div: ["style"], span: ["style"], blockquote: ["style"], table: ["style"],
    ul: ["style"], ol: ["style"], li: ["style"],
  },
  allowedStyles: {
    "*": {
      "text-align": [/^(left|right|center|justify)$/],
      "color": [/^#[0-9a-f]{3,8}$/i, /^rgba?\([0-9.,%\s]+\)$/i],
    },
  },
  allowedSchemes: ["http", "https", "mailto"],
  allowedSchemesByTag: { img: ["http", "https"] },
  allowProtocolRelative: false,
  disallowedTagsMode: "discard",
  nestingLimit: 10,
  transformTags: {
    a: sanitizeHtml.simpleTransform("a", { target: "_blank", rel: "noopener noreferrer nofollow" }, true),
    img: sanitizeHtml.simpleTransform("img", { loading: "lazy" }, true),
  },
};

function sanitizeRichHtml(value: unknown, maxLength = 60000): string {
  const raw = String(value ?? "");
  if (raw.length > maxLength) throw new Error(`Rich text content is too long (max ${maxLength} characters).`);
  return sanitizeHtml(raw, RICH_TEXT_SANITIZER_OPTIONS).trim();
}

function sanitizeBilingualRichText(value: unknown): string {
  const raw = String(value ?? "");
  const parts = raw.split("|||");
  if (parts.length <= 1) return sanitizeRichHtml(raw, 30000);
  return parts.slice(0, 2).map((part) => sanitizeRichHtml(part, 30000)).join("|||");
}

function richHtmlToPlainText(value: unknown): string {
  return sanitizeRichHtml(value, 30000)
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|blockquote|tr)>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function richHtmlForEmail(value: unknown): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  if (/<\/?[a-z][^>]*>/i.test(raw)) return sanitizeRichHtml(raw, 30000);
  return escapeHtml(raw).replace(/\r?\n/g, "<br>");
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function randomHex(byteLen = 32): string {
  const arr = new Uint8Array(byteLen);
  crypto.getRandomValues(arr);
  return bytesToHex(arr);
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return bytesToHex(new Uint8Array(digest));
}

async function hashPassword(plain: string): Promise<string> {
  const salt = randomHex(16);
  const digest = await sha256Hex(`${salt}:${plain}`);
  return `sha256:${salt}:${digest}`;
}

async function verifyPassword(plain: string, stored: string): Promise<boolean> {
  if (!stored) return false;
  if (stored.startsWith("sha256:")) {
    const [, salt, hash] = stored.split(":");
    if (!salt || !hash) return false;
    const candidate = await sha256Hex(`${salt}:${plain}`);
    return candidate === hash;
  }
  // Kompatibilitas mundur untuk password plaintext hasil impor Google Sheets
  return stored === plain;
}

async function getSetting<T = unknown>(key: string, fallback: T): Promise<T> {
  const { data } = await supabase
    .from("app_settings")
    .select("value")
    .eq("key", key)
    .maybeSingle();
  return data ? (data.value as T) : fallback;
}

async function setSetting(key: string, value: unknown): Promise<void> {
  await supabase.from("app_settings").upsert({
    key,
    value,
    updated_at: new Date().toISOString(),
  });
}

// =============================================================================
// License Signing (HERA2.* RSA-SHA256)
// =============================================================================
async function generateAddonLicense(gamertag: string): Promise<string> {
  const owner = String(gamertag ?? "").trim();
  if (!owner || owner.length > 32) throw new Error("Invalid gamertag");
  if (!HERA_LICENSE_RSA_PRIVATE_PKCS8_B64) {
    throw new Error("HERA_LICENSE_RSA_PRIVATE_PKCS8_B64 belum dikonfigurasi di Supabase Secrets.");
  }
  const keyBytes = base64ToBytes(HERA_LICENSE_RSA_PRIVATE_PKCS8_B64);
  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    keyBytes,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const payload = {
    v: 2,
    owner,
    issuedAt: Date.now(),
    expiresAt: 253402300799000,
  };
  const payloadBytes = new TextEncoder().encode(JSON.stringify(payload));
  const prefix = `HERA2.${bytesToBase64Url(payloadBytes)}`;
  const sigBuf = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    new TextEncoder().encode(prefix)
  );
  return `${prefix}.${bytesToBase64Url(new Uint8Array(sigBuf))}`;
}

async function archiveLegacyKey(gamertag: string, oldKey: string): Promise<void> {
  if (!oldKey || oldKey.startsWith("HERA2.")) return;
  await supabase.from("legacy_addon_keys").insert({
    gamertag: String(gamertag ?? ""),
    old_key: oldKey,
  });
}

// =============================================================================
// Google ID Token Verification
// =============================================================================
async function verifyGoogleIdentity(idToken: string): Promise<{ sub: string; email: string }> {
  if (typeof idToken !== "string" || idToken.length < 100 || idToken.length > 8192) {
    throw new Error("Invalid Google credential");
  }
  const resp = await fetch("https://oauth2.googleapis.com/tokeninfo", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ id_token: idToken }),
  });
  if (!resp.ok) throw new Error("Google sign-in verification failed");
  const claims = await resp.json();
  if (
    claims.aud !== GOOGLE_WEB_CLIENT_ID ||
    (claims.iss !== "accounts.google.com" && claims.iss !== "https://accounts.google.com") ||
    Number(claims.exp) <= Math.floor(Date.now() / 1000) ||
    (claims.email_verified !== "true" && claims.email_verified !== true) ||
    !/^[A-Za-z0-9_-]{5,255}$/.test(String(claims.sub ?? ""))
  ) {
    throw new Error("Unverified Google identity");
  }
  return { sub: String(claims.sub), email: String(claims.email ?? "") };
}

// =============================================================================
// Persistent login credentials (DB-backed)
// =============================================================================
async function createMemberLogin(member: { id: number; email: string; portal_key: string }) {
  const token = randomHex(32);
  const tokenHash = await sha256Hex(token);
  const fingerprint = await sha256Hex(String(member.portal_key ?? ""));
  // Persistent login: the credential stays valid until logout, account revocation,
  // account deletion/suspension, or password change. The DB remains authoritative.
  await supabase.from("app_sessions").insert({
    token_hash: tokenHash,
    session_type: "member",
    member_id: member.id,
    member_email: member.email.toLowerCase(),
    fingerprint,
    expires_at: null,
  });
  return { token, expiresAt: null };
}

async function getValidMemberLogin(data: Record<string, unknown>) {
  const memberToken = data?.memberToken;
  if (typeof memberToken !== "string" || !/^[a-f0-9]{64}$/.test(memberToken)) return null;
  const tokenHash = await sha256Hex(memberToken);
  const { data: sess } = await supabase
    .from("app_sessions")
    .select("*")
    .eq("token_hash", tokenHash)
    .eq("session_type", "member")
    .maybeSingle();
  if (!sess || (sess.expires_at && new Date(sess.expires_at).getTime() <= Date.now())) return null;
  const { data: member } = await supabase
    .from("members")
    .select("*")
    .eq("id", sess.member_id)
    .maybeSingle();
  if (!member || member.status !== "APPROVED") return null;
  const expectedFp = await sha256Hex(String(member.portal_key ?? ""));
  if (expectedFp !== sess.fingerprint) return null;
  return member;
}

async function requireMemberLogin(data: Record<string, unknown>) {
  const member = await getValidMemberLogin(data);
  if (!member) throw new Error("Member login is invalid or the account is no longer active. Please sign in again.");
  return member;
}

async function getAdminEpoch(): Promise<string> {
  return await getSetting<string>("admin_session_epoch", "bootstrap");
}

async function createAdminLogin() {
  const token = randomHex(32);
  const tokenHash = await sha256Hex(token);
  const epoch = await getAdminEpoch();
  await supabase.from("app_sessions").insert({
    token_hash: tokenHash,
    session_type: "admin",
    fingerprint: `owner_epoch:${epoch}`,
    expires_at: null,
  });
  return { adminToken: token, expiresAt: null };
}

async function isValidAdminLogin(data: Record<string, unknown>): Promise<boolean> {
  const adminToken = data?.adminToken;
  if (typeof adminToken !== "string" || !/^[a-f0-9]{64}$/.test(adminToken)) return false;
  const tokenHash = await sha256Hex(adminToken);
  const { data: sess } = await supabase
    .from("app_sessions")
    .select("*")
    .eq("token_hash", tokenHash)
    .eq("session_type", "admin")
    .maybeSingle();
  if (!sess || (sess.expires_at && new Date(sess.expires_at).getTime() <= Date.now())) return false;
  const epoch = await getAdminEpoch();
  return sess.fingerprint === `owner_epoch:${epoch}`;
}

async function requireAdminLogin(data: Record<string, unknown>) {
  const ok = await isValidAdminLogin(data);
  if (!ok) throw new Error("Admin login is invalid or no longer authorized. Please sign in again.");
}

// =============================================================================
// Data Mappers (menjaga format JSON 100% kompatibel dengan frontend)
// =============================================================================
async function getAddonHistory(addonId?: string) {
  let query = supabase
    .from("releases")
    .select("*")
    .order("sort_order", { ascending: false })
    .order("id", { ascending: false });
  if (addonId) query = query.eq("addon_id", addonId);
  const { data, error } = await query;
  if (error) {
    console.error("getAddonHistory error:", error);
    return [];
  }

  const addonIds = Array.from(new Set((data ?? []).map((r) => String(r.addon_id || "heraclaus-suite"))));
  const { data: addons } = addonIds.length
    ? await supabase.from("addons").select("id, slug, title, title_en, title_id, category, image_url").in("id", addonIds)
    : { data: [] };
  const addonMap = new Map((addons ?? []).map((a) => [String(a.id), a]));

  return (data ?? []).map((r) => {
    const addonIdValue = String(r.addon_id || "heraclaus-suite");
    const addon = addonMap.get(addonIdValue);
    let legacyLinks: Record<string, string> = {};
    try {
      const parsed = JSON.parse(String(r.download_link ?? ""));
      if (parsed && typeof parsed === "object") legacyLinks = parsed;
      else if (r.download_link) legacyLinks = { realms: String(r.download_link), bds: String(r.download_link) };
    } catch (_) {
      if (r.download_link) legacyLinks = { realms: String(r.download_link), bds: String(r.download_link) };
    }
    const realms = String(r.download_realms_url || legacyLinks.realms || "");
    const bds = String(r.download_bds_url || legacyLinks.bds || "");
    return {
      id: r.id,
      addonId: addonIdValue,
      addonSlug: addon?.slug ?? addonIdValue,
      addonTitle: addon?.title ?? (addonIdValue === "heraclaus-suite" ? "Heraclaus Admin Suite Pro" : addonIdValue),
      addonTitleEn: addon?.title_en ?? addon?.title ?? "",
      addonTitleId: addon?.title_id ?? addon?.title ?? "",
      category: addon?.category ?? "Addon",
      versionName: r.version_name,
      mcVersion: r.mc_version ?? "",
      date: r.release_date ?? "",
      link: JSON.stringify({ realms, bds }),
      downloadRealms: realms,
      downloadBds: bds,
      special: r.special ?? "",
      added: r.added ?? "",
      fixed: r.fixed ?? "",
      removed: r.removed ?? "",
      maintenance: r.maintenance ?? "",
      thumbnailUrl: r.thumbnail_url || addon?.image_url || "",
      downloads: r.downloads ?? 0,
    };
  });
}

async function getDocs() {
  const { data } = await supabase
    .from("docs_items")
    .select("*")
    .order("cat_order", { ascending: true })
    .order("item_order", { ascending: true });
  return (data ?? []).map((d) => ({
    id: d.id,
    catEn: d.cat_en ?? "",
    catId: d.cat_id ?? "",
    catOrder: d.cat_order ?? 1,
    titleEn: d.title_en ?? "",
    titleId: d.title_id ?? "",
    contentEn: d.content_en ?? "",
    contentId: d.content_id ?? "",
    order: d.item_order ?? 1,
  }));
}

async function getPortfolio() {
  const { data } = await supabase
    .from("portfolio_items")
    .select("*")
    .order("created_at", { ascending: false });
  return (data ?? []).map((p) => ({
    id: p.id,
    category: p.category ?? "",
    image: p.image ?? "",
    link: p.link ?? "",
    titleEn: p.title_en ?? "",
    titleId: p.title_id ?? "",
    descEn: p.desc_en ?? "",
    descId: p.desc_id ?? "",
    tags: Array.isArray(p.tags) ? p.tags : [],
  }));
}

async function getGlobalChat() {
  const { data } = await supabase
    .from("global_chat")
    .select("*")
    .order("created_at", { ascending: true })
    .limit(200);
  return (data ?? []).map((c) => ({
    id: c.id,
    senderEmail: c.sender_email,
    senderGamertag: c.sender_gamertag,
    role: c.role,
    text: c.message_text,
    time: c.created_at,
  }));
}

async function getMemberServers() {
  const { data } = await supabase
    .from("member_servers")
    .select("*")
    .order("created_at", { ascending: false });
  return (data ?? []).map((s) => ({
    id: s.id,
    ownerEmail: s.owner_email,
    ownerGamertag: s.owner_gamertag,
    name: s.name,
    desc: s.description ?? "",
    ip: s.ip ?? "",
    port: s.port ?? "",
    isPortPublic: !!s.is_port_public,
    linkType: s.link_type ?? "",
    link: s.link ?? "",
    date: s.created_at,
  }));
}

async function getFreeVersion() {
  return await getSetting("free_version", { version: "v1.0", link: "#", special: "" });
}

// =============================================================================
// External Integrations: Resend Email & Discord Webhook
// =============================================================================
async function sendEmail(to: string | string[], subject: string, text: string, html?: string | null) {
  if (!RESEND_API_KEY) {
    console.warn("RESEND_API_KEY not set; skipping email send.");
    return false;
  }
  const recipients = Array.isArray(to) ? to : [to];
  if (!recipients.length) return false;
  const payload: Record<string, unknown> = {
    from: RESEND_FROM,
    to: recipients.length === 1 ? recipients[0] : RESEND_FROM,
    subject,
    text,
  };
  if (recipients.length > 1) payload.bcc = recipients;
  if (html) payload.html = html;
  try {
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    if (!resp.ok) console.error("Resend error:", await resp.text());
    return resp.ok;
  } catch (err) {
    console.error("Resend fetch failed:", err);
    return false;
  }
}

async function sendEmailToAll(subject: string, text: string, html?: string | null) {
  if (!RESEND_API_KEY) return;
  const { data: members } = await supabase
    .from("members")
    .select("email")
    .eq("status", "APPROVED");
  const { data: subs } = await supabase.from("subscribers").select("email");
  const unique = Array.from(
    new Set([
      ...(members ?? []).map((m) => String(m.email).trim().toLowerCase()),
      ...(subs ?? []).map((s) => String(s.email).trim().toLowerCase()),
    ].filter((e) => e.includes("@")))
  );
  // Resend supports max 50 recipients per request
  for (let i = 0; i < unique.length; i += 45) {
    await sendEmail(unique.slice(i, i + 45), subject, text, html);
  }
}

async function sendApprovalEmail(emailTarget: string, gamertag: string, loginPassword: string) {
  const safeGt = escapeHtml(gamertag);
  const safeEmail = escapeHtml(emailTarget);
  const safePass = escapeHtml(loginPassword);
  const plainBody =
    `Hello ${gamertag},\n\nYour payment for Heraclaus Admin Suite Pro has been APPROVED!\n\n` +
    `Login Portal: ${CLIENT_PORTAL_URL}\nEmail: ${emailTarget}\nPortal Key: ${loginPassword}\n\n` +
    `For security, change your key after signing in.`;
  const htmlBody = `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e4e4e7;border-radius:12px;background:#ffffff;">
      <h2 style="color:#8b5cf6;text-align:center;margin-top:0;">Payment Approved!</h2>
      <p style="color:#3f3f46;">Hello <b>${safeGt}</b>, your Heraclaus Admin Suite Pro account is now active.</p>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;padding:16px;border-radius:8px;margin:20px 0;">
        <p style="margin:6px 0;"><b>Email:</b> ${safeEmail}</p>
        <p style="margin:6px 0;"><b>Portal Key:</b> <code>${safePass}</code></p>
      </div>
      <div style="text-align:center;margin:24px 0;">
        <a href="${CLIENT_PORTAL_URL}" style="background:#8b5cf6;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:600;">Open Client Portal</a>
      </div>
      <p style="color:#a1a1aa;font-size:12px;text-align:center;">Heraclaus Digital Team</p>
    </div>`;
  return await sendEmail(emailTarget, "Heraclaus Admin Suite Pro | Account Activated", plainBody, htmlBody);
}

async function postDiscord(webhookUrl: string, payload: unknown) {
  if (!webhookUrl) return;
  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    console.error("Discord webhook failed:", err);
  }
}

function formatDiscordNotes(rawNotes: string): string {
  if (!rawNotes || !rawNotes.trim()) return "";
  const parts = rawNotes.split("|||");
  const en = richHtmlToPlainText(parts[0] ?? "");
  const id = richHtmlToPlainText(parts[1] ?? "");
  const lines: string[] = [];
  if (en) lines.push(`🇬🇧 ${en}`);
  if (id) lines.push(`🇮🇩 ${id}`);
  return lines.join("\n").slice(0, 1000);
}

function formatEmailNotes(rawNotes: string, title: string, icon: string, color: string): string {
  if (!rawNotes || !rawNotes.trim()) return "";
  const parts = rawNotes.split("|||");
  const enNotes = parts[0] ? richHtmlForEmail(parts[0]) : "";
  const idNotes = parts[1] ? richHtmlForEmail(parts[1]) : "";
  if (!enNotes && !idNotes) return "";
  let html = `<h3 style="color:#3f3f46;border-bottom:2px solid #f4f4f5;padding-bottom:5px;margin-top:25px;font-size:16px;">${icon} ${title}</h3>`;
  if (enNotes) {
    html += `<div style="margin-bottom:12px;"><strong>🇬🇧 English</strong><div style="margin-top:6px;padding:10px 14px;background:#f4f4f5;border-left:4px solid ${color};color:#52525b;font-size:14px;">${enNotes}</div></div>`;
  }
  if (idNotes) {
    html += `<div style="margin-bottom:12px;"><strong>🇮🇩 Indonesia</strong><div style="margin-top:6px;padding:10px 14px;background:#f4f4f5;border-left:4px solid ${color};color:#52525b;font-size:14px;">${idNotes}</div></div>`;
  }
  return html;
}


// =============================================================================
// Studio Addon Helpers (Catalog, Library, Orders, Visitor Stats)
// =============================================================================
function detectCountryCode(req: Request): string {
  const raw =
    req.headers.get("cf-ipcountry") ||
    req.headers.get("x-vercel-ip-country") ||
    req.headers.get("x-country-code") ||
    req.headers.get("fly-client-country") ||
    "ID";
  const cleaned = String(raw).trim().toUpperCase();
  return /^[A-Z]{2}$/.test(cleaned) && cleaned !== "XX" ? cleaned : "ID";
}


async function evaluateVoucher(
  rawCode: string,
  subtotalIdr: number,
  subtotalUsd = 0,
  checkoutCurrency = "IDR",
  language = "id",
) {
  const code = String(rawCode || "").trim().toUpperCase();
  const currency = String(checkoutCurrency || "IDR").toUpperCase() === "USD" ? "USD" : "IDR";
  const isEn = String(language || "id").toLowerCase() === "en";
  if (!code) return { valid: false, message: isEn ? "Enter a voucher code." : "Masukkan kode voucher." };

  const { data: v } = await supabase
    .from("vouchers")
    .select("*")
    .eq("code", code)
    .maybeSingle();

  if (!v || !v.is_active) {
    return { valid: false, message: isEn ? "Voucher code was not found or is inactive." : "Kode voucher tidak ditemukan atau sudah tidak aktif." };
  }
  if (v.expires_at && new Date(v.expires_at).getTime() <= Date.now()) {
    return { valid: false, message: isEn ? "This voucher has expired." : "Kode voucher sudah kedaluwarsa." };
  }
  if (Number(v.max_uses) > 0 && Number(v.used_count) >= Number(v.max_uses)) {
    return { valid: false, message: isEn ? "This voucher has reached its usage limit." : "Kuota penggunaan voucher sudah habis." };
  }

  // Legacy vouchers are read using their old currency/value until the dual-currency migration is applied.
  const legacyCurrency = String(v.currency || "IDR").toUpperCase() === "USD" ? "USD" : "IDR";
  const idrValue = Number(v.discount_value_idr ?? (legacyCurrency === "IDR" ? v.discount_value : 0) ?? 0);
  const usdValue = Number(v.discount_value_usd ?? (legacyCurrency === "USD" ? v.discount_value : 0) ?? 0);
  const minIdr = Number(v.min_purchase_idr ?? (legacyCurrency === "IDR" ? v.min_purchase_value : 0) ?? 0);
  const minUsd = Number(v.min_purchase_usd ?? (legacyCurrency === "USD" ? v.min_purchase_value : 0) ?? 0);
  const subtotalIdrSafe = Math.max(0, Number(subtotalIdr || 0));
  const subtotalUsdSafe = Math.max(0, Number(subtotalUsd || 0));
  const selectedValue = currency === "USD" ? usdValue : idrValue;
  const selectedMin = currency === "USD" ? minUsd : minIdr;
  const selectedSubtotal = currency === "USD" ? subtotalUsdSafe : subtotalIdrSafe;

  if (!Number.isFinite(selectedValue) || selectedValue <= 0) {
    return {
      valid: false,
      message: isEn
        ? `This voucher is not configured for ${currency} checkout.`
        : `Voucher ini belum diatur untuk checkout ${currency}.`,
    };
  }
  if (selectedSubtotal < selectedMin) {
    const minLabel = currency === "USD"
      ? `$${selectedMin.toFixed(2)}`
      : `Rp ${Math.round(selectedMin).toLocaleString("id-ID")}`;
    return {
      valid: false,
      message: isEn
        ? `Minimum purchase is ${minLabel} for this voucher.`
        : `Minimal belanja ${minLabel} untuk voucher ini.`,
    };
  }

  const discountFor = (subtotal: number, rawValue: number, curr: "IDR" | "USD") => {
    if (!Number.isFinite(rawValue) || rawValue <= 0) return 0;
    const computed = v.discount_type === "PERCENT" ? (subtotal * rawValue) / 100 : rawValue;
    return curr === "USD"
      ? Number(Math.min(subtotal, Math.max(0, computed)).toFixed(2))
      : Math.min(subtotal, Math.max(0, Math.round(computed)));
  };
  const discountIdr = discountFor(subtotalIdrSafe, idrValue, "IDR");
  const discountUsd = discountFor(subtotalUsdSafe, usdValue, "USD");
  const selectedDiscount = currency === "USD" ? discountUsd : discountIdr;

  return {
    valid: true,
    code: v.code,
    description: v.description || "",
    description_en: v.description_en || "",
    description_id: v.description_id || "",
    discount_type: v.discount_type,
    discount_value: selectedValue,
    discount_value_idr: idrValue,
    discount_value_usd: usdValue,
    currency,
    applied_currency: currency,
    discount_idr: discountIdr,
    discount_usd: discountUsd,
    final_total_idr: Math.max(0, subtotalIdrSafe - discountIdr),
    final_total_usd: Number(Math.max(0, subtotalUsdSafe - discountUsd).toFixed(2)),
    selected_discount: selectedDiscount,
  };
}

async function getActiveVouchers() {
  const now = Date.now();
  const { data, error } = await supabase
    .from("vouchers")
    .select("code, description_en, description_id, discount_type, discount_value, currency, discount_value_idr, discount_value_usd, min_purchase_idr, min_purchase_usd, max_uses, used_count, expires_at, created_at")
    .eq("is_active", true)
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) throw new Error(error.message);
  return (data ?? []).filter((v) => {
    const notExpired = !v.expires_at || new Date(v.expires_at).getTime() > now;
    const hasQuota = Number(v.max_uses || 0) <= 0 || Number(v.used_count || 0) < Number(v.max_uses);
    return notExpired && hasQuota;
  });
}

async function getActiveAddons() {
  const { data, error } = await supabase
    .from("addons")
    .select("*")
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false });
  if (error) {
    console.error("getActiveAddons error:", error);
    return [];
  }
  return data ?? [];
}

async function getVisitorStats() {
  const { count: totalVisits } = await supabase
    .from("visitor_logs")
    .select("*", { count: "exact", head: true });

  const { data: rows } = await supabase
    .from("visitor_logs")
    .select("visitor_hash, country_code, visit_date")
    .order("visit_date", { ascending: false })
    .limit(5000);

  const uniqueSet = new Set<string>();
  const countryMap = new Map<string, number>();
  const todayStr = new Date().toISOString().slice(0, 10);
  let todayVisits = 0;

  for (const r of rows ?? []) {
    uniqueSet.add(String(r.visitor_hash));
    const cc = String(r.country_code || "ID").toUpperCase();
    countryMap.set(cc, (countryMap.get(cc) ?? 0) + 1);
    if (String(r.visit_date) === todayStr) todayVisits += 1;
  }

  const countries = Array.from(countryMap.entries())
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const { count: totalMembers } = await supabase
    .from("members")
    .select("*", { count: "exact", head: true })
    .eq("status", "APPROVED");

  const { data: addons } = await supabase
    .from("addons")
    .select("downloads_count")
    .eq("is_active", true);

  const CURSEFORGE_BASE_DOWNLOADS = 140000;
  const totalDownloads = CURSEFORGE_BASE_DOWNLOADS + (addons ?? []).reduce(
    (sum, a) => sum + Number(a.downloads_count ?? 0),
    0,
  );

  return {
    totalVisits: totalVisits ?? (rows?.length ?? 0),
    uniqueVisitors: uniqueSet.size,
    todayVisits,
    totalMembers: totalMembers ?? 0,
    totalDownloads,
    totalAddons: (addons ?? []).length,
    countries,
  };
}

async function syncMemberLibrary(member: Record<string, unknown>) {
  const memberId = Number(member.id);
  const tier = String(member.account_tier || "SUITE").toUpperCase();
  const isApproved = String(member.status || "") === "APPROVED";
  const hasLicense = String(member.addon_license ?? "").trim().length > 0;
  const isLegacySuite = isApproved && (tier === "SUITE" || hasLicense);

  // Auto-grant Heraclaus Suite to legacy approved SUITE members (idempotent)
  if (isLegacySuite) {
    const { data: suiteAddons } = await supabase
      .from("addons")
      .select("id")
      .eq("is_suite_legacy", true);
    for (const sa of suiteAddons ?? []) {
      await supabase
        .from("member_library")
        .upsert(
          {
            member_id: memberId,
            addon_id: sa.id,
            source: "LEGACY_SUITE",
          },
          { onConflict: "member_id,addon_id", ignoreDuplicates: true },
        );
    }
  }

  const { data: rows } = await supabase
    .from("member_library")
    .select("addon_id, source, claimed_at, order_id, addons(*)")
    .eq("member_id", memberId)
    .order("claimed_at", { ascending: false });

  const library = (rows ?? []).map((r: Record<string, unknown>) => ({
    addon_id: r.addon_id,
    source: r.source,
    claimed_at: r.claimed_at,
    order_id: r.order_id,
    addon: r.addons ?? null,
  }));

  // Guarantee Heraclaus Admin Suite Pro card is ALWAYS present for Suite members
  // even if the DB row hasn't been seeded yet.
  if (isLegacySuite && !library.some((x) => String(x.addon_id) === "heraclaus-suite")) {
    const { data: suiteRow } = await supabase
      .from("addons")
      .select("*")
      .eq("id", "heraclaus-suite")
      .maybeSingle();
    const history = await getAddonHistory("heraclaus-suite");
    const latestLink = history.length ? history[0].link : "changelog.html";
    const latestVer = history.length ? history[0].versionName : "v4.0";
    library.unshift({
      addon_id: "heraclaus-suite",
      source: "LEGACY_SUITE",
      claimed_at: member.created_at ?? new Date().toISOString(),
      order_id: null,
      addon: suiteRow ?? {
        id: "heraclaus-suite",
        slug: "heraclaus-suite",
        title: "Heraclaus Admin Suite Pro",
        title_en: "Heraclaus Admin Suite Pro",
        title_id: "Heraclaus Admin Suite Pro",
        subtitle: "Sistem administrasi, moderasi, dan keamanan server Bedrock all-in-one.",
        category: "Script",
        addon_type: "PAID",
        version: latestVer,
        mc_version: "1.21+",
        image_url: "https://images.unsplash.com/photo-1614850523296-d8c1af93d400?auto=format&fit=crop&w=900&q=80",
        download_url: latestLink,
        is_suite_legacy: true,
      },
    });
  }

  const ownedIds = library.map((x) => String(x.addon_id));
  return { library, ownedIds };
}

function getMemberProfileFields(member: Record<string, unknown>) {
  const photoPath = String(member.profile_photo_path ?? "");
  const photoUrl = photoPath
    ? supabase.storage.from(MEMBER_AVATAR_BUCKET).getPublicUrl(photoPath).data.publicUrl
    : "";
  return {
    fullName: String(member.full_name || ""),
    displayName: String(member.display_name || member.gamertag || "Player"),
    discord: String(member.discord || ""),
    country: String(member.country || ""),
    bio: String(member.bio || ""),
    profilePhotoUrl: photoUrl,
  };
}

function validateOptionalHttpUrl(raw: unknown, label: string): string {
  const value = String(raw ?? "").trim();
  if (!value) return "";
  let parsed: URL;
  try { parsed = new URL(value); } catch { throw new Error(`${label} must be a valid URL.`); }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`${label} must use HTTP or HTTPS.`);
  }
  return parsed.toString();
}

async function resolveAddonThumbnail(
  dataUrlRaw: unknown,
  urlRaw: unknown,
  entityFolder: string,
  label: string,
): Promise<string> {
  const dataUrl = String(dataUrlRaw ?? "").trim();
  if (!dataUrl) return validateOptionalHttpUrl(urlRaw, label);
  if (dataUrl.length > 2850000) throw new Error(`${label} image is too large. Maximum file size is 2 MB.`);
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) throw new Error(`${label} must be a PNG, JPG, or WEBP image.`);
  const mimeType = match[1];
  const bytes = base64ToBytes(match[2]);
  if (bytes.byteLength > 2097152) throw new Error(`${label} image is too large. Maximum file size is 2 MB.`);

  const isPng = mimeType === "image/png" && bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
  const isJpeg = mimeType === "image/jpeg" && bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isWebp = mimeType === "image/webp" && bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  if (!isPng && !isJpeg && !isWebp) throw new Error(`${label} is not a valid PNG, JPG, or WEBP image.`);

  const extension = mimeType === "image/png" ? "png" : mimeType === "image/jpeg" ? "jpg" : "webp";
  const safeFolder = String(entityFolder || "general").replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 80) || "general";
  const path = `${safeFolder}/${Date.now()}-${randomHex(4)}.${extension}`;
  const { error } = await supabase.storage.from(ADDON_THUMBNAIL_BUCKET).upload(path, bytes, {
    contentType: mimeType,
    cacheControl: "31536000",
    upsert: false,
  });
  if (error) throw new Error(`Could not upload ${label.toLowerCase()}: ${error.message}`);
  return supabase.storage.from(ADDON_THUMBNAIL_BUCKET).getPublicUrl(path).data.publicUrl;
}


async function memberLoginResult(member: Record<string, unknown>) {
  const history = await getAddonHistory("heraclaus-suite");
  const accountTier = String(member.account_tier || "SUITE").toUpperCase();
  const isSuiteMember = accountTier === "SUITE";
  let addonLicense = String(member.addon_license ?? "");
  if (isSuiteMember && !addonLicense.startsWith("HERA2.")) {
    try {
      const signed = await generateAddonLicense(String(member.gamertag));
      await archiveLegacyKey(String(member.gamertag), addonLicense);
      addonLicense = signed;
      await supabase.from("members").update({ addon_license: addonLicense }).eq("id", member.id);
    } catch (err) {
      console.error("Signed license not configured:", err);
      addonLicense = "";
    }
  }
  await supabase
    .from("members")
    .update({ last_active: new Date().toISOString() })
    .eq("id", member.id);
  const { data: link } = await supabase
    .from("member_google_links")
    .select("*")
    .ilike("heraclaus_email", String(member.email))
    .maybeSingle();
  const { ownedIds } = await syncMemberLibrary(member);
  const sess = await createMemberLogin({
    id: Number(member.id),
    email: String(member.email),
    portal_key: String(member.portal_key),
  });
  return {
    status: "success",
    gamertag: member.gamertag,
    email: member.email,
    discord: member.discord ?? "-",
    ...getMemberProfileFields(member),
    accountTier,
    hasSuiteAccess: isSuiteMember || addonLicense.startsWith("HERA2."),
    ownedAddonIds: ownedIds,
    downloadLink: history.length ? history[0].link : "#",
    addonLicense: isSuiteMember ? addonLicense : "",
    addonHistory: isSuiteMember ? history : [],
    googleLinked: !!link,
    googleEmail: link ? link.google_email : "",
    memberToken: sess.token,
    expiresAt: sess.expiresAt,
  };
}

// =============================================================================
// Main HTTP Router
// =============================================================================
serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders(origin) });
  }

  try {
    const url = new URL(req.url);

    // -------------------------------------------------------------------------
    // GET Actions
    // -------------------------------------------------------------------------
    if (req.method === "GET") {
      const action = url.searchParams.get("action") ?? "";

      if (action === "get_free_version") {
        return jsonResponse({ status: "success", data: await getFreeVersion() }, origin);
      }
      if (action === "get_portfolio") {
        return jsonResponse({ status: "success", portfolio: await getPortfolio() }, origin);
      }
      if (action === "get_servers") {
        return jsonResponse({ status: "success", servers: await getMemberServers() }, origin);
      }
      if (action === "get_changelog") {
        const addonId = String(url.searchParams.get("addon_id") ?? "").trim();
        return jsonResponse({ status: "success", changelogs: await getAddonHistory(addonId || undefined) }, origin);
      }
      if (action === "get_docs") {
        return jsonResponse({ status: "success", docs: await getDocs() }, origin);
      }
      if (action === "get_stats") {
        const { data: rows } = await supabase
          .from("members")
          .select("gamertag, email, created_at")
          .eq("status", "APPROVED")
          .order("created_at", { ascending: false });
        const members = (rows ?? []).map((r) => {
          const raw = String(r.email ?? "");
          let masked = "-";
          if (raw.includes("@")) {
            const [u, d] = raw.split("@");
            masked = `${u.slice(0, 3)}***@${d}`;
          }
          return { gamertag: r.gamertag, email: masked };
        });
        return jsonResponse({ status: "success", activeUsers: members.length, members }, origin);
      }
      if (action === "get_addons") {
        const addons = await getActiveAddons();
        return jsonResponse({ status: "success", addons }, origin);
      }
      if (action === "get_active_vouchers") {
        const vouchers = await getActiveVouchers();
        return jsonResponse({ status: "success", vouchers }, origin);
      }
      if (action === "get_visitor_stats") {
        const stats = await getVisitorStats();
        return jsonResponse({ status: "success", stats }, origin);
      }
      if (action === "health") {
        return jsonResponse({ status: "success", service: "heradigital-supabase-api" }, origin);
      }
      return jsonResponse({ status: "error", message: "Invalid action." }, origin, 400);
    }

    // -------------------------------------------------------------------------
    // POST Actions
    // -------------------------------------------------------------------------
    const rawBody = await req.text();
    const data: Record<string, unknown> = rawBody ? JSON.parse(rawBody) : {};
    const action = String(data.action ?? "");

    // ---- Database Login Status & Optional Google Identity ----
    if (action === "member_session_status") {
      const m = await getValidMemberLogin(data);
      return jsonResponse({ status: m ? "success" : "error", profile: m ? {
        gamertag: m.gamertag,
        email: m.email,
        accountTier: String(m.account_tier || "SUITE").toUpperCase(),
        ...getMemberProfileFields(m),
      } : null }, origin);
    }

    if (action === "member_logout") {
      if (typeof data.memberToken === "string" && /^[a-f0-9]{64}$/.test(data.memberToken)) {
        const hash = await sha256Hex(data.memberToken);
        await supabase.from("app_sessions").delete().eq("token_hash", hash);
      }
      return jsonResponse({ status: "success" }, origin);
    }

    if (action === "login") {
      const email = String(data.email ?? "").trim();
      const key = String(data.licenseKey ?? "").trim();
      const { data: rows } = await supabase
        .from("members")
        .select("*")
        .ilike("email", email)
        .order("id", { ascending: false });
      for (const row of rows ?? []) {
        const match = await verifyPassword(key, String(row.portal_key ?? ""));
        if (match) {
          // Auto-upgrade plaintext password ke salted SHA-256 saat login berhasil
          if (!String(row.portal_key ?? "").startsWith("sha256:")) {
            const newHash = await hashPassword(key);
            await supabase.from("members").update({ portal_key: newHash }).eq("id", row.id);
            row.portal_key = newHash;
          }
          if (row.status === "APPROVED") {
            return jsonResponse(await memberLoginResult(row), origin);
          }
          if (row.status === "PENDING") {
            return jsonResponse({ status: "error", message: "Account under verification." }, origin);
          }
          return jsonResponse({ status: "error", message: "Payment rejected or suspended." }, origin);
        }
      }
      return jsonResponse({ status: "error", message: "Invalid Email or Portal Key!" }, origin);
    }

    if (action === "google_login") {
      const identity = await verifyGoogleIdentity(String(data.idToken ?? ""));
      const ownerSub = await getSetting<string>("owner_google_sub", "");
      if (ownerSub && identity.sub === ownerSub) {
        const ownerSess = await createAdminLogin();
        return jsonResponse({
          status: "success",
          role: "admin",
          adminToken: ownerSess.adminToken,
          expiresAt: ownerSess.expiresAt,
          history: await getAddonHistory("heraclaus-suite"),
          ownerBound: true,
          authMethod: "google",
          ownerGoogleEmail: identity.email,
        }, origin);
      }
      const { data: link } = await supabase
        .from("member_google_links")
        .select("*")
        .eq("google_sub", identity.sub)
        .maybeSingle();
      if (!link) {
        throw new Error("This Google account is not linked to any Heraclaus account yet.");
      }
      const { data: member } = await supabase
        .from("members")
        .select("*")
        .ilike("email", link.heraclaus_email)
        .order("id", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!member || member.status !== "APPROVED") {
        throw new Error("Linked member account is not active.");
      }
      const res = await memberLoginResult(member);
      return jsonResponse({ ...res, role: "user" }, origin);
    }

    if (action === "google_bind" || action === "google_unbind") {
      const member = await requireMemberLogin(data);
      const portalKey = String(data.portalKey ?? "");
      const valid = await verifyPassword(portalKey, String(member.portal_key ?? ""));
      if (!valid) throw new Error("Incorrect Portal Key.");
      if (action === "google_unbind") {
        await supabase
          .from("member_google_links")
          .delete()
          .ilike("heraclaus_email", member.email);
        return jsonResponse({ status: "success", googleLinked: false, googleEmail: "" }, origin);
      }
      const identity = await verifyGoogleIdentity(String(data.idToken ?? ""));
      const { data: existingSub } = await supabase
        .from("member_google_links")
        .select("*")
        .eq("google_sub", identity.sub)
        .maybeSingle();
      if (existingSub && existingSub.heraclaus_email.toLowerCase() !== member.email.toLowerCase()) {
        throw new Error("This Google account is already linked to another member.");
      }
      await supabase.from("member_google_links").upsert({
        heraclaus_email: member.email.toLowerCase(),
        google_sub: identity.sub,
        google_email: identity.email,
        linked_at: new Date().toISOString(),
      }, { onConflict: "heraclaus_email" });
      return jsonResponse({ status: "success", googleLinked: true, googleEmail: identity.email }, origin);
    }

    if (action === "member_update_profile") {
      const member = await requireMemberLogin(data);
      const fullName = String(data.fullName ?? "").trim();
      const displayName = String(data.displayName ?? "").trim();
      const discord = String(data.discord ?? "").trim();
      const country = String(data.country ?? "").trim();
      const bio = String(data.bio ?? "").trim();
      if (fullName.length > 80) throw new Error("Full name must be 80 characters or fewer.");
      if (!displayName || displayName.length > 40) throw new Error("Display name must contain 1-40 characters.");
      if (discord.length > 80) throw new Error("Discord username must be 80 characters or fewer.");
      if (country.length > 60) throw new Error("Country must be 60 characters or fewer.");
      if (bio.length > 280) throw new Error("About me must be 280 characters or fewer.");

      const oldPhotoPath = String(member.profile_photo_path ?? "");
      let nextPhotoPath = oldPhotoPath;
      const avatarDataUrl = String(data.avatarDataUrl ?? "");
      if (avatarDataUrl) {
        if (avatarDataUrl.length > 2850000) throw new Error("Profile photo is too large. Maximum file size is 2 MB.");
        const match = avatarDataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
        if (!match) throw new Error("Use a PNG, JPG, or WEBP profile photo.");
        const mimeType = match[1];
        const bytes = base64ToBytes(match[2]);
        if (bytes.byteLength > 2097152) throw new Error("Profile photo is too large. Maximum file size is 2 MB.");
        const isPng = mimeType === "image/png" && bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
        const isJpeg = mimeType === "image/jpeg" && bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
        const isWebp = mimeType === "image/webp" && bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
        if (!isPng && !isJpeg && !isWebp) throw new Error("The selected file is not a valid PNG, JPG, or WEBP image.");
        const ext = mimeType === "image/png" ? "png" : mimeType === "image/jpeg" ? "jpg" : "webp";
        nextPhotoPath = `${member.id}/avatar-${Date.now()}-${randomHex(4)}.${ext}`;
        const { error: uploadError } = await supabase.storage.from(MEMBER_AVATAR_BUCKET).upload(nextPhotoPath, bytes, {
          contentType: mimeType,
          cacheControl: "3600",
          upsert: false,
        });
        if (uploadError) throw new Error(`Could not upload profile photo: ${uploadError.message}`);
      } else if (data.removeProfilePhoto === true) {
        nextPhotoPath = "";
      }

      const updatePayload = {
        full_name: fullName,
        display_name: displayName,
        discord: discord || "-",
        country,
        bio,
        profile_photo_path: nextPhotoPath,
      };
      const { data: updated, error: updateError } = await supabase.from("members")
        .update(updatePayload).eq("id", member.id).select("*").single();
      if (updateError || !updated) {
        if (nextPhotoPath && nextPhotoPath !== oldPhotoPath) await supabase.storage.from(MEMBER_AVATAR_BUCKET).remove([nextPhotoPath]);
        throw new Error(updateError?.message || "Could not save member profile.");
      }
      if (oldPhotoPath && oldPhotoPath !== nextPhotoPath && oldPhotoPath.startsWith(`${member.id}/`)) {
        await supabase.storage.from(MEMBER_AVATAR_BUCKET).remove([oldPhotoPath]);
      }
      return jsonResponse({ status: "success", profile: {
        gamertag: updated.gamertag,
        email: updated.email,
        ...getMemberProfileFields(updated),
      } }, origin);
    }

    if (action === "change_password") {
      const member = await requireMemberLogin(data);
      const oldKey = String(data.oldKey ?? "");
      const newKey = String(data.newKey ?? "");
      if (newKey.length < 5 || newKey.length > 128) {
        throw new Error("New password must be 5-128 characters");
      }
      const ok = await verifyPassword(oldKey, String(member.portal_key ?? ""));
      if (!ok) return jsonResponse({ status: "error", message: "Incorrect current password." }, origin);
      if (member.last_pw_change) {
        const diffDays = Math.floor(
          Math.abs(Date.now() - new Date(member.last_pw_change).getTime()) / 86400000
        );
        if (diffDays < 30) {
          return jsonResponse({
            status: "error",
            message: `Only 1 password change allowed every 30 days. Try again in ${30 - diffDays} days.`,
          }, origin);
        }
      }
      const newHash = await hashPassword(newKey);
      await supabase
        .from("members")
        .update({ portal_key: newHash, last_pw_change: new Date().toISOString() })
        .eq("id", member.id);
      if (typeof data.memberToken === "string") {
        await supabase.from("app_sessions").delete().eq("token_hash", await sha256Hex(data.memberToken));
      }
      const renewed = await createMemberLogin({
        id: member.id,
        email: member.email,
        portal_key: newHash,
      });
      return jsonResponse({
        status: "success",
        message: "Password updated successfully!",
        memberToken: renewed.token,
        expiresAt: renewed.expiresAt,
      }, origin);
    }

    // ---- Admin Auth ----
    if (action === "admin_auth_config") {
      const ownerSub = await getSetting<string>("owner_google_sub", "");
      return jsonResponse({
        status: "success",
        ownerBound: !!ownerSub,
        authFlow: "supabase-db-auth-v1",
      }, origin);
    }

    if (action === "admin_login") {
      const ownerSub = await getSetting<string>("owner_google_sub", "");
      if (ownerSub) {
        throw new Error("Password admin login is disabled after Owner Google binding. Please sign in with Google.");
      }
      if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length < 16) {
        throw new Error("ADMIN_PASSWORD belum dikonfigurasi (minimal 16 karakter) di Supabase Secrets.");
      }
      if (String(data.adminPassword ?? "") !== ADMIN_PASSWORD) {
        return jsonResponse({ status: "error", message: "Invalid admin password." }, origin);
      }
      const sess = await createAdminLogin();
      return jsonResponse({
        status: "success",
        role: "admin",
        adminToken: sess.adminToken,
        expiresAt: sess.expiresAt,
        history: await getAddonHistory("heraclaus-suite"),
        ownerBound: false,
      }, origin);
    }

    if (action === "admin_google_login") {
      const ownerSub = await getSetting<string>("owner_google_sub", "");
      if (!ownerSub) {
        throw new Error("Owner Google account is not configured. Complete one-time binding first.");
      }
      const identity = await verifyGoogleIdentity(String(data.idToken ?? ""));
      if (identity.sub !== ownerSub) {
        throw new Error("This Google account is not authorized as Heraclaus Owner.");
      }
      const sess = await createAdminLogin();
      return jsonResponse({
        status: "success",
        role: "admin",
        adminToken: sess.adminToken,
        expiresAt: sess.expiresAt,
        history: await getAddonHistory("heraclaus-suite"),
        ownerBound: true,
        authMethod: "google",
        ownerGoogleEmail: identity.email,
      }, origin);
    }

    if (action === "admin_bind_owner_google") {
      const ownerSub = await getSetting<string>("owner_google_sub", "");
      if (ownerSub) {
        throw new Error("Owner Google is already bound. Rebinding is disabled for security.");
      }
      await requireAdminLogin(data);
      if (!ADMIN_PASSWORD || String(data.adminPassword ?? "") !== ADMIN_PASSWORD) {
        throw new Error("One-time owner binding requires valid password confirmation.");
      }
      const identity = await verifyGoogleIdentity(String(data.idToken ?? ""));
      await setSetting("owner_google_sub", identity.sub);
      await setSetting("owner_google_email", identity.email);
      await setSetting("admin_session_epoch", randomHex(16));
      const upgraded = await createAdminLogin();
      return jsonResponse({
        status: "success",
        adminToken: upgraded.adminToken,
        expiresAt: upgraded.expiresAt,
        ownerBound: true,
        authMethod: "google",
        ownerGoogleEmail: identity.email,
      }, origin);
    }

    if (action === "admin_session_status") {
      return jsonResponse({ status: (await isValidAdminLogin(data)) ? "success" : "error" }, origin);
    }

    if (action === "admin_logout") {
      if (await isValidAdminLogin(data)) {
        await supabase.from("app_sessions").delete().eq("token_hash", await sha256Hex(String(data.adminToken)));
      }
      return jsonResponse({ status: "success" }, origin);
    }

    // ---- Guard untuk semua action admin_* ----
    if (/^admin_/.test(action)) {
      await requireAdminLogin(data);
    }

    // ---- Docs ----
    if (action === "get_docs") {
      return jsonResponse({ status: "success", docs: await getDocs() }, origin);
    }

    if (action === "admin_add_doc") {
      const id = Date.now().toString();
      await supabase.from("docs_items").insert({
        id,
        cat_en: String(data.catEn ?? ""),
        cat_id: String(data.catId ?? ""),
        cat_order: Number(data.catOrder ?? 1),
        title_en: String(data.titleEn ?? ""),
        title_id: String(data.titleId ?? ""),
        content_en: String(data.contentEn ?? ""),
        content_id: String(data.contentId ?? ""),
        item_order: Number(data.order ?? 1),
      });
      return jsonResponse({ status: "success", docs: await getDocs() }, origin);
    }

    if (action === "admin_edit_doc") {
      await supabase.from("docs_items").update({
        cat_en: String(data.catEn ?? ""),
        cat_id: String(data.catId ?? ""),
        cat_order: Number(data.catOrder ?? 1),
        title_en: String(data.titleEn ?? ""),
        title_id: String(data.titleId ?? ""),
        content_en: String(data.contentEn ?? ""),
        content_id: String(data.contentId ?? ""),
        item_order: Number(data.order ?? 1),
      }).eq("id", String(data.docId));
      return jsonResponse({ status: "success", docs: await getDocs() }, origin);
    }

    if (action === "admin_delete_doc") {
      await supabase.from("docs_items").delete().eq("id", String(data.docId));
      return jsonResponse({ status: "success", docs: await getDocs() }, origin);
    }

    if (action === "admin_update_orders") {
      const updates = Array.isArray(data.updates) ? data.updates : [];
      for (const u of updates as Array<Record<string, unknown>>) {
        await supabase.from("docs_items").update({
          cat_order: Number(u.catOrder ?? 1),
          item_order: Number(u.order ?? 1),
        }).eq("id", String(u.id));
      }
      return jsonResponse({ status: "success", docs: await getDocs() }, origin);
    }

    // ---- Newsletter Subscribe ----
    if (action === "subscribe") {
      const email = String(data.email ?? "").trim().toLowerCase();
      if (!email.includes("@")) return jsonResponse({ status: "error", message: "Invalid email" }, origin);
      await supabase.from("subscribers").upsert({ email }, { onConflict: "email" });
      return jsonResponse({ status: "success" }, origin);
    }

    // ---- Free Version ----
    if (action === "admin_update_free_version") {
      const freeData = {
        version: String(data.version ?? ""),
        link: String(data.link ?? ""),
        special: String(data.special ?? ""),
      };
      await setSetting("free_version", freeData);
      await postDiscord(DISCORD_WEBHOOK_UPDATE, {
        content: "📢 @everyone **A new FREE update is available!**",
        embeds: [{
          title: `🎉 Admin Suite ${freeData.version}`,
          description: `Download securely here:\n\n[📥 Download Here](${freeData.link})\n\n*Want all premium features?* [Upgrade to Pro License](${SITE_URL})`,
          color: 3447003,
          timestamp: new Date().toISOString(),
        }],
      });
      if (data.sendEmail) {
        const subject = `🎉 New Free Release: Admin Suite ${freeData.version}`;
        const body = `Hello!\n\nA new FREE version of Admin Suite (${freeData.version}) is now available!\n\nDownload: ${freeData.link}\n\nHeraclaus Team`;
        await sendEmailToAll(subject, body, null);
      }
      return jsonResponse({ status: "success", freeVersion: freeData }, origin);
    }

    // ---- Global Announcement ----
    if (action === "admin_send_announcement") {
      const sendLang = String(data.lang ?? "id").toLowerCase() === "en" ? "en" : "id";
      const subject = String((sendLang === "en" ? data.subjectEn : data.subjectId) ?? data.subject ?? "");
      const body = String((sendLang === "en" ? data.bodyEn : data.bodyId) ?? data.body ?? "");
      const imageUrl = String(data.imageUrl ?? "");
      if (data.sendEmail) {
        const html = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px;border:1px solid #e4e4e7;border-radius:12px;background:#fff;">
          <h2 style="color:#8b5cf6;text-align:center;">${escapeHtml(subject)}</h2>
          <p style="color:#3f3f46;line-height:1.6;white-space:pre-wrap;">${escapeHtml(body)}</p>
          ${imageUrl ? `<div style="text-align:center;margin-top:20px;"><img src="${escapeHtml(imageUrl)}" style="max-width:100%;border-radius:8px;" alt="Announcement"></div>` : ""}
          <hr style="border:none;border-top:1px solid #e4e4e7;margin:20px 0;">
          <p style="color:#a1a1aa;font-size:12px;text-align:center;"><b>Heraclaus Admin Suite</b></p>
        </div>`;
        await sendEmailToAll(subject, body, html);
      }
      const embed: Record<string, unknown> = {
        title: `📣 ${subject}`,
        description: body,
        color: 15105570,
        timestamp: new Date().toISOString(),
      };
      if (imageUrl) embed.image = { url: imageUrl };
      await postDiscord(DISCORD_WEBHOOK_UPDATE, {
        content: "📢 @everyone **Global Announcement / Pengumuman**",
        embeds: [embed],
      });
      const msg = data.sendEmail
        ? "Announcement sent successfully to Email & Discord!"
        : "Announcement sent successfully to Discord only!";
      return jsonResponse({ status: "success", message: msg }, origin);
    }

    // ---- Portfolio ----
    if (action === "get_portfolio") {
      return jsonResponse({ status: "success", portfolio: await getPortfolio() }, origin);
    }

    if (action === "admin_add_portfolio") {
      const p = (data.project ?? {}) as Record<string, unknown>;
      await supabase.from("portfolio_items").insert({
        id: Date.now().toString(),
        category: String(p.category ?? ""),
        image: String(p.image ?? ""),
        link: String(p.link ?? ""),
        title_en: String(p.titleEn ?? ""),
        title_id: String(p.titleId ?? ""),
        desc_en: String(p.descEn ?? ""),
        desc_id: String(p.descId ?? ""),
        tags: Array.isArray(p.tags) ? p.tags : [],
      });
      return jsonResponse({ status: "success", portfolio: await getPortfolio() }, origin);
    }

    if (action === "admin_edit_portfolio") {
      const p = (data.project ?? {}) as Record<string, unknown>;
      await supabase.from("portfolio_items").update({
        category: String(p.category ?? ""),
        image: String(p.image ?? ""),
        link: String(p.link ?? ""),
        title_en: String(p.titleEn ?? ""),
        title_id: String(p.titleId ?? ""),
        desc_en: String(p.descEn ?? ""),
        desc_id: String(p.descId ?? ""),
        tags: Array.isArray(p.tags) ? p.tags : [],
      }).eq("id", String(data.projectId));
      return jsonResponse({ status: "success", portfolio: await getPortfolio() }, origin);
    }

    if (action === "admin_delete_portfolio") {
      await supabase.from("portfolio_items").delete().eq("id", String(data.projectId));
      return jsonResponse({ status: "success", portfolio: await getPortfolio() }, origin);
    }

    // ---- Licenses ----
    if (action === "admin_generate_license") {
      const license = await generateAddonLicense(String(data.gamertag ?? ""));
      return jsonResponse({ status: "success", license }, origin);
    }

    if (action === "admin_regenerate_global_keys") {
      const { data: members } = await supabase
        .from("members")
        .select("id, gamertag, addon_license")
        .eq("status", "APPROVED");
      let changed = 0;
      for (const m of members ?? []) {
        const newLic = await generateAddonLicense(m.gamertag);
        await archiveLegacyKey(m.gamertag, String(m.addon_license ?? ""));
        await supabase.from("members").update({ addon_license: newLic }).eq("id", m.id);
        changed++;
      }
      return jsonResponse({ status: "success", reissued: changed }, origin);
    }

    // ---- Releases ----
    if (action === "admin_publish_release") {
      await requireAdminLogin(data);
      const versionName = String(data.versionName ?? "").trim();
      const releaseDate = String(data.date ?? "").trim();
      if (!versionName || !releaseDate) throw new Error("Admin Suite version and release date are required.");
      const { data: suiteProduct, error: suiteLookupError } = await supabase
        .from("addons").select("id").eq("id", "heraclaus-suite").maybeSingle();
      if (suiteLookupError || !suiteProduct) throw new Error("The existing Admin Suite Library product could not be found.");

      const id = Date.now();
      const thumbnailUrl = await resolveAddonThumbnail(data.thumbnailDataUrl, data.thumbnailUrl, "heraclaus-suite/releases", "Admin Suite thumbnail");
      let suiteLinks: Record<string, string> = {};
      try { suiteLinks = JSON.parse(String(data.link ?? "{}")); } catch (_) { suiteLinks = {}; }
      const { error: releaseInsertError } = await supabase.from("releases").insert({
        id,
        addon_id: "heraclaus-suite",
        version_name: versionName,
        mc_version: String(data.mcVersion ?? "").trim(),
        release_date: releaseDate,
        download_link: String(data.link ?? ""),
        download_realms_url: String(suiteLinks.realms ?? ""),
        download_bds_url: String(suiteLinks.bds ?? ""),
        special: sanitizeBilingualRichText(data.special),
        added: sanitizeBilingualRichText(data.added),
        fixed: sanitizeBilingualRichText(data.fixed),
        removed: sanitizeBilingualRichText(data.removed),
        maintenance: sanitizeBilingualRichText(data.maintenance),
        thumbnail_url: thumbnailUrl,
        downloads: 0,
        sort_order: new Date().toISOString(),
      });
      if (releaseInsertError) throw new Error(releaseInsertError.message);

      const { error: suiteUpdateError } = await supabase.from("addons").update({
        version: versionName,
        mc_version: String(data.mcVersion ?? "").trim() || "1.21+",
        updated_at: new Date().toISOString(),
      }).eq("id", "heraclaus-suite");
      if (suiteUpdateError) throw new Error(suiteUpdateError.message);
      if (thumbnailUrl) {
        const { error: imageUpdateError } = await supabase.from("addons").update({ image_url: thumbnailUrl }).eq("id", "heraclaus-suite");
        if (imageUpdateError) throw new Error(imageUpdateError.message);
      }

      const fields = [
        { name: "⭐ Special Note", value: formatDiscordNotes(String(data.special ?? "")) },
        { name: "✨ New Features", value: formatDiscordNotes(String(data.added ?? "")) },
        { name: "🐛 Bug Fixes", value: formatDiscordNotes(String(data.fixed ?? "")) },
        { name: "🗑️ Removed", value: formatDiscordNotes(String(data.removed ?? "")) },
        { name: "🚧 Maintenance / Beta", value: formatDiscordNotes(String(data.maintenance ?? "")) },
      ].filter((f) => f.value);

      await postDiscord(DISCORD_WEBHOOK_UPDATE, {
        content: "📢 @everyone **New Update Released!**",
        embeds: [{
          title: `🚀 Admin Suite Pro ${data.versionName}`,
          description: `**Supported Minecraft:** \`${data.mcVersion || "Latest"}\`\n\n[🔑 Download via Client Portal](${CLIENT_PORTAL_URL})`,
          color: 9133311,
          fields,
          timestamp: new Date().toISOString(),
        }],
      });

      if (data.sendEmail) {
        const subject = `🚀 Update Available: Admin Suite Pro ${data.versionName}`;
        const plain = `A new update for Admin Suite Pro (${data.versionName}) is released.\nOpen Client Portal: ${CLIENT_PORTAL_URL}`;
        const html = `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e4e4e7;border-radius:12px;background:#fff;">
          <h2 style="color:#8b5cf6;text-align:center;margin-top:0;">🚀 Update Released!</h2>
          <p style="text-align:center;color:#71717a;"><b>Admin Suite Pro ${escapeHtml(data.versionName)}</b></p>
          ${data.mcVersion ? `<p><b>🎮 Supported Minecraft:</b> <code>${escapeHtml(data.mcVersion)}</code></p>` : ""}
          ${formatEmailNotes(String(data.special ?? ""), "Special Note", "⭐", "#f59e0b")}
          ${formatEmailNotes(String(data.added ?? ""), "New Features", "✨", "#10b981")}
          ${formatEmailNotes(String(data.fixed ?? ""), "Bug Fixes", "🐛", "#3b82f6")}
          ${formatEmailNotes(String(data.removed ?? ""), "Removed", "🗑️", "#f43f5e")}
          ${formatEmailNotes(String(data.maintenance ?? ""), "Maintenance / Beta", "🚧", "#a855f7")}
          <div style="text-align:center;margin:28px 0;">
            <a href="${CLIENT_PORTAL_URL}" style="background:#8b5cf6;color:#fff;padding:12px 26px;border-radius:8px;text-decoration:none;font-weight:600;">Login to Client Portal</a>
          </div>
        </div>`;
        await sendEmailToAll(subject, plain, html);
      }

      return jsonResponse({
        status: "success",
        message: "Release published successfully!",
        history: await getAddonHistory("heraclaus-suite"),
      }, origin);
    }

    if (action === "admin_edit_release") {
      await requireAdminLogin(data);
      const versionName = String(data.versionName ?? "").trim();
      const releaseDate = String(data.date ?? "").trim();
      if (!versionName || !releaseDate) throw new Error("Admin Suite version and release date are required.");
      const thumbnailUrl = await resolveAddonThumbnail(data.thumbnailDataUrl, data.thumbnailUrl, "heraclaus-suite/releases", "Admin Suite thumbnail");
      let suiteLinks: Record<string, string> = {};
      try { suiteLinks = JSON.parse(String(data.link ?? "{}")); } catch (_) { suiteLinks = {}; }
      const { error: editError } = await supabase.from("releases").update({
        addon_id: "heraclaus-suite",
        version_name: versionName,
        mc_version: String(data.mcVersion ?? ""),
        release_date: releaseDate,
        download_link: String(data.link ?? ""),
        download_realms_url: String(suiteLinks.realms ?? ""),
        download_bds_url: String(suiteLinks.bds ?? ""),
        special: sanitizeBilingualRichText(data.special),
        added: sanitizeBilingualRichText(data.added),
        fixed: sanitizeBilingualRichText(data.fixed),
        removed: sanitizeBilingualRichText(data.removed),
        maintenance: sanitizeBilingualRichText(data.maintenance),
        thumbnail_url: thumbnailUrl,
      }).eq("id", Number(data.logId)).eq("addon_id", "heraclaus-suite");
      if (editError) throw new Error(editError.message);
      if (thumbnailUrl) {
        const { data: latestRelease } = await supabase.from("releases").select("id").eq("addon_id", "heraclaus-suite").order("sort_order", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle();
        if (Number(latestRelease?.id) === Number(data.logId)) {
          const { error: imageUpdateError } = await supabase.from("addons").update({ image_url: thumbnailUrl }).eq("id", "heraclaus-suite");
          if (imageUpdateError) throw new Error(imageUpdateError.message);
        }
      }
      return jsonResponse({
        status: "success",
        message: "Release updated successfully!",
        history: await getAddonHistory("heraclaus-suite"),
      }, origin);
    }

    if (action === "admin_delete_release") {
      await requireAdminLogin(data);
      const { error: deleteReleaseError } = await supabase.from("releases").delete().eq("id", Number(data.logId)).eq("addon_id", "heraclaus-suite");
      if (deleteReleaseError) throw new Error(deleteReleaseError.message);
      return jsonResponse({ status: "success", history: await getAddonHistory("heraclaus-suite") }, origin);
    }

    // ---- Global Chat ----
    if (action === "get_global_chat") {
      return jsonResponse({ status: "success", chat: await getGlobalChat() }, origin);
    }

    if (action === "send_global_chat") {
      let authorized = false;
      let senderName = "Unknown";
      let senderEmail = "admin";
      if (data.role === "admin" && (await isValidAdminLogin(data))) {
        authorized = true;
        senderName = "Heraclaus Admin";
      } else if (data.role === "user") {
        const m = await getValidMemberLogin(data);
        if (m) {
          authorized = true;
          senderName = String(m.gamertag);
          senderEmail = String(m.email);
        }
      }
      if (!authorized) return jsonResponse({ status: "error", message: "Unauthorized" }, origin);
      const text = String(data.msg ?? "").trim();
      if (!text) return jsonResponse({ status: "error", message: "Empty message" }, origin);
      await supabase.from("global_chat").insert({
        id: `${Date.now()}${Math.floor(Math.random() * 1000)}`,
        sender_email: senderEmail,
        sender_gamertag: senderName,
        role: data.role === "admin" ? "admin" : "user",
        message_text: text,
      });
      await postDiscord(DISCORD_WEBHOOK_CHAT, {
        username: data.role === "admin" ? `${senderName} [ADMIN]` : senderName,
        content: text,
      });
      return jsonResponse({ status: "success", chat: await getGlobalChat() }, origin);
    }

    if (action === "delete_global_chat") {
      const { data: msg } = await supabase
        .from("global_chat")
        .select("*")
        .eq("id", String(data.messageId))
        .maybeSingle();
      if (!msg) return jsonResponse({ status: "error", message: "Message not found" }, origin);
      let authorized = false;
      if (data.role === "admin" && (await isValidAdminLogin(data))) {
        authorized = true;
      } else if (data.role === "user") {
        const m = await getValidMemberLogin(data);
        if (m && msg.role !== "admin" && msg.sender_email === m.email) authorized = true;
      }
      if (!authorized) return jsonResponse({ status: "error", message: "Unauthorized" }, origin);
      await supabase.from("global_chat").delete().eq("id", msg.id);
      return jsonResponse({ status: "success", chat: await getGlobalChat() }, origin);
    }

    // ---- Member Servers ----
    if (action === "get_servers") {
      return jsonResponse({ status: "success", servers: await getMemberServers() }, origin);
    }

    if (action === "add_server") {
      const m = data.role === "user" ? await getValidMemberLogin(data) : null;
      if (!m) return jsonResponse({ status: "error", message: "Unauthorized" }, origin);
      await supabase.from("member_servers").insert({
        id: Date.now().toString(),
        owner_email: m.email,
        owner_gamertag: m.gamertag,
        name: String(data.name ?? ""),
        description: String(data.desc ?? ""),
        ip: String(data.ip ?? ""),
        port: String(data.port ?? ""),
        is_port_public: !!data.isPortPublic,
        link_type: String(data.linkType ?? ""),
        link: String(data.link ?? ""),
      });
      return jsonResponse({ status: "success", servers: await getMemberServers() }, origin);
    }

    if (action === "delete_server") {
      const { data: srv } = await supabase
        .from("member_servers")
        .select("*")
        .eq("id", String(data.serverId))
        .maybeSingle();
      if (!srv) return jsonResponse({ status: "error", message: "Unauthorized or not found" }, origin);
      let authorized = false;
      if (data.role === "admin" && (await isValidAdminLogin(data))) authorized = true;
      else if (data.role === "user") {
        const m = await getValidMemberLogin(data);
        if (m && srv.owner_email === m.email) authorized = true;
      }
      if (!authorized) return jsonResponse({ status: "error", message: "Unauthorized or not found" }, origin);
      await supabase.from("member_servers").delete().eq("id", srv.id);
      return jsonResponse({ status: "success", servers: await getMemberServers() }, origin);
    }

    // ---- Admin Member Management ----
    if (action === "admin_get_members") {
      const { data: rows } = await supabase
        .from("members")
        .select("*")
        .order("id", { ascending: false });
      const members = (rows ?? []).map((r) => ({
        row: r.id,
        date: r.created_at,
        gamertag: r.gamertag,
        email: r.email,
        receipt: r.receipt_path ?? "",
        status: r.status,
        license: r.addon_license ?? "",
        lastActive: r.last_active ?? "Never",
        downloadHistory: JSON.stringify(r.download_history ?? {}),
      }));
      return jsonResponse({ status: "success", members }, origin);
    }

    if (action === "admin_get_receipt_image") {
      const receiptPath = String(data.receiptUrl ?? "").trim();
      if (!receiptPath) throw new Error("Invalid receipt path");
      if (receiptPath.startsWith("http://") || receiptPath.startsWith("https://")) {
        throw new Error("Bukti lama tersimpan di Google Drive. Silakan cek dari link arsip Drive.");
      }
      const { data: blob, error } = await supabase.storage.from(RECEIPT_BUCKET).download(receiptPath);
      if (error || !blob) throw new Error("Receipt not found in Storage");
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      const mime = blob.type || "image/png";
      return jsonResponse({ status: "success", image: `data:${mime};base64,${btoa(bin)}` }, origin);
    }

    if (action === "admin_review_payment") {
      const targetId = Number(data.targetRow);
      const decision = String(data.decision ?? "");
      if (!Number.isInteger(targetId) || (decision !== "APPROVED" && decision !== "REJECTED")) {
        throw new Error("Invalid review request");
      }
      const { data: member } = await supabase
        .from("members")
        .select("*")
        .eq("id", targetId)
        .maybeSingle();
      if (!member) throw new Error("Payment not found");
      if (member.status !== "PENDING" || String(member.email) !== String(data.expectedEmail ?? "")) {
        throw new Error("Payment changed. Refresh the member list before reviewing.");
      }
      const updates: Record<string, unknown> = { status: decision };
      let generatedTempKey = "";
      if (decision === "APPROVED") {
        if (!String(member.addon_license ?? "").startsWith("HERA2.")) {
          const signedKey = await generateAddonLicense(member.gamertag);
          await archiveLegacyKey(member.gamertag, String(member.addon_license ?? ""));
          updates.addon_license = signedKey;
        }
        // Jika masih plaintext, kirim via email lalu hash setelahnya
        if (!String(member.portal_key ?? "").startsWith("sha256:")) {
          generatedTempKey = String(member.portal_key);
          updates.portal_key = await hashPassword(generatedTempKey);
        } else {
          generatedTempKey = "Gunakan Portal Key yang dikirim saat checkout (atau reset oleh Admin)";
        }
      }
      await supabase.from("members").update(updates).eq("id", targetId);
      let emailSent = false;
      if (decision === "APPROVED") {
        emailSent = await sendApprovalEmail(member.email, member.gamertag, generatedTempKey);
      }
      return jsonResponse({ status: "success", decision, emailSent }, origin);
    }

    if (action === "admin_toggle_member") {
      const targetId = Number(data.targetRow);
      const newStatus = String(data.newStatus ?? "");
      if (newStatus !== "SUSPENDED" && newStatus !== "APPROVED") {
        throw new Error("Invalid member status");
      }
      const { data: member } = await supabase.from("members").select("status").eq("id", targetId).maybeSingle();
      if (!member) throw new Error("Member not found");
      if (member.status === "PENDING") {
        throw new Error("Pending payments must be reviewed using Approve/Reject.");
      }
      await supabase.from("members").update({ status: newStatus }).eq("id", targetId);
      return jsonResponse({ status: "success" }, origin);
    }

    if (action === "admin_delete_member") {
      const targetId = Number(data.targetRow);
      const { data: member } = await supabase.from("members").select("email, receipt_path").eq("id", targetId).maybeSingle();
      if (member) {
        await supabase.from("member_google_links").delete().ilike("heraclaus_email", member.email);
        if (member.receipt_path && !member.receipt_path.startsWith("http")) {
          await supabase.storage.from(RECEIPT_BUCKET).remove([member.receipt_path]);
        }
      }
      await supabase.from("members").delete().eq("id", targetId);
      return jsonResponse({ status: "success" }, origin);
    }

    // ---- Download Tracking ----
    if (action === "record_download") {
      const member = await requireMemberLogin(data);
      const versionName = String(data.versionName ?? "");
      const { data: rel } = await supabase
        .from("releases")
        .select("id, downloads")
        .eq("version_name", versionName)
        .maybeSingle();
      if (rel) {
        await supabase
          .from("releases")
          .update({ downloads: (rel.downloads ?? 0) + 1 })
          .eq("id", rel.id);
      }
      const dlHist = { ...(member.download_history ?? {}) } as Record<string, number>;
      dlHist[versionName] = (dlHist[versionName] ?? 0) + 1;
      await supabase.from("members").update({ download_history: dlHist }).eq("id", member.id);
      return jsonResponse({ status: "success" }, origin);
    }

    // ---- Checkout (Upload Bukti ke Supabase Storage) ----
    if (action === "checkout") {
      const gamertag = String(data.gamertag ?? "Unknown").trim();
      const discord = String(data.discord ?? "-").trim();
      const email = String(data.email ?? "").trim();
      const dataUrl = String(data.fileBase64 ?? "");
      const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
      if (!match || match[2].length > 3 * 1024 * 1024) {
        throw new Error("Invalid or oversized receipt image");
      }
      const mimeType = match[1];
      const ext = mimeType === "image/jpeg" ? "jpg" : mimeType === "image/webp" ? "webp" : "png";
      const safeName = gamertag.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 32) || "user";
      const storagePath = `receipts/${Date.now()}_${safeName}_${randomHex(4)}.${ext}`;
      const fileBytes = base64ToBytes(match[2]);

      const { error: uploadErr } = await supabase.storage
        .from(RECEIPT_BUCKET)
        .upload(storagePath, fileBytes, { contentType: mimeType, upsert: false });
      if (uploadErr) throw new Error(`Upload failed: ${uploadErr.message}`);

      const tempPortalKey = `HRC-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
      const { data: inserted, error: insertErr } = await supabase
        .from("members")
        .insert({
          gamertag,
          email,
          receipt_path: storagePath,
          status: "PENDING",
          portal_key: tempPortalKey, // di-hash otomatis saat admin menyetujui & email terkirim
          discord,
        })
        .select("id")
        .single();
      if (insertErr) throw new Error(`Database error: ${insertErr.message}`);

      const paymentReviewUrl = `${CLIENT_PORTAL_URL}?review=${encodeURIComponent(String(inserted.id))}`;
      await postDiscord(DISCORD_WEBHOOK, {
        content: "🔔 **New Payment Received!**",
        embeds: [{
          title: "Admin Suite Pro - Checkout",
          color: 9133311,
          fields: [
            { name: "Gamertag", value: `\`${gamertag}\``, inline: true },
            { name: "Discord", value: `\`${discord}\``, inline: true },
            { name: "Payment Receipt", value: "Private image — review from the Admin Client Portal.", inline: false },
            { name: "⚡ ADMIN REVIEW", value: `[🔎 Review This Payment](${paymentReviewUrl})`, inline: false },
          ],
          timestamp: new Date().toISOString(),
        }],
      });
      return jsonResponse({ status: "success", message: "Success!" }, origin);
    }


    // =========================================================================
    // Studio Addon Actions (Visitor Stats, Free Account, Library, Store Orders)
    // =========================================================================
    if (action === "track_visit") {
      const countryCode = detectCountryCode(req);
      const pagePath = String(data.pagePath ?? "/").slice(0, 120) || "/";
      const ip =
        req.headers.get("cf-connecting-ip") ||
        req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
        "anon";
      const ua = req.headers.get("user-agent") || "unknown";
      const dayKey = new Date().toISOString().slice(0, 10);
      const visitorHash = (await sha256Hex(`${ip}|${ua}|${dayKey}`)).slice(0, 32);

      await supabase
        .from("visitor_logs")
        .upsert(
          {
            visit_date: dayKey,
            visitor_hash: visitorHash,
            country_code: countryCode,
            page_path: pagePath,
          },
          { onConflict: "visit_date,visitor_hash,page_path", ignoreDuplicates: true },
        );

      const stats = await getVisitorStats();
      return jsonResponse({ status: "success", country: countryCode, stats }, origin);
    }

    if (action === "register_free") {
      const gamertag = String(data.gamertag ?? "").trim().slice(0, 50);
      const email = String(data.email ?? "").trim().toLowerCase();
      const password = String(data.password ?? "");
      const discord = String(data.discord ?? "-").trim().slice(0, 60) || "-";

      if (gamertag.length < 2) throw new Error("Gamertag / Nama minimal 2 karakter.");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Format email tidak valid.");
      if (password.length < 6) throw new Error("Password minimal 6 karakter.");

      const { data: existing } = await supabase
        .from("members")
        .select("id, status")
        .ilike("email", email)
        .maybeSingle();
      if (existing) {
        throw new Error("Email sudah terdaftar. Silakan langsung login dengan akun lama kamu.");
      }

      const hashedKey = await hashPassword(password);
      const { data: inserted, error: insErr } = await supabase
        .from("members")
        .insert({
          gamertag,
          email,
          portal_key: hashedKey,
          discord,
          status: "APPROVED",
          account_tier: "FREE",
          addon_license: "",
          receipt_path: "",
        })
        .select("*")
        .single();
      if (insErr) throw new Error(`Gagal membuat akun: ${insErr.message}`);

      return jsonResponse(await memberLoginResult(inserted), origin);
    }

    if (action === "get_my_library") {
      const member = await requireMemberLogin(data);
      const { library, ownedIds } = await syncMemberLibrary(member);
      const { data: orders } = await supabase
        .from("addon_orders")
        .select("id, items, total_idr, total_usd, currency, payment_method, status, admin_note, created_at, reviewed_at")
        .ilike("buyer_email", String(member.email))
        .order("created_at", { ascending: false });

      const pendingAddonIds = new Set<string>();
      for (const ord of orders ?? []) {
        if (ord.status === "PENDING" && Array.isArray(ord.items)) {
          for (const it of ord.items as Array<Record<string, unknown>>) {
            if (it?.addon_id) pendingAddonIds.add(String(it.addon_id));
          }
        }
      }

      return jsonResponse(
        {
          status: "success",
          accountTier: String(member.account_tier || "SUITE").toUpperCase(),
          hasSuiteAccess:
            String(member.account_tier || "SUITE").toUpperCase() === "SUITE" ||
            String(member.addon_license ?? "").startsWith("HERA2."),
          library,
          ownedAddonIds: ownedIds,
          pendingAddonIds: Array.from(pendingAddonIds),
          orders: orders ?? [],
        },
        origin,
      );
    }

    if (action === "claim_free_addon") {
      const member = await requireMemberLogin(data);
      const addonId = String(data.addon_id ?? "").trim();
      if (!addonId) throw new Error("ID addon tidak valid.");

      const { data: addon, error: addonErr } = await supabase
        .from("addons")
        .select("*")
        .eq("id", addonId)
        .eq("is_active", true)
        .maybeSingle();
      if (addonErr || !addon) throw new Error("Addon tidak ditemukan.");
      if (String(addon.addon_type) !== "FREE" && Number(addon.price_idr) > 0) {
        throw new Error("Addon ini berbayar. Silakan beli melalui checkout.");
      }

      const { data: already } = await supabase
        .from("member_library")
        .select("id")
        .eq("member_id", member.id)
        .eq("addon_id", addonId)
        .maybeSingle();
      if (already) {
        return jsonResponse(
          { status: "success", alreadyOwned: true, message: "Addon sudah ada di Library kamu." },
          origin,
        );
      }

      const { error: claimErr } = await supabase.from("member_library").insert({
        member_id: Number(member.id),
        addon_id: addonId,
        source: "CLAIM",
      });
      if (claimErr) throw new Error(`Gagal klaim addon: ${claimErr.message}`);

      await supabase
        .from("addons")
        .update({ downloads_count: Number(addon.downloads_count ?? 0) + 1 })
        .eq("id", addonId);

      const { ownedIds } = await syncMemberLibrary(member);
      return jsonResponse(
        {
          status: "success",
          alreadyOwned: false,
          message: `"${addon.title}" berhasil diklaim ke Library!`,
          ownedAddonIds: ownedIds,
        },
        origin,
      );
    }

    if (action === "create_addon_order") {
      const member = await getValidMemberLogin(data);
      const requestedIds = Array.isArray(data.addonIds)
        ? data.addonIds.map((x) => String(x).trim()).filter(Boolean)
        : [];
      const uniqueIds = Array.from(new Set(requestedIds));
      if (!uniqueIds.length) throw new Error("Pilih minimal 1 addon untuk checkout.");

      const paymentMethod = String(data.paymentMethod ?? "QRIS").trim().slice(0, 40) || "QRIS";
      const currency = String(data.currency ?? "IDR").toUpperCase() === "USD" ? "USD" : "IDR";
      const dataUrl = String(data.fileBase64 ?? "");
      const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
      if (!match || match[2].length > 3 * 1024 * 1024) {
        throw new Error("Bukti pembayaran harus berupa PNG/JPG/WEBP dan maksimal 3 MB.");
      }

      let buyerEmail = "";
      let buyerGamertag = "";
      let buyerDiscord = "-";
      let memberId: number | null = null;
      const buyerMeta: Record<string, unknown> = {};

      if (member) {
        memberId = Number(member.id);
        buyerEmail = String(member.email).trim().toLowerCase();
        buyerGamertag = String(member.gamertag).trim();
        buyerDiscord = String(member.discord ?? "-").trim() || "-";
        buyerMeta.existingMember = true;
        buyerMeta.accountTier = String(member.account_tier || "SUITE");
      } else {
        buyerGamertag = String(data.gamertag ?? "").trim().slice(0, 50);
        buyerEmail = String(data.email ?? "").trim().toLowerCase();
        buyerDiscord = String(data.discord ?? "-").trim().slice(0, 60) || "-";
        const desiredPassword = String(data.password ?? "");
        if (buyerGamertag.length < 2) throw new Error("Gamertag / Nama wajib diisi.");
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail)) throw new Error("Format email tidak valid.");
        if (desiredPassword.length < 6) {
          throw new Error("Password akun baru minimal 6 karakter (atau login dulu jika sudah punya akun).");
        }
        buyerMeta.existingMember = false;
        buyerMeta.passwordHash = await hashPassword(desiredPassword);
      }

      // Fetch addons from DB
      const { data: addonRows, error: addonErr } = await supabase
        .from("addons")
        .select("*")
        .in("id", uniqueIds)
        .eq("is_active", true);
      if (addonErr || !addonRows || !addonRows.length) {
        throw new Error("Addon yang dipilih tidak ditemukan.");
      }

      // Filter out already owned if logged in
      let ownedSet = new Set<string>();
      if (member) {
        const { ownedIds } = await syncMemberLibrary(member);
        ownedSet = new Set(ownedIds);
      }

      const items = addonRows
        .filter((a) => !ownedSet.has(String(a.id)))
        .map((a) => {
          const origIdr = Number(a.price_idr ?? 0);
          const discIdr = Number(a.discount_price_idr ?? 0);
          const finalIdr = discIdr > 0 && discIdr < origIdr ? discIdr : origIdr;
          return {
            addon_id: a.id,
            title: a.title,
            price_idr: finalIdr,
            original_price_idr: origIdr,
            price_usd: Number(a.price_usd ?? 0),
            is_suite_legacy: !!a.is_suite_legacy,
          };
        });

      if (!items.length) {
        throw new Error("Semua addon yang dipilih sudah ada di Library kamu.");
      }
      if (currency === "USD" && items.some((item) => Number(item.price_usd || 0) <= 0)) {
        throw new Error("Satu atau beberapa addon belum memiliki harga USD. Pilih IDR atau hubungi admin.");
      }
      if (currency === "IDR" && items.some((item) => Number(item.price_idr || 0) <= 0)) {
        throw new Error("Satu atau beberapa addon belum memiliki harga IDR. Pilih USD atau hubungi admin.");
      }

      const subtotalIdr = items.reduce((s, i) => s + i.price_idr, 0);
      const subtotalUsd = Number(items.reduce((s, i) => s + i.price_usd, 0).toFixed(2));
      let voucherCode = "";
      let discountAmountIdr = 0;
      let discountAmountUsd = 0;
      if (String(data.voucherCode ?? "").trim()) {
        const vCheck = await evaluateVoucher(String(data.voucherCode), subtotalIdr, subtotalUsd, currency, String(data.language ?? "id"));
        if (!vCheck.valid) throw new Error(String(vCheck.message || "Voucher tidak valid."));
        voucherCode = String(vCheck.code);
        discountAmountIdr = Number(vCheck.discount_idr ?? 0);
        discountAmountUsd = Number(vCheck.discount_usd ?? 0);
        const currentVoucher = (await supabase.from("vouchers").select("used_count").eq("code", voucherCode).maybeSingle()).data;
        await supabase.from("vouchers").update({ used_count: Number(currentVoucher?.used_count ?? 0) + 1 }).eq("code", voucherCode);
      }
      const totalIdr = Math.max(0, subtotalIdr - discountAmountIdr);
      const totalUsd = Number(Math.max(0, subtotalUsd - discountAmountUsd).toFixed(2));

      // Upload receipt
      const mimeType = match[1];
      const ext = mimeType === "image/jpeg" ? "jpg" : mimeType === "image/webp" ? "webp" : "png";
      const safeName = buyerGamertag.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 24) || "buyer";
      const storagePath = `receipts/order_${Date.now()}_${safeName}_${randomHex(4)}.${ext}`;
      const fileBytes = base64ToBytes(match[2]);
      const { error: uploadErr } = await supabase.storage
        .from(RECEIPT_BUCKET)
        .upload(storagePath, fileBytes, { contentType: mimeType, upsert: false });
      if (uploadErr) throw new Error(`Gagal upload bukti: ${uploadErr.message}`);

      const orderId = `ORD-${Date.now().toString(36).toUpperCase()}-${randomHex(2).toUpperCase()}`;
      const { error: insErr } = await supabase.from("addon_orders").insert({
        id: orderId,
        member_id: memberId,
        buyer_email: buyerEmail,
        buyer_gamertag: buyerGamertag,
        buyer_discord: buyerDiscord,
        buyer_meta: buyerMeta,
        items,
        total_idr: totalIdr,
        total_usd: totalUsd,
        voucher_code: voucherCode,
        discount_amount_idr: discountAmountIdr,
        discount_amount_usd: discountAmountUsd,
        currency,
        payment_method: paymentMethod,
        payment_provider: "manual",
        receipt_path: storagePath,
        status: "PENDING",
      });
      if (insErr) throw new Error(`Gagal menyimpan pesanan: ${insErr.message}`);

      await postDiscord(DISCORD_WEBHOOK, {
        content: `🛒 **Order Addon Baru: ${orderId}**`,
        embeds: [{
          title: `Heraclaus Addon Store — ${paymentMethod}`,
          color: 3899894,
          fields: [
            { name: "Pembeli", value: `\`${buyerGamertag}\` (${buyerEmail})`, inline: false },
            { name: "Item", value: items.map((i) => `• ${i.title}`).join("\n"), inline: false },
            {
              name: "Total",
              value: currency === "USD" ? `$${totalUsd.toFixed(2)}` : `Rp ${totalIdr.toLocaleString("id-ID")}`,
              inline: true,
            },
            { name: "Status", value: "PENDING REVIEW", inline: true },
          ],
          timestamp: new Date().toISOString(),
        }],
      });

      return jsonResponse(
        { status: "success", orderId, totalIdr, totalUsd, message: "Pesanan berhasil dikirim! Menunggu konfirmasi admin." },
        origin,
      );
    }

    if (action === "admin_get_addon_releases") {
      await requireAdminLogin(data);
      const addonId = String(data.addonId ?? "").trim();
      const history = addonId
        ? await getAddonHistory(addonId)
        : (await getAddonHistory()).filter((release) => release.addonId !== "heraclaus-suite");
      return jsonResponse({ status: "success", history }, origin);
    }

    if (action === "admin_publish_addon_release") {
      await requireAdminLogin(data);
      const addonId = String(data.addonId ?? "").trim();
      if (!addonId || addonId === "heraclaus-suite") {
        throw new Error("Pilih addon biasa. Rilis Admin Suite dikelola melalui form Admin Suite tersendiri.");
      }
      const { data: addon, error: addonError } = await supabase
        .from("addons").select("id").eq("id", addonId).maybeSingle();
      if (addonError || !addon) throw new Error("Addon yang dipilih tidak ditemukan di Library.");
      const versionName = String(data.versionName ?? "").trim();
      const releaseDate = String(data.date ?? "").trim();
      if (!versionName || !releaseDate) throw new Error("Versi dan tanggal rilis wajib diisi.");
      const realms = String(data.downloadRealms ?? "").trim();
      const bds = String(data.downloadBds ?? "").trim();
      const thumbnailUrl = await resolveAddonThumbnail(data.thumbnailDataUrl, data.thumbnailUrl, `${addonId}/releases`, "Addon release thumbnail");
      const id = Date.now();
      const { error: insertError } = await supabase.from("releases").insert({
        id,
        addon_id: addonId,
        version_name: versionName,
        mc_version: String(data.mcVersion ?? "").trim(),
        release_date: releaseDate,
        download_link: JSON.stringify({ realms, bds }),
        download_realms_url: realms,
        download_bds_url: bds,
        special: sanitizeBilingualRichText(data.special),
        added: sanitizeBilingualRichText(data.added),
        fixed: sanitizeBilingualRichText(data.fixed),
        removed: sanitizeBilingualRichText(data.removed),
        maintenance: sanitizeBilingualRichText(data.maintenance),
        thumbnail_url: thumbnailUrl,
        downloads: 0,
        sort_order: new Date().toISOString(),
      });
      if (insertError) throw new Error(insertError.message);
      const addonUpdate: Record<string, unknown> = {
        version: versionName,
        mc_version: String(data.mcVersion ?? "").trim() || "1.21+",
        updated_at: new Date().toISOString(),
      };
      if (thumbnailUrl) addonUpdate.image_url = thumbnailUrl;
      const { error: addonUpdateError } = await supabase.from("addons").update(addonUpdate).eq("id", addonId);
      if (addonUpdateError) throw new Error(addonUpdateError.message);
      return jsonResponse({ status: "success", history: await getAddonHistory(addonId) }, origin);
    }

    if (action === "admin_delete_addon_release") {
      await requireAdminLogin(data);
      const releaseId = Number(data.releaseId ?? 0);
      const addonId = String(data.addonId ?? "").trim();
      if (!releaseId || !addonId || addonId === "heraclaus-suite") {
        throw new Error("Rilis tidak valid atau termasuk Admin Suite.");
      }
      const { error } = await supabase.from("releases").delete()
        .eq("id", releaseId).eq("addon_id", addonId);
      if (error) throw new Error(error.message);
      return jsonResponse({ status: "success", history: await getAddonHistory(addonId) }, origin);
    }

    if (action === "admin_get_addons") {
      await requireAdminLogin(data);
      const { data: addons, error } = await supabase
        .from("addons")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return jsonResponse({ status: "success", addons: addons ?? [] }, origin);
    }

    if (action === "admin_update_suite_product") {
      await requireAdminLogin(data);
      const { data: existingSuite, error: suiteLookupError } = await supabase
        .from("addons")
        .select("id")
        .eq("id", "heraclaus-suite")
        .maybeSingle();
      if (suiteLookupError) throw new Error(suiteLookupError.message);
      if (!existingSuite) throw new Error("The existing Admin Suite Library product could not be found.");

      const summaryEn = String(data.subtitle_en ?? "").trim().slice(0, 500);
      const summaryId = String(data.subtitle_id ?? "").trim().slice(0, 500);
      const descriptionEn = sanitizeRichHtml(data.description_en ?? "");
      const descriptionId = sanitizeRichHtml(data.description_id ?? "");
      const { data: savedSuite, error: saveSuiteError } = await supabase
        .from("addons")
        .update({
          subtitle: summaryId,
          subtitle_en: summaryEn,
          subtitle_id: summaryId,
          description: descriptionId,
          description_en: descriptionEn,
          description_id: descriptionId,
          updated_at: new Date().toISOString(),
        })
        .eq("id", "heraclaus-suite")
        .select("*")
        .single();
      if (saveSuiteError) throw new Error(saveSuiteError.message);
      return jsonResponse({
        status: "success",
        message: "Admin Suite product details updated successfully.",
        addon: savedSuite,
      }, origin);
    }

    if (action === "admin_save_addon") {
      await requireAdminLogin(data);
      const raw = (data.addon ?? {}) as Record<string, unknown>;
      const titleEn = String(raw.title_en ?? "").trim();
      const titleId = String(raw.title_id ?? "").trim();
      const title = String(raw.title ?? titleId ?? titleEn).trim() || titleEn || titleId;
      if (!title || !titleEn || !titleId) throw new Error("Judul addon wajib diisi dalam English dan Bahasa Indonesia.");

      const slugBase = String(raw.slug || titleEn || titleId)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 60);
      const id = String(raw.id || slugBase || `addon-${Date.now()}`).trim();
      if (id === "heraclaus-suite") {
        throw new Error("Admin Suite must be managed through its dedicated panel. The existing Library product is preserved.");
      }

      const tagsArr = Array.isArray(raw.tags)
        ? raw.tags.map((t) => String(t).trim()).filter(Boolean)
        : String(raw.tags ?? "")
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean);

      const addonType = String(raw.addon_type ?? "FREE").toUpperCase() === "PAID" ? "PAID" : "FREE";
      const allowedCategories = new Set(["Script", "Addon", "Cosmetic", "Texture", "World", "Behavior Pack", "Resource Pack", "UI", "Tool", "Map", "Skin", "Shader", "Sound", "Template", "Other"]);
      const requestedCategory = String(raw.category ?? "Addon").trim();
      const category = allowedCategories.has(requestedCategory) ? requestedCategory : "Other";
      const payload = {
        id,
        slug: slugBase || id,
        title,
        title_en: titleEn,
        title_id: titleId,
        subtitle: String(raw.subtitle_id ?? raw.subtitle ?? "").trim(),
        subtitle_en: String(raw.subtitle_en ?? "").trim(),
        subtitle_id: String(raw.subtitle_id ?? raw.subtitle ?? "").trim(),
        description: sanitizeRichHtml(raw.description_id ?? raw.description ?? ""),
        description_en: sanitizeRichHtml(raw.description_en ?? ""),
        description_id: sanitizeRichHtml(raw.description_id ?? raw.description ?? ""),
        category,
        addon_type: addonType,
        price_idr: addonType === "PAID" ? Math.max(0, Number(raw.price_idr ?? 0)) : 0,
        discount_price_idr: addonType === "PAID" ? Math.max(0, Number(raw.discount_price_idr ?? 0)) : 0,
        price_usd: addonType === "PAID" ? Math.max(0, Number(raw.price_usd ?? 0)) : 0,
        version: String(raw.version ?? "v1.0").trim() || "v1.0",
        mc_version: String(raw.mc_version ?? "1.21+").trim() || "1.21+",
        image_url: await resolveAddonThumbnail(raw.thumbnail_data_url, raw.image_url, `${id}/product`, "Addon card thumbnail"),
        banner_url: String(raw.banner_url ?? "").trim(),
        download_url: String(raw.download_url ?? "").trim(),
        tags: tagsArr,
        is_featured: Boolean(raw.is_featured),
        is_suite_legacy: Boolean(raw.is_suite_legacy),
        is_active: raw.is_active !== false,
        sort_order: Number(raw.sort_order ?? 10),
        updated_at: new Date().toISOString(),
      };

      const { data: saved, error } = await supabase
        .from("addons")
        .upsert(payload, { onConflict: "id" })
        .select("*")
        .single();
      if (error) throw new Error(error.message);
      return jsonResponse({ status: "success", addon: saved }, origin);
    }

    if (action === "admin_delete_addon") {
      await requireAdminLogin(data);
      const id = String(data.id ?? "").trim();
      if (!id) throw new Error("ID addon wajib diisi.");
      if (id === "heraclaus-suite") throw new Error("Admin Suite is a protected Library product and cannot be deleted from addon management.");
      const { error } = await supabase.from("addons").delete().eq("id", id);
      if (error) throw new Error(error.message);
      return jsonResponse({ status: "success" }, origin);
    }

    if (action === "admin_get_addon_orders") {
      await requireAdminLogin(data);
      const { data: orders, error } = await supabase
        .from("addon_orders")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return jsonResponse({ status: "success", orders: orders ?? [] }, origin);
    }

    if (action === "admin_get_order_receipt") {
      await requireAdminLogin(data);
      const orderId = String(data.orderId ?? "").trim();
      const { data: order } = await supabase
        .from("addon_orders")
        .select("receipt_path")
        .eq("id", orderId)
        .maybeSingle();
      if (!order?.receipt_path) throw new Error("Bukti bayar tidak ditemukan.");
      const { data: signed, error } = await supabase.storage
        .from(RECEIPT_BUCKET)
        .createSignedUrl(order.receipt_path, 300);
      if (error || !signed?.signedUrl) throw new Error("Gagal membuat link preview bukti.");
      return jsonResponse({ status: "success", url: signed.signedUrl }, origin);
    }

    if (action === "admin_review_addon_order") {
      await requireAdminLogin(data);
      const orderId = String(data.orderId ?? "").trim();
      const decision = String(data.decision ?? "").toUpperCase();
      const adminNote = String(data.adminNote ?? "").trim();
      if (!["APPROVED", "REJECTED"].includes(decision)) {
        throw new Error("Keputusan harus APPROVED atau REJECTED.");
      }

      const { data: order, error: ordErr } = await supabase
        .from("addon_orders")
        .select("*")
        .eq("id", orderId)
        .maybeSingle();
      if (ordErr || !order) throw new Error("Order tidak ditemukan.");

      if (decision === "APPROVED") {
        let memberId = order.member_id ? Number(order.member_id) : null;
        if (!memberId) {
          const { data: found } = await supabase
            .from("members")
            .select("id")
            .ilike("email", String(order.buyer_email))
            .maybeSingle();
          if (found) {
            memberId = Number(found.id);
          } else {
            const meta = (order.buyer_meta ?? {}) as Record<string, unknown>;
            const hasSuiteItem = Array.isArray(order.items) &&
              (order.items as Array<Record<string, unknown>>).some((i) => i.is_suite_legacy);
            const fallbackKey = String(meta.passwordHash || await hashPassword(`HRC-${randomHex(4)}`));
            const { data: created, error: cErr } = await supabase
              .from("members")
              .insert({
                gamertag: order.buyer_gamertag,
                email: String(order.buyer_email).toLowerCase(),
                discord: order.buyer_discord || "-",
                portal_key: fallbackKey,
                status: "APPROVED",
                account_tier: hasSuiteItem ? "SUITE" : "FREE",
                receipt_path: order.receipt_path || "",
              })
              .select("id")
              .single();
            if (cErr) throw new Error(`Gagal membuat akun pembeli: ${cErr.message}`);
            memberId = Number(created.id);
          }
        }

        const items = Array.isArray(order.items) ? (order.items as Array<Record<string, unknown>>) : [];
        let grantsSuite = false;
        for (const it of items) {
          const aid = String(it.addon_id ?? "");
          if (!aid) continue;
          if (it.is_suite_legacy) grantsSuite = true;
          await supabase.from("member_library").upsert(
            {
              member_id: memberId,
              addon_id: aid,
              source: "PURCHASE",
              order_id: orderId,
            },
            { onConflict: "member_id,addon_id", ignoreDuplicates: true },
          );
          const { data: aRow } = await supabase
            .from("addons")
            .select("downloads_count")
            .eq("id", aid)
            .maybeSingle();
          if (aRow) {
            await supabase
              .from("addons")
              .update({ downloads_count: Number(aRow.downloads_count ?? 0) + 1 })
              .eq("id", aid);
          }
        }

        if (grantsSuite) {
          const { data: mRow } = await supabase
            .from("members")
            .select("gamertag, addon_license")
            .eq("id", memberId)
            .maybeSingle();
          let lic = String(mRow?.addon_license ?? "");
          if (!lic.startsWith("HERA2.")) {
            try {
              lic = await generateAddonLicense(String(mRow?.gamertag ?? order.buyer_gamertag));
            } catch {
              lic = "";
            }
          }
          await supabase
            .from("members")
            .update({ account_tier: "SUITE", status: "APPROVED", addon_license: lic })
            .eq("id", memberId);
        }

        await supabase
          .from("addon_orders")
          .update({
            status: "APPROVED",
            member_id: memberId,
            admin_note: adminNote,
            reviewed_at: new Date().toISOString(),
          })
          .eq("id", orderId);

        // Best-effort email notification
        try {
          const itemList = items.map((i) => `• ${i.title}`).join("\n");
          await sendEmail(
            String(order.buyer_email),
            `Order ${orderId} Disetujui — Heraclaus Digital`,
            `Halo ${order.buyer_gamertag},\n\nPembayaran untuk order ${orderId} telah disetujui!\nAddon berikut sudah otomatis masuk ke Library akun kamu:\n${itemList}\n\nLogin ke dashboard: ${CLIENT_PORTAL_URL}`,
          );
        } catch (mailErr) {
          console.error("Order approval email skipped:", mailErr);
        }
      } else {
        await supabase
          .from("addon_orders")
          .update({
            status: "REJECTED",
            admin_note: adminNote,
            reviewed_at: new Date().toISOString(),
          })
          .eq("id", orderId);
      }

      return jsonResponse({ status: "success", decision }, origin);
    }


    // ---- Voucher & Diskon ----
    if (action === "validate_voucher") {
      const code = String(data.code ?? "").trim().toUpperCase();
      const subtotalIdr = Math.max(0, Number(data.subtotalIdr ?? 0));
      const subtotalUsd = Math.max(0, Number(data.subtotalUsd ?? 0));
      const currency = String(data.currency ?? "IDR").toUpperCase() === "USD" ? "USD" : "IDR";
      const res = await evaluateVoucher(code, subtotalIdr, subtotalUsd, currency, String(data.language ?? "id"));
      return jsonResponse({ status: res.valid ? "success" : "error", ...res }, origin, res.valid ? 200 : 400);
    }

    if (action === "admin_get_vouchers") {
      await requireAdminLogin(data);
      const { data: rows, error } = await supabase
        .from("vouchers")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return jsonResponse({ status: "success", vouchers: rows ?? [] }, origin);
    }

    if (action === "admin_save_voucher") {
      await requireAdminLogin(data);
      const raw = (data.voucher ?? {}) as Record<string, unknown>;
      const code = String(raw.code ?? "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
      if (code.length < 3) throw new Error("Kode voucher minimal 3 karakter (huruf/angka).");
      const discountType = String(raw.discount_type ?? "PERCENT").toUpperCase() === "FIXED" ? "FIXED" : "PERCENT";
      const idrRaw = Number(raw.discount_value_idr ?? 0);
      const usdRaw = Number(raw.discount_value_usd ?? 0);
      const minIdrRaw = Number(raw.min_purchase_idr ?? 0);
      const minUsdRaw = Number(raw.min_purchase_usd ?? 0);
      if (![idrRaw, usdRaw, minIdrRaw, minUsdRaw].every(Number.isFinite) || idrRaw < 0 || usdRaw < 0 || minIdrRaw < 0 || minUsdRaw < 0) {
        throw new Error("Nilai diskon dan minimal belanja harus berupa angka nol atau lebih.");
      }
      if (idrRaw <= 0 && usdRaw <= 0) throw new Error("Isi nilai diskon IDR atau USD minimal salah satu.");
      if (discountType === "PERCENT" && (idrRaw > 95 || usdRaw > 95)) {
        throw new Error("Diskon persentase maksimal 95% untuk setiap mata uang.");
      }
      const maxUsesRaw = Number(raw.max_uses ?? 0);
      if (!Number.isFinite(maxUsesRaw) || maxUsesRaw < 0) throw new Error("Batas penggunaan voucher tidak valid.");
      const idrValue = discountType === "PERCENT" ? idrRaw : Math.round(idrRaw);
      const usdValue = discountType === "PERCENT" ? usdRaw : Number(usdRaw.toFixed(2));
      const minIdr = Math.round(minIdrRaw);
      const minUsd = Number(minUsdRaw.toFixed(2));
      const expiryDate = raw.expires_at ? new Date(String(raw.expires_at)) : null;
      if (expiryDate && !Number.isFinite(expiryDate.getTime())) throw new Error("Tanggal kedaluwarsa voucher tidak valid.");
      const expiresAt = expiryDate ? expiryDate.toISOString() : null;
      // Retain legacy columns for older clients; the dual-currency columns are authoritative.
      const legacyCurrency = idrValue > 0 ? "IDR" : "USD";
      const legacyValue = legacyCurrency === "IDR" ? idrValue : usdValue;
      const legacyMin = legacyCurrency === "IDR" ? minIdr : minUsd;
      const payload = {
        code,
        description: String(raw.description_id ?? raw.description_en ?? "").trim(),
        description_en: String(raw.description_en ?? "").trim(),
        description_id: String(raw.description_id ?? "").trim(),
        discount_type: discountType,
        discount_value: legacyValue,
        currency: legacyCurrency,
        discount_value_idr: idrValue,
        discount_value_usd: usdValue,
        min_purchase_value: legacyMin,
        min_purchase_idr: minIdr,
        min_purchase_usd: minUsd,
        max_uses: Math.max(0, Math.round(maxUsesRaw)),
        expires_at: expiresAt,
        is_active: raw.is_active !== false,
      };
      const { data: saved, error } = await supabase
        .from("vouchers")
        .upsert(payload, { onConflict: "code" })
        .select("*")
        .single();
      if (error) throw new Error(error.message);
      return jsonResponse({ status: "success", voucher: saved }, origin);
    }

    if (action === "admin_delete_voucher") {
      await requireAdminLogin(data);
      const code = String(data.code ?? "").trim().toUpperCase();
      if (!code) throw new Error("Kode voucher wajib diisi.");
      const { error } = await supabase.from("vouchers").delete().eq("code", code);
      if (error) throw new Error(error.message);
      return jsonResponse({ status: "success" }, origin);
    }

    return jsonResponse({ status: "error", message: "Action not recognized!" }, origin, 400);
  } catch (error) {
    console.error("API Error:", error);
    return jsonResponse({
      status: "error",
      message: error instanceof Error ? error.message : String(error),
    }, origin, 400);
  }
});
