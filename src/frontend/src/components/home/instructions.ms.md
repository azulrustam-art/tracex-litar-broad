<!-- i18n: translated from instructions.md @a2198fd7adbe; vetted -->
# Panduan Mula

TraceX Litar Broad papar boardview dan schematic PDF side by side.
Klik mana-mana section untuk buka. Tekan **?** untuk list keyboard shortcut.

<!-- docker-only -->
## Run dalam Docker (disyorkan)

TraceX Litar Broad dibuat untuk run dalam container Docker pada NAS atau
workstation. Ia auto-scan folder board yang di-mount dan bina library
untuk semua boardview & PDF yang dijumpai.

- **`/library`** — mount folder board anda di sini (read-only pun okay).
  Setiap subfolder jadi satu group dalam Library. Boleh mount beberapa
  folder, contoh `/path/MacBooks:/library/MacBooks:ro`.
- **`/data`** — writable. Fail yang anda drag masuk ke app disimpan di sini
  dan kekal walaupun lepas restart.
- Buka host port di browser. First visit akan minta index library; lepas tu,
  tick **Re-index setiap kali start** di Settings ▸ Library, atau tekan
  **Scan sekarang** bila tambah fail baru.
- Library juga boleh sync share WebDAV atau CopyParty ikut jadual
  (Settings ▸ Library).

Boleh juga run dari source code, tapi library auto-index ialah sebab utama
guna versi Docker.

<!-- /docker-only -->

## Buka fail

- Drag fail board ke mana-mana dalam window ini. Format disokong:
  `.bvr` / `.bv`, `.brd` (OpenBoardView, Cadence Allegro atau EAGLE), `.bdv` / `.asc`,
  `.fz`, `.cae`, `.cad` (GenCAD atau Mentor Neutral), `.pcb` (XZZ), `.tvw`,
  `.pcbdoc` (Altium) dan `.kicad_pcb`.
- Drag schematic PDF sekali. Ia buka di side panel dan boleh link ke board.
- Tak ada drag and drop (tablet, phone)? Guna butang **Buka** di toolbar.
  Pilih board & PDF serentak supaya dua-dua terus buka.
- **⌘O** / **⌘P** buka file picker yang sama.
<!-- docker-only -->
- Dalam Docker, buka tab **Library** dan klik mana-mana board.
<!-- /docker-only -->

<!-- docker-only -->
## Library

Tab **Library** di sidebar ialah tempat indexing Docker jalan sepenuhnya.

- Dua index ikut turutan. **File index** scan folder yang di-mount dan bina
  list boardview & PDF (~200 fail/saat). **PDF text index** lepas tu extract
  teks setiap schematic untuk full-text search di background.
- **Linking** padankan setiap board dengan schematic ikut nama, nombor board,
  persamaan atau satu-satunya PDF dalam folder. Rule boleh edit di Settings ▸ Library.
- **Board #** group semua fail ikut nombor board & model. Copy yang sama
  di folder berlainan hanya dipaparkan sekali.
- **PDF** buat full-text search merentasi semua schematic yang indexed. Taip
  nama part atau value untuk terus jump ke page berkaitan. Mark PDF sebagai **donor** untuk rujukan.
- **Folder** browse database indexed atau filesystem secara live.

<!-- /docker-only -->

## Link board dan PDF

- Klik butang **∞** pada tab board atau tab PDF untuk link dua-dua. Bila dah
  linked, klik part pada board terus jump ke schematic.
  **⇶ PDF follow** on/off kan fungsi ini.
- Dua PDF juga boleh link cara sama untuk jump antara sheet ikut designator.

## Dalam tab board

Button overlay kecil kawal board yang aktif:

- **☰** buka panel dalam tab: **Info**, **Layer**, **Search**, **Revision** dan **Worklist**.
- **⇶** PDF follow, swap pan/zoom, zoom to fit, hover info, **◐** dim pilihan,
  net line, dan ghost part bahagian belakang.
- Right-click part: hide, send to back, copy, search dalam PDF, tambah ke
  worklist. Bacaan diode & voltage **OpenBoardData** muncul bila ada.
- **Shift+klik** part untuk tambah ke **Worklist** bagi simpan tanda &
  nota repair.

## Navigasi

- **Drag** dan **scroll** untuk pan & zoom. Tukar setting di *Quick Settings*
  di bawah, atau klik **Set ikut gesture**.
- **Pinch** sentiasa zoom. **Scroll dua jari** sama macam mouse wheel.
- **Space** flip side atas dan bawah. Klik pin atau part untuk highlight net.
- Dalam **PDF**, button sebelah arrow page rotate page, mirror, dan tukar
  mode single-page atau continuous scroll.

### Kekunci style game

- **W / A / S / D** pan, **Q / E** rotate 90°, **Shift+W / Shift+S** zoom,
  **`~`** (kekunci kiri `1`) toggle sidebar Library.
- **?** buka list full shortcut.

## Tip

- Buka beberapa board serentak. Setiap satu ada tab sendiri — drag tab untuk split view.
- Board dipadankan dengan reference database terbina dalam dan di-cache dalam IndexedDB supaya buka semula laju.
- Watermark kedai dalam PDF schematic boleh di-filter keluar (Settings ▸ PDF).
- Backup folder `/data` secara berkala sebab ia simpan fail upload, metadata library, link & worklist repair.

## Lesen & Atribusi

TraceX Litar Broad ialah software percuma di bawah lesen **GNU AGPL-3.0**, dibina
atas projek open-source termasuk BoardRipper dan OpenBoardView.
