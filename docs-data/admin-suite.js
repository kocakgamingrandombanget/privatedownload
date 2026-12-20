window.HERA_DOCS_ADDONS = window.HERA_DOCS_ADDONS || [];
window.HERA_DOCS_ADDONS.push({
  id: "admin-suite",
  name: "Admin Suite Pro",
  version: "1.69.12",
  minEngine: "1.21.0",
  badge: "PRO",
  icon: "fa-solid fa-shield-halved",
  accent: "#8b5cf6",
  summaryEn: "Complete server management suite for Minecraft Bedrock Edition — menus, permissions, regions, economy, NPCs, holograms, shops, plugins, and custom /as:* commands.",
  summaryId: "Paket manajemen server lengkap untuk Minecraft Bedrock Edition — menu admin & member, izin, region, ekonomi, NPC, hologram, toko, plugin, dan perintah kustom /as:*.",
  pages: [
    {
      id: "overview",
      catEn: "Getting Started",
      catId: "Memulai",
      titleEn: "Overview & Quick Start",
      titleId: "Ringkasan & Mulai Cepat",
      leadEn: "Verified documentation for Admin Suite BP Pro & RP Pro v1.69.12, compiled directly from the addon source files.",
      leadId: "Dokumentasi terverifikasi untuk Admin Suite BP Pro & RP Pro v1.69.12, disusun langsung dari kode sumber addon.",
      contentEn: `
        <div class="stat-grid">
          <div class="stat-card"><div class="stat-val">1.69.12</div><div class="stat-lbl">BP &amp; RP Version</div></div>
          <div class="stat-card"><div class="stat-val">17</div><div class="stat-lbl">Custom /as:* Commands</div></div>
          <div class="stat-card"><div class="stat-val">16</div><div class="stat-lbl">NPC Module Types</div></div>
          <div class="stat-card"><div class="stat-val">100</div><div class="stat-lbl">Cosmetic Hat Items</div></div>
        </div>

        <h2 id="pack-manifest">Pack Manifest &amp; Dependencies</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>Property</th><th>Behavior Pack (AdminSuiteBP Pro)</th><th>Resource Pack (AdminSuiteRP Pro)</th></tr></thead>
          <tbody>
            <tr><td>Display Name</td><td><code>§dAdmin Suite BP §aPro</code></td><td><code>§dAdmin Suite RP §aPro</code></td></tr>
            <tr><td>UUID</td><td><code>b05214ca-bd0f-4264-a70f-c8e7ea4af4c8</code></td><td><code>4fef30f2-0cc9-4c1c-927a-6f2e25788a4b</code></td></tr>
            <tr><td>Min Engine</td><td><code>1.21.0</code></td><td><code>1.21.0</code></td></tr>
            <tr><td>Script Entry</td><td><code>scripts/.core.js</code></td><td>—</td></tr>
            <tr><td>Author</td><td><code>Heraclaus</code></td><td><code>Heraclaus</code></td></tr>
          </tbody>
        </table></div>
        <p>Required Bedrock Script API beta modules declared in <code>manifest.json</code>:</p>
        <ul>
          <li><code>@minecraft/server</code> — <code>2.13.0-beta</code></li>
          <li><code>@minecraft/server-ui</code> — <code>2.5.0-beta</code></li>
          <li><code>@minecraft/server-admin</code> — <code>1.0.0-beta</code></li>
        </ul>

        <h2 id="core-items">Core Items</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>Item ID</th><th>In-Game Name</th><th>Source File</th><th>Purpose</th></tr></thead>
          <tbody>
            <tr><td><code>as:admin</code></td><td>Admin Suite</td><td><code>items/as_admin.json</code></td><td>Opens the Admin Suite main menu (JSON UI <code>admin_form.json</code>).</td></tr>
            <tr><td><code>as:member</code></td><td>Member Suite</td><td><code>items/as_member.json</code></td><td>Opens the Member Suite main menu (JSON UI <code>member_form.json</code>).</td></tr>
            <tr><td><code>as:npceditor</code></td><td>NPC Editor</td><td><code>items/as_npceditor.json</code></td><td>Interacts with and configures registered NPC entities.</td></tr>
            <tr><td><code>as:keygrave</code></td><td>Key Grave</td><td><code>items/as_keygrave.json</code></td><td>Key item used by the Gravestones plugin module.</td></tr>
            <tr><td><code>bp:quota_100</code></td><td>Add +100 blocks</td><td><code>items/ClaimBlock/as_bp100.json</code></td><td>Grants +100 land claim quota blocks.</td></tr>
            <tr><td><code>bp:quota_500</code></td><td>Add +500 blocks</td><td><code>items/ClaimBlock/as_bp500.json</code></td><td>Grants +500 land claim quota blocks.</td></tr>
          </tbody>
        </table></div>

        <h2 id="installation">Quick Setup</h2>
        <ol>
          <li>Import both <code>AdminSuiteBP Pro</code> and <code>AdminSuiteRP Pro</code> into your Minecraft Bedrock world/server.</li>
          <li>Enable <strong>Beta APIs</strong> in world experiments so <code>@minecraft/server</code>, <code>@minecraft/server-ui</code>, and <code>@minecraft/server-admin</code> beta modules load.</li>
          <li>Assign the <code>admin</code> tag or configure roles via <code>Access Control</code> (<code>permissions.js</code>).</li>
          <li>Use <code>/give @s as:admin</code> to open the Admin Menu, or <code>/give @s as:member</code> / <code>/as:member</code> for the Member Menu.</li>
        </ol>
      `,
      contentId: `
        <div class="stat-grid">
          <div class="stat-card"><div class="stat-val">1.69.12</div><div class="stat-lbl">Versi BP &amp; RP</div></div>
          <div class="stat-card"><div class="stat-val">17</div><div class="stat-lbl">Perintah /as:*</div></div>
          <div class="stat-card"><div class="stat-val">16</div><div class="stat-lbl">Tipe Modul NPC</div></div>
          <div class="stat-card"><div class="stat-val">100</div><div class="stat-lbl">Item Topi Kosmetik</div></div>
        </div>

        <h2 id="pack-manifest">Manifest Pack &amp; Dependensi</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>Properti</th><th>Behavior Pack (AdminSuiteBP Pro)</th><th>Resource Pack (AdminSuiteRP Pro)</th></tr></thead>
          <tbody>
            <tr><td>Nama Tampil</td><td><code>§dAdmin Suite BP §aPro</code></td><td><code>§dAdmin Suite RP §aPro</code></td></tr>
            <tr><td>UUID</td><td><code>b05214ca-bd0f-4264-a70f-c8e7ea4af4c8</code></td><td><code>4fef30f2-0cc9-4c1c-927a-6f2e25788a4b</code></td></tr>
            <tr><td>Min Engine</td><td><code>1.21.0</code></td><td><code>1.21.0</code></td></tr>
            <tr><td>Entry Script</td><td><code>scripts/.core.js</code></td><td>—</td></tr>
            <tr><td>Author</td><td><code>Heraclaus</code></td><td><code>Heraclaus</code></td></tr>
          </tbody>
        </table></div>
        <p>Modul beta Script API yang dideklarasikan di <code>manifest.json</code>:</p>
        <ul>
          <li><code>@minecraft/server</code> — <code>2.13.0-beta</code></li>
          <li><code>@minecraft/server-ui</code> — <code>2.5.0-beta</code></li>
          <li><code>@minecraft/server-admin</code> — <code>1.0.0-beta</code></li>
        </ul>

        <h2 id="core-items">Item Inti</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>ID Item</th><th>Nama In-Game</th><th>File Sumber</th><th>Fungsi</th></tr></thead>
          <tbody>
            <tr><td><code>as:admin</code></td><td>Admin Suite</td><td><code>items/as_admin.json</code></td><td>Membuka menu utama Admin Suite (JSON UI <code>admin_form.json</code>).</td></tr>
            <tr><td><code>as:member</code></td><td>Member Suite</td><td><code>items/as_member.json</code></td><td>Membuka menu utama Member Suite (JSON UI <code>member_form.json</code>).</td></tr>
            <tr><td><code>as:npceditor</code></td><td>NPC Editor</td><td><code>items/as_npceditor.json</code></td><td>Berinteraksi dan mengonfigurasi entitas NPC terdaftar.</td></tr>
            <tr><td><code>as:keygrave</code></td><td>Key Grave</td><td><code>items/as_keygrave.json</code></td><td>Item kunci untuk modul plugin Gravestones.</td></tr>
            <tr><td><code>bp:quota_100</code></td><td>Add +100 blocks</td><td><code>items/ClaimBlock/as_bp100.json</code></td><td>Menambah kuota klaim lahan sebanyak +100 blok.</td></tr>
            <tr><td><code>bp:quota_500</code></td><td>Add +500 blocks</td><td><code>items/ClaimBlock/as_bp500.json</code></td><td>Menambah kuota klaim lahan sebanyak +500 blok.</td></tr>
          </tbody>
        </table></div>

        <h2 id="installation">Instalasi Cepat</h2>
        <ol>
          <li>Pasang <code>AdminSuiteBP Pro</code> dan <code>AdminSuiteRP Pro</code> pada world/server Minecraft Bedrock.</li>
          <li>Aktifkan <strong>Beta APIs</strong> di eksperimen world agar modul beta Script API dapat berjalan.</li>
          <li>Berikan tag <code>admin</code> atau atur role melalui menu <code>Akses &amp; Izin</code> (<code>permissions.js</code>).</li>
          <li>Gunakan <code>/give @s as:admin</code> untuk membuka Menu Admin, atau <code>/give @s as:member</code> / <code>/as:member</code> untuk Menu Member.</li>
        </ol>
      `
    },
    {
      id: "architecture",
      catEn: "Getting Started",
      catId: "Memulai",
      titleEn: "Architecture & Access Control",
      titleId: "Arsitektur & Kontrol Akses",
      leadEn: "How the addon initializes actions, verifies licenses, resolves tags vs. permissions, and routes custom JSON UI forms.",
      leadId: "Cara addon mendaftarkan aksi, memverifikasi lisensi, memeriksa tag vs. permission, dan mengarahkan form JSON UI kustom.",
      contentEn: `
        <h2 id="registry">Action Registry (<code>scripts/registry.js</code>)</h2>
        <p>Every feature registers itself into one of four arrays sorted by <code>priority</code>:</p>
        <ul>
          <li><code>registeredActions</code> via <code>registerAdminAction()</code> — Admin Suite menu buttons.</li>
          <li><code>registeredMemberActions</code> via <code>registerMemberAction()</code> — Member Suite menu buttons.</li>
          <li><code>registeredSettingsActions</code> via <code>registerSettingsAction()</code> — Entries inside the Settings menu.</li>
          <li><code>registeredCommands</code> via <code>registerCommand()</code> — Slash commands under the <code>/as:*</code> namespace.</li>
        </ul>

        <h2 id="permission-resolution">Access Resolution (<code>canUseAdminAction</code>)</h2>
        <div class="callout info">
          <strong>Alternative Check (OR, not AND):</strong> For non-<code>ownerOnly</code> actions, a player can access a button if they have <strong>either</strong> the action's <code>requiredTag</code> <strong>or</strong> its <code>requiredPermission</code> node via their assigned role in <code>framework:data:roles</code> / <code>framework:data:playerroles</code>.
        </div>
        <ol>
          <li>If <code>action.ownerOnly</code> is <code>true</code>, only the verified license owner (<code>isLicenseOwner(player)</code>) passes.</li>
          <li>The verified license owner always passes all admin checks.</li>
          <li>Otherwise, <code>player.hasTag(requiredTag) || playerHasPermission(player, requiredPermission)</code> is evaluated.</li>
          <li>General admin actions with neither requirement default to requiring the <code>admin</code> tag.</li>
          <li><code>commands.public</code> always returns <code>true</code> for every player.</li>
        </ol>

        <h2 id="license">License Verification (<code>main.js</code> &amp; <code>permissions.js</code>)</h2>
        <p>Dynamic properties used for license state:</p>
        <ul>
          <li><code>heraclaus_license_token_v3</code> — Signed license token verified via <code>verifyLicenseToken()</code> (<code>license_crypto.js</code> + <code>license_public_key.js</code>).</li>
          <li><code>heraclaus_pro_owners_v2</code> — Derived cache of the verified owner name only; legacy plain owner lists are never accepted as proof.</li>
          <li><code>heraclaus_legacy_owners_backup_v3</code> — One-time backup preserving legacy dynamic property data before migration.</li>
        </ul>

        <h2 id="ui-routing">Resource Pack JSON UI Routing</h2>
        <p>All custom forms are defined in <code>AdminSuiteRP Pro/ui/_ui_defs.json</code>:</p>
        <div class="table-wrap"><table>
          <thead><tr><th>UI File</th><th>Role</th></tr></thead>
          <tbody>
            <tr><td><code>ui/admin_form.json</code></td><td>Custom styled grid/list layout for the Admin Suite menu.</td></tr>
            <tr><td><code>ui/member_form.json</code></td><td>Custom layout for Member Suite (buttons prefixed with <code>§m§e§m§b§e§r</code>).</td></tr>
            <tr><td><code>ui/shop_form_new.json</code></td><td>Server Shop interface.</td></tr>
            <tr><td><code>ui/modal_form.json</code></td><td>Styled modal dialog forms.</td></tr>
            <tr><td><code>ui/server_form.json</code></td><td>Custom server form router.</td></tr>
            <tr><td><code>ui/progress_form.json</code></td><td>Progress indicator form.</td></tr>
            <tr><td><code>ui/chest_screen.json</code></td><td>Custom chest GUI used by Inventory Viewer &amp; menus.</td></tr>
            <tr><td><code>ui/customForm/inventory_screen.json</code></td><td>Inventory customization screen.</td></tr>
            <tr><td><code>ui/pocket_containers.json</code></td><td>Pocket UI container adjustments.</td></tr>
          </tbody>
        </table></div>
      `,
      contentId: `
        <h2 id="registry">Registry Aksi (<code>scripts/registry.js</code>)</h2>
        <p>Setiap fitur mendaftarkan dirinya ke salah satu dari empat array yang diurutkan berdasarkan <code>priority</code>:</p>
        <ul>
          <li><code>registeredActions</code> lewat <code>registerAdminAction()</code> — Tombol menu Admin Suite.</li>
          <li><code>registeredMemberActions</code> lewat <code>registerMemberAction()</code> — Tombol menu Member Suite.</li>
          <li><code>registeredSettingsActions</code> lewat <code>registerSettingsAction()</code> — Entri di dalam menu Pengaturan.</li>
          <li><code>registeredCommands</code> lewat <code>registerCommand()</code> — Perintah slash di bawah namespace <code>/as:*</code>.</li>
        </ul>

        <h2 id="permission-resolution">Aturan Pengecekan Akses (<code>canUseAdminAction</code>)</h2>
        <div class="callout info">
          <strong>Pengecekan Alternatif (ATAU, bukan DAN):</strong> Untuk fitur non-<code>ownerOnly</code>, pemain bisa membuka tombol jika memiliki <strong>salah satu</strong> dari <code>requiredTag</code> <strong>atau</strong> <code>requiredPermission</code> pada role-nya di <code>framework:data:roles</code> / <code>framework:data:playerroles</code>.
        </div>
        <ol>
          <li>Jika <code>action.ownerOnly</code> bernilai <code>true</code>, hanya pemilik lisensi terverifikasi (<code>isLicenseOwner(player)</code>) yang diizinkan.</li>
          <li>Pemilik lisensi terverifikasi selalu melewati seluruh pengecekan admin.</li>
          <li>Selain itu, sistem mengevaluasi <code>player.hasTag(requiredTag) || playerHasPermission(player, requiredPermission)</code>.</li>
          <li>Aksi admin umum tanpa requirement otomatis mensyaratkan tag <code>admin</code>.</li>
          <li><code>commands.public</code> selalu mengembalikan <code>true</code> untuk semua pemain.</li>
        </ol>

        <h2 id="license">Verifikasi Lisensi (<code>main.js</code> &amp; <code>permissions.js</code>)</h2>
        <p>Dynamic property yang dipakai untuk state lisensi:</p>
        <ul>
          <li><code>heraclaus_license_token_v3</code> — Token lisensi bertanda tangan yang diverifikasi oleh <code>verifyLicenseToken()</code> (<code>license_crypto.js</code> + <code>license_public_key.js</code>).</li>
          <li><code>heraclaus_pro_owners_v2</code> — Cache turunan berisi pemilik terverifikasi; daftar owner lama tidak pernah dianggap sebagai bukti lisensi.</li>
          <li><code>heraclaus_legacy_owners_backup_v3</code> — Cadangan satu kali untuk data lama sebelum migrasi.</li>
        </ul>

        <h2 id="ui-routing">Routing JSON UI Resource Pack</h2>
        <p>Seluruh form kustom didaftarkan melalui <code>AdminSuiteRP Pro/ui/_ui_defs.json</code>:</p>
        <div class="table-wrap"><table>
          <thead><tr><th>File UI</th><th>Peran</th></tr></thead>
          <tbody>
            <tr><td><code>ui/admin_form.json</code></td><td>Tata letak kustom menu Admin Suite.</td></tr>
            <tr><td><code>ui/member_form.json</code></td><td>Tata letak kustom menu Member Suite (tombol berawalan <code>§m§e§m§b§e§r</code>).</td></tr>
            <tr><td><code>ui/shop_form_new.json</code></td><td>Antarmuka Toko Server.</td></tr>
            <tr><td><code>ui/modal_form.json</code></td><td>Form modal dialog kustom.</td></tr>
            <tr><td><code>ui/server_form.json</code></td><td>Router form server kustom.</td></tr>
            <tr><td><code>ui/progress_form.json</code></td><td>Form indikator progres.</td></tr>
            <tr><td><code>ui/chest_screen.json</code></td><td>GUI chest kustom untuk Inventory Viewer &amp; menu.</td></tr>
            <tr><td><code>ui/customForm/inventory_screen.json</code></td><td>Layar kustomisasi inventaris.</td></tr>
            <tr><td><code>ui/pocket_containers.json</code></td><td>Penyesuaian container untuk Pocket UI.</td></tr>
          </tbody>
        </table></div>
      `
    },
    {
      id: "admin-menu",
      catEn: "In-Game Menus",
      catId: "Menu In-Game",
      titleEn: "Admin Suite Menu (as:admin)",
      titleId: "Menu Admin Suite (as:admin)",
      leadEn: "Every button registered via registerAdminAction(), sorted in exact priority order from the source code.",
      leadId: "Seluruh tombol yang terdaftar melalui registerAdminAction(), diurutkan sesuai nilai priority asli di kode sumber.",
      contentEn: `
        <p>Opening <code>as:admin</code> displays every action below that passes <code>canUseAdminAction()</code>, ordered from lowest <code>priority</code> to highest.</p>
        <div class="table-wrap"><table>
          <thead><tr><th>Priority</th><th>UI Label (EN / ID)</th><th>Permission Node</th><th>Icon Path</th><th>Source File</th></tr></thead>
          <tbody>
            <tr><td><code>1</code></td><td><strong>Access Control</strong> / Akses &amp; Izin</td><td><code>permissions.manage</code> (tag: <code>admin</code>)</td><td><code>textures/menu/access</code></td><td><code>modules/admin/access.js</code></td></tr>
            <tr><td><code>2</code></td><td><strong>Broadcast</strong> / Siaran</td><td><code>admin.broadcast</code></td><td><code>textures/menu/broadcast</code></td><td><code>modules/admin/broadcast.js</code></td></tr>
            <tr><td><code>3</code></td><td><strong>Entity Control</strong> / Kendali Entitas</td><td><code>killmanager.use</code></td><td><code>textures/menu/kill</code></td><td><code>modules/admin/killManager.js</code></td></tr>
            <tr><td><code>4</code></td><td><strong>Player</strong> / Player</td><td><code>admin.players.manage</code></td><td><code>textures/menu/player</code></td><td><code>modules/admin/player.js</code></td></tr>
            <tr><td><code>4</code></td><td><strong>Special Items</strong> / Item Spesial</td><td><code>items.use</code></td><td><code>textures/blocks/command_block</code></td><td><code>modules/config/items.js</code></td></tr>
            <tr><td><code>4</code></td><td><strong>WorldBorder</strong> / Batas Dunia</td><td><code>worldborder.use</code></td><td><code>textures/button/pos</code></td><td><code>modules/config/worldBorder.js</code></td></tr>
            <tr><td><code>5</code></td><td><strong>Server Logs</strong> / Log Server</td><td><code>module.logs</code></td><td><code>textures/menu/server</code></td><td><code>modules/admin/serverLogs.js</code></td></tr>
            <tr><td><code>6</code></td><td><strong>Spy Control</strong> / Kendali Mata-mata</td><td><code>spy.use</code></td><td><code>textures/menu/spy</code></td><td><code>modules/admin/spy.js</code></td></tr>
            <tr><td><code>7</code></td><td><strong>Lobby Protection</strong> / Perlindungan Lobby</td><td><code>lobby.protect.use</code></td><td><code>textures/menu/lobby</code></td><td><code>modules/config/lobbyProtect.js</code></td></tr>
            <tr><td><code>8</code></td><td><strong>World Manager</strong> / Manajer Dunia</td><td><code>admin.world.manage</code></td><td><code>textures/menu/world</code></td><td><code>modules/config/world.js</code></td></tr>
            <tr><td><code>9</code></td><td><strong>Region Manager</strong> / Manajer Region</td><td><code>regions.manage</code></td><td><code>textures/menu/regions</code></td><td><code>modules/config/regions.js</code></td></tr>
            <tr><td><code>10</code></td><td><strong>ClearLag</strong> / ClearLag</td><td><code>clearlag.manage</code></td><td><code>textures/menu/clear</code></td><td><code>modules/extended/clearLag.js</code></td></tr>
            <tr><td><code>11</code></td><td><strong>Holograms &amp; Leaderboards</strong> / Holograms &amp; Leader</td><td><code>hologram.manage</code></td><td><code>textures/menu/hologram</code></td><td><code>modules/extended/float.js</code></td></tr>
            <tr><td><code>12</code></td><td><strong>Ranks &amp; Skills</strong></td><td><code>rank.admin</code></td><td><code>textures/menu/ranks</code></td><td><code>modules/extended/ranks.js</code></td></tr>
            <tr><td><code>13</code></td><td><strong>Display &amp; Identity</strong> / Tampilan &amp; Identitas</td><td><code>rank.admin</code></td><td><code>textures/menu/display</code></td><td><code>modules/extended/display.js</code></td></tr>
            <tr><td><code>14</code></td><td><strong>Sidebar</strong> / Batang sisi</td><td><code>scoreboard.manage</code></td><td><code>textures/menu/sidebar</code></td><td><code>modules/extended/sidebar.js</code></td></tr>
            <tr><td><code>15</code></td><td><strong>Member Menu</strong> / Menu Anggota</td><td><code>admin.menu.member</code></td><td><code>textures/menu/member</code></td><td><code>modules/member/member.js</code></td></tr>
            <tr><td><code>24</code></td><td><strong>NPC System</strong> / NPC Sistem</td><td><code>npc.tools</code></td><td><code>textures/menu/npc</code></td><td><code>modules/npc/npcSystem.js</code></td></tr>
            <tr><td><code>26</code></td><td><strong>Shop Admin</strong> / Toko Admin</td><td><code>shop.manage</code></td><td><code>textures/menu/market</code></td><td><code>modules/shop/shop.js</code></td></tr>
            <tr><td><code>28</code></td><td><strong>Inventory Viewer</strong> / Inventory Penilik</td><td><code>admin.invsee</code></td><td><code>textures/menu/chest</code></td><td><code>modules/system/chest.js</code></td></tr>
            <tr><td><code>30</code></td><td><strong>Reset Member Books</strong> / Reset Buku Anggota</td><td><code>admin.resetmember</code></td><td><code>textures/menu/resetbook</code></td><td><code>modules/system/book.js</code></td></tr>
            <tr><td><code>37</code></td><td><strong>Settings</strong> / Pengaturan</td><td><code>admin.settings.manage</code></td><td><code>textures/menu/settings</code></td><td><code>modules/settings.js</code></td></tr>
            <tr><td><code>99</code></td><td><strong>Set Spawn</strong> (in-progress module)</td><td><code>setspawn.use</code></td><td><code>textures/menu/spawn</code></td><td><code>modules/config/setSpawn(proses).js</code></td></tr>
            <tr><td><code>99</code></td><td><strong>Shop Admin (Exclusive variant)</strong></td><td><code>shop.manage</code></td><td><code>textures/menu/shop</code></td><td><code>modules/shop/shop - exclusive.js</code></td></tr>
          </tbody>
        </table></div>
        <div class="callout warn">
          <strong>Helper modules (no direct button):</strong> <code>modules/admin/bans.js</code> (ban database helpers: <code>getBansDB</code>, <code>setBan</code>, <code>removeBan</code>), <code>modules/config/graveKeepInventory.js</code>, <code>modules/config/mobSpawnRules.js</code>, <code>modules/config/protectionAreas.js</code>, <code>modules/extended/minimapStorage.js</code>, <code>modules/extended/minimapTargets.js</code>, <code>modules/shop/shopData.js</code>, <code>modules/shop/textureResolver.js</code>, and <code>modules/shop/customForm.js</code>.
        </div>
      `,
      contentId: `
        <p>Membuka item <code>as:admin</code> menampilkan setiap tombol di bawah yang lolos <code>canUseAdminAction()</code>, diurutkan dari nilai <code>priority</code> terkecil ke terbesar.</p>
        <div class="table-wrap"><table>
          <thead><tr><th>Priority</th><th>Label UI (EN / ID)</th><th>Permission Node</th><th>Path Ikon</th><th>File Sumber</th></tr></thead>
          <tbody>
            <tr><td><code>1</code></td><td><strong>Access Control</strong> / Akses &amp; Izin</td><td><code>permissions.manage</code> (tag: <code>admin</code>)</td><td><code>textures/menu/access</code></td><td><code>modules/admin/access.js</code></td></tr>
            <tr><td><code>2</code></td><td><strong>Broadcast</strong> / Siaran</td><td><code>admin.broadcast</code></td><td><code>textures/menu/broadcast</code></td><td><code>modules/admin/broadcast.js</code></td></tr>
            <tr><td><code>3</code></td><td><strong>Entity Control</strong> / Kendali Entitas</td><td><code>killmanager.use</code></td><td><code>textures/menu/kill</code></td><td><code>modules/admin/killManager.js</code></td></tr>
            <tr><td><code>4</code></td><td><strong>Player</strong> / Player</td><td><code>admin.players.manage</code></td><td><code>textures/menu/player</code></td><td><code>modules/admin/player.js</code></td></tr>
            <tr><td><code>4</code></td><td><strong>Special Items</strong> / Item Spesial</td><td><code>items.use</code></td><td><code>textures/blocks/command_block</code></td><td><code>modules/config/items.js</code></td></tr>
            <tr><td><code>4</code></td><td><strong>WorldBorder</strong> / Batas Dunia</td><td><code>worldborder.use</code></td><td><code>textures/button/pos</code></td><td><code>modules/config/worldBorder.js</code></td></tr>
            <tr><td><code>5</code></td><td><strong>Server Logs</strong> / Log Server</td><td><code>module.logs</code></td><td><code>textures/menu/server</code></td><td><code>modules/admin/serverLogs.js</code></td></tr>
            <tr><td><code>6</code></td><td><strong>Spy Control</strong> / Kendali Mata-mata</td><td><code>spy.use</code></td><td><code>textures/menu/spy</code></td><td><code>modules/admin/spy.js</code></td></tr>
            <tr><td><code>7</code></td><td><strong>Lobby Protection</strong> / Perlindungan Lobby</td><td><code>lobby.protect.use</code></td><td><code>textures/menu/lobby</code></td><td><code>modules/config/lobbyProtect.js</code></td></tr>
            <tr><td><code>8</code></td><td><strong>World Manager</strong> / Manajer Dunia</td><td><code>admin.world.manage</code></td><td><code>textures/menu/world</code></td><td><code>modules/config/world.js</code></td></tr>
            <tr><td><code>9</code></td><td><strong>Region Manager</strong> / Manajer Region</td><td><code>regions.manage</code></td><td><code>textures/menu/regions</code></td><td><code>modules/config/regions.js</code></td></tr>
            <tr><td><code>10</code></td><td><strong>ClearLag</strong> / ClearLag</td><td><code>clearlag.manage</code></td><td><code>textures/menu/clear</code></td><td><code>modules/extended/clearLag.js</code></td></tr>
            <tr><td><code>11</code></td><td><strong>Holograms &amp; Leaderboards</strong> / Holograms &amp; Leader</td><td><code>hologram.manage</code></td><td><code>textures/menu/hologram</code></td><td><code>modules/extended/float.js</code></td></tr>
            <tr><td><code>12</code></td><td><strong>Ranks &amp; Skills</strong></td><td><code>rank.admin</code></td><td><code>textures/menu/ranks</code></td><td><code>modules/extended/ranks.js</code></td></tr>
            <tr><td><code>13</code></td><td><strong>Display &amp; Identity</strong> / Tampilan &amp; Identitas</td><td><code>rank.admin</code></td><td><code>textures/menu/display</code></td><td><code>modules/extended/display.js</code></td></tr>
            <tr><td><code>14</code></td><td><strong>Sidebar</strong> / Batang sisi</td><td><code>scoreboard.manage</code></td><td><code>textures/menu/sidebar</code></td><td><code>modules/extended/sidebar.js</code></td></tr>
            <tr><td><code>15</code></td><td><strong>Member Menu</strong> / Menu Anggota</td><td><code>admin.menu.member</code></td><td><code>textures/menu/member</code></td><td><code>modules/member/member.js</code></td></tr>
            <tr><td><code>24</code></td><td><strong>NPC System</strong> / NPC Sistem</td><td><code>npc.tools</code></td><td><code>textures/menu/npc</code></td><td><code>modules/npc/npcSystem.js</code></td></tr>
            <tr><td><code>26</code></td><td><strong>Shop Admin</strong> / Toko Admin</td><td><code>shop.manage</code></td><td><code>textures/menu/market</code></td><td><code>modules/shop/shop.js</code></td></tr>
            <tr><td><code>28</code></td><td><strong>Inventory Viewer</strong> / Inventory Penilik</td><td><code>admin.invsee</code></td><td><code>textures/menu/chest</code></td><td><code>modules/system/chest.js</code></td></tr>
            <tr><td><code>30</code></td><td><strong>Reset Member Books</strong> / Reset Buku Anggota</td><td><code>admin.resetmember</code></td><td><code>textures/menu/resetbook</code></td><td><code>modules/system/book.js</code></td></tr>
            <tr><td><code>37</code></td><td><strong>Settings</strong> / Pengaturan</td><td><code>admin.settings.manage</code></td><td><code>textures/menu/settings</code></td><td><code>modules/settings.js</code></td></tr>
            <tr><td><code>99</code></td><td><strong>Set Spawn</strong> (modul dalam proses)</td><td><code>setspawn.use</code></td><td><code>textures/menu/spawn</code></td><td><code>modules/config/setSpawn(proses).js</code></td></tr>
            <tr><td><code>99</code></td><td><strong>Shop Admin (varian Exclusive)</strong></td><td><code>shop.manage</code></td><td><code>textures/menu/shop</code></td><td><code>modules/shop/shop - exclusive.js</code></td></tr>
          </tbody>
        </table></div>
        <div class="callout warn">
          <strong>Modul helper (tanpa tombol langsung):</strong> <code>modules/admin/bans.js</code> (helper database ban: <code>getBansDB</code>, <code>setBan</code>, <code>removeBan</code>), <code>modules/config/graveKeepInventory.js</code>, <code>modules/config/mobSpawnRules.js</code>, <code>modules/config/protectionAreas.js</code>, <code>modules/extended/minimapStorage.js</code>, <code>modules/extended/minimapTargets.js</code>, <code>modules/shop/shopData.js</code>, <code>modules/shop/textureResolver.js</code>, dan <code>modules/shop/customForm.js</code>.
        </div>
      `
    },
    {
      id: "member-menu",
      catEn: "In-Game Menus",
      catId: "Menu In-Game",
      titleEn: "Member Suite Menu (as:member)",
      titleId: "Menu Member Suite (as:member)",
      leadEn: "Every player-facing feature registered via registerMemberAction() and routed through member_form.json.",
      leadId: "Seluruh fitur pemain yang didaftarkan melalui registerMemberAction() dan diarahkan lewat member_form.json.",
      contentEn: `
        <p>Players can open this menu using the <code>as:member</code> item or the <code>/as:member</code> command. Member UI buttons use the <code>§m§e§m§b§e§r</code> prefix for custom Resource Pack routing in <code>ui/member_form.json</code>.</p>
        <div class="table-wrap"><table>
          <thead><tr><th>Priority</th><th>UI Label (EN / ID)</th><th>Icon Path</th><th>Source File</th></tr></thead>
          <tbody>
            <tr><td><code>0</code></td><td><strong>Warp</strong> / Warp</td><td><code>textures/member/teleport</code></td><td><code>modules/member/warp.js</code></td></tr>
            <tr><td><code>1</code></td><td><strong>Auction House</strong> / Rumah Lelang</td><td><code>textures/member/auction</code></td><td><code>modules/member/auction.js</code></td></tr>
            <tr><td><code>1</code></td><td><strong>Home</strong> / Rumah</td><td><code>textures/member/home</code></td><td><code>modules/member/home.js</code></td></tr>
            <tr><td><code>2</code></td><td><strong>TPA</strong> / TPA</td><td><code>textures/member/tpa</code></td><td><code>modules/member/tpa.js</code></td></tr>
            <tr><td><code>3</code></td><td><strong>Economy</strong> / Ekonomi</td><td><code>textures/member/money</code></td><td><code>modules/member/money.js</code></td></tr>
            <tr><td><code>4</code></td><td><strong>Clan</strong> / Klan</td><td><code>textures/member/clan</code></td><td><code>modules/member/clan.js</code></td></tr>
            <tr><td><code>5</code></td><td><strong>Land Claim</strong> (<code>land.js</code>)</td><td><code>textures/member/land</code></td><td><code>modules/member/land.js</code></td></tr>
            <tr><td><code>6</code></td><td><strong>Reports</strong> / Laporan</td><td><code>textures/member/report</code></td><td><code>modules/member/report.js</code></td></tr>
            <tr><td><code>10</code></td><td><strong>Language</strong> / Bahasa</td><td><code>textures/flag/language</code></td><td><code>scripts/lang/language.js</code></td></tr>
            <tr><td><code>99</code></td><td><strong>Server Settings</strong> / Pengaturan Server</td><td><code>textures/member/config</code></td><td><code>modules/member/config.js</code></td></tr>
            <tr><td>—</td><td><strong>Minimap</strong> / Minimap</td><td><code>textures/button/minimap</code></td><td><code>modules/extended/minimap.js</code></td></tr>
            <tr><td>—</td><td><strong>Toggle Sidebar</strong> / Jungkitkan Batang Sisi</td><td><code>textures/menu/sidebar</code></td><td><code>modules/extended/sidebar.js</code></td></tr>
            <tr><td>—</td><td><strong>Server Shop</strong> / Toko Server</td><td><code>textures/menu/market</code></td><td><code>modules/shop/shop.js</code></td></tr>
            <tr><td>—</td><td><strong>Server Shop (Exclusive variant)</strong></td><td><code>textures/menu/shop</code></td><td><code>modules/shop/shop - exclusive.js</code></td></tr>
          </tbody>
        </table></div>
      `,
      contentId: `
        <p>Pemain dapat membuka menu ini menggunakan item <code>as:member</code> atau perintah <code>/as:member</code>. Tombol UI Member memakai awalan <code>§m§e§m§b§e§r</code> agar diarahkan ke layout kustom <code>ui/member_form.json</code>.</p>
        <div class="table-wrap"><table>
          <thead><tr><th>Priority</th><th>Label UI (EN / ID)</th><th>Path Ikon</th><th>File Sumber</th></tr></thead>
          <tbody>
            <tr><td><code>0</code></td><td><strong>Warp</strong> / Warp</td><td><code>textures/member/teleport</code></td><td><code>modules/member/warp.js</code></td></tr>
            <tr><td><code>1</code></td><td><strong>Auction House</strong> / Rumah Lelang</td><td><code>textures/member/auction</code></td><td><code>modules/member/auction.js</code></td></tr>
            <tr><td><code>1</code></td><td><strong>Home</strong> / Rumah</td><td><code>textures/member/home</code></td><td><code>modules/member/home.js</code></td></tr>
            <tr><td><code>2</code></td><td><strong>TPA</strong> / TPA</td><td><code>textures/member/tpa</code></td><td><code>modules/member/tpa.js</code></td></tr>
            <tr><td><code>3</code></td><td><strong>Economy</strong> / Ekonomi</td><td><code>textures/member/money</code></td><td><code>modules/member/money.js</code></td></tr>
            <tr><td><code>4</code></td><td><strong>Clan</strong> / Klan</td><td><code>textures/member/clan</code></td><td><code>modules/member/clan.js</code></td></tr>
            <tr><td><code>5</code></td><td><strong>Land Claim</strong> (<code>land.js</code>)</td><td><code>textures/member/land</code></td><td><code>modules/member/land.js</code></td></tr>
            <tr><td><code>6</code></td><td><strong>Reports</strong> / Laporan</td><td><code>textures/member/report</code></td><td><code>modules/member/report.js</code></td></tr>
            <tr><td><code>10</code></td><td><strong>Language</strong> / Bahasa</td><td><code>textures/flag/language</code></td><td><code>scripts/lang/language.js</code></td></tr>
            <tr><td><code>99</code></td><td><strong>Server Settings</strong> / Pengaturan Server</td><td><code>textures/member/config</code></td><td><code>modules/member/config.js</code></td></tr>
            <tr><td>—</td><td><strong>Minimap</strong> / Minimap</td><td><code>textures/button/minimap</code></td><td><code>modules/extended/minimap.js</code></td></tr>
            <tr><td>—</td><td><strong>Toggle Sidebar</strong> / Jungkitkan Batang Sisi</td><td><code>textures/menu/sidebar</code></td><td><code>modules/extended/sidebar.js</code></td></tr>
            <tr><td>—</td><td><strong>Server Shop</strong> / Toko Server</td><td><code>textures/menu/market</code></td><td><code>modules/shop/shop.js</code></td></tr>
            <tr><td>—</td><td><strong>Server Shop (varian Exclusive)</strong></td><td><code>textures/menu/shop</code></td><td><code>modules/shop/shop - exclusive.js</code></td></tr>
          </tbody>
        </table></div>
      `
    },
    {
      id: "settings-plugins",
      catEn: "In-Game Menus",
      catId: "Menu In-Game",
      titleEn: "Settings & Plugin Modules",
      titleId: "Pengaturan & Modul Plugin",
      leadEn: "Entries registered inside Settings via registerSettingsAction() and standalone plugin modules.",
      leadId: "Seluruh entri di dalam menu Pengaturan melalui registerSettingsAction() serta modul plugin terpisah.",
      contentEn: `
        <p>The Settings hub (<code>modules/settings.js</code>, priority <code>37</code>, permission <code>admin.settings.manage</code>) aggregates configuration callbacks from the following modules:</p>
        <div class="table-wrap"><table>
          <thead><tr><th>Priority</th><th>Module</th><th>Icon Path</th><th>Source File</th></tr></thead>
          <tbody>
            <tr><td><code>0</code></td><td>Warp Settings</td><td><code>textures/member/teleport</code></td><td><code>modules/member/warp.js</code></td></tr>
            <tr><td><code>0</code></td><td>Random Teleport (RTP) Settings</td><td><code>textures/button/pos</code></td><td><code>modules/system/rtp.js</code></td></tr>
            <tr><td><code>1</code></td><td>Auction House Settings</td><td><code>textures/member/auction</code></td><td><code>modules/member/auction.js</code></td></tr>
            <tr><td><code>1</code></td><td>Home Settings</td><td><code>textures/member/home</code></td><td><code>modules/member/home.js</code></td></tr>
            <tr><td><code>3</code></td><td>Economy Settings</td><td><code>textures/member/money</code></td><td><code>modules/member/money.js</code></td></tr>
            <tr><td><code>4</code></td><td>Clan Settings</td><td><code>textures/member/clan</code></td><td><code>modules/member/clan.js</code></td></tr>
            <tr><td><code>5</code></td><td>Land Claim Settings</td><td><code>textures/member/land</code></td><td><code>modules/member/land.js</code></td></tr>
            <tr><td><code>6</code></td><td>Reports Settings</td><td><code>textures/member/report</code></td><td><code>modules/member/report.js</code></td></tr>
            <tr><td><code>10</code></td><td>Default Server Language</td><td><code>textures/flag/language</code></td><td><code>scripts/lang/language.js</code></td></tr>
            <tr><td>—</td><td>Gravestones Plugin (<code>as:keygrave</code>, block <code>grave.json</code>)</td><td><code>textures/plugin/gravestones</code></td><td><code>modules/plugin/gravestones.js</code></td></tr>
            <tr><td>—</td><td>Health Bar Plugin</td><td><code>textures/plugin/healthbar</code></td><td><code>modules/plugin/healthbar.js</code></td></tr>
            <tr><td>—</td><td>Login System Plugin (<code>getLoginData</code>)</td><td><code>textures/plugin/in</code></td><td><code>modules/plugin/login.js</code></td></tr>
            <tr><td>—</td><td>Lore Editor (<code>showLoreUI</code>)</td><td><code>textures/items/book_normal</code></td><td><code>modules/system/lore.js</code></td></tr>
          </tbody>
        </table></div>
      `,
      contentId: `
        <p>Pusat Pengaturan (<code>modules/settings.js</code>, priority <code>37</code>, permission <code>admin.settings.manage</code>) mengumpulkan konfigurasi dari modul berikut:</p>
        <div class="table-wrap"><table>
          <thead><tr><th>Priority</th><th>Modul</th><th>Path Ikon</th><th>File Sumber</th></tr></thead>
          <tbody>
            <tr><td><code>0</code></td><td>Pengaturan Warp</td><td><code>textures/member/teleport</code></td><td><code>modules/member/warp.js</code></td></tr>
            <tr><td><code>0</code></td><td>Pengaturan Random Teleport (RTP)</td><td><code>textures/button/pos</code></td><td><code>modules/system/rtp.js</code></td></tr>
            <tr><td><code>1</code></td><td>Pengaturan Rumah Lelang (Auction House)</td><td><code>textures/member/auction</code></td><td><code>modules/member/auction.js</code></td></tr>
            <tr><td><code>1</code></td><td>Pengaturan Home</td><td><code>textures/member/home</code></td><td><code>modules/member/home.js</code></td></tr>
            <tr><td><code>3</code></td><td>Pengaturan Ekonomi</td><td><code>textures/member/money</code></td><td><code>modules/member/money.js</code></td></tr>
            <tr><td><code>4</code></td><td>Pengaturan Klan</td><td><code>textures/member/clan</code></td><td><code>modules/member/clan.js</code></td></tr>
            <tr><td><code>5</code></td><td>Pengaturan Land Claim</td><td><code>textures/member/land</code></td><td><code>modules/member/land.js</code></td></tr>
            <tr><td><code>6</code></td><td>Pengaturan Laporan (Reports)</td><td><code>textures/member/report</code></td><td><code>modules/member/report.js</code></td></tr>
            <tr><td><code>10</code></td><td>Bahasa Default Server</td><td><code>textures/flag/language</code></td><td><code>scripts/lang/language.js</code></td></tr>
            <tr><td>—</td><td>Plugin Gravestones (<code>as:keygrave</code>, blok <code>grave.json</code>)</td><td><code>textures/plugin/gravestones</code></td><td><code>modules/plugin/gravestones.js</code></td></tr>
            <tr><td>—</td><td>Plugin Health Bar</td><td><code>textures/plugin/healthbar</code></td><td><code>modules/plugin/healthbar.js</code></td></tr>
            <tr><td>—</td><td>Plugin Sistem Login (<code>getLoginData</code>)</td><td><code>textures/plugin/in</code></td><td><code>modules/plugin/login.js</code></td></tr>
            <tr><td>—</td><td>Penyunting Lore (<code>showLoreUI</code>)</td><td><code>textures/items/book_normal</code></td><td><code>modules/system/lore.js</code></td></tr>
          </tbody>
        </table></div>
      `
    },
    {
      id: "npc-system",
      catEn: "Systems & Modules",
      catId: "Sistem & Modul",
      titleEn: "NPC System (16 Registered Types)",
      titleId: "Sistem NPC (16 Tipe Terdaftar)",
      leadEn: "Managed via Admin Menu → NPC System (npc.tools) and the as:npceditor item. All NPCs carry the one_click_npc tag.",
      leadId: "Dikelola lewat Menu Admin → NPC Sistem (npc.tools) dan item as:npceditor. Semua NPC memakai tag one_click_npc.",
      contentEn: `
        <p>The NPC registry (<code>modules/npc/npcRegistry.js</code>) protects entities matching <code>typeId === "minecraft:npc"</code>, tag <code>one_click_npc</code>, or type family <code>npc</code> from mob cleanup (alongside <code>app:hologram</code>).</p>
        <div class="table-wrap"><table>
          <thead><tr><th>#</th><th>Module ID (<code>typeId</code>)</th><th>Source File</th></tr></thead>
          <tbody>
            <tr><td>1</td><td><code>global_bank_npc</code></td><td><code>modules/npc/bankNpc.js</code></td></tr>
            <tr><td>2</td><td><code>global_clan_npc</code></td><td><code>modules/npc/clanNpc.js</code></td></tr>
            <tr><td>3</td><td><code>command</code></td><td><code>modules/npc/commandNpc.js</code></td></tr>
            <tr><td>4</td><td><code>cosmetic_npc</code></td><td><code>modules/npc/cosmeticNpc.js</code> (+ <code>cosmeticDatabase.js</code>)</td></tr>
            <tr><td>5</td><td><code>daily_reward_npc</code></td><td><code>modules/npc/dailyNpc.js</code></td></tr>
            <tr><td>6</td><td><code>namecard_npc</code></td><td><code>modules/npc/nameCardNpc.js</code></td></tr>
            <tr><td>7</td><td><code>quest_npc</code></td><td><code>modules/npc/questNpc.js</code> (+ <code>questDatabase.js</code>)</td></tr>
            <tr><td>8</td><td><code>global_rank_npc</code></td><td><code>modules/npc/rankNpc.js</code></td></tr>
            <tr><td>9</td><td><code>redeem_npc</code></td><td><code>modules/npc/redeemNpc.js</code></td></tr>
            <tr><td>10</td><td><code>global_report_npc</code></td><td><code>modules/npc/reportNpc.js</code></td></tr>
            <tr><td>11</td><td><code>rules_npc</code></td><td><code>modules/npc/rulesNpc.js</code></td></tr>
            <tr><td>12</td><td><code>global_shop_npc</code></td><td><code>modules/npc/shopNpc.js</code></td></tr>
            <tr><td>13</td><td><code>starter_kit</code></td><td><code>modules/npc/starterKit.js</code></td></tr>
            <tr><td>14</td><td><code>transfer_server_npc</code></td><td><code>modules/npc/transferNpc.js</code></td></tr>
            <tr><td>15</td><td><code>global_warp_npc</code></td><td><code>modules/npc/warpNpc.js</code></td></tr>
            <tr><td>16</td><td><code>worldborder_npc</code></td><td><code>modules/npc/worldBorderNpc.js</code></td></tr>
          </tbody>
        </table></div>
        <p>Supporting files in <code>scripts/modules/npc/</code>: <code>npcSystem.js</code> (core interaction &amp; admin UI), <code>npcRegistry.js</code> (registration &amp; cleanup protection), <code>npcDirection.js</code> (facing helpers), and <code>atelier_hat/lights.js</code> + <code>atelier_hat/luminous.js</code> (hat lighting helpers).</p>
      `,
      contentId: `
        <p>Registry NPC (<code>modules/npc/npcRegistry.js</code>) melindungi entitas dengan <code>typeId === "minecraft:npc"</code>, tag <code>one_click_npc</code>, atau type family <code>npc</code> dari pembersihan mob (bersama <code>app:hologram</code>).</p>
        <div class="table-wrap"><table>
          <thead><tr><th>#</th><th>Module ID (<code>typeId</code>)</th><th>File Sumber</th></tr></thead>
          <tbody>
            <tr><td>1</td><td><code>global_bank_npc</code></td><td><code>modules/npc/bankNpc.js</code></td></tr>
            <tr><td>2</td><td><code>global_clan_npc</code></td><td><code>modules/npc/clanNpc.js</code></td></tr>
            <tr><td>3</td><td><code>command</code></td><td><code>modules/npc/commandNpc.js</code></td></tr>
            <tr><td>4</td><td><code>cosmetic_npc</code></td><td><code>modules/npc/cosmeticNpc.js</code> (+ <code>cosmeticDatabase.js</code>)</td></tr>
            <tr><td>5</td><td><code>daily_reward_npc</code></td><td><code>modules/npc/dailyNpc.js</code></td></tr>
            <tr><td>6</td><td><code>namecard_npc</code></td><td><code>modules/npc/nameCardNpc.js</code></td></tr>
            <tr><td>7</td><td><code>quest_npc</code></td><td><code>modules/npc/questNpc.js</code> (+ <code>questDatabase.js</code>)</td></tr>
            <tr><td>8</td><td><code>global_rank_npc</code></td><td><code>modules/npc/rankNpc.js</code></td></tr>
            <tr><td>9</td><td><code>redeem_npc</code></td><td><code>modules/npc/redeemNpc.js</code></td></tr>
            <tr><td>10</td><td><code>global_report_npc</code></td><td><code>modules/npc/reportNpc.js</code></td></tr>
            <tr><td>11</td><td><code>rules_npc</code></td><td><code>modules/npc/rulesNpc.js</code></td></tr>
            <tr><td>12</td><td><code>global_shop_npc</code></td><td><code>modules/npc/shopNpc.js</code></td></tr>
            <tr><td>13</td><td><code>starter_kit</code></td><td><code>modules/npc/starterKit.js</code></td></tr>
            <tr><td>14</td><td><code>transfer_server_npc</code></td><td><code>modules/npc/transferNpc.js</code></td></tr>
            <tr><td>15</td><td><code>global_warp_npc</code></td><td><code>modules/npc/warpNpc.js</code></td></tr>
            <tr><td>16</td><td><code>worldborder_npc</code></td><td><code>modules/npc/worldBorderNpc.js</code></td></tr>
          </tbody>
        </table></div>
        <p>File pendukung di <code>scripts/modules/npc/</code>: <code>npcSystem.js</code> (interaksi inti &amp; UI admin), <code>npcRegistry.js</code> (pendaftaran &amp; proteksi cleanup), <code>npcDirection.js</code> (helper arah hadap), serta <code>atelier_hat/lights.js</code> + <code>atelier_hat/luminous.js</code> (helper pencahayaan topi).</p>
      `
    },
    {
      id: "commands",
      catEn: "Reference",
      catId: "Referensi",
      titleEn: "Slash Commands (/as:*)",
      titleId: "Perintah Slash (/as:*)",
      leadEn: "All 17 custom commands registered via registerCommand() in AdminSuiteBP Pro.",
      leadId: "Seluruh 17 perintah kustom yang terdaftar lewat registerCommand() di AdminSuiteBP Pro.",
      contentEn: `
        <div class="table-wrap"><table>
          <thead><tr><th>Command</th><th>Permission Level</th><th>Description (from source)</th><th>Source File</th></tr></thead>
          <tbody>
            <tr><td><code>/as:spyoff</code></td><td><code>0</code></td><td>Disable spy mode</td><td><code>modules/admin/spy.js</code></td></tr>
            <tr><td><code>/as:rank</code></td><td><code>Any</code></td><td>List all available ranks</td><td><code>modules/extended/ranks.js</code></td></tr>
            <tr><td><code>/as:myrank</code></td><td><code>Any</code></td><td>Check your current rank and skills</td><td><code>modules/extended/ranks.js</code></td></tr>
            <tr><td><code>/as:member</code></td><td><code>Any</code></td><td>Open Member Suite menu</td><td><code>modules/member/member.js</code></td></tr>
            <tr><td><code>/as:myquest</code></td><td><code>Any</code></td><td>View your current active quests</td><td><code>modules/npc/questNpc.js</code></td></tr>
            <tr><td><code>/as:chat</code></td><td><code>Any</code></td><td>Shows chat help</td><td><code>modules/system/chat.js</code></td></tr>
            <tr><td><code>/as:resetprefix</code></td><td><code>Any</code></td><td>Resets chat prefix to default</td><td><code>modules/system/chat.js</code></td></tr>
            <tr><td><code>/as:lore</code></td><td><code>Any</code></td><td>Open Lore editor</td><td><code>modules/system/chat.js</code></td></tr>
            <tr><td><code>/as:chest</code></td><td><code>Any</code></td><td>Open a player's inventory viewer</td><td><code>modules/system/chest.js</code></td></tr>
            <tr><td><code>/as:combat</code></td><td><code>Any</code></td><td>Opens the Duel Menu to challenge players</td><td><code>modules/system/combat.js</code></td></tr>
            <tr><td><code>/as:suren</code></td><td><code>Any</code></td><td>Surrender from the current duel</td><td><code>modules/system/combat.js</code></td></tr>
            <tr><td><code>/as:dueloff</code></td><td><code>Any</code></td><td>Disable receiving duel requests</td><td><code>modules/system/combat.js</code></td></tr>
            <tr><td><code>/as:duelon</code></td><td><code>Any</code></td><td>Enable receiving duel requests</td><td><code>modules/system/combat.js</code></td></tr>
            <tr><td><code>/as:rtp</code></td><td><code>Any</code></td><td>Random Teleport command</td><td><code>modules/system/rtp.js</code></td></tr>
            <tr><td><code>/as:rtpa</code></td><td><code>Any</code></td><td>Set RTP to Admin only</td><td><code>modules/system/rtp.js</code></td></tr>
            <tr><td><code>/as:rtpp</code></td><td><code>Any</code></td><td>Set RTP to Public</td><td><code>modules/system/rtp.js</code></td></tr>
            <tr><td><code>/as:rtpoff</code></td><td><code>Any</code></td><td>Turn off RTP</td><td><code>modules/system/rtp.js</code></td></tr>
          </tbody>
        </table></div>
      `,
      contentId: `
        <div class="table-wrap"><table>
          <thead><tr><th>Perintah</th><th>Level Izin</th><th>Deskripsi (dari kode sumber)</th><th>File Sumber</th></tr></thead>
          <tbody>
            <tr><td><code>/as:spyoff</code></td><td><code>0</code></td><td>Disable spy mode</td><td><code>modules/admin/spy.js</code></td></tr>
            <tr><td><code>/as:rank</code></td><td><code>Any</code></td><td>List all available ranks</td><td><code>modules/extended/ranks.js</code></td></tr>
            <tr><td><code>/as:myrank</code></td><td><code>Any</code></td><td>Check your current rank and skills</td><td><code>modules/extended/ranks.js</code></td></tr>
            <tr><td><code>/as:member</code></td><td><code>Any</code></td><td>Membuka menu Member Suite</td><td><code>modules/member/member.js</code></td></tr>
            <tr><td><code>/as:myquest</code></td><td><code>Any</code></td><td>View your current active quests</td><td><code>modules/npc/questNpc.js</code></td></tr>
            <tr><td><code>/as:chat</code></td><td><code>Any</code></td><td>Shows chat help</td><td><code>modules/system/chat.js</code></td></tr>
            <tr><td><code>/as:resetprefix</code></td><td><code>Any</code></td><td>Resets chat prefix to default</td><td><code>modules/system/chat.js</code></td></tr>
            <tr><td><code>/as:lore</code></td><td><code>Any</code></td><td>Open Lore editor</td><td><code>modules/system/chat.js</code></td></tr>
            <tr><td><code>/as:chest</code></td><td><code>Any</code></td><td>Membuka Inventory Viewer pemain</td><td><code>modules/system/chest.js</code></td></tr>
            <tr><td><code>/as:combat</code></td><td><code>Any</code></td><td>Opens the Duel Menu to challenge players</td><td><code>modules/system/combat.js</code></td></tr>
            <tr><td><code>/as:suren</code></td><td><code>Any</code></td><td>Surrender from the current duel</td><td><code>modules/system/combat.js</code></td></tr>
            <tr><td><code>/as:dueloff</code></td><td><code>Any</code></td><td>Disable receiving duel requests</td><td><code>modules/system/combat.js</code></td></tr>
            <tr><td><code>/as:duelon</code></td><td><code>Any</code></td><td>Enable receiving duel requests</td><td><code>modules/system/combat.js</code></td></tr>
            <tr><td><code>/as:rtp</code></td><td><code>Any</code></td><td>Random Teleport command</td><td><code>modules/system/rtp.js</code></td></tr>
            <tr><td><code>/as:rtpa</code></td><td><code>Any</code></td><td>Set RTP to Admin only</td><td><code>modules/system/rtp.js</code></td></tr>
            <tr><td><code>/as:rtpp</code></td><td><code>Any</code></td><td>Set RTP to Public</td><td><code>modules/system/rtp.js</code></td></tr>
            <tr><td><code>/as:rtpoff</code></td><td><code>Any</code></td><td>Turn off RTP</td><td><code>modules/system/rtp.js</code></td></tr>
          </tbody>
        </table></div>
      `
    },
    {
      id: "permissions",
      catEn: "Reference",
      catId: "Referensi",
      titleEn: "Permission Nodes",
      titleId: "Daftar Permission Node",
      leadEn: "Complete list of permission strings used across AdminSuiteBP Pro roles and Access Control.",
      leadId: "Daftar lengkap string permission yang dipakai di role dan Akses & Izin AdminSuiteBP Pro.",
      contentEn: `
        <div class="table-wrap"><table>
          <thead><tr><th>Permission Node</th><th>Controlled Module / Feature</th><th>File</th></tr></thead>
          <tbody>
            <tr><td><code>permissions.manage</code></td><td>Access Control (roles &amp; assignments)</td><td><code>modules/admin/access.js</code></td></tr>
            <tr><td><code>admin.broadcast</code></td><td>Broadcast messages</td><td><code>modules/admin/broadcast.js</code></td></tr>
            <tr><td><code>killmanager.use</code></td><td>Entity Control / Kill Manager</td><td><code>modules/admin/killManager.js</code></td></tr>
            <tr><td><code>admin.players.manage</code></td><td>Player management</td><td><code>modules/admin/player.js</code></td></tr>
            <tr><td><code>module.logs</code></td><td>Server Logs</td><td><code>modules/admin/serverLogs.js</code></td></tr>
            <tr><td><code>spy.use</code></td><td>Spy Control</td><td><code>modules/admin/spy.js</code></td></tr>
            <tr><td><code>items.use</code></td><td>Special Items</td><td><code>modules/config/items.js</code></td></tr>
            <tr><td><code>lobby.protect.use</code></td><td>Lobby Protection</td><td><code>modules/config/lobbyProtect.js</code></td></tr>
            <tr><td><code>regions.manage</code></td><td>Region Manager</td><td><code>modules/config/regions.js</code></td></tr>
            <tr><td><code>setspawn.use</code></td><td>Set Spawn</td><td><code>modules/config/setSpawn(proses).js</code></td></tr>
            <tr><td><code>admin.world.manage</code></td><td>World Manager</td><td><code>modules/config/world.js</code></td></tr>
            <tr><td><code>worldborder.use</code></td><td>WorldBorder</td><td><code>modules/config/worldBorder.js</code></td></tr>
            <tr><td><code>clearlag.manage</code></td><td>ClearLag</td><td><code>modules/extended/clearLag.js</code></td></tr>
            <tr><td><code>hologram.manage</code></td><td>Holograms &amp; Leaderboards</td><td><code>modules/extended/float.js</code></td></tr>
            <tr><td><code>rank.admin</code></td><td>Ranks &amp; Skills, Display &amp; Identity</td><td><code>modules/extended/ranks.js</code>, <code>display.js</code></td></tr>
            <tr><td><code>scoreboard.manage</code></td><td>Sidebar</td><td><code>modules/extended/sidebar.js</code></td></tr>
            <tr><td><code>admin.menu.member</code></td><td>Open Member Menu from Admin Menu</td><td><code>modules/member/member.js</code></td></tr>
            <tr><td><code>npc.tools</code></td><td>NPC System</td><td><code>modules/npc/npcSystem.js</code></td></tr>
            <tr><td><code>shop.manage</code></td><td>Shop Admin</td><td><code>modules/shop/shop.js</code></td></tr>
            <tr><td><code>admin.invsee</code></td><td>Inventory Viewer</td><td><code>modules/system/chest.js</code></td></tr>
            <tr><td><code>admin.resetmember</code></td><td>Reset Member Books</td><td><code>modules/system/book.js</code></td></tr>
            <tr><td><code>admin.settings.manage</code></td><td>Settings hub</td><td><code>modules/settings.js</code></td></tr>
            <tr><td><code>commands.public</code></td><td>Always granted to all players</td><td><code>scripts/permissions.js</code></td></tr>
          </tbody>
        </table></div>
      `,
      contentId: `
        <div class="table-wrap"><table>
          <thead><tr><th>Permission Node</th><th>Modul / Fitur Terkait</th><th>File</th></tr></thead>
          <tbody>
            <tr><td><code>permissions.manage</code></td><td>Akses &amp; Izin (role &amp; penugasan)</td><td><code>modules/admin/access.js</code></td></tr>
            <tr><td><code>admin.broadcast</code></td><td>Siaran / Broadcast</td><td><code>modules/admin/broadcast.js</code></td></tr>
            <tr><td><code>killmanager.use</code></td><td>Kendali Entitas / Kill Manager</td><td><code>modules/admin/killManager.js</code></td></tr>
            <tr><td><code>admin.players.manage</code></td><td>Manajemen pemain</td><td><code>modules/admin/player.js</code></td></tr>
            <tr><td><code>module.logs</code></td><td>Log Server</td><td><code>modules/admin/serverLogs.js</code></td></tr>
            <tr><td><code>spy.use</code></td><td>Kendali Mata-mata (Spy)</td><td><code>modules/admin/spy.js</code></td></tr>
            <tr><td><code>items.use</code></td><td>Item Spesial</td><td><code>modules/config/items.js</code></td></tr>
            <tr><td><code>lobby.protect.use</code></td><td>Perlindungan Lobby</td><td><code>modules/config/lobbyProtect.js</code></td></tr>
            <tr><td><code>regions.manage</code></td><td>Manajer Region</td><td><code>modules/config/regions.js</code></td></tr>
            <tr><td><code>setspawn.use</code></td><td>Set Spawn</td><td><code>modules/config/setSpawn(proses).js</code></td></tr>
            <tr><td><code>admin.world.manage</code></td><td>Manajer Dunia</td><td><code>modules/config/world.js</code></td></tr>
            <tr><td><code>worldborder.use</code></td><td>Batas Dunia (WorldBorder)</td><td><code>modules/config/worldBorder.js</code></td></tr>
            <tr><td><code>clearlag.manage</code></td><td>ClearLag</td><td><code>modules/extended/clearLag.js</code></td></tr>
            <tr><td><code>hologram.manage</code></td><td>Holograms &amp; Leaderboards</td><td><code>modules/extended/float.js</code></td></tr>
            <tr><td><code>rank.admin</code></td><td>Ranks &amp; Skills, Tampilan &amp; Identitas</td><td><code>modules/extended/ranks.js</code>, <code>display.js</code></td></tr>
            <tr><td><code>scoreboard.manage</code></td><td>Sidebar</td><td><code>modules/extended/sidebar.js</code></td></tr>
            <tr><td><code>admin.menu.member</code></td><td>Akses Menu Member dari Menu Admin</td><td><code>modules/member/member.js</code></td></tr>
            <tr><td><code>npc.tools</code></td><td>NPC Sistem</td><td><code>modules/npc/npcSystem.js</code></td></tr>
            <tr><td><code>shop.manage</code></td><td>Toko Admin</td><td><code>modules/shop/shop.js</code></td></tr>
            <tr><td><code>admin.invsee</code></td><td>Inventory Viewer</td><td><code>modules/system/chest.js</code></td></tr>
            <tr><td><code>admin.resetmember</code></td><td>Reset Buku Anggota</td><td><code>modules/system/book.js</code></td></tr>
            <tr><td><code>admin.settings.manage</code></td><td>Pusat Pengaturan</td><td><code>modules/settings.js</code></td></tr>
            <tr><td><code>commands.public</code></td><td>Selalu diizinkan untuk semua pemain</td><td><code>scripts/permissions.js</code></td></tr>
          </tbody>
        </table></div>
      `
    },
    {
      id: "file-structure",
      catEn: "Reference",
      catId: "Referensi",
      titleEn: "Complete File & Asset Map",
      titleId: "Peta File & Aset Lengkap",
      leadEn: "Verified directory inventory of AdminSuiteBP Pro and AdminSuiteRP Pro.",
      leadId: "Inventaris direktori terverifikasi dari AdminSuiteBP Pro dan AdminSuiteRP Pro.",
      contentEn: `
        <h2 id="bp-tree">Behavior Pack (<code>AdminSuiteBP Pro/</code>)</h2>
        <pre><code>AdminSuiteBP Pro/
├── manifest.json              # v1.69.12, min_engine 1.21.0
├── pack_icon.png
├── blocks/                    # 1 block (grave.json)
├── cameras/presets/           # 1 preset (cctv.json)
├── entities/
│   ├── (root)                 # 14 core entities (hologram, grave, chestadmin, npcas, npcshop, etc.)
│   ├── cubecraft/             # 63 NPC/race entity definitions
│   └── hive/                  # 34 NPC/game entity definitions
├── functions/                 # 1 function (reload.mcfunction)
├── items/                     # 6 core/claim items + 100 cosmetic hat item JSONs
└── scripts/
    ├── .core.js               # Manifest script entry point
    ├── main.js                # License post-validation &amp; blacklist check
    ├── license_crypto.js      # Signature verification
    ├── license_public_key.js  # Public verification key
    ├── permissions.js         # Roles, permissions &amp; owner resolution
    ├── registry.js            # Admin, Member, Settings &amp; Command registries
    ├── validation.js
    ├── lang/                  # language.js + 9 locales (de_DE, en_US, es_ES, fr_FR, id_ID, pt_BR, ru_RU, th_TH, vi_VN)
    └── modules/
        ├── admin/             # access, bans, broadcast, killManager, player, serverLogs, spy (7 files)
        ├── config/            # graveKeepInventory, items, lobbyProtect, mobSpawnRules, protectionAreas, regions, setSpawn(proses), world, worldBorder (9 files)
        ├── extended/          # clearLag, display, float, minimap, minimapStorage, minimapTargets, ranks, sidebar (8 files)
        ├── member/            # auction, clan, config, home, land, member, money, report, tpa, warp (10 files)
        ├── npc/               # npcSystem, npcRegistry, npcDirection, 16 NPC modules, databases, atelier_hat/
        ├── plugin/            # gravestones, healthbar, login (3 files)
        ├── shop/              # customForm, shop, shop - exclusive, shopData, textureResolver (5 files)
        ├── system/            # book, chat, chest, combat, lore, rtp (6 files)
        └── settings.js        # Settings hub</code></pre>

        <h2 id="rp-tree">Resource Pack (<code>AdminSuiteRP Pro/</code>)</h2>
        <pre><code>AdminSuiteRP Pro/
├── manifest.json              # v1.69.12 (paired with BP UUID)
├── ui/                        # 14 JSON files (9 registered in _ui_defs.json)
├── texts/                     # 29 .lang localization files + languages.json
├── textures/
│   ├── hats/                  # 100 hat textures
│   ├── menu/                  # 27 Admin menu icons
│   ├── member/                # 9 Member menu icons
│   ├── plugin/                # 3 plugin icons
│   ├── flag/                  # 10 language flag icons
│   ├── ui/                    # Custom JSON UI textures &amp; 9-slice definitions
│   └── button/                # Action button icons
├── models/ &amp; attachables/     # Cosmetic hats, NPCs, holograms &amp; grave block
├── animations/ &amp; animation_controllers/
└── particles/                 # World border &amp; NPC hub particles</code></pre>
      `,
      contentId: `
        <h2 id="bp-tree">Behavior Pack (<code>AdminSuiteBP Pro/</code>)</h2>
        <pre><code>AdminSuiteBP Pro/
├── manifest.json              # v1.69.12, min_engine 1.21.0
├── pack_icon.png
├── blocks/                    # 1 blok (grave.json)
├── cameras/presets/           # 1 preset (cctv.json)
├── entities/
│   ├── (root)                 # 14 entitas inti (hologram, grave, chestadmin, npcas, npcshop, dll.)
│   ├── cubecraft/             # 63 definisi entitas NPC/race
│   └── hive/                  # 34 definisi entitas NPC/game
├── functions/                 # 1 function (reload.mcfunction)
├── items/                     # 6 item inti/klaim + 100 JSON item topi kosmetik
└── scripts/
    ├── .core.js               # Entry point script di manifest
    ├── main.js                # Validasi lisensi &amp; pengecekan blacklist
    ├── license_crypto.js      # Verifikasi tanda tangan lisensi
    ├── license_public_key.js  # Kunci publik verifikasi
    ├── permissions.js         # Role, permission &amp; resolusi owner
    ├── registry.js            # Registry Admin, Member, Settings &amp; Command
    ├── validation.js
    ├── lang/                  # language.js + 9 bahasa (de_DE, en_US, es_ES, fr_FR, id_ID, pt_BR, ru_RU, th_TH, vi_VN)
    └── modules/
        ├── admin/             # access, bans, broadcast, killManager, player, serverLogs, spy (7 file)
        ├── config/            # graveKeepInventory, items, lobbyProtect, mobSpawnRules, protectionAreas, regions, setSpawn(proses), world, worldBorder (9 file)
        ├── extended/          # clearLag, display, float, minimap, minimapStorage, minimapTargets, ranks, sidebar (8 file)
        ├── member/            # auction, clan, config, home, land, member, money, report, tpa, warp (10 file)
        ├── npc/               # npcSystem, npcRegistry, npcDirection, 16 modul NPC, database, atelier_hat/
        ├── plugin/            # gravestones, healthbar, login (3 file)
        ├── shop/              # customForm, shop, shop - exclusive, shopData, textureResolver (5 file)
        ├── system/            # book, chat, chest, combat, lore, rtp (6 file)
        └── settings.js        # Pusat Pengaturan</code></pre>

        <h2 id="rp-tree">Resource Pack (<code>AdminSuiteRP Pro/</code>)</h2>
        <pre><code>AdminSuiteRP Pro/
├── manifest.json              # v1.69.12 (terhubung ke UUID BP)
├── ui/                        # 14 file JSON (9 terdaftar di _ui_defs.json)
├── texts/                     # 29 file lokalisasi .lang + languages.json
├── textures/
│   ├── hats/                  # 100 tekstur topi
│   ├── menu/                  # 27 ikon menu Admin
│   ├── member/                # 9 ikon menu Member
│   ├── plugin/                # 3 ikon plugin
│   ├── flag/                  # 10 ikon bendera bahasa
│   ├── ui/                    # Tekstur JSON UI kustom &amp; 9-slice
│   └── button/                # Ikon tombol aksi
├── models/ &amp; attachables/     # Topi kosmetik, NPC, hologram &amp; blok grave
├── animations/ &amp; animation_controllers/
└── particles/                 # Partikel batas dunia &amp; NPC hub</code></pre>
      `
    }
  ]
});
