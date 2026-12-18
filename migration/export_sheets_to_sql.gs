/**
 * Helper Sekali Pakai — Export Data Google Sheets & Properties ke SQL Supabase
 *
 * Cara pakai:
 * 1. Tempel fungsi `exportAllToSupabaseSQL()` ini di project Google Apps Script lama kamu.
 * 2. Jalankan fungsi `exportAllToSupabaseSQL`.
 * 3. Buka Google Drive -> cari file `heradigital_supabase_import.sql`.
 * 4. Copy-paste isinya ke Supabase Dashboard -> SQL Editor -> Run!
 */
function exportAllToSupabaseSQL() {
  var lines = [];
  function sqlStr(v) {
    if (v === null || v === undefined) return "NULL";
    return "'" + String(v).replace(/'/g, "''") + "'";
  }
  function sqlJson(v) {
    return "'" + JSON.stringify(v || {}).replace(/'/g, "''") + "'::jsonb";
  }

  lines.push("-- Auto-generated migration SQL from Google Sheets & Properties");
  lines.push("BEGIN;");

  // 1. Members (Sheet1)
  try {
    var sheet = getMembersSheet();
    var rows = sheet.getDataRange().getValues();
    for (var i = 1; i < rows.length; i++) {
      var r = rows[i];
      if (!r[2]) continue;
      var dlObj = {};
      try { if (r[10]) dlObj = JSON.parse(r[10]); } catch (e) {}
      var created = r[0] ? new Date(r[0]).toISOString() : new Date().toISOString();
      var lastPw = r[8] ? sqlStr(new Date(r[8]).toISOString()) : "NULL";
      var lastAct = r[9] ? sqlStr(new Date(r[9]).toISOString()) : "NULL";
      lines.push(
        "INSERT INTO public.members (created_at, gamertag, email, receipt_path, status, portal_key, discord, addon_license, last_pw_change, last_active, download_history) VALUES (" +
        [sqlStr(created), sqlStr(r[1]), sqlStr(r[2]), sqlStr(r[3]), sqlStr(r[4] || "PENDING"), sqlStr(r[5]), sqlStr(r[6] || "-"), sqlStr(r[7] || ""), lastPw, lastAct, sqlJson(dlObj)].join(", ") +
        ");"
      );
    }
  } catch (e) { lines.push("-- Members export error: " + e.message); }

  // 2. Google Links
  try {
    var gRows = getGoogleLinksSheet().getDataRange().getValues();
    for (var g = 1; g < gRows.length; g++) {
      if (!gRows[g][0]) continue;
      lines.push(
        "INSERT INTO public.member_google_links (heraclaus_email, google_sub, google_email, linked_at) VALUES (" +
        [sqlStr(String(gRows[g][0]).toLowerCase()), sqlStr(gRows[g][1]), sqlStr(gRows[g][2]), sqlStr(gRows[g][3] || new Date().toISOString())].join(", ") +
        ") ON CONFLICT (heraclaus_email) DO NOTHING;"
      );
    }
  } catch (e) { lines.push("-- Google links export error: " + e.message); }

  // 3. Releases / Addon History
  try {
    var history = getAddonHistory();
    for (var h = 0; h < history.length; h++) {
      var item = history[h];
      lines.push(
        "INSERT INTO public.releases (id, version_name, mc_version, release_date, download_link, special, added, fixed, removed, maintenance, downloads) VALUES (" +
        [Number(item.id) || (Date.now() - h), sqlStr(item.versionName), sqlStr(item.mcVersion), sqlStr(item.date), sqlStr(item.link), sqlStr(item.special), sqlStr(item.added), sqlStr(item.fixed), sqlStr(item.removed), sqlStr(item.maintenance), Number(item.downloads) || 0].join(", ") +
        ") ON CONFLICT (id) DO NOTHING;"
      );
    }
  } catch (e) { lines.push("-- Releases export error: " + e.message); }

  // 4. Docs
  try {
    var docs = getDocs();
    for (var d = 0; d < docs.length; d++) {
      var doc = docs[d];
      lines.push(
        "INSERT INTO public.docs_items (id, cat_en, cat_id, cat_order, title_en, title_id, content_en, content_id, item_order) VALUES (" +
        [sqlStr(doc.id), sqlStr(doc.catEn), sqlStr(doc.catId), Number(doc.catOrder) || 1, sqlStr(doc.titleEn), sqlStr(doc.titleId), sqlStr(doc.contentEn), sqlStr(doc.contentId), Number(doc.order) || 1].join(", ") +
        ") ON CONFLICT (id) DO NOTHING;"
      );
    }
  } catch (e) { lines.push("-- Docs export error: " + e.message); }

  // 5. Portfolio
  try {
    var portfolio = getPortfolio();
    for (var p = 0; p < portfolio.length; p++) {
      var pr = portfolio[p];
      lines.push(
        "INSERT INTO public.portfolio_items (id, category, image, link, title_en, title_id, desc_en, desc_id, tags) VALUES (" +
        [sqlStr(pr.id), sqlStr(pr.category), sqlStr(pr.image), sqlStr(pr.link), sqlStr(pr.titleEn), sqlStr(pr.titleId), sqlStr(pr.descEn), sqlStr(pr.descId), sqlJson(pr.tags || [])].join(", ") +
        ") ON CONFLICT (id) DO NOTHING;"
      );
    }
  } catch (e) { lines.push("-- Portfolio export error: " + e.message); }

  // 6. Member Servers
  try {
    var srvs = getMemberServers();
    for (var s = 0; s < srvs.length; s++) {
      var sv = srvs[s];
      lines.push(
        "INSERT INTO public.member_servers (id, owner_email, owner_gamertag, name, description, ip, port, is_port_public, link_type, link, created_at) VALUES (" +
        [sqlStr(sv.id), sqlStr(sv.ownerEmail), sqlStr(sv.ownerGamertag), sqlStr(sv.name), sqlStr(sv.desc), sqlStr(sv.ip), sqlStr(sv.port), sv.isPortPublic ? "true" : "false", sqlStr(sv.linkType), sqlStr(sv.link), sqlStr(sv.date || new Date().toISOString())].join(", ") +
        ") ON CONFLICT (id) DO NOTHING;"
      );
    }
  } catch (e) { lines.push("-- Servers export error: " + e.message); }

  // 7. Global Chat
  try {
    var chats = getGlobalChat();
    for (var c = 0; c < chats.length; c++) {
      var ch = chats[c];
      lines.push(
        "INSERT INTO public.global_chat (id, sender_email, sender_gamertag, role, message_text, created_at) VALUES (" +
        [sqlStr(ch.id), sqlStr(ch.senderEmail), sqlStr(ch.senderGamertag), sqlStr(ch.role === "admin" ? "admin" : "user"), sqlStr(ch.text), sqlStr(ch.time || new Date().toISOString())].join(", ") +
        ") ON CONFLICT (id) DO NOTHING;"
      );
    }
  } catch (e) { lines.push("-- Chat export error: " + e.message); }

  // 8. Subscribers
  try {
    var subs = getSubscribers();
    for (var sb = 0; sb < subs.length; sb++) {
      if (!subs[sb]) continue;
      lines.push(
        "INSERT INTO public.subscribers (email) VALUES (" + sqlStr(String(subs[sb]).toLowerCase()) + ") ON CONFLICT (email) DO NOTHING;"
      );
    }
  } catch (e) { lines.push("-- Subscribers export error: " + e.message); }

  // 9. App Settings (FREE_VERSION & OWNER_GOOGLE_SUB)
  try {
    lines.push("INSERT INTO public.app_settings (key, value) VALUES ('free_version', " + sqlJson(getFreeVersion()) + ") ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;");
    var props = PropertiesService.getScriptProperties();
    var ownerSub = props.getProperty("OWNER_GOOGLE_SUB");
    var ownerEmail = props.getProperty("OWNER_GOOGLE_EMAIL");
    if (ownerSub) {
      lines.push("INSERT INTO public.app_settings (key, value) VALUES ('owner_google_sub', " + sqlJson(ownerSub) + ") ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;");
    }
    if (ownerEmail) {
      lines.push("INSERT INTO public.app_settings (key, value) VALUES ('owner_google_email', " + sqlJson(ownerEmail) + ") ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;");
    }
  } catch (e) { lines.push("-- Settings export error: " + e.message); }

  lines.push("COMMIT;");

  var file = DriveApp.createFile("heradigital_supabase_import.sql", lines.join("\n"), "text/plain");
  Logger.log("Berhasil diekspor! Download dari Google Drive: " + file.getUrl());
}
