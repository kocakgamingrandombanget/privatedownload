import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.1";
import sanitizeHtml from "npm:sanitize-html@2.18.2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_API_ENDPOINT = `${SUPABASE_URL.replace(/\/+$/, "")}/functions/v1/api`;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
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
const FINTAR_ADMIN_FEE_RATE = 0.025;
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
const ADDON_RELEASE_GITHUB_TOKEN = Deno.env.get("ADDON_RELEASE_GITHUB_TOKEN") ?? "";
const ADDON_RELEASE_ASSETS_REPOSITORY =
  (Deno.env.get("ADDON_RELEASE_ASSETS_REPOSITORY") ?? "kocakgamingrandombanget/heraclaus-addon-assets").trim();
const ADDON_RELEASE_DOWNLOAD_SECRET =
  Deno.env.get("ADDON_RELEASE_DOWNLOAD_SECRET") ?? ADMIN_SUITE_BUILD_CALLBACK_SECRET;
const NPC_ASSETS_GITHUB_TOKEN = Deno.env.get("NPC_ASSETS_GITHUB_TOKEN") ?? "";
const NPC_ASSETS_REPOSITORY =
  (Deno.env.get("NPC_ASSETS_REPOSITORY") ?? "kocakgamingrandombanget/heraclaus-npc-assets").trim();
const NPC_PROCESSING_CALLBACK_SECRET = Deno.env.get("NPC_PROCESSING_CALLBACK_SECRET") ?? "";
const NPC_PREVIEW_DOWNLOAD_SECRET = Deno.env.get("NPC_PREVIEW_DOWNLOAD_SECRET") ?? "";
const NPC_SOURCE_MAX_BYTES = 100 * 1024 * 1024;
const ADMIN_SUITE_GITHUB_REF = Deno.env.get("ADMIN_SUITE_GITHUB_REF") ?? "main";
const ADMIN_SUITE_V2_SOURCE_UPLOAD_BUCKET = "admin-suite-v2-source-uploads";
const ADMIN_SUITE_V2_IMPORT_WORKFLOW = "import-admin-suite-v2-source.yml";
const ADMIN_SUITE_V2_BUILD_WORKFLOW = "build-admin-suite-v2-personal.yml";
function compareAdminSuiteVersions(left: unknown, right: unknown): number {
  const parse = (value: unknown): number[] | null => {
    const match = String(value ?? "").trim().match(/^v?(\d+)\.(\d+)\.(\d+)$/i);
    return match ? match.slice(1).map(Number) : null;
  };
  const a = parse(left), b = parse(right);
  if (!a && !b) return 0;
  if (!a) return -1;
  if (!b) return 1;
  for (let index = 0; index < 3; index++) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
}

function isAdminSuiteReleaseUnavailable(version: unknown): boolean {
  const match = String(version ?? "").trim().match(/^v?(\d+)\.(\d+)(?:\.(\d+))?$/i);
  if (!match) return false;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  return major < 1 || (major === 1 && minor <= 66);
}



const DISCORD_WEBHOOK = Deno.env.get("DISCORD_WEBHOOK") ?? "";
const DISCORD_WEBHOOK_UPDATE = Deno.env.get("DISCORD_WEBHOOK_UPDATE") ?? "";
const DISCORD_WEBHOOK_RELEASE = Deno.env.get("DISCORD_WEBHOOK_RELEASE") ?? "";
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
const ADDON_RELEASE_FILE_BUCKET = "addon-release-files";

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

function npcPreviewTextResponse(message: string, status: number, origin: string | null): Response {
  return new Response(message, {
    status,
    headers: {
      ...corsHeaders(origin),
      "Cache-Control": "private, no-store, max-age=0",
      "Referrer-Policy": "no-referrer",
    },
  });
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
  const keyBuffer = new ArrayBuffer(keyBytes.byteLength);
  new Uint8Array(keyBuffer).set(keyBytes);
  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    keyBuffer,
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



async function dispatchAdminSuiteV2Workflow(workflow: string, inputs: Record<string, string>): Promise<void> {
  if (!ADMIN_SUITE_GITHUB_TOKEN || !ADMIN_SUITE_GITHUB_REPOSITORY || !ADMIN_SUITE_BUILD_CALLBACK_SECRET) {
    throw new Error("Admin Suite v2 GitHub Actions belum dikonfigurasi.");
  }
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(ADMIN_SUITE_GITHUB_REPOSITORY)) {
    throw new Error("Konfigurasi repository GitHub Admin Suite tidak valid.");
  }
  const endpoint = "https://api.github.com/repos/" + ADMIN_SUITE_GITHUB_REPOSITORY +
    "/actions/workflows/" + encodeURIComponent(workflow) + "/dispatches";
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": "Bearer " + ADMIN_SUITE_GITHUB_TOKEN,
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      "User-Agent": "Heradigital-AdminSuite-v2",
    },
    body: JSON.stringify({ ref: ADMIN_SUITE_GITHUB_REF, inputs }),
    signal: AbortSignal.timeout(20000),
  });
  if (response.status !== 204) {
    throw new Error("GitHub workflow " + workflow + " gagal dijalankan (" + response.status + "): " + (await response.text()).slice(0, 500));
  }
}

type AdminSuiteV2StableApiTarget = {
  minecraftVersion: string;
  serverVersion: string;
  serverUiVersion: string;
  detectedAt: string;
  source: string;
};

function normalizeExactBedrockVersion(value: unknown): string | null {
  const match = String(value ?? "").trim().match(/^(\d+)\.(\d+)(?:\.(\d+))?$/);
  if (!match) return null;
  // Bedrock/npm stable metadata may omit the patch component (for example 26.71).
  // The source publication contract stores every target as an exact X.Y.Z value.
  return match[1] + "." + match[2] + "." + (match[3] ?? "0");
}

function isValidBedrockVersion(value: unknown): boolean {
  return normalizeExactBedrockVersion(value) !== null;
}

function parseBedrockStableBetaPackageVersion(value: unknown): { apiVersion: string; minecraftVersion: string } | null {
  const match = String(value ?? "").trim().match(/^(\d+\.\d+\.\d+)-beta\.\d+\.(\d+\.\d+(?:\.\d+)?)-stable$/i);
  const minecraftVersion = match ? normalizeExactBedrockVersion(match[2]) : null;
  return match && minecraftVersion ? { apiVersion: match[1], minecraftVersion } : null;
}

async function getLatestBedrockStableBetaApiTarget(): Promise<AdminSuiteV2StableApiTarget> {
  const fetchBetaTag = async (packageName: string): Promise<string> => {
    const url = "https://registry.npmjs.org/" + encodeURIComponent(packageName) + "?fields=dist-tags";
    const response = await fetch(url, {
      headers: { "Accept": "application/json" },
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error("Tidak dapat membaca metadata npm " + packageName + " (" + response.status + ").");
    const metadata = await response.json() as { "dist-tags"?: Record<string, unknown> };
    const beta = String(metadata?.["dist-tags"]?.beta ?? "").trim();
    if (!beta) throw new Error("Tag Beta untuk " + packageName + " tidak tersedia.");
    return beta;
  };

  const [serverVersion, serverUiVersion] = await Promise.all([
    fetchBetaTag("@minecraft/server"),
    fetchBetaTag("@minecraft/server-ui"),
  ]);
  const server = parseBedrockStableBetaPackageVersion(serverVersion);
  const serverUi = parseBedrockStableBetaPackageVersion(serverUiVersion);
  if (!server || !serverUi) {
    throw new Error("Tag Beta Script API tidak berformat rilis Minecraft Stable (-stable); Preview/RC ditolak.");
  }
  if (server.minecraftVersion !== serverUi.minecraftVersion) {
    throw new Error("Target Minecraft Stable pada @minecraft/server dan @minecraft/server-ui tidak cocok.");
  }

  return {
    minecraftVersion: server.minecraftVersion,
    serverVersion,
    serverUiVersion,
    detectedAt: new Date().toISOString(),
    source: "npm dist-tags.beta (@minecraft/server + @minecraft/server-ui; suffix -stable)",
  };
}

async function signAdminSuiteV2Download(buildId: string, expires: number): Promise<string> {
  if (!ADMIN_SUITE_BUILD_CALLBACK_SECRET) throw new Error("Download signing is not configured.");
  const message = "ADMIN_SUITE_V2|" + buildId + "|" + expires;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(ADMIN_SUITE_BUILD_CALLBACK_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
  return bytesToBase64Url(signature);
}

async function createAdminSuiteV2DownloadLink(baseUrl: string, buildId: string): Promise<string> {
  const expires = Math.floor(Date.now() / 1000) + 900;
  const signature = await signAdminSuiteV2Download(buildId, expires);
  const link = new URL(baseUrl);
  link.searchParams.set("action", "download_admin_suite_v2_build");
  link.searchParams.set("buildId", buildId);
  link.searchParams.set("expires", String(expires));
  link.searchParams.set("sig", signature);
  return link.toString();
}

function getAddonReleaseGitHubConfig(): { token: string; repository: string } {
  const token = ADDON_RELEASE_GITHUB_TOKEN;
  const repository = ADDON_RELEASE_ASSETS_REPOSITORY;
  if (!token) throw new Error("Private addon asset storage is not configured: ADDON_RELEASE_GITHUB_TOKEN is missing.");
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new Error("Private addon asset repository configuration is invalid.");
  }
  return { token, repository };
}

function addonReleaseGitHubHeaders(accept = "application/vnd.github+json"): Record<string, string> {
  const { token } = getAddonReleaseGitHubConfig();
  return {
    Authorization: "Bearer " + token,
    Accept: accept,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "Heradigital-PrivateAddonReleaseAssets",
  };
}

function getNpcAssetsGitHubConfig(): { token: string; repository: string } {
  if (!NPC_ASSETS_GITHUB_TOKEN) throw new Error("NPC private asset storage is not configured: NPC_ASSETS_GITHUB_TOKEN is missing.");
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(NPC_ASSETS_REPOSITORY)) {
    throw new Error("NPC private asset repository configuration is invalid.");
  }
  return { token: NPC_ASSETS_GITHUB_TOKEN, repository: NPC_ASSETS_REPOSITORY };
}

function npcAssetsGitHubHeaders(accept = "application/vnd.github+json"): Record<string, string> {
  const { token } = getNpcAssetsGitHubConfig();
  return {
    Authorization: "Bearer " + token,
    Accept: accept,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "Heradigital-NPCPreview-PrivateAssets",
  };
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  if (!secret) throw new Error("HMAC secret is not configured.");
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
  return Array.from(signature, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function signNpcPreviewDownload(packageId: string, role: "admin" | "member" | "public", memberId: number, expires: number): Promise<string> {
  const message = "NPC_PREVIEW|" + packageId + "|" + role + "|" + memberId + "|" + expires;
  const signature = await hmacSha256Hex(NPC_PREVIEW_DOWNLOAD_SECRET, message);
  return bytesToBase64Url(Uint8Array.from(signature.match(/.{2}/g) ?? [], (byte) => parseInt(byte, 16)));
}

async function createNpcPreviewDownloadLink(packageId: string, role: "admin" | "member" | "public", memberId: number): Promise<string> {
  const expires = Math.floor(Date.now() / 1000) + 300;
  const signature = await signNpcPreviewDownload(packageId, role, memberId, expires);
  const link = new URL(SUPABASE_API_ENDPOINT);
  link.searchParams.set("action", "download_npc_preview_asset");
  link.searchParams.set("packageId", packageId);
  link.searchParams.set("role", role);
  link.searchParams.set("memberId", String(memberId));
  link.searchParams.set("expires", String(expires));
  link.searchParams.set("sig", signature);
  return link.toString();
}

function normalizeNpcSourceAssetName(fileName: string): string {
  const extension = fileName.toLowerCase().match(/\.(mcaddon|mcpack|zip)$/)?.[1];
  if (!extension) throw new Error("NPC package must be a .mcaddon, .mcpack, or .zip file.");
  const stem = fileName.slice(0, fileName.length - extension.length - 1)
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, 150);
  return (stem || "npc-source") + "." + extension;
}

async function cleanupNpcGitHubRelease(repository: string, releaseId: number): Promise<void> {
  try {
    const headers = npcAssetsGitHubHeaders();
    const endpoint = "https://api.github.com/repos/" + repository + "/releases/" + releaseId;
    const response = await fetch(endpoint, { headers, signal: AbortSignal.timeout(12000) });
    if (response.ok) {
      const release = await response.json() as Record<string, unknown>;
      const assets = Array.isArray(release.assets) ? release.assets as Array<Record<string, unknown>> : [];
      for (const asset of assets) {
        const assetId = Number(asset.id);
        if (Number.isSafeInteger(assetId) && assetId > 0) {
          await fetch("https://api.github.com/repos/" + repository + "/releases/assets/" + assetId, {
            method: "DELETE", headers, signal: AbortSignal.timeout(12000),
          }).catch(() => null);
        }
      }
    }
    await fetch(endpoint, { method: "DELETE", headers, signal: AbortSignal.timeout(12000) }).catch(() => null);
  } catch (error) {
    console.error("Could not clean up incomplete private NPC source release:", String(error).slice(0, 300));
  }
}

async function uploadNpcPreviewSourceAsset(
  req: Request,
  originalFileName: string,
  expectedSize: number,
  origin: string | null,
  addonId = "",
): Promise<Response> {
  const { repository } = getNpcAssetsGitHubConfig();
  if (!req.body) throw new Error("NPC package upload body is empty.");
  const contentLength = Number(req.headers.get("content-length") ?? 0);
  if (contentLength > 0 && contentLength !== expectedSize) {
    throw new Error("NPC package request size does not match the selected file size.");
  }

  const headers = npcAssetsGitHubHeaders();
  const repoResponse = await fetch("https://api.github.com/repos/" + repository, {
    headers, signal: AbortSignal.timeout(10000),
  });
  if (!repoResponse.ok) throw new Error("Private NPC asset repository is inaccessible (HTTP " + repoResponse.status + ").");
  const repoInfo = await repoResponse.json() as Record<string, unknown>;
  if (repoInfo.private !== true) throw new Error("NPC source repository must remain private. Upload was stopped.");

  // workflow_dispatch only works when this workflow file exists on the repository's
  // default branch. Preflight it before creating a source Release or a database job,
  // so an unmerged worker PR cannot leave an uploaded package stranded in PROCESSING.
  const workflowResponse = await fetch(
    "https://api.github.com/repos/" + repository + "/actions/workflows/process-npc-addon.yml",
    { headers, signal: AbortSignal.timeout(10000) },
  );
  if (!workflowResponse.ok) {
    throw new Error(
      "NPC processing is not enabled yet: process-npc-addon.yml must exist on the private asset repository's default branch before uploads can be accepted.",
    );
  }
  const workflowInfo = await workflowResponse.json() as Record<string, unknown>;
  if (String(workflowInfo.path ?? "") !== ".github/workflows/process-npc-addon.yml" ||
      String(workflowInfo.state ?? "") !== "active") {
    throw new Error("NPC processing workflow is not active on the private asset repository's default branch.");
  }

  // Buffer the bounded upload before sending it to GitHub. The release asset
  // endpoint requires a known Content-Length; streamed bodies may use chunked
  // transfer framing and be rejected by GitHub.
  const reader = req.body.getReader();
  const sourceBytes = new Uint8Array(expectedSize);
  let receivedBytes = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      if (!part.value) continue;
      receivedBytes += part.value.byteLength;
      if (receivedBytes > expectedSize || receivedBytes > NPC_SOURCE_MAX_BYTES) {
        throw new Error("NPC package exceeded the 100 MB upload limit.");
      }
      sourceBytes.set(part.value, receivedBytes - part.value.byteLength);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    try { reader.releaseLock(); } catch { /* already released */ }
    throw error;
  }
  try { reader.releaseLock(); } catch { /* already released */ }
  if (receivedBytes !== expectedSize) {
    throw new Error("Received NPC package size does not match the declared size.");
  }
  const validZip = sourceBytes[0] === 0x50 && sourceBytes[1] === 0x4b &&
    ((sourceBytes[2] === 0x03 && sourceBytes[3] === 0x04) ||
     (sourceBytes[2] === 0x05 && sourceBytes[3] === 0x06) ||
     (sourceBytes[2] === 0x07 && sourceBytes[3] === 0x08));
  if (!validZip) {
    throw new Error("NPC source must be a valid ZIP-based .mcaddon or .zip package.");
  }

  const assetName = normalizeNpcSourceAssetName(originalFileName);
  const jobId = crypto.randomUUID();
  const releaseTag = "npc-source-" + jobId;
  const releaseResponse = await fetch("https://api.github.com/repos/" + repository + "/releases", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      tag_name: releaseTag,
      name: "Private NPC source " + jobId,
      body: "Private original NPC addon source. Do not publish or move this binary to Supabase Storage.",
      draft: false,
      prerelease: true,
      make_latest: "false",
    }),
    signal: AbortSignal.timeout(15000),
  });
  const releaseRaw = await releaseResponse.text();
  let release: Record<string, unknown> = {};
  try { release = releaseRaw ? JSON.parse(releaseRaw) as Record<string, unknown> : {}; } catch { release = {}; }
  if (!releaseResponse.ok || !Number.isSafeInteger(Number(release.id)) || typeof release.upload_url !== "string") {
    await reader.cancel().catch(() => {});
    try { reader.releaseLock(); } catch { /* already released */ }
    throw new Error("GitHub could not create the private NPC source release (HTTP " + releaseResponse.status + ").");
  }
  const releaseId = Number(release.id);

  try {
    const uploadTemplate = String(release.upload_url).replace(/\{\?name,label\}$/, "");
    const uploadEndpoint = new URL(uploadTemplate);
    if (uploadEndpoint.protocol !== "https:" || uploadEndpoint.hostname !== "uploads.github.com" ||
        uploadEndpoint.username || uploadEndpoint.password) {
      throw new Error("GitHub returned an untrusted NPC upload endpoint.");
    }
    uploadEndpoint.searchParams.set("name", assetName);

    const assetResponse = await fetch(uploadEndpoint.toString(), {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/octet-stream" },
      // A byte array has a deterministic length; avoid chunked transfer and
      // manually setting Content-Length on a ReadableStream.
      body: sourceBytes,
      signal: AbortSignal.timeout(110000),
    });
    const assetRaw = await assetResponse.text();
    let asset: Record<string, unknown> = {};
    try { asset = assetRaw ? JSON.parse(assetRaw) as Record<string, unknown> : {}; } catch { asset = {}; }
    const assetDigest = String(asset.digest ?? "").toLowerCase();
    if (!assetResponse.ok || !Number.isSafeInteger(Number(asset.id)) ||
        String(asset.state ?? "") !== "uploaded" || Number(asset.size) !== expectedSize ||
        String(asset.name ?? "") !== assetName || !/^sha256:[a-f0-9]{64}$/.test(assetDigest)) {
      const githubAssetError = assetRaw.replace(/[\\r\\n\\t]+/g, " ").slice(0, 1200);
      console.error("NPC source asset upload rejected by GitHub:", assetResponse.status, githubAssetError);
      throw new Error(
        "GitHub could not verify the private NPC source asset (HTTP " + assetResponse.status + "). " +
        (githubAssetError ? "GitHub response: " + githubAssetError : "GitHub returned an empty error response."),
      );
    }

    const sourceSha256 = assetDigest.slice("sha256:".length);
    if (addonId) {
      const { data: linkedAddon, error: linkedAddonError } = await supabase.from("addons").select("id").eq("id", addonId).maybeSingle();
      if (linkedAddonError || !linkedAddon) throw new Error("Addon produk untuk preview tidak ditemukan.");
    }
    const { data: packageRow, error: insertError } = await supabase.from("npc_preview_packages").insert({
      addon_id: addonId || null,
      source_file_name: assetName,
      source_file_size: expectedSize,
      source_sha256: sourceSha256,
      source_repository: repository,
      source_release_id: releaseId,
      source_release_tag: releaseTag,
      source_asset_id: Number(asset.id),
      source_asset_name: assetName,
      status: "PROCESSING",
      created_by: "admin",
      updated_at: new Date().toISOString(),
    }).select("id").single();
    if (insertError || !packageRow) throw new Error("Could not create NPC preview processing record: " + (insertError?.message ?? "unknown database error"));

    const dispatchResponse = await fetch(
      "https://api.github.com/repos/" + repository + "/actions/workflows/process-npc-addon.yml/dispatches",
      {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          ref: "main",
          inputs: { source_release_tag: releaseTag, source_asset_name: assetName, processing_job_id: packageRow.id },
        }),
        signal: AbortSignal.timeout(15000),
      },
    );
    if (!dispatchResponse.ok) {
      const dispatchError = (await dispatchResponse.text()).slice(0, 500);
      await supabase.from("npc_preview_packages").update({
        status: "FAILED",
        validation_issues: [{ code: "WORKFLOW_DISPATCH_FAILED", message: "Private processing workflow could not be started.", archivePath: "" }],
        validation_summary: { dispatchHttpStatus: dispatchResponse.status },
        processed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }).eq("id", packageRow.id).eq("status", "PROCESSING");
      console.error("NPC preview workflow dispatch failed:", dispatchResponse.status, dispatchError);
      return jsonResponse({
        status: "error",
        message: "Source tersimpan privat, tetapi workflow pemrosesan gagal dimulai. Paket ditandai FAILED.",
        packageId: packageRow.id,
      }, origin, 502);
    }

    return jsonResponse({
      status: "success",
      packageId: packageRow.id,
      statusCode: "PROCESSING",
      sourceFileName: assetName,
      sourceSha256,
      message: "Paket NPC tersimpan privat dan sedang dianalisis.",
    }, origin);
  } catch (error) {
    await cleanupNpcGitHubRelease(repository, releaseId);
    throw error;
  } finally {
    try { reader.releaseLock(); } catch { /* already released */ }
  }
}

async function signAddonReleaseDownload(releaseId: string, memberId: number, expires: number): Promise<string> {
  if (!ADDON_RELEASE_DOWNLOAD_SECRET) throw new Error("Addon release download signing is not configured.");
  const message = "REGULAR_ADDON_RELEASE|" + releaseId + "|" + memberId + "|" + expires;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(ADDON_RELEASE_DOWNLOAD_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
  return bytesToBase64Url(signature);
}

async function createAddonReleaseDownloadLink(baseUrl: string, releaseId: string, memberId: number): Promise<string> {
  const expires = Math.floor(Date.now() / 1000) + 300;
  const signature = await signAddonReleaseDownload(releaseId, memberId, expires);
  const link = new URL(baseUrl);
  link.searchParams.set("action", "download_addon_release_file");
  link.searchParams.set("releaseId", releaseId);
  link.searchParams.set("memberId", String(memberId));
  link.searchParams.set("expires", String(expires));
  link.searchParams.set("sig", signature);
  return link.toString();
}

function normalizeAddonGitHubAssetName(fileName: string): string {
  const match = fileName.toLowerCase().match(/\.(mcpack|mcaddon)$/);
  if (!match) throw new Error("Format upload harus .mcpack atau .mcaddon.");
  const extension = match[1];
  const originalStem = fileName.slice(0, fileName.length - extension.length - 1);
  const safeStem = originalStem
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, 140);
  return (safeStem || "addon-release") + "." + extension;
}

async function cleanupAddonGitHubRelease(repository: string, releaseId: number): Promise<void> {
  const headers = addonReleaseGitHubHeaders();
  try {
    const endpoint = "https://api.github.com/repos/" + repository + "/releases/" + releaseId;
    const releaseResponse = await fetch(endpoint, { headers, signal: AbortSignal.timeout(12000) });
    if (releaseResponse.ok) {
      const release = await releaseResponse.json() as Record<string, unknown>;
      const assets = Array.isArray(release.assets) ? release.assets as Array<Record<string, unknown>> : [];
      for (const asset of assets) {
        const assetId = Number(asset.id);
        if (!Number.isSafeInteger(assetId) || assetId <= 0) continue;
        await fetch("https://api.github.com/repos/" + repository + "/releases/assets/" + assetId, {
          method: "DELETE",
          headers,
          signal: AbortSignal.timeout(12000),
        }).catch(() => null);
      }
    }
    await fetch(endpoint, {
      method: "DELETE",
      headers,
      signal: AbortSignal.timeout(12000),
    }).catch(() => null);
  } catch (error) {
    console.error("Could not clean up an incomplete private addon release:", String(error).slice(0, 300));
  }
}

async function uploadAddonReleaseAsset(
  req: Request,
  addonId: string,
  originalFileName: string,
  expectedSize: number,
  origin: string | null,
): Promise<Response> {
  const { repository } = getAddonReleaseGitHubConfig();
  if (!req.body) throw new Error("Upload body is empty.");
  const { data: addon, error: addonError } = await supabase
    .from("addons").select("id").eq("id", addonId).maybeSingle();
  if (addonError || !addon) throw new Error("Addon tidak ditemukan di Library.");

  const contentLength = Number(req.headers.get("content-length") ?? 0);
  if (contentLength > 0 && contentLength !== expectedSize) {
    throw new Error("Ukuran request tidak cocok dengan ukuran file yang dipilih.");
  }

  const githubHeaders = addonReleaseGitHubHeaders();
  const repoResponse = await fetch("https://api.github.com/repos/" + repository, {
    headers: githubHeaders,
    signal: AbortSignal.timeout(10000),
  });
  if (!repoResponse.ok) {
    throw new Error("GitHub private asset repository tidak dapat diakses (HTTP " + repoResponse.status + "). Periksa token dan izin repository.");
  }
  const repoInfo = await repoResponse.json() as Record<string, unknown>;
  if (repoInfo.private !== true) {
    throw new Error("Repository aset addon harus berstatus private. Upload dibatalkan.");
  }

  // Read only the first ZIP signature bytes before creating the private Release.
  // The remaining body is forwarded as a stream and never buffered as one file.
  const reader = req.body.getReader();
  const initialChunks: Uint8Array[] = [];
  const headerBytes = new Uint8Array(4);
  let headerLength = 0;
  let initialSize = 0;
  while (headerLength < 4) {
    const part = await reader.read();
    if (part.done || !part.value) {
      await reader.cancel().catch(() => {});
      throw new Error("Paket terlalu pendek atau bukan arsip ZIP yang valid.");
    }
    const chunk = part.value;
    initialChunks.push(chunk);
    initialSize += chunk.byteLength;
    if (initialSize > expectedSize || initialSize > 100 * 1024 * 1024) {
      await reader.cancel().catch(() => {});
      throw new Error("Ukuran paket melebihi batas yang diizinkan.");
    }
    const take = Math.min(4 - headerLength, chunk.byteLength);
    headerBytes.set(chunk.subarray(0, take), headerLength);
    headerLength += take;
  }
  const validZipSignature =
    headerBytes[0] === 0x50 && headerBytes[1] === 0x4b &&
    ((headerBytes[2] === 0x03 && headerBytes[3] === 0x04) ||
     (headerBytes[2] === 0x05 && headerBytes[3] === 0x06) ||
     (headerBytes[2] === 0x07 && headerBytes[3] === 0x08));
  if (!validZipSignature) {
    await reader.cancel().catch(() => {});
    throw new Error("File yang dikirim bukan paket Minecraft berbasis ZIP yang valid.");
  }

  const assetName = normalizeAddonGitHubAssetName(originalFileName);
  const releaseTag = "addon-" + addonId + "-" + crypto.randomUUID();
  const releaseResponse = await fetch("https://api.github.com/repos/" + repository + "/releases", {
    method: "POST",
    headers: { ...githubHeaders, "Content-Type": "application/json" },
    body: JSON.stringify({
      tag_name: releaseTag,
      name: "Addon " + addonId + " package " + releaseTag.slice(-8),
      body: "Private Heraclaus Digital addon package. Binary files are stored as private Release Assets, not in Git history.",
      draft: false,
      prerelease: true,
      make_latest: "false",
    }),
    signal: AbortSignal.timeout(15000),
  });
  const releaseBody = await releaseResponse.text();
  let release: Record<string, unknown> = {};
  try { release = releaseBody ? JSON.parse(releaseBody) as Record<string, unknown> : {}; } catch { release = {}; }
  if (!releaseResponse.ok || !Number.isSafeInteger(Number(release.id)) || typeof release.upload_url !== "string") {
    await reader.cancel().catch(() => {});
    try { reader.releaseLock(); } catch { /* already released */ }
    throw new Error("GitHub gagal membuat private addon Release (HTTP " + releaseResponse.status + "): " + releaseBody.slice(0, 500));
  }
  const releaseId = Number(release.id);

  try {
    const uploadTemplate = String(release.upload_url).replace(/\{\?name,label\}$/, "");
    const uploadEndpoint = new URL(uploadTemplate);
    if (uploadEndpoint.protocol !== "https:" || uploadEndpoint.hostname !== "uploads.github.com" ||
        uploadEndpoint.username || uploadEndpoint.password) {
      throw new Error("GitHub memberikan upload endpoint yang tidak tepercaya.");
    }
    uploadEndpoint.searchParams.set("name", assetName);

    let pendingIndex = 0;
    let totalBytes = initialSize;
    const uploadStream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (pendingIndex < initialChunks.length) {
          controller.enqueue(initialChunks[pendingIndex++]);
          return;
        }
        const part = await reader.read();
        if (part.done) {
          if (totalBytes !== expectedSize) {
            controller.error(new Error("Ukuran paket yang diterima tidak cocok dengan ukuran yang dinyatakan."));
            return;
          }
          controller.close();
          return;
        }
        const chunk = part.value;
        totalBytes += chunk.byteLength;
        if (totalBytes > expectedSize || totalBytes > 100 * 1024 * 1024) {
          await reader.cancel().catch(() => {});
          controller.error(new Error("Paket melebihi ukuran upload yang diizinkan."));
          return;
        }
        controller.enqueue(chunk);
      },
      async cancel(reason) {
        await reader.cancel(reason).catch(() => {});
      },
    });

    const assetResponse = await fetch(uploadEndpoint.toString(), {
      method: "POST",
      headers: {
        ...githubHeaders,
        "Content-Type": "application/octet-stream",
        "Content-Length": String(expectedSize),
      },
      body: uploadStream,
      signal: AbortSignal.timeout(110000),
    });
    const assetRaw = await assetResponse.text();
    let asset: Record<string, unknown> = {};
    try { asset = assetRaw ? JSON.parse(assetRaw) as Record<string, unknown> : {}; } catch { asset = {}; }
    const digest = String(asset.digest ?? "").toLowerCase();
    if (!assetResponse.ok || !Number.isSafeInteger(Number(asset.id)) ||
        String(asset.state ?? "") !== "uploaded" ||
        Number(asset.size) !== expectedSize ||
        String(asset.name ?? "") !== assetName ||
        !/^sha256:[a-f0-9]{64}$/.test(digest)) {
      throw new Error("GitHub gagal memverifikasi file paket (HTTP " + assetResponse.status + "): " + assetRaw.slice(0, 500));
    }

    return jsonResponse({
      status: "success",
      githubRepository: repository,
      githubReleaseId: releaseId,
      githubReleaseTag: releaseTag,
      githubAssetId: Number(asset.id),
      githubAssetName: String(asset.name),
      fileName: String(asset.name),
      fileSize: Number(asset.size),
      sha256: digest.slice("sha256:".length),
    }, origin);
  } catch (error) {
    await reader.cancel().catch(() => {});
    await cleanupAddonGitHubRelease(repository, releaseId);
    throw error;
  } finally {
    try { reader.releaseLock(); } catch { /* already released */ }
  }
}
async function handleNpcProcessingCallback(
  req: Request,
  data: Record<string, unknown>,
  rawBody: string,
  origin: string | null,
): Promise<Response> {
  if (!NPC_PROCESSING_CALLBACK_SECRET) {
    return jsonResponse({ status: "error", message: "NPC processing callback secret is not configured." }, origin, 503);
  }
  const providedSignature = String(req.headers.get("x-npc-signature") ?? "");
  const expectedSignature = "sha256=" + await hmacSha256Hex(NPC_PROCESSING_CALLBACK_SECRET, rawBody);
  if (!constantTimeSecretEqual(providedSignature, expectedSignature)) {
    return jsonResponse({ status: "error", message: "Invalid NPC processing callback signature." }, origin, 401);
  }

  const packageId = String(data.processingJobId ?? "");
  const sourceReleaseTag = String(data.sourceReleaseTag ?? "");
  const sourceAssetName = String(data.sourceAssetName ?? "");
  const sourceSha256 = String(data.sourceSha256 ?? "").toLowerCase();
  if (!/^[0-9a-f-]{36}$/i.test(packageId) ||
      !/^npc-source-[A-Fa-f0-9-]{16,64}$/.test(sourceReleaseTag) ||
      !/^[A-Za-z0-9._-]{1,180}\.(mcaddon|zip)$/.test(sourceAssetName)) {
    return jsonResponse({ status: "error", message: "Invalid NPC processing callback identifiers." }, origin, 400);
  }

  const { data: packageRow, error: packageError } = await supabase.from("npc_preview_packages")
    .select("id,status,addon_id,source_sha256,source_repository,source_release_tag,source_asset_name")
    .eq("id", packageId).maybeSingle();
  if (packageError) throw new Error("Could not load NPC processing job: " + packageError.message);
  if (!packageRow) return jsonResponse({ status: "error", message: "NPC processing job was not found." }, origin, 404);
  if (packageRow.status !== "PROCESSING") {
    return jsonResponse({ status: "success", alreadyProcessed: true, packageId, statusCode: packageRow.status }, origin);
  }
  if (packageRow.source_repository !== NPC_ASSETS_REPOSITORY ||
      packageRow.source_release_tag !== sourceReleaseTag ||
      packageRow.source_asset_name !== sourceAssetName ||
      (sourceSha256 && sourceSha256 !== String(packageRow.source_sha256).toLowerCase())) {
    await supabase.from("npc_preview_packages").update({
      status: "FAILED",
      validation_issues: [{ code: "NPC_SOURCE_CALLBACK_MISMATCH", message: "Processing callback source identity did not match the uploaded private asset.", archivePath: "" }],
      validation_summary: { callbackIdentityMismatch: true },
      processed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }).eq("id", packageId).eq("status", "PROCESSING");
    return jsonResponse({ status: "error", message: "NPC processing callback does not match the stored source package." }, origin, 409);
  }

  const rawIssues = Array.isArray(data.issues) ? data.issues.slice(0, 1000) : [];
  const issues = rawIssues.map((entry) => {
    const row = entry && typeof entry === "object" ? entry as Record<string, unknown> : {};
    return {
      code: String(row.code ?? "VALIDATION_ERROR").slice(0, 100),
      message: String(row.message ?? "NPC package validation failed.").slice(0, 600),
      archivePath: String(row.archivePath ?? "").slice(0, 512),
      ...(row.reference ? { reference: String(row.reference).slice(0, 256) } : {}),
    };
  });
  const entityCount = Number(data.entityCount ?? 0);
  const processedAt = new Date().toISOString();
  const baseUpdate = {
    parser_version: String(data.parserVersion ?? "").slice(0, 40) || null,
    renderer_compatibility_version: String(data.rendererCompatibilityVersion ?? "").slice(0, 40) || null,
    validation_issues: issues,
    validation_summary: {
      entityCount: Number.isSafeInteger(entityCount) && entityCount >= 0 ? Math.min(entityCount, 5000) : 0,
      issueCount: issues.length,
      sourceSha256: String(packageRow.source_sha256),
    },
    processed_at: processedAt,
    updated_at: processedAt,
  };

  const markFailed = async (code: string, message: string): Promise<void> => {
    const failureIssues = [...issues, { code, message: message.slice(0, 600), archivePath: "" }].slice(0, 1000);
    const { error } = await supabase.from("npc_preview_packages").update({
      ...baseUpdate,
      status: "FAILED",
      entity_count: Number.isSafeInteger(entityCount) ? Math.max(0, Math.min(entityCount, 5000)) : 0,
      validation_issues: failureIssues,
      validation_summary: { ...baseUpdate.validation_summary, issueCount: failureIssues.length },
    }).eq("id", packageId).eq("status", "PROCESSING");
    if (error) console.error("Could not mark failed NPC processing job:", error.message);
  };

  if (data.previewReady === true && !/^[a-f0-9]{64}$/.test(sourceSha256)) {
    await markFailed("NPC_SOURCE_SHA256_MISSING", "Successful processing callback did not include the source SHA-256.");
    return jsonResponse({ status: "error", message: "Successful callback is missing the source SHA-256." }, origin, 400);
  }

  if (data.previewReady !== true) {
    const { error: failError } = await supabase.from("npc_preview_packages").update({
      ...baseUpdate,
      status: "FAILED",
      entity_count: Number.isSafeInteger(entityCount) ? Math.max(0, Math.min(entityCount, 5000)) : 0,
    }).eq("id", packageId).eq("status", "PROCESSING");
    if (failError) throw new Error("Could not store NPC validation failure: " + failError.message);
    return jsonResponse({ status: "success", packageId, statusCode: "FAILED", issueCount: issues.length }, origin);
  }

  if (issues.length !== 0 || !Number.isSafeInteger(entityCount) || entityCount < 1 || entityCount > 5000 ||
      !Array.isArray(data.entities) || data.entities.length !== entityCount) {
    await markFailed("NPC_CALLBACK_COUNTS_INVALID", "Successful callback contains inconsistent entity or validation counts.");
    return jsonResponse({ status: "error", message: "NPC callback entity or validation counts are inconsistent." }, origin, 400);
  }

  let entities: Array<Record<string, unknown>>;
  try {
    entities = await Promise.all(data.entities.map(async (entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error("NPC entity callback record is invalid.");
    const row = entry as Record<string, unknown>;
    const entityId = String(row.entityId ?? "").trim();
    const clientEntityPath = String(row.clientEntityPath ?? "").trim();
    const defaultAnimation = String(row.defaultAnimation ?? "").trim();
    const selection = row.defaultSelection && typeof row.defaultSelection === "object" && !Array.isArray(row.defaultSelection)
      ? row.defaultSelection as Record<string, unknown>
      : {};
    if (row.complete !== true ||
        !entityId || entityId.length > 256 ||
        !clientEntityPath || clientEntityPath.length > 512 ||
        clientEntityPath.startsWith("/") || clientEntityPath.includes("\\") ||
        clientEntityPath.split("/").some((part) => part === "." || part === ".." || !part) ||
        !defaultAnimation || defaultAnimation.length > 256 ||
        !["geometryIdentifier", "textureIdentifier", "materialIdentifier"].every((key) =>
          typeof selection[key] === "string" && String(selection[key]).length > 0 && String(selection[key]).length <= 256)) {
      throw new Error("NPC entity callback contains invalid identifiers or an incomplete dependency selection.");
    }
    const derivedName = entityId.split(":").pop()?.replace(/[._-]+/g, " ").trim() || "NPC";
    const pathDigest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(clientEntityPath)));
    const entityKey = Array.from(pathDigest.slice(0, 10), (byte) => byte.toString(16).padStart(2, "0")).join("");
    return {
      package_id: packageId,
      entity_id: entityId,
      entity_key: entityKey,
      client_entity_path: clientEntityPath,
      display_name: derivedName.slice(0, 120),
      category: "NPC",
      sort_order: index,
      default_animation: defaultAnimation,
      default_selection: {
        geometryIdentifier: String(selection.geometryIdentifier),
        textureIdentifier: String(selection.textureIdentifier),
        materialIdentifier: String(selection.materialIdentifier),
      },
      updated_at: processedAt,
    };
    }));
  } catch (error) {
    const message = error instanceof Error ? error.message : "NPC entity metadata is invalid.";
    await markFailed("NPC_ENTITY_METADATA_INVALID", message);
    return jsonResponse({ status: "error", message: "NPC entity metadata validation failed." }, origin, 400);
  }

  const previewReleaseId = Number(data.previewReleaseId);
  const previewAssetId = Number(data.previewAssetId);
  const previewReleaseTag = String(data.previewReleaseTag ?? "");
  const previewAssetName = String(data.previewAssetName ?? "");
  const artifact = data.artifact && typeof data.artifact === "object"
    ? data.artifact as Record<string, unknown>
    : {};
  const previewSha256 = String(artifact.sha256 ?? "").toLowerCase();
  const previewSize = Number(artifact.byteLength);
  const expectedPreviewTag = "npc-preview-" + packageId;
  if (!Number.isSafeInteger(previewReleaseId) || previewReleaseId <= 0 ||
      !Number.isSafeInteger(previewAssetId) || previewAssetId <= 0 ||
      previewReleaseTag !== expectedPreviewTag || previewAssetName !== "preview.zip" ||
      !/^[a-f0-9]{64}$/.test(previewSha256) ||
      !Number.isSafeInteger(previewSize) || previewSize < 1 || previewSize > 100 * 1024 * 1024) {
    await markFailed("NPC_PREVIEW_ARTIFACT_METADATA_INVALID", "Sanitized preview artifact metadata failed verification.");
    return jsonResponse({ status: "error", message: "NPC preview artifact metadata is invalid." }, origin, 400);
  }

  let repository = "";
  let releaseResponse: Response;
  try {
    repository = getNpcAssetsGitHubConfig().repository;
    releaseResponse = await fetch(
      "https://api.github.com/repos/" + repository + "/releases/" + previewReleaseId,
      { headers: npcAssetsGitHubHeaders(), signal: AbortSignal.timeout(15000) },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Private GitHub release lookup failed.";
    await markFailed("NPC_PREVIEW_RELEASE_LOOKUP_FAILED", message);
    return jsonResponse({ status: "error", message: "Private NPC preview release lookup failed." }, origin, 502);
  }
  const releaseRaw = await releaseResponse.text();
  let releaseInfo: Record<string, unknown> = {};
  try { releaseInfo = releaseRaw ? JSON.parse(releaseRaw) as Record<string, unknown> : {}; } catch { releaseInfo = {}; }
  if (!releaseResponse.ok || Number(releaseInfo.id) !== previewReleaseId ||
      String(releaseInfo.tag_name ?? "") !== previewReleaseTag || releaseInfo.draft === true) {
    await markFailed("NPC_PREVIEW_RELEASE_UNVERIFIED", "Private GitHub preview release could not be verified.");
    return jsonResponse({ status: "error", message: "NPC preview Release could not be verified." }, origin, 502);
  }
  const releaseAssets = Array.isArray(releaseInfo.assets) ? releaseInfo.assets as Array<Record<string, unknown>> : [];
  const verifiedAsset = releaseAssets.find((asset) => Number(asset.id) === previewAssetId);
  if (!verifiedAsset || String(verifiedAsset.state ?? "") !== "uploaded" ||
      String(verifiedAsset.name ?? "") !== previewAssetName ||
      Number(verifiedAsset.size) !== previewSize ||
      String(verifiedAsset.digest ?? "").toLowerCase() !== "sha256:" + previewSha256) {
    await markFailed("NPC_PREVIEW_ASSET_DIGEST_MISMATCH", "Private preview asset size or SHA-256 digest did not match the worker report.");
    return jsonResponse({ status: "error", message: "NPC preview asset integrity verification failed." }, origin, 502);
  }

  const { error: entityError } = await supabase.from("npc_preview_entities")
    .upsert(entities, { onConflict: "package_id,client_entity_path" });
  if (entityError) {
    await supabase.from("npc_preview_packages").update({
      ...baseUpdate,
      status: "FAILED",
      entity_count: entityCount,
      validation_issues: [...issues, { code: "NPC_ENTITY_METADATA_SAVE_FAILED", message: "NPC entity metadata could not be saved.", archivePath: "" }],
    }).eq("id", packageId).eq("status", "PROCESSING");
    throw new Error("Could not save NPC entity metadata: " + entityError.message);
  }

  const { error: completeError } = await supabase.from("npc_preview_packages").update({
    ...baseUpdate,
    status: packageRow.addon_id ? "PUBLISHED" : "DRAFT",
    ...(packageRow.addon_id ? { published_at: processedAt, published_by: "automatic_addon_pipeline" } : {}),
    entity_count: entityCount,
    preview_release_id: previewReleaseId,
    preview_release_tag: previewReleaseTag,
    preview_asset_id: previewAssetId,
    preview_asset_name: previewAssetName,
    preview_sha256: previewSha256,
    preview_size_bytes: previewSize,
  }).eq("id", packageId).eq("status", "PROCESSING");
  if (completeError) {
    await markFailed("NPC_DRAFT_FINALIZATION_FAILED", completeError.message);
    throw new Error("Could not finalize NPC preview processing: " + completeError.message);
  }
  return jsonResponse({ status: "success", packageId, statusCode: "DRAFT", entityCount }, origin);
}


function constantTimeSecretEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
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

  // Hide Admin Suite releases older than 1.67 everywhere this shared history mapper is used.
  // This affects display/API output only; historical release records remain stored.
  const visibleRows = (data ?? []).filter((r) => {
    const rowAddonId = String(r.addon_id || "heraclaus-suite");
    return rowAddonId !== "heraclaus-suite" || !isAdminSuiteReleaseUnavailable(r.version_name);
  });
  const addonIds = Array.from(new Set(visibleRows.map((r) => String(r.addon_id || "heraclaus-suite"))));
  const { data: addons } = addonIds.length
    ? await supabase.from("addons").select("id, slug, title, title_en, title_id, category, image_url").in("id", addonIds)
    : { data: [] };
  const addonMap = new Map((addons ?? []).map((a) => [String(a.id), a]));
  const { data: suiteDownloadRows, error: suiteDownloadError } = await supabase.rpc("get_admin_suite_personal_download_totals");
  if (suiteDownloadError) throw new Error(`Could not load Admin Suite release download totals: ${suiteDownloadError.message}`);
  const suiteReleaseDownloads = new Map<string, number>(
    (suiteDownloadRows ?? []).map((row: Record<string, unknown>) => [
      String(row.release_id ?? ""),
      Math.max(0, Number(row.total_downloads ?? 0)),
    ]),
  );

  return await Promise.all(visibleRows.map(async (r) => {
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
    const downloadFilePath = String(r.download_file_path ?? "").trim();
    const downloadFileName = String(r.download_file_name ?? "").trim();
    const storageProvider = String(r.download_storage_provider ?? (downloadFilePath ? "supabase_storage" : ""));
    let downloadFileUrl = "";
    if (storageProvider === "github_release") {
      // Private GitHub package URLs are issued only by the member-authorized download action.
    } else if (downloadFilePath) {
      // Legacy package links remain available during and after migration.
      downloadFileUrl = supabase.storage.from(ADDON_RELEASE_FILE_BUCKET).getPublicUrl(downloadFilePath).data.publicUrl +
        `?download=${encodeURIComponent(downloadFileName || "addon-release.mcpack")}`;
    }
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
      downloadFileUrl,
      hasPrivatePackage: storageProvider === "github_release",
      downloadFileName,
      downloadFileSize: Math.max(0, Number(r.download_file_size ?? 0)),
      special: r.special ?? "",
      added: r.added ?? "",
      fixed: r.fixed ?? "",
      removed: r.removed ?? "",
      maintenance: r.maintenance ?? "",
      thumbnailUrl: r.thumbnail_url || addon?.image_url || "",
      downloads: Math.max(0, Number(r.downloads ?? 0)) +
        (addonIdValue === "heraclaus-suite" ? (suiteReleaseDownloads.get(String(r.id)) ?? 0) : 0),
      discordAnnouncementStatus: r.discord_announcement_status ?? null,
      discordAnnouncementError: r.discord_announcement_error ?? "",
      discordAnnouncementSentAt: r.discord_announcement_sent_at ?? null,
    };
  }));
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
  if (!webhookUrl) return { ok: false, configured: false, status: 0, error: "Webhook URL belum dikonfigurasi." };
  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const responseText = await response.text();
    if (!response.ok) {
      console.error("Discord webhook rejected request:", response.status, responseText.slice(0, 1000));
      return { ok: false, configured: true, status: response.status, error: responseText.slice(0, 500) || response.statusText };
    }
    return { ok: true, configured: true, status: response.status, error: "" };
  } catch (err) {
    const message = String((err as Error)?.message ?? err).slice(0, 500);
    console.error("Discord webhook request failed:", message);
    return { ok: false, configured: true, status: 0, error: message };
  }
}

function releaseProductUrl(addonId: string): string {
  return `${SITE_URL}/?product=${encodeURIComponent(addonId)}`;
}

async function postReleaseAnnouncement(input: {
  productName: string; addonId: string; version: string; releaseDate: string;
  minecraftVersion?: string; special?: string; added?: string; fixed?: string;
  removed?: string; changed?: string; maintenance?: string; revisionKind?: string; revisionNumber?: number;
  retryOnlyFailed?: boolean; releaseChannelStatus?: string | null; globalChannelStatus?: string | null;
}) {
  const fields = [
    { name: "✨ Added · Fitur Baru", value: formatDiscordNotes(input.added ?? "") },
    { name: "🔄 Changed · Perubahan", value: formatDiscordNotes(input.changed ?? input.maintenance ?? "") },
    { name: "🐛 Fixed · Perbaikan", value: formatDiscordNotes(input.fixed ?? "") },
    { name: "🗑️ Removed · Dihapus", value: formatDiscordNotes(input.removed ?? "") },
    { name: "⭐ Important Note · Catatan Penting", value: formatDiscordNotes(input.special ?? "") },
  ].filter((field) => field.value).map((field) => ({ ...field, value: field.value.slice(0, 1024) }));
  const productUrl = releaseProductUrl(input.addonId);
  const isPatch = String(input.revisionKind ?? "RELEASE").toUpperCase() === "PATCH";
  const revisionNumber = Math.max(1, Math.floor(Number(input.revisionNumber) || 1));
  const updateLabel = isPatch ? `PATCH · Revisi ${revisionNumber}` : "RILIS BARU";
  const postTitle = `🚀 ${input.productName} ${input.version}${isPatch ? ` · Patch r${revisionNumber}` : ""}`.slice(0, 100);
  const embed = {
    title: postTitle,
    url: productUrl,
    description: [
      `**Jenis update:** ${updateLabel}`,
      `**Tanggal rilis:** ${input.releaseDate || "-"}`,
      `**Minecraft:** ${input.minecraftVersion || "Tidak ditentukan"}`,
      "",
      `[Lihat halaman produk](<${productUrl}>)`,
    ].join("\n").slice(0, 4096),
    color: 9133311,
    fields: fields.slice(0, 25),
    timestamp: new Date().toISOString(),
  };

  const shouldSendRelease = !input.retryOnlyFailed || input.releaseChannelStatus !== "sent";
  const shouldSendGlobal = !input.retryOnlyFailed || input.globalChannelStatus !== "sent";
  let releaseChannel: Awaited<ReturnType<typeof postDiscord>>;
  if (!shouldSendRelease) {
    releaseChannel = { ok: true, configured: true, status: 200, error: "" };
  } else if (!DISCORD_WEBHOOK_RELEASE) {
    releaseChannel = { ok: false, configured: false, status: 0, error: "Secret DISCORD_WEBHOOK_RELEASE belum dikonfigurasi." };
  } else {
    try {
      const endpoint = new URL(DISCORD_WEBHOOK_RELEASE);
      endpoint.searchParams.set("wait", "true");
      releaseChannel = await postDiscord(endpoint.toString(), { thread_name: postTitle, embeds: [embed] });
    } catch {
      releaseChannel = { ok: false, configured: true, status: 0, error: "URL webhook Discord Release tidak valid." };
    }
  }

  const globalChannel = !shouldSendGlobal
    ? { ok: true, configured: true, status: 200, error: "" }
    : await postDiscord(DISCORD_WEBHOOK, { embeds: [embed] });

  const ok = releaseChannel.ok && globalChannel.ok;
  const errors = [
    !releaseChannel.ok ? `Channel Rilis: ${releaseChannel.error}` : "",
    !globalChannel.ok ? `Channel Global: ${globalChannel.error}` : "",
  ].filter(Boolean);
  return {
    ok,
    configured: releaseChannel.configured && globalChannel.configured,
    status: !releaseChannel.ok ? releaseChannel.status : globalChannel.status,
    error: errors.join(" | "),
    releaseChannel,
    globalChannel,
  };
}


function discordAnnouncementDbUpdate(delivery: Awaited<ReturnType<typeof postReleaseAnnouncement>>) {
  const now = new Date().toISOString();
  return {
    discord_announcement_status: delivery.ok ? "sent" : "failed",
    discord_announcement_error: delivery.ok ? null : String(delivery.error || "Discord delivery failed.").slice(0, 1000),
    discord_announcement_sent_at: delivery.ok ? now : null,
    discord_release_channel_status: delivery.releaseChannel.ok ? "sent" : "failed",
    discord_release_channel_error: delivery.releaseChannel.ok ? null : String(delivery.releaseChannel.error || "Discord delivery failed.").slice(0, 1000),
    discord_release_channel_sent_at: delivery.releaseChannel.ok ? now : null,
    discord_global_channel_status: delivery.globalChannel.ok ? "sent" : "failed",
    discord_global_channel_error: delivery.globalChannel.ok ? null : String(delivery.globalChannel.error || "Discord delivery failed.").slice(0, 1000),
    discord_global_channel_sent_at: delivery.globalChannel.ok ? now : null,
  };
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
  const { data: suiteDownloadRows, error: suiteDownloadError } = await supabase.rpc("get_admin_suite_personal_download_totals");
  if (suiteDownloadError) throw new Error(`Could not load Admin Suite download totals: ${suiteDownloadError.message}`);
  const suiteDownloads = (suiteDownloadRows ?? []).reduce(
    (sum: number, row: Record<string, unknown>) => sum + Math.max(0, Number(row.total_downloads ?? 0)), 0,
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
        Math.max(0, Number(addon.downloads_count ?? 0)) +
        (releaseTotals.get(String(addon.id)) ?? 0) +
        (String(addon.id) === "heraclaus-suite" ? suiteDownloads : 0),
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

async function verifyFintarLegacyWebhookSignature(rawBody: string, signatureHeader: string, secret: string): Promise<boolean> {
  const signature = String(signatureHeader ?? "").trim().toLowerCase();
  if (!secret || !/^[a-f0-9]{64}$/.test(signature)) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
  return constantTimeHexEquals(bytesToLowerHex(new Uint8Array(digest)), signature);
}


async function autoApproveFintarLiveOrder(
  orderId: string,
  eventId: string,
  paymentRequestId: string,
  paidAmount: number,
): Promise<Record<string, unknown>> {
  const { data: order, error: orderError } = await supabase
    .from("addon_orders")
    .select("*")
    .eq("id", orderId)
    .maybeSingle();
  if (orderError) throw new Error("Could not load Fintar order for automatic approval: " + orderError.message);
  if (!order) throw new Error("Fintar order was not found during automatic approval.");

  if (
    String(order.payment_provider ?? "").toLowerCase() !== "fintar" ||
    String(order.currency ?? "").toUpperCase() !== "IDR" ||
    order.fintar_livemode !== true ||
    String(order.fintar_status ?? "").toLowerCase() !== "succeeded" ||
    String(order.fintar_payment_request_id ?? "") !== paymentRequestId ||
    !Number.isSafeInteger(paidAmount) ||
    Number(order.total_idr) !== paidAmount
  ) {
    throw new Error("Fintar Live payment details no longer match the order; automatic approval was blocked.");
  }

  const orderStatus = String(order.status ?? "").toUpperCase();
  if (orderStatus === "APPROVED") {
    return { approved: false, alreadyProcessed: true, orderId };
  }
  // An explicit admin status decision always takes precedence over a duplicate or late webhook.
  if (order.admin_status_override_at) {
    console.warn("Fintar auto-approval skipped because an admin explicitly changed this order status.", {
      orderId,
      orderStatus,
      overrideAt: order.admin_status_override_at,
    });
    return { approved: false, manualReviewRequired: true, adminStatusOverride: true, orderStatus, orderId };
  }
  if (orderStatus !== "PENDING" || order.unpaid_order_cleared_at) {
    console.warn("Fintar Live payment received for a closed/cleared order; manual reconciliation is required.", {
      orderId,
      orderStatus,
      eventId,
    });
    return { approved: false, manualReviewRequired: true, orderStatus, orderId };
  }

  let memberId = order.member_id !== null && order.member_id !== undefined
    ? Number(order.member_id)
    : null;
  if (memberId !== null && (!Number.isSafeInteger(memberId) || memberId <= 0)) {
    throw new Error("Fintar order contains an invalid linked member ID.");
  }

  if (!memberId) {
    const buyerEmail = String(order.buyer_email ?? "").trim();
    if (!buyerEmail) throw new Error("Fintar order has no buyer email; automatic approval was blocked.");
    const { data: matchingMembers, error: memberLookupError } = await supabase
      .from("members")
      .select("id")
      .ilike("email", buyerEmail)
      .order("created_at", { ascending: true })
      .limit(2);
    if (memberLookupError) throw new Error("Could not find buyer account: " + memberLookupError.message);
    if ((matchingMembers ?? []).length > 1) {
      throw new Error("More than one member account matches this buyer email. Resolve the duplicate accounts before approving the order.");
    }

    const found = matchingMembers?.[0] ?? null;
    if (found) {
      memberId = Number(found.id);
    } else {
      const meta = (order.buyer_meta && typeof order.buyer_meta === "object")
        ? order.buyer_meta as Record<string, unknown>
        : {};
      const fallbackKey = String(meta.passwordHash || await hashPassword("HRC-" + randomHex(4)));
      const { data: created, error: createError } = await supabase
        .from("members")
        .insert({
          gamertag: order.buyer_gamertag,
          email: buyerEmail.toLowerCase(),
          discord: order.buyer_discord || "-",
          portal_key: fallbackKey,
          status: "APPROVED",
          account_tier: "FREE",
          receipt_path: order.receipt_path || "",
        })
        .select("id")
        .single();

      if (createError) {
        const { data: racedMembers, error: racedLookupError } = await supabase
          .from("members")
          .select("id")
          .ilike("email", buyerEmail)
          .order("created_at", { ascending: true })
          .limit(2);
        if (racedLookupError) throw new Error("Could not recover buyer account after concurrent creation: " + racedLookupError.message);
        if ((racedMembers ?? []).length > 1) {
          throw new Error("More than one member account matches this buyer email after concurrent account creation.");
        }
        if (!(racedMembers ?? []).length) {
          throw new Error("Could not create buyer account: " + createError.message);
        }
        memberId = Number(racedMembers![0].id);
      } else {
        memberId = Number(created.id);
      }
    }
  }

  if (!Number.isSafeInteger(memberId) || memberId <= 0) {
    throw new Error("Could not resolve a valid buyer member account for Fintar approval.");
  }

  const items = Array.isArray(order.items)
    ? order.items as Array<Record<string, unknown>>
    : [];
  const grantsSuite = items.some((item) => Boolean(item.is_suite_legacy));

  if (grantsSuite) {
    const { data: memberRow, error: memberReadError } = await supabase
      .from("members")
      .select("gamertag, addon_license")
      .eq("id", memberId)
      .maybeSingle();
    if (memberReadError || !memberRow) {
      throw new Error("Member account for this Admin Suite order was not found.");
    }

    let license = String(memberRow.addon_license ?? "");
    if (!license.startsWith("HERA2.")) {
      license = await generateAddonLicense(String(memberRow.gamertag ?? order.buyer_gamertag));
    }
    if (!license.startsWith("HERA2.")) {
      throw new Error("Could not create a valid Admin Suite license. Check HERA_LICENSE_RSA_PRIVATE_PKCS8_B64.");
    }
    const { error: tierError } = await supabase
      .from("members")
      .update({ account_tier: "SUITE", status: "APPROVED", addon_license: license, suite_license_order_id: orderId })
      .eq("id", memberId);
    if (tierError) throw new Error("Could not activate Admin Suite member license: " + tierError.message);
  }

  const auditNote = ("Auto-approved by verified Fintar Live payment.paid webhook. Event: " +
    eventId + "; payment: " + paymentRequestId).slice(0, 500);
  const { data: approvalResult, error: approvalError } = await supabase.rpc(
    "approve_addon_order_with_entitlements",
    {
      p_order_id: orderId,
      p_member_id: memberId,
      p_admin_note: auditNote,
    },
  );
  if (approvalError) throw new Error("Could not auto-approve Fintar order: " + approvalError.message);
  if (approvalResult && typeof approvalResult === "object" &&
      (approvalResult as Record<string, unknown>).already_processed === true) {
    return { approved: false, alreadyProcessed: true, orderId };
  }

  try {
    const itemList = items.map((item) => "• " + String(item.title ?? "Addon")).join("\n");
    await sendEmail(
      String(order.buyer_email),
      "Order " + orderId + " Disetujui — Heraclaus Digital",
      "Halo " + String(order.buyer_gamertag ?? "Player") +
        ",\n\nPembayaran untuk order " + orderId +
        " telah diverifikasi dan disetujui otomatis melalui Fintar Live." +
        "\nAddon berikut sudah masuk ke Library akun kamu:\n" + itemList +
        "\n\nLogin ke dashboard: " + CLIENT_PORTAL_URL,
      null,
      "payment_approval",
    );
  } catch (mailError) {
    console.error("Fintar automatic approval email skipped:", mailError);
  }

  const granted = approvalResult && typeof approvalResult === "object"
    ? Number((approvalResult as Record<string, unknown>).items_granted ?? 0)
    : 0;
  return {
    approved: true,
    alreadyProcessed: false,
    orderId,
    itemsGranted: Number.isFinite(granted) ? granted : 0,
  };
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
    const legacySignature = req.headers.get("Fintar-Signature") ?? "";
    const [sandboxV1, liveV1, sandboxLegacy, liveLegacy] = await Promise.all([
      FINTAR_SANDBOX_WEBHOOK_SECRET ? verifyFintarWebhookSignature(rawBody, signature, FINTAR_SANDBOX_WEBHOOK_SECRET) : Promise.resolve(false),
      FINTAR_LIVE_WEBHOOK_SECRET ? verifyFintarWebhookSignature(rawBody, signature, FINTAR_LIVE_WEBHOOK_SECRET) : Promise.resolve(false),
      FINTAR_SANDBOX_WEBHOOK_SECRET ? verifyFintarLegacyWebhookSignature(rawBody, legacySignature, FINTAR_SANDBOX_WEBHOOK_SECRET) : Promise.resolve(false),
      FINTAR_LIVE_WEBHOOK_SECRET ? verifyFintarLegacyWebhookSignature(rawBody, legacySignature, FINTAR_LIVE_WEBHOOK_SECRET) : Promise.resolve(false),
    ]);
    const sandboxValid = sandboxV1 || sandboxLegacy;
    const liveValid = liveV1 || liveLegacy;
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

    let autoApproval: Record<string, unknown> | null = null;
    if (eventIsLive && eventType === "payment.paid") {
      const paymentData = (event.data && typeof event.data === "object")
        ? event.data as Record<string, unknown>
        : {};
      const orderId = String(paymentData.external_id ?? "").trim();
      const paymentRequestId = String(paymentData.payment_request_id ?? "").trim();
      const paidAmount = Number(paymentData.amount ?? NaN);
      if (!orderId || !paymentRequestId || !Number.isSafeInteger(paidAmount)) {
        throw new Error("Verified Fintar Live payment.paid event is missing valid order/payment identifiers or amount.");
      }
      // Run for duplicate deliveries too, so Fintar retries can recover a transient approval failure.
      autoApproval = await autoApproveFintarLiveOrder(
        orderId,
        String(event.id ?? ""),
        paymentRequestId,
        paidAmount,
      );
    }

    return new Response(JSON.stringify({
      received: true,
      result: data ?? null,
      autoApproval,
    }), {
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
  if (req.method === "POST" && (req.headers.has("Fintar-Signature-V1") || req.headers.has("Fintar-Signature"))) {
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

      if (action === "get_addon_model_preview") {
        const memberToken = String(req.headers.get("authorization") ?? "").match(/^Bearer\\s+([a-f0-9]{64})$/i)?.[1] ?? "";
        if (!memberToken) return npcPreviewTextResponse("Buat akun atau login untuk menggunakan preview 3D.", 401, origin);
        const member = await requireMemberLogin({ memberToken });
        const addonId = String(url.searchParams.get("addonId") ?? "").trim();
        if (!/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(addonId) || addonId === "heraclaus-suite") {
          return npcPreviewTextResponse("Invalid addon identifier.", 400, origin);
        }
        const { data: addonRow, error: addonError } = await supabase.from("addons").select("id,has_model_preview,preview_package_id").eq("id", addonId).eq("is_active", true).maybeSingle();
        if (addonError || !addonRow || addonRow.has_model_preview !== true || !addonRow.preview_package_id) return jsonResponse({ status: "success", available: false }, origin);
        const { data: packageRow, error } = await supabase.from("npc_preview_packages").select("id,entity_count,parser_version,renderer_compatibility_version,processed_at").eq("id", addonRow.preview_package_id).in("status", ["DRAFT", "PUBLISHED"]).maybeSingle();
        if (error) throw new Error("Could not load addon model preview.");
        if (!packageRow) return jsonResponse({ status: "success", available: false }, origin);
        const { data: entities, error: entityError } = await supabase.from("npc_preview_entities")
          .select("id,entity_key,display_name,category,sort_order")
          .eq("package_id", packageRow.id).order("sort_order", { ascending: true });
        if (entityError || !entities?.length || entities.length !== Number(packageRow.entity_count)) {
          return jsonResponse({ status: "success", available: false }, origin);
        }
        return jsonResponse({
          status: "success",
          available: true,
          packageId: packageRow.id,
          previewUrl: await createNpcPreviewDownloadLink(String(packageRow.id), "member", Number(member.id)),
          entities,
        }, origin);
      }

      if (action === "download_npc_preview_asset") {
        const packageId = String(url.searchParams.get("packageId") ?? "");
        const role = String(url.searchParams.get("role") ?? "");
        const memberId = Number(url.searchParams.get("memberId"));
        const expires = Number(url.searchParams.get("expires"));
        const signature = String(url.searchParams.get("sig") ?? "");
        const now = Math.floor(Date.now() / 1000);
        if (!/^[0-9a-f-]{36}$/i.test(packageId) ||
            !["admin", "member", "public"].includes(role) ||
            !Number.isSafeInteger(memberId) || (role === "member" ? memberId <= 0 : memberId !== 0) ||
            !Number.isSafeInteger(expires) || expires <= now || expires > now + 360 ||
            !/^[A-Za-z0-9_-]{40,60}$/.test(signature)) {
          return npcPreviewTextResponse("Invalid or expired NPC preview link.", 403, origin);
        }
        const expected = await signNpcPreviewDownload(packageId, role as "admin" | "member" | "public", memberId, expires);
        if (!constantTimeSecretEqual(signature, expected)) return npcPreviewTextResponse("Invalid NPC preview signature.", 403, origin);

        if (role !== "public") {
          const authorization = req.headers.get("authorization") ?? "";
          const bearer = /^Bearer\s+([a-f0-9]{64})$/i.exec(authorization)?.[1] ?? "";
          if (!bearer) return npcPreviewTextResponse("An active portal session is required for NPC preview access.", 401, origin);
          if (role === "member") {
            const member = await requireMemberLogin({ memberToken: bearer });
            if (Number(member.id) !== memberId) return npcPreviewTextResponse("NPC preview link belongs to another member session.", 403, origin);
          } else {
            await requireAdminLogin({ adminToken: bearer });
          }
        }

        const { data: packageRow, error: packageError } = await supabase.from("npc_preview_packages")
          .select("id,status,source_repository,preview_release_id,preview_release_tag,preview_asset_id,preview_asset_name,preview_sha256,preview_size_bytes")
          .eq("id", packageId).maybeSingle();
        if (packageError) throw new Error("Could not load NPC preview metadata.");
        if (!packageRow) return npcPreviewTextResponse("NPC preview package not found.", 404, origin);
        const allowedStatus = role === "admin"
          ? ["DRAFT", "PUBLISHED"].includes(String(packageRow.status))
          : packageRow.status === "PUBLISHED";
        if (!allowedStatus || packageRow.source_repository !== NPC_ASSETS_REPOSITORY ||
            !Number.isSafeInteger(Number(packageRow.preview_release_id)) ||
            !Number.isSafeInteger(Number(packageRow.preview_asset_id)) ||
            packageRow.preview_asset_name !== "preview.zip" ||
            !/^[a-f0-9]{64}$/.test(String(packageRow.preview_sha256 ?? "")) ||
            !Number.isSafeInteger(Number(packageRow.preview_size_bytes)) ||
            Number(packageRow.preview_size_bytes) < 1 || Number(packageRow.preview_size_bytes) > 100 * 1024 * 1024) {
          return npcPreviewTextResponse("NPC preview package is not available.", 404, origin);
        }

        const { repository } = getNpcAssetsGitHubConfig();
        if (repository !== packageRow.source_repository) return npcPreviewTextResponse("NPC asset repository mismatch.", 404, origin);
        const assetResponse = await fetch(
          "https://api.github.com/repos/" + repository + "/releases/assets/" + Number(packageRow.preview_asset_id),
          {
            headers: npcAssetsGitHubHeaders("application/octet-stream"),
            redirect: "manual",
            signal: AbortSignal.timeout(20000),
          },
        );
        if ([301, 302, 303, 307, 308].includes(assetResponse.status)) {
          const location = assetResponse.headers.get("location");
          if (!location) return npcPreviewTextResponse("GitHub did not provide an NPC preview download URL.", 502, origin);
          let assetUrl: URL;
          try { assetUrl = new URL(location); }
          catch { return npcPreviewTextResponse("GitHub returned an invalid NPC preview URL.", 502, origin); }
          if (assetUrl.protocol !== "https:" ||
              !assetUrl.hostname.toLowerCase().endsWith(".githubusercontent.com") ||
              assetUrl.username || assetUrl.password || (assetUrl.port && assetUrl.port !== "443")) {
            console.error("NPC preview returned an unexpected asset host:", assetUrl.hostname);
            return npcPreviewTextResponse("GitHub returned an untrusted NPC preview host.", 502, origin);
          }
          const fileResponse = await fetch(assetUrl.toString(), {
            redirect: "follow",
            signal: AbortSignal.timeout(120000),
          });
          let finalAssetUrl: URL;
          try { finalAssetUrl = new URL(fileResponse.url || assetUrl.toString()); }
          catch { return npcPreviewTextResponse("GitHub returned an invalid final NPC preview URL.", 502, origin); }
          if (finalAssetUrl.protocol !== "https:" ||
              !finalAssetUrl.hostname.toLowerCase().endsWith(".githubusercontent.com") ||
              !fileResponse.ok || !fileResponse.body) {
            console.error("NPC preview CDN stream failed:", fileResponse.status, finalAssetUrl.hostname);
            return npcPreviewTextResponse("Private NPC preview stream failed.", 502, origin);
          }
          return new Response(fileResponse.body, {
            status: 200,
            headers: {
              ...corsHeaders(origin),
              "Content-Type": "application/zip",
              "Content-Disposition": 'inline; filename="npc-preview.zip"',
              "Cache-Control": "private, no-store, max-age=0",
              "Referrer-Policy": "no-referrer",
              "Access-Control-Expose-Headers": "Content-Length, Content-Disposition",
              ...(fileResponse.headers.get("content-length")
                ? { "Content-Length": fileResponse.headers.get("content-length")! }
                : {}),
            },
          });
        }
        if (assetResponse.ok && assetResponse.body) {
          return new Response(assetResponse.body, {
            status: 200,
            headers: {
              ...corsHeaders(origin),
              "Content-Type": "application/zip",
              "Content-Disposition": 'inline; filename="npc-preview.zip"',
              "Cache-Control": "private, no-store, max-age=0",
              "Referrer-Policy": "no-referrer",
              "Access-Control-Expose-Headers": "Content-Length, Content-Disposition",
              ...(assetResponse.headers.get("content-length")
                ? { "Content-Length": assetResponse.headers.get("content-length")! }
                : {}),
            },
          });
        }
        console.error("Private NPC preview asset fetch failed:", assetResponse.status, (await assetResponse.text()).slice(0, 300));
        return npcPreviewTextResponse("Private NPC preview download failed.", 502, origin);
      }

      if (action === "download_addon_release_file") {
        const releaseId = String(url.searchParams.get("releaseId") ?? "");
        const memberId = Number(url.searchParams.get("memberId"));
        const expires = Number(url.searchParams.get("expires"));
        const signature = String(url.searchParams.get("sig") ?? "");
        const now = Math.floor(Date.now() / 1000);
        if (!/^[0-9]{1,19}$/.test(releaseId) || !Number.isSafeInteger(memberId) || memberId <= 0 ||
            !Number.isSafeInteger(expires) || expires <= now || expires > now + 360 ||
            !/^[A-Za-z0-9_-]{40,60}$/.test(signature)) {
          return new Response("Invalid or expired addon download link.", { status: 403 });
        }
        const expected = await signAddonReleaseDownload(releaseId, memberId, expires);
        if (!constantTimeSecretEqual(signature, expected)) {
          return new Response("Invalid addon download signature.", { status: 403 });
        }
        // Re-check account status on every use; the exact addon entitlement is checked after loading its release row.
        const { data: member, error: memberError } = await supabase.from("members")
          .select("id,status").eq("id", memberId).maybeSingle();
        if (memberError) throw new Error("Could not verify addon account status.");
        if (!member || member.status !== "APPROVED") {
          return new Response("Addon download access is not active.", { status: 403 });
        }
        const { repository } = getAddonReleaseGitHubConfig();
        const { data: releaseRow, error: releaseError } = await supabase.from("releases")
          .select("id,addon_id,download_storage_provider,github_repository,github_release_id,github_release_tag,github_asset_id,github_asset_name,download_file_name,download_file_size,download_file_sha256")
          .eq("id", releaseId).maybeSingle();
        if (releaseError) throw new Error(releaseError.message);
        if (!releaseRow) return new Response("Addon package not found.", { status: 404 });
        const { data: entitlement, error: entitlementError } = await supabase.from("member_library")
          .select("addon_id").eq("member_id", memberId).eq("addon_id", String(releaseRow.addon_id))
          .is("revoked_at", null).maybeSingle();
        if (entitlementError) throw new Error("Could not verify addon download entitlement.");
        if (!entitlement) return new Response("Addon download access is not active.", { status: 403 });
        if (releaseRow.download_storage_provider !== "github_release" ||
            releaseRow.github_repository !== repository ||
            !Number.isSafeInteger(Number(releaseRow.github_release_id)) ||
            !Number.isSafeInteger(Number(releaseRow.github_asset_id)) ||
            !Number.isSafeInteger(Number(releaseRow.download_file_size)) ||
            !/^[a-f0-9]{64}$/.test(String(releaseRow.download_file_sha256 ?? ""))) {
          return new Response("Addon package not found.", { status: 404 });
        }

        const assetResponse = await fetch(
          "https://api.github.com/repos/" + repository + "/releases/assets/" + Number(releaseRow.github_asset_id),
          {
            headers: addonReleaseGitHubHeaders("application/octet-stream"),
            redirect: "manual",
            signal: AbortSignal.timeout(20000),
          },
        );
        let redirectUrl: string | null = null;
        let fileResponse: Response | null = null;
        if ([301, 302, 303, 307, 308].includes(assetResponse.status)) {
          const location = assetResponse.headers.get("location");
          if (!location) return new Response("GitHub did not provide an addon download URL.", { status: 502 });
          let assetUrl: URL;
          try { assetUrl = new URL(location); }
          catch { return new Response("GitHub returned an invalid addon download URL.", { status: 502 }); }
          if (assetUrl.protocol !== "https:" ||
              !assetUrl.hostname.toLowerCase().endsWith(".githubusercontent.com") ||
              assetUrl.username || assetUrl.password ||
              (assetUrl.port && assetUrl.port !== "443")) {
            console.error("Regular addon returned an unexpected private asset host:", assetUrl.hostname);
            return new Response("GitHub returned an untrusted addon download host.", { status: 502 });
          }
          redirectUrl = assetUrl.toString();
        } else if (assetResponse.ok && assetResponse.body) {
          fileResponse = assetResponse;
        } else {
          console.error("Private addon asset fetch failed:", assetResponse.status, (await assetResponse.text()).slice(0, 300));
          return new Response("Private addon download failed.", { status: 502 });
        }

        const safeName = String(releaseRow.download_file_name ?? releaseRow.github_asset_name ?? "addon-release.mcaddon")
          .replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 180);
        if (redirectUrl) {
          return new Response(null, {
            status: 302,
            headers: {
              Location: redirectUrl,
              "Cache-Control": "private, no-store, max-age=0",
              "Referrer-Policy": "no-referrer",
            },
          });
        }
        return new Response(fileResponse!.body, {
          status: 200,
          headers: {
            "Content-Type": "application/octet-stream",
            "Content-Disposition": "attachment; filename=\"" + safeName + "\"",
            "Cache-Control": "private, no-store",
            "Referrer-Policy": "no-referrer",
            ...(fileResponse!.headers.get("content-length")
              ? { "Content-Length": fileResponse!.headers.get("content-length")! }
              : {}),
          },
        });
      }

      if (action === "download_admin_suite_v2_build") {
        const buildId = String(url.searchParams.get("buildId") ?? "");
        const expires = Number(url.searchParams.get("expires"));
        const signature = String(url.searchParams.get("sig") ?? "");
        const now = Math.floor(Date.now() / 1000);
        if (!/^[0-9a-f-]{36}$/i.test(buildId) || !Number.isSafeInteger(expires) ||
            expires <= now || expires > now + 960 || !/^[A-Za-z0-9_-]{40,60}$/.test(signature)) {
          return new Response("Invalid or expired download link.", { status: 403 });
        }
        const expected = await signAdminSuiteV2Download(buildId, expires);
        if (!constantTimeSecretEqual(signature, expected)) return new Response("Invalid download signature.", { status: 403 });
        if (!ADMIN_SUITE_GITHUB_TOKEN || !ADMIN_SUITE_ARTIFACTS_REPOSITORY) {
          return new Response("Private artifact storage is not configured.", { status: 503 });
        }
        const { data: job, error: jobError } = await supabase.from("admin_suite_v2_builds")
          .select("id,member_id,gamertag,version_name,source_commit,target_minecraft_version,platform,status,is_downloadable,github_asset_id,source_id")
          .eq("id", buildId).maybeSingle();
        if (jobError) throw new Error(jobError.message);
        if (!job) return new Response("Build artifact not found.", { status: 404 });
        if (job.status !== "READY" || job.is_downloadable !== true || !Number.isSafeInteger(Number(job.github_asset_id))) {
          return new Response("This personal build is not ready.", { status: 404 });
        }
        const { data: source, error: sourceError } = await supabase.from("admin_suite_v2_sources")
          .select("id,status,source_commit,revision_number,is_current").eq("id", job.source_id).maybeSingle();
        if (sourceError) throw new Error(sourceError.message);
        if (!source || source.status !== "READY" || source.is_current !== true || source.source_commit !== job.source_commit) {
          return new Response("This personal build belongs to an archived Admin Suite version or source revision.", { status: 403 });
        }
        const { data: member, error: memberError } = await supabase.from("members")
          .select("id,gamertag,account_tier,status").eq("id", job.member_id).maybeSingle();
        if (memberError) throw new Error(memberError.message);
        if (!member || member.status !== "APPROVED" || String(member.account_tier || "FREE").toUpperCase() !== "SUITE" ||
            String(member.gamertag || "").trim().toLowerCase() !== String(job.gamertag || "").trim().toLowerCase()) {
          return new Response("Member access is no longer active.", { status: 403 });
        }
        const assetResponse = await fetch(
          "https://api.github.com/repos/" + ADMIN_SUITE_ARTIFACTS_REPOSITORY + "/releases/assets/" + Number(job.github_asset_id),
          {
            headers: {
              "Authorization": "Bearer " + ADMIN_SUITE_GITHUB_TOKEN,
              "Accept": "application/octet-stream",
              "X-GitHub-Api-Version": "2022-11-28",
              "User-Agent": "Heradigital-AdminSuite-v2-PrivateDownload",
            },
            redirect: "manual",
            signal: AbortSignal.timeout(20000),
          },
        );
        let redirectUrl: string | null = null;
        let fileResponse: Response | null = null;
        if ([301, 302, 303, 307, 308].includes(assetResponse.status)) {
          const location = assetResponse.headers.get("location");
          if (!location) return new Response("GitHub did not provide a download URL.", { status: 502 });
          let assetUrl: URL;
          try {
            assetUrl = new URL(location);
          } catch {
            return new Response("GitHub returned an invalid download URL.", { status: 502 });
          }
          // GitHub private release assets are served from short-lived HTTPS URLs.
          // Only redirect to GitHub's asset CDN; never turn this endpoint into an open redirect.
          if (assetUrl.protocol !== "https:" ||
              !assetUrl.hostname.toLowerCase().endsWith(".githubusercontent.com") ||
              assetUrl.username || assetUrl.password ||
              (assetUrl.port && assetUrl.port !== "443")) {
            console.error("Admin Suite v2 returned an unexpected private asset host:", assetUrl.hostname);
            return new Response("GitHub returned an untrusted download host.", { status: 502 });
          }
          redirectUrl = assetUrl.toString();
        } else if (assetResponse.ok && assetResponse.body) {
          // Compatibility fallback if GitHub returns the asset body instead of a CDN redirect.
          fileResponse = assetResponse;
        } else {
          console.error("Admin Suite v2 private asset fetch failed:", assetResponse.status, (await assetResponse.text()).slice(0, 300));
          return new Response("Private build download failed.", { status: 502 });
        }
        if (!redirectUrl && (!fileResponse?.ok || !fileResponse.body)) {
          return new Response("Private build artifact could not be retrieved.", { status: 502 });
        }
        const { error: eventError } = await supabase.from("admin_suite_v2_download_events").insert({
          build_id: buildId, member_id: member.id,
        });
        if (eventError) {
          console.error("Admin Suite v2 download tracking failed:", eventError.message);
          return new Response("Download could not be recorded. Please retry.", { status: 503 });
        }
        if (redirectUrl) {
          // The browser downloads directly from GitHub's temporary CDN URL.
          // This removes Supabase from the multi-megabyte file-transfer path.
          return new Response(null, {
            status: 302,
            headers: {
              "Location": redirectUrl,
              "Cache-Control": "private, no-store, max-age=0",
              "Referrer-Policy": "no-referrer",
            },
          });
        }
        const safe = (value: unknown) => String(value ?? "").replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 48);
        const version = safe(job.version_name);
        const target = safe(job.target_minecraft_version);
        const platform = safe(job.platform);
        const revision = Math.max(1, Number(source.revision_number) || 1);
        const filename = "AdminSuite-v" + version + "-r" + revision + "-MC-" + target + "-" + platform + ".mcaddon";
        return new Response(fileResponse!.body, {
          status: 200,
          headers: {
            "Content-Type": "application/zip",
            "Content-Disposition": "attachment; filename=\"" + filename + "\"",
            "Cache-Control": "private, no-store",
            "Referrer-Policy": "no-referrer",
            ...(fileResponse!.headers.get("content-length") ? { "Content-Length": fileResponse!.headers.get("content-length")! } : {}),
          },
        });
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

    // Binary upload route must run before JSON body parsing to keep the package streamed.
    if (req.method === "POST" && url.searchParams.get("action") === "admin_upload_addon_release_asset") {
      const authorization = String(req.headers.get("authorization") ?? "");
      const adminToken = authorization.match(/^Bearer\s+([a-f0-9]{64})$/i)?.[1] ?? "";
      await requireAdminLogin({ adminToken });
      const addonId = String(url.searchParams.get("addonId") ?? "").trim();
      if (!/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(addonId) || addonId === "heraclaus-suite") {
        throw new Error("Pilih addon biasa yang valid. Admin Suite memakai sistem upload terpisah.");
      }
      const fileName = String(url.searchParams.get("fileName") ?? "").trim();
      if (!fileName || fileName.length > 180 || /[\\/\u0000-\u001f\u007f]/.test(fileName)) {
        throw new Error("Nama file addon tidak valid.");
      }
      const fileSize = Number(url.searchParams.get("fileSize") ?? 0);
      if (!Number.isSafeInteger(fileSize) || fileSize < 4 || fileSize > 100 * 1024 * 1024) {
        throw new Error("Paket addon harus berukuran antara 4 byte dan 100 MB.");
      }
      return await uploadAddonReleaseAsset(req, addonId, fileName, fileSize, origin);
    }

    if (req.method === "POST" && url.searchParams.get("action") === "admin_upload_npc_preview_source") {
      const authorization = String(req.headers.get("authorization") ?? "");
      const adminToken = authorization.match(/^Bearer\s+([a-f0-9]{64})$/i)?.[1] ?? "";
      await requireAdminLogin({ adminToken });
      const fileName = String(url.searchParams.get("fileName") ?? "").trim();
      if (!fileName || fileName.length > 180 || /[\\/\u0000-\u001f\u007f]/.test(fileName)) {
        throw new Error("Nama file NPC package tidak valid.");
      }
      const fileSize = Number(url.searchParams.get("fileSize") ?? 0);
      if (!Number.isSafeInteger(fileSize) || fileSize < 4 || fileSize > NPC_SOURCE_MAX_BYTES) {
        throw new Error("NPC package must be between 4 bytes and 100 MB.");
      }
      normalizeNpcSourceAssetName(fileName);
      const addonId = String(url.searchParams.get("addonId") ?? "").trim();
      if (addonId && (!/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(addonId) || addonId === "heraclaus-suite")) {
        throw new Error("Addon ID untuk model preview tidak valid.");
      }
      return await uploadNpcPreviewSourceAsset(req, fileName, fileSize, origin, addonId);
    }

    // -------------------------------------------------------------------------
    // POST Actions
    // -------------------------------------------------------------------------
    const rawBody = await req.text();
    const data: Record<string, unknown> = rawBody ? JSON.parse(rawBody) : {};
    const action = String(data.action ?? "");

    if (action === "internal_npc_preview_processing_callback") {
      return await handleNpcProcessingCallback(req, data, rawBody, origin);
    }

    // ---------------- Admin Suite v2 private workflow callbacks ----------------
    if (action === "internal_admin_suite_v2_source_upload_sign") {
      if (!constantTimeSecretEqual(String(data.buildSecret ?? ""), ADMIN_SUITE_BUILD_CALLBACK_SECRET)) {
        return jsonResponse({ status: "error", message: "Unauthorized v2 source upload request." }, origin, 401);
      }
      const sourceId = String(data.sourceId ?? "");
      const uploadPath = String(data.uploadPath ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(sourceId) || !/^uploads\/[0-9a-f-]{36}\.zip$/i.test(uploadPath)) {
        throw new Error("Invalid v2 source staging request.");
      }
      const { data: source, error } = await supabase.from("admin_suite_v2_sources")
        .select("id,status,upload_path").eq("id", sourceId).maybeSingle();
      if (error || !source || source.status !== "IMPORTING" || source.upload_path !== uploadPath) {
        throw new Error("Source is not waiting for this staged upload.");
      }
      const { data: listed, error: listError } = await supabase.storage.from(ADMIN_SUITE_V2_SOURCE_UPLOAD_BUCKET)
        .list("uploads", { search: uploadPath.split("/").pop(), limit: 5 });
      if (listError || !(listed ?? []).some(item => item.name === uploadPath.split("/").pop())) {
        throw new Error("Staged Admin Suite source archive was not found.");
      }
      const { data: signed, error: signedError } = await supabase.storage.from(ADMIN_SUITE_V2_SOURCE_UPLOAD_BUCKET)
        .createSignedUrl(uploadPath, 900);
      if (signedError || !signed?.signedUrl) throw new Error("Could not sign staged source URL: " + (signedError?.message ?? "unknown error"));
      return jsonResponse({ status: "success", downloadUrl: new URL(String(signed.signedUrl), SUPABASE_URL).toString(), expiresInSeconds: 900 }, origin);
    }

    if (action === "internal_admin_suite_v2_source_import_finish") {
      if (!constantTimeSecretEqual(String(data.buildSecret ?? ""), ADMIN_SUITE_BUILD_CALLBACK_SECRET)) {
        return jsonResponse({ status: "error", message: "Unauthorized v2 source import callback." }, origin, 401);
      }
      const sourceId = String(data.sourceId ?? "");
      const sourceCommit = String(data.sourceCommit ?? "").trim().toLowerCase();
      const sourceTag = String(data.sourceTag ?? "").trim();
      const uploadPath = String(data.uploadPath ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(sourceId) || !/^[a-f0-9]{40}$/.test(sourceCommit) ||
          !/^heradigital\/admin-suite\/v2\/[0-9a-f-]{36}\/r[0-9]+-[0-9]+-[0-9]+$/.test(sourceTag) ||
          !/^uploads\/[0-9a-f-]{36}\.zip$/i.test(uploadPath)) throw new Error("Invalid source import completion metadata.");
      const { data: source, error } = await supabase.from("admin_suite_v2_sources")
        .select("id,status,upload_path,source_commit,version_name,revision_number,revision_kind,release_id,release_date,release_metadata,target_minecraft_version")
        .eq("id", sourceId).maybeSingle();
      if (error || !source) throw new Error("Admin Suite v2 source record not found.");
      if (source.status === "READY" && String(source.source_commit ?? "").toLowerCase() === sourceCommit) {
        return jsonResponse({ status: "success", sourceId, sourceCommit, sourceStatus: "READY", alreadyPublished: true }, origin);
      }
      if (source.status !== "IMPORTING" || source.upload_path !== uploadPath) {
        return jsonResponse({ status: "success", staleImport: true, sourceId }, origin);
      }
      const targetMinecraftVersion = normalizeExactBedrockVersion(source.target_minecraft_version);
      if (!targetMinecraftVersion) {
        throw new Error("Admin must assign a valid Minecraft version before publishing this source.");
      }
      if (String(source.target_minecraft_version ?? "").trim() !== targetMinecraftVersion) {
        const { data: normalizedSource, error: normalizeError } = await supabase.from("admin_suite_v2_sources")
          .update({ target_minecraft_version: targetMinecraftVersion, updated_at: new Date().toISOString() })
          .eq("id", sourceId).eq("status", "IMPORTING").eq("upload_path", uploadPath)
          .select("id").maybeSingle();
        if (normalizeError) throw new Error("Could not normalize source Minecraft target: " + normalizeError.message);
        if (!normalizedSource) throw new Error("Source changed while normalizing its Minecraft target. Retry the source import.");
      }
      const publishedAt = new Date().toISOString();
      const metadata = source.release_metadata && typeof source.release_metadata === "object"
        ? source.release_metadata as Record<string, unknown> : {};
      const revisionKind = String(source.revision_kind ?? "RELEASE").toUpperCase();
      let releaseId = Number(source.release_id);
      const releaseFields = {
        addon_id: "heraclaus-suite",
        version_name: source.version_name,
        mc_version: targetMinecraftVersion,
        release_date: source.release_date,
        download_link: "{}",
        download_realms_url: "",
        download_bds_url: "",
        special: metadata.special ?? "",
        added: metadata.added ?? "",
        fixed: metadata.fixed ?? "",
        removed: metadata.removed ?? "",
        maintenance: metadata.changed ?? metadata.maintenance ?? "",
        sort_order: publishedAt,
        ...(typeof metadata.thumbnail_url === "string" && metadata.thumbnail_url
          ? { thumbnail_url: metadata.thumbnail_url }
          : {}),
      };
      if (revisionKind === "RELEASE") {
        const { data: suiteProduct, error: suiteLookupError } = await supabase.from("addons")
          .select("id").eq("id", "heraclaus-suite").maybeSingle();
        if (suiteLookupError || !suiteProduct) throw new Error("Existing Admin Suite Library product was not found.");
        if (!Number.isSafeInteger(releaseId) || releaseId <= 0) {
          const { data: matchingReleases, error: matchError } = await supabase.from("releases")
            .select("id").eq("addon_id", "heraclaus-suite")
            .ilike("version_name", String(source.version_name))
            .order("release_date", { ascending: false }).order("id", { ascending: false }).limit(1);
          if (matchError) throw new Error("Could not check existing Admin Suite Library release: " + matchError.message);
          const existingRelease = (matchingReleases ?? [])[0] ?? null;
          if (existingRelease) {
            releaseId = Number(existingRelease.id);
            if (!Number.isSafeInteger(releaseId) || releaseId <= 0) throw new Error("Existing Admin Suite Library release returned an invalid ID.");
            const { error: updateExistingError } = await supabase.from("releases").update(releaseFields)
              .eq("id", releaseId).eq("addon_id", "heraclaus-suite");
            if (updateExistingError) throw new Error("Could not update existing Admin Suite Library release: " + updateExistingError.message);
          } else {
            const releaseRecordId = Date.now();
            const { data: insertedRelease, error: releaseInsertError } = await supabase.from("releases")
              .insert({ ...releaseFields, id: releaseRecordId, thumbnail_url: metadata.thumbnail_url ?? "", downloads: 0 })
              .select("id").single();
            if (releaseInsertError || !insertedRelease) {
              throw new Error("Could not publish Admin Suite release record: " + (releaseInsertError?.message || "database did not return a release ID"));
            }
            releaseId = Number(insertedRelease.id);
          }
        } else {
          const { error: updateExistingError } = await supabase.from("releases").update(releaseFields)
            .eq("id", releaseId).eq("addon_id", "heraclaus-suite");
          if (updateExistingError) throw new Error("Could not update existing Admin Suite Library release: " + updateExistingError.message);
        }
      } else if (revisionKind === "PATCH") {
        if (!Number.isSafeInteger(releaseId) || releaseId <= 0) throw new Error("Patch source is not linked to an existing Admin Suite Library release.");
        const { error: patchReleaseError } = await supabase.from("releases").update(releaseFields)
          .eq("id", releaseId).eq("addon_id", "heraclaus-suite");
        if (patchReleaseError) throw new Error("Could not update Admin Suite patch changelog: " + patchReleaseError.message);
      } else {
        throw new Error("Invalid Admin Suite publication type.");
      }

      const { data: release, error: releaseError } = await supabase.from("releases")
        .select("id,addon_id,version_name,mc_version,release_date,special,added,fixed,removed,maintenance,thumbnail_url")
        .eq("id", releaseId).eq("addon_id", "heraclaus-suite").maybeSingle();
      if (releaseError || !release) throw new Error("Admin Suite Library release record is missing.");

      const { error: productError } = await supabase.from("addons").update({
        version: source.version_name,
        mc_version: targetMinecraftVersion,
        updated_at: publishedAt,
        ...(release.thumbnail_url ? { image_url: release.thumbnail_url } : {}),
      }).eq("id", "heraclaus-suite");
      if (productError) throw new Error("Could not update Admin Suite Library product: " + productError.message);

      const { error: oldCurrentError } = await supabase.from("admin_suite_v2_sources")
        .update({ is_current: false, updated_at: publishedAt })
        .eq("version_name", source.version_name).eq("is_current", true).neq("id", sourceId);
      if (oldCurrentError) throw new Error(oldCurrentError.message);
      const { error: readyError } = await supabase.from("admin_suite_v2_sources").update({
        source_commit: sourceCommit, source_tag: sourceTag, release_id: releaseId,
        status: "READY", is_current: true, error_message: null, updated_at: publishedAt,
      }).eq("id", sourceId).eq("status", "IMPORTING");
      if (readyError) throw new Error(readyError.message);
      await supabase.storage.from(ADMIN_SUITE_V2_SOURCE_UPLOAD_BUCKET).remove([uploadPath]);

      // Every RELEASE and PATCH is announced after its source commit is published.
      let releaseAnnouncement: Awaited<ReturnType<typeof postReleaseAnnouncement>> | null = null;
      try {
        const announcement = await postReleaseAnnouncement({
          productName: "Admin Suite Pro",
          addonId: "heraclaus-suite",
          version: String(release.version_name),
          releaseDate: String(release.release_date),
          minecraftVersion: targetMinecraftVersion,
          special: String(release.special ?? ""),
          added: String(release.added ?? ""),
          fixed: String(release.fixed ?? ""),
          removed: String(release.removed ?? ""),
          changed: String(release.maintenance ?? ""),
          revisionKind,
          revisionNumber: Number(source.revision_number ?? 1),
        });
        releaseAnnouncement = announcement;
        if (!announcement.ok) console.error("Admin Suite v2 release/patch announcement was not delivered:", announcement.error);
      } catch (announcementError) {
        const announcementFailure = String(announcementError).slice(0, 1000);
        releaseAnnouncement = {
          ok: false, configured: true, status: 0, error: announcementFailure,
          releaseChannel: { ok: false, configured: true, status: 0, error: announcementFailure },
          globalChannel: { ok: false, configured: true, status: 0, error: announcementFailure },
        };
        console.error("Admin Suite v2 release/patch announcement failed:", String(announcementError));
      }
      const suiteAnnouncementStatusUpdate = await supabase.from("releases").update(
        discordAnnouncementDbUpdate(releaseAnnouncement!)
      ).eq("id", releaseId).eq("addon_id", "heraclaus-suite");
      if (suiteAnnouncementStatusUpdate.error) console.error("Could not persist Admin Suite Discord announcement status:", suiteAnnouncementStatusUpdate.error.message);
      return jsonResponse({
        status: "success", sourceId, sourceCommit, sourceStatus: "READY",
        targetMinecraftVersion, revisionKind, revisionNumber: Number(source.revision_number ?? 1),
        releaseAnnouncement,
      }, origin);
    }

    if (action === "internal_admin_suite_v2_source_import_failed") {
      if (!constantTimeSecretEqual(String(data.buildSecret ?? ""), ADMIN_SUITE_BUILD_CALLBACK_SECRET)) {
        return jsonResponse({ status: "error", message: "Unauthorized v2 source import failure callback." }, origin, 401);
      }
      const sourceId = String(data.sourceId ?? "");
      const uploadPath = String(data.uploadPath ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(sourceId)) throw new Error("Invalid v2 source ID.");
      const message = String(data.errorMessage ?? "Source import failed.").slice(0, 1000);
      const { error } = await supabase.from("admin_suite_v2_sources").update({
        status: "FAILED", error_message: message, updated_at: new Date().toISOString(),
      }).eq("id", sourceId).in("status", ["IMPORT_QUEUED", "IMPORTING"]);
      if (error) throw new Error(error.message);
      if (/^uploads\/[0-9a-f-]{36}\.zip$/i.test(uploadPath)) await supabase.storage.from(ADMIN_SUITE_V2_SOURCE_UPLOAD_BUCKET).remove([uploadPath]);
      return jsonResponse({ status: "success", sourceId, sourceStatus: "FAILED" }, origin);
    }

    if (action === "internal_admin_suite_v2_build_source_ref") {
      if (!constantTimeSecretEqual(String(data.buildSecret ?? ""), ADMIN_SUITE_BUILD_CALLBACK_SECRET)) {
        return jsonResponse({ status: "error", message: "Unauthorized v2 build source lookup." }, origin, 401);
      }
      const buildId = String(data.buildId ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(buildId)) throw new Error("Invalid v2 build ID.");
      const { data: job, error } = await supabase.from("admin_suite_v2_builds")
        .select("id,status,source_commit,expires_at,source_id").eq("id", buildId).maybeSingle();
      if (error) throw new Error(error.message);
      if (!job || job.status !== "QUEUED" || new Date(job.expires_at).getTime() <= Date.now()) {
        throw new Error("Build is missing, expired, or no longer queued.");
      }
      const { data: source, error: sourceError } = await supabase.from("admin_suite_v2_sources")
        .select("id,status,is_current,source_commit").eq("id", job.source_id).maybeSingle();
      if (sourceError || !source || source.status !== "READY" || source.is_current !== true || source.source_commit !== job.source_commit) {
        throw new Error("This build belongs to an archived Admin Suite version or source revision.");
      }
      return jsonResponse({ status: "success", buildId, sourceCommit: job.source_commit }, origin);
    }

    if (action === "internal_admin_suite_v2_build_get") {
      if (!constantTimeSecretEqual(String(data.buildSecret ?? ""), ADMIN_SUITE_BUILD_CALLBACK_SECRET)) {
        return jsonResponse({ status: "error", message: "Unauthorized v2 build callback." }, origin, 401);
      }
      const buildId = String(data.buildId ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(buildId)) throw new Error("Invalid v2 build ID.");
      const { data: job, error: jobError } = await supabase.from("admin_suite_v2_builds")
        .select("id,source_id,member_id,gamertag,version_name,source_commit,target_minecraft_version,platform,license_token,status,expires_at")
        .eq("id", buildId).maybeSingle();
      if (jobError) throw new Error(jobError.message);
      if (!job || job.status !== "QUEUED" || new Date(job.expires_at).getTime() <= Date.now()) throw new Error("Build job is missing, expired, or already claimed.");
      const { data: source, error: sourceError } = await supabase.from("admin_suite_v2_sources")
        .select("id,status,source_commit,version_name,revision_number,target_minecraft_version,is_current,release_metadata").eq("id", job.source_id).maybeSingle();
      if (sourceError || !source || source.status !== "READY" || source.is_current !== true || source.source_commit !== job.source_commit) {
        await supabase.from("admin_suite_v2_builds").update({ status: "FAILED", error_message: "Pinned source is no longer READY.", license_token: "[REDACTED]", completed_at: new Date().toISOString() }).eq("id", buildId).eq("status", "QUEUED");
        throw new Error("Pinned source is no longer available for build.");
      }
      const { data: member, error: memberError } = await supabase.from("members")
        .select("id,gamertag,account_tier,status").eq("id", job.member_id).maybeSingle();
      if (memberError) throw new Error(memberError.message);
      if (!member || member.status !== "APPROVED" || String(member.account_tier || "FREE").toUpperCase() !== "SUITE" ||
          String(member.gamertag || "").trim().toLowerCase() !== String(job.gamertag || "").trim().toLowerCase()) {
        await supabase.from("admin_suite_v2_builds").update({ status: "FAILED", error_message: "Member access or registered gamertag changed before build.", license_token: "[REDACTED]", completed_at: new Date().toISOString() }).eq("id", buildId).eq("status", "QUEUED");
        throw new Error("Member access or registered gamertag changed before build.");
      }
      if (String(source.target_minecraft_version ?? "") !== String(job.target_minecraft_version ?? "") ||
          !isValidBedrockVersion(job.target_minecraft_version)) {
        throw new Error("The build target no longer matches the exact Minecraft Bedrock Stable version assigned to this source revision.");
      }
      const { data: claimed, error: claimError } = await supabase.from("admin_suite_v2_builds")
        .update({ status: "BUILDING", started_at: new Date().toISOString(), error_message: null })
        .eq("id", buildId).eq("status", "QUEUED").select("id").maybeSingle();
      if (claimError) throw new Error(claimError.message);
      if (!claimed) throw new Error("Build job has already been claimed.");
      const sourceMetadata = source.release_metadata && typeof source.release_metadata === "object"
        ? source.release_metadata as Record<string, unknown> : {};
      const scriptApiBeta = sourceMetadata.script_api_beta && typeof sourceMetadata.script_api_beta === "object"
        ? sourceMetadata.script_api_beta as Record<string, unknown> : {};
      return jsonResponse({
        status: "success", buildId, gamertag: job.gamertag, licenseToken: job.license_token,
        sourceId: job.source_id, sourceCommit: job.source_commit, versionName: job.version_name,
        revisionNumber: source.revision_number, targetMinecraftVersion: job.target_minecraft_version,
        scriptApiBeta, platform: job.platform,
      }, origin);
    }

    if (action === "internal_admin_suite_v2_build_finish") {
      if (!constantTimeSecretEqual(String(data.buildSecret ?? ""), ADMIN_SUITE_BUILD_CALLBACK_SECRET)) {
        return jsonResponse({ status: "error", message: "Unauthorized v2 build completion callback." }, origin, 401);
      }
      const buildId = String(data.buildId ?? "");
      const sourceCommit = String(data.sourceCommit ?? "").trim().toLowerCase();
      const assetId = Number(data.assetId), size = Number(data.artifactSize);
      const tag = String(data.githubReleaseTag ?? "").trim();
      const sha = String(data.artifactSha256 ?? "").trim().toLowerCase();
      if (!/^[0-9a-f-]{36}$/i.test(buildId) || !/^[a-f0-9]{40}$/.test(sourceCommit) ||
          !Number.isSafeInteger(assetId) || assetId <= 0 || !Number.isSafeInteger(size) || size <= 0 ||
          !/^[A-Za-z0-9._-]{6,180}$/.test(tag) || !/^[a-f0-9]{64}$/.test(sha)) throw new Error("Invalid v2 build completion metadata.");
      const { data: job, error: jobError } = await supabase.from("admin_suite_v2_builds")
        .select("id,source_commit,status,member_id,gamertag,version_name,target_minecraft_version,platform")
        .eq("id", buildId).maybeSingle();
      if (jobError || !job) throw new Error("Admin Suite v2 build record not found.");
      if (job.source_commit !== sourceCommit) throw new Error("Builder source commit does not match the immutable build record.");
      if (job.status !== "BUILDING") return jsonResponse({ status: "success", staleBuildCallback: true }, origin);
      const scriptApiVersions = data.scriptApiVersions && typeof data.scriptApiVersions === "object"
        ? data.scriptApiVersions as Record<string, unknown> : {};
      const serverVersion = String(scriptApiVersions.server ?? "").trim();
      const serverUiVersion = String(scriptApiVersions.serverUi ?? "").trim();
      const parsedServer = parseBedrockStableBetaPackageVersion(serverVersion);
      const parsedServerUi = serverUiVersion ? parseBedrockStableBetaPackageVersion(serverUiVersion) : null;
      if (!parsedServer || parsedServer.minecraftVersion !== String(job.target_minecraft_version) ||
          (serverUiVersion && (!parsedServerUi || parsedServerUi.minecraftVersion !== String(job.target_minecraft_version)))) {
        throw new Error("Build callback Script API Beta versions do not match the assigned Bedrock Stable target.");
      }
      const { error: archiveError } = await supabase.from("admin_suite_v2_builds").update({ is_downloadable: false })
        .eq("member_id", job.member_id).eq("version_name", job.version_name).eq("platform", job.platform)
        .eq("is_downloadable", true).neq("id", buildId)
        .neq("target_minecraft_version", job.target_minecraft_version);
      if (archiveError) throw new Error("Could not archive replaced personal builds: " + archiveError.message);
      const { error: finishError } = await supabase.from("admin_suite_v2_builds").update({
        status: "READY", github_release_tag: tag, github_asset_id: assetId,
        artifact_sha256: sha, artifact_size: size, is_downloadable: true,
        script_server_version: serverVersion,
        script_server_ui_version: serverUiVersion || null,
        protection_metadata: data.protection && typeof data.protection === "object" ? data.protection : {},
        license_token: "[REDACTED]", error_message: null, completed_at: new Date().toISOString(),
      }).eq("id", buildId).eq("status", "BUILDING");
      if (finishError) throw new Error(finishError.message);
      return jsonResponse({ status: "success", buildId, buildStatus: "READY" }, origin);
    }

    if (action === "internal_admin_suite_v2_build_fail") {
      if (!constantTimeSecretEqual(String(data.buildSecret ?? ""), ADMIN_SUITE_BUILD_CALLBACK_SECRET)) {
        return jsonResponse({ status: "error", message: "Unauthorized v2 build failure callback." }, origin, 401);
      }
      const buildId = String(data.buildId ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(buildId)) throw new Error("Invalid v2 build ID.");
      const message = String(data.errorMessage ?? "Personal build failed.").slice(0, 1500);
      const { error } = await supabase.from("admin_suite_v2_builds").update({
        status: "FAILED", error_message: message, license_token: "[REDACTED]", completed_at: new Date().toISOString(),
      }).eq("id", buildId).in("status", ["QUEUED", "BUILDING"]);
      if (error) throw new Error(error.message);
      return jsonResponse({ status: "success", buildId, buildStatus: "FAILED" }, origin);
    }

    // Private GitHub Actions callback channel. These actions never accept a member token.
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
      const releaseAnnouncement = await postReleaseAnnouncement({
        productName: "Admin Suite Free",
        addonId: "heraclaus-suite",
        version: freeData.version,
        releaseDate: new Date().toISOString().slice(0, 10),
        special: freeData.special,
      });
      return jsonResponse({ status: "success", freeVersion: freeData, releaseAnnouncement }, origin);
    }

    // ---- Global Announcement ----
    if (action === "admin_send_announcement") {
      await requireAdminLogin(data);
      const subjectEn = String(data.subjectEn ?? data.subject ?? "").trim().slice(0, 240);
      const subjectId = String(data.subjectId ?? data.subject ?? "").trim().slice(0, 240);
      const bodyEn = String(data.bodyEn ?? data.body ?? "").trim().slice(0, 3800);
      const bodyId = String(data.bodyId ?? data.body ?? "").trim().slice(0, 3800);
      const imageUrl = String(data.imageUrl ?? "").trim();
      if (!subjectEn || !subjectId || !bodyEn || !bodyId) throw new Error("Judul dan isi pengumuman dalam Bahasa Inggris serta Bahasa Indonesia wajib diisi.");
      if (imageUrl && !/^https:\/\//i.test(imageUrl)) throw new Error("URL gambar pengumuman harus menggunakan HTTPS.");
      const payload: Record<string, unknown> = {
        content: "📣 @everyone **HERACLAUS DIGITAL · GLOBAL ANNOUNCEMENT**",
        allowed_mentions: { parse: ["everyone"] },
        embeds: [
          {
            title: `🇬🇧 ${subjectEn}`.slice(0, 256),
            description: bodyEn,
            color: 15105570,
            footer: { text: "HERACLAUS DIGITAL · OFFICIAL ANNOUNCEMENT" },
            timestamp: new Date().toISOString(),
            ...(imageUrl ? { image: { url: imageUrl } } : {}),
          },
          {
            title: `🇮🇩 ${subjectId}`.slice(0, 256),
            description: bodyId,
            color: 15105570,
            footer: { text: "HERACLAUS DIGITAL · PENGUMUMAN RESMI" },
            timestamp: new Date().toISOString(),
          },
        ],
      };
      const delivery = await postDiscord(DISCORD_WEBHOOK_UPDATE, payload);
      if (!delivery.ok) return jsonResponse({
        status: "error",
        message: delivery.configured ? `Pengumuman gagal dikirim ke Discord (HTTP ${delivery.status || "network"}): ${delivery.error}` : "Secret DISCORD_WEBHOOK_UPDATE belum dikonfigurasi.",
        discord: delivery,
      }, origin);
      return jsonResponse({
        status: "success",
        message: "Announcement sent successfully to Discord only. Release and announcement emails are temporarily disabled.",
        discord: delivery,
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
    // ---------------- Admin Suite v2 admin and member actions ----------------
    if (action === "admin_suite_v2_prepare_upload") {
      await requireAdminLogin(data);
      const declaredSize = Number(data.fileSize ?? 0);
      if (!Number.isSafeInteger(declaredSize) || declaredSize < 1 || declaredSize > 50 * 1024 * 1024) {
        throw new Error("Source ZIP must be between 1 byte and 50 MB.");
      }
      const uploadPath = "uploads/" + crypto.randomUUID() + ".zip";
      const { data: signed, error } = await supabase.storage.from(ADMIN_SUITE_V2_SOURCE_UPLOAD_BUCKET)
        .createSignedUploadUrl(uploadPath, { upsert: false });
      if (error || !signed?.signedUrl) throw new Error("Could not prepare private v2 source upload: " + (error?.message ?? "signed upload unavailable"));
      if (!SUPABASE_ANON_KEY) throw new Error("Supabase anon key is not configured.");
      return jsonResponse({
        status: "success", uploadPath,
        uploadUrl: new URL(String(signed.signedUrl), SUPABASE_URL).toString(),
        uploadAuthorization: "Bearer " + SUPABASE_ANON_KEY,
        uploadApiKey: SUPABASE_ANON_KEY,
      }, origin);
    }

    if (action === "admin_suite_v2_admin_catalog") {
      await requireAdminLogin(data);
      const { data: rows, error } = await supabase.from("admin_suite_v2_sources")
        .select("id,version_name,revision_number,revision_kind,supersedes_source_id,is_current,release_id,release_date,target_minecraft_version,status,source_commit,error_message,created_at,updated_at,notes_en,notes_id,release_metadata")
        .neq("status", "DISABLED")
        .order("release_date", { ascending: false }).order("revision_number", { ascending: false });
      if (error) throw new Error(error.message);
      const releaseIds = (rows ?? []).map((row) => Number(row.release_id)).filter((id) => Number.isSafeInteger(id) && id > 0);
      const { data: releaseStatuses, error: releaseStatusError } = releaseIds.length
        ? await supabase.from("releases").select("id,discord_announcement_status,discord_announcement_error,discord_announcement_sent_at").in("id", releaseIds)
        : { data: [], error: null };
      if (releaseStatusError) throw new Error("Could not load Discord announcement status: " + releaseStatusError.message);
      const statusByReleaseId = new Map((releaseStatuses ?? []).map((row) => [String(row.id), row]));
      const sourcesWithAnnouncement = (rows ?? []).map((row) => ({
        ...row,
        discord_announcement_status: statusByReleaseId.get(String(row.release_id))?.discord_announcement_status ?? null,
        discord_announcement_error: statusByReleaseId.get(String(row.release_id))?.discord_announcement_error ?? "",
      }));
      let latestStableApi: AdminSuiteV2StableApiTarget | null = null;
      let detectorError = "";
      try {
        latestStableApi = await getLatestBedrockStableBetaApiTarget();
      } catch (detectError) {
        detectorError = String((detectError as Error)?.message ?? detectError).slice(0, 500);
      }
      return jsonResponse({ status: "success", sources: sourcesWithAnnouncement, latestStableApi, detectorError }, origin);
    }

    if (action === "admin_suite_v2_delete_source") {
      await requireAdminLogin(data);
      const sourceId = String(data.sourceId ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(sourceId)) throw new Error("Source ID tidak valid.");
      const { data: source, error: sourceError } = await supabase.from("admin_suite_v2_sources")
        .select("id,status,version_name,revision_number,release_id,upload_path,source_commit,is_current")
        .eq("id", sourceId).maybeSingle();
      if (sourceError || !source) throw new Error("Rilis source tidak ditemukan.");
      const status = String(source.status ?? "").toUpperCase();
      const deletableStatuses = ["READY", "FAILED", "SCAN_FAILED", "DISABLED", "IMPORTING"];
      if (!deletableStatuses.includes(status)) {
        throw new Error("Status rilis tidak dikenal atau tidak dapat dihapus: " + status);
      }
      const { count: activeBuildCount, error: buildCheckError } = await supabase.from("admin_suite_v2_builds")
        .select("id", { count: "exact", head: true })
        .eq("source_id", sourceId).in("status", ["QUEUED", "BUILDING"]);
      if (buildCheckError) throw new Error("Tidak dapat memeriksa proses build aktif: " + buildCheckError.message);
      if ((activeBuildCount ?? 0) > 0) {
        throw new Error("Rilis ini masih memiliki build member yang berjalan. Coba hapus setelah build selesai.");
      }
      const { count: buildHistoryCount, error: buildHistoryError } = await supabase.from("admin_suite_v2_builds")
        .select("id", { count: "exact", head: true }).eq("source_id", sourceId);
      if (buildHistoryError) throw new Error("Tidak dapat memeriksa riwayat build: " + buildHistoryError.message);

      // Failed imports with no committed source, product release, or member
      // build history can be physically removed. Everything else is archived.
      const canHardDelete = !source.source_commit && !source.release_id && (buildHistoryCount ?? 0) === 0;
      if (canHardDelete) {
        // IMPORTING rows are removable too. Removing the row makes the workflow
        // completion callback stale; its upload path is cleaned up below.
        const { error: deleteError } = await supabase.from("admin_suite_v2_sources")
          .delete().eq("id", sourceId).in("status", ["IMPORTING", "FAILED", "SCAN_FAILED", "DISABLED"]);
        if (deleteError) throw new Error("Gagal menghapus rilis/import: " + deleteError.message);
      } else {
        const { error: archiveError } = await supabase.from("admin_suite_v2_sources")
          .update({ status: "DISABLED", is_current: false, updated_at: new Date().toISOString() })
          .eq("id", sourceId).in("status", ["READY", "FAILED", "SCAN_FAILED", "DISABLED", "IMPORTING"]);
        if (archiveError) throw new Error("Gagal mengarsipkan rilis: " + archiveError.message);
        const { error: revokeError } = await supabase.from("admin_suite_v2_builds")
          .update({ is_downloadable: false })
          .eq("source_id", sourceId);
        if (revokeError) throw new Error("Rilis sudah dinonaktifkan, tetapi pencabutan link build perlu diperiksa: " + revokeError.message);
      }
      if (Number(source.release_id) > 0) {
        const { error: changelogDeleteError } = await supabase.from("releases").delete()
          .eq("id", Number(source.release_id)).eq("addon_id", "heraclaus-suite");
        if (changelogDeleteError) throw new Error("Source ditangani, tetapi changelog rilis gagal dihapus: " + changelogDeleteError.message);
      }
      if (source.upload_path) {
        const { error: cleanupError } = await supabase.storage.from(ADMIN_SUITE_V2_SOURCE_UPLOAD_BUCKET).remove([String(source.upload_path)]);
        if (cleanupError) console.warn("Admin Suite staging cleanup failed:", cleanupError.message);
      }
      return jsonResponse({
        status: "success", sourceId, versionName: source.version_name,
        revisionNumber: source.revision_number, archived: !canHardDelete,
        changelogDeleted: Number(source.release_id) > 0,
      }, origin);
    }

    if (action === "admin_suite_v2_publish_source") {
      await requireAdminLogin(data);
      const versionName = String(data.versionName ?? "").trim().replace(/^v(?=\d)/i, "");
      const releaseDate = String(data.releaseDate ?? "").trim();
      const revisionKind = String(data.revisionKind ?? "RELEASE").toUpperCase();
      const uploadPath = String(data.uploadPath ?? "");
      const requestedMinecraftVersion = String(data.targetMinecraftVersion ?? data.mcVersion ?? "").trim();
      const targetMinecraftVersion = normalizeExactBedrockVersion(requestedMinecraftVersion) ?? "";
      if (!/^v?\d+\.\d+\.\d+$/i.test(versionName)) throw new Error("Versi Admin Suite harus memakai format X.Y.Z.");
      const parsedReleaseDate = new Date(releaseDate + "T00:00:00.000Z");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(releaseDate) ||
          !Number.isFinite(parsedReleaseDate.getTime()) ||
          parsedReleaseDate.toISOString().slice(0, 10) !== releaseDate) {
        throw new Error("Tanggal rilis tidak valid.");
      }
      if (!["RELEASE", "PATCH"].includes(revisionKind)) throw new Error("Jenis revisi tidak valid.");
      if (!targetMinecraftVersion) throw new Error("Versi Minecraft Bedrock harus memakai format X.Y.Z, contoh 26.71.0.");
      if (!/^uploads\/[0-9a-f-]{36}\.zip$/i.test(uploadPath)) throw new Error("Upload BP dan RP melalui pemilih folder sebelum menyimpan source.");
      const { data: staged, error: stagedError } = await supabase.storage.from(ADMIN_SUITE_V2_SOURCE_UPLOAD_BUCKET)
        .list("uploads", { search: uploadPath.split("/").pop(), limit: 5 });
      if (stagedError || !(staged ?? []).some(item => item.name === uploadPath.split("/").pop())) {
        throw new Error("Uploaded Admin Suite source ZIP was not found in private staging.");
      }

      let revisionNumber = 1;
      let supersedesSourceId: string | null = null;
      let retrySourceId: string | null = null;
      let baseSourceCommit = "";
      if (revisionKind === "PATCH") {
        supersedesSourceId = String(data.supersedesSourceId ?? "");
        if (!/^[0-9a-f-]{36}$/i.test(supersedesSourceId)) throw new Error("Pilih rilis aktif yang akan menerima patch.");
        const { data: parent, error: parentError } = await supabase.from("admin_suite_v2_sources")
          .select("id,release_id,version_name,revision_number,status,is_current,source_commit")
          .eq("id", supersedesSourceId).maybeSingle();
        if (parentError || !parent || parent.is_current !== true || parent.status !== "READY" ||
            String(parent.version_name) !== versionName || !/^[a-f0-9]{40}$/i.test(String(parent.source_commit ?? ""))) {
          throw new Error("Patch hanya dapat dibuat dari revisi aktif yang READY dengan nama versi yang sama.");
        }
        revisionNumber = Number(parent.revision_number) + 1;
        baseSourceCommit = String(parent.source_commit).toLowerCase();
        const { data: failedPatchRows, error: failedPatchLookupError } = await supabase.from("admin_suite_v2_sources")
          .select("id,status,source_commit")
          .eq("version_name", versionName).eq("revision_number", revisionNumber).limit(1);
        if (failedPatchLookupError) throw new Error(failedPatchLookupError.message);
        const failedPatch = (failedPatchRows ?? []).find(row => row.status === "FAILED" && !row.source_commit);
        if (failedPatch) retrySourceId = String(failedPatch.id);
        else if ((failedPatchRows ?? []).length) {
          throw new Error("Revisi patch ini sudah pernah dibuat. Gunakan revisi berikutnya setelah memperbaiki source yang gagal.");
        }
      } else {
        const { data: existing, error: existingError } = await supabase.from("admin_suite_v2_sources")
          .select("id,status,source_commit,revision_number")
          .eq("version_name", versionName).order("revision_number", { ascending: false }).limit(1);
        if (existingError) throw new Error(existingError.message);
        const failedImport = (existing ?? []).find(row =>
          row.status === "FAILED" && !row.source_commit && Number(row.revision_number) === 1
        );
        if (failedImport) {
          retrySourceId = String(failedImport.id);
          revisionNumber = Number(failedImport.revision_number);
        } else if ((existing ?? []).length) {
          throw new Error("Versi ini sudah ada. Gunakan jenis PATCH untuk menerbitkan revisi, atau retry scan untuk source yang gagal dipindai.");
        }
      }

      let releaseId: number | null = null;
      let thumbnailUrl = "";
      if (revisionKind === "RELEASE") {
        const { data: suiteProduct, error: suiteLookupError } = await supabase.from("addons")
          .select("id").eq("id", "heraclaus-suite").maybeSingle();
        if (suiteLookupError || !suiteProduct) throw new Error("Existing Admin Suite Library product was not found.");
        thumbnailUrl = await resolveAddonThumbnail(data.thumbnailDataUrl, data.thumbnailUrl, "heraclaus-suite/releases", "Admin Suite thumbnail");
      } else {
        const { data: parent } = await supabase.from("admin_suite_v2_sources")
          .select("release_id").eq("id", supersedesSourceId).maybeSingle();
        releaseId = Number(parent?.release_id);
        if (!Number.isSafeInteger(releaseId) || releaseId <= 0) throw new Error("Patch parent is not linked to an Admin Suite Library release.");
        if (String(data.thumbnailDataUrl ?? "").trim() || String(data.thumbnailUrl ?? "").trim()) {
          thumbnailUrl = await resolveAddonThumbnail(data.thumbnailDataUrl, data.thumbnailUrl, "heraclaus-suite/releases", "Admin Suite thumbnail");
        }
      }
      const stableApiTarget = await getLatestBedrockStableBetaApiTarget();
      if (stableApiTarget.minecraftVersion !== targetMinecraftVersion) {
        throw new Error("Rilis baru harus memakai Minecraft Bedrock Stable terbaru (" + stableApiTarget.minecraftVersion +
          "). Muat ulang panel agar versi target dan Script API Beta diperbarui.");
      }
      const payload = {
        release_id: releaseId,
        version_name: versionName, revision_number: revisionNumber, revision_kind: revisionKind,
        supersedes_source_id: supersedesSourceId, is_current: false, release_date: releaseDate,
        notes_en: String(data.notesEn ?? "").slice(0, 30000),
        notes_id: String(data.notesId ?? "").slice(0, 30000),
        target_minecraft_version: targetMinecraftVersion,
        release_metadata: {
          special: sanitizeBilingualRichText(data.special),
          added: sanitizeBilingualRichText(data.added),
          fixed: sanitizeBilingualRichText(data.fixed),
          removed: sanitizeBilingualRichText(data.removed),
          maintenance: sanitizeBilingualRichText(data.changed ?? data.maintenance),
          mc_version: targetMinecraftVersion,
          script_api_beta: {
            minecraftVersion: stableApiTarget.minecraftVersion,
            serverVersion: stableApiTarget.serverVersion,
            serverUiVersion: stableApiTarget.serverUiVersion,
            detectedAt: stableApiTarget.detectedAt,
            source: stableApiTarget.source,
          },
          ...(thumbnailUrl ? { thumbnail_url: thumbnailUrl } : {}),
        },
        status: "IMPORTING", upload_path: uploadPath,
      };
      let source: Record<string, unknown> | null = null;
      let insertError: { message: string } | null = null;
      if (retrySourceId) {
        const { data: updatedSource, error: updateError } = await supabase.from("admin_suite_v2_sources")
          .update({
            ...payload, source_commit: null, source_tag: null, source_manifest: {},
            updated_at: new Date().toISOString(),
          })
          .eq("id", retrySourceId).eq("status", "FAILED")
          .is("source_commit", null)
          .select("id,version_name,revision_number,revision_kind").maybeSingle();
        source = updatedSource as Record<string, unknown> | null;
        insertError = updateError;
        if (!insertError && !source) insertError = { message: "Failed import record could not be safely reused." };
      } else {
        const { data: insertedSource, error: createError } = await supabase.from("admin_suite_v2_sources")
          .insert(payload).select("id,version_name,revision_number,revision_kind").single();
        source = insertedSource as Record<string, unknown> | null;
        insertError = createError;
      }
      if (insertError || !source) throw new Error(insertError?.message || "Could not create Admin Suite source revision.");
      try {
        await dispatchAdminSuiteV2Workflow(ADMIN_SUITE_V2_IMPORT_WORKFLOW, {
          source_id: String(source.id), version_name: versionName,
          revision_number: String(revisionNumber), base_source_commit: baseSourceCommit, upload_path: uploadPath,
        });
      } catch (dispatchError) {
        await supabase.from("admin_suite_v2_sources").update({
          status: "FAILED", error_message: String(dispatchError).slice(0, 1000),
          updated_at: new Date().toISOString(),
        }).eq("id", source.id);
        await supabase.storage.from(ADMIN_SUITE_V2_SOURCE_UPLOAD_BUCKET).remove([uploadPath]);
        throw dispatchError;
      }
      return jsonResponse({
        status: "success", sourceId: source.id, versionName, revisionNumber,
        revisionKind, sourceStatus: "IMPORTING", baseSourceCommit,
      }, origin);
    }

    if (action === "get_admin_suite_v2_member_catalog") {
      const member = await requireMemberLogin(data);
      if (String(member.account_tier || "FREE").toUpperCase() !== "SUITE") throw new Error("Akses Admin Suite pada akun ini belum aktif.");
      // Failed personal builds are disposable attempt records, not useful build history.
      // Purge only this member's FAILED rows; keep queued, building, and successful artifacts.
      const { error: failedBuildCleanupError } = await supabase.from("admin_suite_v2_builds")
        .delete().eq("member_id", member.id).eq("status", "FAILED");
      if (failedBuildCleanupError) throw new Error("Could not clean failed personal build history: " + failedBuildCleanupError.message);
      const [{ data: sources, error: sourceError }, { data: jobs, error: jobError }] = await Promise.all([
        supabase.from("admin_suite_v2_sources")
          .select("id,version_name,revision_number,revision_kind,release_date,target_minecraft_version,source_commit,status,notes_en,notes_id")
          .eq("status", "READY").eq("is_current", true)
          .order("release_date", { ascending: false }).order("revision_number", { ascending: false }),
        supabase.from("admin_suite_v2_builds")
          .select("id,source_id,gamertag,version_name,source_commit,target_minecraft_version,platform,status,is_downloadable,script_server_version,script_server_ui_version,github_release_tag,github_asset_id,artifact_sha256,artifact_size,error_message,requested_at,completed_at")
          .eq("member_id", member.id).order("requested_at", { ascending: false }),
      ]);
      if (sourceError) throw new Error(sourceError.message);
      if (jobError) throw new Error(jobError.message);
      const candidateSources = (sources ?? [])
        .filter(source => isValidBedrockVersion(source.target_minecraft_version));
      const availableSources = candidateSources.map(source => ({
          id: source.id,
          versionName: source.version_name,
          revisionNumber: source.revision_number,
          revisionKind: source.revision_kind,
          releaseDate: source.release_date,
          targetMinecraftVersion: source.target_minecraft_version,
          sourceCommit: source.source_commit,
          status: source.status,
          notesEn: source.notes_en,
          notesId: source.notes_id,
        }));
      const historySourceIds = [...new Set((jobs ?? []).map(job => String(job.source_id)))];
      const revisionBySource = new Map<string, number>();
      const currentSourceById = new Map<string, boolean>();
      if (historySourceIds.length) {
        const { data: revisionRows, error: revisionError } = await supabase.from("admin_suite_v2_sources")
          .select("id,revision_number,is_current").in("id", historySourceIds);
        if (revisionError) throw new Error(revisionError.message);
        for (const item of revisionRows ?? []) {
          revisionBySource.set(String(item.id), Number(item.revision_number));
          currentSourceById.set(String(item.id), item.is_current === true);
        }
      }
      const buildHistory = [];
      for (const job of jobs ?? []) {
        let downloadUrl: string | null = null;
        const gamertagMatches = String(job.gamertag ?? "").trim().toLowerCase() === String(member.gamertag ?? "").trim().toLowerCase();
        if (job.status === "READY" && job.is_downloadable === true && Number(job.github_asset_id) > 0 && gamertagMatches && currentSourceById.get(String(job.source_id)) === true) {
          downloadUrl = await createAdminSuiteV2DownloadLink(SUPABASE_API_ENDPOINT, String(job.id));
        }
        buildHistory.push({
          buildId: job.id, sourceId: job.source_id, versionName: job.version_name,
          revisionNumber: revisionBySource.get(String(job.source_id)) ?? 1,
          sourceCommit: job.source_commit, targetMinecraftVersion: job.target_minecraft_version,
          scriptServerVersion: job.script_server_version, scriptServerUiVersion: job.script_server_ui_version,
          platform: job.platform, status: job.status,
          gamertagMatches, isDownloadable: job.is_downloadable === true,
          errorMessage: job.error_message, requestedAt: job.requested_at,
          completedAt: job.completed_at, artifactSha256: job.artifact_sha256,
          artifactSize: job.artifact_size, downloadUrl,
        });
      }
      return jsonResponse({ status: "success", gamertag: member.gamertag, sources: availableSources, builds: buildHistory }, origin);
    }

    if (action === "create_admin_suite_v2_personal_build") {
      const member = await requireMemberLogin(data);
      if (String(member.account_tier || "FREE").toUpperCase() !== "SUITE") throw new Error("Akses Admin Suite belum aktif pada akun ini.");
      const gamertag = String(member.gamertag ?? "").trim();
      if (!gamertag || gamertag.length > 32 || /[\x00-\x1f\x7f]/.test(gamertag)) throw new Error("Gamertag akun tidak valid.");
      const sourceId = String(data.sourceId ?? "");
      const platform = String(data.platform ?? "").toUpperCase();
      if (!/^[0-9a-f-]{36}$/i.test(sourceId) || !["BDS", "REALMS"].includes(platform)) {
        throw new Error("Source atau platform build tidak valid.");
      }
      const { data: source, error: sourceError } = await supabase.from("admin_suite_v2_sources")
        .select("id,version_name,revision_number,source_commit,target_minecraft_version,status,is_current")
        .eq("id", sourceId).maybeSingle();
      if (sourceError || !source || source.status !== "READY" || source.is_current !== true) {
        throw new Error("Rilis Admin Suite ini bukan revisi aktif yang sudah siap.");
      }
      const target = String(source.target_minecraft_version ?? "").trim();
      if (!isValidBedrockVersion(target)) {
        throw new Error("Admin belum menetapkan target Minecraft Bedrock Stable yang valid untuk revisi ini.");
      }
      const { data: existing, error: existingError } = await supabase.from("admin_suite_v2_builds")
        .select("id,status,github_asset_id,error_message,source_id,is_downloadable")
        .eq("member_id", member.id).eq("version_name", source.version_name).eq("gamertag", gamertag)
        .eq("target_minecraft_version", target).eq("platform", platform)
        .eq("is_downloadable", true).is("api_track", null).maybeSingle();
      if (existingError) throw new Error(existingError.message);
      if (existing?.status === "READY" && existing.is_downloadable === true && Number(existing.github_asset_id) > 0) {
        if (String(existing.source_id) !== sourceId) {
          throw new Error("Versi addon ini sudah pernah dibuild untuk target Minecraft dan platform tersebut. Build lama hanya menjadi history; pilih target Minecraft yang lebih baru untuk membuat patch build.");
        }
        return jsonResponse({
          status: "success", buildId: existing.id, buildStatus: "READY",
          downloadUrl: await createAdminSuiteV2DownloadLink(SUPABASE_API_ENDPOINT, String(existing.id)),
          reusedExistingBuild: true, versionName: source.version_name, targetMinecraftVersion: target,
        }, origin);
      }
      if (existing && ["QUEUED", "BUILDING"].includes(String(existing.status))) {
        return jsonResponse({ status: "success", buildId: existing.id, buildStatus: existing.status, reusedQueuedBuild: true }, origin);
      }
      const licenseToken = await generateAddonLicense(gamertag);
      let buildId = "";
      if (existing) {
        // Reuse a failed attempt only. Archived artifacts are deliberately excluded
        // by the is_downloadable=true lookup above, so a fresh build gets a new row.
        const previousStatus = String(existing.status ?? "");
        if (previousStatus !== "FAILED") {
          throw new Error("Build dengan kombinasi versi, target Minecraft, dan platform ini sudah tercatat. Refresh riwayat build sebelum mencoba lagi.");
        }
        const { data: reset, error: resetError } = await supabase.from("admin_suite_v2_builds").update({
          source_id: sourceId, gamertag, version_name: source.version_name, source_commit: source.source_commit,
          target_minecraft_version: target, api_track: null, is_downloadable: true,
          script_server_version: null, script_server_ui_version: null,
          license_token: licenseToken, status: "QUEUED", error_message: null,
          github_release_tag: null, github_asset_id: null, artifact_sha256: null, artifact_size: null,
          protection_metadata: {}, requested_at: new Date().toISOString(), started_at: null, completed_at: null,
          expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        }).eq("id", existing.id).eq("member_id", member.id)
          .eq("status", previousStatus).eq("is_downloadable", true)
          .select("id").maybeSingle();
        if (resetError) throw new Error(resetError.message);
        if (!reset) throw new Error("Build lama sedang berubah status. Refresh daftar build lalu coba lagi.");
        buildId = String(reset.id);
      } else {
        const { data: inserted, error: insertError } = await supabase.from("admin_suite_v2_builds").insert({
          source_id: sourceId, member_id: member.id, gamertag, version_name: source.version_name,
          source_commit: source.source_commit, target_minecraft_version: target, api_track: null, is_downloadable: true,
          platform, script_server_version: null, script_server_ui_version: null, license_token: licenseToken,
        }).select("id").single();
        if (insertError) throw new Error(insertError.message);
        buildId = String(inserted.id);
      }
      try {
        await dispatchAdminSuiteV2Workflow(ADMIN_SUITE_V2_BUILD_WORKFLOW, { build_id: buildId });
      } catch (dispatchError) {
        await supabase.from("admin_suite_v2_builds").update({
          status: "FAILED", error_message: String(dispatchError).slice(0, 1500),
          license_token: "[REDACTED]", completed_at: new Date().toISOString(),
        }).eq("id", buildId).eq("status", "QUEUED");
        throw dispatchError;
      }
      return jsonResponse({
        status: "success", buildId, buildStatus: "QUEUED", versionName: source.version_name,
        revisionNumber: source.revision_number, targetMinecraftVersion: target, platform,
      }, origin);
    }

    if (action === "get_admin_suite_v2_personal_build_status") {
      const member = await requireMemberLogin(data);
      if (String(member.account_tier || "FREE").toUpperCase() !== "SUITE") throw new Error("Akses Admin Suite pada akun ini sudah tidak aktif.");
      const buildId = String(data.buildId ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(buildId)) throw new Error("Build ID tidak valid.");
      const { data: job, error } = await supabase.from("admin_suite_v2_builds")
        .select("id,member_id,gamertag,version_name,source_commit,target_minecraft_version,platform,status,is_downloadable,error_message,github_asset_id,artifact_sha256,artifact_size,source_id")
        .eq("id", buildId).eq("member_id", member.id).maybeSingle();
      if (error) throw new Error(error.message);
      if (!job) throw new Error("Personal build tidak ditemukan untuk akun ini.");
      if (String(job.gamertag).trim().toLowerCase() !== String(member.gamertag).trim().toLowerCase()) throw new Error("Gamertag akun berubah setelah build dibuat.");
      let downloadUrl: string | null = null;
      const { data: source, error: sourceError } = await supabase.from("admin_suite_v2_sources")
        .select("status,is_current,source_commit").eq("id", job.source_id).maybeSingle();
      if (sourceError) throw new Error(sourceError.message);
      if (job.status === "READY" && job.is_downloadable === true && Number(job.github_asset_id) > 0 && source?.status === "READY" &&
          source.is_current === true && source.source_commit === job.source_commit) {
        downloadUrl = await createAdminSuiteV2DownloadLink(SUPABASE_API_ENDPOINT, String(job.id));
      }
      return jsonResponse({
        status: "success", buildId, buildStatus: job.status, errorMessage: job.error_message,
        versionName: job.version_name, targetMinecraftVersion: job.target_minecraft_version,
        platform: job.platform, downloadUrl,
        artifactSha256: job.artifact_sha256, artifactSize: job.artifact_size,
      }, origin);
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

    if (action === "admin_get_member_addon_access") {
      await requireAdminLogin(data);
      const memberId = Number(data.memberId);
      if (!Number.isSafeInteger(memberId) || memberId <= 0) throw new Error("Invalid member ID.");
      const { data: member, error: memberError } = await supabase
        .from("members").select("id, gamertag, email").eq("id", memberId).maybeSingle();
      if (memberError || !member) throw new Error("Member account not found.");
      const [{ data: addons, error: addonError }, { data: entitlements, error: entitlementError }] = await Promise.all([
        supabase.from("addons").select("id, title, title_en, title_id, addon_type, is_suite_legacy, is_active").or("is_active.eq.true,id.eq.heraclaus-suite").order("title", { ascending: true }),
        supabase.from("member_library")
          .select("addon_id, source, order_id, claimed_at, revoked_at, revoke_reason, addons(title, title_en, title_id, addon_type, is_suite_legacy)")
          .eq("member_id", memberId),
      ]);
      if (addonError) throw new Error("Could not load addon catalog: " + addonError.message);
      if (entitlementError) throw new Error("Could not load member addon access: " + entitlementError.message);
      const accessMap = new Map((entitlements ?? []).map((row) => [String(row.addon_id), row]));
      const items = (addons ?? [])
        .filter((addon) => addon.id !== "heraclaus-suite")
        .map((addon) => {
          const access = accessMap.get(String(addon.id)) as Record<string, unknown> | undefined;
          return {
            addonId: addon.id,
            title: addon.title,
            titleEn: addon.title_en,
            titleId: addon.title_id,
            addonType: addon.addon_type,
            managedSeparately: addon.id === "heraclaus-suite",
            hasAccess: !!access && !access.revoked_at,
            revokedAt: access?.revoked_at ?? null,
            revokeReason: access?.revoke_reason ?? "",
            source: access?.source ?? "",
            orderId: access?.order_id ?? null,
            claimedAt: access?.claimed_at ?? null,
          };
        });
      return jsonResponse({ status: "success", member, addons: items }, origin);
    }

    if (action === "admin_set_member_addon_access") {
      await requireAdminLogin(data);
      const memberId = Number(data.memberId);
      const addonId = String(data.addonId ?? "").trim();
      const mode = String(data.mode ?? "").toUpperCase();
      const reason = String(data.reason ?? "").trim().slice(0, 500);
      if (!Number.isSafeInteger(memberId) || memberId <= 0) throw new Error("Invalid member ID.");
      if (!addonId || !["GRANT", "REVOKE", "RESTORE"].includes(mode)) throw new Error("Invalid addon access request.");
      if (reason.length < 5) throw new Error("Reason must contain at least 5 characters.");
      const { data: addon, error: addonError } = await supabase
        .from("addons").select("id, addon_type, is_suite_legacy").eq("id", addonId).maybeSingle();
      if (addonError || !addon) throw new Error("Addon not found.");
      if (addonId === "heraclaus-suite") {
        throw new Error("Admin Suite access must be managed through its dedicated license control.");
      }
      const { data: result, error } = await supabase.rpc("set_member_addon_entitlement", {
        p_member_id: memberId,
        p_addon_id: addonId,
        p_action: mode,
        p_reason: reason,
        p_actor: "admin",
      });
      if (error) throw new Error(error.message);
      return jsonResponse({ status: "success", action: mode, result: result ?? null }, origin);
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
      const { error: counterError } = await supabase.rpc("increment_release_download_counter", {
        p_release_id: Number(release.id),
      });
      if (counterError) throw new Error(`Could not update release download counter: ${counterError.message}`);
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

    if (action === "member_get_addon_release_download") {
      const member = await requireMemberLogin(data);
      const releaseId = String(data.releaseId ?? "").trim();
      if (!/^[0-9]{1,19}$/.test(releaseId)) throw new Error("ID rilis addon tidak valid.");
      const { data: releaseRow, error: releaseError } = await supabase.from("releases")
        .select("id,addon_id,download_storage_provider").eq("id", releaseId).maybeSingle();
      if (releaseError) throw new Error(releaseError.message);
      if (!releaseRow || releaseRow.download_storage_provider !== "github_release") {
        throw new Error("Paket privat untuk rilis ini tidak tersedia.");
      }
      const { data: entitlement, error: entitlementError } = await supabase.from("member_library")
        .select("addon_id").eq("member_id", member.id).eq("addon_id", String(releaseRow.addon_id))
        .is("revoked_at", null).maybeSingle();
      if (entitlementError) throw new Error(entitlementError.message);
      if (!entitlement) return jsonResponse({ status: "error", message: "Addon ini belum tersedia di Library akun kamu." }, origin, 403);
      const downloadUrl = await createAddonReleaseDownloadLink(SUPABASE_API_ENDPOINT, releaseId, Number(member.id));
      return jsonResponse({ status: "success", downloadUrl, expiresIn: 300 }, origin);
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
        if (uniqueIds.length > 49) {
          throw new Error("Checkout Fintar mendukung maksimal 49 addon per transaksi karena satu baris digunakan untuk biaya admin.");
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
      const netTotalIdr = Math.max(0, subtotalIdr - discountAmountIdr);
      const fintarAdminFeeIdr = paymentProvider === "fintar"
        ? Math.round(netTotalIdr * FINTAR_ADMIN_FEE_RATE)
        : 0;
      const totalIdr = netTotalIdr + fintarAdminFeeIdr;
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
      if (paymentProvider === "fintar") {
        buyerMeta.fintarBaseIdr = netTotalIdr;
        buyerMeta.fintarAdminFeeIdr = fintarAdminFeeIdr;
        buyerMeta.fintarAdminFeeRate = FINTAR_ADMIN_FEE_RATE;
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
        if (fintarAdminFeeIdr > 0) {
          fintarOrderItems.push({
            name: String(data.language ?? "id").toLowerCase().startsWith("en")
              ? "Fintar Admin Fee (2.5%)"
              : "Biaya Admin Fintar (2,5%)",
            price: fintarAdminFeeIdr,
            quantity: 1,
            sku: "HERA-FINTAR-FEE",
          });
        }
        const fintarItemsTotal = fintarOrderItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
        const expectedFintarRows = items.length + (fintarAdminFeeIdr > 0 ? 1 : 0);
        if (fintarItemsTotal !== totalIdr || fintarOrderItems.length !== expectedFintarRows || fintarOrderItems.length > 50) {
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
              baseTotalIdr: netTotalIdr,
              fintarAdminFeeIdr,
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

      const nextMeta: Record<string, unknown> = { ...meta, manualReceiptSubmitted: true };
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

    if (action === "admin_prepare_addon_release_upload") {
      await requireAdminLogin(data);
      return jsonResponse({
        status: "error",
        message: "Upload paket addon melalui Supabase Storage sudah dinonaktifkan. Gunakan upload GitHub Release Assets.",
      }, origin, 410);
    }

    if (action === "get_addon_model_preview") {
      const addonId = String(data.addonId ?? "").trim();
      if (!/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(addonId) || addonId === "heraclaus-suite") {
        throw new Error("Addon identifier is invalid.");
      }
      const { data: packageRow, error } = await supabase.from("npc_preview_packages")
        .select("id,entity_count,parser_version,renderer_compatibility_version,processed_at")
        .eq("addon_id", addonId).eq("status", "PUBLISHED")
        .order("processed_at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw new Error("Could not load addon model preview.");
      if (!packageRow) return jsonResponse({ status: "success", available: false }, origin);
      const { data: entities, error: entityError } = await supabase.from("npc_preview_entities")
        .select("id,entity_key,display_name,category,sort_order")
        .eq("package_id", packageRow.id).order("sort_order", { ascending: true });
      if (entityError || !entities?.length || entities.length !== Number(packageRow.entity_count)) {
        return jsonResponse({ status: "success", available: false }, origin);
      }
      return jsonResponse({
        status: "success",
        available: true,
        packageId: packageRow.id,
        previewUrl: await createNpcPreviewDownloadLink(String(packageRow.id), "public", 0),
        entities,
      }, origin);
    }

    if (action === "admin_get_addon_model_preview_status") {
      await requireAdminLogin(data);
      const addonId = String(data.addonId ?? "").trim();
      if (!/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(addonId) || addonId === "heraclaus-suite") {
        throw new Error("Addon identifier is invalid.");
      }
      const { data: preview, error } = await supabase.from("npc_preview_packages")
        .select("id,status,entity_count,validation_issues,processed_at,parser_version,renderer_compatibility_version,created_at")
        .eq("addon_id", addonId).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw new Error("Could not load addon model preview status.");
      return jsonResponse({ status: "success", preview: preview ?? null }, origin);
    }

    if (action === "admin_retry_release_discord_announcement") {
      await requireAdminLogin(data);
      const releaseId = Number(data.releaseId);
      if (!Number.isSafeInteger(releaseId) || releaseId <= 0) throw new Error("ID rilis tidak valid.");
      const { data: release, error: releaseError } = await supabase.from("releases")
        .select("*").eq("id", releaseId).maybeSingle();
      if (releaseError || !release) throw new Error("Rilis tidak ditemukan.");
      if (release.discord_release_channel_status === "sent" && release.discord_global_channel_status === "sent") {
        return jsonResponse({ status: "success", alreadySent: true, message: "Pengumuman sudah terkirim ke kedua channel Discord." }, origin);
      }
      const addonId = String(release.addon_id ?? "heraclaus-suite");
      const { data: addon, error: addonError } = await supabase.from("addons")
        .select("id,title,title_en,title_id").eq("id", addonId).maybeSingle();
      if (addonError) throw new Error(addonError.message);
      const { data: suiteSource } = addonId === "heraclaus-suite"
        ? await supabase.from("admin_suite_v2_sources").select("revision_kind,revision_number").eq("release_id", releaseId).maybeSingle()
        : { data: null };
      const delivery = await postReleaseAnnouncement({
        productName: String(addon?.title_en || addon?.title_id || addon?.title || (addonId === "heraclaus-suite" ? "Admin Suite Pro" : addonId)),
        addonId,
        version: String(release.version_name ?? ""),
        releaseDate: String(release.release_date ?? ""),
        minecraftVersion: String(release.mc_version ?? ""),
        special: String(release.special ?? ""),
        added: String(release.added ?? ""),
        fixed: String(release.fixed ?? ""),
        removed: String(release.removed ?? ""),
        changed: String(release.maintenance ?? ""),
        revisionKind: String(suiteSource?.revision_kind ?? "RELEASE"),
        revisionNumber: Number(suiteSource?.revision_number ?? 1),
        retryOnlyFailed: true,
        releaseChannelStatus: release.discord_release_channel_status ?? null,
        globalChannelStatus: release.discord_global_channel_status ?? null,
      });
      const { error: updateError } = await supabase.from("releases")
        .update(discordAnnouncementDbUpdate(delivery)).eq("id", releaseId);
      if (updateError) throw new Error("Status pengiriman Discord gagal disimpan: " + updateError.message);
      return jsonResponse({
        status: delivery.ok ? "success" : "error",
        releaseAnnouncement: delivery,
        message: delivery.ok
          ? "Pengumuman berhasil terkirim ke kedua channel Discord."
          : String(delivery.error ?? "Pengiriman Discord gagal."),
      }, origin);
    }

    if (action === "admin_get_addon_releases") {
      await requireAdminLogin(data);
      const addonId = String(data.addonId ?? "").trim();
      const history = addonId
        ? await getAddonHistory(addonId)
        : (await getAddonHistory()).filter((release) => release.addonId !== "heraclaus-suite");
      return jsonResponse({ status: "success", history }, origin);
    }

    if (action === "admin_get_npc_preview_packages") {
      await requireAdminLogin(data);
      const { data: packages, error: packageError } = await supabase.from("npc_preview_packages")
        .select("*").order("created_at", { ascending: false }).limit(100);
      if (packageError) throw new Error("Could not load NPC preview packages: " + packageError.message);
      const packageRows = (packages ?? []) as Array<Record<string, unknown>>;
      const ids = packageRows.map((row) => String(row.id));
      let entityRows: Array<Record<string, unknown>> = [];
      if (ids.length) {
        const { data: rows, error: entityError } = await supabase.from("npc_preview_entities")
          .select("*").in("package_id", ids).order("sort_order", { ascending: true });
        if (entityError) throw new Error("Could not load NPC preview entities: " + entityError.message);
        entityRows = (rows ?? []) as Array<Record<string, unknown>>;
      }
      const packagesWithEntities = await Promise.all(packageRows.map(async (row) => ({
        ...row,
        entities: entityRows.filter((entity) => String(entity.package_id) === String(row.id)),
        previewAvailable: ["DRAFT", "PUBLISHED"].includes(String(row.status)),
      })));
      return jsonResponse({ status: "success", packages: packagesWithEntities }, origin);
    }

    if (action === "admin_get_npc_preview_package") {
      await requireAdminLogin(data);
      const packageId = String(data.packageId ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(packageId)) throw new Error("NPC preview package ID is invalid.");
      const { data: packageRow, error } = await supabase.from("npc_preview_packages")
        .select("*").eq("id", packageId).maybeSingle();
      if (error || !packageRow) throw new Error("NPC preview package was not found.");
      const { data: entities, error: entityError } = await supabase.from("npc_preview_entities")
        .select("*").eq("package_id", packageId).order("sort_order", { ascending: true });
      if (entityError) throw new Error("Could not load NPC preview entities: " + entityError.message);
      const previewAvailable = ["DRAFT", "PUBLISHED"].includes(String(packageRow.status));
      return jsonResponse({ status: "success", package: packageRow, entities: entities ?? [], previewAvailable }, origin);
    }

    if (action === "admin_update_npc_preview_entity") {
      await requireAdminLogin(data);
      const entityRowId = String(data.entityRowId ?? "");
      const displayName = String(data.displayName ?? "").replace(/<[^>]*>/g, "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120);
      const category = String(data.category ?? "NPC").replace(/<[^>]*>/g, "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 40);
      const sortOrder = Number(data.sortOrder ?? 0);
      if (!/^[0-9a-f-]{36}$/i.test(entityRowId) || !displayName || !category ||
          !Number.isSafeInteger(sortOrder) || sortOrder < 0 || sortOrder > 100000) {
        throw new Error("NPC display name, category, or sort order is invalid.");
      }
      const { data: entity, error: entityError } = await supabase.from("npc_preview_entities")
        .select("id,package_id").eq("id", entityRowId).maybeSingle();
      if (entityError || !entity) throw new Error("NPC preview entity was not found.");
      const { data: parent, error: parentError } = await supabase.from("npc_preview_packages")
        .select("status").eq("id", entity.package_id).maybeSingle();
      if (parentError || !parent || parent.status !== "DRAFT") throw new Error("Only draft NPC previews can be edited.");
      const { data: updated, error: updateError } = await supabase.from("npc_preview_entities")
        .update({ display_name: displayName, category, sort_order: sortOrder, updated_at: new Date().toISOString() })
        .eq("id", entityRowId).select("*").single();
      if (updateError || !updated) throw new Error("Could not update NPC preview entity: " + (updateError?.message ?? "unknown error"));
      return jsonResponse({ status: "success", entity: updated }, origin);
    }

    if (action === "admin_publish_npc_preview_package") {
      await requireAdminLogin(data);
      const packageId = String(data.packageId ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(packageId)) throw new Error("NPC preview package ID is invalid.");
      const { data: packageRow, error: packageError } = await supabase.from("npc_preview_packages")
        .select("id,status,entity_count,preview_asset_id,preview_sha256").eq("id", packageId).maybeSingle();
      if (packageError || !packageRow) throw new Error("NPC preview package was not found.");
      if (packageRow.status !== "DRAFT" || !Number.isSafeInteger(Number(packageRow.preview_asset_id)) ||
          !/^[a-f0-9]{64}$/.test(String(packageRow.preview_sha256 ?? ""))) {
        throw new Error("Only a fully processed draft NPC package can be published.");
      }
      const { count, error: countError } = await supabase.from("npc_preview_entities")
        .select("id", { count: "exact", head: true }).eq("package_id", packageId);
      if (countError || count !== Number(packageRow.entity_count) || !count) {
        throw new Error("NPC entity metadata is incomplete. Publishing was blocked.");
      }
      const publishedAt = new Date().toISOString();
      const { data: updated, error: updateError } = await supabase.from("npc_preview_packages")
        .update({ status: "PUBLISHED", published_at: publishedAt, published_by: "admin", updated_at: publishedAt })
        .eq("id", packageId).eq("status", "DRAFT").select("id,status,published_at").maybeSingle();
      if (updateError || !updated) throw new Error("NPC package changed while publishing. Refresh and try again.");
      return jsonResponse({ status: "success", package: updated }, origin);
    }

    if (action === "admin_archive_npc_preview_package") {
      await requireAdminLogin(data);
      const packageId = String(data.packageId ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(packageId)) throw new Error("NPC preview package ID is invalid.");
      const { data: updated, error } = await supabase.from("npc_preview_packages")
        .update({ status: "ARCHIVED", updated_at: new Date().toISOString() })
        .eq("id", packageId).in("status", ["DRAFT", "PUBLISHED", "FAILED"])
        .select("id,status").maybeSingle();
      if (error || !updated) throw new Error("NPC preview package cannot be archived in its current state.");
      return jsonResponse({ status: "success", package: updated }, origin);
    }

    if (action === "admin_get_npc_preview_download") {
      await requireAdminLogin(data);
      const packageId = String(data.packageId ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(packageId)) throw new Error("NPC preview package ID is invalid.");
      const { data: packageRow, error } = await supabase.from("npc_preview_packages")
        .select("id,status").eq("id", packageId).maybeSingle();
      if (error || !packageRow || !["DRAFT", "PUBLISHED"].includes(String(packageRow.status))) {
        throw new Error("NPC preview is not ready for admin review.");
      }
      return jsonResponse({
        status: "success",
        previewUrl: await createNpcPreviewDownloadLink(packageId, "admin", 0),
        expiresInSeconds: 300,
      }, origin);
    }

    if (action === "member_get_npc_showroom") {
      await requireMemberLogin(data);
      return jsonResponse({ status: "success", showroom: [] }, origin);
    }

    if (action === "member_get_npc_preview_download") {
      const member = await requireMemberLogin(data);
      const packageId = String(data.packageId ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(packageId)) throw new Error("NPC preview package ID is invalid.");
      const { data: packageRow, error } = await supabase.from("npc_preview_packages")
        .select("id,status").eq("id", packageId).maybeSingle();
      if (error || !packageRow || packageRow.status !== "PUBLISHED") throw new Error("NPC preview is not published.");
      return jsonResponse({
        status: "success",
        previewUrl: await createNpcPreviewDownloadLink(packageId, "member", Number(member.id)),
        expiresInSeconds: 300,
      }, origin);
    }

    if (action === "admin_publish_addon_release") {
      await requireAdminLogin(data);
      const addonId = String(data.addonId ?? "").trim();
      if (!addonId || addonId === "heraclaus-suite") {
        throw new Error("Pilih addon biasa. Rilis Admin Suite dikelola melalui form Admin Suite tersendiri.");
      }
      const { data: addon, error: addonError } = await supabase
        .from("addons").select("id, title").eq("id", addonId).maybeSingle();
      if (addonError || !addon) throw new Error("Addon yang dipilih tidak ditemukan di Library.");
      const versionName = String(data.versionName ?? "").trim();
      const releaseDate = String(data.date ?? "").trim();
      if (!versionName || !releaseDate) throw new Error("Versi dan tanggal rilis wajib diisi.");
      const realms = validateOptionalHttpUrl(data.downloadRealms, "Realms download URL");
      const bds = validateOptionalHttpUrl(data.downloadBds, "BDS download URL");
      const downloadFilePath = String(data.downloadFilePath ?? "").trim();
      const downloadFileName = String(data.downloadFileName ?? "").trim();
      const downloadFileSize = Number(data.downloadFileSize ?? 0);
      const githubRepository = String(data.githubRepository ?? "").trim();
      const githubReleaseId = Number(data.githubReleaseId ?? 0);
      const githubReleaseTag = String(data.githubReleaseTag ?? "").trim();
      const githubAssetId = Number(data.githubAssetId ?? 0);
      const githubAssetName = String(data.githubAssetName ?? "").trim();
      const downloadFileSha256 = String(data.downloadFileSha256 ?? data.sha256 ?? "").trim().toLowerCase();
      let verifiedGitHubAsset: Record<string, unknown> | null = null;

      if (githubAssetId > 0) {
        const { repository } = getAddonReleaseGitHubConfig();
        if (downloadFilePath) throw new Error("Paket tidak boleh memiliki referensi Supabase Storage dan GitHub sekaligus.");
        if (githubRepository !== repository ||
            !Number.isSafeInteger(githubReleaseId) || githubReleaseId <= 0 ||
            !Number.isSafeInteger(githubAssetId) || githubAssetId <= 0 ||
            !githubReleaseTag.startsWith("addon-" + addonId + "-") ||
            !/^[A-Za-z0-9._-]{1,180}$/.test(githubReleaseTag) ||
            !githubAssetName || githubAssetName.length > 180 ||
            !/^[A-Za-z0-9._-]{1,180}$/.test(githubAssetName) ||
            !downloadFileName || downloadFileName !== githubAssetName ||
            !downloadFileName.toLowerCase().match(/\.(mcpack|mcaddon)$/) ||
            !Number.isSafeInteger(downloadFileSize) || downloadFileSize < 4 || downloadFileSize > 100 * 1024 * 1024 ||
            !/^[a-f0-9]{64}$/.test(downloadFileSha256)) {
          throw new Error("Metadata aset GitHub tidak valid atau tidak cocok dengan addon yang dipilih.");
        }

        const releaseCheck = await fetch(
          "https://api.github.com/repos/" + repository + "/releases/" + githubReleaseId,
          { headers: addonReleaseGitHubHeaders(), signal: AbortSignal.timeout(15000) },
        );
        const releaseRaw = await releaseCheck.text();
        let releaseInfo: Record<string, unknown> = {};
        try { releaseInfo = releaseRaw ? JSON.parse(releaseRaw) as Record<string, unknown> : {}; } catch { releaseInfo = {}; }
        if (!releaseCheck.ok || Number(releaseInfo.id) !== githubReleaseId ||
            String(releaseInfo.tag_name ?? "") !== githubReleaseTag || releaseInfo.draft === true) {
          throw new Error("GitHub Release paket tidak ditemukan, belum terbit, atau tag tidak cocok.");
        }
        const assets = Array.isArray(releaseInfo.assets)
          ? releaseInfo.assets as Array<Record<string, unknown>>
          : [];
        verifiedGitHubAsset = assets.find((asset) => Number(asset.id) === githubAssetId) ?? null;
        const verifiedDigest = String(verifiedGitHubAsset?.digest ?? "").toLowerCase();
        if (!verifiedGitHubAsset ||
            String(verifiedGitHubAsset.state ?? "") !== "uploaded" ||
            String(verifiedGitHubAsset.name ?? "") !== githubAssetName ||
            Number(verifiedGitHubAsset.size) !== downloadFileSize ||
            verifiedDigest !== "sha256:" + downloadFileSha256) {
          throw new Error("Aset GitHub belum selesai diunggah atau checksum/ukuran tidak cocok.");
        }
      } else if (downloadFilePath) {
        if (githubRepository || githubReleaseId !== 0 || githubReleaseTag || githubAssetId !== 0 ||
            githubAssetName || downloadFileSha256) {
          throw new Error("Paket tidak boleh mencampur metadata GitHub dan Supabase Storage.");
        }
        const pathMatch = downloadFilePath.match(/^([a-z0-9][a-z0-9_-]{0,79})\/releases\/([0-9a-f-]{36})\.(mcpack|mcaddon)$/i);
        if (!pathMatch || pathMatch[1] !== addonId) {
          throw new Error("Path paket addon lama tidak valid atau bukan milik addon yang dipilih.");
        }
        if (!downloadFileName || downloadFileName.length > 180 ||
            /[\\/\u0000-\u001f\u007f]/.test(downloadFileName) ||
            !downloadFileName.toLowerCase().endsWith("." + pathMatch[3].toLowerCase())) {
          throw new Error("Nama file paket lama tidak valid atau ekstensi tidak cocok.");
        }
        if (!Number.isSafeInteger(downloadFileSize) || downloadFileSize < 1 || downloadFileSize > 100 * 1024 * 1024) {
          throw new Error("Ukuran paket addon lama tidak valid.");
        }
        const objectName = downloadFilePath.split("/").pop() || "";
        const { data: uploadedFiles, error: fileListError } = await supabase.storage
          .from(ADDON_RELEASE_FILE_BUCKET)
          .list(`${addonId}/releases`, { limit: 100, search: objectName });
        if (fileListError) throw new Error("Tidak dapat memeriksa upload paket lama: " + fileListError.message);
        const storedFile = (uploadedFiles ?? []).find((entry) =>
          entry.name === objectName &&
          Number(entry.metadata?.size ?? entry.metadata?.contentLength ?? -1) === downloadFileSize
        );
        if (!storedFile) throw new Error("File paket lama belum berhasil diunggah atau ukuran file tidak cocok.");
      } else if (downloadFileName || downloadFileSize > 0 ||
          githubRepository || githubReleaseId !== 0 || githubReleaseTag ||
          githubAssetId !== 0 || githubAssetName || downloadFileSha256) {
        throw new Error("Metadata paket diterima tanpa file yang valid.");
      }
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
        download_storage_provider: githubAssetId > 0 ? "github_release" : downloadFilePath ? "supabase_storage" : null,
        github_repository: githubAssetId > 0 ? githubRepository : null,
        github_release_id: githubAssetId > 0 ? githubReleaseId : null,
        github_release_tag: githubAssetId > 0 ? githubReleaseTag : null,
        github_asset_id: githubAssetId > 0 ? githubAssetId : null,
        github_asset_name: githubAssetId > 0 ? githubAssetName : null,
        download_file_path: downloadFilePath || null,
        download_file_name: (githubAssetId > 0 || downloadFilePath) ? downloadFileName : null,
        download_file_size: (githubAssetId > 0 || downloadFilePath) ? downloadFileSize : null,
        download_file_mime: (githubAssetId > 0 || downloadFilePath) ? "application/octet-stream" : null,
        download_file_sha256: githubAssetId > 0 ? downloadFileSha256 : null,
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
      const releaseAnnouncement = await postReleaseAnnouncement({
        productName: String(addon.title ?? addonId),
        addonId,
        version: versionName,
        releaseDate,
        minecraftVersion: String(data.mcVersion ?? ""),
        special: String(data.special ?? ""),
        added: String(data.added ?? ""),
        fixed: String(data.fixed ?? ""),
        removed: String(data.removed ?? ""),
        changed: String(data.changed ?? data.maintenance ?? ""),
      });
      const announcementStatusUpdate = await supabase.from("releases").update(
        discordAnnouncementDbUpdate(releaseAnnouncement)
      ).eq("id", id).eq("addon_id", addonId);
      if (announcementStatusUpdate.error) console.error("Could not persist Discord release announcement status:", announcementStatusUpdate.error.message);
      return jsonResponse({ status: "success", history: await getAddonHistory(addonId), releaseAnnouncement }, origin);
    }

    if (action === "admin_delete_addon_release") {
      await requireAdminLogin(data);
      const addonId = String(data.addonId ?? "").trim();
      const releaseId = Number(data.releaseId);
      if (!addonId || addonId === "heraclaus-suite" || !Number.isSafeInteger(releaseId) || releaseId <= 0) {
        throw new Error("Addon atau ID rilis tidak valid.");
      }
      const { data: release, error: releaseLookupError } = await supabase.from("releases")
        .select("id,addon_id,download_storage_provider,download_file_path,version_name")
        .eq("id", releaseId).eq("addon_id", addonId).maybeSingle();
      if (releaseLookupError) throw new Error("Tidak dapat memeriksa rilis: " + releaseLookupError.message);
      if (!release) throw new Error("Rilis tidak ditemukan atau bukan milik addon yang dipilih.");

      const { error: deleteReleaseError } = await supabase.from("releases")
        .delete().eq("id", releaseId).eq("addon_id", addonId);
      if (deleteReleaseError) throw new Error("Gagal menghapus rilis dan changelog: " + deleteReleaseError.message);

      if (release.download_storage_provider === "supabase_storage" && release.download_file_path) {
        const { error: fileCleanupError } = await supabase.storage.from(ADDON_RELEASE_FILE_BUCKET)
          .remove([String(release.download_file_path)]);
        if (fileCleanupError) console.warn("Deleted release package cleanup failed:", fileCleanupError.message);
      }

      const { data: latestRelease, error: latestError } = await supabase.from("releases")
        .select("version_name,mc_version,thumbnail_url")
        .eq("addon_id", addonId).order("release_date", { ascending: false }).order("id", { ascending: false })
        .limit(1).maybeSingle();
      if (latestError) throw new Error("Rilis terhapus, tetapi versi produk terbaru gagal diperbarui: " + latestError.message);
      if (latestRelease) {
        const update: Record<string, unknown> = {
          version: latestRelease.version_name,
          mc_version: latestRelease.mc_version || "1.21+",
          updated_at: new Date().toISOString(),
        };
        if (latestRelease.thumbnail_url) update.image_url = latestRelease.thumbnail_url;
        const { error: productUpdateError } = await supabase.from("addons").update(update).eq("id", addonId);
        if (productUpdateError) throw new Error("Rilis terhapus, tetapi metadata produk gagal diperbarui: " + productUpdateError.message);
      }
      return jsonResponse({ status: "success", releaseId, changelogDeleted: true }, origin);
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
      const hasModelPreview = raw.has_model_preview === true;
      const previewPackageId = String(raw.preview_package_id ?? "").trim();
      if (hasModelPreview) {
        if (!/^[0-9a-f-]{36}$/i.test(previewPackageId)) throw new Error("Pilih ID paket Preview Tester yang valid.");
        const { data: testedPackage, error: testedPackageError } = await supabase.from("npc_preview_packages").select("id,status,entity_count").eq("id", previewPackageId).maybeSingle();
        if (testedPackageError || !testedPackage || !["DRAFT", "PUBLISHED"].includes(String(testedPackage.status)) || Number(testedPackage.entity_count) < 1) throw new Error("Paket preview belum berhasil diproses atau tidak memiliki model yang valid.");
      }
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
        has_model_preview: hasModelPreview,
        preview_package_id: hasModelPreview ? previewPackageId : null,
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

    if (action === "admin_reconcile_fintar_order") {
      await requireAdminLogin(data);
      const orderId = String(data.orderId ?? "").trim();
      if (!orderId) throw new Error("Order ID wajib diisi.");
      const { data: order, error: orderError } = await supabase.from("addon_orders").select("id,status,payment_provider,total_idr,fintar_payment_request_id,fintar_livemode,fintar_status,unpaid_order_cleared_at").eq("id", orderId).maybeSingle();
      if (orderError || !order) throw new Error("Order Fintar tidak ditemukan.");
      if (String(order.payment_provider ?? "").toLowerCase() !== "fintar") throw new Error("Order ini bukan pembayaran Fintar.");
      if (String(order.fintar_status ?? "").toLowerCase() === "succeeded") {
        await supabase.from("fintar_webhook_monitor_alerts")
          .update({ resolved_at: new Date().toISOString(), last_detected_at: new Date().toISOString() })
          .eq("order_id", orderId).is("resolved_at", null);
        return jsonResponse({ status: "success", alreadySucceeded: true, orderId }, origin);
      }
      if (order.unpaid_order_cleared_at) throw new Error("Order ini sudah dibersihkan dan tidak dapat dipulihkan otomatis.");
      if (String(order.status ?? "").toUpperCase() !== "PENDING") throw new Error("Hanya order PENDING yang dapat direkonsiliasi.");
      const paymentRequestId = String(order.fintar_payment_request_id ?? "").trim();
      if (!paymentRequestId || typeof order.fintar_livemode !== "boolean") throw new Error("Referensi pembayaran atau mode Fintar tidak tersedia.");
      const mode = order.fintar_livemode ? "live" : "sandbox";
      const key = getFintarSecretKeyForMode(mode);
      if (!key) throw new Error("Fintar " + mode + " API key tidak tersedia di Supabase Secrets.");
      const response = await fetch("https://api.fintar.id/v1/transactions/" + encodeURIComponent(paymentRequestId), { method: "GET", headers: { Authorization: "Bearer " + key, Accept: "application/json" }, signal: AbortSignal.timeout(12000) });
      const raw = await response.text();
      let transaction: Record<string, unknown> = {};
      try { transaction = raw ? JSON.parse(raw) as Record<string, unknown> : {}; } catch { throw new Error("Respons pemeriksaan Fintar bukan JSON valid."); }
      if (!response.ok) throw new Error("Pemeriksaan Fintar gagal (HTTP " + response.status + ").");
      if (String(transaction.id ?? "") !== paymentRequestId || String(transaction.external_id ?? "") !== orderId || String(transaction.currency ?? "").toUpperCase() !== "IDR" || Number(transaction.amount) !== Number(order.total_idr) || transaction.livemode !== order.fintar_livemode) throw new Error("ID transaksi, order, nominal, mata uang, atau mode Fintar tidak cocok.");
      const providerStatus = String(transaction.status ?? "").toLowerCase();
      if (providerStatus !== "succeeded") {
        await supabase.from("addon_orders").update({ fintar_status: providerStatus || "unknown", fintar_error: "" }).eq("id", orderId).eq("status", "PENDING").is("unpaid_order_cleared_at", null);
        if (["expired", "failed", "cancelled", "canceled"].includes(providerStatus)) {
          await supabase.from("fintar_webhook_monitor_alerts")
            .update({ resolved_at: new Date().toISOString(), last_detected_at: new Date().toISOString() })
            .eq("order_id", orderId).is("resolved_at", null);
        }
        return jsonResponse({ status: "success", orderId, fintarStatus: providerStatus || "unknown", paid: false }, origin);
      }
      const paidAtRaw = String(transaction.paid_at ?? "");
      const paidAt = paidAtRaw && Number.isFinite(Date.parse(paidAtRaw)) ? new Date(paidAtRaw).toISOString() : new Date().toISOString();
      const fee = Math.max(0, Math.min(2147483647, Math.round(Number(transaction.fee ?? 0) || 0)));
      const net = Math.max(0, Math.min(2147483647, Math.round(Number(transaction.net ?? 0) || 0)));
      const { data: updated, error: updateError } = await supabase.from("addon_orders").update({ fintar_status: "succeeded", fintar_paid_at: paidAt, fintar_fee: fee, fintar_net: net, fintar_error: "" }).eq("id", orderId).eq("status", "PENDING").eq("fintar_status", order.fintar_status).is("unpaid_order_cleared_at", null).select("id").maybeSingle();
      if (updateError) throw new Error("Pembayaran terverifikasi tetapi gagal disimpan: " + updateError.message);
      if (!updated) throw new Error("Order berubah saat rekonsiliasi. Muat ulang daftar order.");
      await supabase.from("fintar_webhook_monitor_alerts")
        .update({ resolved_at: new Date().toISOString(), last_detected_at: new Date().toISOString() })
        .eq("order_id", orderId).is("resolved_at", null);
      return jsonResponse({ status: "success", orderId, fintarStatus: "succeeded", paid: true }, origin);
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
          const addonRow = Array.isArray(row.addons) ? row.addons[0] : row.addons;
          const addon = addonRow && typeof addonRow === "object"
            ? addonRow as Record<string, unknown>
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

      let orderStatusHistory: Array<Record<string, unknown>> = [];
      if (orderIds.length) {
        const { data: historyRows, error: historyError } = await supabase
          .from("addon_order_status_history")
          .select("order_id, old_status, new_status, actor, reason, approved_addon_ids, excluded_addon_ids, created_at")
          .in("order_id", orderIds)
          .order("created_at", { ascending: false });
        if (historyError) throw new Error(`Could not load order status history: ${historyError.message}`);
        orderStatusHistory = (historyRows ?? []) as Array<Record<string, unknown>>;
      }

      const { data: fintarMonitorAlerts, error: monitorError } = await supabase
        .from("fintar_webhook_monitor_alerts")
        .select("order_id,alert_code,first_detected_at,last_detected_at,details")
        .is("resolved_at", null)
        .order("first_detected_at", { ascending: false })
        .limit(50);
      if (monitorError) throw new Error("Could not load Fintar webhook monitor alerts: " + monitorError.message);

      const enrichedOrders = orderRows.map((order) => ({
        ...order,
        member_library_access: accessRows.filter((row) =>
          Number(row.member_id) === Number(order.member_id) && String(row.order_id ?? "") === String(order.id)
        ),
        member_library_access_events: accessEvents.filter((event) => String(event.order_id) === String(order.id)),
        order_status_history: orderStatusHistory.filter((event) => String(event.order_id) === String(order.id)),
      }));
      return jsonResponse({ status: "success", orders: enrichedOrders, fintarMonitorAlerts: fintarMonitorAlerts ?? [] }, origin);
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


    if (action === "admin_change_addon_order_status") {
      await requireAdminLogin(data);
      const orderId = String(data.orderId ?? "").trim();
      const newStatus = String(data.newStatus ?? "").trim().toUpperCase();
      const reason = String(data.reason ?? "").trim().slice(0, 500);
      const paymentReference = String(data.paymentReference ?? "").trim().slice(0, 180);
      if (!orderId) throw new Error("Order ID wajib diisi.");
      if (!["PENDING", "APPROVED", "REJECTED", "CANCELLED"].includes(newStatus)) {
        throw new Error("Status order tidak valid.");
      }
      if (reason.length < 5) throw new Error("Alasan perubahan status minimal 5 karakter.");

      const { data: order, error: orderError } = await supabase
        .from("addon_orders")
        .select("*")
        .eq("id", orderId)
        .maybeSingle();
      if (orderError || !order) throw new Error("Order tidak ditemukan.");
      if (order.unpaid_order_cleared_at) {
        throw new Error("Order ini sudah dibersihkan sebagai order belum dibayar dan tidak dapat dibuka kembali.");
      }
      const oldStatus = String(order.status ?? "PENDING").toUpperCase();
      if (oldStatus === newStatus) {
        return jsonResponse({
          status: "success",
          unchanged: true,
          oldStatus,
          newStatus,
          message: "Status order tidak berubah.",
        }, origin);
      }

      let memberId: number | null = order.member_id ? Number(order.member_id) : null;
      let approvedAddonIds: string[] | null = null;
      let approvedItems: Array<Record<string, unknown>> = [];
      let excludedItems: Array<Record<string, unknown>> = [];
      const provider = String(order.payment_provider ?? "manual").trim().toLowerCase();
      const paypalLegacyApi = provider === "paypal" && !!String(order.paypal_mode ?? "").trim();
      const manualPerItemApproval =
        (provider === "paypal" && !paypalLegacyApi) ||
        provider === "sociabuzz";

      if (newStatus === "APPROVED") {
        if (provider === "fintar" &&
            (String(order.fintar_status ?? "").toLowerCase() !== "succeeded" ||
             typeof order.fintar_livemode !== "boolean")) {
          throw new Error("Fintar belum memiliki konfirmasi pembayaran succeeded dari webhook yang valid.");
        }
        if (paypalLegacyApi && String(order.paypal_status ?? "").toUpperCase() !== "COMPLETED") {
          throw new Error("PayPal API order lama belum berstatus COMPLETED dari server-side capture.");
        }
        if (manualPerItemApproval) {
          if (!String(order.receipt_path ?? "").trim() &&
              !(provider === "sociabuzz" &&
                String(order.manual_payment_status ?? "not_started").toLowerCase() === "not_started" &&
                String(order.sociabuzz_status ?? "").toLowerCase() === "verified_manually" &&
                String(order.sociabuzz_reference ?? "").trim().length >= 5)) {
            throw new Error("Bukti pembayaran manual belum tersedia atau belum diverifikasi.");
          }
          if (paymentReference.length < 5) {
            throw new Error("Masukkan ID/referensi transaksi pembayaran (minimal 5 karakter).");
          }
          if (!Array.isArray(data.approvedAddonIds)) {
            throw new Error("Pilih addon yang benar-benar dibayar sebelum menyetujui order.");
          }
          approvedAddonIds = data.approvedAddonIds.map((id: unknown) => String(id ?? "").trim());
        }

        const allItems = [
          ...(Array.isArray(order.items) ? order.items as Array<Record<string, unknown>> : []),
          ...(Array.isArray(order.excluded_items) ? order.excluded_items as Array<Record<string, unknown>> : []),
        ];
        if (!allItems.length) throw new Error("Order tidak memiliki addon yang valid.");
        const allIds = allItems.map((item) => String(item.addon_id ?? "").trim());
        if (allIds.some((id) => !id) || new Set(allIds).size !== allIds.length) {
          throw new Error("Daftar addon pada order tidak valid atau mengandung duplikat.");
        }
        if (manualPerItemApproval) {
          if (!approvedAddonIds!.length || approvedAddonIds!.some((id) => !id) ||
              new Set(approvedAddonIds!).size !== approvedAddonIds!.length ||
              approvedAddonIds!.some((id) => !allIds.includes(id))) {
            throw new Error("Pilihan addon tidak valid; pilih satu atau lebih addon yang tercatat pada order ini.");
          }
        } else {
          approvedAddonIds = allIds;
        }
        const selectedIds = new Set(approvedAddonIds!);
        approvedItems = allItems.filter((item) => selectedIds.has(String(item.addon_id ?? "")));
        excludedItems = allItems.filter((item) => !selectedIds.has(String(item.addon_id ?? "")));

        if (!memberId) {
          const buyerEmail = String(order.buyer_email ?? "").trim();
          if (!buyerEmail) throw new Error("Email pembeli tidak tersedia; akun member tidak dapat ditemukan.");
          const { data: matchingMembers, error: memberLookupError } = await supabase
            .from("members")
            .select("id,email")
            .ilike("email", buyerEmail)
            .order("created_at", { ascending: true })
            .limit(2);
          if (memberLookupError) throw new Error("Could not find buyer account: " + memberLookupError.message);
          if ((matchingMembers ?? []).length > 1) {
            throw new Error("Ada lebih dari satu akun dengan email pembeli ini. Selesaikan duplikasi akun sebelum ACC.");
          }
          const found = matchingMembers?.[0] ?? null;
          if (found) {
            if (String(found.email ?? "").toLowerCase() !== buyerEmail.toLowerCase()) {
              throw new Error("Email pembeli cocok dengan pola pencarian, tetapi tidak sama persis dengan akun member.");
            }
            memberId = Number(found.id);
          } else {
            const meta = (order.buyer_meta ?? {}) as Record<string, unknown>;
            const fallbackKey = String(meta.passwordHash || await hashPassword(`HRC-${randomHex(4)}`));
            const { data: created, error: createError } = await supabase
              .from("members")
              .insert({
                gamertag: order.buyer_gamertag,
                email: buyerEmail.toLowerCase(),
                discord: order.buyer_discord || "-",
                portal_key: fallbackKey,
                status: "APPROVED",
                account_tier: "FREE",
                receipt_path: order.receipt_path || "",
              })
              .select("id")
              .single();
            if (createError) {
              const { data: raced, error: raceError } = await supabase
                .from("members").select("id").ilike("email", buyerEmail)
                .order("created_at", { ascending: true }).limit(2);
              if (raceError || (raced ?? []).length !== 1) {
                throw new Error("Could not safely create/find buyer account: " + createError.message);
              }
              memberId = Number(raced![0].id);
            } else {
              memberId = Number(created.id);
            }
          }
        }
        if (!Number.isSafeInteger(memberId) || !memberId || memberId <= 0) {
          throw new Error("Could not resolve a valid buyer member account.");
        }

        const grantsSuite = approvedItems.some((item) => Boolean(item.is_suite_legacy));
        if (grantsSuite) {
          const { data: memberRow, error: memberReadError } = await supabase
            .from("members")
            .select("gamertag, addon_license")
            .eq("id", memberId)
            .maybeSingle();
          if (memberReadError || !memberRow) {
            throw new Error("Member account for this Admin Suite order was not found.");
          }
          let license = String(memberRow.addon_license ?? "");
          if (!license.startsWith("HERA2.")) {
            license = await generateAddonLicense(String(memberRow.gamertag ?? order.buyer_gamertag));
          }
          if (!license.startsWith("HERA2.")) {
            throw new Error("Could not create a valid Admin Suite license. Check HERA_LICENSE_RSA_PRIVATE_PKCS8_B64.");
          }
          const { error: tierError } = await supabase
            .from("members")
            .update({ account_tier: "SUITE", status: "APPROVED", addon_license: license })
            .eq("id", memberId);
          if (tierError) throw new Error("Could not activate Admin Suite member license: " + tierError.message);
        }
      }

      const { data: transitionResult, error: transitionError } = await supabase.rpc(
        "admin_change_addon_order_status",
        {
          p_order_id: orderId,
          p_new_status: newStatus,
          p_reason: reason,
          p_actor: "admin",
          p_member_id: memberId,
          p_approved_addon_ids: newStatus === "APPROVED" ? approvedAddonIds : null,
          p_payment_reference: newStatus === "APPROVED" ? paymentReference : null,
        },
      );
      if (transitionError) throw new Error("Gagal mengubah status order: " + transitionError.message);

      if (newStatus === "APPROVED") {
        const approvedList = approvedItems.map((item) => `• ${String(item.title ?? item.addon_id ?? "Addon")}`).join("\n");
        const excludedList = excludedItems.map((item) => `• ${String(item.title ?? item.addon_id ?? "Addon")}`).join("\n");
        const excludedNotice = excludedList
          ? `\n\nAddon yang tidak disetujui karena tidak tercakup pembayaran:\n${excludedList}`
          : "";
        try {
          await sendEmail(
            String(order.buyer_email),
            excludedList ? `Order ${orderId} Disetujui Sebagian — Heraclaus Digital` : `Order ${orderId} Disetujui — Heraclaus Digital`,
            `Halo ${order.buyer_gamertag},\n\nStatus order ${orderId} telah diubah menjadi APPROVED. Addon yang disetujui dan masuk ke Library:\n${approvedList}${excludedNotice}\n\nLogin ke dashboard: ${CLIENT_PORTAL_URL}`,
            null,
            "payment_approval",
          );
        } catch (mailError) {
          console.error("Order status-change email skipped:", mailError);
        }
      }

      return jsonResponse({
        status: "success",
        oldStatus,
        newStatus,
        transition: transitionResult ?? null,
        approvedAddonIds: newStatus === "APPROVED" ? approvedAddonIds : [],
        excludedAddonIds: newStatus === "APPROVED" ? excludedItems.map((item) => String(item.addon_id ?? "")) : [],
        message: `Status order berhasil diubah dari ${oldStatus} ke ${newStatus}.`,
      }, origin);
    }

    if (action === "admin_review_addon_order") {
      await requireAdminLogin(data);
      const orderId = String(data.orderId ?? "").trim();
      const decision = String(data.decision ?? "").toUpperCase();
      const adminNote = String(data.adminNote ?? "").trim();
      let reviewedApprovedAddonIds: string[] = [];
      let reviewedExcludedAddonIds: string[] = [];
      let reviewedPartialApproval = false;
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

      let approvedItems: Array<Record<string, unknown>> = [];
      let excludedItems: Array<Record<string, unknown>> = [];
      let selectedAddonIds: string[] | null = null;
      const manualPerItemApproval =
        (reviewProvider === "paypal" && !String(order.paypal_mode ?? "").trim()) ||
        reviewProvider === "sociabuzz";

      if (decision === "APPROVED") {
        const submittedItems = Array.isArray(order.items)
          ? order.items as Array<Record<string, unknown>>
          : [];
        if (!submittedItems.length) throw new Error("Order tidak memiliki addon yang valid.");

        const allAddonIds = submittedItems.map((item) => String(item.addon_id ?? "").trim());
        if (allAddonIds.some((id) => !id)) throw new Error("Order memiliki addon ID kosong.");
        if (new Set(allAddonIds).size !== allAddonIds.length) {
          throw new Error("Order memiliki addon duplikat. Perbaiki item order sebelum ACC.");
        }

        if (manualPerItemApproval) {
          if (!Array.isArray(data.approvedAddonIds)) {
            throw new Error("Pilih addon yang benar-benar dibayar pada daftar item sebelum ACC.");
          }
          selectedAddonIds = data.approvedAddonIds.map((id: unknown) => String(id ?? "").trim());
          if (!selectedAddonIds.length || selectedAddonIds.some((id) => !id)) {
            throw new Error("Pilih minimal satu addon yang telah dibayar.");
          }
          if (new Set(selectedAddonIds).size !== selectedAddonIds.length) {
            throw new Error("Daftar addon yang dipilih mengandung ID duplikat.");
          }
          const unknownIds = selectedAddonIds.filter((id) => !allAddonIds.includes(id));
          if (unknownIds.length) {
            throw new Error("Pilihan berisi addon yang tidak tercatat pada order ini.");
          }
        } else if (Array.isArray(data.approvedAddonIds)) {
          const requested = data.approvedAddonIds.map((id: unknown) => String(id ?? "").trim());
          if (requested.length !== allAddonIds.length ||
              new Set(requested).size !== allAddonIds.length ||
              allAddonIds.some((id) => !requested.includes(id))) {
            throw new Error("Persetujuan per-addon hanya tersedia untuk order manual PayPal/SociaBuzz.");
          }
        }

        const selectedIds = new Set(selectedAddonIds ?? allAddonIds);
        approvedItems = submittedItems.filter((item) => selectedIds.has(String(item.addon_id ?? "").trim()));
        excludedItems = submittedItems.filter((item) => !selectedIds.has(String(item.addon_id ?? "").trim()));
        reviewedApprovedAddonIds = approvedItems.map((item) => String(item.addon_id ?? ""));
        reviewedExcludedAddonIds = excludedItems.map((item) => String(item.addon_id ?? ""));
        reviewedPartialApproval = excludedItems.length > 0;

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

        const items = approvedItems;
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
            .update({ account_tier: "SUITE", status: "APPROVED", addon_license: lic, suite_license_order_id: orderId })
            .eq("id", memberId);
          if (tierError) throw new Error(tierError.message);
        }

        // Manual PayPal/SociaBuzz orders use the item-aware RPC. Other providers
        // retain the original all-items approval path (including Fintar).
        const approvalRequest = manualPerItemApproval
          ? supabase.rpc("approve_addon_order_with_selected_entitlements", {
              p_order_id: orderId,
              p_member_id: memberId,
              p_admin_note: adminNote,
              p_approved_addon_ids: selectedAddonIds,
            })
          : supabase.rpc("approve_addon_order_with_entitlements", {
              p_order_id: orderId,
              p_member_id: memberId,
              p_admin_note: adminNote,
            });
        const { data: approvalResult, error: approvalError } = await approvalRequest;
        if (approvalError) throw new Error(`Could not approve addon order: ${approvalError.message}`);
        if (approvalResult && typeof approvalResult === "object" && approvalResult.already_processed === true) {
          return jsonResponse({ status: "success", decision, alreadyProcessed: true }, origin);
        }

        // Best-effort email notification
        try {
          const itemList = items.map((i) => `• ${String(i.title ?? i.addon_id ?? "Addon")}`).join("\n");
          const excludedList = excludedItems.map((i) => `• ${String(i.title ?? i.addon_id ?? "Addon")}`).join("\n");
          const excludedNotice = excludedList
            ? `\n\nAddon yang tidak disetujui karena tidak tercakup pembayaran:\n${excludedList}`
            : "";
          const approvalSubject = excludedItems.length
            ? `Order ${orderId} Disetujui Sebagian — Heraclaus Digital`
            : `Order ${orderId} Disetujui — Heraclaus Digital`;
          await sendEmail(
            String(order.buyer_email),
            approvalSubject,
            `Halo ${order.buyer_gamertag},\n\nOrder ${orderId} telah diproses setelah pemeriksaan bukti dan referensi pembayaran. Addon berikut disetujui dan masuk ke Library akun kamu:\n${itemList}${excludedNotice}\n\nLogin ke dashboard: ${CLIENT_PORTAL_URL}`,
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

      return jsonResponse({
        status: "success",
        decision,
        approvedAddonIds: reviewedApprovedAddonIds,
        excludedAddonIds: reviewedExcludedAddonIds,
        partialApproval: reviewedPartialApproval,
      }, origin);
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
