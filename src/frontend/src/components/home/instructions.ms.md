<!-- i18n: translated from instructions.md @a2198fd7adbe; vetted -->
# Panduan Mula

TraceX Litar Broad memaparkan boardview dan schematic PDF secara bersebelahan.
Klik mana-mana bahagian untuk membuka. Tekan **?** untuk melihat senarai pintasan papan kekunci.

<!-- docker-only -->
## Jalankan dalam Docker (disyorkan)

TraceX Litar Broad direka untuk dijalankan dalam kontena Docker pada NAS atau
komputer kerja. Ia mengimbas folder papan litar yang dipasang (mounted) dan
membina perpustakaan bagi setiap boardview dan PDF yang ditemui secara automatik.

- **`/library`** — pasang folder fail papan litar anda di sini (mod baca sahaja sudah mencukupi).
  Setiap subfolder akan menjadi satu kumpulan dalam Perpustakaan. Anda boleh memasang
  beberapa folder, contohnya `/path/MacBooks:/library/MacBooks:ro`.
- **`/data`** — boleh tulis. Fail yang anda seret ke dalam aplikasi disimpan di sini
  dan kekal walaupun selepas dimulakan semula.
- Buka port hos dalam pelayar web. Lawatan pertama akan meminta anda mengindeks
  perpustakaan; selepas itu, tandakan **Imbas semula setiap kali bermula** di Tetapan ▸ Perpustakaan,
  atau tekan **Imbas sekarang** apabila fail baharu ditambah.
- Perpustakaan juga boleh menyegerakkan kongsi WebDAV atau CopyParty jarak jauh mengikut
  jadual (Tetapan ▸ Perpustakaan).

Anda juga boleh menjalankannya daripada kod sumber, tetapi perpustakaan terindeks
adalah kelebihan utama versi Docker.

<!-- /docker-only -->

## Buka fail

- Seret fail papan litar ke mana-mana bahagian tetingkap ini. Format disokong:
  `.bvr` / `.bv`, `.brd` (OpenBoardView, Cadence Allegro atau EAGLE), `.bdv` / `.asc`,
  `.fz`, `.cae`, `.cad` (GenCAD atau Mentor Neutral), `.pcb` (XZZ), `.tvw`,
  `.pcbdoc` (Altium) dan `.kicad_pcb`.
- Seret fail schematic PDF juga. Ia akan dibuka dalam panel sebelah dan boleh dipautkan ke papan litar.
- Tiada seret-dan-lepas (tablet, telefon)? Gunakan butang **Buka** di bar alat.
  Pilih fail boardview dan PDF serentak untuk membuka kedua-duanya.
- **⌘O** / **⌘P** membuka pemilih fail yang sama.
<!-- docker-only -->
- Dalam Docker, buka tab **Perpustakaan** dan klik mana-mana papan litar.
<!-- /docker-only -->

<!-- docker-only -->
## Perpustakaan

Tab **Perpustakaan** di bar sisi ialah tempat pengindeksan Docker berfungsi sepenuhnya.

- Dua indeks mengikut turutan. **Indeks fail** mengimbas folder yang dipasang dan membina
  senarai boardview serta PDF (~200 fail sesaat). **Indeks teks PDF** kemudian mengekstrak
  teks setiap schematic untuk carian teks penuh di latar belakang secara automatik.
- **Pemautan** memadankan setiap papan dengan schematic mengikut nama, nombor papan,
  persamaan atau satu-satunya PDF dalam folder. Peraturan boleh diubah di Tetapan ▸ Perpustakaan.
- **No. Papan** mengumpulkan semua fail mengikut nombor papan dan model. Salinan yang sama
  di folder berlainan hanya dipaparkan sekali.
- **PDF** mencari teks penuh merentasi semua schematic yang telah diindeks. Taip nama komponen
  atau nilai untuk terus melompat ke halaman berkaitan. Tandakan PDF sebagai **donor** untuk rujukan.
- **Folder** melayari pangkalan data terindeks atau sistem fail secara langsung.

<!-- /docker-only -->

## Pautkan boardview dan PDF

- Klik butang **∞** pada tab boardview atau tab PDF untuk memautkannya. Setelah dipautkan,
  mengklik komponen pada papan akan melompat ke schematic secara automatik.
  **⇶ Ikut PDF** menghidupkan atau mematikan ciri ini.
- Dua fail PDF juga boleh dipautkan dengan cara yang sama untuk melompat antara helaian mengikut designator.

## Dalam tab papan litar

Butang tindanan kecil mengawal papan yang sedang aktif:

- **☰** membuka panel dalam tab: **Info**, **Lapisan**, **Carian**, **Semakan** dan **Senarai Kerja**.
- **⇶** Ikut PDF, tukar geser/zum, zum muat, info terapung, **◐** malapkan pilihan,
  garisan net, dan bayangan komponen bahagian belakang.
- Klik kanan komponen: sembunyi, hantar ke belakang, salin, cari dalam PDF, tambah ke
  senarai kerja. Bacaan diode dan voltan **OpenBoardData** dipaparkan apabila tersedia.
- **Shift+klik** komponen untuk menambahnya ke **Senarai Kerja** bagi menyimpan tanda dan
  nota pembaikan.

## Navigasi

- **Seret** dan **tatal** untuk geser dan zum. Ubah tetapan di *Tetapan pantas* di bawah,
  atau klik **Tetapkan dengan gerak isyarat**.
- **Cubit (pinch)** sentiasa zum. **Tatal dua jari** berfungsi sama seperti roda tetikus.
- **Space** menterbalikkan lapisan atas dan bawah. Klik pin atau komponen untuk menyerlahkan net.
- Dalam **PDF**, butang di sebelah anak panah halaman memutar halaman, mencerminkan, dan
  menukar mod satu halaman atau tatal berterusan.

### Kekunci gaya permainan

- **W / A / S / D** geser, **Q / E** putar 90°, **Shift+W / Shift+S** zum,
  **`~`** (kekunci kiri `1`) buka/tutup bar sisi Perpustakaan.
- **?** membuka senarai pintasan penuh.

## Tip

- Buka beberapa papan litar serentak. Setiap satu mempunyai tab sendiri — seret tab untuk membahagikan paparan.
- Papan dipadankan dengan pangkalan data rujukan terbina dalam dan dicache dalam IndexedDB untuk buka semula yang pantas.
- Tera air (watermark) kedai pada PDF schematic boleh ditapis keluar (Tetapan ▸ PDF).
- Sandarkan folder `/data` anda secara berkala kerana ia menyimpan fail muat naik, metadata perpustakaan, pautan dan senarai kerja pembaikan.

## Lesen & Atribusi

TraceX Litar Broad ialah perisian bebas di bawah lesen **GNU AGPL-3.0**, dibina
berasaskan projek sumber terbuka termasuk BoardRipper dan OpenBoardView.
