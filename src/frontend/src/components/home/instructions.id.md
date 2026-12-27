<!-- i18n: translated from instructions.md @a2198fd7adbe; vetted -->
# Panduan Memulai

TraceX Litar Broad menampilkan boardview dan skematik PDF secara berdampingan.
Klik bagian mana saja untuk membuka. Tekan **?** untuk melihat daftar pintasan keyboard.

<!-- docker-only -->
## Jalankan di Docker (disarankan)

TraceX Litar Broad dirancang untuk dijalankan dalam kontainer Docker pada NAS atau
workstation. Aplikasi ini memindai folder board yang di-mount dan membangun pustaka
untuk setiap boardview dan PDF yang ditemukan secara otomatis.

- **`/library`** — mount folder file board Anda di sini (mode baca saja sudah cukup).
  Setiap subfolder menjadi satu grup di Pustaka. Anda bisa me-mount beberapa folder,
  misalnya `/path/MacBooks:/library/MacBooks:ro`.
- **`/data`** — dapat ditulis. File yang diseret ke aplikasi disimpan di sini dan tetap
  ada setelah restart.
- Buka port host di browser. Kunjungan pertama akan meminta Anda mengindeks pustaka;
  setelah itu, centang **Indeks ulang setiap mulai** di Pengaturan ▸ Pustaka, atau tekan
  **Pindai sekarang** saat ada file baru.
- Pustaka juga dapat menyinkronkan share WebDAV atau CopyParty secara terjadwal
  (Pengaturan ▸ Pustaka).

Anda juga bisa menjalankannya dari kode sumber, tetapi pustaka terindeks adalah alasan
utama menggunakan versi Docker.

<!-- /docker-only -->

## Buka file

- Seret file board ke bagian mana saja di jendela ini. Format yang didukung:
  `.bvr` / `.bv`, `.brd` (OpenBoardView, Cadence Allegro atau EAGLE), `.bdv` / `.asc`,
  `.fz`, `.cae`, `.cad` (GenCAD atau Mentor Neutral), `.pcb` (XZZ), `.tvw`,
  `.pcbdoc` (Altium) dan `.kicad_pcb`.
- Seret file skematik PDF juga. File akan terbuka di panel samping dan tertaut ke board.
- Tidak ada seret-dan-lepas (tablet, ponsel)? Gunakan tombol **Buka** di toolbar.
  Pilih file board dan PDF bersamaan agar keduanya langsung terbuka.
- **⌘O** / **⌘P** membuka pemilih file yang sama.
<!-- docker-only -->
- Di Docker, buka tab **Pustaka** dan klik board mana saja.
<!-- /docker-only -->

<!-- docker-only -->
## Pustaka

Tab **Pustaka** di sidebar adalah tempat pengindeksan Docker bekerja sepenuhnya.

- Dua indeks secara berurutan. **Indeks file** memindai folder yang di-mount dan membuat
  daftar boardview serta PDF (~200 file per detik). **Indeks teks PDF** lalu mengekstrak
  teks setiap skematik untuk pencarian teks penuh di latar belakang secara otomatis.
- **Penautan** mencocokkan setiap board dengan skematik berdasarkan nama, nomor board,
  kemiripan, atau satu-satunya PDF di dalam folder. Aturan dapat diubah di Pengaturan ▸ Pustaka.
- **No. Board** mengelompokkan semua file berdasarkan nomor board dan model. Salinan identik
  di folder berbeda hanya ditampilkan sekali.
- **PDF** melakukan pencarian teks penuh di seluruh skematik yang sudah diindeks. Ketik nama
  komponen atau nilai untuk langsung lompat ke halaman terkait. Tandai PDF sebagai **donor** sebagai referensi.
- **Folder** menjelajahi database terindeks atau sistem file secara langsung.

<!-- /docker-only -->

## Tautkan boardview dan PDF

- Klik tombol **∞** pada tab board atau tab PDF untuk menautkannya. Setelah tertaut,
  mengklik komponen pada board akan langsung melompat ke skematik.
  **⇶ Ikuti PDF** mengaktifkan atau menonaktifkan fitur ini.
- Dua file PDF juga dapat ditautkan dengan cara yang sama untuk berpindah lembar berdasarkan designator.

## Di dalam tab board

Tombol overlay kecil mengontrol board yang sedang aktif:

- **☰** membuka panel dalam tab: **Info**, **Layer**, **Cari**, **Revisi**, dan **Daftar Kerja**.
- **⇶** Ikuti PDF, tukar geser/zoom, zoom pas, info hover, **◐** redupkan pilihan,
  garis net, dan bayangan komponen sisi belakang.
- Klik kanan komponen: sembunyikan, kirim ke belakang, salin, cari di PDF, tambahkan ke
  daftar kerja. Pembacaan dioda dan tegangan **OpenBoardData** muncul saat tersedia.
- **Shift+klik** komponen untuk menambahkan ke **Daftar Kerja** guna menyimpan tanda dan
  catatan perbaikan.

## Navigasi

- **Seret** dan **gulir** untuk menggeser dan zoom. Ubah pengaturan di *Pengaturan Cepat*
  di bawah, atau klik **Atur dengan gestur**.
- **Cubit (pinch)** selalu zoom. **Gulir dua jari** berfungsi sama seperti roda mouse.
- **Space** membalik sisi atas dan bawah. Klik pin atau komponen untuk menyorot net.
- Di **PDF**, tombol di samping panah halaman memutar halaman, mencerminkan, dan beralih
  antara mode satu halaman atau gulir berkelanjutan.

### Tombol ala game

- **W / A / S / D** geser, **Q / E** putar 90°, **Shift+W / Shift+S** zoom,
  **`~`** (tombol kiri `1`) buka/tutup sidebar Pustaka.
- **?** membuka daftar lengkap pintasan.

## Tips

- Buka beberapa board bersamaan. Masing-masing memiliki tab sendiri — seret tab untuk membagi tampilan.
- Board dicocokkan dengan database referensi bawaan dan di-cache di IndexedDB agar cepat dibuka kembali.
- Watermark toko pada PDF skematik dapat disaring (Pengaturan ▸ PDF).
- Cadangkan folder `/data` secara rutin karena menyimpan file unggahan, metadata pustaka, tautan, dan daftar kerja perbaikan.

## Lisensi & Atribusi

TraceX Litar Broad adalah perangkat lunak gratis di bawah lisensi **GNU AGPL-3.0**, dibangun
di atas proyek open-source termasuk BoardRipper dan OpenBoardView.
