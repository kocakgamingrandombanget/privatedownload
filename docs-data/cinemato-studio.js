window.HERA_DOCS_ADDONS = window.HERA_DOCS_ADDONS || [];
window.HERA_DOCS_ADDONS.push({
  id: "cinemato-studio",
  name: "Cinemato Studio",
  version: "1.0.0",
  minEngine: "1.21.0",
  badge: "STUDIO",
  icon: "fa-solid fa-clapperboard",
  accent: "#06b6d4",
  summaryEn: "Complete official user handbook for Cinemato Studio — smooth Minecraft Bedrock cinematic camera paths powered by Catmull-Rom Splines, keyframe editing, Focus Target, live particle previews, and automatic HUD hiding.",
  summaryId: "Buku panduan resmi lengkap pengguna untuk Cinemato Studio — jalur kamera sinematik mulus di Minecraft Bedrock dengan Catmull-Rom Splines, manajemen keyframe, Focus Target, pratinjau partikel langsung, dan sembunyikan HUD otomatis.",
  pages: [
    {
      id: "overview",
      catEn: "Getting Started", catId: "Memulai",
      titleEn: "Overview, Installation & Core Item", titleId: "Ringkasan, Instalasi & Item Inti",
      leadEn: "Install Cinemato Studio v1.0.0, configure your world, and obtain the Cinemato item.",
      leadId: "Pasang Cinemato Studio v1.0.0, atur dunia, dan ambil item Cinemato.",
      contentEn: \`<div class="stat-grid">
<div class="stat-card"><div class="stat-val">1.0.0</div><div class="stat-lbl">Addon Version</div></div>
<div class="stat-card"><div class="stat-val">1.21.0+</div><div class="stat-lbl">Min Minecraft</div></div>
<div class="stat-card"><div class="stat-val">1</div><div class="stat-lbl">Core Item</div></div>
<div class="stat-card"><div class="stat-val">8</div><div class="stat-lbl">Menu Actions</div></div>
<div class="stat-card"><div class="stat-val">3</div><div class="stat-lbl">Preview Particles</div></div>
<div class="stat-card"><div class="stat-val">10s</div><div class="stat-lbl">Default Duration</div></div>
</div>
<h2>1. World Requirements &amp; Installation</h2>
<ol>
<li>Import and activate both <strong>Cinemato Studio Bp</strong> and <strong>Cinemato Studio Rp</strong> on Minecraft Bedrock <strong>1.21.0 or newer</strong>.</li>
<li>Enable <strong>Beta APIs</strong> in World Experiments. The add-on uses beta versions of <code>@minecraft/server</code> and <code>@minecraft/server-ui</code>.</li>
<li>Enable <strong>Cheats</strong> for the item command and automatic playback commands (<code>gamemode</code>, <code>gamerule</code>, <code>inputpermission</code>).</li>
<li>Get the item with <pre><code>/give @s as:cinemato</code></pre></li>
<li>Hold Cinemato and interact (right-click / tap and hold) to open its menu.</li>
</ol>
<div class="callout info"><strong>Auto-Unlock Safety:</strong> Interacting with Cinemato re-enables your camera and movement permissions before opening the menu.</div>
<h2>2. Core Item</h2>
<div class="table-wrap"><table><thead><tr><th>Item</th><th>Command</th><th>Purpose</th></tr></thead><tbody><tr><td><strong>Cinemato</strong></td><td><code>/give @s as:cinemato</code></td><td>Opens the main menu. Glint enabled, stack size 1, light-purple hover name, and cannot break blocks in Creative.</td></tr></tbody></table></div>
<h2>3. Quick Workflow</h2>
<ol><li>Add at least two keyframes from the positions and directions you want the camera to pass.</li><li>Use <strong>Manage Keyframes</strong> to teleport to, reposition, or delete points.</li><li>Optionally set a <strong>Focus Target</strong> to keep the camera aimed at one location.</li><li>Set <strong>Total Duration</strong> in seconds (default 10).</li><li>Press <strong>PLAY Cinematic</strong> to play the Catmull-Rom camera path with automatic HUD hiding.</li></ol>
<div class="callout warn"><strong>Session Storage:</strong> Keyframes, Focus Target, and duration are kept per player in memory for the current session. Leaving or restarting the world clears the active path.</div>\`,
      contentId: \`<div class="stat-grid">
<div class="stat-card"><div class="stat-val">1.0.0</div><div class="stat-lbl">Versi Addon</div></div>
<div class="stat-card"><div class="stat-val">1.21.0+</div><div class="stat-lbl">Min Minecraft</div></div>
<div class="stat-card"><div class="stat-val">1</div><div class="stat-lbl">Item Inti</div></div>
<div class="stat-card"><div class="stat-val">8</div><div class="stat-lbl">Tombol Menu</div></div>
<div class="stat-card"><div class="stat-val">3</div><div class="stat-lbl">Partikel Pratinjau</div></div>
<div class="stat-card"><div class="stat-val">10s</div><div class="stat-lbl">Durasi Bawaan</div></div>
</div>
<h2>1. Syarat Dunia &amp; Instalasi</h2>
<ol>
<li>Impor dan aktifkan <strong>Cinemato Studio Bp</strong> serta <strong>Cinemato Studio Rp</strong> pada Minecraft Bedrock <strong>1.21.0 ke atas</strong>.</li>
<li>Aktifkan <strong>Beta APIs</strong> pada World Experiments. Add-on memakai modul beta <code>@minecraft/server</code> dan <code>@minecraft/server-ui</code>.</li>
<li>Aktifkan <strong>Cheats</strong> agar perintah item dan perintah otomatis saat pemutaran (<code>gamemode</code>, <code>gamerule</code>, <code>inputpermission</code>) dapat dijalankan.</li>
<li>Ambil item dengan perintah <pre><code>/give @s as:cinemato</code></pre></li>
<li>Pegang Cinemato lalu gunakan (klik kanan / tahan layar) untuk membuka menu.</li>
</ol>
<div class="callout info"><strong>Auto-Unlock:</strong> Saat item Cinemato digunakan, izin kamera dan pergerakan otomatis diaktifkan kembali sebelum menu terbuka.</div>
<h2>2. Item Inti</h2>
<div class="table-wrap"><table><thead><tr><th>Item</th><th>Perintah</th><th>Fungsi</th></tr></thead><tbody><tr><td><strong>Cinemato</strong></td><td><code>/give @s as:cinemato</code></td><td>Membuka menu utama. Memiliki efek glint, stack maksimal 1, nama hover ungu muda, dan tidak merusak blok di Creative.</td></tr></tbody></table></div>
<h2>3. Alur Kerja Cepat</h2>
<ol><li>Tambahkan minimal dua keyframe dari posisi dan arah kamera yang diinginkan.</li><li>Gunakan <strong>Manage Keyframes</strong> untuk teleport, memindahkan, atau menghapus titik.</li><li>Atur <strong>Focus Target</strong> jika kamera harus terus mengarah ke satu lokasi.</li><li>Atur <strong>Total Duration</strong> dalam detik (bawaan 10).</li><li>Tekan <strong>PLAY Cinematic</strong> untuk memutar jalur kamera Catmull-Rom dengan HUD tersembunyi otomatis.</li></ol>
<div class="callout warn"><strong>Penyimpanan Sesi:</strong> Keyframe, Focus Target, dan durasi disimpan per pemain di memori selama sesi berjalan. Keluar atau memuat ulang dunia akan menghapus jalur aktif.</div>\`
    },
    {
      id: "main-menu",
      catEn: "Workflow & Controls", catId: "Alur Kerja & Kontrol",
      titleEn: "Main Menu Overview", titleId: "Ringkasan Menu Utama",
      leadEn: "Understand the live status header and all eight menu actions.",
      leadId: "Pahami baris status langsung dan seluruh delapan tombol menu.",
      contentEn: \`<h2>1. Live Status Header</h2><p>The menu status line looks like:</p><pre><code>Points: 0 | Focus: OFF | Duration: 10s</code></pre><ul><li><strong>Points:</strong> Number of saved keyframes.</li><li><strong>Focus:</strong> ON when a Focus Target exists; otherwise OFF.</li><li><strong>Duration:</strong> Total playback length in seconds.</li></ul>
<h2>2. All 8 Menu Buttons</h2><div class="table-wrap"><table><thead><tr><th>Button</th><th>Action</th></tr></thead><tbody>
<tr><td><strong>Add Keyframe Here</strong></td><td>Saves eye-level position (<code>y + 1.6</code>) and head pitch/yaw. Plays <code>random.orb</code>.</td></tr>
<tr><td><strong>Manage Keyframes</strong></td><td>Opens a point selector to update, teleport to, or delete saved points.</td></tr>
<tr><td><strong>Set Focus Target (Here) / Remove Focus Target</strong></td><td>Sets or clears a fixed look-at point at eye level.</td></tr>
<tr><td><strong>Settings</strong></td><td>Opens the Total Duration form; decimal seconds are supported.</td></tr>
<tr><td><strong>PLAY Cinematic</strong></td><td>Starts spline playback. Requires at least two points.</td></tr>
<tr><td><strong>Clear All</strong></td><td>Confirmation dialog deletes all keyframes and the Focus Target.</td></tr>
<tr><td><strong>Tutorial</strong></td><td>Opens the built-in five-step guide.</td></tr>
<tr><td><strong>Credits</strong></td><td>Shows Cinemato Studio v1.0.0, creator Heraclaus, and spline information.</td></tr>
</tbody></table></div>\`,
      contentId: \`<h2>1. Baris Status Langsung</h2><p>Baris status menu terlihat seperti berikut:</p><pre><code>Points: 0 | Focus: OFF | Duration: 10s</code></pre><ul><li><strong>Points:</strong> Jumlah keyframe yang tersimpan.</li><li><strong>Focus:</strong> ON jika Focus Target tersedia; selain itu OFF.</li><li><strong>Duration:</strong> Total durasi pemutaran dalam detik.</li></ul>
<h2>2. Semua 8 Tombol Menu</h2><div class="table-wrap"><table><thead><tr><th>Tombol</th><th>Aksi</th></tr></thead><tbody>
<tr><td><strong>Add Keyframe Here</strong></td><td>Menyimpan posisi setinggi mata (<code>y + 1.6</code>) dan pitch/yaw kepala. Memutar <code>random.orb</code>.</td></tr>
<tr><td><strong>Manage Keyframes</strong></td><td>Membuka pemilih titik untuk memperbarui, teleport, atau menghapus titik.</td></tr>
<tr><td><strong>Set Focus Target (Here) / Remove Focus Target</strong></td><td>Mengatur atau menghapus titik sorot tetap setinggi mata.</td></tr>
<tr><td><strong>Settings</strong></td><td>Membuka formulir Total Duration; mendukung detik desimal.</td></tr>
<tr><td><strong>PLAY Cinematic</strong></td><td>Memulai pemutaran spline. Membutuhkan minimal dua titik.</td></tr>
<tr><td><strong>Clear All</strong></td><td>Dialog konfirmasi menghapus semua keyframe dan Focus Target.</td></tr>
<tr><td><strong>Tutorial</strong></td><td>Membuka panduan lima langkah di dalam game.</td></tr>
<tr><td><strong>Credits</strong></td><td>Menampilkan Cinemato Studio v1.0.0, pembuat Heraclaus, dan informasi spline.</td></tr>
</tbody></table></div>\`
    },
    {
      id: "keyframes",
      catEn: "Workflow & Controls", catId: "Alur Kerja & Kontrol",
      titleEn: "Adding & Managing Keyframes", titleId: "Menambah & Mengelola Keyframe",
      leadEn: "Record, preview, reposition, teleport to, and delete camera points.",
      leadId: "Merekam, meninjau, memindahkan, teleport ke, dan menghapus titik kamera.",
      contentEn: \`<h2>1. Recording a Keyframe</h2><p><strong>Add Keyframe Here</strong> stores:</p><ul><li><strong>Coordinates:</strong> Player position with <code>+1.6</code> added to Y for eye level.</li><li><strong>Rotation:</strong> Current pitch (up/down) and yaw (left/right).</li><li>Points are ordered sequentially: Point 1, Point 2, Point 3, and so on.</li></ul>
<h2>2. Manage Keyframes</h2><p>Open <strong>Cinemato Studio → Manage Keyframes</strong> and choose a point from <strong>Select Point to Edit</strong>. Entries show rounded coordinates, for example:</p><pre><code>Point 1 [12, 70, -45]</code></pre>
<h2>3. Editing a Point</h2><div class="table-wrap"><table><thead><tr><th>Action</th><th>Behavior</th></tr></thead><tbody><tr><td><strong>Move to My Position</strong></td><td>Replaces the selected point's position and rotation with your current position and view.</td></tr><tr><td><strong>Teleport Me to Point</strong></td><td>Teleports you to the point, offsets Y by -1.6, restores its saved view, and plays <code>mob.endermen.portal</code>.</td></tr><tr><td><strong>Delete This Point</strong></td><td>Removes the selected keyframe and returns to the point list or main menu.</td></tr><tr><td><strong>Back</strong></td><td>Returns to the point selector.</td></tr></tbody></table></div><div class="callout info"><strong>Smooth Curve Tip:</strong> Keep consecutive keyframes at relatively even distances for balanced turns and orbit shots.</div>\`,
      contentId: \`<h2>1. Merekam Keyframe</h2><p><strong>Add Keyframe Here</strong> menyimpan:</p><ul><li><strong>Koordinat:</strong> Posisi pemain dengan tambahan <code>+1.6</code> pada Y agar setinggi mata.</li><li><strong>Rotasi:</strong> Pitch (atas/bawah) dan yaw (kiri/kanan) saat ini.</li><li>Urutan titik mengikuti urutan penambahan: Point 1, Point 2, Point 3, dan seterusnya.</li></ul>
<h2>2. Manage Keyframes</h2><p>Buka <strong>Cinemato Studio → Manage Keyframes</strong>, lalu pilih titik dari <strong>Select Point to Edit</strong>. Setiap opsi menampilkan koordinat bulat, misalnya:</p><pre><code>Point 1 [12, 70, -45]</code></pre>
<h2>3. Mengedit Titik</h2><div class="table-wrap"><table><thead><tr><th>Aksi</th><th>Perilaku</th></tr></thead><tbody><tr><td><strong>Move to My Position</strong></td><td>Mengganti posisi dan rotasi titik terpilih dengan posisi serta arah pandangmu saat ini.</td></tr><tr><td><strong>Teleport Me to Point</strong></td><td>Teleport ke titik, mengurangi Y sebesar 1.6, memulihkan arah pandang tersimpan, dan memutar <code>mob.endermen.portal</code>.</td></tr><tr><td><strong>Delete This Point</strong></td><td>Menghapus keyframe terpilih lalu kembali ke daftar titik atau menu utama.</td></tr><tr><td><strong>Back</strong></td><td>Kembali ke pemilih titik.</td></tr></tbody></table></div><div class="callout info"><strong>Tips Kurva Mulus:</strong> Jaga jarak antar-keyframe relatif merata agar belokan dan gerakan orbit terasa seimbang.</div>\`
    },
    {
      id: "focus-particles",
      catEn: "Camera & Visuals", catId: "Kamera & Visual",
      titleEn: "Focus Target & Particle Previews", titleId: "Focus Target & Pratinjau Partikel",
      leadEn: "Lock the camera onto a subject and inspect the live path markers before playback.",
      leadId: "Kunci kamera ke satu objek dan periksa penanda jalur langsung sebelum pemutaran.",
      contentEn: \`<h2>1. Focus Target Mode</h2><p>With Focus OFF, camera rotation blends between keyframes. With Focus ON, the camera stays aimed at one 3D <code>facingLocation</code> throughout the flight, useful for orbiting builds, statues, NPCs, and landmarks.</p><ul><li><strong>Set Focus Target (Here):</strong> Set the target at your current eye level (<code>y + 1.6</code>).</li><li><strong>Remove Focus Target:</strong> Clears the target and returns to per-keyframe rotation.</li></ul><div class="callout info"><strong>Note:</strong> While Focus Target is active, saved keyframe rotations (<code>rx, ry</code>) are ignored.</div>
<h2>2. Live Particle Preview</h2><p>When playback is inactive, preview particles render every <strong>10 ticks (0.5 seconds)</strong>:</p><div class="table-wrap"><table><thead><tr><th>Element</th><th>Particle ID</th><th>Display</th></tr></thead><tbody><tr><td>Focus Target</td><td><code>minecraft:villager_happy</code></td><td>Green marker at the focus point.</td></tr><tr><td>Keyframes</td><td><code>minecraft:heart_particle</code></td><td>Marker at every saved point.</td></tr><tr><td>Spline Path</td><td><code>minecraft:basic_flame_particle</code></td><td>10 curve markers between each consecutive pair when at least two points exist.</td></tr></tbody></table></div><p>All preview particles stop while a cinematic is playing so they do not appear in footage.</p>\`,
      contentId: \`<h2>1. Mode Focus Target</h2><p>Saat Focus OFF, rotasi kamera disambungkan antar-keyframe. Saat Focus ON, kamera terus mengarah ke satu titik 3D <code>facingLocation</code> selama penerbangan, cocok untuk shot orbit bangunan, patung, NPC, dan landmark.</p><ul><li><strong>Set Focus Target (Here):</strong> Menetapkan target pada posisi setinggi mata (<code>y + 1.6</code>).</li><li><strong>Remove Focus Target:</strong> Menghapus target dan mengembalikan rotasi per-keyframe.</li></ul><div class="callout info"><strong>Catatan:</strong> Saat Focus Target aktif, rotasi keyframe tersimpan (<code>rx, ry</code>) diabaikan.</div>
<h2>2. Pratinjau Partikel Langsung</h2><p>Saat tidak ada pemutaran, partikel pratinjau muncul setiap <strong>10 tick (0,5 detik)</strong>:</p><div class="table-wrap"><table><thead><tr><th>Elemen</th><th>ID Partikel</th><th>Tampilan</th></tr></thead><tbody><tr><td>Focus Target</td><td><code>minecraft:villager_happy</code></td><td>Penanda hijau pada titik fokus.</td></tr><tr><td>Keyframe</td><td><code>minecraft:heart_particle</code></td><td>Penanda di setiap titik tersimpan.</td></tr><tr><td>Jalur Spline</td><td><code>minecraft:basic_flame_particle</code></td><td>10 penanda kurva di antara setiap pasangan titik berurutan jika minimal dua titik tersedia.</td></tr></tbody></table></div><p>Semua partikel pratinjau berhenti saat sinematik diputar agar tidak masuk ke rekaman.</p>\`
    },
    {
      id: "settings-playback",
      catEn: "Camera & Visuals", catId: "Kamera & Visual",
      titleEn: "Duration Settings, Playback & Camera Math", titleId: "Pengaturan Durasi, Pemutaran & Logika Kamera",
      leadEn: "Configure duration and understand automatic playback behavior and Catmull-Rom interpolation.",
      leadId: "Atur durasi dan pahami perilaku otomatis saat pemutaran serta interpolasi Catmull-Rom.",
      contentEn: \`<h2>1. Total Duration</h2><ul><li>Default: <code>10</code> seconds.</li><li>Decimal values are supported, such as <code>10.5</code>.</li><li>Non-numeric values or values <code>≤ 0</code> show <code>Invalid number.</code> and keep the previous value.</li><li>Playback uses <code>Math.floor(duration × 20)</code> ticks. If ticks are less than or equal to the number of segments, playback stops with <code>Duration too short.</code></li></ul>
<h2>2. Automatic Playback Sequence</h2><ol><li><strong>Start:</strong> Hides coordinates and command feedback, switches to Spectator, and disables camera/movement input. It sets <code>showcoordinates</code>, <code>sendcommandfeedback</code>, and <code>commandblockoutput</code> to false.</li><li><strong>Camera Flight:</strong> Updates <code>minecraft:free</code> camera position and rotation every tick, distributing time evenly across segments.</li><li><strong>Finish:</strong> Runs <code>camera.clear()</code>, restores camera and movement input, turns the listed gamerules back on, and always switches the player to <strong>Creative</strong>.</li></ol><div class="callout warn"><strong>Important:</strong> Playback completion always sets gamemode to Creative and sets <code>showcoordinates</code>, <code>sendcommandfeedback</code>, and <code>commandblockoutput</code> to true.</div>
<h2>3. Interpolation</h2><ul><li><strong>Position:</strong> Cubic Catmull-Rom spline through keyframes, with clamped endpoint controls.</li><li><strong>Pitch:</strong> Linear interpolation (<code>lerp</code>) when Focus is OFF.</li><li><strong>Yaw:</strong> Shortest-path angular interpolation (<code>lerpRot</code>) wrapped between -180° and +180°.</li></ul>\`,
      contentId: \`<h2>1. Total Duration</h2><ul><li>Bawaan: <code>10</code> detik.</li><li>Mendukung angka desimal, misalnya <code>10.5</code>.</li><li>Input bukan angka atau <code>≤ 0</code> menampilkan <code>Invalid number.</code> dan mempertahankan nilai sebelumnya.</li><li>Pemutaran memakai <code>Math.floor(duration × 20)</code> tick. Jika jumlah tick kurang dari atau sama dengan jumlah segmen, pemutaran dihentikan dengan <code>Duration too short.</code></li></ul>
<h2>2. Tahapan Otomatis Pemutaran</h2><ol><li><strong>Mulai:</strong> Menyembunyikan koordinat dan feedback command, mengubah mode ke Spectator, serta mengunci input kamera/pergerakan. Gamerule <code>showcoordinates</code>, <code>sendcommandfeedback</code>, dan <code>commandblockoutput</code> dimatikan.</li><li><strong>Pergerakan Kamera:</strong> Memperbarui posisi dan rotasi kamera <code>minecraft:free</code> setiap tick dengan pembagian waktu merata di setiap segmen.</li><li><strong>Selesai:</strong> Menjalankan <code>camera.clear()</code>, memulihkan input kamera dan pergerakan, menyalakan kembali gamerule, dan selalu mengubah gamemode ke <strong>Creative</strong>.</li></ol><div class="callout warn"><strong>Penting:</strong> Setelah pemutaran selesai, gamemode selalu menjadi Creative dan <code>showcoordinates</code>, <code>sendcommandfeedback</code>, serta <code>commandblockoutput</code> diatur kembali ke true.</div>
<h2>3. Interpolasi</h2><ul><li><strong>Posisi:</strong> Kurva kubik Catmull-Rom melalui keyframe dengan kontrol titik ujung yang dibatasi.</li><li><strong>Pitch:</strong> Interpolasi linear (<code>lerp</code>) saat Focus OFF.</li><li><strong>Yaw:</strong> Interpolasi sudut terpendek (<code>lerpRot</code>) dalam rentang -180° hingga +180°.</li></ul>\`
    },
    {
      id: "troubleshooting-reference",
      catEn: "Reference", catId: "Referensi",
      titleEn: "Messages, Sounds & Troubleshooting", titleId: "Pesan, Suara & Solusi Kendala",
      leadEn: "Reference for status messages, sound effects, recovery commands, and technical requirements.",
      leadId: "Referensi pesan status, efek suara, perintah pemulihan, dan persyaratan teknis.",
      contentEn: \`<h2>1. In-Game Messages</h2><div class="table-wrap"><table><thead><tr><th>Message</th><th>Meaning / Solution</th></tr></thead><tbody>
<tr><td><code>Point N added.</code></td><td>Keyframe saved. Add at least two points to play.</td></tr><tr><td><code>Point N updated.</code></td><td>Selected keyframe now uses your current position and rotation.</td></tr><tr><td><code>Point N deleted.</code></td><td>Selected keyframe removed.</td></tr><tr><td><code>Focus set.</code> / <code>Focus removed.</code></td><td>Focus Target enabled or cleared.</td></tr><tr><td><code>Saved: Xs</code></td><td>Total Duration saved.</td></tr><tr><td><code>Cleared.</code></td><td>All keyframes and Focus Target removed.</td></tr><tr><td><code>Action!</code> / <code>Cut!</code></td><td>Playback started / completed.</td></tr><tr><td><code>Need at least 2 points!</code></td><td>Add at least two keyframes.</td></tr><tr><td><code>No keyframes to edit.</code></td><td>Add a keyframe before opening the editor.</td></tr><tr><td><code>Invalid number.</code></td><td>Enter a positive number, such as 10 or 10.5.</td></tr><tr><td><code>Duration too short.</code></td><td>Increase Total Duration.</td></tr><tr><td><code>Error: Beta APIs required.</code></td><td>Enable Beta APIs in World Experiments and use Bedrock 1.21.0+.</td></tr>
</tbody></table></div>
<h2>2. Sound Effects</h2><ul><li><code>random.orb</code> — adding a keyframe.</li><li><code>mob.endermen.portal</code> — teleporting to a keyframe.</li></ul>
<h2>3. Stuck Camera or Movement Recovery</h2><p>Use the Cinemato item again to run automatic unlock commands, or run these manually:</p><pre><code>/camera @s clear
/inputpermission set @s camera enabled
/inputpermission set @s movement enabled</code></pre>
<h2>4. Technical Summary</h2><div class="table-wrap"><table><thead><tr><th>Property</th><th>Value</th></tr></thead><tbody><tr><td>Creator</td><td>Heraclaus</td></tr><tr><td>Version</td><td><code>1.0.0</code></td></tr><tr><td>Min Engine</td><td><code>1.21.0</code></td></tr><tr><td>Behavior Pack</td><td><code>Cinemato Studio Bp</code></td></tr><tr><td>Resource Pack</td><td><code>Cinemato Studio Rp</code></td></tr><tr><td>Item Identifier</td><td><code>as:cinemato</code></td></tr><tr><td>Script Modules</td><td><code>@minecraft/server</code> (beta), <code>@minecraft/server-ui</code> (beta)</td></tr></tbody></table></div>\`,
      contentId: \`<h2>1. Pesan di Dalam Game</h2><div class="table-wrap"><table><thead><tr><th>Pesan</th><th>Arti / Solusi</th></tr></thead><tbody>
<tr><td><code>Point N added.</code></td><td>Keyframe tersimpan. Tambahkan minimal dua titik untuk memutar.</td></tr><tr><td><code>Point N updated.</code></td><td>Keyframe terpilih memakai posisi dan rotasi terkinimu.</td></tr><tr><td><code>Point N deleted.</code></td><td>Keyframe terpilih dihapus.</td></tr><tr><td><code>Focus set.</code> / <code>Focus removed.</code></td><td>Focus Target diaktifkan atau dihapus.</td></tr><tr><td><code>Saved: Xs</code></td><td>Total Duration tersimpan.</td></tr><tr><td><code>Cleared.</code></td><td>Semua keyframe dan Focus Target dihapus.</td></tr><tr><td><code>Action!</code> / <code>Cut!</code></td><td>Pemutaran dimulai / selesai.</td></tr><tr><td><code>Need at least 2 points!</code></td><td>Tambahkan minimal dua keyframe.</td></tr><tr><td><code>No keyframes to edit.</code></td><td>Tambahkan keyframe sebelum membuka editor.</td></tr><tr><td><code>Invalid number.</code></td><td>Masukkan angka positif, misalnya 10 atau 10.5.</td></tr><tr><td><code>Duration too short.</code></td><td>Naikkan Total Duration.</td></tr><tr><td><code>Error: Beta APIs required.</code></td><td>Aktifkan Beta APIs di World Experiments dan gunakan Bedrock 1.21.0+.</td></tr>
</tbody></table></div>
<h2>2. Efek Suara</h2><ul><li><code>random.orb</code> — saat menambahkan keyframe.</li><li><code>mob.endermen.portal</code> — saat teleport ke keyframe.</li></ul>
<h2>3. Pemulihan Kamera atau Gerakan Terkunci</h2><p>Gunakan kembali item Cinemato untuk menjalankan perintah unlock otomatis, atau jalankan perintah ini secara manual:</p><pre><code>/camera @s clear
/inputpermission set @s camera enabled
/inputpermission set @s movement enabled</code></pre>
<h2>4. Ringkasan Teknis</h2><div class="table-wrap"><table><thead><tr><th>Properti</th><th>Nilai</th></tr></thead><tbody><tr><td>Pembuat</td><td>Heraclaus</td></tr><tr><td>Versi</td><td><code>1.0.0</code></td></tr><tr><td>Min Engine</td><td><code>1.21.0</code></td></tr><tr><td>Behavior Pack</td><td><code>Cinemato Studio Bp</code></td></tr><tr><td>Resource Pack</td><td><code>Cinemato Studio Rp</code></td></tr><tr><td>Identifier Item</td><td><code>as:cinemato</code></td></tr><tr><td>Modul Script</td><td><code>@minecraft/server</code> (beta), <code>@minecraft/server-ui</code> (beta)</td></tr></tbody></table></div>\`
    }
  ]
});
