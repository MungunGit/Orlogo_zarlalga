# Байршуулах

Апп нь хоёр платформ дээр ажиллана. Цөм логик нэг (`src/api-core.mjs`, `src/loans.mjs`):

| | Cloudflare (үндсэн) | Netlify (нөөц) |
|---|---|---|
| API | `worker/index.mjs` (Worker) | `netlify/functions/api.mjs` |
| Хадгалалт | Workers KV (`OZ_KV`) | Netlify Blobs (`orlogo-zarlaga`) |
| Static | `public/` (assets binding) | `public/` |
| Тохиргоо | `wrangler.toml` | `netlify.toml` |

Түлхүүрийн бүтэц хоёуланд ижил: `month/YYYY-MM`, `loans/all`, `trash/<token>`.

## A. Cloudflare Workers (үнэгүй план)

Нэг удаа нэвтрэх: `npx wrangler login` (browser-оор Cloudflare бүртгэлдээ зөвшөөрөл өгнө).

```bash
cd orlogo-zarlaga
npm install
npx wrangler whoami                       # зөв бүртгэлээр нэвтэрсэн эсэх

# 1) KV namespace үүсгээд id-г wrangler.toml-д тавих
npx wrangler kv namespace create OZ_KV    # гаралтаас id = "xxxxxxxx..." -г хуулна
sed -i 's/REPLACE_WITH_KV_NAMESPACE_ID/<ЭНД_KV_ID>/' wrangler.toml

# 2) Нууц утгуудыг repo-гоос ГАДУУР түр файлд бичээд deploy-той хамт илгээх
umask 077
node -e 'const c=require("crypto");console.log(JSON.stringify({APP_PASSWORD:process.argv[1],SESSION_SECRET:c.randomBytes(32).toString("hex")}))' '<НУУЦ_ҮГ>' > /tmp/oz-secrets.json

# 3) Deploy (шинэ Worker: orlogo-zarlaga.<таны-subdomain>.workers.dev)
npx wrangler deploy --secrets-file /tmp/oz-secrets.json
rm -f /tmp/oz-secrets.json
```

Дараа нь нууц үг солих: `npx wrangler secret put APP_PASSWORD` (prompt дээр шинэ утга).
`SESSION_SECRET`-ийг сольвол бүх төхөөрөмж дахин нэвтэрнэ.

Анхаар:
- Бүртгэлд workers.dev subdomain байхгүй бол эхний deploy үед wrangler үүсгэхийг асууна.
- KV нь eventually consistent (өөр байршлаас харахад ~60 сек хүртэл хоцорч болно). Нэг хэрэглэгчийн
  хувьд ихэнхдээ мэдэгдэхгүй. Үнэгүй план: өдөрт 100,000 уншилт, 1,000 бичилт.

Локал тест: `npm run dev -- --var APP_PASSWORD:test --var SESSION_SECRET:$(openssl rand -hex 32)` → http://localhost:8787

## B. Netlify (GitHub import) — нөөц хувилбар

1. https://app.netlify.com → **Add new site → Import an existing project → GitHub** → энэ repo.
   (Одоо байгаа digital menu сайтыг сонгохгүй.) Build тохиргоо `netlify.toml`-д бий.
2. **Site configuration → Environment variables**: `APP_PASSWORD`, `SESSION_SECRET` (≥32 тэмдэгт, `openssl rand -hex 32`).
3. **Deploys → Trigger deploy**.

Локал тест: `APP_PASSWORD=test SESSION_SECRET=$(openssl rand -hex 32) npm run dev:netlify` → http://localhost:8888
