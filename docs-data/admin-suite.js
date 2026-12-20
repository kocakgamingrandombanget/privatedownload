window.HERA_DOCS_ADDONS = window.HERA_DOCS_ADDONS || [];
window.HERA_DOCS_ADDONS.push({
  id: "admin-suite",
  name: "Admin Suite Pro",
  version: "1.69.12",
  minEngine: "1.21.0",
  badge: "PRO",
  icon: "fa-solid fa-shield-halved",
  accent: "#8b5cf6",
  summaryEn: "Official user & admin guide for Admin Suite Pro — step-by-step workflows for every menu, feature, NPC system, economy tool, and command.",
  summaryId: "Panduan resmi pengguna & admin untuk Admin Suite Pro — alur kerja lengkap setiap menu, fitur, sistem NPC, ekonomi, dan perintah.",
  pages: [
    {
      id: "overview",
      catEn: "Getting Started",
      catId: "Memulai",
      titleEn: "Overview & Quick Start",
      titleId: "Ringkasan & Mulai Cepat",
      leadEn: "Everything you need to install Admin Suite Pro, open the menus, and start managing your Minecraft Bedrock server.",
      leadId: "Semua yang kamu butuhkan untuk memasang Admin Suite Pro, membuka menu, dan mulai mengelola server Minecraft Bedrock.",
      contentEn: `
        <div class="stat-grid">
          <div class="stat-card"><div class="stat-val">1.69.12</div><div class="stat-lbl">Current Version</div></div>
          <div class="stat-card"><div class="stat-val">16</div><div class="stat-lbl">Interactive NPC Types</div></div>
          <div class="stat-card"><div class="stat-val">17</div><div class="stat-lbl">Quick /as:* Commands</div></div>
          <div class="stat-card"><div class="stat-val">9</div><div class="stat-lbl">Menu Languages</div></div>
        </div>

        <h2 id="requirements">Requirements &amp; Setup</h2>
        <ol>
          <li>Install both the <strong>Admin Suite Pro Behavior Pack</strong> and <strong>Resource Pack</strong> on your world or server (Minecraft Bedrock <code>1.21.0+</code>).</li>
          <li>Enable <strong>Beta APIs</strong> in your world Experiments settings so all menus and interactive features run properly.</li>
          <li>Enter the world and assign yourself operator/admin access (via the <code>admin</code> tag or your server owner setup).</li>
        </ol>

        <h2 id="key-items">Essential Items</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>Item</th><th>Give Command</th><th>How It Is Used</th></tr></thead>
          <tbody>
            <tr><td><strong>Admin Suite</strong></td><td><code>/give @s as:admin</code></td><td>Opens the main Admin control panel containing moderation, world protection, NPC, shop, and settings menus.</td></tr>
            <tr><td><strong>Member Suite</strong></td><td><code>/give @s as:member</code></td><td>Opens the player menu for Home, Warp, TPA, Economy, Auction House, Clan, Land Claim, Shop, and Reports.</td></tr>
            <tr><td><strong>NPC Editor</strong></td><td><code>/give @s as:npceditor</code></td><td>Interact directly with any placed NPC to edit its appearance, interaction type, data, or position.</td></tr>
            <tr><td><strong>Key Grave</strong></td><td><code>/give @s as:keygrave</code></td><td>Special key used with the Gravestones feature to retrieve items safely.</td></tr>
            <tr><td><strong>Claim Block +100</strong></td><td><code>/give @s bp:quota_100</code></td><td>Adds <strong>+100 blocks</strong> to a player's Land Claim quota.</td></tr>
            <tr><td><strong>Claim Block +500</strong></td><td><code>/give @s bp:quota_500</code></td><td>Adds <strong>+500 blocks</strong> to a player's Land Claim quota.</td></tr>
          </tbody>
        </table></div>

        <div class="callout info">
          <strong>Tip for players:</strong> Players do not need to carry the Member Suite item — they can also open it anytime by running <code>/as:member</code>.
        </div>
      `,
      contentId: `
        <div class="stat-grid">
          <div class="stat-card"><div class="stat-val">1.69.12</div><div class="stat-lbl">Versi Saat Ini</div></div>
          <div class="stat-card"><div class="stat-val">16</div><div class="stat-lbl">Tipe NPC Interaktif</div></div>
          <div class="stat-card"><div class="stat-val">17</div><div class="stat-lbl">Perintah /as:*</div></div>
          <div class="stat-card"><div class="stat-val">9</div><div class="stat-lbl">Bahasa Menu</div></div>
        </div>

        <h2 id="requirements">Syarat &amp; Pemasangan</h2>
        <ol>
          <li>Pasang <strong>Behavior Pack</strong> dan <strong>Resource Pack Admin Suite Pro</strong> di world atau server kamu (Minecraft Bedrock <code>1.21.0+</code>).</li>
          <li>Aktifkan <strong>Beta APIs</strong> di pengaturan Eksperimen world agar seluruh menu dan fitur interaktif berjalan normal.</li>
          <li>Masuk ke dalam world lalu pastikan akun adminmu memiliki akses (melalui tag <code>admin</code> atau pengaturan owner server).</li>
        </ol>

        <h2 id="key-items">Item Penting</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>Item</th><th>Perintah Ambil</th><th>Kegunaan</th></tr></thead>
          <tbody>
            <tr><td><strong>Admin Suite</strong></td><td><code>/give @s as:admin</code></td><td>Membuka panel utama Admin berisi moderasi, proteksi dunia, NPC, toko, dan pengaturan server.</td></tr>
            <tr><td><strong>Member Suite</strong></td><td><code>/give @s as:member</code></td><td>Membuka menu pemain untuk Home, Warp, TPA, Ekonomi, Rumah Lelang, Klan, Klaim Lahan, Toko, dan Laporan.</td></tr>
            <tr><td><strong>NPC Editor</strong></td><td><code>/give @s as:npceditor</code></td><td>Berinteraksi langsung dengan NPC untuk mengedit tampilan, fungsi interaksi, data, atau posisinya.</td></tr>
            <tr><td><strong>Key Grave</strong></td><td><code>/give @s as:keygrave</code></td><td>Kunci khusus untuk fitur Gravestones saat mengambil kembali item pemain.</td></tr>
            <tr><td><strong>Claim Block +100</strong></td><td><code>/give @s bp:quota_100</code></td><td>Menambah kuota Klaim Lahan pemain sebanyak <strong>+100 blok</strong>.</td></tr>
            <tr><td><strong>Claim Block +500</strong></td><td><code>/give @s bp:quota_500</code></td><td>Menambah kuota Klaim Lahan pemain sebanyak <strong>+500 blok</strong>.</td></tr>
          </tbody>
        </table></div>

        <div class="callout info">
          <strong>Tips untuk pemain:</strong> Pemain tidak wajib membawa item Member Suite — menu juga bisa dibuka kapan saja dengan perintah <code>/as:member</code>.
        </div>
      `
    },
    {
      id: "access-control",
      catEn: "Admin Guide",
      catId: "Panduan Admin",
      titleEn: "Roles & Access Control",
      titleId: "Cara Set Role & Izin",
      leadEn: "Step-by-step guide to creating staff roles, granting menu permissions, and assigning roles to players.",
      leadId: "Panduan langkah demi langkah membuat role staff, mengatur izin menu, dan menetapkan role ke pemain.",
      contentEn: `
        <p>Open <strong>Admin Suite → Access Control</strong> to decide exactly which staff members can open each admin menu — for example giving Moderators access to <em>Player</em> and <em>Broadcast</em> without giving them <em>World Manager</em> or <em>Access Control</em>.</p>

        <h2 id="create-role">1. Create a New Role</h2>
        <ol>
          <li>Open <strong>Admin Suite</strong> and click <strong>Access Control</strong>.</li>
          <li>Select <strong>Create Role</strong>.</li>
          <li>Enter a role name (for example: <code>Moderator</code>, <code>Helper</code>, or <code>Builder</code>).</li>
          <li>Toggle on only the permissions that role should have (such as Player Management, Broadcast, Reports, or ClearLag).</li>
          <li>Save the role.</li>
        </ol>

        <h2 id="assign-role">2. Assign a Role to a Player</h2>
        <ol>
          <li>Inside <strong>Access Control</strong>, choose the option to manage player roles.</li>
          <li>Select the target player from the list.</li>
          <li>Choose the role you created and confirm.</li>
          <li>The player immediately gets access to the menus allowed by that role.</li>
        </ol>

        <h2 id="manage-roles">3. Common Staff Permissions</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>Menu / Feature</th><th>What It Allows Staff To Do</th></tr></thead>
          <tbody>
            <tr><td><strong>Access Control</strong></td><td>Create/edit roles and assign staff permissions.</td></tr>
            <tr><td><strong>Broadcast</strong></td><td>Send server-wide announcements.</td></tr>
            <tr><td><strong>Player</strong></td><td>Moderate online players (ban, mute, teleport, etc.).</td></tr>
            <tr><td><strong>Entity Control</strong></td><td>Clear or manage mobs/entities on the server.</td></tr>
            <tr><td><strong>Server Logs</strong></td><td>Review recorded server activity logs.</td></tr>
            <tr><td><strong>Spy Control</strong></td><td>Monitor players discreetly (exit anytime with <code>/as:spyoff</code>).</td></tr>
            <tr><td><strong>Inventory Viewer</strong></td><td>Inspect another player's inventory (also via <code>/as:chest</code>).</td></tr>
            <tr><td><strong>NPC System</strong></td><td>Create, edit, move, and remove interactive NPCs.</td></tr>
            <tr><td><strong>Lobby Protection / Region Manager</strong></td><td>Configure protected zones and build rules.</td></tr>
            <tr><td><strong>World Manager / WorldBorder</strong></td><td>Manage world rules, dimensions, and world boundaries.</td></tr>
            <tr><td><strong>Shop Admin</strong></td><td>Manage items and prices in the Server Shop.</td></tr>
            <tr><td><strong>Holograms / Ranks / Sidebar</strong></td><td>Customize floating text, leaderboards, ranks, and scoreboards.</td></tr>
          </tbody>
        </table></div>
      `,
      contentId: `
        <p>Buka <strong>Admin Suite → Akses &amp; Izin</strong> untuk mengatur secara spesifik menu mana saja yang boleh dibuka oleh setiap staff — misalnya memberi Moderator akses ke <em>Player</em> dan <em>Siaran</em> tanpa akses ke <em>Manajer Dunia</em> atau <em>Akses &amp; Izin</em>.</p>

        <h2 id="create-role">1. Cara Membuat Role Baru</h2>
        <ol>
          <li>Buka <strong>Admin Suite</strong> lalu pilih <strong>Akses &amp; Izin</strong>.</li>
          <li>Pilih <strong>Buat Role</strong>.</li>
          <li>Masukkan nama role (contoh: <code>Moderator</code>, <code>Helper</code>, atau <code>Builder</code>).</li>
          <li>Aktifkan izin menu yang boleh digunakan oleh role tersebut (misalnya Player, Siaran, Laporan, atau ClearLag).</li>
          <li>Simpan role.</li>
        </ol>

        <h2 id="assign-role">2. Cara Menetapkan Role ke Pemain</h2>
        <ol>
          <li>Di dalam menu <strong>Akses &amp; Izin</strong>, buka bagian pengelolaan role pemain.</li>
          <li>Pilih nama pemain yang ingin diberi role.</li>
          <li>Pilih role yang sudah dibuat lalu konfirmasi.</li>
          <li>Pemain langsung bisa mengakses seluruh menu yang diizinkan oleh role tersebut.</li>
        </ol>

        <h2 id="manage-roles">3. Daftar Izin Populer untuk Staff</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>Menu / Fitur</th><th>Hak Akses yang Diberikan</th></tr></thead>
          <tbody>
            <tr><td><strong>Akses &amp; Izin</strong></td><td>Membuat/mengedit role dan mengatur izin staff.</td></tr>
            <tr><td><strong>Siaran (Broadcast)</strong></td><td>Mengirim pengumuman ke seluruh pemain di server.</td></tr>
            <tr><td><strong>Player</strong></td><td>Moderasi pemain (kick, ban, mute, teleport, dan lainnya).</td></tr>
            <tr><td><strong>Kendali Entitas</strong></td><td>Mengelola atau membersihkan mob/entitas di server.</td></tr>
            <tr><td><strong>Log Server</strong></td><td>Melihat catatan aktivitas server.</td></tr>
            <tr><td><strong>Kendali Mata-mata (Spy)</strong></td><td>Memantau pemain secara diam-diam (keluar lewat <code>/as:spyoff</code>).</td></tr>
            <tr><td><strong>Inventory Viewer</strong></td><td>Memeriksa isi inventaris pemain lain (juga lewat <code>/as:chest</code>).</td></tr>
            <tr><td><strong>NPC Sistem</strong></td><td>Membuat, mengedit, memindahkan, dan menghapus NPC interaktif.</td></tr>
            <tr><td><strong>Perlindungan Lobby / Region</strong></td><td>Mengatur zona aman dan aturan bangun/hancur blok.</td></tr>
            <tr><td><strong>Manajer Dunia / Batas Dunia</strong></td><td>Mengatur aturan dunia, dimensi, dan batas area bermain.</td></tr>
            <tr><td><strong>Toko Admin</strong></td><td>Mengatur daftar barang dan harga di Toko Server.</td></tr>
            <tr><td><strong>Hologram / Rank / Sidebar</strong></td><td>Mengatur teks melayang, leaderboard, rank, dan papan skor.</td></tr>
          </tbody>
        </table></div>
      `
    },
    {
      id: "npc-guide",
      catEn: "Admin Guide",
      catId: "Panduan Admin",
      titleEn: "NPC System Guide",
      titleId: "Cara Membuat & Kelola NPC",
      leadEn: "Step-by-step workflow to spawn, customize, move, edit, and remove interactive server NPCs.",
      leadId: "Alur lengkap membuat, mengatur tampilan, memindahkan, mengedit, hingga menghapus NPC interaktif di server.",
      contentEn: `
        <h2 id="create-npc">1. Create a New NPC</h2>
        <ol>
          <li>Open <strong>Admin Suite → NPC System</strong>.</li>
          <li>Click <strong>Create NPC</strong>.</li>
          <li>Choose the <strong>NPC Interaction Type</strong> from the 16 available systems below.</li>
          <li>Choose the <strong>NPC Entity Model</strong> (including player skins &amp; custom characters).</li>
          <li>If using a player model, optionally pick a <strong>Player Skin Variant</strong> and toggle <strong>Player Animation</strong>.</li>
          <li>Enter the <strong>NPC Name</strong> (floating title above the NPC). Use <code>||</code> to create a new line — for example: <code>Harbor||Item Shop</code>.</li>
          <li>Confirm to spawn the NPC at your position.</li>
        </ol>

        <h2 id="manage-npc">2. Edit, Move, or Remove an NPC</h2>
        <p>You can manage any existing NPC in two ways:</p>
        <ul>
          <li>From <strong>Admin Suite → NPC System → Manage NPC</strong>, or</li>
          <li>By interacting directly with the NPC while holding the <strong>NPC Editor</strong> item (<code>/give @s as:npceditor</code>).</li>
        </ul>
        <p>Available actions for each NPC:</p>
        <ul>
          <li><strong>Teleport to NPC</strong> — Jump directly to where the NPC is placed.</li>
          <li><strong>Edit NPC Appearance</strong> — Change model, skin variant, animation, or display name.</li>
          <li><strong>Configure NPC Interaction</strong> — Switch the NPC's behavior or update its settings.</li>
          <li><strong>Reset NPC Interaction Data</strong> — Clear saved configuration data for that NPC.</li>
          <li><strong>Delete NPC</strong> — Permanently remove the NPC.</li>
        </ul>

        <div class="callout info">
          <strong>Safe from cleanup:</strong> All placed Admin Suite NPCs and holograms are automatically protected when you run ClearLag or mob cleanup tools.
        </div>

        <h2 id="npc-types">3. All 16 Interactive NPC Types</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>NPC Type</th><th>What It Opens / Does for Players</th></tr></thead>
          <tbody>
            <tr><td><strong>Bank</strong></td><td>Quick access to player banking and balance management.</td></tr>
            <tr><td><strong>Clan</strong></td><td>Opens the Clan menu to create, join, or manage clans.</td></tr>
            <tr><td><strong>Command</strong></td><td>Runs configured commands when a player interacts with the NPC.</td></tr>
            <tr><td><strong>Cosmetic</strong></td><td>Opens the Cosmetic Shop / wardrobe featuring 100 wearable hats.</td></tr>
            <tr><td><strong>Daily Reward</strong></td><td>Lets players claim daily login rewards.</td></tr>
            <tr><td><strong>Name Card</strong></td><td>Customizes player display identity / name card settings.</td></tr>
            <tr><td><strong>Quest</strong></td><td>Gives players quests to complete for rewards (check progress via <code>/as:myquest</code>).</td></tr>
            <tr><td><strong>Rank</strong></td><td>Opens the Rank menu to browse or buy ranks and skills.</td></tr>
            <tr><td><strong>Redeem Code</strong></td><td>Lets players enter gift/promo codes to claim rewards.</td></tr>
            <tr><td><strong>Report</strong></td><td>Lets players submit bug or rule-breaker reports directly to staff.</td></tr>
            <tr><td><strong>Rules</strong></td><td>Displays server rules cleanly when interacted with.</td></tr>
            <tr><td><strong>Shop</strong></td><td>Opens the Server Shop to buy and sell items.</td></tr>
            <tr><td><strong>Starter Kit</strong></td><td>Grants a starter item kit to new players.</td></tr>
            <tr><td><strong>Transfer Server</strong></td><td>Transfers players to another configured server address.</td></tr>
            <tr><td><strong>Warp</strong></td><td>Opens the Warp menu to teleport to server destinations.</td></tr>
            <tr><td><strong>World Border</strong></td><td>Shows or teleports players across configured sub-worlds / border zones.</td></tr>
          </tbody>
        </table></div>
      `,
      contentId: `
        <h2 id="create-npc">1. Cara Membuat NPC Baru</h2>
        <ol>
          <li>Buka <strong>Admin Suite → NPC Sistem</strong>.</li>
          <li>Pilih <strong>Buat NPC</strong>.</li>
          <li>Pilih <strong>NPC Tipe Interaksi</strong> dari 16 jenis sistem yang tersedia di bawah.</li>
          <li>Pilih <strong>NPC Model Entitas</strong> (termasuk model player &amp; karakter kustom).</li>
          <li>Jika memilih model player, kamu bisa mengatur <strong>NPC Varian Skin Player</strong> dan mengaktifkan <strong>NPC Animasi Player</strong>.</li>
          <li>Isi <strong>Nama NPC</strong> (teks di atas kepala NPC). Gunakan <code>||</code> untuk membuat baris baru — contoh: <code>Pelabuhan||Toko Item</code>.</li>
          <li>Konfirmasi untuk memunculkan NPC di posisimu.</li>
        </ol>

        <h2 id="manage-npc">2. Cara Mengedit, Memindahkan, atau Menghapus NPC</h2>
        <p>Kamu bisa mengelola NPC dengan dua cara:</p>
        <ul>
          <li>Lewat <strong>Admin Suite → NPC Sistem → Kelola NPC</strong>, atau</li>
          <li>Berinteraksi langsung dengan NPC sambil memegang item <strong>NPC Editor</strong> (<code>/give @s as:npceditor</code>).</li>
        </ul>
        <p>Opsi pengelolaan yang tersedia:</p>
        <ul>
          <li><strong>Teleport ke NPC</strong> — Langsung berpindah ke lokasi NPC berada.</li>
          <li><strong>Sunting NPC Penampilan</strong> — Mengubah model, varian skin, animasi, atau nama.</li>
          <li><strong>Atur NPC Interaksi</strong> — Mengubah fungsi/pengaturan interaksi NPC.</li>
          <li><strong>Reset NPC Data Interaksi</strong> — Mengatur ulang data interaksi NPC.</li>
          <li><strong>Hapus NPC</strong> — Menghapus NPC secara permanen.</li>
        </ul>

        <div class="callout info">
          <strong>Aman dari ClearLag:</strong> Seluruh NPC dan hologram Admin Suite otomatis dilindungi agar tidak ikut terhapus saat pembersihan mob/entitas dijalankan.
        </div>

        <h2 id="npc-types">3. Daftar 16 Tipe NPC Interaktif</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>Tipe NPC</th><th>Fungsi Saat Diklik Pemain</th></tr></thead>
          <tbody>
            <tr><td><strong>Bank</strong></td><td>Akses cepat ke layanan bank dan saldo pemain.</td></tr>
            <tr><td><strong>Klan (Clan)</strong></td><td>Membuka menu klan untuk membuat, bergabung, atau mengelola klan.</td></tr>
            <tr><td><strong>Command</strong></td><td>Menjalankan perintah tertentu ketika pemain berinteraksi dengan NPC.</td></tr>
            <tr><td><strong>Kosmetik</strong></td><td>Membuka toko/lemari kosmetik berisi 100 topi kustom.</td></tr>
            <tr><td><strong>Hadiah Harian (Daily Reward)</strong></td><td>Memungkinkan pemain mengklaim hadiah harian.</td></tr>
            <tr><td><strong>Name Card</strong></td><td>Mengatur tampilan identitas / kartu nama pemain.</td></tr>
            <tr><td><strong>Quest</strong></td><td>Memberikan misi untuk hadiah (cek progres lewat <code>/as:myquest</code>).</td></tr>
            <tr><td><strong>Rank</strong></td><td>Membuka menu rank untuk melihat atau membeli rank dan skill.</td></tr>
            <tr><td><strong>Redeem Code</strong></td><td>Tempat pemain menukarkan kode hadiah/promo.</td></tr>
            <tr><td><strong>Laporan (Report)</strong></td><td>Tempat pemain mengirim laporan pelanggaran atau bug ke staff.</td></tr>
            <tr><td><strong>Aturan (Rules)</strong></td><td>Menampilkan daftar aturan server saat diklik.</td></tr>
            <tr><td><strong>Toko (Shop)</strong></td><td>Membuka Toko Server untuk jual-beli item.</td></tr>
            <tr><td><strong>Starter Kit</strong></td><td>Memberikan paket item awal bagi pemain baru.</td></tr>
            <tr><td><strong>Transfer Server</strong></td><td>Memindahkan pemain ke alamat server lain.</td></tr>
            <tr><td><strong>Warp</strong></td><td>Membuka menu warp untuk teleportasi ke lokasi server.</td></tr>
            <tr><td><strong>World Border</strong></td><td>Menampilkan atau memindahkan pemain antar zona/batas dunia.</td></tr>
          </tbody>
        </table></div>
      `
    },
    {
      id: "world-protection",
      catEn: "Admin Guide",
      catId: "Panduan Admin",
      titleEn: "Lobby Protection, Regions & World",
      titleId: "Proteksi Lobby, Region & Dunia",
      leadEn: "How to protect your spawn/lobby area, create custom regions, split dimensions with WorldBorder, and manage world rules.",
      leadId: "Cara melindungi area spawn/lobby, membuat region kustom, membagi batas dunia (WorldBorder), dan mengatur aturan world.",
      contentEn: `
        <h2 id="lobby">Lobby Protection</h2>
        <ol>
          <li>Open <strong>Admin Suite → Lobby Protection</strong>.</li>
          <li>Stand at the first corner of your lobby and set <strong>Pos 1</strong>.</li>
          <li>Move to the opposite corner and set <strong>Pos 2</strong> (check that the dimension matches).</li>
          <li>Enable the protection rules you want (block breaking/placing, PvP, mob spawning, explosions, etc.) and save.</li>
        </ol>

        <h2 id="regions">Region Manager</h2>
        <p>Use <strong>Admin Suite → Region Manager</strong> to protect multiple named zones outside the main lobby (such as PvP arenas, markets, or event stages):</p>
        <ol>
          <li>Set <strong>Pos 1</strong> and <strong>Pos 2</strong> around the desired area.</li>
          <li>Create a named region and customize its protection flags independently from other areas.</li>
          <li>Edit or delete regions anytime from the Region Manager list.</li>
        </ol>

        <h2 id="world-border">WorldBorder &amp; Sub-Worlds</h2>
        <p>Open <strong>Admin Suite → WorldBorder</strong> to divide a dimension into separate playable areas, each with its own boundary coordinates and spawn point.</p>

        <h2 id="world-mgr">World Manager &amp; Special Items</h2>
        <ul>
          <li><strong>World Manager</strong>: Adjust world gamerules, time, weather, banned items, and bypass tags from a single panel.</li>
          <li><strong>Special Items</strong>: Distribute and manage special server items directly through the Admin menu.</li>
        </ul>
      `,
      contentId: `
        <h2 id="lobby">Perlindungan Lobby</h2>
        <ol>
          <li>Buka <strong>Admin Suite → Perlindungan Lobby</strong>.</li>
          <li>Berdiri di sudut pertama area lobby lalu atur <strong>Pos 1</strong>.</li>
          <li>Pindah ke sudut berseberangan lalu atur <strong>Pos 2</strong> (pastikan dimensi sama).</li>
          <li>Aktifkan aturan perlindungan yang diinginkan (hancur/pasang blok, PvP, spawn mob, ledakan, dll.) lalu simpan.</li>
        </ol>

        <h2 id="regions">Region Manager</h2>
        <p>Gunakan <strong>Admin Suite → Manajer Region</strong> untuk melindungi banyak zona bernama di luar lobby utama (seperti arena PvP, pasar, atau panggung event):</p>
        <ol>
          <li>Tentukan <strong>Pos 1</strong> dan <strong>Pos 2</strong> pada area yang diinginkan.</li>
          <li>Buat region baru dengan nama khusus dan atur izin proteksinya secara terpisah.</li>
          <li>Edit atau hapus region kapan saja lewat daftar Region Manager.</li>
        </ol>

        <h2 id="world-border">Batas Dunia (WorldBorder)</h2>
        <p>Buka <strong>Admin Suite → Batas Dunia</strong> untuk membagi dimensi menjadi beberapa dunia terpisah, lalu atur batas koordinat dan titik spawn masing-masing.</p>

        <h2 id="world-mgr">Manajer Dunia &amp; Item Spesial</h2>
        <ul>
          <li><strong>Manajer Dunia</strong>: Mengatur aturan world (gamerules), waktu, cuaca, item yang dilarang, dan bypass tag dari satu menu.</li>
          <li><strong>Item Spesial</strong>: Mengambil dan mengelola item khusus server langsung dari menu Admin.</li>
        </ul>
      `
    },
    {
      id: "moderation",
      catEn: "Admin Guide",
      catId: "Panduan Admin",
      titleEn: "Moderation & Server Tools",
      titleId: "Moderasi & Alat Server",
      leadEn: "Day-to-day tools for keeping your server clean, safe, and easy to monitor.",
      leadId: "Alat harian untuk menjaga server tetap aman, rapi, dan mudah dipantau oleh staff.",
      contentEn: `
        <div class="table-wrap"><table>
          <thead><tr><th>Menu</th><th>What It Does</th></tr></thead>
          <tbody>
            <tr><td><strong>Broadcast</strong></td><td>Send formatted server-wide announcements to all online players.</td></tr>
            <tr><td><strong>Entity Control</strong></td><td>Manage and clear unwanted mobs or entities quickly.</td></tr>
            <tr><td><strong>Player</strong></td><td>Moderate players (kick, ban, mute, teleport, and inspect status).</td></tr>
            <tr><td><strong>Server Logs</strong></td><td>Review recorded moderation and activity history.</td></tr>
            <tr><td><strong>Spy Control</strong></td><td>Watch players discreetly for moderation checks. Run <code>/as:spyoff</code> anytime to disable spy mode.</td></tr>
            <tr><td><strong>Inventory Viewer</strong></td><td>View a player's inventory cleanly (also accessible via <code>/as:chest</code>).</td></tr>
            <tr><td><strong>Reset Member Books</strong></td><td>Refresh/reset member menu items across players after major updates.</td></tr>
          </tbody>
        </table></div>
      `,
      contentId: `
        <div class="table-wrap"><table>
          <thead><tr><th>Menu</th><th>Fungsi Utama</th></tr></thead>
          <tbody>
            <tr><td><strong>Siaran (Broadcast)</strong></td><td>Mengirim pengumuman ke seluruh pemain yang sedang online.</td></tr>
            <tr><td><strong>Kendali Entitas</strong></td><td>Mengelola dan membersihkan mob atau entitas berlebih dengan cepat.</td></tr>
            <tr><td><strong>Player</strong></td><td>Moderasi pemain (kick, ban, mute, teleport, dan cek status).</td></tr>
            <tr><td><strong>Log Server</strong></td><td>Melihat riwayat aktivitas dan tindakan moderasi di server.</td></tr>
            <tr><td><strong>Kendali Mata-mata (Spy)</strong></td><td>Memantau pemain secara diam-diam saat moderasi. Ketik <code>/as:spyoff</code> untuk keluar dari mode spy.</td></tr>
            <tr><td><strong>Inventory Viewer</strong></td><td>Memeriksa isi inventaris pemain lain (bisa juga lewat <code>/as:chest</code>).</td></tr>
            <tr><td><strong>Reset Buku Anggota</strong></td><td>Menyegarkan kembali item menu Member untuk pemain setelah update besar.</td></tr>
          </tbody>
        </table></div>
      `
    },
    {
      id: "display-ranks",
      catEn: "Admin Guide",
      catId: "Panduan Admin",
      titleEn: "Performance, Ranks & Visuals",
      titleId: "Performa, Rank & Tampilan",
      leadEn: "Keep TPS smooth with ClearLag and customize how your server looks with holograms, ranks, display names, sidebar, and minimap.",
      leadId: "Jaga performa TPS dengan ClearLag serta percantik tampilan server lewat hologram, rank, identitas, sidebar, dan minimap.",
      contentEn: `
        <div class="table-wrap"><table>
          <thead><tr><th>Module</th><th>How to Use</th></tr></thead>
          <tbody>
            <tr><td><strong>ClearLag</strong></td><td>Configure automatic cleanup of ground items/entities to reduce lag. NPCs and holograms are automatically excluded.</td></tr>
            <tr><td><strong>Holograms &amp; Leaderboards</strong></td><td>Create floating text displays and live server leaderboards anywhere in the world.</td></tr>
            <tr><td><strong>Ranks &amp; Skills</strong></td><td>Create server ranks, set expiry durations, attach skills, and offer them in the Rank Shop. Players can check with <code>/as:rank</code> and <code>/as:myrank</code>.</td></tr>
            <tr><td><strong>Display &amp; Identity</strong></td><td>Customize player display names, tags, and chat identity formatting.</td></tr>
            <tr><td><strong>Sidebar</strong></td><td>Configure the live scoreboard sidebar displayed on the right side of the screen. Players can toggle visibility in Member Suite.</td></tr>
            <tr><td><strong>Minimap</strong></td><td>Players can enable or adjust the minimap HUD from the Member Suite menu.</td></tr>
          </tbody>
        </table></div>
      `,
      contentId: `
        <div class="table-wrap"><table>
          <thead><tr><th>Modul</th><th>Cara Penggunaan</th></tr></thead>
          <tbody>
            <tr><td><strong>ClearLag</strong></td><td>Mengatur pembersihan otomatis item/entitas di tanah untuk mengurangi lag. NPC dan hologram otomatis tidak ikut terhapus.</td></tr>
            <tr><td><strong>Hologram &amp; Leaderboard</strong></td><td>Membuat teks melayang dan papan peringkat otomatis di mana saja.</td></tr>
            <tr><td><strong>Ranks &amp; Skills</strong></td><td>Membuat rank server, mengatur durasi masa aktif, menambahkan skill, dan menawarkannya di Rank Shop. Pemain bisa cek lewat <code>/as:rank</code> dan <code>/as:myrank</code>.</td></tr>
            <tr><td><strong>Tampilan &amp; Identitas</strong></td><td>Mengatur nama tampil, tag, dan format identitas pemain di chat.</td></tr>
            <tr><td><strong>Sidebar</strong></td><td>Mengatur papan skor (scoreboard) di sisi kanan layar. Pemain bisa menyembunyikan/menampilkannya lewat Member Suite.</td></tr>
            <tr><td><strong>Minimap</strong></td><td>Pemain dapat mengaktifkan atau menyesuaikan tampilan minimap HUD lewat menu Member Suite.</td></tr>
          </tbody>
        </table></div>
      `
    },
    {
      id: "member-features",
      catEn: "Player Guide",
      catId: "Panduan Pemain",
      titleEn: "Member Suite & Economy",
      titleId: "Fitur Member & Ekonomi",
      leadEn: "Everything players can do inside the Member Suite menu (/as:member or as:member item).",
      leadId: "Seluruh fitur yang dapat digunakan pemain di dalam menu Member Suite (/as:member atau item as:member).",
      contentEn: `
        <h2 id="member-menus">Member Menu Features</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>Menu</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><strong>Warp</strong></td><td>Teleport to public server locations set up by admins.</td></tr>
            <tr><td><strong>Home</strong></td><td>Save personal home locations and teleport back anytime.</td></tr>
            <tr><td><strong>TPA</strong></td><td>Send or accept teleport requests with other players.</td></tr>
            <tr><td><strong>Economy</strong></td><td>Check balance, transfer money, and use banking options.</td></tr>
            <tr><td><strong>Server Shop</strong></td><td>Buy and sell items configured by admins in Shop Admin.</td></tr>
            <tr><td><strong>Auction House</strong></td><td>List your items for sale and bid/buy from other players.</td></tr>
            <tr><td><strong>Clan</strong></td><td>Create a clan, invite friends, level up, and manage clan roles.</td></tr>
            <tr><td><strong>Land Claim</strong></td><td>Protect your personal base from griefing using claim quotas.</td></tr>
            <tr><td><strong>Reports</strong></td><td>Send reports about bugs or rule violations directly to staff.</td></tr>
            <tr><td><strong>Minimap &amp; Toggle Sidebar</strong></td><td>Personalize HUD elements on your screen.</td></tr>
            <tr><td><strong>Language</strong></td><td>Switch menu language across 9 supported locales (EN, ID, DE, ES, FR, PT-BR, RU, TH, VI).</td></tr>
          </tbody>
        </table></div>

        <h2 id="land-claim-guide">How to Claim Land</h2>
        <ol>
          <li>Open <strong>Member Suite → Land</strong>.</li>
          <li>Stand at corner 1 of your base and set <strong>Pos 1</strong>.</li>
          <li>Stand at the opposite corner and set <strong>Pos 2</strong>.</li>
          <li>Choose <strong>Claim Selected Area</strong>, give your land a name (e.g., <em>Survival Base</em>), and confirm the size.</li>
          <li>Need more area? Use <code>bp:quota_100</code> or <code>bp:quota_500</code> claim block items to expand your quota.</li>
        </ol>
      `,
      contentId: `
        <h2 id="member-menus">Fitur di Menu Member</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>Menu</th><th>Fungsi</th></tr></thead>
          <tbody>
            <tr><td><strong>Warp</strong></td><td>Teleportasi ke lokasi publik server yang dibuat admin.</td></tr>
            <tr><td><strong>Home (Rumah)</strong></td><td>Menyimpan titik rumah pribadi dan kembali kapan saja.</td></tr>
            <tr><td><strong>TPA</strong></td><td>Mengirim atau menerima permintaan teleport ke pemain lain.</td></tr>
            <tr><td><strong>Ekonomi</strong></td><td>Cek saldo, kirim uang, dan akses fitur bank.</td></tr>
            <tr><td><strong>Toko Server</strong></td><td>Jual-beli item yang telah diatur admin melalui Toko Admin.</td></tr>
            <tr><td><strong>Rumah Lelang (Auction House)</strong></td><td>Menjual item atau membeli barang lelang dari pemain lain.</td></tr>
            <tr><td><strong>Klan (Clan)</strong></td><td>Membuat klan, mengundang teman, menaikkan level, dan mengatur anggota.</td></tr>
            <tr><td><strong>Klaim Lahan (Land Claim)</strong></td><td>Melindungi bangunan pribadi dari griefing sesuai kuota blok.</td></tr>
            <tr><td><strong>Laporan (Reports)</strong></td><td>Mengirim laporan bug atau pelanggaran ke tim staff.</td></tr>
            <tr><td><strong>Minimap &amp; Toggle Sidebar</strong></td><td>Mengatur tampilan HUD pribadi di layar.</td></tr>
            <tr><td><strong>Bahasa</strong></td><td>Mengganti bahasa menu ke 9 pilihan bahasa (ID, EN, DE, ES, FR, PT-BR, RU, TH, VI).</td></tr>
          </tbody>
        </table></div>

        <h2 id="land-claim-guide">Cara Klaim Lahan (Land Claim)</h2>
        <ol>
          <li>Buka <strong>Member Suite → Manajer Daratan / Land</strong>.</li>
          <li>Berdiri di sudut pertama rumah/markasmu lalu atur <strong>Pos 1</strong>.</li>
          <li>Pindah ke sudut berseberangan lalu atur <strong>Pos 2</strong>.</li>
          <li>Pilih <strong>Klaim Area Terpilih</strong>, beri nama lahan (contoh: <em>Markas Survival</em>), lalu konfirmasi ukuran area.</li>
          <li>Jika kuota kurang, gunakan item <code>bp:quota_100</code> atau <code>bp:quota_500</code> untuk menambah kuota blok klaim.</li>
        </ol>
      `
    },
    {
      id: "settings-plugins",
      catEn: "Player & Server",
      catId: "Pemain & Server",
      titleEn: "Settings, Plugins & Duel",
      titleId: "Pengaturan, Plugin & Duel",
      leadEn: "Configure global module defaults inside Settings and use built-in plugins like Gravestones, Health Bar, Login System, and Duels.",
      leadId: "Atur konfigurasi bawaan setiap modul di menu Pengaturan serta manfaatkan plugin bawaan seperti Gravestones, Health Bar, Login System, dan Duel.",
      contentEn: `
        <h2 id="settings-hub">Settings Hub</h2>
        <p>Inside <strong>Admin Suite → Settings</strong>, admins can tune defaults for:</p>
        <ul>
          <li><strong>Warp, Home, Economy, Clan, Land Claim, Auction House, and Reports</strong></li>
          <li><strong>Default Server Language</strong> — Set the default language for new players</li>
          <li><strong>Random Teleport (RTP)</strong> — Configure cooldowns and access mode (Admin only, Public, or Off)</li>
          <li><strong>Lore Editor</strong> — Edit custom item lore (also via <code>/as:lore</code>)</li>
        </ul>

        <h2 id="plugins">Built-in Plugins</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>Plugin</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><strong>Gravestones</strong></td><td>Protects player items inside a gravestone upon death. Can be unlocked with the <strong>Key Grave</strong> (<code>as:keygrave</code>) item.</td></tr>
            <tr><td><strong>Health Bar</strong></td><td>Displays entity/player health indicators cleanly in-game.</td></tr>
            <tr><td><strong>Login System</strong></td><td>Optional in-game account verification and login flow for server security.</td></tr>
            <tr><td><strong>Duel / Combat System</strong></td><td>Challenge players to fair duels using <code>/as:combat</code>, surrender with <code>/as:suren</code>, or toggle requests via <code>/as:dueloff</code> / <code>/as:duelon</code>.</td></tr>
          </tbody>
        </table></div>
      `,
      contentId: `
        <h2 id="settings-hub">Pusat Pengaturan</h2>
        <p>Di dalam <strong>Admin Suite → Pengaturan</strong>, admin bisa menyesuaikan konfigurasi untuk:</p>
        <ul>
          <li><strong>Warp, Home, Ekonomi, Klan, Land Claim, Rumah Lelang, dan Laporan</strong></li>
          <li><strong>Bahasa Default Server</strong> — Menentukan bahasa awal bagi pemain baru</li>
          <li><strong>Random Teleport (RTP)</strong> — Mengatur cooldown dan mode akses (Khusus Admin, Publik, atau Nonaktif)</li>
          <li><strong>Penyunting Lore</strong> — Mengubah deskripsi/lore item (bisa juga lewat <code>/as:lore</code>)</li>
        </ul>

        <h2 id="plugins">Plugin Bawaan</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>Plugin</th><th>Fungsi</th></tr></thead>
          <tbody>
            <tr><td><strong>Gravestones</strong></td><td>Menyimpan item pemain ke dalam batu nisan saat mati agar tidak hilang. Bisa dibuka dengan item <strong>Key Grave</strong> (<code>as:keygrave</code>).</td></tr>
            <tr><td><strong>Health Bar</strong></td><td>Menampilkan indikator darah entitas/pemain secara rapi di dalam game.</td></tr>
            <tr><td><strong>Sistem Login</strong></td><td>Fitur login/verifikasi akun tambahan di dalam game untuk keamanan server.</td></tr>
            <tr><td><strong>Sistem Duel / Combat</strong></td><td>Tantang pemain lain berduel lewat <code>/as:combat</code>, menyerah dengan <code>/as:suren</code>, atau atur izin tantangan lewat <code>/as:dueloff</code> / <code>/as:duelon</code>.</td></tr>
          </tbody>
        </table></div>
      `
    },
    {
      id: "commands",
      catEn: "Reference",
      catId: "Referensi",
      titleEn: "Commands Reference (/as:*)",
      titleId: "Daftar Perintah (/as:*)",
      leadEn: "Quick reference of every in-game slash command available in Admin Suite Pro.",
      leadId: "Daftar ringkas seluruh perintah slash in-game yang tersedia di Admin Suite Pro.",
      contentEn: `
        <div class="table-wrap"><table>
          <thead><tr><th>Command</th><th>Category</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>/as:member</code></td><td>Menu</td><td>Opens the Member Suite menu.</td></tr>
            <tr><td><code>/as:rank</code></td><td>Ranks</td><td>Lists all available server ranks.</td></tr>
            <tr><td><code>/as:myrank</code></td><td>Ranks</td><td>Checks your current rank and skills.</td></tr>
            <tr><td><code>/as:myquest</code></td><td>Quests</td><td>Views your currently active quests.</td></tr>
            <tr><td><code>/as:combat</code></td><td>Duel</td><td>Opens the Duel Menu to challenge another player.</td></tr>
            <tr><td><code>/as:suren</code></td><td>Duel</td><td>Surrenders from the current duel.</td></tr>
            <tr><td><code>/as:duelon</code></td><td>Duel</td><td>Enables receiving duel requests.</td></tr>
            <tr><td><code>/as:dueloff</code></td><td>Duel</td><td>Disables receiving duel requests.</td></tr>
            <tr><td><code>/as:rtp</code></td><td>Teleport</td><td>Teleports you to a random safe location.</td></tr>
            <tr><td><code>/as:rtpa</code></td><td>Admin (RTP)</td><td>Sets RTP access to Admin only.</td></tr>
            <tr><td><code>/as:rtpp</code></td><td>Admin (RTP)</td><td>Sets RTP access to Public.</td></tr>
            <tr><td><code>/as:rtpoff</code></td><td>Admin (RTP)</td><td>Turns off Random Teleport.</td></tr>
            <tr><td><code>/as:chat</code></td><td>Chat</td><td>Shows chat formatting help.</td></tr>
            <tr><td><code>/as:resetprefix</code></td><td>Chat</td><td>Resets your chat prefix to default.</td></tr>
            <tr><td><code>/as:lore</code></td><td>Item</td><td>Opens the Lore Editor for held items.</td></tr>
            <tr><td><code>/as:chest</code></td><td>Admin</td><td>Opens the Inventory Viewer for a player.</td></tr>
            <tr><td><code>/as:spyoff</code></td><td>Admin</td><td>Disables spy mode.</td></tr>
          </tbody>
        </table></div>
      `,
      contentId: `
        <div class="table-wrap"><table>
          <thead><tr><th>Perintah</th><th>Kategori</th><th>Fungsi</th></tr></thead>
          <tbody>
            <tr><td><code>/as:member</code></td><td>Menu</td><td>Membuka menu Member Suite.</td></tr>
            <tr><td><code>/as:rank</code></td><td>Rank</td><td>Menampilkan daftar semua rank yang tersedia di server.</td></tr>
            <tr><td><code>/as:myrank</code></td><td>Rank</td><td>Mengecek rank dan skill yang sedang kamu miliki.</td></tr>
            <tr><td><code>/as:myquest</code></td><td>Quest</td><td>Melihat daftar quest aktif milikmu.</td></tr>
            <tr><td><code>/as:combat</code></td><td>Duel</td><td>Membuka menu Duel untuk menantang pemain lain.</td></tr>
            <tr><td><code>/as:suren</code></td><td>Duel</td><td>Menyerah dari duel yang sedang berlangsung.</td></tr>
            <tr><td><code>/as:duelon</code></td><td>Duel</td><td>Mengaktifkan penerimaan tantangan duel.</td></tr>
            <tr><td><code>/as:dueloff</code></td><td>Duel</td><td>Menonaktifkan penerimaan tantangan duel.</td></tr>
            <tr><td><code>/as:rtp</code></td><td>Teleport</td><td>Teleport ke lokasi aman secara acak.</td></tr>
            <tr><td><code>/as:rtpa</code></td><td>Admin (RTP)</td><td>Mengatur RTP hanya bisa dipakai Admin.</td></tr>
            <tr><td><code>/as:rtpp</code></td><td>Admin (RTP)</td><td>Mengatur RTP bisa dipakai Publik.</td></tr>
            <tr><td><code>/as:rtpoff</code></td><td>Admin (RTP)</td><td>Mematikan fitur Random Teleport.</td></tr>
            <tr><td><code>/as:chat</code></td><td>Chat</td><td>Menampilkan bantuan fitur chat.</td></tr>
            <tr><td><code>/as:resetprefix</code></td><td>Chat</td><td>Mengembalikan prefix chat ke bawaan.</td></tr>
            <tr><td><code>/as:lore</code></td><td>Item</td><td>Membuka Penyunting Lore untuk item.</td></tr>
            <tr><td><code>/as:chest</code></td><td>Admin</td><td>Membuka Inventory Viewer pemain.</td></tr>
            <tr><td><code>/as:spyoff</code></td><td>Admin</td><td>Mematikan mode Spy.</td></tr>
          </tbody>
        </table></div>
      `
    }
  ]
});
