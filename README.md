# Bianglala 3D — gaya Ain Dubai

Bianglala interaktif (Three.js): 48 kabin, rangka truss, penyangga satu sisi.

- **22 mode lampu (termasuk karakter: Senyum, Hati, Kucing, Robot, Ikan, Roket)** — tombol `1`–`9`, `0`, `-`, `=` atau klik di panel
- **Kecepatan putar** 0–6 putaran/menit, jeda, balik arah
- **Waktu**: Pagi, Siang, Sore, Malam (langit, matahari/bulan, kabut; tombol `T`)
- **Alas realistis**: paving bertekstur, air dengan ombak & pantulan, bayangan roda, pagar tepi, lampu taman, pohon palem (kotak "Pantulan air" bisa dimatikan bila HP/laptop berat)
- **Kota realistis**: ±190 gedung dengan fasad jendela kaca (menyala di sore/malam), 5 bentuk (kotak, podium+menara, silinder, mahkota piramida, bertingkat), lampu peringatan merah, daratan kota dengan blok & jalan
- **Gedung lobi** di bawah roda (aula kaca, papan nama, menyala malam hari); poros roda dinaikkan agar kabin tak menyentuh tanah
- **Pengunjung**: 170 orang berjalan di plaza (langkah, ayunan tangan), sebagian antre masuk lobi lalu keluar lagi; bisa dimatikan di panel
- **Panel ramah anak**: tombol bergambar (emoji) dengan tulisan pendek, saklar geser, slider 🐢→🐇, palet warna bulat
- **Warna** lampu, rangka, dan kabin; tempo & kecerahan lampu
- Glow (bloom), kamera berputar otomatis, ganti mode otomatis

Siap pakai: `index.html` memuat `app.js` (hasil bundel, Three.js sudah di dalamnya). Bisa dibuka langsung dengan klik dua kali `index.html`, tanpa server/CDN.

## Jalankan lokal

Klik dua kali `index.html`, atau pakai server: `python3 -m http.server 8000`.

## Edit kode

Sumber ada di `main.js` (+ `vendor/`). Setelah mengubah, bundel ulang:

```bash
npm i -D esbuild
npx esbuild main.js --bundle --minify --format=iife --alias:three=./vendor/three/three.module.js --alias:three/addons=./vendor/three/addons --outfile=app.js
```

## Deploy ke GitHub Pages

```bash
git init
git add .
git commit -m "Bianglala 3D"
git branch -M main
git remote add origin https://github.com/<user>/<repo>.git
git push -u origin main
```

Lalu di GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch → `main` / `(root)`**.
Alamat: `https://<user>.github.io/<repo>/`

## Suara sambutan (ElevenLabs, opsional)

Taruh file audio di `assets/welcome.mp3`. Kalau ada, muncul kotak centang
"Putar suara sambutan" di panel. Kalau tidak ada, kontrol itu tersembunyi
(konsol browser hanya menampilkan 404 untuk file tersebut — tidak berbahaya).

Teks yang dipakai: *"Selamat datang di bianglala tiga dimensi. Pilih mode lampu,
atur kecepatan putar, dan nikmati pemandangan malamnya."* (suara: Dewi, model eleven_v4).

## Musik (YouTube)

Panel punya bagian **Musik**: pemutar YouTube resmi (embed) dengan tombol putar/jeda dan volume.
Lagu **tidak** disimpan di repo (hak cipta), hanya di-stream dari YouTube.

- Harus dibuka lewat `http(s)` (GitHub Pages / server lokal). Dari `file://` YouTube menolak embed.
- Ganti lagu: ubah `MUSIC_ID` di `main.js`, lalu bundel ulang.
- Jika pemilik video melarang embed, muncul pesan dan tautan "Buka di YouTube".
- Autoplay diblokir browser: musik mulai setelah tombol diklik.

## Mengubah ukuran / jumlah

Di `main.js` bagian atas: `R` (jari-jari), `H` (tinggi poros), `N_CABIN` (jumlah kabin).
Mode lampu ada di array `MODES` — tambah satu fungsi untuk membuat mode baru.

## Lisensi

Kode proyek: bebas dipakai. `vendor/three/` = Three.js (MIT, lihat `vendor/three/LICENSE`).
