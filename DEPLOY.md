# Netlify дээр байршуулах (GitHub import)

Энэ апп нь **шинэ** Netlify сайт болж байршина. Одоо байгаа "digital menu" сайтад
ямар ч өөрчлөлт хийх шаардлагагүй, түүнийг сонгож болохгүй.

## 1. Кодыг GitHub руу оруулах
1. GitHub дээр **private** repo үүсгэнэ (жишээ нь `orlogo-zarlaga`).
2. Энэ хавтасны бүх файлыг (эсвэл `orlogo-zarlaga.zip`-ийг задлаад) repo руу push хийнэ.
   `node_modules/`, `.netlify/` хавтаснуудыг оруулахгүй (`.gitignore`-д бий).

## 2. Netlify-д import хийх
1. https://app.netlify.com → **Add new site → Import an existing project → GitHub**.
2. `orlogo-zarlaga` repo-г сонгоно (digital menu-гийн repo/site биш).
3. Build тохиргоог өөрчлөх шаардлагагүй — бүгд `netlify.toml`-д байгаа:
   - Publish directory: `public`
   - Functions directory: `netlify/functions`
   - Build command: шаардлагагүй (echo)
   - Node version: 22
4. **Deploy** дарахаас өмнө (эсвэл дараа нь) доорх env var-уудыг нэмнэ.

## 3. Environment variables (Site configuration → Environment variables)
| Нэр | Утга |
|---|---|
| `APP_PASSWORD` | Апп руу нэвтрэх нууц үг (урт, хүчтэй байлгах) |
| `SESSION_SECRET` | Санамсаргүй урт мөр, хамгийн багадаа 32 тэмдэгт. Жишээ үүсгэх: `openssl rand -hex 32` |

Env var нэмсний дараа **Deploys → Trigger deploy → Deploy site** хийж шинэчилнэ.
`SESSION_SECRET`-ийг сольвол бүх хэрэглэгч дахин нэвтэрнэ.

## 4. Шалгах
- Сайтын URL-ийг нээхэд нэвтрэх хуудас гарна.
- Буруу нууц үгэнд "Нууц үг буруу байна" гарна.
- Зөв нууц үгээр орж, бичлэг нэмэх/засах/устгах.

Дата Netlify Blobs-ийн `orlogo-zarlaga` нэртэй store-д хадгалагдана (Netlify UI → Blobs хэсэгт харагдана).
Netlify Blobs нь Netlify дээр нэмэлт тохиргоогүйгээр ажиллана.
