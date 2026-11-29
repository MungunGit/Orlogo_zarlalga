# Орлого, зарлага

Орлого, зарлагын энгийн бүртгэлийн вэб апп. Cloudflare Worker + Durable Object хадгалалт (үндсэн), эсвэл Netlify Functions + Blobs.

## Боломжууд
- Бичлэг нэмэх / засах / устгах: огноо, төрөл (Орлого/Зарлага), ангилал (бэлэн жагсаалт + өөрийн), дүн (₮), тайлбар
- Сар сонгох: бичлэгүүд, нийт орлого, нийт зарлага, үлдэгдэл, ангиллаар задаргаа
- **Зээл (ББСБ)** таб: зээл нэмэх/засах/устгах (ББСБ-ийн нэр, зээлийн дүн, сарын хүү %, эхэлсэн огноо,
  хугацаа, сарын төлбөр, төлөх өдөр, тэмдэглэл), annuity санал болгох төлбөр, төлбөр бүртгэх (нийт эсвэл
  үндсэн/хүү хувааж), төлсөн дүн, үлдэгдэл, дараагийн төлөлт, хугацаа хэтэрсэн тэмдэглэгээ,
  нийт үлдэгдэл өр ба энэ сард төлөх дүн. Төлбөрийг «Зээлийн төлбөр» ангиллаар зарлагад автоматаар нэмэх сонголттой.
- Нууц үгээр хамгаалалт: сервер талд `APP_PASSWORD`-тэй тулгана, HMAC (`SESSION_SECRET`) гарын үсэгтэй
  httpOnly + Secure + SameSite=Strict cookie. «Энэ төхөөрөмж дээр сануулах» → 30 хоног (Max-Age), эс бөгөөс
  browser session cookie (сервер талд 7 хоногоор хязгаарлана). Бүх дата API нэвтрэлт шаардана.
- Устгасныг буцаах: устгасны дараа 5 секундын «Устгагдлаа · Буцаах» мэдэгдэл (сервер дээр 1 цаг хадгална).
- Утсанд зориулсан UI: доод tab bar, «+» FAB, bottom sheet маягтууд, ангиллын chip, огноо 2026.11.29 форматтай.

## Бүтэц
```
public/                    index.html, app.js, style.css, _headers (build шаардлагагүй)
src/api-core.mjs           /api/* цөм логик (login, entries, loans, undo) — Web Crypto, storage adapter
src/loans.mjs              зээлийн тооцоо (үлдэгдэл, хуваарь, хэтэрсэн дүн, annuity)
worker/index.mjs           Cloudflare Worker (Durable Object хадгалалт + static assets)
wrangler.toml              Cloudflare тохиргоо (Durable Object binding)
netlify/functions/api.mjs  Netlify Function wrapper (Blobs adapter)
netlify.toml               Netlify build/publish/functions тохиргоо
```

## API
| Method | Path | Тайлбар |
|---|---|---|
| POST | /api/login | `{password, remember}` → cookie |
| POST | /api/logout | cookie устгана |
| GET | /api/me | нэвтэрсэн эсэх |
| GET | /api/entries?month=YYYY-MM | бичлэгүүд + нийлбэр |
| POST | /api/entries | шинэ бичлэг |
| PUT | /api/entries/:id | засах (огноо өөр сар руу шилжиж болно) |
| DELETE | /api/entries/:id | устгах |
| GET | /api/loans?today=YYYY-MM-DD | зээлүүд + тооцоо + нийлбэр |
| POST | /api/loans | шинэ зээл |
| PUT / DELETE | /api/loans/:id | засах / устгах (холбогдсон зарлагууд Гүйлгээнд үлдэнэ) |
| POST | /api/loans/:id/payments | төлбөр бүртгэх (`addExpense` анхдагч true) |
| DELETE | /api/loans/:id/payments/:pid | төлбөр устгах (холбогдсон зарлага мөн устна) |
| POST | /api/undo | `{token}` — устгасан гүйлгээ/зээл/төлбөрийг сэргээх (DELETE хариуны `undoToken`) |

## Зээлийн тооцооны арга
- **Нийт төлөх (хуваарь)** = сарын төлбөр × хугацаа (сар)
- **Үлдэгдэл (хуваарь)** = нийт төлөх − нийт төлсөн. Гэрээний хуваарийн дагуух дүн; хугацаанаас өмнө хаах
  дүн ББСБ-ийн тооцооноос зөрж болно.
- **Үндсэн зээлийн үлдэгдэл** = зээлийн дүн − төлсөн үндсэн төлбөр (бүх төлбөрийг үндсэн/хүү хувааж оруулсан үед л харагдана).
- Төлөлтийн огноо: эхэлсэн сараас хойш сар бүрийн «төлөх өдөр» (богино сард сарын сүүлийн өдөр). Эхний төлөлт эхэлсэн огнооноос 1 сарын дараа.
- **Хугацаа хэтэрсэн** = өнөөдрөөс өмнөх төлөлтүүдийн нийлбэр − нийт төлсөн > 0.
- **Энэ сард төлөх** = энэ сарын эцэс хүртэлх төлөлтүүдийн нийлбэр − нийт төлсөн (хэтэрсэн дүн орсон).

Дата Netlify Blobs-ийн `orlogo-zarlaga` store-д: гүйлгээ `month/YYYY-MM`, зээл `loans/all`, буцаах түр хадгалалт `trash/<token>` түлхүүрт.

## Локал дээр ажиллуулах
```
npm install
# Cloudflare Worker (wrangler):
npm run dev -- --var APP_PASSWORD:test --var SESSION_SECRET:$(openssl rand -hex 32)   # http://localhost:8787
# эсвэл Netlify:
APP_PASSWORD=test SESSION_SECRET=$(openssl rand -hex 32) npx netlify dev --offline   # http://localhost:8888
```

Байршуулах заавар: [DEPLOY.md](DEPLOY.md)
