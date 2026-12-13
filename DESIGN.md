# DESIGN.md — Sistem Desain Portfolio Demo UMKM & Seller Online

Dokumen ini menjadi pegangan arah desain untuk seluruh halaman demo di `demo.ab-developer.web.id` (`/demos`).

---

## 1. Arah Visual & Referensi

- **Sintesis Referensi:**
  - **Claude Editorial Warmth** (`awesome-design-md/claude`): kanvas krem hangat (`#FAF7F2`), tipografi display serif yang berkarakter (`Fraunces`), dan aksen terakota yang ramah serta membumi untuk produk lokal.
  - **Airbnb Marketplace Clarity** (`awesome-design-md/airbnb`): katalog produk berbasis foto nyata yang menggugah, jarak antar elemen yang lega, dan kartu berbingkai halus agar produk menjadi pusat perhatian.
  - **Mercury Fintech Ledger** (`awesome-design-md/mercury`): kejelasan angka tabular (`tabular-nums`), hierarki nominal yang tenang, dan pemisahan permukaan kartu pada aplikasi Rekap Kas.
  - **Dapur Nusantara 9:16 Mobile Catalog**: alur belanja mobile-first 9:16, banner promo geser, filter kategori horizontal, grid 2 kolom, bottom sheet detail produk, bar keranjang melayang, dan pratinjau pesan WhatsApp otomatis.
- **Prinsip Taste-Skill & Antislop:**
  - Foto produk nyata berlisensi terbuka dengan kredit satu baris di footer (tanpa angka rating/terjual rekaan).
  - Tidak ada em dash (`—`), tidak ada blokir zoom, tidak ada skrip pihak ketiga yang memblokir render di `<head>`, dan tidak ada ikon emoji dekoratif di judul/tombol.

---

## 2. Design Read & Tiga Dial per Halaman

1. **Hub Portfolio & Generator Link (`index.html`)**
   > Reading this as: editorial portfolio hub and prospect link generator for Indonesian UMKM and online sellers, in a warm craft-editorial style, dial `ENERGY 2 / RHYTHM 2 / MOTION 1`.
2. **Demo 1: Katalog Produk & Order WA (`katalog-wa/index.html`)**
   > Reading this as: 9:16 mobile-first UMKM catalog and WhatsApp order app for end buyers and business prospects, in a warm photography-led marketplace style, dial `ENERGY 2 / RHYTHM 2 / MOTION 2`.
3. **Demo 2: Mini Rekap Order & Kas Mikro (`rekap-kas/index.html`)**
   > Reading this as: crisp daily cashflow ledger, HPP calculator, and WhatsApp closing report tool for micro-merchants, in a calm fintech-ledger style, dial `ENERGY 1 / RHYTHM 2 / MOTION 1`.

---

## 3. Token Warna & Verifikasi Kontras WCAG AA (>= 4.5:1)

### Permukaan Netral
- **Mode Terang (`light`):**
  - `--bg`: `#FAF7F2` (krem kertas hangat, mengurangi silau putih polos)
  - `--surface`: `#FFFFFF` (kartu utama agar foto dan teks terbaca tajam)
  - `--surface-alt`: `#F2ECE2` (area sekunder, input lembut, tab pasif)
  - `--text`: `#1C1917` (kontras 16.37:1 di atas `--bg`)
  - `--text-muted`: `#57534E` (kontras 7.14:1 di atas `--bg`, 7.63:1 di atas `--surface`)
  - `--border`: `#E5DDD0`
- **Mode Gelap (`dark`):**
  - `--bg`: `#161514`
  - `--surface`: `#22201E`
  - `--surface-alt`: `#2D2A27`
  - `--text`: `#F5F4F0` (kontras 16.57:1 di atas `--bg`, 14.75:1 di atas `--surface`)
  - `--text-muted`: `#B8B2A9` (kontras 8.67:1 di atas `--bg`, 7.72:1 di atas `--surface`)
  - `--border`: `#3B3733`

### 6 Preset Aksen Terkurasi (Wajib Lolos AA di Kedua Mode)

| ID Preset | Nama | Light Accent | Light Hover | Light Soft | Dark Accent | Dark Hover | Dark Soft |
|---|---|---|---|---|---|---|---|
| `terakota` | Terakota Nusantara | `#B84323` | `#98351A` | `#FDF2EE` | `#EE8667` | `#F39D83` | `#351F19` |
| `zamrud` | Zamrud Organik | `#166534` | `#115029` | `#ECFDF5` | `#4ADE80` | `#6EE79A` | `#152E20` |
| `espresso` | Kopi Espresso | `#733D20` | `#582D16` | `#FBF3EC` | `#E0A46D` | `#EBB889` | `#302218` |
| `indigo` | Indigo Modern | `#3B4CCA` | `#2E3CA8` | `#EEF0FD` | `#93A0FA` | `#ADB7FC` | `#1E213C` |
| `sambal` | Merah Sambal | `#B91C1C` | `#991B1B` | `#FEF2F2` | `#F87171` | `#FCA5A5` | `#361C1C` |
| `teal` | Teal Segar | `#0F6674` | `#0B4F5A` | `#ECFAFC` | `#2DD4BF` | `#5EEAD4` | `#132E2D` |

Untuk warna bebas (`<input type="color">`), `theme-engine.js` menghitung luminansi relatif WCAG 2.x secara otomatis untuk menentukan `--accent-ink` (`#FFFFFF` atau `#141413`) serta `--accent-text` agar teks harga/tautan di atas permukaan kartu selalu minimal `4.6:1`.

---

## 4. Tipografi & Alasan Keputusan Utama (R-31)

- **Display (`Fraunces`, Google Fonts):** serif lembut berkarakter kerajinan/kuliner Indonesia yang memberi kepribadian khas dibanding sans-serif generik.
- **UI & Body (`Plus Jakarta Sans`, Google Fonts):** sangat terbaca di layar HP untuk Bahasa Indonesia dan mendukung angka sejajar (`tabular-nums`) pada harga serta nominal kas.
- **Keputusan Warna & Aksen:** menggunakan satu aksen aktif pada tombol primer, tab terpilih, dan harga utama; warna hijau WhatsApp hanya dipakai pada tombol kirim WhatsApp agar jalur konversi langsung terlihat.
- **Keputusan Layout & Kartu:** ukuran dan peran kartu dibedakan (kartu Demo 1 lebar penuh dengan pratinjau katalog foto, Demo 2 menampilkan cuplikan antarmuka arus kas) agar hierarki konten jelas tanpa pola grid seragam.
- **Keputusan Motif Identitas:** pola titik tenun/batik halus hanya muncul di kartu promo berlatar aksen pada katalog sebagai penguat identitas Nusantara, bukan di seluruh latar halaman.
- **Keputusan Interaksi Demo:** tombol ganti tema dan ganti foto sementara dirancang langsung di antarmuka agar calon klien UMKM dapat mencoba warna merek dan foto produknya sendiri seketika sebelum memesan.
