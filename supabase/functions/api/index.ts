import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import sanitizeHtml from "https://esm.sh/sanitize-html@2.18.2?target=deno";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
// Fintar credentials are server-only. Keep Sandbox and Live keys/secrets separate.
// Legacy FINTAR_SECRET_KEY / FINTAR_WEBHOOK_SECRET remain supported as Sandbox fallbacks.
const FINTAR_LEGACY_SECRET_KEY = Deno.env.get("FINTAR_SECRET_KEY") ?? "";
const FINTAR_ACTIVE_MODE = (Deno.env.get("FINTAR_ACTIVE_MODE") ?? "sandbox").trim().toLowerCase();
const FINTAR_SANDBOX_SECRET_KEY =
  Deno.env.get("FINTAR_SANDBOX_SECRET_KEY") ??
  (FINTAR_LEGACY_SECRET_KEY.startsWith("ft_test_") ? FINTAR_LEGACY_SECRET_KEY : "");
const FINTAR_LIVE_SECRET_KEY =
  Deno.env.get("FINTAR_LIVE_SECRET_KEY") ??
  (FINTAR_LEGACY_SECRET_KEY.startsWith("ft_live_") ? FINTAR_LEGACY_SECRET_KEY : "");
const FINTAR_SANDBOX_WEBHOOK_SECRET =
  Deno.env.get("FINTAR_SANDBOX_WEBHOOK_SECRET") ??
  Deno.env.get("FINTAR_WEBHOOK_SECRET") ??
  "";
const FINTAR_LIVE_WEBHOOK_SECRET = Deno.env.get("FINTAR_LIVE_WEBHOOK_SECRET") ?? "";

// PayPal credentials are isolated by environment. Sandbox remains the safe default.
const PAYPAL_ACTIVE_MODE = (Deno.env.get("PAYPAL_ACTIVE_MODE") ?? "sandbox").trim().toLowerCase();
const PAYPAL_SANDBOX_CLIENT_ID = Deno.env.get("PAYPAL_SANDBOX_CLIENT_ID") ?? "";
const PAYPAL_SANDBOX_CLIENT_SECRET = Deno.env.get("PAYPAL_SANDBOX_CLIENT_SECRET") ?? "";
const PAYPAL_SANDBOX_WEBHOOK_ID = Deno.env.get("PAYPAL_SANDBOX_WEBHOOK_ID") ?? "";
const PAYPAL_LIVE_CLIENT_ID = Deno.env.get("PAYPAL_LIVE_CLIENT_ID") ?? "";
const PAYPAL_LIVE_CLIENT_SECRET = Deno.env.get("PAYPAL_LIVE_CLIENT_SECRET") ?? "";
const PAYPAL_LIVE_WEBHOOK_ID = Deno.env.get("PAYPAL_LIVE_WEBHOOK_ID") ?? "";
const PAYPAL_MANUAL_RECEIVER_EMAIL =
  (Deno.env.get("PAYPAL_MANUAL_RECEIVER_EMAIL") ?? "jhayyan009@gmail.com").trim().toLowerCase();
const SOCIABUZZ_CHECKOUT_URL =
  (Deno.env.get("SOCIABUZZ_CHECKOUT_URL") ?? "https://sociabuzz.com/heraclausid/tribe").trim();

function isValidEmailAddress(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

type PayPalMode = "sandbox" | "live";
type PayPalConfig = {
  mode: PayPalMode;
  clientId: string;
  clientSecret: string;
  webhookId: string;
  apiBase: string;
};

function getPayPalConfig(mode: string): PayPalConfig | null {
  if (mode === "sandbox" && PAYPAL_SANDBOX_CLIENT_ID && PAYPAL_SANDBOX_CLIENT_SECRET && PAYPAL_SANDBOX_WEBHOOK_ID) {
    return {
      mode: "sandbox",
      clientId: PAYPAL_SANDBOX_CLIENT_ID,
      clientSecret: PAYPAL_SANDBOX_CLIENT_SECRET,
      webhookId: PAYPAL_SANDBOX_WEBHOOK_ID,
      apiBase: "https://api-m.sandbox.paypal.com",
    };
  }
  if (mode === "live" && PAYPAL_LIVE_CLIENT_ID && PAYPAL_LIVE_CLIENT_SECRET && PAYPAL_LIVE_WEBHOOK_ID) {
    return {
      mode: "live",
      clientId: PAYPAL_LIVE_CLIENT_ID,
      clientSecret: PAYPAL_LIVE_CLIENT_SECRET,
      webhookId: PAYPAL_LIVE_WEBHOOK_ID,
      apiBase: "https://api-m.paypal.com",
    };
  }
  return null;
}

function getActivePayPalConfig(): PayPalConfig | null {
  return getPayPalConfig(PAYPAL_ACTIVE_MODE);
}

// 12% PayPal fee rate derived from $0.48 deducted on a $4.00 payment.
// Gross-up formula ensures seller nets the full base USD price after fee deduction.
const PAYPAL_FEE_RATE = 0.12;
function calculatePaypalFeeUsd(netUsd: number): { base: number; fee: number; total: number } {
  const base = Math.max(0, Number(netUsd || 0));
  if (base <= 0) return { base: 0, fee: 0, total: 0 };
  const total = Math.ceil(((base / (1 - PAYPAL_FEE_RATE)) - 1e-9) * 100) / 100;
  const fee = Number((total - base).toFixed(2));
  return { base: Number(base.toFixed(2)), fee, total };
}

function isValidSociaBuzzCheckoutUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" &&
      (url.hostname === "sociabuzz.com" || url.hostname.endsWith(".sociabuzz.com"));
  } catch {
    return false;
  }
}

async function getPayPalAccessToken(config: PayPalConfig): Promise<string> {
  const credentials = btoa(`${config.clientId}:${config.clientSecret}`);
  const response = await fetch(`${config.apiBase}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${credentials}`,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(12000),
  });
  const raw = await response.text();
  let result: Record<string, unknown> = {};
  try { result = raw ? JSON.parse(raw) as Record<string, unknown> : {}; } catch { result = {}; }
  if (!response.ok || typeof result.access_token !== "string") {
    throw new Error(`PayPal authentication failed (HTTP ${response.status}). Check the active PayPal ${config.mode} app credentials.`);
  }
  return result.access_token;
}

function getActiveFintarMode(): "sandbox" | "live" | "invalid" {
  if (FINTAR_ACTIVE_MODE === "sandbox" || FINTAR_ACTIVE_MODE === "live") return FINTAR_ACTIVE_MODE;
  return "invalid";
}

function getActiveFintarSecretKey(): string {
  const mode = getActiveFintarMode();
  if (mode === "sandbox") return FINTAR_SANDBOX_SECRET_KEY;
  if (mode === "live") return FINTAR_LIVE_SECRET_KEY;
  return "";
}

function getFintarSecretKeyForMode(mode: "sandbox" | "live"): string {
  return mode === "live" ? FINTAR_LIVE_SECRET_KEY : FINTAR_SANDBOX_SECRET_KEY;
}

function isActiveFintarConfigured(): boolean {
  const mode = getActiveFintarMode();
  const key = getActiveFintarSecretKey();
  const activeWebhookSecret = mode === "live"
    ? FINTAR_LIVE_WEBHOOK_SECRET
    : mode === "sandbox"
      ? FINTAR_SANDBOX_WEBHOOK_SECRET
      : "";
  const otherWebhookSecret = mode === "live"
    ? FINTAR_SANDBOX_WEBHOOK_SECRET
    : FINTAR_LIVE_WEBHOOK_SECRET;
  const keyIsValid = mode === "live"
    ? key.startsWith("ft_live_")
    : mode === "sandbox" && key.startsWith("ft_test_");

  // Do not expose the provider in checkout until its matching webhook is ready.
  // Sandbox and Live signing secrets must remain separate.
  return keyIsValid && !!activeWebhookSecret &&
    (!otherWebhookSecret || activeWebhookSecret !== otherWebhookSecret);
}

function getJakartaDateOffset(days = 1): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const base = new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day) + days));
  return `${base.getUTCFullYear()}-${String(base.getUTCMonth() + 1).padStart(2, "0")}-${String(base.getUTCDate()).padStart(2, "0")}`;
}

const GOOGLE_WEB_CLIENT_ID =
  Deno.env.get("GOOGLE_WEB_CLIENT_ID") ??
  "577180714230-0bmcac66dmibo3de7ddkjnrr9il0gt0u.apps.googleusercontent.com";

const ADMIN_PASSWORD = Deno.env.get("ADMIN_PASSWORD") ?? "";
const HERA_LICENSE_RSA_PRIVATE_PKCS8_B64 =
  Deno.env.get("HERA_LICENSE_RSA_PRIVATE_PKCS8_B64") ?? "";
const ADMIN_SUITE_BUILD_CALLBACK_SECRET = Deno.env.get("ADMIN_SUITE_BUILD_CALLBACK_SECRET") ?? "";
const ADMIN_SUITE_GITHUB_TOKEN = Deno.env.get("ADMIN_SUITE_GITHUB_TOKEN") ?? "";
const ADMIN_SUITE_GITHUB_REPOSITORY = Deno.env.get("ADMIN_SUITE_GITHUB_REPOSITORY") ?? "";
const ADMIN_SUITE_ARTIFACTS_REPOSITORY = Deno.env.get("ADMIN_SUITE_ARTIFACTS_REPOSITORY") ?? "kocakgamingrandombanget/admin-suite-personal-builds";
const ADMIN_SUITE_GITHUB_WORKFLOW = Deno.env.get("ADMIN_SUITE_GITHUB_WORKFLOW") ?? "build-admin-suite-personal.yml";
const ADMIN_SUITE_GITHUB_REF = Deno.env.get("ADMIN_SUITE_GITHUB_REF") ?? "main";
const ADMIN_SUITE_BUILD_STORAGE_BUCKET = "admin-suite-personal-builds";
const ADMIN_SUITE_COMPATIBILITY_OPTIONS = [
  { minecraftVersion: "1.26.70", label: "Minecraft Bedrock 1.26.70" },
  { minecraftVersion: "1.26.60", label: "Minecraft Bedrock 1.26.60" },
  { minecraftVersion: "1.26.50", label: "Minecraft Bedrock 1.26.50" },
];

const DISCORD_WEBHOOK = Deno.env.get("DISCORD_WEBHOOK") ?? "";
const DISCORD_WEBHOOK_UPDATE = Deno.env.get("DISCORD_WEBHOOK_UPDATE") ?? "";
const DISCORD_WEBHOOK_CHAT = Deno.env.get("DISCORD_WEBHOOK_CHAT") ?? "";
const DISCORD_TESTIMONY_WEBHOOK = Deno.env.get("DISCORD_TESTIMONY_WEBHOOK") ?? "";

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

async function signAdminSuiteDownload(buildId: string, platform: "BDS" | "REALMS", expires: number): Promise<string> {
  if (!ADMIN_SUITE_BUILD_CALLBACK_SECRET) throw new Error("Download signing is not configured.");
  const message = `${buildId}|${platform}|${expires}`;
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(ADMIN_SUITE_BUILD_CALLBACK_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
  return bytesToBase64Url(signature);
}

async function createAdminSuiteDownloadLinks(baseUrl: string, buildId: string, hasBds: boolean, hasRealms: boolean): Promise<Record<string, string>> {
  const expires = Math.floor(Date.now() / 1000) + 900;
  const links: Record<string, string> = {};
  for (const [platform, enabled] of [["BDS", hasBds], ["REALMS", hasRealms]] as const) {
    if (!enabled) continue;
    const sig = await signAdminSuiteDownload(buildId, platform, expires);
    const link = new URL(baseUrl);
    link.searchParams.set("action", "download_admin_suite_personal_build");
    link.searchParams.set("buildId", buildId);
    link.searchParams.set("platform", platform);
    link.searchParams.set("expires", String(expires));
    link.searchParams.set("sig", sig);
    links[platform.toLowerCase()] = link.toString();
  }
  return links;
}

function constantTimeSecretEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
}

async function dispatchAdminSuitePersonalBuild(buildId: string, sourceRef: string): Promise<void> {
  if (!ADMIN_SUITE_GITHUB_TOKEN || !ADMIN_SUITE_GITHUB_REPOSITORY || !ADMIN_SUITE_BUILD_CALLBACK_SECRET) {
    throw new Error("Personal build service belum dikonfigurasi. Hubungi administrator Heradigital.");
  }
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(ADMIN_SUITE_GITHUB_REPOSITORY)) {
    throw new Error("Konfigurasi repository build GitHub tidak valid.");
  }
  const endpoint = `https://api.github.com/repos/${ADMIN_SUITE_GITHUB_REPOSITORY}/actions/workflows/${encodeURIComponent(ADMIN_SUITE_GITHUB_WORKFLOW)}/dispatches`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": `Bearer ${ADMIN_SUITE_GITHUB_TOKEN}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      "User-Agent": "Heradigital-AdminSuite-PersonalBuilder",
    },
    body: JSON.stringify({ ref: ADMIN_SUITE_GITHUB_REF, inputs: { build_id: buildId, source_ref: sourceRef } }),
  });
  if (response.status !== 204) {
    const detail = (await response.text()).slice(0, 400);
    throw new Error(`GitHub Actions tidak dapat dimulai (${response.status}). ${detail}`);
  }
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
async function getAddonHistory(addonId?: string, includeSuiteDownloads = false) {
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
    const rawRealms = String(r.download_realms_url || legacyLinks.realms || "");
    const rawBds = String(r.download_bds_url || legacyLinks.bds || "");
    const hideLegacySuiteDownloads = addonIdValue === "heraclaus-suite" && !includeSuiteDownloads;
    const realms = hideLegacySuiteDownloads ? "" : rawRealms;
    const bds = hideLegacySuiteDownloads ? "" : rawBds;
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
      sourceRef: String(r.source_ref ?? ""),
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

function isPublicServerHost(rawHost: string): boolean {
  const host = String(rawHost || "").trim().toLowerCase();
  if (!host || host.length > 253 || /[\s/:?#@]/.test(host) || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return false;
  const octets = host.split(".");
  if (octets.length === 4 && octets.every((x) => /^\d{1,3}$/.test(x) && Number(x) <= 255)) {
    const [a, b] = octets.map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return false;
    return true;
  }
  return /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(host);
}

async function refreshBedrockServerStatus(server: Record<string, unknown>) {
  const id = String(server.id ?? "");
  const lastChecked = server.status_checked_at ? new Date(String(server.status_checked_at)).getTime() : 0;
  const age = Date.now() - lastChecked;
  if (lastChecked && age >= 0 && age < 5 * 60 * 1000) return server;

  const host = String(server.ip ?? "").trim().toLowerCase();
  const rawPort = String(server.port ?? "").trim();
  const port = rawPort ? Number(rawPort) : 19132;
  let statusCode = "ERROR";
  let playersOnline: number | null = null;
  let playersMax: number | null = null;
  let version = "";
  let motd = "";
  let statusError = "";

  if (!isPublicServerHost(host) || !Number.isInteger(port) || port < 1 || port > 65535) {
    statusError = "Invalid public Bedrock address or port";
  } else {
    try {
      const address = `${host}:${port}`;
      const endpoint = `https://api.mcsrvstat.us/bedrock/3/${encodeURIComponent(address)}`;
      const response = await fetch(endpoint, {
        headers: {
          "Accept": "application/json",
          "User-Agent": "HeraclausStudio/1.0 (+https://heradigital.my.id; Bedrock server directory)",
        },
        signal: AbortSignal.timeout(7000),
      });
      if (!response.ok) {
        statusError = `Status provider returned HTTP ${response.status}`;
      } else {
        const result = await response.json();
        if (typeof result?.online === "boolean") {
          statusCode = result.online ? "ONLINE" : "OFFLINE";
          playersOnline = Number.isFinite(Number(result.players?.online)) ? Number(result.players.online) : null;
          playersMax = Number.isFinite(Number(result.players?.max)) ? Number(result.players.max) : null;
          version = String(result.version ?? result.software ?? "").slice(0, 80);
          const lines = Array.isArray(result.motd?.clean) ? result.motd.clean : [];
          motd = lines.map((line: unknown) => String(line)).join(" ").replace(/<[^>]*>/g, " ").slice(0, 240);
        } else {
          statusError = "Status provider returned an incomplete response";
        }
      }
    } catch (error) {
      statusError = error instanceof Error ? error.message.slice(0, 180) : "Status request failed";
    }
  }

  const checkedAt = new Date().toISOString();
  const update = {
    status_code: statusCode,
    status_players_online: playersOnline,
    status_players_max: playersMax,
    status_version: version,
    status_motd: motd,
    status_checked_at: checkedAt,
    status_error: statusError,
  };
  const { error: updateError } = await supabase.from("member_servers").update(update).eq("id", id);
  if (updateError) console.warn("Could not cache server status:", updateError.message);
  return { ...server, ...update };
}

async function getMemberServers(ownerEmail?: string) {
  let serverQuery = supabase.from("member_servers").select("*");
  if (ownerEmail) serverQuery = serverQuery.eq("owner_email", ownerEmail.toLowerCase());
  const { data, error } = await serverQuery
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw new Error(`Could not load member servers: ${error.message}`);
  const rows = data ?? [];
  const refreshed: Record<string, unknown>[] = [];
  for (let i = 0; i < rows.length; i += 10) {
    const batch = rows.slice(i, i + 10);
    refreshed.push(...await Promise.all(batch.map((row) => refreshBedrockServerStatus(row as Record<string, unknown>))));
  }
  return refreshed.map((s) => ({
    id: s.id,
    ownerEmail: s.owner_email,
    ownerGamertag: s.owner_gamertag,
    name: s.name,
    desc: s.description ?? "",
    ip: s.ip ?? "",
    port: String(s.port ?? "").trim() || "19132",
    isPortPublic: !!s.is_port_public,
    linkType: s.link_type ?? "",
    link: s.link ?? "",
    date: s.created_at,
    status: String(s.status_code || "PENDING"),
    playersOnline: s.status_players_online ?? null,
    playersMax: s.status_players_max ?? null,
    version: s.status_version ?? "",
    motd: s.status_motd ?? "",
    statusCheckedAt: s.status_checked_at ?? null,
    statusError: s.status_error ?? "",
  }));
}

async function getPublicMemberServers() {
  const servers = await getMemberServers();
  return servers.map((s) => ({
    id: s.id,
    ownerGamertag: s.ownerGamertag,
    name: s.name,
    desc: s.desc,
    ip: s.ip,
    port: s.isPortPublic ? (s.port || "19132") : "",
    isPortPublic: s.isPortPublic,
    linkType: s.linkType,
    link: s.link,
    date: s.date,
    status: s.status,
    playersOnline: s.playersOnline,
    playersMax: s.playersMax,
    version: s.version,
    motd: s.motd,
    statusCheckedAt: s.statusCheckedAt,
    statusError: s.statusError,
  }));
}

async function getFreeVersion() {
  return await getSetting("free_version", { version: "", link: "", special: "" });
}

// =============================================================================
// External Integrations: Resend Email & Discord Webhook
// =============================================================================
type TransactionalEmailPurpose = "account_activation" | "payment_approval";
const ALLOWED_EMAIL_PURPOSES = new Set<TransactionalEmailPurpose>([
  "account_activation",
  "payment_approval",
]);

async function sendEmail(
  to: string | string[],
  subject: string,
  text: string,
  html: string | null,
  purpose: TransactionalEmailPurpose,
) {
  // Deliberate allowlist: only account activation and payment approval may send email.
  if (!ALLOWED_EMAIL_PURPOSES.has(purpose)) {
    console.warn("Blocked non-transactional email attempt:", purpose);
    return false;
  }
  if (!RESEND_API_KEY) {
    console.warn("RESEND_API_KEY not set; skipping transactional email send.");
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
  return await sendEmail(emailTarget, "Heraclaus Admin Suite Pro | Account Activated", plainBody, htmlBody, "account_activation");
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

function normalizeCountryCode(raw: unknown): string {
  const code = String(raw ?? "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) && !["XX", "A1", "A2", "T1", "ZZ"].includes(code) ? code : "";
}

function safeSecretEquals(left: string, right: string): boolean {
  if (!left || !right || left.length !== right.length) return false;
  let mismatch = 0;
  for (let i = 0; i < left.length; i++) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return mismatch === 0;
}

function isPublicIpAddress(ip: string): boolean {
  const clean = ip.trim().replace(/^\[|\]$/g, "");
  if (!clean) return false;
  // Reject loopback, private, and link-local IPv4 ranges
  if (
    /^127\./.test(clean) ||
    /^10\./.test(clean) ||
    /^192\.168\./.test(clean) ||
    /^169\.254\./.test(clean) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(clean) ||
    clean === "0.0.0.0" ||
    clean === "::1" ||
    /^f[cd][0-9a-f]{2}:/i.test(clean) ||
    /^fe80:/i.test(clean)
  ) {
    return false;
  }
  return /^[0-9.]{7,15}$/.test(clean) || /^[0-9a-f:]{3,45}$/i.test(clean);
}

function extractClientIp(req: Request): string {
  const candidates = [
    req.headers.get("cf-connecting-ip"),
    req.headers.get("x-real-ip"),
    ...(req.headers.get("x-forwarded-for")?.split(",") ?? []),
  ];
  for (const raw of candidates) {
    const ip = String(raw ?? "").trim();
    if (isPublicIpAddress(ip)) return ip;
  }
  return "";
}

async function lookupCountryByIp(ip: string): Promise<string> {
  if (!isPublicIpAddress(ip)) return "";

  // Primary lookup: ipwho.is (HTTPS, no API key required)
  try {
    const resp = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}?fields=success,country_code`, {
      signal: AbortSignal.timeout(2500),
      headers: { Accept: "application/json" },
    });
    if (resp.ok) {
      const json = await resp.json() as { success?: boolean; country_code?: string };
      if (json && json.success !== false) {
        const code = normalizeCountryCode(json.country_code);
        if (code) return code;
      }
    }
  } catch (err) {
    console.warn("Primary IP geolocation (ipwho.is) failed:", err);
  }

  // Fallback lookup: ipapi.co (HTTPS, no API key required)
  try {
    const resp = await fetch(`https://ipapi.co/${encodeURIComponent(ip)}/country/`, {
      signal: AbortSignal.timeout(2500),
      headers: { Accept: "text/plain" },
    });
    if (resp.ok) {
      const text = await resp.text();
      const code = normalizeCountryCode(text);
      if (code) return code;
    }
  } catch (err) {
    console.warn("Fallback IP geolocation (ipapi.co) failed:", err);
  }

  return "";
}

async function detectCountryCode(req: Request, ip: string): Promise<{ code: string; source: string }> {
  // 1. Primary: real server-side IP geolocation lookup (raw IP is never stored)
  const ipCountry = await lookupCountryByIp(ip);
  if (ipCountry) return { code: ipCountry, source: "ip-lookup" };

  // 2. Fallback: edge country headers only if IP lookup failed/timed out
  const requestWithCf = req as Request & { cf?: { country?: string } };
  const headerCountry = normalizeCountryCode(
    requestWithCf.cf?.country ||
    req.headers.get("cf-ipcountry") ||
    req.headers.get("x-vercel-ip-country") ||
    req.headers.get("fly-client-country") ||
    req.headers.get("x-country-code")
  );
  if (headerCountry) return { code: headerCountry, source: "edge-header" };

  return { code: "ZZ", source: "unknown" };
}


async function evaluateVoucher(
  rawCode: string,
  subtotalIdr: number,
  subtotalUsd = 0,
  checkoutCurrency = "IDR",
  language = "id",
  cartItems: Array<{ addonId: string; priceIdr: number; priceUsd: number }> = [],
) {
  const code = String(rawCode || "").trim().toUpperCase();
  const currency = String(checkoutCurrency || "IDR").toUpperCase() === "USD" ? "USD" : "IDR";
  const isEn = String(language || "id").toLowerCase() === "en";
  if (!code) return { valid: false, message: isEn ? "Enter a voucher code." : "Masukkan kode voucher." };

  const { data: v, error: voucherError } = await supabase
    .from("vouchers")
    .select("*")
    .eq("code", code)
    .maybeSingle();
  if (voucherError) throw new Error(`Voucher lookup failed: ${voucherError.message}`);

  if (!v || !v.is_active) {
    return { valid: false, message: isEn ? "Voucher code was not found or is inactive." : "Kode voucher tidak ditemukan atau sudah tidak aktif." };
  }
  if (v.expires_at && new Date(v.expires_at).getTime() <= Date.now()) {
    return { valid: false, message: isEn ? "This voucher has expired." : "Kode voucher sudah kedaluwarsa." };
  }
  if (Number(v.max_uses) > 0 && Number(v.used_count) >= Number(v.max_uses)) {
    return { valid: false, message: isEn ? "This voucher has reached its usage limit." : "Kuota penggunaan voucher sudah habis." };
  }

  // Legacy columns remain supported for older voucher records.
  const legacyCurrency = String(v.currency || "IDR").toUpperCase() === "USD" ? "USD" : "IDR";
  const rawIdrValue = v.discount_value_idr;
  const rawUsdValue = v.discount_value_usd;
  const idrValue = rawIdrValue === null || rawIdrValue === undefined
    ? (legacyCurrency === "IDR" ? Number(v.discount_value ?? 0) : 0)
    : Math.max(0, Number(rawIdrValue));
  const usdValue = rawUsdValue === null || rawUsdValue === undefined
    ? (legacyCurrency === "USD" ? Number(v.discount_value ?? 0) : 0)
    : Math.max(0, Number(rawUsdValue));
  const legacyMinimum = Number(v.min_purchase_value ?? 0);
  const minIdr = Number(v.min_purchase_idr ?? 0) > 0
    ? Number(v.min_purchase_idr)
    : (legacyCurrency === "IDR" ? legacyMinimum : 0);
  const minUsd = Number(v.min_purchase_usd ?? 0) > 0
    ? Number(v.min_purchase_usd)
    : (legacyCurrency === "USD" ? legacyMinimum : 0);

  const normalizedItems = cartItems.map((item) => ({
    addonId: String(item.addonId ?? ""),
    priceIdr: Number.isFinite(Number(item.priceIdr)) ? Math.max(0, Number(item.priceIdr)) : 0,
    priceUsd: Number.isFinite(Number(item.priceUsd)) ? Math.max(0, Number(item.priceUsd)) : 0,
  }));
  const scopeType = String(v.scope_type || "ALL").toUpperCase() === "SPECIFIC" ? "SPECIFIC" : "ALL";
  const allowedAddonIds = Array.isArray(v.addon_ids)
    ? Array.from(new Set(v.addon_ids.map((id: unknown) => String(id))) )
    : [];

  if (scopeType === "SPECIFIC" && !normalizedItems.length) {
    return { valid: false, message: isEn ? "Product details are required for this voucher." : "Data produk diperlukan untuk voucher ini." };
  }

  const eligibleItems = scopeType === "SPECIFIC"
    ? normalizedItems.filter((item) => allowedAddonIds.includes(item.addonId))
    : normalizedItems;

  if (scopeType === "SPECIFIC" && (!allowedAddonIds.length || !eligibleItems.length)) {
    return { valid: false, message: isEn ? "This voucher is not valid for the selected addon(s)." : "Voucher ini tidak berlaku untuk addon yang dipilih." };
  }

  const subtotalFor = (key: "priceIdr" | "priceUsd", fallback: number) =>
    normalizedItems.length
      ? eligibleItems.reduce((sum, item) => sum + item[key], 0)
      : Math.max(0, Number(fallback || 0));

  const eligibleSubtotalIdr = subtotalFor("priceIdr", subtotalIdr);
  const eligibleSubtotalUsd = Number(subtotalFor("priceUsd", subtotalUsd).toFixed(2));
  const selectedValue = currency === "USD" ? usdValue : idrValue;
  const selectedMinimum = currency === "USD" ? minUsd : minIdr;
  const selectedSubtotal = currency === "USD" ? eligibleSubtotalUsd : eligibleSubtotalIdr;

  if (!Number.isFinite(selectedValue) || selectedValue <= 0) {
    return {
      valid: false,
      message: isEn
        ? `This voucher is not configured for ${currency} checkout.`
        : `Voucher ini belum diatur untuk checkout ${currency}.`,
    };
  }
  if (selectedSubtotal < selectedMinimum) {
    const minLabel = currency === "USD"
      ? `$${selectedMinimum.toFixed(2)}`
      : `Rp ${Math.round(selectedMinimum).toLocaleString("id-ID")}`;
    return {
      valid: false,
      message: isEn
        ? `Minimum eligible purchase is ${minLabel} for this voucher.`
        : `Minimal belanja addon yang memenuhi syarat adalah ${minLabel} untuk voucher ini.`,
    };
  }

  const discountFor = (
    subtotal: number,
    rawValue: number,
    minimum: number,
    curr: "IDR" | "USD",
  ) => {
    if (!Number.isFinite(rawValue) || rawValue <= 0 || subtotal < minimum) return 0;
    const computed = v.discount_type === "PERCENT" ? (subtotal * rawValue) / 100 : rawValue;
    return curr === "USD"
      ? Number(Math.min(subtotal, Math.max(0, computed)).toFixed(2))
      : Math.min(subtotal, Math.max(0, Math.round(computed)));
  };

  const discountIdr = discountFor(eligibleSubtotalIdr, idrValue, minIdr, "IDR");
  const discountUsd = discountFor(eligibleSubtotalUsd, usdValue, minUsd, "USD");
  const selectedDiscount = currency === "USD" ? discountUsd : discountIdr;
  if (selectedSubtotal <= 0 || selectedDiscount <= 0) {
    return {
      valid: false,
      message: isEn
        ? "This voucher does not produce a discount for the eligible addons in the selected currency."
        : "Voucher ini tidak menghasilkan potongan untuk addon yang memenuhi syarat dalam mata uang yang dipilih.",
    };
  }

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
    eligible_subtotal_idr: eligibleSubtotalIdr,
    eligible_subtotal_usd: eligibleSubtotalUsd,
    final_total_idr: Math.max(0, eligibleSubtotalIdr - discountIdr),
    final_total_usd: Number(Math.max(0, eligibleSubtotalUsd - discountUsd).toFixed(2)),
    selected_discount: selectedDiscount,
    scope_type: scopeType,
    addon_ids: scopeType === "SPECIFIC" ? allowedAddonIds : [],
    eligible_addon_ids: eligibleItems.map((item) => item.addonId),
  };
}

type AddonOrderItem = {
  addon_id: string;
  title: string;
  price_idr: number;
  original_price_idr: number;
  price_usd: number;
  original_price_usd: number;
  sale_discount_idr: number;
  sale_discount_usd: number;
  voucher_discount_idr: number;
  voucher_discount_usd: number;
  final_price_idr: number;
  final_price_usd: number;
  voucher_eligible: boolean;
  is_suite_legacy: boolean;
};

/**
 * Allocates the selected-currency voucher reduction to eligible order lines.
 * IDR uses whole Rupiah units; USD uses cents. Any rounding remainder is
 * distributed by the largest fractional remainder so line totals equal the
 * order-level voucher discount exactly.
 */
function allocateVoucherDiscountToItems(
  items: AddonOrderItem[],
  eligibleAddonIds: string[],
  discountAmount: number,
  currency: "IDR" | "USD",
): AddonOrderItem[] {
  const factor = currency === "USD" ? 100 : 1;
  const priceField = currency === "USD" ? "price_usd" : "price_idr";
  const eligible = new Set(eligibleAddonIds.map(String));
  const prices = items.map((item) => Math.max(0, Math.round(Number(item[priceField] ?? 0) * factor)));
  const eligibleIndexes = items.map((item, index) => eligible.has(String(item.addon_id)) ? index : -1).filter((index) => index >= 0);
  const eligibleTotal = eligibleIndexes.reduce((sum, index) => sum + prices[index], 0);
  const requested = Math.max(0, Math.min(eligibleTotal, Math.round(Number(discountAmount || 0) * factor)));
  const shares = items.map(() => 0);

  if (requested > 0 && eligibleTotal > 0) {
    const remainders: Array<{ index: number; fraction: number }> = [];
    let allocated = 0;
    for (const index of eligibleIndexes) {
      const exact = requested * prices[index] / eligibleTotal;
      const base = Math.min(prices[index], Math.floor(exact));
      shares[index] = base;
      allocated += base;
      remainders.push({ index, fraction: exact - Math.floor(exact) });
    }
    let remaining = requested - allocated;
    remainders.sort((a, b) => b.fraction - a.fraction || a.index - b.index);
    for (const entry of remainders) {
      if (remaining <= 0) break;
      if (shares[entry.index] < prices[entry.index]) {
        shares[entry.index] += 1;
        remaining -= 1;
      }
    }
  }

  return items.map((item, index) => {
    const share = shares[index] / factor;
    const originalIdr = Number(item.original_price_idr ?? item.price_idr ?? 0);
    const originalUsd = Number(item.original_price_usd ?? item.price_usd ?? 0);
    const saleIdr = Number(item.price_idr ?? 0);
    const saleUsd = Number(item.price_usd ?? 0);
    const voucherIdr = currency === "IDR" ? share : 0;
    const voucherUsd = currency === "USD" ? share : 0;
    const next = {
      ...item,
      sale_discount_idr: Math.max(0, originalIdr - saleIdr),
      sale_discount_usd: Number(Math.max(0, originalUsd - saleUsd).toFixed(2)),
      voucher_discount_idr: voucherIdr,
      voucher_discount_usd: Number(voucherUsd.toFixed(2)),
      final_price_idr: Math.max(0, saleIdr - voucherIdr),
      final_price_usd: Number(Math.max(0, saleUsd - voucherUsd).toFixed(2)),
      voucher_eligible: eligible.has(String(item.addon_id)),
    } as AddonOrderItem;
    return next;
  });
}

async function getActiveVouchers() {
  const now = Date.now();
  const { data, error } = await supabase
    .from("vouchers")
    .select("code, description_en, description_id, discount_type, discount_value, currency, discount_value_idr, discount_value_usd, min_purchase_idr, min_purchase_usd, max_uses, used_count, expires_at, created_at, scope_type, addon_ids")
    .eq("is_active", true)
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) throw new Error(error.message);
  const active = (data ?? []).filter((v) => {
    const notExpired = !v.expires_at || new Date(v.expires_at).getTime() > now;
    const hasQuota = Number(v.max_uses || 0) <= 0 || Number(v.used_count || 0) < Number(v.max_uses);
    return notExpired && hasQuota;
  });
  const scopedIds = Array.from(new Set(active.filter((v) => String(v.scope_type || "ALL").toUpperCase() === "SPECIFIC")
    .flatMap((v) => Array.isArray(v.addon_ids) ? v.addon_ids.map((id: unknown) => String(id)) : [])));
  let addonMap = new Map<string, Record<string, unknown>>();
  if (scopedIds.length) {
    const { data: addons } = await supabase.from("addons").select("id, title, title_en, title_id").in("id", scopedIds);
    addonMap = new Map((addons ?? []).map((addon) => [String(addon.id), addon as Record<string, unknown>]));
  }
  return active.map((voucher) => ({
    ...voucher,
    scope_addons: String(voucher.scope_type || "ALL").toUpperCase() === "SPECIFIC"
      ? (Array.isArray(voucher.addon_ids) ? voucher.addon_ids.map((id: unknown) => addonMap.get(String(id))).filter(Boolean) : [])
      : [],
  }));
}

async function getActiveAddons() {
  // This is the single catalog source for both product cards and global metrics.
  // Each product's public counter = its claim/purchase counter + all release downloads.
  const { data: addons, error: addonsError } = await supabase
    .from("addons")
    .select("*")
    .or("is_active.eq.true,id.eq.heraclaus-suite")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false });

  if (addonsError) {
    console.error("getActiveAddons error:", addonsError);
    throw new Error(`Could not load addon catalog: ${addonsError.message}`);
  }

  const rows = addons ?? [];
  if (!rows.length) return [];

  const addonIds = rows.map((addon) => String(addon.id));
  const { data: releaseTotalsRows, error: releasesError } = await supabase.rpc(
    "get_addon_release_download_totals",
    { p_addon_ids: addonIds },
  );

  if (releasesError) {
    // Aggregate inside Postgres so large release histories cannot be truncated
    // by the REST API's row limit and desynchronize cards from global statistics.
    throw new Error(`Could not load addon release download totals: ${releasesError.message}`);
  }

  const releaseTotals = new Map<string, number>(
    (releaseTotalsRows ?? []).map((row: Record<string, unknown>) => [
      String(row.addon_id ?? ""),
      Math.max(0, Number(row.total_downloads ?? 0)),
    ]),
  );

  return rows.map((addon) => {
    const isSuite = String(addon.id) === "heraclaus-suite" || addon.is_suite_legacy === true;
    const safeAddon = isSuite ? {
      ...addon,
      download_url: "",
      download_realms_url: "",
      download_bds_url: "",
    } : addon;
    return {
      ...safeAddon,
      downloads_count:
        Math.max(0, Number(addon.downloads_count ?? 0)) + (releaseTotals.get(String(addon.id)) ?? 0),
    };
  });
}

async function getMemberStats(): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.rpc("get_member_stats");
  if (error) throw new Error(`Member statistics unavailable: ${error.message}`);
  return data && typeof data === "object" ? data as Record<string, unknown> : {};
}

async function getVisitorStats() {
  const [aggregateResult, memberStats, addons] = await Promise.all([
    supabase.rpc("get_visitor_stats"),
    getMemberStats(),
    getActiveAddons(),
  ]);

  if (aggregateResult.error) {
    throw new Error(`Visitor analytics unavailable: ${aggregateResult.error.message}`);
  }

  const stats = (aggregateResult.data && typeof aggregateResult.data === "object")
    ? aggregateResult.data as Record<string, unknown>
    : {};

  // The global download metric is the sum of the exact same per-product counters
  // shown in the catalog, plus the existing external baseline.
  const catalogDownloads = addons.reduce(
    (sum, addon) => sum + Math.max(0, Number(addon.downloads_count ?? 0)),
    0,
  );

  return {
    totalVisits: Number(stats.totalVisits ?? 0),
    uniqueVisitors: Number(stats.uniqueVisitors ?? 0),
    todayVisits: Number(stats.todayVisits ?? 0),
    totalMembers: Number(memberStats.activeUsers ?? 0),
    duplicateMemberEmailGroups: Number(memberStats.duplicateEmailGroups ?? 0),
    totalDownloads: 140000 + catalogDownloads,
    totalAddons: addons.length,
    countries: Array.isArray(stats.countries) ? stats.countries : [],
    unknownCountryVisits: Number(stats.unknownCountryVisits ?? 0),
    dailyVisits: Array.isArray(stats.dailyVisits) ? stats.dailyVisits : [],
    countryCoverage: String(stats.countryCoverage ?? "edge-geolocation"),
  };
}

async function syncMemberLibrary(member: Record<string, unknown>) {
  const memberId = Number(member.id);
  const tier = String(member.account_tier || "FREE").toUpperCase();
  const isApproved = String(member.status || "") === "APPROVED";
  const hasLicense = String(member.addon_license ?? "").trim().length > 0;
  const isLegacySuite = isApproved && (tier === "SUITE" || hasLicense);

  // Licensed users get real catalog rows in Library; never fabricate a response-only product.
  if (isLegacySuite) {
    const { data: suiteProduct, error: suiteProductError } = await supabase
      .from("addons")
      .select("id")
      .eq("id", "heraclaus-suite")
      .maybeSingle();
    if (suiteProductError) throw new Error(suiteProductError.message);
    const { data: suiteAddons, error: legacyAddonsError } = await supabase
      .from("addons")
      .select("id")
      .eq("is_suite_legacy", true);
    if (legacyAddonsError) throw new Error(legacyAddonsError.message);
    const idsToGrant = new Set((suiteAddons ?? []).map((item) => String(item.id)));
    if (suiteProduct) idsToGrant.add("heraclaus-suite");
    for (const suiteAddonId of idsToGrant) {
      await supabase
        .from("member_library")
        .upsert(
          {
            member_id: memberId,
            addon_id: suiteAddonId,
            source: "LEGACY_SUITE",
          },
          { onConflict: "member_id,addon_id", ignoreDuplicates: true },
        );
    }
  }

  const { data: rows, error: libraryError } = await supabase
    .from("member_library")
    .select("addon_id, source, claimed_at, order_id, addons(*)")
    .eq("member_id", memberId)
    .is("revoked_at", null)
    .order("claimed_at", { ascending: false });
  if (libraryError) throw new Error(`Could not load member Library: ${libraryError.message}`);

  const library = (rows ?? []).map((r: Record<string, unknown>) => ({
    addon_id: r.addon_id,
    source: r.source,
    claimed_at: r.claimed_at,
    order_id: r.order_id,
    addon: r.addons ?? null,
  }));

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
  const accountTier = String(member.account_tier || "FREE").toUpperCase();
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
    addonHistory: isSuiteMember ? history : [],
    googleLinked: !!link,
    googleEmail: link ? link.google_email : "",
    memberToken: sess.token,
    expiresAt: sess.expiresAt,
  };
}

// =============================================================================
// Fintar Webhook Verification (Sandbox + Live)
// =============================================================================
function bytesToLowerHex(bytes: Uint8Array): string {
  return Array.from(bytes).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeHexEquals(left: string, right: string): boolean {
  const a = left.trim().toLowerCase();
  const b = right.trim().toLowerCase();
  if (!a || !b || a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

async function verifyFintarWebhookSignature(
  rawBody: string,
  signatureHeader: string,
  secret: string,
): Promise<boolean> {
  if (!secret || !signatureHeader) return false;

  const parts = signatureHeader.split(",").map((part) => part.trim());
  const timestampPart = parts.find((part) => part.startsWith("t="));
  const timestamp = timestampPart ? timestampPart.slice(2) : "";
  if (!/^\d{9,12}$/.test(timestamp)) return false;

  const timestampSeconds = Number(timestamp);
  if (!Number.isFinite(timestampSeconds) || Math.abs(Date.now() / 1000 - timestampSeconds) > 300) {
    return false;
  }

  const signatures = parts
    .filter((part) => part.startsWith("v1="))
    .map((part) => part.slice(3))
    .filter((value) => /^[a-f0-9]{64}$/i.test(value));
  if (!signatures.length) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${timestamp}.${rawBody}`),
  );
  const expected = bytesToLowerHex(new Uint8Array(digest));
  return signatures.some((signature) => constantTimeHexEquals(signature, expected));
}

async function handleFintarWebhook(req: Request): Promise<Response> {
  try {
    if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
    if (!FINTAR_SANDBOX_WEBHOOK_SECRET && !FINTAR_LIVE_WEBHOOK_SECRET) {
      console.error("No Fintar webhook signing secret is configured.");
      return new Response("Webhook is not configured", { status: 503 });
    }
    if (
      FINTAR_SANDBOX_WEBHOOK_SECRET && FINTAR_LIVE_WEBHOOK_SECRET &&
      FINTAR_SANDBOX_WEBHOOK_SECRET === FINTAR_LIVE_WEBHOOK_SECRET
    ) {
      console.error("Fintar Sandbox and Live webhook secrets must be different.");
      return new Response("Webhook mode secrets are misconfigured", { status: 503 });
    }

    // Verify the exact raw payload against both mode-specific secrets before parsing it.
    // Fintar uses separate webhook endpoints/secrets for Sandbox and Live.
    const rawBody = await req.text();
    const signature = req.headers.get("Fintar-Signature-V1") ?? "";
    const [sandboxValid, liveValid] = await Promise.all([
      FINTAR_SANDBOX_WEBHOOK_SECRET
        ? verifyFintarWebhookSignature(rawBody, signature, FINTAR_SANDBOX_WEBHOOK_SECRET)
        : Promise.resolve(false),
      FINTAR_LIVE_WEBHOOK_SECRET
        ? verifyFintarWebhookSignature(rawBody, signature, FINTAR_LIVE_WEBHOOK_SECRET)
        : Promise.resolve(false),
    ]);
    if (!sandboxValid && !liveValid) return new Response("Invalid webhook signature", { status: 400 });

    let event: Record<string, unknown>;
    try {
      event = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return new Response("Invalid JSON body", { status: 400 });
    }

    if (typeof event.livemode !== "boolean") {
      return new Response("Missing or invalid livemode flag", { status: 400 });
    }
    const eventIsLive = event.livemode === true;
    if ((eventIsLive && !liveValid) || (!eventIsLive && !sandboxValid)) {
      return new Response("Webhook signature does not match payment mode", { status: 403 });
    }

    const headerEventId = req.headers.get("Fintar-Event-Id");
    if (headerEventId && headerEventId !== String(event.id ?? "")) {
      return new Response("Webhook event ID mismatch", { status: 400 });
    }

    const eventType = String(event.type ?? "");
    if (!new Set(["payment.paid", "payment.expired", "payment.failed"]).has(eventType)) {
      return new Response("Event ignored", { status: 200 });
    }

    const { data, error } = await supabase.rpc("process_fintar_webhook_event", {
      p_event: event,
    });
    if (error) throw new Error(`Could not process Fintar event: ${error.message}`);

    return new Response(JSON.stringify({ received: true, result: data ?? null }), {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  } catch (error) {
    console.error("Fintar webhook error:", error);
    return new Response("Webhook processing failed", { status: 500 });
  }
}

async function verifyPayPalWebhook(
  req: Request,
  event: Record<string, unknown>,
  config: PayPalConfig,
): Promise<boolean> {
  const accessToken = await getPayPalAccessToken(config);
  const verificationPayload = {
    auth_algo: req.headers.get("paypal-auth-algo") ?? "",
    cert_url: req.headers.get("paypal-cert-url") ?? "",
    transmission_id: req.headers.get("paypal-transmission-id") ?? "",
    transmission_sig: req.headers.get("paypal-transmission-sig") ?? "",
    transmission_time: req.headers.get("paypal-transmission-time") ?? "",
    webhook_id: config.webhookId,
    webhook_event: event,
  };
  if (Object.values(verificationPayload).some((value) => !value)) return false;

  const response = await fetch(`${config.apiBase}/v1/notifications/verify-webhook-signature`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(verificationPayload),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) return false;
  const result = await response.json();
  return String(result?.verification_status ?? "").toUpperCase() === "SUCCESS";
}

async function handlePayPalWebhook(req: Request): Promise<Response> {
  try {
    if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
    const rawBody = await req.text();
    let event: Record<string, unknown>;
    try { event = JSON.parse(rawBody) as Record<string, unknown>; }
    catch { return new Response("Invalid JSON body", { status: 400 }); }

    const configs = [getPayPalConfig("sandbox"), getPayPalConfig("live")].filter(Boolean) as PayPalConfig[];
    if (!configs.length) return new Response("PayPal webhook is not configured", { status: 503 });

    let verifiedConfig: PayPalConfig | null = null;
    for (const config of configs) {
      try {
        if (await verifyPayPalWebhook(req, event, config)) {
          verifiedConfig = config;
          break;
        }
      } catch (verifyError) {
        console.warn(`PayPal ${config.mode} webhook verification attempt failed:`, verifyError instanceof Error ? verifyError.message : "Unknown error");
      }
    }
    if (!verifiedConfig) return new Response("Invalid PayPal webhook signature", { status: 400 });

    const eventType = String(event.event_type ?? "");
    if (eventType !== "PAYMENT.CAPTURE.COMPLETED") {
      return new Response(JSON.stringify({ received: true, ignored: true, eventType }), {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    }

    const resource = (event.resource ?? {}) as Record<string, unknown>;
    if (String(resource.status ?? "").toUpperCase() !== "COMPLETED") {
      return new Response("PayPal capture event is not completed", { status: 400 });
    }
    const supplementary = (resource.supplementary_data ?? {}) as Record<string, unknown>;
    const relatedIds = (supplementary.related_ids ?? {}) as Record<string, unknown>;
    const paypalOrderId = String(relatedIds.order_id ?? "");
    const captureId = String(resource.id ?? "");
    const amount = (resource.amount ?? {}) as Record<string, unknown>;
    const paidAmount = Number(amount.value ?? NaN);
    const currency = String(amount.currency_code ?? "").toUpperCase();
    if (!paypalOrderId || !captureId || !Number.isFinite(paidAmount) || currency !== "USD") {
      return new Response("PayPal capture event is missing order, capture, or USD amount data", { status: 400 });
    }

    const { data, error } = await supabase.rpc("confirm_paypal_order_payment", {
      p_paypal_order_id: paypalOrderId,
      p_capture_id: captureId,
      p_amount: Number(paidAmount.toFixed(2)),
      p_currency: currency,
      p_mode: verifiedConfig.mode,
      p_event_id: String(event.id ?? ""),
      p_event: event,
    });
    if (error) throw new Error(`Could not process PayPal webhook: ${error.message}`);

    return new Response(JSON.stringify({ received: true, result: data ?? null }), {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  } catch (error) {
    console.error("PayPal webhook error:", error);
    return new Response("PayPal webhook processing failed", { status: 500 });
  }
}

// =============================================================================
// Main HTTP Router
// =============================================================================
serve(async (req: Request) => {
  // Provider webhooks are routed before normal JSON parsing / CORS handling.
  if (req.method === "POST" && req.headers.has("Fintar-Signature-V1")) {
    return await handleFintarWebhook(req);
  }
  if (req.method === "POST" && req.headers.has("paypal-transmission-id")) {
    return await handlePayPalWebhook(req);
  }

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

      if (action === "download_admin_suite_personal_build") {
        const buildId = String(url.searchParams.get("buildId") ?? "");
        const platform = String(url.searchParams.get("platform") ?? "").toUpperCase();
        const expires = Number(url.searchParams.get("expires"));
        const suppliedSignature = String(url.searchParams.get("sig") ?? "");
        if (!/^[0-9a-f-]{36}$/i.test(buildId) || !["BDS", "REALMS"].includes(platform) ||
            !Number.isSafeInteger(expires) || expires <= Math.floor(Date.now() / 1000) ||
            expires > Math.floor(Date.now() / 1000) + 960 || !/^[A-Za-z0-9_-]{40,60}$/.test(suppliedSignature)) {
          return new Response("Invalid or expired download link.", { status: 403 });
        }
        const expectedSignature = await signAdminSuiteDownload(buildId, platform as "BDS" | "REALMS", expires);
        if (!constantTimeSecretEqual(suppliedSignature, expectedSignature)) {
          return new Response("Invalid download signature.", { status: 403 });
        }
        if (!ADMIN_SUITE_GITHUB_TOKEN || !ADMIN_SUITE_ARTIFACTS_REPOSITORY) {
          return new Response("Private artifact storage is not configured.", { status: 503 });
        }
        const { data: job, error: jobError } = await supabase.from("admin_suite_personal_builds")
          .select("id, member_id, gamertag, status, github_bds_asset_id, github_realms_asset_id")
          .eq("id", buildId).maybeSingle();
        if (jobError) throw new Error(jobError.message);
        if (!job || job.status !== "READY") return new Response("Build artifact not found.", { status: 404 });
        const { data: member, error: memberError } = await supabase.from("members")
          .select("id, gamertag, account_tier, status").eq("id", job.member_id).maybeSingle();
        if (memberError) throw new Error(memberError.message);
        if (!member || member.status !== "APPROVED" ||
            String(member.account_tier || "FREE").toUpperCase() !== "SUITE" ||
            String(member.gamertag || "").trim().toLowerCase() !== String(job.gamertag || "").trim().toLowerCase()) {
          return new Response("Member access is no longer active.", { status: 403 });
        }
        const assetId = Number(platform === "BDS" ? job.github_bds_asset_id : job.github_realms_asset_id);
        if (!Number.isSafeInteger(assetId) || assetId <= 0) return new Response("Build asset is missing.", { status: 404 });
        const assetResponse = await fetch(`https://api.github.com/repos/${ADMIN_SUITE_ARTIFACTS_REPOSITORY}/releases/assets/${assetId}`, {
          headers: {
            "Authorization": `Bearer ${ADMIN_SUITE_GITHUB_TOKEN}`,
            "Accept": "application/octet-stream",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "Heradigital-AdminSuite-PrivateDownload",
          },
          signal: AbortSignal.timeout(20000),
        });
        if (assetResponse.status === 302) {
          const location = assetResponse.headers.get("location");
          if (!location) return new Response("GitHub did not provide a download location.", { status: 502 });
          return new Response(null, { status: 302, headers: {
            "Location": location,
            "Cache-Control": "private, no-store",
            "Referrer-Policy": "no-referrer",
          } });
        }
        if (!assetResponse.ok) {
          console.error("GitHub private asset download failed:", assetResponse.status, (await assetResponse.text()).slice(0, 300));
          return new Response("Private build download failed.", { status: 502 });
        }
        return new Response(assetResponse.body, { status: 200, headers: {
          "Content-Type": "application/zip",
          "Content-Disposition": `attachment; filename="Heraclaus_AdminSuite_${platform}_Personal.zip"`,
          "Cache-Control": "private, no-store",
          "Content-Length": assetResponse.headers.get("content-length") ?? "",
        } });
      }

      if (action === "get_checkout_config") {
        return jsonResponse({
          status: "success",
          fintar: { enabled: isActiveFintarConfigured(), currency: "IDR" },
          paypal: {
            enabled: isValidEmailAddress(PAYPAL_MANUAL_RECEIVER_EMAIL),
            currency: "USD",
            mode: "manual",
            receiverEmail: PAYPAL_MANUAL_RECEIVER_EMAIL,
          },
          sociabuzz: {
            enabled: isValidSociaBuzzCheckoutUrl(SOCIABUZZ_CHECKOUT_URL),
            currency: "USD",
            mode: "manual",
            checkoutUrl: SOCIABUZZ_CHECKOUT_URL,
          },
          checkoutRouting: { IDR: "fintar", USD: ["paypal", "sociabuzz"] },
        }, origin);
      }

      if (action === "get_free_version") {
        return jsonResponse({ status: "success", data: await getFreeVersion() }, origin);
      }
      if (action === "get_portfolio") {
        return jsonResponse({ status: "success", portfolio: await getPortfolio() }, origin);
      }
      if (action === "get_servers" || action === "get_public_servers") {
        return jsonResponse({ status: "success", servers: await getPublicMemberServers() }, origin);
      }
      if (action === "get_changelog") {
        const addonId = String(url.searchParams.get("addon_id") ?? "").trim();
        return jsonResponse({ status: "success", changelogs: await getAddonHistory(addonId || undefined) }, origin);
      }
      if (action === "get_docs") {
        return jsonResponse({ status: "success", docs: await getDocs() }, origin);
      }
      if (action === "get_stats") {
        const memberStats = await getMemberStats();
        const rows = Array.isArray(memberStats.members)
          ? memberStats.members as Array<Record<string, unknown>>
          : [];
        const members = rows.map((r) => {
          const raw = String(r.email ?? "");
          let masked = "-";
          if (raw.includes("@")) {
            const [u, d] = raw.split("@");
            masked = `${u.slice(0, 3)}***@${d}`;
          }
          return { gamertag: r.gamertag, email: masked };
        });
        return jsonResponse({
          status: "success",
          activeUsers: Number(memberStats.activeUsers ?? 0),
          duplicateEmailGroups: Number(memberStats.duplicateEmailGroups ?? 0),
          members,
        }, origin);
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

    // Private GitHub Actions callback channel. These actions never accept a member token.
    if (action.startsWith("internal_admin_suite_personal_build_")) {
      const suppliedSecret = String(data.buildSecret ?? "");
      if (!constantTimeSecretEqual(suppliedSecret, ADMIN_SUITE_BUILD_CALLBACK_SECRET)) {
        return jsonResponse({ status: "error", message: "Unauthorized build callback." }, origin, 401);
      }
      const buildId = String(data.buildId ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(buildId)) {
        return jsonResponse({ status: "error", message: "Invalid build ID." }, origin, 400);
      }

      if (action === "internal_admin_suite_personal_build_get") {
        const { data: job, error } = await supabase
          .from("admin_suite_personal_builds")
          .select("id, member_id, gamertag, license_token, status, expires_at, source_ref, release_version, target_minecraft_version")
          .eq("id", buildId)
          .maybeSingle();
        if (error) throw new Error(error.message);
        if (!job || job.status !== "QUEUED" || new Date(job.expires_at).getTime() <= Date.now()) {
          throw new Error("Build request is missing, expired, or already processed.");
        }
        const { data: member, error: memberError } = await supabase
          .from("members")
          .select("id, gamertag, account_tier, status")
          .eq("id", job.member_id)
          .maybeSingle();
        if (memberError) throw new Error(memberError.message);
        if (!member || member.status !== "APPROVED" || String(member.account_tier || "FREE").toUpperCase() !== "SUITE" ||
            String(member.gamertag || "").trim().toLowerCase() !== String(job.gamertag || "").trim().toLowerCase()) {
          await supabase.from("admin_suite_personal_builds").update({
            status: "FAILED", error_message: "Member access or registered gamertag changed before build started.",
            completed_at: new Date().toISOString(), license_token: "[REDACTED]",
          }).eq("id", buildId).eq("status", "QUEUED");
          throw new Error("Member access or registered gamertag changed before build started.");
        }
        const { data: claimed, error: claimError } = await supabase
          .from("admin_suite_personal_builds")
          .update({ status: "BUILDING", started_at: new Date().toISOString() })
          .eq("id", buildId)
          .eq("status", "QUEUED")
          .select("id")
          .maybeSingle();
        if (claimError) throw new Error(claimError.message);
        if (!claimed) throw new Error("Build request was already claimed by another runner.");
        return jsonResponse({ status: "success", buildId, gamertag: job.gamertag, licenseToken: job.license_token, sourceRef: job.source_ref ?? "main", releaseVersion: job.release_version ?? "", targetMinecraftVersion: job.target_minecraft_version ?? "" }, origin);
      }

      if (action === "internal_admin_suite_personal_build_finish") {
        const githubReleaseId = Number(data.githubReleaseId);
        const githubBdsAssetId = Number(data.githubBdsAssetId);
        const githubRealmsAssetId = Number(data.githubRealmsAssetId);
        const githubReleaseTag = String(data.githubReleaseTag ?? "");
        const bdsSha256 = String(data.bdsSha256 ?? "");
        const realmsSha256 = String(data.realmsSha256 ?? "");
        if (!Number.isSafeInteger(githubReleaseId) || githubReleaseId <= 0 ||
            !Number.isSafeInteger(githubBdsAssetId) || githubBdsAssetId <= 0 ||
            !Number.isSafeInteger(githubRealmsAssetId) || githubRealmsAssetId <= 0 ||
            !new RegExp(`^personal-build-${buildId}(?:-retry-[0-9]+)?import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import sanitizeHtml from "https://esm.sh/sanitize-html@2.18.2?target=deno";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
// Fintar credentials are server-only. Keep Sandbox and Live keys/secrets separate.
// Legacy FINTAR_SECRET_KEY / FINTAR_WEBHOOK_SECRET remain supported as Sandbox fallbacks.
const FINTAR_LEGACY_SECRET_KEY = Deno.env.get("FINTAR_SECRET_KEY") ?? "";
const FINTAR_ACTIVE_MODE = (Deno.env.get("FINTAR_ACTIVE_MODE") ?? "sandbox").trim().toLowerCase();
const FINTAR_SANDBOX_SECRET_KEY =
  Deno.env.get("FINTAR_SANDBOX_SECRET_KEY") ??
  (FINTAR_LEGACY_SECRET_KEY.startsWith("ft_test_") ? FINTAR_LEGACY_SECRET_KEY : "");
const FINTAR_LIVE_SECRET_KEY =
  Deno.env.get("FINTAR_LIVE_SECRET_KEY") ??
  (FINTAR_LEGACY_SECRET_KEY.startsWith("ft_live_") ? FINTAR_LEGACY_SECRET_KEY : "");
const FINTAR_SANDBOX_WEBHOOK_SECRET =
  Deno.env.get("FINTAR_SANDBOX_WEBHOOK_SECRET") ??
  Deno.env.get("FINTAR_WEBHOOK_SECRET") ??
  "";
const FINTAR_LIVE_WEBHOOK_SECRET = Deno.env.get("FINTAR_LIVE_WEBHOOK_SECRET") ?? "";

// PayPal credentials are isolated by environment. Sandbox remains the safe default.
const PAYPAL_ACTIVE_MODE = (Deno.env.get("PAYPAL_ACTIVE_MODE") ?? "sandbox").trim().toLowerCase();
const PAYPAL_SANDBOX_CLIENT_ID = Deno.env.get("PAYPAL_SANDBOX_CLIENT_ID") ?? "";
const PAYPAL_SANDBOX_CLIENT_SECRET = Deno.env.get("PAYPAL_SANDBOX_CLIENT_SECRET") ?? "";
const PAYPAL_SANDBOX_WEBHOOK_ID = Deno.env.get("PAYPAL_SANDBOX_WEBHOOK_ID") ?? "";
const PAYPAL_LIVE_CLIENT_ID = Deno.env.get("PAYPAL_LIVE_CLIENT_ID") ?? "";
const PAYPAL_LIVE_CLIENT_SECRET = Deno.env.get("PAYPAL_LIVE_CLIENT_SECRET") ?? "";
const PAYPAL_LIVE_WEBHOOK_ID = Deno.env.get("PAYPAL_LIVE_WEBHOOK_ID") ?? "";
const PAYPAL_MANUAL_RECEIVER_EMAIL =
  (Deno.env.get("PAYPAL_MANUAL_RECEIVER_EMAIL") ?? "jhayyan009@gmail.com").trim().toLowerCase();
const SOCIABUZZ_CHECKOUT_URL =
  (Deno.env.get("SOCIABUZZ_CHECKOUT_URL") ?? "https://sociabuzz.com/heraclausid/tribe").trim();

function isValidEmailAddress(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

type PayPalMode = "sandbox" | "live";
type PayPalConfig = {
  mode: PayPalMode;
  clientId: string;
  clientSecret: string;
  webhookId: string;
  apiBase: string;
};

function getPayPalConfig(mode: string): PayPalConfig | null {
  if (mode === "sandbox" && PAYPAL_SANDBOX_CLIENT_ID && PAYPAL_SANDBOX_CLIENT_SECRET && PAYPAL_SANDBOX_WEBHOOK_ID) {
    return {
      mode: "sandbox",
      clientId: PAYPAL_SANDBOX_CLIENT_ID,
      clientSecret: PAYPAL_SANDBOX_CLIENT_SECRET,
      webhookId: PAYPAL_SANDBOX_WEBHOOK_ID,
      apiBase: "https://api-m.sandbox.paypal.com",
    };
  }
  if (mode === "live" && PAYPAL_LIVE_CLIENT_ID && PAYPAL_LIVE_CLIENT_SECRET && PAYPAL_LIVE_WEBHOOK_ID) {
    return {
      mode: "live",
      clientId: PAYPAL_LIVE_CLIENT_ID,
      clientSecret: PAYPAL_LIVE_CLIENT_SECRET,
      webhookId: PAYPAL_LIVE_WEBHOOK_ID,
      apiBase: "https://api-m.paypal.com",
    };
  }
  return null;
}

function getActivePayPalConfig(): PayPalConfig | null {
  return getPayPalConfig(PAYPAL_ACTIVE_MODE);
}

// 12% PayPal fee rate derived from $0.48 deducted on a $4.00 payment.
// Gross-up formula ensures seller nets the full base USD price after fee deduction.
const PAYPAL_FEE_RATE = 0.12;
function calculatePaypalFeeUsd(netUsd: number): { base: number; fee: number; total: number } {
  const base = Math.max(0, Number(netUsd || 0));
  if (base <= 0) return { base: 0, fee: 0, total: 0 };
  const total = Math.ceil(((base / (1 - PAYPAL_FEE_RATE)) - 1e-9) * 100) / 100;
  const fee = Number((total - base).toFixed(2));
  return { base: Number(base.toFixed(2)), fee, total };
}

function isValidSociaBuzzCheckoutUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" &&
      (url.hostname === "sociabuzz.com" || url.hostname.endsWith(".sociabuzz.com"));
  } catch {
    return false;
  }
}

async function getPayPalAccessToken(config: PayPalConfig): Promise<string> {
  const credentials = btoa(`${config.clientId}:${config.clientSecret}`);
  const response = await fetch(`${config.apiBase}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${credentials}`,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(12000),
  });
  const raw = await response.text();
  let result: Record<string, unknown> = {};
  try { result = raw ? JSON.parse(raw) as Record<string, unknown> : {}; } catch { result = {}; }
  if (!response.ok || typeof result.access_token !== "string") {
    throw new Error(`PayPal authentication failed (HTTP ${response.status}). Check the active PayPal ${config.mode} app credentials.`);
  }
  return result.access_token;
}

function getActiveFintarMode(): "sandbox" | "live" | "invalid" {
  if (FINTAR_ACTIVE_MODE === "sandbox" || FINTAR_ACTIVE_MODE === "live") return FINTAR_ACTIVE_MODE;
  return "invalid";
}

function getActiveFintarSecretKey(): string {
  const mode = getActiveFintarMode();
  if (mode === "sandbox") return FINTAR_SANDBOX_SECRET_KEY;
  if (mode === "live") return FINTAR_LIVE_SECRET_KEY;
  return "";
}

function getFintarSecretKeyForMode(mode: "sandbox" | "live"): string {
  return mode === "live" ? FINTAR_LIVE_SECRET_KEY : FINTAR_SANDBOX_SECRET_KEY;
}

function isActiveFintarConfigured(): boolean {
  const mode = getActiveFintarMode();
  const key = getActiveFintarSecretKey();
  const activeWebhookSecret = mode === "live"
    ? FINTAR_LIVE_WEBHOOK_SECRET
    : mode === "sandbox"
      ? FINTAR_SANDBOX_WEBHOOK_SECRET
      : "";
  const otherWebhookSecret = mode === "live"
    ? FINTAR_SANDBOX_WEBHOOK_SECRET
    : FINTAR_LIVE_WEBHOOK_SECRET;
  const keyIsValid = mode === "live"
    ? key.startsWith("ft_live_")
    : mode === "sandbox" && key.startsWith("ft_test_");

  // Do not expose the provider in checkout until its matching webhook is ready.
  // Sandbox and Live signing secrets must remain separate.
  return keyIsValid && !!activeWebhookSecret &&
    (!otherWebhookSecret || activeWebhookSecret !== otherWebhookSecret);
}

function getJakartaDateOffset(days = 1): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const base = new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day) + days));
  return `${base.getUTCFullYear()}-${String(base.getUTCMonth() + 1).padStart(2, "0")}-${String(base.getUTCDate()).padStart(2, "0")}`;
}

const GOOGLE_WEB_CLIENT_ID =
  Deno.env.get("GOOGLE_WEB_CLIENT_ID") ??
  "577180714230-0bmcac66dmibo3de7ddkjnrr9il0gt0u.apps.googleusercontent.com";

const ADMIN_PASSWORD = Deno.env.get("ADMIN_PASSWORD") ?? "";
const HERA_LICENSE_RSA_PRIVATE_PKCS8_B64 =
  Deno.env.get("HERA_LICENSE_RSA_PRIVATE_PKCS8_B64") ?? "";
const ADMIN_SUITE_BUILD_CALLBACK_SECRET = Deno.env.get("ADMIN_SUITE_BUILD_CALLBACK_SECRET") ?? "";
const ADMIN_SUITE_GITHUB_TOKEN = Deno.env.get("ADMIN_SUITE_GITHUB_TOKEN") ?? "";
const ADMIN_SUITE_GITHUB_REPOSITORY = Deno.env.get("ADMIN_SUITE_GITHUB_REPOSITORY") ?? "";
const ADMIN_SUITE_ARTIFACTS_REPOSITORY = Deno.env.get("ADMIN_SUITE_ARTIFACTS_REPOSITORY") ?? "kocakgamingrandombanget/admin-suite-personal-builds";
const ADMIN_SUITE_GITHUB_WORKFLOW = Deno.env.get("ADMIN_SUITE_GITHUB_WORKFLOW") ?? "build-admin-suite-personal.yml";
const ADMIN_SUITE_GITHUB_REF = Deno.env.get("ADMIN_SUITE_GITHUB_REF") ?? "main";
const ADMIN_SUITE_BUILD_STORAGE_BUCKET = "admin-suite-personal-builds";
const ADMIN_SUITE_COMPATIBILITY_OPTIONS = [
  { minecraftVersion: "1.26.70", label: "Minecraft Bedrock 1.26.70" },
  { minecraftVersion: "1.26.60", label: "Minecraft Bedrock 1.26.60" },
  { minecraftVersion: "1.26.50", label: "Minecraft Bedrock 1.26.50" },
];

const DISCORD_WEBHOOK = Deno.env.get("DISCORD_WEBHOOK") ?? "";
const DISCORD_WEBHOOK_UPDATE = Deno.env.get("DISCORD_WEBHOOK_UPDATE") ?? "";
const DISCORD_WEBHOOK_CHAT = Deno.env.get("DISCORD_WEBHOOK_CHAT") ?? "";
const DISCORD_TESTIMONY_WEBHOOK = Deno.env.get("DISCORD_TESTIMONY_WEBHOOK") ?? "";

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

async function signAdminSuiteDownload(buildId: string, platform: "BDS" | "REALMS", expires: number): Promise<string> {
  if (!ADMIN_SUITE_BUILD_CALLBACK_SECRET) throw new Error("Download signing is not configured.");
  const message = `${buildId}|${platform}|${expires}`;
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(ADMIN_SUITE_BUILD_CALLBACK_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
  return bytesToBase64Url(signature);
}

async function createAdminSuiteDownloadLinks(baseUrl: string, buildId: string, hasBds: boolean, hasRealms: boolean): Promise<Record<string, string>> {
  const expires = Math.floor(Date.now() / 1000) + 900;
  const links: Record<string, string> = {};
  for (const [platform, enabled] of [["BDS", hasBds], ["REALMS", hasRealms]] as const) {
    if (!enabled) continue;
    const sig = await signAdminSuiteDownload(buildId, platform, expires);
    const link = new URL(baseUrl);
    link.searchParams.set("action", "download_admin_suite_personal_build");
    link.searchParams.set("buildId", buildId);
    link.searchParams.set("platform", platform);
    link.searchParams.set("expires", String(expires));
    link.searchParams.set("sig", sig);
    links[platform.toLowerCase()] = link.toString();
  }
  return links;
}

function constantTimeSecretEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
}

async function dispatchAdminSuitePersonalBuild(buildId: string, sourceRef: string): Promise<void> {
  if (!ADMIN_SUITE_GITHUB_TOKEN || !ADMIN_SUITE_GITHUB_REPOSITORY || !ADMIN_SUITE_BUILD_CALLBACK_SECRET) {
    throw new Error("Personal build service belum dikonfigurasi. Hubungi administrator Heradigital.");
  }
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(ADMIN_SUITE_GITHUB_REPOSITORY)) {
    throw new Error("Konfigurasi repository build GitHub tidak valid.");
  }
  const endpoint = `https://api.github.com/repos/${ADMIN_SUITE_GITHUB_REPOSITORY}/actions/workflows/${encodeURIComponent(ADMIN_SUITE_GITHUB_WORKFLOW)}/dispatches`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": `Bearer ${ADMIN_SUITE_GITHUB_TOKEN}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      "User-Agent": "Heradigital-AdminSuite-PersonalBuilder",
    },
    body: JSON.stringify({ ref: ADMIN_SUITE_GITHUB_REF, inputs: { build_id: buildId, source_ref: sourceRef } }),
  });
  if (response.status !== 204) {
    const detail = (await response.text()).slice(0, 400);
    throw new Error(`GitHub Actions tidak dapat dimulai (${response.status}). ${detail}`);
  }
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
async function getAddonHistory(addonId?: string, includeSuiteDownloads = false) {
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
    const rawRealms = String(r.download_realms_url || legacyLinks.realms || "");
    const rawBds = String(r.download_bds_url || legacyLinks.bds || "");
    const hideLegacySuiteDownloads = addonIdValue === "heraclaus-suite" && !includeSuiteDownloads;
    const realms = hideLegacySuiteDownloads ? "" : rawRealms;
    const bds = hideLegacySuiteDownloads ? "" : rawBds;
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
      sourceRef: String(r.source_ref ?? ""),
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

function isPublicServerHost(rawHost: string): boolean {
  const host = String(rawHost || "").trim().toLowerCase();
  if (!host || host.length > 253 || /[\s/:?#@]/.test(host) || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return false;
  const octets = host.split(".");
  if (octets.length === 4 && octets.every((x) => /^\d{1,3}$/.test(x) && Number(x) <= 255)) {
    const [a, b] = octets.map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return false;
    return true;
  }
  return /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(host);
}

async function refreshBedrockServerStatus(server: Record<string, unknown>) {
  const id = String(server.id ?? "");
  const lastChecked = server.status_checked_at ? new Date(String(server.status_checked_at)).getTime() : 0;
  const age = Date.now() - lastChecked;
  if (lastChecked && age >= 0 && age < 5 * 60 * 1000) return server;

  const host = String(server.ip ?? "").trim().toLowerCase();
  const rawPort = String(server.port ?? "").trim();
  const port = rawPort ? Number(rawPort) : 19132;
  let statusCode = "ERROR";
  let playersOnline: number | null = null;
  let playersMax: number | null = null;
  let version = "";
  let motd = "";
  let statusError = "";

  if (!isPublicServerHost(host) || !Number.isInteger(port) || port < 1 || port > 65535) {
    statusError = "Invalid public Bedrock address or port";
  } else {
    try {
      const address = `${host}:${port}`;
      const endpoint = `https://api.mcsrvstat.us/bedrock/3/${encodeURIComponent(address)}`;
      const response = await fetch(endpoint, {
        headers: {
          "Accept": "application/json",
          "User-Agent": "HeraclausStudio/1.0 (+https://heradigital.my.id; Bedrock server directory)",
        },
        signal: AbortSignal.timeout(7000),
      });
      if (!response.ok) {
        statusError = `Status provider returned HTTP ${response.status}`;
      } else {
        const result = await response.json();
        if (typeof result?.online === "boolean") {
          statusCode = result.online ? "ONLINE" : "OFFLINE";
          playersOnline = Number.isFinite(Number(result.players?.online)) ? Number(result.players.online) : null;
          playersMax = Number.isFinite(Number(result.players?.max)) ? Number(result.players.max) : null;
          version = String(result.version ?? result.software ?? "").slice(0, 80);
          const lines = Array.isArray(result.motd?.clean) ? result.motd.clean : [];
          motd = lines.map((line: unknown) => String(line)).join(" ").replace(/<[^>]*>/g, " ").slice(0, 240);
        } else {
          statusError = "Status provider returned an incomplete response";
        }
      }
    } catch (error) {
      statusError = error instanceof Error ? error.message.slice(0, 180) : "Status request failed";
    }
  }

  const checkedAt = new Date().toISOString();
  const update = {
    status_code: statusCode,
    status_players_online: playersOnline,
    status_players_max: playersMax,
    status_version: version,
    status_motd: motd,
    status_checked_at: checkedAt,
    status_error: statusError,
  };
  const { error: updateError } = await supabase.from("member_servers").update(update).eq("id", id);
  if (updateError) console.warn("Could not cache server status:", updateError.message);
  return { ...server, ...update };
}

async function getMemberServers(ownerEmail?: string) {
  let serverQuery = supabase.from("member_servers").select("*");
  if (ownerEmail) serverQuery = serverQuery.eq("owner_email", ownerEmail.toLowerCase());
  const { data, error } = await serverQuery
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw new Error(`Could not load member servers: ${error.message}`);
  const rows = data ?? [];
  const refreshed: Record<string, unknown>[] = [];
  for (let i = 0; i < rows.length; i += 10) {
    const batch = rows.slice(i, i + 10);
    refreshed.push(...await Promise.all(batch.map((row) => refreshBedrockServerStatus(row as Record<string, unknown>))));
  }
  return refreshed.map((s) => ({
    id: s.id,
    ownerEmail: s.owner_email,
    ownerGamertag: s.owner_gamertag,
    name: s.name,
    desc: s.description ?? "",
    ip: s.ip ?? "",
    port: String(s.port ?? "").trim() || "19132",
    isPortPublic: !!s.is_port_public,
    linkType: s.link_type ?? "",
    link: s.link ?? "",
    date: s.created_at,
    status: String(s.status_code || "PENDING"),
    playersOnline: s.status_players_online ?? null,
    playersMax: s.status_players_max ?? null,
    version: s.status_version ?? "",
    motd: s.status_motd ?? "",
    statusCheckedAt: s.status_checked_at ?? null,
    statusError: s.status_error ?? "",
  }));
}

async function getPublicMemberServers() {
  const servers = await getMemberServers();
  return servers.map((s) => ({
    id: s.id,
    ownerGamertag: s.ownerGamertag,
    name: s.name,
    desc: s.desc,
    ip: s.ip,
    port: s.isPortPublic ? (s.port || "19132") : "",
    isPortPublic: s.isPortPublic,
    linkType: s.linkType,
    link: s.link,
    date: s.date,
    status: s.status,
    playersOnline: s.playersOnline,
    playersMax: s.playersMax,
    version: s.version,
    motd: s.motd,
    statusCheckedAt: s.statusCheckedAt,
    statusError: s.statusError,
  }));
}

async function getFreeVersion() {
  return await getSetting("free_version", { version: "", link: "", special: "" });
}

// =============================================================================
// External Integrations: Resend Email & Discord Webhook
// =============================================================================
type TransactionalEmailPurpose = "account_activation" | "payment_approval";
const ALLOWED_EMAIL_PURPOSES = new Set<TransactionalEmailPurpose>([
  "account_activation",
  "payment_approval",
]);

async function sendEmail(
  to: string | string[],
  subject: string,
  text: string,
  html: string | null,
  purpose: TransactionalEmailPurpose,
) {
  // Deliberate allowlist: only account activation and payment approval may send email.
  if (!ALLOWED_EMAIL_PURPOSES.has(purpose)) {
    console.warn("Blocked non-transactional email attempt:", purpose);
    return false;
  }
  if (!RESEND_API_KEY) {
    console.warn("RESEND_API_KEY not set; skipping transactional email send.");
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
  return await sendEmail(emailTarget, "Heraclaus Admin Suite Pro | Account Activated", plainBody, htmlBody, "account_activation");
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

function normalizeCountryCode(raw: unknown): string {
  const code = String(raw ?? "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) && !["XX", "A1", "A2", "T1", "ZZ"].includes(code) ? code : "";
}

function safeSecretEquals(left: string, right: string): boolean {
  if (!left || !right || left.length !== right.length) return false;
  let mismatch = 0;
  for (let i = 0; i < left.length; i++) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return mismatch === 0;
}

function isPublicIpAddress(ip: string): boolean {
  const clean = ip.trim().replace(/^\[|\]$/g, "");
  if (!clean) return false;
  // Reject loopback, private, and link-local IPv4 ranges
  if (
    /^127\./.test(clean) ||
    /^10\./.test(clean) ||
    /^192\.168\./.test(clean) ||
    /^169\.254\./.test(clean) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(clean) ||
    clean === "0.0.0.0" ||
    clean === "::1" ||
    /^f[cd][0-9a-f]{2}:/i.test(clean) ||
    /^fe80:/i.test(clean)
  ) {
    return false;
  }
  return /^[0-9.]{7,15}$/.test(clean) || /^[0-9a-f:]{3,45}$/i.test(clean);
}

function extractClientIp(req: Request): string {
  const candidates = [
    req.headers.get("cf-connecting-ip"),
    req.headers.get("x-real-ip"),
    ...(req.headers.get("x-forwarded-for")?.split(",") ?? []),
  ];
  for (const raw of candidates) {
    const ip = String(raw ?? "").trim();
    if (isPublicIpAddress(ip)) return ip;
  }
  return "";
}

async function lookupCountryByIp(ip: string): Promise<string> {
  if (!isPublicIpAddress(ip)) return "";

  // Primary lookup: ipwho.is (HTTPS, no API key required)
  try {
    const resp = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}?fields=success,country_code`, {
      signal: AbortSignal.timeout(2500),
      headers: { Accept: "application/json" },
    });
    if (resp.ok) {
      const json = await resp.json() as { success?: boolean; country_code?: string };
      if (json && json.success !== false) {
        const code = normalizeCountryCode(json.country_code);
        if (code) return code;
      }
    }
  } catch (err) {
    console.warn("Primary IP geolocation (ipwho.is) failed:", err);
  }

  // Fallback lookup: ipapi.co (HTTPS, no API key required)
  try {
    const resp = await fetch(`https://ipapi.co/${encodeURIComponent(ip)}/country/`, {
      signal: AbortSignal.timeout(2500),
      headers: { Accept: "text/plain" },
    });
    if (resp.ok) {
      const text = await resp.text();
      const code = normalizeCountryCode(text);
      if (code) return code;
    }
  } catch (err) {
    console.warn("Fallback IP geolocation (ipapi.co) failed:", err);
  }

  return "";
}

async function detectCountryCode(req: Request, ip: string): Promise<{ code: string; source: string }> {
  // 1. Primary: real server-side IP geolocation lookup (raw IP is never stored)
  const ipCountry = await lookupCountryByIp(ip);
  if (ipCountry) return { code: ipCountry, source: "ip-lookup" };

  // 2. Fallback: edge country headers only if IP lookup failed/timed out
  const requestWithCf = req as Request & { cf?: { country?: string } };
  const headerCountry = normalizeCountryCode(
    requestWithCf.cf?.country ||
    req.headers.get("cf-ipcountry") ||
    req.headers.get("x-vercel-ip-country") ||
    req.headers.get("fly-client-country") ||
    req.headers.get("x-country-code")
  );
  if (headerCountry) return { code: headerCountry, source: "edge-header" };

  return { code: "ZZ", source: "unknown" };
}


async function evaluateVoucher(
  rawCode: string,
  subtotalIdr: number,
  subtotalUsd = 0,
  checkoutCurrency = "IDR",
  language = "id",
  cartItems: Array<{ addonId: string; priceIdr: number; priceUsd: number }> = [],
) {
  const code = String(rawCode || "").trim().toUpperCase();
  const currency = String(checkoutCurrency || "IDR").toUpperCase() === "USD" ? "USD" : "IDR";
  const isEn = String(language || "id").toLowerCase() === "en";
  if (!code) return { valid: false, message: isEn ? "Enter a voucher code." : "Masukkan kode voucher." };

  const { data: v, error: voucherError } = await supabase
    .from("vouchers")
    .select("*")
    .eq("code", code)
    .maybeSingle();
  if (voucherError) throw new Error(`Voucher lookup failed: ${voucherError.message}`);

  if (!v || !v.is_active) {
    return { valid: false, message: isEn ? "Voucher code was not found or is inactive." : "Kode voucher tidak ditemukan atau sudah tidak aktif." };
  }
  if (v.expires_at && new Date(v.expires_at).getTime() <= Date.now()) {
    return { valid: false, message: isEn ? "This voucher has expired." : "Kode voucher sudah kedaluwarsa." };
  }
  if (Number(v.max_uses) > 0 && Number(v.used_count) >= Number(v.max_uses)) {
    return { valid: false, message: isEn ? "This voucher has reached its usage limit." : "Kuota penggunaan voucher sudah habis." };
  }

  // Legacy columns remain supported for older voucher records.
  const legacyCurrency = String(v.currency || "IDR").toUpperCase() === "USD" ? "USD" : "IDR";
  const rawIdrValue = v.discount_value_idr;
  const rawUsdValue = v.discount_value_usd;
  const idrValue = rawIdrValue === null || rawIdrValue === undefined
    ? (legacyCurrency === "IDR" ? Number(v.discount_value ?? 0) : 0)
    : Math.max(0, Number(rawIdrValue));
  const usdValue = rawUsdValue === null || rawUsdValue === undefined
    ? (legacyCurrency === "USD" ? Number(v.discount_value ?? 0) : 0)
    : Math.max(0, Number(rawUsdValue));
  const legacyMinimum = Number(v.min_purchase_value ?? 0);
  const minIdr = Number(v.min_purchase_idr ?? 0) > 0
    ? Number(v.min_purchase_idr)
    : (legacyCurrency === "IDR" ? legacyMinimum : 0);
  const minUsd = Number(v.min_purchase_usd ?? 0) > 0
    ? Number(v.min_purchase_usd)
    : (legacyCurrency === "USD" ? legacyMinimum : 0);

  const normalizedItems = cartItems.map((item) => ({
    addonId: String(item.addonId ?? ""),
    priceIdr: Number.isFinite(Number(item.priceIdr)) ? Math.max(0, Number(item.priceIdr)) : 0,
    priceUsd: Number.isFinite(Number(item.priceUsd)) ? Math.max(0, Number(item.priceUsd)) : 0,
  }));
  const scopeType = String(v.scope_type || "ALL").toUpperCase() === "SPECIFIC" ? "SPECIFIC" : "ALL";
  const allowedAddonIds = Array.isArray(v.addon_ids)
    ? Array.from(new Set(v.addon_ids.map((id: unknown) => String(id))) )
    : [];

  if (scopeType === "SPECIFIC" && !normalizedItems.length) {
    return { valid: false, message: isEn ? "Product details are required for this voucher." : "Data produk diperlukan untuk voucher ini." };
  }

  const eligibleItems = scopeType === "SPECIFIC"
    ? normalizedItems.filter((item) => allowedAddonIds.includes(item.addonId))
    : normalizedItems;

  if (scopeType === "SPECIFIC" && (!allowedAddonIds.length || !eligibleItems.length)) {
    return { valid: false, message: isEn ? "This voucher is not valid for the selected addon(s)." : "Voucher ini tidak berlaku untuk addon yang dipilih." };
  }

  const subtotalFor = (key: "priceIdr" | "priceUsd", fallback: number) =>
    normalizedItems.length
      ? eligibleItems.reduce((sum, item) => sum + item[key], 0)
      : Math.max(0, Number(fallback || 0));

  const eligibleSubtotalIdr = subtotalFor("priceIdr", subtotalIdr);
  const eligibleSubtotalUsd = Number(subtotalFor("priceUsd", subtotalUsd).toFixed(2));
  const selectedValue = currency === "USD" ? usdValue : idrValue;
  const selectedMinimum = currency === "USD" ? minUsd : minIdr;
  const selectedSubtotal = currency === "USD" ? eligibleSubtotalUsd : eligibleSubtotalIdr;

  if (!Number.isFinite(selectedValue) || selectedValue <= 0) {
    return {
      valid: false,
      message: isEn
        ? `This voucher is not configured for ${currency} checkout.`
        : `Voucher ini belum diatur untuk checkout ${currency}.`,
    };
  }
  if (selectedSubtotal < selectedMinimum) {
    const minLabel = currency === "USD"
      ? `$${selectedMinimum.toFixed(2)}`
      : `Rp ${Math.round(selectedMinimum).toLocaleString("id-ID")}`;
    return {
      valid: false,
      message: isEn
        ? `Minimum eligible purchase is ${minLabel} for this voucher.`
        : `Minimal belanja addon yang memenuhi syarat adalah ${minLabel} untuk voucher ini.`,
    };
  }

  const discountFor = (
    subtotal: number,
    rawValue: number,
    minimum: number,
    curr: "IDR" | "USD",
  ) => {
    if (!Number.isFinite(rawValue) || rawValue <= 0 || subtotal < minimum) return 0;
    const computed = v.discount_type === "PERCENT" ? (subtotal * rawValue) / 100 : rawValue;
    return curr === "USD"
      ? Number(Math.min(subtotal, Math.max(0, computed)).toFixed(2))
      : Math.min(subtotal, Math.max(0, Math.round(computed)));
  };

  const discountIdr = discountFor(eligibleSubtotalIdr, idrValue, minIdr, "IDR");
  const discountUsd = discountFor(eligibleSubtotalUsd, usdValue, minUsd, "USD");
  const selectedDiscount = currency === "USD" ? discountUsd : discountIdr;
  if (selectedSubtotal <= 0 || selectedDiscount <= 0) {
    return {
      valid: false,
      message: isEn
        ? "This voucher does not produce a discount for the eligible addons in the selected currency."
        : "Voucher ini tidak menghasilkan potongan untuk addon yang memenuhi syarat dalam mata uang yang dipilih.",
    };
  }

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
    eligible_subtotal_idr: eligibleSubtotalIdr,
    eligible_subtotal_usd: eligibleSubtotalUsd,
    final_total_idr: Math.max(0, eligibleSubtotalIdr - discountIdr),
    final_total_usd: Number(Math.max(0, eligibleSubtotalUsd - discountUsd).toFixed(2)),
    selected_discount: selectedDiscount,
    scope_type: scopeType,
    addon_ids: scopeType === "SPECIFIC" ? allowedAddonIds : [],
    eligible_addon_ids: eligibleItems.map((item) => item.addonId),
  };
}

type AddonOrderItem = {
  addon_id: string;
  title: string;
  price_idr: number;
  original_price_idr: number;
  price_usd: number;
  original_price_usd: number;
  sale_discount_idr: number;
  sale_discount_usd: number;
  voucher_discount_idr: number;
  voucher_discount_usd: number;
  final_price_idr: number;
  final_price_usd: number;
  voucher_eligible: boolean;
  is_suite_legacy: boolean;
};

/**
 * Allocates the selected-currency voucher reduction to eligible order lines.
 * IDR uses whole Rupiah units; USD uses cents. Any rounding remainder is
 * distributed by the largest fractional remainder so line totals equal the
 * order-level voucher discount exactly.
 */
function allocateVoucherDiscountToItems(
  items: AddonOrderItem[],
  eligibleAddonIds: string[],
  discountAmount: number,
  currency: "IDR" | "USD",
): AddonOrderItem[] {
  const factor = currency === "USD" ? 100 : 1;
  const priceField = currency === "USD" ? "price_usd" : "price_idr";
  const eligible = new Set(eligibleAddonIds.map(String));
  const prices = items.map((item) => Math.max(0, Math.round(Number(item[priceField] ?? 0) * factor)));
  const eligibleIndexes = items.map((item, index) => eligible.has(String(item.addon_id)) ? index : -1).filter((index) => index >= 0);
  const eligibleTotal = eligibleIndexes.reduce((sum, index) => sum + prices[index], 0);
  const requested = Math.max(0, Math.min(eligibleTotal, Math.round(Number(discountAmount || 0) * factor)));
  const shares = items.map(() => 0);

  if (requested > 0 && eligibleTotal > 0) {
    const remainders: Array<{ index: number; fraction: number }> = [];
    let allocated = 0;
    for (const index of eligibleIndexes) {
      const exact = requested * prices[index] / eligibleTotal;
      const base = Math.min(prices[index], Math.floor(exact));
      shares[index] = base;
      allocated += base;
      remainders.push({ index, fraction: exact - Math.floor(exact) });
    }
    let remaining = requested - allocated;
    remainders.sort((a, b) => b.fraction - a.fraction || a.index - b.index);
    for (const entry of remainders) {
      if (remaining <= 0) break;
      if (shares[entry.index] < prices[entry.index]) {
        shares[entry.index] += 1;
        remaining -= 1;
      }
    }
  }

  return items.map((item, index) => {
    const share = shares[index] / factor;
    const originalIdr = Number(item.original_price_idr ?? item.price_idr ?? 0);
    const originalUsd = Number(item.original_price_usd ?? item.price_usd ?? 0);
    const saleIdr = Number(item.price_idr ?? 0);
    const saleUsd = Number(item.price_usd ?? 0);
    const voucherIdr = currency === "IDR" ? share : 0;
    const voucherUsd = currency === "USD" ? share : 0;
    const next = {
      ...item,
      sale_discount_idr: Math.max(0, originalIdr - saleIdr),
      sale_discount_usd: Number(Math.max(0, originalUsd - saleUsd).toFixed(2)),
      voucher_discount_idr: voucherIdr,
      voucher_discount_usd: Number(voucherUsd.toFixed(2)),
      final_price_idr: Math.max(0, saleIdr - voucherIdr),
      final_price_usd: Number(Math.max(0, saleUsd - voucherUsd).toFixed(2)),
      voucher_eligible: eligible.has(String(item.addon_id)),
    } as AddonOrderItem;
    return next;
  });
}

async function getActiveVouchers() {
  const now = Date.now();
  const { data, error } = await supabase
    .from("vouchers")
    .select("code, description_en, description_id, discount_type, discount_value, currency, discount_value_idr, discount_value_usd, min_purchase_idr, min_purchase_usd, max_uses, used_count, expires_at, created_at, scope_type, addon_ids")
    .eq("is_active", true)
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) throw new Error(error.message);
  const active = (data ?? []).filter((v) => {
    const notExpired = !v.expires_at || new Date(v.expires_at).getTime() > now;
    const hasQuota = Number(v.max_uses || 0) <= 0 || Number(v.used_count || 0) < Number(v.max_uses);
    return notExpired && hasQuota;
  });
  const scopedIds = Array.from(new Set(active.filter((v) => String(v.scope_type || "ALL").toUpperCase() === "SPECIFIC")
    .flatMap((v) => Array.isArray(v.addon_ids) ? v.addon_ids.map((id: unknown) => String(id)) : [])));
  let addonMap = new Map<string, Record<string, unknown>>();
  if (scopedIds.length) {
    const { data: addons } = await supabase.from("addons").select("id, title, title_en, title_id").in("id", scopedIds);
    addonMap = new Map((addons ?? []).map((addon) => [String(addon.id), addon as Record<string, unknown>]));
  }
  return active.map((voucher) => ({
    ...voucher,
    scope_addons: String(voucher.scope_type || "ALL").toUpperCase() === "SPECIFIC"
      ? (Array.isArray(voucher.addon_ids) ? voucher.addon_ids.map((id: unknown) => addonMap.get(String(id))).filter(Boolean) : [])
      : [],
  }));
}

async function getActiveAddons() {
  // This is the single catalog source for both product cards and global metrics.
  // Each product's public counter = its claim/purchase counter + all release downloads.
  const { data: addons, error: addonsError } = await supabase
    .from("addons")
    .select("*")
    .or("is_active.eq.true,id.eq.heraclaus-suite")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false });

  if (addonsError) {
    console.error("getActiveAddons error:", addonsError);
    throw new Error(`Could not load addon catalog: ${addonsError.message}`);
  }

  const rows = addons ?? [];
  if (!rows.length) return [];

  const addonIds = rows.map((addon) => String(addon.id));
  const { data: releaseTotalsRows, error: releasesError } = await supabase.rpc(
    "get_addon_release_download_totals",
    { p_addon_ids: addonIds },
  );

  if (releasesError) {
    // Aggregate inside Postgres so large release histories cannot be truncated
    // by the REST API's row limit and desynchronize cards from global statistics.
    throw new Error(`Could not load addon release download totals: ${releasesError.message}`);
  }

  const releaseTotals = new Map<string, number>(
    (releaseTotalsRows ?? []).map((row: Record<string, unknown>) => [
      String(row.addon_id ?? ""),
      Math.max(0, Number(row.total_downloads ?? 0)),
    ]),
  );

  return rows.map((addon) => {
    const isSuite = String(addon.id) === "heraclaus-suite" || addon.is_suite_legacy === true;
    const safeAddon = isSuite ? {
      ...addon,
      download_url: "",
      download_realms_url: "",
      download_bds_url: "",
    } : addon;
    return {
      ...safeAddon,
      downloads_count:
        Math.max(0, Number(addon.downloads_count ?? 0)) + (releaseTotals.get(String(addon.id)) ?? 0),
    };
  });
}

async function getMemberStats(): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.rpc("get_member_stats");
  if (error) throw new Error(`Member statistics unavailable: ${error.message}`);
  return data && typeof data === "object" ? data as Record<string, unknown> : {};
}

async function getVisitorStats() {
  const [aggregateResult, memberStats, addons] = await Promise.all([
    supabase.rpc("get_visitor_stats"),
    getMemberStats(),
    getActiveAddons(),
  ]);

  if (aggregateResult.error) {
    throw new Error(`Visitor analytics unavailable: ${aggregateResult.error.message}`);
  }

  const stats = (aggregateResult.data && typeof aggregateResult.data === "object")
    ? aggregateResult.data as Record<string, unknown>
    : {};

  // The global download metric is the sum of the exact same per-product counters
  // shown in the catalog, plus the existing external baseline.
  const catalogDownloads = addons.reduce(
    (sum, addon) => sum + Math.max(0, Number(addon.downloads_count ?? 0)),
    0,
  );

  return {
    totalVisits: Number(stats.totalVisits ?? 0),
    uniqueVisitors: Number(stats.uniqueVisitors ?? 0),
    todayVisits: Number(stats.todayVisits ?? 0),
    totalMembers: Number(memberStats.activeUsers ?? 0),
    duplicateMemberEmailGroups: Number(memberStats.duplicateEmailGroups ?? 0),
    totalDownloads: 140000 + catalogDownloads,
    totalAddons: addons.length,
    countries: Array.isArray(stats.countries) ? stats.countries : [],
    unknownCountryVisits: Number(stats.unknownCountryVisits ?? 0),
    dailyVisits: Array.isArray(stats.dailyVisits) ? stats.dailyVisits : [],
    countryCoverage: String(stats.countryCoverage ?? "edge-geolocation"),
  };
}

async function syncMemberLibrary(member: Record<string, unknown>) {
  const memberId = Number(member.id);
  const tier = String(member.account_tier || "FREE").toUpperCase();
  const isApproved = String(member.status || "") === "APPROVED";
  const hasLicense = String(member.addon_license ?? "").trim().length > 0;
  const isLegacySuite = isApproved && (tier === "SUITE" || hasLicense);

  // Licensed users get real catalog rows in Library; never fabricate a response-only product.
  if (isLegacySuite) {
    const { data: suiteProduct, error: suiteProductError } = await supabase
      .from("addons")
      .select("id")
      .eq("id", "heraclaus-suite")
      .maybeSingle();
    if (suiteProductError) throw new Error(suiteProductError.message);
    const { data: suiteAddons, error: legacyAddonsError } = await supabase
      .from("addons")
      .select("id")
      .eq("is_suite_legacy", true);
    if (legacyAddonsError) throw new Error(legacyAddonsError.message);
    const idsToGrant = new Set((suiteAddons ?? []).map((item) => String(item.id)));
    if (suiteProduct) idsToGrant.add("heraclaus-suite");
    for (const suiteAddonId of idsToGrant) {
      await supabase
        .from("member_library")
        .upsert(
          {
            member_id: memberId,
            addon_id: suiteAddonId,
            source: "LEGACY_SUITE",
          },
          { onConflict: "member_id,addon_id", ignoreDuplicates: true },
        );
    }
  }

  const { data: rows, error: libraryError } = await supabase
    .from("member_library")
    .select("addon_id, source, claimed_at, order_id, addons(*)")
    .eq("member_id", memberId)
    .is("revoked_at", null)
    .order("claimed_at", { ascending: false });
  if (libraryError) throw new Error(`Could not load member Library: ${libraryError.message}`);

  const library = (rows ?? []).map((r: Record<string, unknown>) => ({
    addon_id: r.addon_id,
    source: r.source,
    claimed_at: r.claimed_at,
    order_id: r.order_id,
    addon: r.addons ?? null,
  }));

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
  const accountTier = String(member.account_tier || "FREE").toUpperCase();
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
    addonHistory: isSuiteMember ? history : [],
    googleLinked: !!link,
    googleEmail: link ? link.google_email : "",
    memberToken: sess.token,
    expiresAt: sess.expiresAt,
  };
}

// =============================================================================
// Fintar Webhook Verification (Sandbox + Live)
// =============================================================================
function bytesToLowerHex(bytes: Uint8Array): string {
  return Array.from(bytes).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeHexEquals(left: string, right: string): boolean {
  const a = left.trim().toLowerCase();
  const b = right.trim().toLowerCase();
  if (!a || !b || a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

async function verifyFintarWebhookSignature(
  rawBody: string,
  signatureHeader: string,
  secret: string,
): Promise<boolean> {
  if (!secret || !signatureHeader) return false;

  const parts = signatureHeader.split(",").map((part) => part.trim());
  const timestampPart = parts.find((part) => part.startsWith("t="));
  const timestamp = timestampPart ? timestampPart.slice(2) : "";
  if (!/^\d{9,12}$/.test(timestamp)) return false;

  const timestampSeconds = Number(timestamp);
  if (!Number.isFinite(timestampSeconds) || Math.abs(Date.now() / 1000 - timestampSeconds) > 300) {
    return false;
  }

  const signatures = parts
    .filter((part) => part.startsWith("v1="))
    .map((part) => part.slice(3))
    .filter((value) => /^[a-f0-9]{64}$/i.test(value));
  if (!signatures.length) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${timestamp}.${rawBody}`),
  );
  const expected = bytesToLowerHex(new Uint8Array(digest));
  return signatures.some((signature) => constantTimeHexEquals(signature, expected));
}

async function handleFintarWebhook(req: Request): Promise<Response> {
  try {
    if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
    if (!FINTAR_SANDBOX_WEBHOOK_SECRET && !FINTAR_LIVE_WEBHOOK_SECRET) {
      console.error("No Fintar webhook signing secret is configured.");
      return new Response("Webhook is not configured", { status: 503 });
    }
    if (
      FINTAR_SANDBOX_WEBHOOK_SECRET && FINTAR_LIVE_WEBHOOK_SECRET &&
      FINTAR_SANDBOX_WEBHOOK_SECRET === FINTAR_LIVE_WEBHOOK_SECRET
    ) {
      console.error("Fintar Sandbox and Live webhook secrets must be different.");
      return new Response("Webhook mode secrets are misconfigured", { status: 503 });
    }

    // Verify the exact raw payload against both mode-specific secrets before parsing it.
    // Fintar uses separate webhook endpoints/secrets for Sandbox and Live.
    const rawBody = await req.text();
    const signature = req.headers.get("Fintar-Signature-V1") ?? "";
    const [sandboxValid, liveValid] = await Promise.all([
      FINTAR_SANDBOX_WEBHOOK_SECRET
        ? verifyFintarWebhookSignature(rawBody, signature, FINTAR_SANDBOX_WEBHOOK_SECRET)
        : Promise.resolve(false),
      FINTAR_LIVE_WEBHOOK_SECRET
        ? verifyFintarWebhookSignature(rawBody, signature, FINTAR_LIVE_WEBHOOK_SECRET)
        : Promise.resolve(false),
    ]);
    if (!sandboxValid && !liveValid) return new Response("Invalid webhook signature", { status: 400 });

    let event: Record<string, unknown>;
    try {
      event = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return new Response("Invalid JSON body", { status: 400 });
    }

    if (typeof event.livemode !== "boolean") {
      return new Response("Missing or invalid livemode flag", { status: 400 });
    }
    const eventIsLive = event.livemode === true;
    if ((eventIsLive && !liveValid) || (!eventIsLive && !sandboxValid)) {
      return new Response("Webhook signature does not match payment mode", { status: 403 });
    }

    const headerEventId = req.headers.get("Fintar-Event-Id");
    if (headerEventId && headerEventId !== String(event.id ?? "")) {
      return new Response("Webhook event ID mismatch", { status: 400 });
    }

    const eventType = String(event.type ?? "");
    if (!new Set(["payment.paid", "payment.expired", "payment.failed"]).has(eventType)) {
      return new Response("Event ignored", { status: 200 });
    }

    const { data, error } = await supabase.rpc("process_fintar_webhook_event", {
      p_event: event,
    });
    if (error) throw new Error(`Could not process Fintar event: ${error.message}`);

    return new Response(JSON.stringify({ received: true, result: data ?? null }), {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  } catch (error) {
    console.error("Fintar webhook error:", error);
    return new Response("Webhook processing failed", { status: 500 });
  }
}

async function verifyPayPalWebhook(
  req: Request,
  event: Record<string, unknown>,
  config: PayPalConfig,
): Promise<boolean> {
  const accessToken = await getPayPalAccessToken(config);
  const verificationPayload = {
    auth_algo: req.headers.get("paypal-auth-algo") ?? "",
    cert_url: req.headers.get("paypal-cert-url") ?? "",
    transmission_id: req.headers.get("paypal-transmission-id") ?? "",
    transmission_sig: req.headers.get("paypal-transmission-sig") ?? "",
    transmission_time: req.headers.get("paypal-transmission-time") ?? "",
    webhook_id: config.webhookId,
    webhook_event: event,
  };
  if (Object.values(verificationPayload).some((value) => !value)) return false;

  const response = await fetch(`${config.apiBase}/v1/notifications/verify-webhook-signature`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(verificationPayload),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) return false;
  const result = await response.json();
  return String(result?.verification_status ?? "").toUpperCase() === "SUCCESS";
}

async function handlePayPalWebhook(req: Request): Promise<Response> {
  try {
    if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
    const rawBody = await req.text();
    let event: Record<string, unknown>;
    try { event = JSON.parse(rawBody) as Record<string, unknown>; }
    catch { return new Response("Invalid JSON body", { status: 400 }); }

    const configs = [getPayPalConfig("sandbox"), getPayPalConfig("live")].filter(Boolean) as PayPalConfig[];
    if (!configs.length) return new Response("PayPal webhook is not configured", { status: 503 });

    let verifiedConfig: PayPalConfig | null = null;
    for (const config of configs) {
      try {
        if (await verifyPayPalWebhook(req, event, config)) {
          verifiedConfig = config;
          break;
        }
      } catch (verifyError) {
        console.warn(`PayPal ${config.mode} webhook verification attempt failed:`, verifyError instanceof Error ? verifyError.message : "Unknown error");
      }
    }
    if (!verifiedConfig) return new Response("Invalid PayPal webhook signature", { status: 400 });

    const eventType = String(event.event_type ?? "");
    if (eventType !== "PAYMENT.CAPTURE.COMPLETED") {
      return new Response(JSON.stringify({ received: true, ignored: true, eventType }), {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    }

    const resource = (event.resource ?? {}) as Record<string, unknown>;
    if (String(resource.status ?? "").toUpperCase() !== "COMPLETED") {
      return new Response("PayPal capture event is not completed", { status: 400 });
    }
    const supplementary = (resource.supplementary_data ?? {}) as Record<string, unknown>;
    const relatedIds = (supplementary.related_ids ?? {}) as Record<string, unknown>;
    const paypalOrderId = String(relatedIds.order_id ?? "");
    const captureId = String(resource.id ?? "");
    const amount = (resource.amount ?? {}) as Record<string, unknown>;
    const paidAmount = Number(amount.value ?? NaN);
    const currency = String(amount.currency_code ?? "").toUpperCase();
    if (!paypalOrderId || !captureId || !Number.isFinite(paidAmount) || currency !== "USD") {
      return new Response("PayPal capture event is missing order, capture, or USD amount data", { status: 400 });
    }

    const { data, error } = await supabase.rpc("confirm_paypal_order_payment", {
      p_paypal_order_id: paypalOrderId,
      p_capture_id: captureId,
      p_amount: Number(paidAmount.toFixed(2)),
      p_currency: currency,
      p_mode: verifiedConfig.mode,
      p_event_id: String(event.id ?? ""),
      p_event: event,
    });
    if (error) throw new Error(`Could not process PayPal webhook: ${error.message}`);

    return new Response(JSON.stringify({ received: true, result: data ?? null }), {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  } catch (error) {
    console.error("PayPal webhook error:", error);
    return new Response("PayPal webhook processing failed", { status: 500 });
  }
}

// =============================================================================
// Main HTTP Router
// =============================================================================
serve(async (req: Request) => {
  // Provider webhooks are routed before normal JSON parsing / CORS handling.
  if (req.method === "POST" && req.headers.has("Fintar-Signature-V1")) {
    return await handleFintarWebhook(req);
  }
  if (req.method === "POST" && req.headers.has("paypal-transmission-id")) {
    return await handlePayPalWebhook(req);
  }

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

      if (action === "download_admin_suite_personal_build") {
        const buildId = String(url.searchParams.get("buildId") ?? "");
        const platform = String(url.searchParams.get("platform") ?? "").toUpperCase();
        const expires = Number(url.searchParams.get("expires"));
        const suppliedSignature = String(url.searchParams.get("sig") ?? "");
        if (!/^[0-9a-f-]{36}$/i.test(buildId) || !["BDS", "REALMS"].includes(platform) ||
            !Number.isSafeInteger(expires) || expires <= Math.floor(Date.now() / 1000) ||
            expires > Math.floor(Date.now() / 1000) + 960 || !/^[A-Za-z0-9_-]{40,60}$/.test(suppliedSignature)) {
          return new Response("Invalid or expired download link.", { status: 403 });
        }
        const expectedSignature = await signAdminSuiteDownload(buildId, platform as "BDS" | "REALMS", expires);
        if (!constantTimeSecretEqual(suppliedSignature, expectedSignature)) {
          return new Response("Invalid download signature.", { status: 403 });
        }
        if (!ADMIN_SUITE_GITHUB_TOKEN || !ADMIN_SUITE_ARTIFACTS_REPOSITORY) {
          return new Response("Private artifact storage is not configured.", { status: 503 });
        }
        const { data: job, error: jobError } = await supabase.from("admin_suite_personal_builds")
          .select("id, member_id, gamertag, status, github_bds_asset_id, github_realms_asset_id")
          .eq("id", buildId).maybeSingle();
        if (jobError) throw new Error(jobError.message);
        if (!job || job.status !== "READY") return new Response("Build artifact not found.", { status: 404 });
        const { data: member, error: memberError } = await supabase.from("members")
          .select("id, gamertag, account_tier, status").eq("id", job.member_id).maybeSingle();
        if (memberError) throw new Error(memberError.message);
        if (!member || member.status !== "APPROVED" ||
            String(member.account_tier || "FREE").toUpperCase() !== "SUITE" ||
            String(member.gamertag || "").trim().toLowerCase() !== String(job.gamertag || "").trim().toLowerCase()) {
          return new Response("Member access is no longer active.", { status: 403 });
        }
        const assetId = Number(platform === "BDS" ? job.github_bds_asset_id : job.github_realms_asset_id);
        if (!Number.isSafeInteger(assetId) || assetId <= 0) return new Response("Build asset is missing.", { status: 404 });
        const assetResponse = await fetch(`https://api.github.com/repos/${ADMIN_SUITE_ARTIFACTS_REPOSITORY}/releases/assets/${assetId}`, {
          headers: {
            "Authorization": `Bearer ${ADMIN_SUITE_GITHUB_TOKEN}`,
            "Accept": "application/octet-stream",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "Heradigital-AdminSuite-PrivateDownload",
          },
          signal: AbortSignal.timeout(20000),
        });
        if (assetResponse.status === 302) {
          const location = assetResponse.headers.get("location");
          if (!location) return new Response("GitHub did not provide a download location.", { status: 502 });
          return new Response(null, { status: 302, headers: {
            "Location": location,
            "Cache-Control": "private, no-store",
            "Referrer-Policy": "no-referrer",
          } });
        }
        if (!assetResponse.ok) {
          console.error("GitHub private asset download failed:", assetResponse.status, (await assetResponse.text()).slice(0, 300));
          return new Response("Private build download failed.", { status: 502 });
        }
        return new Response(assetResponse.body, { status: 200, headers: {
          "Content-Type": "application/zip",
          "Content-Disposition": `attachment; filename="Heraclaus_AdminSuite_${platform}_Personal.zip"`,
          "Cache-Control": "private, no-store",
          "Content-Length": assetResponse.headers.get("content-length") ?? "",
        } });
      }

      if (action === "get_checkout_config") {
        return jsonResponse({
          status: "success",
          fintar: { enabled: isActiveFintarConfigured(), currency: "IDR" },
          paypal: {
            enabled: isValidEmailAddress(PAYPAL_MANUAL_RECEIVER_EMAIL),
            currency: "USD",
            mode: "manual",
            receiverEmail: PAYPAL_MANUAL_RECEIVER_EMAIL,
          },
          sociabuzz: {
            enabled: isValidSociaBuzzCheckoutUrl(SOCIABUZZ_CHECKOUT_URL),
            currency: "USD",
            mode: "manual",
            checkoutUrl: SOCIABUZZ_CHECKOUT_URL,
          },
          checkoutRouting: { IDR: "fintar", USD: ["paypal", "sociabuzz"] },
        }, origin);
      }

      if (action === "get_free_version") {
        return jsonResponse({ status: "success", data: await getFreeVersion() }, origin);
      }
      if (action === "get_portfolio") {
        return jsonResponse({ status: "success", portfolio: await getPortfolio() }, origin);
      }
      if (action === "get_servers" || action === "get_public_servers") {
        return jsonResponse({ status: "success", servers: await getPublicMemberServers() }, origin);
      }
      if (action === "get_changelog") {
        const addonId = String(url.searchParams.get("addon_id") ?? "").trim();
        return jsonResponse({ status: "success", changelogs: await getAddonHistory(addonId || undefined) }, origin);
      }
      if (action === "get_docs") {
        return jsonResponse({ status: "success", docs: await getDocs() }, origin);
      }
      if (action === "get_stats") {
        const memberStats = await getMemberStats();
        const rows = Array.isArray(memberStats.members)
          ? memberStats.members as Array<Record<string, unknown>>
          : [];
        const members = rows.map((r) => {
          const raw = String(r.email ?? "");
          let masked = "-";
          if (raw.includes("@")) {
            const [u, d] = raw.split("@");
            masked = `${u.slice(0, 3)}***@${d}`;
          }
          return { gamertag: r.gamertag, email: masked };
        });
        return jsonResponse({
          status: "success",
          activeUsers: Number(memberStats.activeUsers ?? 0),
          duplicateEmailGroups: Number(memberStats.duplicateEmailGroups ?? 0),
          members,
        }, origin);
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

    // Private GitHub Actions callback channel. These actions never accept a member token.
    if (action.startsWith("internal_admin_suite_personal_build_")) {
      const suppliedSecret = String(data.buildSecret ?? "");
      if (!constantTimeSecretEqual(suppliedSecret, ADMIN_SUITE_BUILD_CALLBACK_SECRET)) {
        return jsonResponse({ status: "error", message: "Unauthorized build callback." }, origin, 401);
      }
      const buildId = String(data.buildId ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(buildId)) {
        return jsonResponse({ status: "error", message: "Invalid build ID." }, origin, 400);
      }

      if (action === "internal_admin_suite_personal_build_get") {
        const { data: job, error } = await supabase
          .from("admin_suite_personal_builds")
          .select("id, member_id, gamertag, license_token, status, expires_at, source_ref, release_version, target_minecraft_version")
          .eq("id", buildId)
          .maybeSingle();
        if (error) throw new Error(error.message);
        if (!job || job.status !== "QUEUED" || new Date(job.expires_at).getTime() <= Date.now()) {
          throw new Error("Build request is missing, expired, or already processed.");
        }
        const { data: member, error: memberError } = await supabase
          .from("members")
          .select("id, gamertag, account_tier, status")
          .eq("id", job.member_id)
          .maybeSingle();
        if (memberError) throw new Error(memberError.message);
        if (!member || member.status !== "APPROVED" || String(member.account_tier || "FREE").toUpperCase() !== "SUITE" ||
            String(member.gamertag || "").trim().toLowerCase() !== String(job.gamertag || "").trim().toLowerCase()) {
          await supabase.from("admin_suite_personal_builds").update({
            status: "FAILED", error_message: "Member access or registered gamertag changed before build started.",
            completed_at: new Date().toISOString(), license_token: "[REDACTED]",
          }).eq("id", buildId).eq("status", "QUEUED");
          throw new Error("Member access or registered gamertag changed before build started.");
        }
        const { data: claimed, error: claimError } = await supabase
          .from("admin_suite_personal_builds")
          .update({ status: "BUILDING", started_at: new Date().toISOString() })
          .eq("id", buildId)
          .eq("status", "QUEUED")
          .select("id")
          .maybeSingle();
        if (claimError) throw new Error(claimError.message);
        if (!claimed) throw new Error("Build request was already claimed by another runner.");
        return jsonResponse({ status: "success", buildId, gamertag: job.gamertag, licenseToken: job.license_token, sourceRef: job.source_ref ?? "main", releaseVersion: job.release_version ?? "", targetMinecraftVersion: job.target_minecraft_version ?? "" }, origin);
      }

      if (action === "internal_admin_suite_personal_build_finish") {
        const githubReleaseId = Number(data.githubReleaseId);
        const githubBdsAssetId = Number(data.githubBdsAssetId);
        const githubRealmsAssetId = Number(data.githubRealmsAssetId);
        const githubReleaseTag = String(data.githubReleaseTag ?? "");
        const bdsSha256 = String(data.bdsSha256 ?? "");
        const realmsSha256 = String(data.realmsSha256 ?? "");
        if (!Number.isSafeInteger(githubReleaseId) || githubReleaseId <= 0 ||
            !Number.isSafeInteger(githubBdsAssetId) || githubBdsAssetId <= 0 ||
            !Number.isSafeInteger(githubRealmsAssetId) || githubRealmsAssetId <= 0 ||
            ).test(githubReleaseTag) ||
            !/^[a-f0-9]{64}$/i.test(bdsSha256) || !/^[a-f0-9]{64}$/i.test(realmsSha256)) {
          throw new Error("Invalid GitHub Release artifact metadata.");
        }
        const compatibility = data.compatibility && typeof data.compatibility === "object"
          ? data.compatibility as Record<string, unknown>
          : {};
        const { data: finished, error } = await supabase.from("admin_suite_personal_builds").update({
          status: "READY",
          bds_storage_path: `github-release:${githubReleaseTag}:bds`,
          realms_storage_path: `github-release:${githubReleaseTag}:realms`,
          github_release_id: githubReleaseId,
          github_release_tag: githubReleaseTag,
          github_bds_asset_id: githubBdsAssetId,
          github_realms_asset_id: githubRealmsAssetId,
          bds_sha256: bdsSha256,
          realms_sha256: realmsSha256,
          source_commit: String(data.sourceCommit ?? "").slice(0, 64),
          protection_metadata: data.protection ?? {},
          script_server_version: String(compatibility.server ?? ""),
          script_server_ui_version: String(compatibility.serverUi ?? ""),
          compatibility_verified_at: compatibility.verifiedAt ?? null,
          compatibility_source_url: String(compatibility.sourceUrl ?? "").slice(0, 500),
          completed_at: new Date().toISOString(),
          license_token: "[REDACTED]",
          error_message: null,
        }).eq("id", buildId).eq("status", "BUILDING").select("id").maybeSingle();
        if (error) throw new Error(error.message);
        if (!finished) throw new Error("Build job is not in BUILDING state; artifacts were not published.");
        return jsonResponse({ status: "success" }, origin);
      }

      if (action === "internal_admin_suite_personal_build_fail") {
        const { error } = await supabase.from("admin_suite_personal_builds").update({
          status: "FAILED",
          error_message: String(data.errorMessage ?? "Build failed.").slice(0, 1500),
          completed_at: new Date().toISOString(),
          license_token: "[REDACTED]",
        }).eq("id", buildId).in("status", ["QUEUED", "BUILDING"]);
        if (error) throw new Error(error.message);
        return jsonResponse({ status: "success" }, origin);
      }
    }

    if (action === "admin_get_changelog") {
      await requireAdminLogin(data);
      return jsonResponse({
        status: "success",
        changelogs: await getAddonHistory("heraclaus-suite"),
      }, origin);
    }

    // ---- Database Login Status & Optional Google Identity ----
    if (action === "member_session_status") {
      const m = await getValidMemberLogin(data);
      return jsonResponse({ status: m ? "success" : "error", profile: m ? {
        gamertag: m.gamertag,
        email: m.email,
        accountTier: String(m.account_tier || "FREE").toUpperCase(),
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
      return jsonResponse({ status: "success", freeVersion: freeData }, origin);
    }

    // ---- Global Announcement ----
    if (action === "admin_send_announcement") {
      const sendLang = String(data.lang ?? "id").toLowerCase() === "en" ? "en" : "id";
      const subject = String((sendLang === "en" ? data.subjectEn : data.subjectId) ?? data.subject ?? "");
      const body = String((sendLang === "en" ? data.bodyEn : data.bodyId) ?? data.body ?? "");
      const imageUrl = String(data.imageUrl ?? "");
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
      return jsonResponse({
        status: "success",
        message: "Announcement sent successfully to Discord only. Release and announcement emails are temporarily disabled.",
      }, origin);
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

    // ---- Releases ----
    if (action === "admin_publish_release") {
      await requireAdminLogin(data);
      const versionName = String(data.versionName ?? "").trim();
      const releaseDate = String(data.date ?? "").trim();
      const sourceRef = String(data.sourceRef ?? "").trim();
      if (!versionName || !releaseDate) throw new Error("Admin Suite version and release date are required.");
      if (!/^v?\d+\.\d+\.\d+$/i.test(versionName)) throw new Error("Versi Admin Suite harus memakai format X.Y.Z, contoh 1.69.14.");
      if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/.test(sourceRef)) throw new Error("Source tag/ref wajib diisi dengan nama Git tag atau branch yang valid.");
      const { data: suiteProduct, error: suiteLookupError } = await supabase
        .from("addons").select("id").eq("id", "heraclaus-suite").maybeSingle();
      if (suiteLookupError || !suiteProduct) throw new Error("The existing Admin Suite Library product could not be found.");

      const id = Date.now();
      const thumbnailUrl = await resolveAddonThumbnail(data.thumbnailDataUrl, data.thumbnailUrl, "heraclaus-suite/releases", "Admin Suite thumbnail");
      const { error: releaseInsertError } = await supabase.from("releases").insert({
        id,
        addon_id: "heraclaus-suite",
        version_name: versionName,
        source_ref: sourceRef,
        mc_version: String(data.mcVersion ?? "").trim(),
        release_date: releaseDate,
        download_link: "{}",
        download_realms_url: "",
        download_bds_url: "",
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
      const { error: editError } = await supabase.from("releases").update({
        addon_id: "heraclaus-suite",
        version_name: versionName,
        mc_version: String(data.mcVersion ?? ""),
        release_date: releaseDate,
        download_link: "{}",
        download_realms_url: "",
        download_bds_url: "",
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
      const role = String(data.role ?? "");
      if (role === "admin") {
        await requireAdminLogin(data);
        return jsonResponse({ status: "success", servers: await getMemberServers() }, origin);
      }
      if (role === "user") {
        const member = await requireMemberLogin(data);
        const ownServers = await getMemberServers(String(member.email));
        return jsonResponse({ status: "success", servers: ownServers }, origin);
      }
      throw new Error("Please sign in to manage your servers.");
    }

    if (action === "add_server") {
      const m = data.role === "user" ? await getValidMemberLogin(data) : null;
      if (!m) return jsonResponse({ status: "error", message: "Unauthorized" }, origin);
      const name = String(data.name ?? "").trim().slice(0, 70);
      const description = String(data.desc ?? "").trim().slice(0, 700);
      const ip = String(data.ip ?? "").trim().toLowerCase();
      const port = String(data.port ?? "19132").trim();
      const link = String(data.link ?? "").trim();
      const linkType = String(data.linkType ?? "").trim().slice(0, 30);
      if (name.length < 3) throw new Error("Nama server minimal 3 karakter.");
      if (!isPublicServerHost(ip)) throw new Error("Masukkan domain atau IP publik server Minecraft Bedrock yang valid.");
      if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw new Error("Port server harus berupa angka 1–65535.");
      if (link && !/^https?:\/\//i.test(link)) throw new Error("Community link harus menggunakan http:// atau https://.");
      const { error: insertError } = await supabase.from("member_servers").insert({
        id: `${Date.now()}-${randomHex(3)}`,
        owner_email: m.email,
        owner_gamertag: m.gamertag,
        name,
        description,
        ip,
        port,
        is_port_public: !!data.isPortPublic,
        link_type: linkType,
        link,
        status_code: "PENDING",
        status_checked_at: null,
      });
      if (insertError) throw new Error(insertError.message);
      return jsonResponse({ status: "success" }, origin);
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
      return jsonResponse({ status: "success" }, origin);
    }

    // ---- Admin Member Management ----
    if (action === "admin_get_members") {
      await requireAdminLogin(data);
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
        license: String(r.addon_license ?? "").startsWith("HERA2.") ? "PERSONAL BUILD" : "",
        accountTier: String(r.account_tier || "FREE").toUpperCase(),
        isLicensed: String(r.account_tier || "FREE").toUpperCase() === "SUITE" || String(r.addon_license || "").trim().length > 0,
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
      await requireAdminLogin(data);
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
        updates.account_tier = "SUITE";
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
      if (decision === "APPROVED") {
        await syncMemberLibrary({ ...member, ...updates });
      }
      let emailSent = false;
      if (decision === "APPROVED") {
        emailSent = await sendApprovalEmail(member.email, member.gamertag, generatedTempKey);
      }
      return jsonResponse({ status: "success", decision, emailSent }, origin);
    }

    if (action === "admin_set_member_tier") {
      await requireAdminLogin(data);
      const targetId = Number(data.targetRow);
      const nextTier = String(data.tier ?? "").toUpperCase();
      if (!Number.isSafeInteger(targetId) || targetId <= 0) throw new Error("Invalid member ID.");
      if (nextTier !== "FREE" && nextTier !== "SUITE") throw new Error("Invalid account tier.");

      const { data: member, error: memberError } = await supabase
        .from("members")
        .select("id, gamertag, email, account_tier, addon_license, status")
        .eq("id", targetId)
        .maybeSingle();
      if (memberError || !member) throw new Error("Member account not found.");

      if (nextTier === "SUITE") {
        let license = String(member.addon_license || "");
        if (!license.startsWith("HERA2.")) {
          license = await generateAddonLicense(String(member.gamertag || "Player"));
          await archiveLegacyKey(String(member.gamertag || "Player"), String(member.addon_license || ""));
        }
        const { error: updateError } = await supabase
          .from("members")
          .update({ account_tier: "SUITE", addon_license: license })
          .eq("id", targetId);
        if (updateError) throw new Error(updateError.message);
        if (String(member.status) === "APPROVED") await syncMemberLibrary({ ...member, account_tier: "SUITE", addon_license: license });
        return jsonResponse({ status: "success", accountTier: "SUITE", isLicensed: true }, origin);
      }

      await archiveLegacyKey(String(member.gamertag || "Player"), String(member.addon_license || ""));
      const { error: updateError } = await supabase
        .from("members")
        .update({ account_tier: "FREE", addon_license: "" })
        .eq("id", targetId);
      if (updateError) throw new Error(updateError.message);
      // Revoke the Admin Suite entitlement from Library; order history remains available to admins.
      const { error: revokeError } = await supabase
        .from("member_library")
        .delete()
        .eq("member_id", targetId)
        .eq("addon_id", "heraclaus-suite");
      if (revokeError) throw new Error(revokeError.message);
      const { error: legacyRevokeError } = await supabase
        .from("member_library")
        .delete()
        .eq("member_id", targetId)
        .eq("source", "LEGACY_SUITE");
      if (legacyRevokeError) throw new Error(legacyRevokeError.message);
      return jsonResponse({ status: "success", accountTier: "FREE", isLicensed: false }, origin);
    }

    if (action === "admin_toggle_member") {
      await requireAdminLogin(data);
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
      if (newStatus === "SUSPENDED") {
        const { error: sessionError } = await supabase.from("app_sessions").delete().eq("member_id", targetId).eq("session_type", "member");
        if (sessionError) throw new Error(`Could not revoke member sessions: ${sessionError.message}`);
      }
      const { error: statusError } = await supabase.from("members").update({ status: newStatus }).eq("id", targetId);
      if (statusError) throw new Error(statusError.message);
      return jsonResponse({ status: "success" }, origin);
    }

    if (action === "admin_delete_member") {
      await requireAdminLogin(data);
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
      const versionName = String(data.versionName ?? "").trim();
      const addonId = String(data.addonId ?? "heraclaus-suite").trim();
      const releaseId = Number(data.releaseId ?? 0);

      let releaseQuery = supabase.from("releases").select("id, version_name").eq("addon_id", addonId);
      if (Number.isSafeInteger(releaseId) && releaseId > 0) {
        releaseQuery = releaseQuery.eq("id", releaseId);
      } else {
        if (!versionName) throw new Error("Release ID or version name is required.");
        releaseQuery = releaseQuery.eq("version_name", versionName);
      }

      const { data: matches, error: releaseLookupError } = await releaseQuery.limit(2);
      if (releaseLookupError) throw new Error(`Could not find release: ${releaseLookupError.message}`);
      if (!matches?.length) throw new Error("Release not found; download counter was not changed.");
      if (matches.length > 1) {
        throw new Error("More than one release has this version name. Please use the exact release ID; duplicate release versions must be cleaned up by an admin.");
      }

      const release = matches[0];
      const historyKey = addonId === "heraclaus-suite"
        ? String(release.version_name)
        : `${addonId}:${release.version_name}`;
      const { error: recordError } = await supabase.rpc("record_release_download_and_member_history", {
        p_release_id: Number(release.id),
        p_member_id: Number(member.id),
        p_history_key: historyKey,
      });
      if (recordError) throw new Error(`Could not record release download: ${recordError.message}`);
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
      const pagePath = String(data.pagePath ?? "/").slice(0, 120) || "/";
      const browserVisitorId = String(data.visitorId ?? "").trim();
      const ip = extractClientIp(req);
      const ua = req.headers.get("user-agent") || "unknown";
      // Use Asia/Jakarta (WIB) consistently with get_visitor_stats() SQL RPC.
      const dayKey = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Jakarta",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());
      const hasStableBrowserId = /^[a-f0-9-]{32,64}$/i.test(browserVisitorId);
      const visitorIdentity = hasStableBrowserId
        ? `browser:${browserVisitorId}`
        : (ip ? `ip:${ip}|ua:${ua}` : `ua:${ua}`);
      // A browser ID remains stable across days so one returning visitor is not counted as
      // a new unique visitor every midnight. The fallback IP identity stays day-scoped.
      const visitorHash = (await sha256Hex(hasStableBrowserId ? visitorIdentity : `${visitorIdentity}|${dayKey}`)).slice(0, 32);

      // Skip external IP lookup when this visitor already has a valid country recorded today.
      const { data: existingVisit } = await supabase
        .from("visitor_logs")
        .select("country_code")
        .eq("visit_date", dayKey)
        .eq("visitor_hash", visitorHash)
        .eq("page_path", pagePath)
        .maybeSingle();

      const existingCountry = normalizeCountryCode(existingVisit?.country_code);
      let countryCode = existingCountry || "ZZ";
      let countrySource = existingCountry ? "cached" : "unknown";

      if (!existingCountry) {
        const detected = await detectCountryCode(req, ip);
        countryCode = detected.code;
        countrySource = detected.source;

        if (!existingVisit) {
          const { error: visitInsertError } = await supabase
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

          if (visitInsertError) {
            console.error("Failed to record visitor_logs row:", visitInsertError);
            throw new Error(`Visitor tracking failed: ${visitInsertError.message}`);
          }
        } else if (countryCode && countryCode !== "ZZ") {
          const { error: visitUpdateError } = await supabase
            .from("visitor_logs")
            .update({ country_code: countryCode })
            .eq("visit_date", dayKey)
            .eq("visitor_hash", visitorHash)
            .eq("page_path", pagePath)
            .in("country_code", ["ZZ", "XX", ""]);
          if (visitUpdateError) {
            console.warn("Failed to update visitor country_code:", visitUpdateError);
          }
        }
      }

      const stats = await getVisitorStats();
      return jsonResponse({
        status: "success",
        country: countryCode,
        countrySource,
        visitDate: dayKey,
        stats,
      }, origin);
    }

    if (action === "register_free") {
      const gamertag = String(data.gamertag ?? "").trim().slice(0, 50);
      const email = String(data.email ?? "").trim().toLowerCase();
      const password = String(data.password ?? "");
      const discord = String(data.discord ?? "-").trim().slice(0, 60) || "-";

      if (gamertag.length < 2) throw new Error("Gamertag / Nama minimal 2 karakter.");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Format email tidak valid.");
      if (password.length < 6) throw new Error("Password minimal 6 karakter.");

      const { data: existingRows, error: existingError } = await supabase
        .from("members")
        .select("id, status")
        .ilike("email", email)
        .limit(2);
      if (existingError) throw new Error(`Tidak dapat memeriksa email: ${existingError.message}`);
      if ((existingRows ?? []).length > 0) {
        const duplicateWarning = (existingRows ?? []).length > 1
          ? " Terdeteksi lebih dari satu data akun dengan email ini; hubungi admin untuk merapikan data."
          : "";
        throw new Error(`Email sudah terdaftar. Silakan langsung login dengan akun lama kamu.${duplicateWarning}`);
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

    if (action === "get_admin_suite_compatibility_options") {
      await requireMemberLogin(data);
      return jsonResponse({ status: "success", options: ADMIN_SUITE_COMPATIBILITY_OPTIONS }, origin);
    }

    if (action === "get_admin_suite_personal_builds") {
      const member = await requireMemberLogin(data);
      if (String(member.account_tier || "FREE").toUpperCase() !== "SUITE") throw new Error("Akses Admin Suite pada akun ini belum aktif.");
      const [{ data: releases, error: releaseError }, { data: jobs, error: jobsError }] = await Promise.all([
        supabase.from("releases").select("id, version_name, mc_version, release_date, source_ref").eq("addon_id", "heraclaus-suite").order("release_date", { ascending: false }).order("id", { ascending: false }),
        supabase.from("admin_suite_personal_builds").select("id, release_id, release_version, status, bds_storage_path, realms_storage_path, github_bds_asset_id, github_realms_asset_id, bds_sha256, realms_sha256, source_commit, error_message, requested_at, completed_at, target_minecraft_version, script_server_version, script_server_ui_version, compatibility_verified_at, compatibility_source_url").eq("member_id", member.id).order("requested_at", { ascending: false }),
      ]);
      if (releaseError) throw new Error(releaseError.message);
      if (jobsError) throw new Error(jobsError.message);
      const byRelease = new Map<string, Record<string, unknown>>();
      const legacy: Array<Record<string, unknown>> = [];
      for (const job of jobs ?? []) {
        if (job.release_id !== null && job.release_id !== undefined) {
          if (!byRelease.has(String(job.release_id))) byRelease.set(String(job.release_id), job as Record<string, unknown>);
        } else if (job.status === "READY") legacy.push(job as Record<string, unknown>);
      }
      const builds: Array<Record<string, unknown>> = [];
      for (const release of releases ?? []) {
        const job = byRelease.get(String(release.id));
        if (!job) {
          builds.push({ releaseId: release.id, versionName: release.version_name, mcVersion: release.mc_version ?? "", releaseDate: release.release_date ?? "", buildStatus: "NOT_BUILT" });
          continue;
        }
        let downloads: Record<string, string> | null = null;
        if (job.status === "READY" && job.github_bds_asset_id && job.github_realms_asset_id) {
          downloads = await createAdminSuiteDownloadLinks(`${url.origin}${url.pathname}`, String(job.id), true, true);
        } else if (job.status === "READY" && job.bds_storage_path && job.realms_storage_path) {
          const [bds, realms] = await Promise.all([
            supabase.storage.from(ADMIN_SUITE_BUILD_STORAGE_BUCKET).createSignedUrl(String(job.bds_storage_path), 900, { download: "Heraclaus_AdminSuite_BDS_Personal.zip" }),
            supabase.storage.from(ADMIN_SUITE_BUILD_STORAGE_BUCKET).createSignedUrl(String(job.realms_storage_path), 900, { download: "Heraclaus_AdminSuite_Realms_Personal.zip" }),
          ]);
          if (bds.error || realms.error) throw new Error("Paket versi " + String(release.version_name) + " tersimpan, tetapi tautan unduhan gagal dibuat.");
          downloads = { bds: bds.data.signedUrl, realms: realms.data.signedUrl };
        }
        builds.push({
          releaseId: release.id, versionName: release.version_name, mcVersion: release.mc_version ?? "", releaseDate: release.release_date ?? "",
          buildId: job.id, buildStatus: job.status, errorMessage: job.status === "FAILED" ? String(job.error_message ?? "Build gagal.") : "",
          requestedAt: job.requested_at, completedAt: job.completed_at, sourceCommit: job.source_commit ?? "", targetMinecraftVersion: job.target_minecraft_version ?? "", scriptServerVersion: job.script_server_version ?? "", scriptServerUiVersion: job.script_server_ui_version ?? "", compatibilityVerifiedAt: job.compatibility_verified_at ?? null, compatibilitySourceUrl: job.compatibility_source_url ?? "",
          checksums: { bds: job.bds_sha256 ?? "", realms: job.realms_sha256 ?? "" }, downloads,
        });
      }
      for (const job of legacy) {
        let downloads: Record<string, string> | null = null;
        if (job.bds_storage_path && job.realms_storage_path) {
          const [bds, realms] = await Promise.all([
            supabase.storage.from(ADMIN_SUITE_BUILD_STORAGE_BUCKET).createSignedUrl(String(job.bds_storage_path), 900, { download: "Heraclaus_AdminSuite_BDS_Personal.zip" }),
            supabase.storage.from(ADMIN_SUITE_BUILD_STORAGE_BUCKET).createSignedUrl(String(job.realms_storage_path), 900, { download: "Heraclaus_AdminSuite_Realms_Personal.zip" }),
          ]);
          if (!bds.error && !realms.error) downloads = { bds: bds.data.signedUrl, realms: realms.data.signedUrl };
        }
        builds.push({ releaseId: null, versionName: String(job.release_version || "Build sebelumnya"), buildId: job.id, buildStatus: "READY", requestedAt: job.requested_at, completedAt: job.completed_at, downloads, legacy: true });
      }
      return jsonResponse({ status: "success", gamertag: member.gamertag, builds }, origin);
    }

    if (action === "create_admin_suite_personal_build") {
      const member = await requireMemberLogin(data);
      if (String(member.account_tier || "FREE").toUpperCase() !== "SUITE") throw new Error("Akses Admin Suite belum aktif pada akun ini.");
      const gamertag = String(member.gamertag ?? "").trim();
      if (!gamertag || gamertag.length > 32 || /[\x00-\x1f\x7f]/.test(gamertag)) throw new Error("Gamertag akun tidak valid. Perbarui profil sebelum mengunduh Admin Suite.");
      if (!ADMIN_SUITE_GITHUB_TOKEN || !ADMIN_SUITE_GITHUB_REPOSITORY || !ADMIN_SUITE_BUILD_CALLBACK_SECRET) throw new Error("Layanan personal build belum dikonfigurasi. Hubungi administrator Heradigital.");
      const targetMinecraftVersion = String(data.targetMinecraftVersion ?? "").trim();
      if (!ADMIN_SUITE_COMPATIBILITY_OPTIONS.some(option => option.minecraftVersion === targetMinecraftVersion)) throw new Error("Pilih versi Minecraft Bedrock yang sudah memiliki catatan rilis resmi untuk verifikasi.");
      const releaseId = Number(data.releaseId);
      if (!Number.isSafeInteger(releaseId) || releaseId <= 0) throw new Error("Pilih versi Admin Suite yang valid.");
      const { data: release, error: releaseError } = await supabase.from("releases").select("id, version_name, source_ref").eq("id", releaseId).eq("addon_id", "heraclaus-suite").maybeSingle();
      if (releaseError) throw new Error(releaseError.message);
      if (!release) throw new Error("Versi Admin Suite tidak ditemukan atau sudah dihapus.");
      const versionName = String(release.version_name ?? "").trim();
      const sourceRef = String(release.source_ref || "main").trim();
      if (!versionName || !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/.test(sourceRef)) throw new Error("Versi ini belum memiliki Git source tag/ref yang valid.");

      const { data: existing, error: existingError } = await supabase.from("admin_suite_personal_builds").select("id, status").eq("member_id", member.id).eq("release_id", releaseId).maybeSingle();
      if (existingError) throw new Error(existingError.message);
      if (existing?.status === "READY") return jsonResponse({ status: "success", buildId: existing.id, buildStatus: "READY", alreadyBuilt: true, versionName }, origin);
      if (existing && ["QUEUED", "BUILDING"].includes(String(existing.status))) return jsonResponse({ status: "success", buildId: existing.id, buildStatus: existing.status, reusedQueuedBuild: true, versionName }, origin);

      const { data: activeJob, error: activeError } = await supabase.from("admin_suite_personal_builds").select("id, release_id, status").eq("member_id", member.id).in("status", ["QUEUED", "BUILDING"]).limit(1).maybeSingle();
      if (activeError) throw new Error(activeError.message);
      if (activeJob) throw new Error("Selesaikan build yang sedang berjalan terlebih dahulu sebelum membuat build versi berikutnya.");

      const licenseToken = await generateAddonLicense(gamertag);
      const { error: memberLicenseError } = await supabase.from("members").update({ addon_license: licenseToken }).eq("id", member.id);
      if (memberLicenseError) throw new Error("Could not refresh member license: " + memberLicenseError.message);
      const buildId = existing?.id ? String(existing.id) : crypto.randomUUID();
      const jobPayload = {
        member_id: member.id, gamertag, release_id: releaseId, release_version: versionName, source_ref: sourceRef, target_minecraft_version: targetMinecraftVersion,
        license_token: licenseToken, status: "QUEUED", error_message: null, requested_at: new Date().toISOString(),
        started_at: null, completed_at: null, expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        bds_storage_path: null, realms_storage_path: null, bds_sha256: null, realms_sha256: null, source_commit: null,
      };
      if (existing?.id) {
        const { error: retryError } = await supabase.from("admin_suite_personal_builds").update(jobPayload).eq("id", existing.id).eq("status", "FAILED");
        if (retryError) throw new Error(retryError.message);
      } else {
        const { error: insertError } = await supabase.from("admin_suite_personal_builds").insert({ id: buildId, ...jobPayload });
        if (insertError) {
          if (insertError.code === "23505") {
            const { data: raced } = await supabase.from("admin_suite_personal_builds").select("id, status").eq("member_id", member.id).eq("release_id", releaseId).maybeSingle();
            if (raced) return jsonResponse({ status: "success", buildId: raced.id, buildStatus: raced.status, reusedQueuedBuild: true, versionName }, origin);
          }
          throw new Error("Could not queue personalized build: " + insertError.message);
        }
      }
      try {
        await dispatchAdminSuitePersonalBuild(buildId, sourceRef);
      } catch (dispatchError) {
        await supabase.from("admin_suite_personal_builds").update({ status: "FAILED", error_message: String(dispatchError?.message ?? dispatchError).slice(0, 1500), completed_at: new Date().toISOString(), license_token: "[REDACTED]" }).eq("id", buildId);
        throw dispatchError;
      }
      return jsonResponse({ status: "success", buildId, buildStatus: "QUEUED", versionName, sourceRef, targetMinecraftVersion }, origin);
    }

    if (action === "get_admin_suite_personal_build_status") {
      const member = await requireMemberLogin(data);
      if (String(member.account_tier || "FREE").toUpperCase() !== "SUITE") throw new Error("Akses Admin Suite pada akun ini sudah tidak aktif.");
      const buildId = String(data.buildId ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(buildId)) throw new Error("Build ID tidak valid.");
      const { data: job, error } = await supabase.from("admin_suite_personal_builds")
        .select("id, member_id, gamertag, status, bds_storage_path, realms_storage_path, github_bds_asset_id, github_realms_asset_id, bds_sha256, realms_sha256, error_message, requested_at, completed_at")
        .eq("id", buildId).eq("member_id", member.id).maybeSingle();
      if (error) throw new Error(error.message);
      if (!job) throw new Error("Personal build tidak ditemukan untuk akun ini.");
      if (String(job.gamertag || "").trim().toLowerCase() !== String(member.gamertag || "").trim().toLowerCase()) throw new Error("Gamertag akun berubah setelah build dibuat. Buat paket personal baru.");
      if (job.status === "READY") {
        let downloads: Record<string, string>;
        if (job.github_bds_asset_id && job.github_realms_asset_id) {
          downloads = await createAdminSuiteDownloadLinks(`${url.origin}${url.pathname}`, buildId, true, true);
        } else {
          const [bds, realms] = await Promise.all([
            supabase.storage.from(ADMIN_SUITE_BUILD_STORAGE_BUCKET).createSignedUrl(String(job.bds_storage_path), 900, { download: "Heraclaus_AdminSuite_BDS_Personal.zip" }),
            supabase.storage.from(ADMIN_SUITE_BUILD_STORAGE_BUCKET).createSignedUrl(String(job.realms_storage_path), 900, { download: "Heraclaus_AdminSuite_Realms_Personal.zip" }),
          ]);
          if (bds.error || realms.error) throw new Error("Paket siap, tetapi tautan unduhan tidak dapat dibuat. Coba muat ulang.");
          downloads = { bds: bds.data.signedUrl, realms: realms.data.signedUrl };
        }
        return jsonResponse({ status: "success", buildStatus: "READY", buildId, gamertag: job.gamertag, downloads, checksums: { bds: job.bds_sha256, realms: job.realms_sha256 }, completedAt: job.completed_at }, origin);
      }
      return jsonResponse({ status: "success", buildStatus: job.status, buildId, gamertag: job.gamertag, errorMessage: job.status === "FAILED" ? String(job.error_message ?? "Personal build gagal.") : "" }, origin);
    }

    if (action === "get_my_library") {
      const member = await requireMemberLogin(data);
      const { library: rawLibrary, ownedIds } = await syncMemberLibrary(member);
      const library = rawLibrary.map((entry) => {
        const addon = entry.addon && typeof entry.addon === "object" ? entry.addon as Record<string, unknown> : null;
        const isSuite = String(entry.addon_id || "") === "heraclaus-suite" || addon?.is_suite_legacy === true;
        if (!addon || !isSuite) return entry;
        return { ...entry, addon: {
          ...addon,
          download_url: "",
          download_realms_url: "",
          download_bds_url: "",
        } };
      });
      const { data: orders, error: ordersError } = await supabase
        .from("addon_orders")
        .select("id, items, total_idr, total_usd, currency, payment_method, status, admin_note, created_at, reviewed_at")
        .ilike("buyer_email", String(member.email))
        .neq("status", "CANCELLED")
        .order("created_at", { ascending: false });
      if (ordersError) throw new Error(`Could not load member order history: ${ordersError.message}`);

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
          accountTier: String(member.account_tier || "FREE").toUpperCase(),
          hasSuiteAccess:
            String(member.account_tier || "FREE").toUpperCase() === "SUITE" ||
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
      if (String(addon.addon_type ?? "").toUpperCase() !== "FREE") {
        throw new Error("Addon ini berbayar. Silakan beli melalui checkout.");
      }

      const { data: claimResult, error: claimError } = await supabase.rpc("claim_free_addon_atomic", {
        p_member_id: Number(member.id),
        p_addon_id: addonId,
      });
      if (claimError) throw new Error(`Gagal klaim addon: ${claimError.message}`);
      const alreadyOwned = Boolean(claimResult?.already_owned);

      const { ownedIds } = await syncMemberLibrary(member);
      return jsonResponse(
        {
          status: "success",
          alreadyOwned,
          message: alreadyOwned
            ? "Addon sudah ada di Library kamu."
            : `"${addon.title}" berhasil diklaim ke Library!`,
          ownedAddonIds: ownedIds,
        },
        origin,
      );
    }

    if (action === "capture_paypal_order") {
      const orderId = String(data.orderId ?? "").trim();
      const paypalOrderId = String(data.paypalOrderId ?? "").trim();
      const checkoutToken = String(data.checkoutToken ?? "").trim();
      if (!orderId || !paypalOrderId || !/^[a-f0-9]{64}$/i.test(checkoutToken)) {
        throw new Error("PayPal return data is incomplete.");
      }

      const { data: order, error: orderError } = await supabase
        .from("addon_orders")
        .select("*")
        .eq("id", orderId)
        .maybeSingle();
      if (orderError || !order) throw new Error("PayPal order reference was not found.");
      if (String(order.payment_provider ?? "").toLowerCase() !== "paypal" || String(order.currency ?? "").toUpperCase() !== "USD") {
        throw new Error("This order is not a PayPal USD checkout.");
      }
      if (String(order.paypal_order_id ?? "") !== paypalOrderId) {
        throw new Error("PayPal order ID does not match this Heraclaus order.");
      }
      const buyerMeta = (order.buyer_meta ?? {}) as Record<string, unknown>;
      const expectedTokenHash = String(buyerMeta.paypalCheckoutTokenHash ?? "");
      if (!expectedTokenHash || !safeSecretEquals(await sha256Hex(checkoutToken), expectedTokenHash)) {
        throw new Error("PayPal checkout authorization token is invalid.");
      }
      if (String(order.paypal_status ?? "").toUpperCase() === "COMPLETED") {
        return jsonResponse({ status: "success", paymentStatus: "COMPLETED", alreadyCaptured: true, orderId }, origin);
      }
      if (String(order.status ?? "") !== "PENDING") {
        throw new Error(`Heraclaus order status is ${String(order.status)} and cannot be captured.`);
      }

      const paypalConfig = getPayPalConfig(String(order.paypal_mode ?? ""));
      if (!paypalConfig) throw new Error("The PayPal environment used by this order is no longer configured.");
      const accessToken = await getPayPalAccessToken(paypalConfig);
      const captureResponse = await fetch(`${paypalConfig.apiBase}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
          "PayPal-Request-Id": `hera-capture-${orderId}`,
          Prefer: "return=representation",
        },
        body: "{}",
        signal: AbortSignal.timeout(18000),
      });
      let paypalDetails: Record<string, unknown> = {};
      const captureRaw = await captureResponse.text();
      try { paypalDetails = captureRaw ? JSON.parse(captureRaw) as Record<string, unknown> : {}; } catch { paypalDetails = {}; }

      if (!captureResponse.ok) {
        // Idempotent recovery: a previous capture may have completed although its response was lost.
        const getResponse = await fetch(`${paypalConfig.apiBase}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}`, {
          headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
          signal: AbortSignal.timeout(12000),
        });
        if (getResponse.ok) paypalDetails = await getResponse.json();
        else {
          const message = String((paypalDetails as any).message ?? `HTTP ${captureResponse.status}`).slice(0, 200);
          throw new Error(`PayPal capture is not confirmed: ${message}. Do not create another order; use order ${orderId} for reconciliation.`);
        }
      }

      const purchaseUnits = Array.isArray(paypalDetails.purchase_units)
        ? paypalDetails.purchase_units as Array<Record<string, unknown>>
        : [];
      const captureRows = purchaseUnits.flatMap((unit) => {
        const payments = (unit.payments ?? {}) as Record<string, unknown>;
        return Array.isArray(payments.captures) ? payments.captures as Array<Record<string, unknown>> : [];
      });
      const completedCapture = captureRows.find((capture) => String(capture.status ?? "").toUpperCase() === "COMPLETED");
      const captureAmount = (completedCapture?.amount ?? {}) as Record<string, unknown>;
      const capturedCurrency = String(captureAmount.currency_code ?? "").toUpperCase();
      const capturedValue = Number(captureAmount.value ?? NaN);
      const captureId = String(completedCapture?.id ?? "");
      const paypalStatus = String(paypalDetails.status ?? "").toUpperCase();
      const unitOrderRef = purchaseUnits[0] ? String(purchaseUnits[0].custom_id ?? purchaseUnits[0].invoice_id ?? "") : "";

      if (
        paypalStatus !== "COMPLETED" || !completedCapture || !captureId ||
        capturedCurrency !== "USD" || !Number.isFinite(capturedValue) ||
        Number(capturedValue.toFixed(2)) !== Number(Number(order.total_usd ?? 0).toFixed(2)) ||
        (unitOrderRef && unitOrderRef !== orderId)
      ) {
        throw new Error("PayPal capture was not completed for the exact USD amount of this order. The order remains pending and will not enter the Library.");
      }

      const { data: confirmed, error: confirmError } = await supabase.rpc("confirm_paypal_order_payment", {
        p_paypal_order_id: paypalOrderId,
        p_capture_id: captureId,
        p_amount: Number(capturedValue.toFixed(2)),
        p_currency: capturedCurrency,
        p_mode: paypalConfig.mode,
        p_event_id: "",
        p_event: {},
      });
      if (confirmError) throw new Error(`PayPal payment was captured but local confirmation failed. Keep order ${orderId} for reconciliation: ${confirmError.message}`);

      return jsonResponse({ status: "success", paymentStatus: "COMPLETED", orderId, paypalOrderId, captureId, confirmation: confirmed ?? null }, origin);
    }

    if (action === "cancel_paypal_order") {
      const orderId = String(data.orderId ?? "").trim();
      const paypalOrderId = String(data.paypalOrderId ?? "").trim();
      const checkoutToken = String(data.checkoutToken ?? "").trim();
      if (!orderId || !paypalOrderId || !/^[a-f0-9]{64}$/i.test(checkoutToken)) {
        throw new Error("PayPal cancellation data is incomplete.");
      }
      const { data: order, error: orderError } = await supabase.from("addon_orders").select("*").eq("id", orderId).maybeSingle();
      if (orderError || !order) throw new Error("PayPal order not found.");
      const meta = (order.buyer_meta ?? {}) as Record<string, unknown>;
      if (String(order.payment_provider ?? "") !== "paypal" || String(order.paypal_order_id ?? "") !== paypalOrderId ||
        !safeSecretEquals(await sha256Hex(checkoutToken), String(meta.paypalCheckoutTokenHash ?? ""))) {
        throw new Error("PayPal cancellation authorization is invalid.");
      }
      if (String(order.paypal_status ?? "").toUpperCase() === "COMPLETED") {
        throw new Error("This PayPal order is already paid and cannot be cancelled.");
      }
      const config = getPayPalConfig(String(order.paypal_mode ?? ""));
      if (!config) throw new Error("PayPal environment configuration for this order is missing.");
      const accessToken = await getPayPalAccessToken(config);
      const statusResponse = await fetch(`${config.apiBase}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}`, {
        headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
        signal: AbortSignal.timeout(12000),
      });
      if (!statusResponse.ok) {
        throw new Error(`Could not verify PayPal order status (HTTP ${statusResponse.status}). The local order and voucher reservation were left unchanged; retry or contact the administrator.`);
      }
      const remote = await statusResponse.json();
      if (String(remote.status ?? "").toUpperCase() === "COMPLETED") {
        throw new Error("PayPal already reports this payment as completed. Refresh the order status instead of cancelling it.");
      }
      const { data: cancelled, error: cancelError } = await supabase.rpc("cancel_paypal_checkout_order", {
        p_order_id: orderId,
        p_paypal_order_id: paypalOrderId,
      });
      if (cancelError) throw new Error(`Could not cancel PayPal checkout: ${cancelError.message}`);
      return jsonResponse({ status: "success", cancelled: Boolean(cancelled), orderId }, origin);
    }

    if (action === "create_addon_order") {
      const member = await getValidMemberLogin(data);
      const requestedIds = Array.isArray(data.addonIds)
        ? data.addonIds.map((x) => String(x).trim()).filter(Boolean)
        : [];
      const uniqueIds = Array.from(new Set(requestedIds));
      if (!uniqueIds.length) throw new Error("Pilih minimal 1 addon untuk checkout.");

      const currency = String(data.currency ?? "IDR").toUpperCase() === "USD" ? "USD" : "IDR";
      const requestedProvider = String(data.paymentProvider ?? "").trim().toLowerCase();
      // Currency routing is enforced on the server; the browser cannot select a mismatched gateway.
      const paymentProvider = currency === "IDR"
        ? "fintar"
        : requestedProvider === "paypal" || requestedProvider === "sociabuzz"
          ? requestedProvider
          : "";
      if (!paymentProvider) {
        throw new Error("Checkout USD harus menggunakan PayPal atau SociaBuzz. Checkout IDR otomatis menggunakan Fintar.");
      }

      const fintarMode = paymentProvider === "fintar" ? getActiveFintarMode() : "invalid";
      const fintarIsLive = fintarMode === "live";
      const fintarSecretKey = paymentProvider === "fintar" ? getActiveFintarSecretKey() : "";
      const paypalEnabledForManual = paymentProvider === "paypal" && isValidEmailAddress(PAYPAL_MANUAL_RECEIVER_EMAIL);
      const sociabuzzEnabled = paymentProvider === "sociabuzz" && isValidSociaBuzzCheckoutUrl(SOCIABUZZ_CHECKOUT_URL);
      const paymentMethod = paymentProvider === "fintar"
        ? "Fintar Checkout"
        : paymentProvider === "paypal"
          ? "PayPal"
          : "SociaBuzz";

      if (paymentProvider === "fintar") {
        if (!isActiveFintarConfigured()) {
          throw new Error("Fintar belum dikonfigurasi untuk mode aktif. Periksa FINTAR_ACTIVE_MODE, API key, dan webhook secret di Supabase Secrets.");
        }
        if (uniqueIds.length > 50) {
          throw new Error("Fintar Checkout mendukung maksimal 50 baris addon per transaksi.");
        }
      } else if (paymentProvider === "paypal" && !paypalEnabledForManual) {
        throw new Error("Alamat penerima PayPal belum dikonfigurasi dengan benar di Supabase Secrets.");
      } else if (paymentProvider === "sociabuzz" && !sociabuzzEnabled) {
        throw new Error("SociaBuzz belum dikonfigurasi. Periksa SOCIABUZZ_CHECKOUT_URL di Supabase Secrets.");
      }

      // USD PayPal and SociaBuzz are manual-proof methods: no PayPal API call is made.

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
        buyerMeta.accountTier = String(member.account_tier || "FREE");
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
      if (addonErr) throw new Error(`Gagal memuat addon checkout: ${addonErr.message}`);
      if (!addonRows || addonRows.length !== uniqueIds.length) {
        throw new Error("Satu atau beberapa addon sudah tidak tersedia. Muat ulang katalog dan coba lagi.");
      }

      // Never silently remove owned items: the displayed cart and the saved order must match.
      let ownedSet = new Set<string>();
      if (member) {
        const { ownedIds } = await syncMemberLibrary(member);
        ownedSet = new Set(ownedIds);
      }
      const alreadyOwned = addonRows.filter((a) => ownedSet.has(String(a.id)));
      if (alreadyOwned.length) {
        throw new Error("Satu atau beberapa addon sudah ada di Library kamu. Hapus addon tersebut dari keranjang sebelum checkout.");
      }

      let items: AddonOrderItem[] = addonRows.map((a): AddonOrderItem => {
        if (String(a.addon_type || "").toUpperCase() !== "PAID") {
          throw new Error(`Addon ${String(a.title || a.id)} bukan produk berbayar. Gunakan fitur klaim gratis.`);
        }
        const origIdr = Math.max(0, Math.round(Number(a.price_idr ?? 0)));
        const discIdr = Math.max(0, Math.round(Number(a.discount_price_idr ?? 0)));
        if (discIdr > 0 && (origIdr <= 0 || discIdr >= origIdr)) {
          throw new Error(`Konfigurasi diskon IDR untuk ${String(a.title || a.id)} tidak valid.`);
        }
        const finalIdr = discIdr > 0 ? discIdr : origIdr;
        const origUsd = Number(Math.max(0, Number(a.price_usd ?? 0)).toFixed(2));
        const discUsd = Number(Math.max(0, Number(a.discount_price_usd ?? 0)).toFixed(2));
        if (discUsd > 0 && (origUsd <= 0 || discUsd >= origUsd)) {
          throw new Error(`Konfigurasi diskon USD untuk ${String(a.title || a.id)} tidak valid.`);
        }
        const finalUsd = discUsd > 0 ? discUsd : origUsd;
        return {
          addon_id: String(a.id),
          title: String(a.title || a.id),
          price_idr: finalIdr,
          original_price_idr: origIdr,
          price_usd: finalUsd,
          original_price_usd: origUsd,
          sale_discount_idr: Math.max(0, origIdr - finalIdr),
          sale_discount_usd: Number(Math.max(0, origUsd - finalUsd).toFixed(2)),
          voucher_discount_idr: 0,
          voucher_discount_usd: 0,
          final_price_idr: finalIdr,
          final_price_usd: finalUsd,
          voucher_eligible: false,
          is_suite_legacy: !!a.is_suite_legacy || String(a.id) === "heraclaus-suite",
        };
      });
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
        const vCheck = await evaluateVoucher(
          String(data.voucherCode), subtotalIdr, subtotalUsd, currency, String(data.language ?? "id"),
          items.map((item) => ({ addonId: String(item.addon_id), priceIdr: Number(item.price_idr || 0), priceUsd: Number(item.price_usd || 0) })),
        );
        if (!vCheck.valid) throw new Error(String(vCheck.message || "Voucher tidak valid."));
        voucherCode = String(vCheck.code);
        discountAmountIdr = currency === "IDR" ? Number(vCheck.discount_idr ?? 0) : 0;
        discountAmountUsd = currency === "USD" ? Number(vCheck.discount_usd ?? 0) : 0;
        const selectedDiscount = currency === "USD" ? discountAmountUsd : discountAmountIdr;
        const selectedSubtotal = currency === "USD" ? subtotalUsd : subtotalIdr;
        if (selectedDiscount <= 0 || selectedDiscount > selectedSubtotal) {
          throw new Error("Voucher tidak menghasilkan potongan yang valid untuk mata uang checkout ini.");
        }
        const eligibleIds = Array.isArray(vCheck.eligible_addon_ids)
          ? vCheck.eligible_addon_ids.map((id: unknown) => String(id))
          : items.map((item) => String(item.addon_id));
        items = allocateVoucherDiscountToItems(
          items,
          eligibleIds,
          selectedDiscount,
          currency,
        );
      }
      const totalIdr = Math.max(0, subtotalIdr - discountAmountIdr);
      const netTotalUsd = Number(Math.max(0, subtotalUsd - discountAmountUsd).toFixed(2));
      const paypalFeeInfo = (currency === "USD" && paymentProvider === "paypal")
        ? calculatePaypalFeeUsd(netTotalUsd)
        : { base: netTotalUsd, fee: 0, total: netTotalUsd };
      const totalUsd = paypalFeeInfo.total;
      const paypalFeeUsd = paypalFeeInfo.fee;
      if (currency === "USD" && paymentProvider === "paypal") {
        buyerMeta.netUsd = paypalFeeInfo.base;
        buyerMeta.paypalFeeUsd = paypalFeeUsd;
        buyerMeta.paypalFeeRate = PAYPAL_FEE_RATE;
      }

      // Create the order first; manual USD payment proof is uploaded in a second step.
      const storagePath = "";
      const orderId = `ORD-${Date.now().toString(36).toUpperCase()}-${randomHex(2).toUpperCase()}`;
      let manualReceiptToken = "";
      if (paymentProvider === "paypal" || paymentProvider === "sociabuzz") {
        manualReceiptToken = randomHex(32);
        buyerMeta.manualReceiptTokenHash = await sha256Hex(manualReceiptToken);
      }
      const orderRecord = {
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
        payment_provider: paymentProvider,
        fintar_livemode: paymentProvider === "fintar" ? fintarIsLive : null,
        // NULL paypal_mode identifies new manual PayPal orders. Existing API-created
        // PayPal orders retain their sandbox/live mode and remain backward compatible.
        paypal_mode: null,
        manual_payment_status: paymentProvider === "paypal" || paymentProvider === "sociabuzz" ? "awaiting_payment" : "not_started",
        manual_payment_reference: "",
        sociabuzz_status: paymentProvider === "sociabuzz" ? "awaiting_manual_verification" : "not_started",
        sociabuzz_checkout_url: paymentProvider === "sociabuzz" ? SOCIABUZZ_CHECKOUT_URL : "",
        receipt_path: storagePath,
        status: "PENDING",
      };
      const { error: insErr } = await supabase.rpc("create_addon_order_with_voucher", {
        p_order: orderRecord,
      });
      if (insErr) {
        // The response can be interrupted after PostgreSQL commits. Verify before
        // deleting the receipt so a committed order never points to a missing file.
        const { data: persistedOrder, error: verifyError } = await supabase
          .from("addon_orders")
          .select("id")
          .eq("id", orderId)
          .maybeSingle();
        if (!persistedOrder) {
          if (!verifyError) {
            if (storagePath) {
              const { error: cleanupError } = await supabase.storage.from(RECEIPT_BUCKET).remove([storagePath]);
              if (cleanupError) console.warn("Could not clean up failed order receipt upload:", cleanupError.message);
            }
          } else {
            console.warn("Could not verify order persistence; keeping receipt to avoid a broken order reference:", verifyError.message);
          }
          throw new Error(`Gagal menyimpan pesanan: ${insErr.message}`);
        }
        console.warn("Order was persisted despite an interrupted RPC response:", orderId);
      }

      let fintarCheckoutUrl = "";
      let fintarPaymentRequestId = "";
      if (paymentProvider === "fintar") {
        if (totalIdr <= 0) {
          await supabase.rpc("fail_fintar_order_creation", {
            p_order_id: orderId,
            p_error: "Fintar requires a positive IDR amount.",
          });
          throw new Error("Total checkout harus lebih dari Rp 0 untuk menggunakan Fintar.");
        }

        // Fintar accepts whole Rupiah (IDR) and up to 50 item rows.
        // Send the exact item prices after sale discounts and per-addon voucher allocation.
        const fintarOrderItems = items.map((item) => ({
          name: String(item.title || item.addon_id).slice(0, 120),
          price: Math.max(0, Math.round(Number(item.final_price_idr ?? item.price_idr ?? 0))),
          quantity: 1,
          sku: String(item.addon_id || "").slice(0, 64),
        }));
        const fintarItemsTotal = fintarOrderItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
        if (fintarItemsTotal !== totalIdr || fintarOrderItems.length !== items.length) {
          await supabase.rpc("fail_fintar_order_creation", {
            p_order_id: orderId,
            p_error: "Fintar itemized amount did not match the stored order total.",
          });
          throw new Error("Rincian harga addon tidak cocok dengan total order. Pesanan tidak diteruskan ke Fintar.");
        }

        const fintarRequestBody: Record<string, unknown> = {
          description: `Heraclaus Studio digital addon order ${orderId}`.slice(0, 255),
          external_id: orderId,
          merchant_ref: orderId.slice(0, 64),
          order_items: fintarOrderItems,
          customer: {
            name: buyerGamertag.slice(0, 120),
            email: buyerEmail,
          },
          return_url: `${SITE_URL}/payment.html?fintar_return=1&orderId=${encodeURIComponent(orderId)}`,
          expires_in_minutes: 60,
        };

        // Fintar requires a visible delivery date for transactions above Rp1,000,000.
        // payment.html displays the same next-day WIB date before the buyer continues.
        if (totalIdr > 1_000_000) {
          const deliveryDate = getJakartaDateOffset(1);
          fintarRequestBody.description = `Heraclaus digital addons; fulfilment by ${deliveryDate}; order ${orderId}`.slice(0, 255);
          fintarRequestBody.delivery_date = deliveryDate;
          fintarRequestBody.delivery_terms_shown = true;
        }
        const fintarBody = JSON.stringify(fintarRequestBody);
        let fintarResponse: Response | null = null;
        let lastFintarNetworkError: unknown = null;

        // Retry only with the exact same body and idempotency key. This prevents
        // duplicate payment requests if the first response was lost in transit.
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            fintarResponse = await fetch("https://api.fintar.id/v1/transactions", {
              method: "POST",
              headers: {
                Authorization: `Bearer ${fintarSecretKey}`,
                "Content-Type": "application/json",
                Accept: "application/json",
                "Idempotency-Key": `hera-${orderId}`,
              },
              body: fintarBody,
              signal: AbortSignal.timeout(15000),
            });
            if (fintarResponse.status < 500) break;
          } catch (networkError) {
            lastFintarNetworkError = networkError;
          }
        }

        if (!fintarResponse) {
          await supabase.from("addon_orders").update({
            fintar_status: "unknown",
            fintar_error: "Fintar request outcome is unknown; retry safely with the same order idempotency key.",
          }).eq("id", orderId).eq("payment_provider", "fintar");
          console.error("Fintar request network outcome unknown:", lastFintarNetworkError);
          throw new Error(`Status pembuatan pembayaran Fintar belum dapat dipastikan. Simpan nomor pesanan ${orderId} dan hubungi admin sebelum mencoba checkout ulang.`);
        }

        const fintarRaw = await fintarResponse.text();
        let fintarResult: Record<string, unknown> = {};
        try {
          fintarResult = fintarRaw ? JSON.parse(fintarRaw) as Record<string, unknown> : {};
        } catch {
          fintarResult = {};
        }

        if (fintarResponse.status >= 500) {
          await supabase.from("addon_orders").update({
            fintar_status: "unknown",
            fintar_error: `Fintar returned HTTP ${fintarResponse.status} twice; reconcile using the same idempotency key.`,
          }).eq("id", orderId).eq("payment_provider", "fintar");
          throw new Error(`Fintar belum dapat memastikan status pembuatan pembayaran. Simpan nomor pesanan ${orderId}; jangan buat pesanan duplikat.`);
        }

        if (!fintarResponse.ok) {
          const providerMessage = String(
            fintarResult.message ?? fintarResult.error ?? `HTTP ${fintarResponse.status}`,
          ).slice(0, 220);
          const { error: failError } = await supabase.rpc("fail_fintar_order_creation", {
            p_order_id: orderId,
            p_error: providerMessage,
          });
          if (failError) console.error("Could not roll back failed Fintar order reservation:", failError.message);
          throw new Error(`Fintar menolak pembuatan pembayaran: ${providerMessage}`);
        }

        fintarPaymentRequestId = String(fintarResult.id ?? "");
        fintarCheckoutUrl = String(fintarResult.checkout_url ?? "");
        let checkoutUrl: URL | null = null;
        try { checkoutUrl = new URL(fintarCheckoutUrl); } catch { checkoutUrl = null; }
        const validCheckoutUrl = !!checkoutUrl &&
          checkoutUrl.protocol === "https:" &&
          /(^|\.)fintar\.id$/i.test(checkoutUrl.hostname) &&
          checkoutUrl.pathname.startsWith("/p/");

        const responseAmount = Number(fintarResult.amount);
        const responseExternalId = String(fintarResult.external_id ?? "");
        if (
          !fintarPaymentRequestId ||
          !validCheckoutUrl ||
          fintarResult.livemode !== fintarIsLive ||
          !Number.isSafeInteger(responseAmount) ||
          responseAmount !== totalIdr ||
          responseExternalId !== orderId
        ) {
          await supabase.from("addon_orders").update({
            fintar_status: "unknown",
            fintar_error: `Fintar response failed ${fintarIsLive ? "Live" : "Sandbox"}, amount, external_id, or checkout URL validation.`,
          }).eq("id", orderId).eq("payment_provider", "fintar");
          throw new Error(`Respons Fintar tidak cocok dengan nominal/order ${fintarIsLive ? "Live" : "Sandbox"}. Pesanan ditahan dan tidak akan diproses otomatis.`);
        }

        const { error: saveFintarError } = await supabase.from("addon_orders").update({
          fintar_payment_request_id: fintarPaymentRequestId,
          fintar_checkout_url: fintarCheckoutUrl,
          fintar_status: String(fintarResult.status ?? "pending"),
          fintar_livemode: fintarIsLive,
          fintar_fee: Math.max(0, Math.round(Number(fintarResult.fee ?? 0))),
          fintar_net: Math.max(0, Math.round(Number(fintarResult.net ?? 0))),
          fintar_expires_at: fintarResult.expires_at ? String(fintarResult.expires_at) : null,
          external_ref: fintarPaymentRequestId,
          fintar_error: "",
        }).eq("id", orderId).eq("payment_provider", "fintar");

        if (saveFintarError) {
          await supabase.from("addon_orders").update({
            fintar_status: "unknown",
            fintar_error: "Payment created at Fintar but its reference could not be saved locally.",
          }).eq("id", orderId);
          throw new Error(`Pembayaran Fintar ${fintarIsLive ? "Live" : "Sandbox"} dibuat, tetapi penyimpanan referensi lokal gagal. Nomor pesanan ${orderId}; hubungi admin.`);
        }
      }

      if (paymentProvider === "paypal" || paymentProvider === "sociabuzz") {
        const manualUpdate: Record<string, unknown> = {
          manual_payment_status: "awaiting_payment",
        };
        if (paymentProvider === "sociabuzz") {
          manualUpdate.sociabuzz_status = "awaiting_manual_verification";
          manualUpdate.sociabuzz_checkout_url = SOCIABUZZ_CHECKOUT_URL;
        }
        const { error: manualSaveError } = await supabase
          .from("addon_orders")
          .update(manualUpdate)
          .eq("id", orderId)
          .eq("payment_provider", paymentProvider);
        if (manualSaveError) {
          throw new Error(`Order dibuat tetapi status pembayaran manual gagal disimpan: ${manualSaveError.message}`);
        }
      }

      // Discord notification is sent only after the buyer submits payment proof
      // (in submit_manual_payment_receipt), not when creating an unpaid order.

      return jsonResponse(
        paymentProvider === "fintar"
          ? {
              status: "success",
              orderId,
              totalIdr,
              totalUsd,
              paymentProvider: "fintar",
              fintarLivemode: fintarIsLive,
              fintarPaymentRequestId,
              checkoutUrl: fintarCheckoutUrl,
              message: "Fintar checkout created. Payment confirmation is verified by the signed webhook.",
            }
          : paymentProvider === "paypal"
            ? {
                status: "success",
                orderId,
                totalUsd,
                netUsd: netTotalUsd,
                paypalFeeUsd,
                paymentProvider: "paypal",
                manual: true,
                receiptToken: manualReceiptToken,
                recipientEmail: PAYPAL_MANUAL_RECEIVER_EMAIL,
                message: "PayPal manual order created. Upload the payment proof for admin verification.",
              }
            : {
                status: "success",
                orderId,
                totalUsd,
                paymentProvider: "sociabuzz",
                manual: true,
                receiptToken: manualReceiptToken,
                checkoutUrl: SOCIABUZZ_CHECKOUT_URL,
                message: "SociaBuzz manual order created. Upload the payment proof for admin verification.",
              },
        origin,
      );
    }

    if (action === "submit_manual_payment_receipt") {
      const orderId = String(data.orderId ?? "").trim();
      const receiptToken = String(data.receiptToken ?? "").trim();
      const fileBase64 = String(data.fileBase64 ?? "");
      if (!orderId || !/^[a-f0-9]{64}$/i.test(receiptToken)) {
        throw new Error("Referensi order atau token upload bukti tidak valid.");
      }
      const { data: order, error: orderError } = await supabase
        .from("addon_orders")
        .select("id, currency, payment_provider, payment_method, paypal_mode, status, receipt_path, buyer_meta, buyer_gamertag, buyer_email, items, total_usd")
        .eq("id", orderId)
        .maybeSingle();
      if (orderError || !order) throw new Error("Order tidak ditemukan.");
      const provider = String(order.payment_provider ?? "").toLowerCase();
      if (String(order.currency ?? "").toUpperCase() !== "USD" || !["paypal", "sociabuzz"].includes(provider)) {
        throw new Error("Upload bukti hanya tersedia untuk order USD PayPal/SociaBuzz manual.");
      }
      if (provider === "paypal" && order.paypal_mode) {
        throw new Error("Order PayPal API lama tidak menerima bukti manual.");
      }
      if (order.status !== "PENDING") throw new Error("Order tidak lagi menunggu pembayaran.");
      if (String(order.receipt_path ?? "").trim()) throw new Error("Bukti pembayaran untuk order ini sudah pernah dikirim.");
      const meta = (order.buyer_meta ?? {}) as Record<string, unknown>;
      const expectedHash = String(meta.manualReceiptTokenHash ?? "");
      const receivedHash = await sha256Hex(receiptToken);
      if (!expectedHash || !safeSecretEquals(expectedHash, receivedHash)) {
        throw new Error("Token upload bukti tidak cocok. Gunakan sesi checkout yang membuat order ini.");
      }
      const match = fileBase64.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
      if (!match || match[2].length > 4_200_000) {
        throw new Error("Bukti harus berupa PNG/JPG/WEBP dengan ukuran maksimal 3 MB.");
      }
      const mimeType = match[1];
      const bytes = base64ToBytes(match[2]);
      if (!bytes.byteLength || bytes.byteLength > 3 * 1024 * 1024) {
        throw new Error("Ukuran bukti pembayaran maksimal 3 MB.");
      }
      const isPng = mimeType === "image/png" && bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
      const isJpeg = mimeType === "image/jpeg" && bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
      const isWebp = mimeType === "image/webp" && bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
      if (!isPng && !isJpeg && !isWebp) throw new Error("File bukan gambar PNG/JPG/WEBP yang valid.");
      const ext = mimeType === "image/png" ? "png" : mimeType === "image/jpeg" ? "jpg" : "webp";
      const storagePath = `receipts/usd-orders/${orderId}-${randomHex(4)}.${ext}`;
      const { error: uploadError } = await supabase.storage.from(RECEIPT_BUCKET).upload(storagePath, bytes, {
        contentType: mimeType,
        cacheControl: "3600",
        upsert: false,
      });
      if (uploadError) throw new Error(`Gagal mengunggah bukti pembayaran: ${uploadError.message}`);

      const nextMeta = { ...meta, manualReceiptSubmitted: true };
      const { data: updated, error: updateError } = await supabase
        .from("addon_orders")
        .update({
          receipt_path: storagePath,
          manual_payment_status: "submitted",
          buyer_meta: nextMeta,
        })
        .eq("id", orderId)
        .eq("status", "PENDING")
        .eq("receipt_path", "")
        .select("id")
        .maybeSingle();
      if (updateError || !updated) {
        await supabase.storage.from(RECEIPT_BUCKET).remove([storagePath]);
        throw new Error(updateError?.message || "Bukti tidak tersimpan. Order mungkin sudah berubah atau bukti sudah dikirim.");
      }
      const itemList = Array.isArray(order.items)
        ? order.items.map((i: Record<string, unknown>) => `• ${String(i.title ?? i.addon_id ?? "Addon")}`).join("\n")
        : "-";
      const totalVal = Number(order.total_usd ?? 0);
      const feeVal = Number(nextMeta.paypalFeeUsd ?? 0);
      const netVal = Number(nextMeta.netUsd ?? 0);
      const totalText = (provider === "paypal" && feeVal > 0 && netVal > 0)
        ? `$${totalVal.toFixed(2)} (Net $${netVal.toFixed(2)} + Fee $${feeVal.toFixed(2)})`
        : `$${totalVal.toFixed(2)}`;
      const methodLabel = String(order.payment_method || (provider === "paypal" ? "PayPal" : "SociaBuzz"));
      await postDiscord(DISCORD_WEBHOOK, {
        content: `💳 **Bukti Pembayaran Masuk: ${orderId}**`,
        embeds: [{
          title: `Heraclaus Addon Store — ${methodLabel}`,
          color: 16098851,
          fields: [
            { name: "Pembeli", value: `\`${String(order.buyer_gamertag ?? "-")}\` (${String(order.buyer_email ?? "-")})`, inline: false },
            { name: "Item", value: itemList, inline: false },
            { name: "Total", value: totalText, inline: true },
            { name: "Status", value: `${provider.toUpperCase()} — BUKTI DIUNGGAH (MENUNGGU ACC ADMIN)`, inline: true },
          ],
          timestamp: new Date().toISOString(),
        }],
      });
      return jsonResponse({ status: "success", orderId, manualPaymentStatus: "submitted" }, origin);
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

    if (action === "admin_get_data_integrity_report") {
      await requireAdminLogin(data);
      const { data: report, error } = await supabase.rpc("get_data_integrity_report");
      if (error) throw new Error(`Could not load data integrity report: ${error.message}`);
      return jsonResponse({ status: "success", report: report ?? {} }, origin);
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
      const docsUrl = String(data.docs_url ?? "").trim();
      const { data: savedSuite, error: saveSuiteError } = await supabase
        .from("addons")
        .update({
          subtitle: summaryId,
          subtitle_en: summaryEn,
          subtitle_id: summaryId,
          description: descriptionId,
          description_en: descriptionEn,
          description_id: descriptionId,
          docs_url: docsUrl,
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
      const priceIdrInput = Number(raw.price_idr ?? 0);
      const discountPriceIdrInput = Number(raw.discount_price_idr ?? 0);
      const priceUsdRaw = Number(raw.price_usd ?? 0);
      const discountPriceUsdRaw = Number(raw.discount_price_usd ?? 0);
      if (![priceIdrInput, discountPriceIdrInput, priceUsdRaw, discountPriceUsdRaw].every(Number.isFinite) ||
          priceIdrInput < 0 || discountPriceIdrInput < 0 || priceUsdRaw < 0 || discountPriceUsdRaw < 0) {
        throw new Error("Harga IDR dan USD harus berupa angka nol atau lebih.");
      }
      if (!Number.isSafeInteger(Math.round(priceIdrInput)) || !Number.isSafeInteger(Math.round(discountPriceIdrInput)) ||
          priceIdrInput > 2147483647 || discountPriceIdrInput > 2147483647 ||
          priceUsdRaw > 99999999.99 || discountPriceUsdRaw > 99999999.99) {
        throw new Error("Harga addon melebihi batas kolom database atau tidak valid.");
      }
      const priceIdr = Math.round(priceIdrInput);
      const discountPriceIdr = Math.round(discountPriceIdrInput);
      const priceUsdInput = Number(priceUsdRaw.toFixed(2));
      const discountPriceUsdInput = Number(discountPriceUsdRaw.toFixed(2));
      if (addonType === "PAID" && discountPriceIdr > 0 &&
          (priceIdr <= 0 || discountPriceIdr >= priceIdr)) {
        throw new Error("Harga diskon IDR harus lebih rendah dari harga normal IDR. Isi 0 jika tidak ada diskon.");
      }
      if (addonType === "PAID" && discountPriceUsdInput > 0 &&
          (priceUsdInput <= 0 || discountPriceUsdInput >= priceUsdInput)) {
        throw new Error("Harga diskon USD harus lebih rendah dari harga normal USD. Isi 0 jika tidak ada diskon.");
      }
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
        price_idr: addonType === "PAID" ? priceIdr : 0,
        discount_price_idr: addonType === "PAID" ? discountPriceIdr : 0,
        price_usd: addonType === "PAID" ? priceUsdInput : 0,
        discount_price_usd: addonType === "PAID" ? discountPriceUsdInput : 0,
        version: String(raw.version ?? "v1.0").trim() || "v1.0",
        mc_version: String(raw.mc_version ?? "1.21+").trim() || "1.21+",
        image_url: await resolveAddonThumbnail(raw.thumbnail_data_url, raw.image_url, `${id}/product`, "Addon card thumbnail"),
        banner_url: String(raw.banner_url ?? "").trim(),
        download_url: String(raw.download_url ?? "").trim(),
        docs_url: String(raw.docs_url ?? "").trim(),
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

      const orderRows = orders ?? [];
      const memberIds = Array.from(new Set(
        orderRows.map((order) => Number(order.member_id)).filter((id) => Number.isSafeInteger(id) && id > 0),
      ));
      let accessRows: Array<Record<string, unknown>> = [];
      if (memberIds.length) {
        const { data: rows, error: accessError } = await supabase
          .from("member_library")
          .select("member_id, addon_id, source, order_id, revoked_at, revoke_reason, addons(addon_type, is_suite_legacy)")
          .in("member_id", memberIds);
        if (accessError) throw new Error(`Could not load purchased addon access: ${accessError.message}`);
        accessRows = (rows ?? []).map((row) => {
          const addon = row.addons && typeof row.addons === "object"
            ? row.addons as Record<string, unknown>
            : {};
          return {
            member_id: row.member_id,
            addon_id: row.addon_id,
            source: row.source,
            order_id: row.order_id,
            revoked_at: row.revoked_at,
            revoke_reason: row.revoke_reason ?? "",
            addon_type: addon.addon_type ?? "",
            is_suite_legacy: addon.is_suite_legacy === true,
          };
        });
      }

      const orderIds = orderRows.map((order) => String(order.id));
      let accessEvents: Array<Record<string, unknown>> = [];
      if (orderIds.length) {
        const { data: events, error: eventError } = await supabase
          .from("member_library_access_events")
          .select("member_id, addon_id, order_id, action, reason, actor, created_at")
          .in("order_id", orderIds)
          .order("created_at", { ascending: false });
        if (eventError) throw new Error(`Could not load addon access history: ${eventError.message}`);
        accessEvents = (events ?? []) as Array<Record<string, unknown>>;
      }

      const enrichedOrders = orderRows.map((order) => ({
        ...order,
        member_library_access: accessRows.filter((row) =>
          Number(row.member_id) === Number(order.member_id) && String(row.order_id ?? "") === String(order.id)
        ),
        member_library_access_events: accessEvents.filter((event) => String(event.order_id) === String(order.id)),
      }));
      return jsonResponse({ status: "success", orders: enrichedOrders }, origin);
    }

    if (action === "admin_revoke_addon_access" || action === "admin_restore_addon_access") {
      await requireAdminLogin(data);
      const orderId = String(data.orderId ?? "").trim();
      const addonId = String(data.addonId ?? "").trim();
      const reason = String(data.reason ?? "").trim().slice(0, 500);
      const mode = action === "admin_revoke_addon_access" ? "REVOKE" : "RESTORE";

      if (!orderId || !addonId) throw new Error("Order dan addon wajib dipilih.");
      if (!reason) throw new Error("Alasan tindakan wajib diisi.");
      if (reason.length < 5) throw new Error("Alasan minimal 5 karakter.");

      const { data: order, error: orderError } = await supabase
        .from("addon_orders")
        .select("id, member_id, status, payment_provider, fintar_status, fintar_livemode, items")
        .eq("id", orderId)
        .maybeSingle();
      if (orderError || !order) throw new Error("Order tidak ditemukan.");
      if (order.status !== "APPROVED") throw new Error("Akses hanya dapat diubah untuk order yang sudah disetujui.");
      if (!order.member_id) throw new Error("Order ini belum terhubung ke akun member.");

      if (String(order.payment_provider ?? "").toLowerCase() === "fintar") {
        if (
          String(order.fintar_status ?? "").toLowerCase() !== "succeeded" ||
          typeof order.fintar_livemode !== "boolean"
        ) {
          throw new Error("Akses hanya dapat diubah setelah pembayaran Fintar Live/Sandbox terkonfirmasi melalui webhook bertanda tangan.");
        }
      }

      const orderItems = Array.isArray(order.items)
        ? order.items as Array<Record<string, unknown>>
        : [];
      if (!orderItems.some((item) => String(item.addon_id ?? "") === addonId)) {
        throw new Error("Addon tersebut tidak tercatat pada order yang dipilih.");
      }

      const { data: addon, error: addonError } = await supabase
        .from("addons")
        .select("id, addon_type, is_suite_legacy")
        .eq("id", addonId)
        .maybeSingle();
      if (addonError || !addon) throw new Error("Produk addon tidak ditemukan.");
      if (String(addon.addon_type ?? "").toUpperCase() !== "PAID") {
        throw new Error("Fitur ini hanya berlaku untuk addon berbayar.");
      }
      if (addonId === "heraclaus-suite" || addon.is_suite_legacy === true) {
        throw new Error("Admin Suite/produk legacy harus dikelola melalui pencabutan lisensi akun, bukan pencabutan addon biasa.");
      }

      const { data: changeResult, error: changeError } = await supabase.rpc("set_member_addon_access", {
        p_member_id: Number(order.member_id),
        p_addon_id: addonId,
        p_order_id: orderId,
        p_action: mode,
        p_reason: reason,
        p_actor: "admin",
      });
      if (changeError) throw new Error(changeError.message);

      return jsonResponse({
        status: "success",
        action: mode,
        result: changeResult ?? null,
        message: mode === "REVOKE" ? "Akses addon berhasil dicabut." : "Akses addon berhasil dipulihkan.",
      }, origin);
    }

    if (action === "admin_clear_fintar_sandbox_order") {
      await requireAdminLogin(data);
      const orderId = String(data.orderId ?? "").trim();
      const reason = String(data.reason ?? "").trim().slice(0, 500);
      if (!orderId) throw new Error("Order ID wajib diisi.");
      if (reason.length < 5) throw new Error("Alasan pembersihan minimal 5 karakter.");

      const { data: cleared, error: clearError } = await supabase.rpc(
        "clear_fintar_sandbox_order",
        {
          p_order_id: orderId,
          p_reason: reason,
          p_actor: "admin",
        },
      );
      if (clearError) throw new Error(clearError.message);

      return jsonResponse({
        status: "success",
        result: cleared ?? null,
        message: "Data order Fintar Sandbox berhasil dibersihkan. Addon sekarang dapat dibeli kembali.",
      }, origin);
    }

    if (action === "admin_delete_unpaid_addon_order") {
      await requireAdminLogin(data);
      const orderId = String(data.orderId ?? "").trim();
      const reason = String(data.reason ?? "").trim().slice(0, 500);
      if (!orderId) throw new Error("Order ID wajib diisi.");
      if (reason.length < 5) throw new Error("Alasan penghapusan minimal 5 karakter.");

      const { data: order, error: orderError } = await supabase
        .from("addon_orders")
        .select("id, status, currency, payment_provider, receipt_path, voucher_code, total_idr, fintar_payment_request_id, fintar_livemode, fintar_status, fintar_error")
        .eq("id", orderId)
        .maybeSingle();
      if (orderError || !order) throw new Error("Order tidak ditemukan atau sudah pernah dibersihkan.");
      if (!["PENDING", "REJECTED"].includes(String(order.status ?? "").toUpperCase())) {
        throw new Error("Hanya order PENDING/REJECTED yang belum dibayar yang dapat dibersihkan.");
      }
      if (String(order.receipt_path ?? "").trim()) {
        throw new Error("Order sudah memiliki bukti pembayaran. Verifikasi atau tolak bukti tersebut terlebih dahulu.");
      }

      const provider = String(order.payment_provider ?? "manual").toLowerCase();
      let fintarReconciledStatus = "";

      if (provider === "fintar") {
        if (String(order.fintar_status ?? "").toLowerCase() === "succeeded") {
          throw new Error("Pembayaran Fintar sudah succeeded dan tidak boleh dibersihkan sebagai order belum dibayar.");
        }

        const paymentRequestId = String(order.fintar_payment_request_id ?? "").trim();
        if (!paymentRequestId) {
          if (String(order.fintar_status ?? "").toLowerCase() !== "create_failed") {
            throw new Error("Order Fintar belum memiliki payment request ID dan statusnya belum dipastikan gagal dibuat.");
          }
          fintarReconciledStatus = "create_failed";
        } else {
          if (typeof order.fintar_livemode !== "boolean") {
            throw new Error("Mode Fintar order ini tidak diketahui. Order tidak dibersihkan.");
          }
          const fintarMode = order.fintar_livemode ? "live" : "sandbox";
          const fintarKey = getFintarSecretKeyForMode(fintarMode);
          if (!fintarKey) {
            throw new Error(`Fintar ${fintarMode} API key tidak tersedia di Supabase Secrets; status provider tidak dapat direkonsiliasi.`);
          }

          // Reconcile once on explicit admin action. Fintar's retrieve endpoint is
          // authoritative for terminal status; no background polling is performed.
          const providerResponse = await fetch(
            `https://api.fintar.id/v1/transactions/${encodeURIComponent(paymentRequestId)}`,
            {
              method: "GET",
              headers: {
                Authorization: `Bearer ${fintarKey}`,
                Accept: "application/json",
              },
              signal: AbortSignal.timeout(12000),
            },
          );
          const providerRaw = await providerResponse.text();
          let providerTransaction: Record<string, unknown> = {};
          try {
            providerTransaction = providerRaw ? JSON.parse(providerRaw) as Record<string, unknown> : {};
          } catch {
            throw new Error("Respons rekonsiliasi Fintar bukan JSON yang valid. Order tidak dibersihkan.");
          }
          if (!providerResponse.ok) {
            throw new Error(`Fintar menolak pemeriksaan status (HTTP ${providerResponse.status}). Order tidak dibersihkan.`);
          }
          if (
            String(providerTransaction.id ?? "") !== paymentRequestId ||
            String(providerTransaction.external_id ?? "") !== orderId ||
            String(providerTransaction.currency ?? "").toUpperCase() !== "IDR" ||
            Number(providerTransaction.amount) !== Number(order.total_idr) ||
            providerTransaction.livemode !== order.fintar_livemode
          ) {
            throw new Error("Data transaksi Fintar tidak cocok dengan order (ID, nominal, mata uang, atau mode). Order tidak dibersihkan.");
          }

          fintarReconciledStatus = String(providerTransaction.status ?? "").toLowerCase();
          if (!["expired", "failed", "canceled"].includes(fintarReconciledStatus)) {
            const stateMessage = fintarReconciledStatus === "succeeded"
              ? "Fintar sudah mengonfirmasi pembayaran berhasil. Order tidak boleh dihapus."
              : "Pembayaran Fintar masih aktif/belum final. Selesaikan atau tunggu status final sebelum membersihkan order.";
            throw new Error(stateMessage);
          }

          // Save provider's final state conditionally. If a paid webhook wins this
          // race, the update affects no row and cleanup is aborted.
          const { data: reconciledOrder, error: reconcileSaveError } = await supabase
            .from("addon_orders")
            .update({ fintar_status: fintarReconciledStatus, fintar_error: "" })
            .eq("id", orderId)
            .in("status", ["PENDING", "REJECTED"])
            .neq("fintar_status", "succeeded")
            .select("id")
            .maybeSingle();
          if (reconcileSaveError || !reconciledOrder) {
            throw new Error(reconcileSaveError?.message || "Status order berubah saat rekonsiliasi. Muat ulang order dan periksa status pembayaran.");
          }
        }
      }

      const { data: cleanupResult, error: cleanupError } = await supabase.rpc(
        "clear_unpaid_addon_order",
        {
          p_order_id: orderId,
          p_reason: reason,
          p_actor: "admin",
          p_fintar_reconciled_status: fintarReconciledStatus,
        },
      );
      if (cleanupError) throw new Error(cleanupError.message);

      return jsonResponse({
        status: "success",
        result: cleanupResult ?? null,
        message: "Order yang belum dibayar berhasil dibersihkan. Produk kembali tersedia untuk checkout.",
      }, origin);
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

    if (action === "admin_send_invoice_discord") {
      await requireAdminLogin(data);
      const webhookUrl = DISCORD_TESTIMONY_WEBHOOK.trim();
      if (!webhookUrl) {
        throw new Error("Secret DISCORD_TESTIMONY_WEBHOOK belum diatur di Supabase Secrets.");
      }
      if (!/^https:\/\/(canary\.|ptb\.)?discord(app)?\.com\/api\/webhooks\//i.test(webhookUrl)) {
        throw new Error("Format URL DISCORD_TESTIMONY_WEBHOOK tidak valid.");
      }
      const content = String(data.content ?? "").trim().slice(0, 1900);
      const imageBase64 = String(data.imageBase64 ?? "");
      const rawFilename = String(data.filename ?? "invoice.png").replace(/[^a-zA-Z0-9._-]/g, "");
      const filename = rawFilename.endsWith(".png") ? rawFilename : `${rawFilename || "invoice"}.png`;
      if (!imageBase64.startsWith("data:image/png;base64,")) {
        throw new Error("Gambar invoice harus berformat PNG.");
      }
      const b64 = imageBase64.slice("data:image/png;base64,".length);
      const binaryStr = atob(b64);
      if (binaryStr.length > 7 * 1024 * 1024) {
        throw new Error("Ukuran gambar invoice terlalu besar (maks 7 MB).");
      }
      const bytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }
      const formData = new FormData();
      formData.append("payload_json", JSON.stringify({ content }));
      formData.append("files[0]", new Blob([bytes], { type: "image/png" }), filename);

      const dcRes = await fetch(webhookUrl, {
        method: "POST",
        body: formData,
        signal: AbortSignal.timeout(15000),
      });
      if (!dcRes.ok) {
        const errText = await dcRes.text().catch(() => "");
        throw new Error(`Discord webhook menolak pengiriman (HTTP ${dcRes.status}): ${errText.slice(0, 160)}`);
      }
      return jsonResponse({ status: "success", message: "Invoice berhasil dikirim ke Discord!" }, origin);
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

      // Prevent repeated/double approval from incrementing counters more than once.
      if (order.status === "APPROVED" && decision === "APPROVED") {
        return jsonResponse({ status: "success", decision, alreadyProcessed: true }, origin);
      }
      if (order.status !== "PENDING") {
        throw new Error(`Order berstatus ${String(order.status)} dan tidak dapat diproses ulang.`);
      }

      const reviewProvider = String(order.payment_provider ?? "manual").toLowerCase();
      if (reviewProvider === "fintar") {
        if (
          decision === "APPROVED" &&
          (String(order.fintar_status ?? "") !== "succeeded" || typeof order.fintar_livemode !== "boolean")
        ) {
          throw new Error("Pesanan Fintar belum memiliki konfirmasi payment.paid Live/Sandbox yang valid. Jangan ACC berdasarkan redirect browser.");
        }
        if (decision === "REJECTED") {
          throw new Error("Order Fintar tidak dapat ditolak dari panel ini karena event expired/failed masih dapat disusul payment.paid. Cocokkan status final di dashboard Fintar terlebih dahulu.");
        }
      }
      if (reviewProvider === "paypal") {
        const legacyApiOrder = Boolean(String(order.paypal_mode ?? "").trim());
        if (legacyApiOrder) {
          if (decision === "APPROVED" && String(order.paypal_status ?? "").toUpperCase() !== "COMPLETED") {
            throw new Error("PayPal API order lama belum berstatus COMPLETED dari server-side capture.");
          }
          if (decision === "REJECTED") {
            throw new Error("Order PayPal API lama harus direkonsiliasi dari dashboard PayPal sebelum ditolak.");
          }
        } else if (decision === "APPROVED") {
          if (!["submitted", "verified"].includes(String(order.manual_payment_status ?? "")) || !String(order.receipt_path ?? "").trim()) {
            throw new Error("Bukti pembayaran PayPal belum diunggah. Periksa bukti sebelum ACC.");
          }
          if (adminNote.length < 5) {
            throw new Error("Masukkan ID/referensi transaksi PayPal yang sudah diperiksa sebelum ACC.");
          }
          const { error: verificationError } = await supabase.from("addon_orders").update({
            manual_payment_status: "verified",
            manual_payment_reference: adminNote.slice(0, 180),
          }).eq("id", orderId).eq("status", "PENDING");
          if (verificationError) throw new Error(`Could not save PayPal manual verification: ${verificationError.message}`);
        }
      }
      if (reviewProvider === "sociabuzz" && decision === "APPROVED") {
        const isLegacyVerifiedSociaBuzz =
          String(order.manual_payment_status ?? "not_started") === "not_started" &&
          String(order.sociabuzz_status ?? "") === "verified_manually" &&
          String(order.sociabuzz_reference ?? "").trim().length >= 5;
        if (!isLegacyVerifiedSociaBuzz &&
            (!["submitted", "verified"].includes(String(order.manual_payment_status ?? "")) || !String(order.receipt_path ?? "").trim())) {
          throw new Error("Bukti pembayaran SociaBuzz belum diunggah. Periksa bukti sebelum ACC.");
        }
        if (adminNote.length < 5) {
          throw new Error("Masukkan ID/referensi transaksi SociaBuzz yang sudah diverifikasi secara manual sebelum ACC.");
        }
        const verificationUpdate: Record<string, unknown> = {
          sociabuzz_status: "verified_manually",
          sociabuzz_reference: adminNote.slice(0, 180),
        };
        if (!isLegacyVerifiedSociaBuzz) {
          verificationUpdate.manual_payment_status = "verified";
          verificationUpdate.manual_payment_reference = adminNote.slice(0, 180);
        }
        const { error: verificationError } = await supabase.from("addon_orders").update(verificationUpdate)
          .eq("id", orderId).eq("status", "PENDING");
        if (verificationError) throw new Error(`Could not save SociaBuzz verification reference: ${verificationError.message}`);
      }
      if (reviewProvider === "paypal" && !String(order.paypal_mode ?? "").trim() && decision === "REJECTED") {
        const { error: manualRejectStatusError } = await supabase.from("addon_orders").update({
          manual_payment_status: "rejected",
        }).eq("id", orderId).eq("status", "PENDING");
        if (manualRejectStatusError) throw new Error(`Could not mark PayPal proof as rejected: ${manualRejectStatusError.message}`);
      }

      if (decision === "APPROVED") {
        let memberId = order.member_id ? Number(order.member_id) : null;
        if (!memberId) {
          const { data: matchingMembers, error: memberLookupError } = await supabase
            .from("members")
            .select("id")
            .ilike("email", String(order.buyer_email).trim())
            .order("created_at", { ascending: true })
            .limit(2);
          if (memberLookupError) throw new Error(`Could not find buyer account: ${memberLookupError.message}`);
          if ((matchingMembers ?? []).length > 1) {
            throw new Error("Ada lebih dari satu akun dengan email pembeli ini. Rapikan data akun terlebih dahulu sebelum ACC order agar kepemilikan tidak masuk ke akun yang salah.");
          }
          const found = matchingMembers?.[0] ?? null;
          if (found) {
            memberId = Number(found.id);
          } else {
            const meta = (order.buyer_meta ?? {}) as Record<string, unknown>;
            const fallbackKey = String(meta.passwordHash || await hashPassword(`HRC-${randomHex(4)}`));
            const { data: created, error: cErr } = await supabase
              .from("members")
              .insert({
                gamertag: order.buyer_gamertag,
                email: String(order.buyer_email).toLowerCase(),
                discord: order.buyer_discord || "-",
                portal_key: fallbackKey,
                status: "APPROVED",
                // Every new account starts FREE. It is promoted only after a signed
                // Admin Suite license has been generated successfully below.
                account_tier: "FREE",
                receipt_path: order.receipt_path || "",
              })
              .select("id")
              .single();
            if (cErr) throw new Error(`Gagal membuat akun pembeli: ${cErr.message}`);
            memberId = Number(created.id);
          }
        }

        const items = Array.isArray(order.items) ? (order.items as Array<Record<string, unknown>>) : [];
        const grantsSuite = items.some((item) => Boolean(item.is_suite_legacy));

        // Generate/verify the Suite license before granting purchased library rows.
        // Never mark an account Licensed when license signing is unavailable.
        if (grantsSuite) {
          const { data: mRow, error: memberReadError } = await supabase
            .from("members")
            .select("gamertag, addon_license")
            .eq("id", memberId)
            .maybeSingle();
          if (memberReadError || !mRow) throw new Error("Member account for this Suite order was not found.");
          let lic = String(mRow.addon_license ?? "");
          if (!lic.startsWith("HERA2.")) {
            lic = await generateAddonLicense(String(mRow.gamertag ?? order.buyer_gamertag));
          }
          if (!lic.startsWith("HERA2.")) throw new Error("Could not create a valid Admin Suite license. Check HERA_LICENSE_RSA_PRIVATE_PKCS8_B64.");
          const { error: tierError } = await supabase
            .from("members")
            .update({ account_tier: "SUITE", status: "APPROVED", addon_license: lic })
            .eq("id", memberId);
          if (tierError) throw new Error(tierError.message);
        }

        // Grant every item, increment per-product counters, and mark the order
        // APPROVED in one locked database transaction. This is safe against a
        // double-click or two concurrent admin requests.
        const { data: approvalResult, error: approvalError } = await supabase.rpc(
          "approve_addon_order_with_entitlements",
          {
            p_order_id: orderId,
            p_member_id: memberId,
            p_admin_note: adminNote,
          },
        );
        if (approvalError) throw new Error(`Could not approve addon order: ${approvalError.message}`);
        if (approvalResult && typeof approvalResult === "object" && approvalResult.already_processed === true) {
          return jsonResponse({ status: "success", decision, alreadyProcessed: true }, origin);
        }

        // Best-effort email notification
        try {
          const itemList = items.map((i) => `• ${i.title}`).join("\n");
          await sendEmail(
            String(order.buyer_email),
            `Order ${orderId} Disetujui — Heraclaus Digital`,
            `Halo ${order.buyer_gamertag},\n\nPembayaran untuk order ${orderId} telah disetujui!\nAddon berikut sudah otomatis masuk ke Library akun kamu:\n${itemList}\n\nLogin ke dashboard: ${CLIENT_PORTAL_URL}`,
            null,
            "payment_approval",
          );
        } catch (mailErr) {
          console.error("Order approval email skipped:", mailErr);
        }
      } else {
        const { data: rejectResult, error: rejectError } = await supabase.rpc(
          "reject_addon_order_and_release_voucher",
          {
            p_order_id: orderId,
            p_admin_note: adminNote,
          },
        );
        if (rejectError) throw new Error(`Could not reject addon order: ${rejectError.message}`);
        if (rejectResult && typeof rejectResult === "object" && rejectResult.already_processed === true) {
          return jsonResponse({ status: "success", decision, alreadyProcessed: true }, origin);
        }
      }

      return jsonResponse({ status: "success", decision }, origin);
    }


    // ---- Voucher & Diskon ----
    if (action === "validate_voucher") {
      const code = String(data.code ?? "").trim().toUpperCase();
      const subtotalIdr = Math.max(0, Number(data.subtotalIdr ?? 0));
      const subtotalUsd = Math.max(0, Number(data.subtotalUsd ?? 0));
      const currency = String(data.currency ?? "IDR").toUpperCase() === "USD" ? "USD" : "IDR";
      const addonIds = Array.isArray(data.addonIds) ? Array.from(new Set(data.addonIds.map((id: unknown) => String(id).trim()).filter(Boolean))) : [];
      if (!addonIds.length) throw new Error("Pilih addon sebelum menggunakan voucher.");
      const { data: addonRows, error: addonError } = await supabase.from("addons")
        .select("id, price_idr, discount_price_idr, price_usd, discount_price_usd, addon_type, is_active")
        .in("id", addonIds).eq("is_active", true);
      if (addonError) throw new Error(addonError.message);
      const cartItems = (addonRows ?? []).map((addon) => {
        const baseIdr = Number(addon.price_idr ?? 0);
        const discountedIdr = Number(addon.discount_price_idr ?? 0);
        const baseUsd = Number(addon.price_usd ?? 0);
        const discountedUsd = Number(addon.discount_price_usd ?? 0);
        return {
          addonId: String(addon.id),
          priceIdr: String(addon.addon_type || "").toUpperCase() === "FREE" ? 0 : (discountedIdr > 0 && discountedIdr < baseIdr ? discountedIdr : baseIdr),
          priceUsd: String(addon.addon_type || "").toUpperCase() === "FREE" ? 0 : (discountedUsd > 0 && discountedUsd < baseUsd ? discountedUsd : baseUsd),
        };
      });
      if (cartItems.length !== addonIds.length) throw new Error("Salah satu addon di keranjang sudah tidak tersedia.");
      const res = await evaluateVoucher(code, subtotalIdr, subtotalUsd, currency, String(data.language ?? "id"), cartItems);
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
      if (idrRaw > 9999999999.99 || usdRaw > 9999999999.99 ||
          minIdrRaw > 2147483647 || minUsdRaw > 9999999999.99) {
        throw new Error("Nilai voucher melebihi batas kolom database.");
      }
      const maxUsesRaw = Number(raw.max_uses ?? 0);
      if (!Number.isSafeInteger(maxUsesRaw) || maxUsesRaw < 0 || maxUsesRaw > 2147483647) {
        throw new Error("Batas penggunaan voucher harus berupa bilangan bulat yang valid.");
      }
      const idrValue = discountType === "PERCENT" ? idrRaw : Math.round(idrRaw);
      const usdValue = discountType === "PERCENT" ? usdRaw : Number(usdRaw.toFixed(2));
      const minIdr = Math.round(minIdrRaw);
      const minUsd = Number(minUsdRaw.toFixed(2));
      const expiryDate = raw.expires_at ? new Date(String(raw.expires_at)) : null;
      if (expiryDate && !Number.isFinite(expiryDate.getTime())) throw new Error("Tanggal kedaluwarsa voucher tidak valid.");
      const expiresAt = expiryDate ? expiryDate.toISOString() : null;
      const requestedScope = String(raw.scope_type ?? "ALL").toUpperCase();
      if (requestedScope !== "ALL" && requestedScope !== "SPECIFIC") {
        throw new Error("Jenis cakupan voucher tidak valid.");
      }
      const scopeType = requestedScope;
      const addonIds = Array.isArray(raw.addon_ids)
        ? Array.from(new Set(raw.addon_ids.map((id: unknown) => String(id).trim()).filter(Boolean)))
        : [];
      if (scopeType === "SPECIFIC") {
        if (!addonIds.length) throw new Error("Pilih minimal satu addon untuk voucher khusus.");
        const { data: scopedAddons, error: scopedError } = await supabase.from("addons").select("id").in("id", addonIds).eq("is_active", true);
        if (scopedError) throw new Error(scopedError.message);
        if ((scopedAddons ?? []).length !== addonIds.length) throw new Error("Satu atau beberapa addon pilihan tidak aktif atau tidak ditemukan.");
      }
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
        scope_type: scopeType,
        addon_ids: scopeType === "SPECIFIC" ? addonIds : [],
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
