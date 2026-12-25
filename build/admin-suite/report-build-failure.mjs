const apiUrl = String(process.env.HERADIGITAL_API_URL || "").trim();
const secret = String(process.env.ADMIN_SUITE_BUILD_CALLBACK_SECRET || "").trim();
const buildId = String(process.env.ADMIN_SUITE_BUILD_ID || "").trim();
if (!apiUrl || !secret || !/^[0-9a-f-]{36}$/i.test(buildId)) {
  console.error("Cannot report runner failure: callback configuration is incomplete.");
  process.exit(1);
}
const response = await fetch(apiUrl, {
  method: "POST",
  headers: { "Content-Type": "application/json", "Accept": "application/json" },
  body: JSON.stringify({
    action: "internal_admin_suite_personal_build_fail",
    buildId,
    buildSecret: secret,
    errorMessage: "GitHub Actions failed before the personal build script completed. Inspect the workflow run logs.",
  }),
  signal: AbortSignal.timeout(15000),
});
const result = await response.json().catch(() => ({}));
if (!response.ok || result.status !== "success") {
  console.error(result.message || `Failure callback returned HTTP ${response.status}`);
  process.exit(1);
}
console.log(`Build failure was recorded for ${buildId}.`);
