---
title: "Deploy di server sendiri"
parent: "Bahasa Indonesia"
nav_order: 8
---

# Deploy di server sendiri

> 🇬🇧 [English](../08-own-server.md)

Untuk VPS (Ubuntu 24.04, RAM 2 GB cukup untuk mulai) sebagai pengganti Replit. Hasilnya: PostgreSQL di mesin yang
sama, API sebagai layanan systemd, dan Caddy yang menyajikan aplikasi web dengan HTTPS otomatis. Sekitar satu jam.

Sebelum mulai: siapkan domain yang mengarah ke server (record `A`), dan aplikasi Clerk dari
[01 Tutorial singkat](01-quick-deploy.md) langkah 3 dan 8 (instance production di domain ini).

> Unggahan (berkas kursus, video MP4) memakai Replit App Storage dan menjawab "tidak tersedia" di server sendiri. Pakai
> tautan YouTube dan tautan sumber, atau ganti kode penyimpanan dengan penyimpanan yang kompatibel dengan S3 (lihat
> [05](05-integrations.md#unggahan-berkas-replit-app-storage)).

## 1. Pasang alat-alatnya

```bash
sudo apt update && sudo apt install -y git postgresql caddy
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash - && sudo apt install -y nodejs
sudo corepack enable && corepack prepare pnpm@latest --activate
sudo useradd --system --create-home --shell /bin/bash courses
```

## 2. Database

```bash
sudo -u postgres psql -c "CREATE USER courses WITH PASSWORD 'choose-a-long-password';"
sudo -u postgres psql -c "CREATE DATABASE courses OWNER courses;"
```

`DATABASE_URL=postgresql://courses:choose-a-long-password@localhost:5432/courses`

## 3. Kode dan pengaturan

```bash
sudo -iu courses
git clone https://github.com/<you>/<your-repo>.git app && cd app
cp .env.example .env && chmod 600 .env
nano .env
```

Isi setidaknya:

```
DATABASE_URL=postgresql://courses:…@localhost:5432/courses
CLERK_SECRET_KEY=sk_live_…
CLERK_PUBLISHABLE_KEY=pk_live_…
VITE_CLERK_PUBLISHABLE_KEY=pk_live_…
VITE_CLERK_PROXY_URL=https://belajar.example.id/api/__clerk
PLATFORM_ADMIN_EMAILS=you@example.id
LEARNING_CONTENT_ADMIN_EMAILS=you@example.id
LEARNING_PASS_PUBLIC_URL=https://belajar.example.id
```

…ditambah integrasi opsional apa pun ([05](05-integrations.md)).

## 4. Build

```bash
pnpm install --frozen-lockfile
pnpm db:push
pnpm db:seed                                   # optional example course
node scripts/with-env.mjs pnpm --filter @workspace/api-server run build
PORT=5173 BASE_PATH=/ node scripts/with-env.mjs pnpm --filter @workspace/learnspace run build
exit
```

Aplikasi web sekarang berupa berkas statis di `artifacts/learnspace/dist/public`; bundle API ada di
`artifacts/api-server/dist/index.mjs`. (Nilai `VITE_*` ditanam ke dalam build web: build ulang setelah mengubahnya.)

## 5. Jalankan API dengan systemd

`/etc/systemd/system/courses-api.service`:

```ini
[Unit]
Description=Course platform API
After=network.target postgresql.service

[Service]
User=courses
WorkingDirectory=/home/courses/app
EnvironmentFile=/home/courses/app/.env
Environment=NODE_ENV=production PORT=8080
ExecStart=/usr/bin/node --enable-source-maps artifacts/api-server/dist/index.mjs
Restart=always

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now courses-api
curl -s localhost:8080/api/config/features        # {"payments":false,...}
```

## 6. Sajikan semuanya dengan Caddy

`/etc/caddy/Caddyfile`:

```caddy
belajar.example.id {
	encode zstd gzip

	handle /api/* {
		reverse_proxy localhost:8080
	}

	handle {
		root * /home/courses/app/artifacts/learnspace/dist/public
		try_files {path} /index.html
		file_server
	}
}
```

```bash
sudo chmod o+x /home/courses /home/courses/app      # let Caddy read the static files
sudo systemctl reload caddy
```

Caddy mengambil sertifikat HTTPS secara otomatis dan meneruskan `X-Forwarded-Host`/`-Proto`, yang dipakai oleh proxy
Clerk.

## 7. Pembaruan dan cadangan

```bash
sudo -iu courses
cd app && git pull && pnpm install --frozen-lockfile && pnpm db:push
node scripts/with-env.mjs pnpm --filter @workspace/api-server run build
PORT=5173 BASE_PATH=/ node scripts/with-env.mjs pnpm --filter @workspace/learnspace run build
exit
sudo systemctl restart courses-api
```

Cadangan database setiap malam (sebagai `courses`, `crontab -e`):

```cron
30 2 * * * pg_dump "postgresql://courses:…@localhost:5432/courses" | gzip > /home/courses/backup-$(date +\%F).sql.gz && find /home/courses -name 'backup-*.sql.gz' -mtime +14 -delete
```

Salin cadangan ke luar server (rsync, object storage). Cadangan di disk yang sama tidak akan selamat jika servernya
hilang.

## Hosting lain

Dua bagian yang sama bisa berjalan di mana saja: **situs statis** (`artifacts/learnspace/dist/public`, dengan setiap
path yang tidak dikenal dialihkan ke `/index.html`) dan **proses Node 24** (`artifacts/api-server/dist/index.mjs`,
`NODE_ENV=production`) yang bisa dijangkau di bawah `/api` pada **domain yang sama**, ditambah PostgreSQL. Biarkan API
selalu menyala: API menjalankan tugas-tugas latar belakang.
