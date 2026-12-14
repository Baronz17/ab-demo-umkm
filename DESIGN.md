# DESIGN.md — Sistem Desain Portfolio Demo UMKM & Seller Online

Dokumen ini menjadi pegangan arah desain untuk seluruh halaman demo di `demo.ab-developer.web.id` (`/demos`).

---

## 1. Arah Visual & Referensi

- **Sintesis Referensi:**
  - **Trello Home Structure (`trello.com/home`):** navbar putih penuh dengan CTA kanan menyatu, announcement strip lembut, split hero dengan form preview instan + mockup smartphone, tab fitur interaktif 3-panel, dan pita kontras biru dongker (`#091E42`).
  - **Claude Editorial Warmth** (`awesome-design-md/claude`): kanvas krem hangat (`#FAF7F2`) untuk katalog UMKM serta aksen terakota yang ramah dan membumi untuk produk lokal.
  - **Airbnb Marketplace Clarity** (`awesome-design-md/airbnb`): katalog produk berbasis foto nyata yang menggugah, jarak antar elemen yang lega, dan kartu berbingkai halus agar produk menjadi pusat perhatian.
  - **Mercury Fintech Ledger** (`awesome-design-md/mercury`): kejelasan angka tabular (`tabular-nums`), hierarki nominal yang tenang, dan pemisahan permukaan kartu pada aplikasi Rekap Kas.
  - **Dapur Nusantara 9:16 Mobile Catalog**: alur belanja mobile-first 9:16, banner promo geser, filter kategori horizontal, grid 2 kolom, bottom sheet detail produk, bar keranjang melayang, dan pratinjau pesan WhatsApp otomatis.
- **Prinsip Taste-Skill & Antislop:**
  - Foto produk nyata berlisensi terbuka dengan kredit satu baris di footer (tanpa angka rating/terjual rekaan).
  - Tidak ada em dash (`—`), tidak ada blokir zoom, tidak ada skrip pihak ketiga yang memblokir render di `<head>`, dan tidak ada ikon emoji dekoratif di judul/tombol.

---

## 2. Design Read & Tiga Dial per Halaman

1. **Hub Portfolio & Generator Link (`index.html`)**
   > Reading this as: modern SaaS-grade landing and interactive demo hub for Indonesian UMKM and online sellers, in a Trello-inspired clean high-contrast layout (crisp white topbar + flush CTA, announcement strip, split hero with inline instant-preview input & live smartphone showcase, interactive 3-tab feature switcher, deep-navy customization band, prospect link generator, honest 2-package scope, compact navy footer), dial `ENERGY 2 / RHYTHM 3 / MOTION 2`.
2. **Demo 1: Katalog Produk & Order WA (`katalog-wa/index.html`)**
   > Reading this as: 9:16 mobile-first UMKM catalog and WhatsApp order app for end buyers and business prospects, in a warm photography-led marketplace style, dial `ENERGY 2 / RHYTHM 2 / MOTION 2`.
3. **Demo 2: Mini Rekap Order & Kas Mikro (`rekap-kas/index.html`)**
   > Reading this as: crisp micro-business cashbook, HPP margin simulator, and WhatsApp closing report web app aligned with the AB Demo Trello-inspired product suite (cool canvas, deep-navy balance hero card, Biru Modern default accent), dial `ENERGY 2 / RHYTHM 2 / MOTION 1`.

---

## 3. Token Warna & Verifikasi Kontras WCAG AA (>= 4.5:1)

### Permukaan Netral (`warm` untuk Katalog Kuliner, `cool` untuk Hub Home & Rekap Kas)
- **Mode Terang `warm` (`katalog-wa`):**
  - `--bg`: `#FAF7F2` | `--surface`: `#FFFFFF` | `--surface-alt`: `#F2ECE2` | `--text`: `#1C1917` (16.37:1) | `--text-muted`: `#57534E` (7.14:1) | `--border`: `#E5DDD0`
- **Mode Terang `cool` (`index.html`, `rekap-kas` / `data-surface-style="cool"`):**
  - `--bg`: `#F4F5F7` | `--surface`: `#FFFFFF` | `--surface-alt`: `#EBECF0` | `--text`: `#091E42` (15.09:1) | `--text-muted`: `#42526E` (7.23:1) | `--border`: `#DFE1E6`
- **Mode Gelap `warm` & `cool`:**
  - `warm`: `--bg`: `#161514`, `--surface`: `#22201E`, `--surface-alt`: `#2D2A27`, `--text`: `#F5F4F0`, `--text-muted`: `#B8B2A9`, `--border`: `#3B3733`
  - `cool`: `--bg`: `#0F172A`, `--surface`: `#172033`, `--surface-alt`: `#23304A`, `--text`: `#F8FAFC`, `--text-muted`: `#CBD5E1`, `--border`: `#334155`

### 6 Preset Aksen Terkurasi (Wajib Lolos AA di Kedua Mode)

| ID Preset | Nama | Light Accent | Light Hover | Light Soft | Dark Accent | Dark Hover | Dark Soft |
|---|---|---|---|---|---|---|---|
| `biru` | Biru Modern | `#0052CC` | `#0747A6` | `#E9F2FF` | `#60A5FA` | `#93C5FD` | `#172554` |
| `terakota` | Terakota Nusantara | `#B84323` | `#98351A` | `#FDF2EE` | `#EE8667` | `#F39D83` | `#351F19` |
| `zamrud` | Zamrud Organik | `#166534` | `#115029` | `#ECFDF5` | `#4ADE80` | `#6EE79A` | `#152E20` |
| `espresso` | Kopi Espresso | `#733D20` | `#582D16` | `#FBF3EC` | `#E0A46D` | `#EBB889` | `#302218` |
| `sambal` | Merah Sambal | `#B91C1C` | `#991B1B` | `#FEF2F2` | `#F87171` | `#FCA5A5` | `#361C1C` |
| `teal` | Teal Segar | `#0F6674` | `#0B4F5A` | `#ECFAFC` | `#2DD4BF` | `#5EEAD4` | `#132E2D` |

Alias kompatibilitas URL: `indigo` (`#3B4CCA` / `#93A0FA`) tetap didukung untuk link lama `?tema=indigo`.

Untuk warna bebas (`<input type="color">`), `theme-engine.js` menghitung luminansi relatif WCAG 2.x secara otomatis untuk menentukan `--accent-ink` (`#FFFFFF` atau `#141413`) serta `--accent-text` agar teks harga/tautan di atas permukaan kartu selalu minimal `4.6:1`.

---

## 4. Tipografi & Alasan Keputusan Utama (R-31)

- **Tipografi Tunggal (`Plus Jakarta Sans`, Tokotype Studio, Google Fonts):** dipakai seragam di seluruh halaman (judul, subjudul, kartu produk, modal, hingga angka `tabular-nums`) dengan bobot `700/800` dan tracking rapat `-0.02em` pada judul agar tampilan selaras dan sangat terbaca di layar HP.
- **Keputusan Warna & Aksen:** menggunakan satu aksen aktif pada tombol primer, tab terpilih, dan harga utama; warna hijau WhatsApp hanya dipakai pada tombol kirim WhatsApp agar jalur konversi langsung terlihat.
- **Keputusan Layout & Kartu:** ukuran dan peran kartu dibedakan (kartu Demo 1 lebar penuh dengan pratinjau katalog foto, Demo 2 menampilkan cuplikan antarmuka arus kas) agar hierarki konten jelas tanpa pola grid seragam.
- **Keputusan Motif Identitas:** pola titik tenun/batik halus hanya muncul di kartu promo berlatar aksen pada katalog sebagai penguat identitas Nusantara, bukan di seluruh latar halaman.
- **Keputusan Interaksi Demo:** tombol ganti tema dan ganti foto sementara dirancang langsung di antarmuka agar calon klien UMKM dapat mencoba warna merek dan foto produknya sendiri seketika sebelum memesan.
