# Data jalan dari pengguna (2.15.0)

Perjalanan yang dibagikan pengguna (hanya yang memilih "Ya") otomatis menjadi data jalan untuk semua pengguna CUMIE.

1. HP mengirim garis perjalanan ke Firestore `trips/`, tanpa ID. `fresh` menandai bagian yang belum pernah dikirim HP itu,
   sehingga jumlah HP berbeda bisa dihitung tanpa identitas.
2. GitHub Actions (`.github/workflows/road-data.yml`, sekitar tiap 20 menit, gratis untuk repo publik) menjalankan `run.js`:
   perjalanan dicocokkan dengan OpenStreetMap (Overpass). Yang ditanyakan hanya petak peta ±1 km, bukan garis perjalanannya.
3. Potongan jalan yang **belum ada**, **masih ditandai dalam pembangunan**, atau **ditandai tertutup** (`access=no`), dan sudah
   dilalui paling sedikit **3 HP berbeda pada 2 hari berbeda**, ditulis ke `roads/all`.
4. Halaman awal CUMIE mengambil `roads/all` (paling lama tiap 10 menit saat terbuka). CUMIE Darat menambahkannya sebagai
   pilihan rute "👥 Jalan dari pengguna" kalau membuat perjalanan lebih cepat. Tidak pernah dipilih otomatis.
5. Setiap hari diperiksa lagi: jalan ditarik kalau OpenStreetMap sudah mengenalnya, menjadi terlarang, atau 180 hari tidak dilalui.

Tidak pernah dipakai: melawan arah, jalan pribadi atau militer yang tercatat di peta, jalan yang dilarang untuk kendaraan itu,
motor di jalan tol, trotoar, rel, jalur ferry, garis GPS yang terputus. Batasnya: kawasan yang tidak ditandai di
OpenStreetMap tidak bisa dikenali, dan orang yang sengaja membuat beberapa akun palsu masih bisa mengirim data palsu.

## Mengaktifkan (sekali saja, setelah boleh rilis, urutannya penting)
1. Firebase console → Firestore → Rules: tempel `/mnt/project-files/cumie/rilis-toko/firestore-rules-v2.15-SIAP.txt`, Publish.
   Aturan ini tetap menerima aplikasi versi lama.
2. Google Cloud console → IAM → Service accounts (proyek `meiko-33002`): buat `road-data` dengan peran **Cloud Datastore User**
   saja, lalu Keys → Add key → JSON.
3. GitHub → repo meiko → Settings → Secrets and variables → Actions: secret `FIREBASE_SERVICE_ACCOUNT` berisi seluruh isi
   file JSON itu. Hapus file JSON dari komputer. Jangan pernah menaruh kunci ini di repo atau chat.
4. Merge ke `main` (jadwal hanya berjalan dari `main`), lalu Actions → Road data from users → Run workflow untuk mencoba.

GitHub mematikan jadwal kalau repo publik tidak ada aktivitas selama 60 hari; hidupkan lagi di tab Actions.

## Kendali pemilik
Firestore, dokumen `config/roads` (buat sendiri bila perlu): `off` = true (hentikan semua), `block` = array ID jalan yang
dilarang (kolom `i` di `roads/all`), `min` = jumlah HP (bawaan 3, tidak bisa di bawah 2).

Tes: `node tools/roads/test.js`.
