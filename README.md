# SaidChess 5.0 — Walnut

## Ishga tushirish

Node.js 22.13 yoki yangirog‘i bilan mavjud repo ichida quyidagi buyruqlarni bajaring.

```sh
npm install
npm test
npm run build
```

Cloudflare Workers Builds uchun build buyrug‘i `npm test && npm run build`, deploy buyrug‘i `npx wrangler deploy`. Yangilangan fayllar repo ildizida va avvalgi papkalarida turishi kerak. Asosiy kirish nuqtalari `src/worker.js` va `public/index.html`. Worker nomi, `ARENA` binding’i, `v1` migratsiyasi va `BOT_TOKEN` siri mavjud sozlamalarga mos. Birinchi ishga tushishda eski partiyalar, profillar va turnirlar SQLite jadvallariga ko‘chiriladi. Migratsiyadan keyingi o‘yinlarni saqlash uchun eski versiyaga qaytishdan oldin SQLite ma’lumotlarini hisobga oling.

- `MODERATOR_IDS` ga turnir xabarlarini tekshiradigan Telegram ID’larni vergul bilan yozing. Moderator tekshiruvga PGN va yurishlardagi soat ma’lumotini oladi. Xabar tekshirilguncha turnir nishoni ushlab turiladi.
- To‘liq Telegram profil havolasi uchun `BOT_USERNAME` ga botning `@` belgisiz username’ini saqlang. Bu qiymat kiritilmasa profil ID orqali qidiriladi.
- Avvalgi webhook ishlayotgan bo‘lsa, qayta sozlash talab qilinmaydi. Mavjud `WEBHOOK_SECRET` qiymati amaldagi Telegram webhook’iga mos bo‘lishi kerak.

## O‘yin va reyting

- Onlayn navbat bir xil daqiqa va qo‘shimcha soniya bo‘yicha ishlaydi. WebSocket yurish va chatni kelishi bilan yangilaydi. Aloqa uzilsa ilova server holatini interval bilan tekshiradi. Do‘stlik taklifi kodi 24 soat amal qiladi. Do‘stlik partiyasi reytingsiz.
- Bullet, Blits va Rapid alohida hisoblanadi. Hisob har bir tomon uchun `Δ = round(K × (S − E))` tamoyiliga asoslanadi, ikki tomonning o‘zgarishi teng va qarama-qarshi. `E = 1 / (1 + 10^((Raqib − Siz) / 400))`. Mat, vaqt tugashi, taslim va partiya uzunligi K ga ta’sir qiladi. O‘yin natijasida eski va yangi reyting, K hamda kutilgan natija ko‘rsatiladi. Umumiy tarixiy Elo alohida davom etadi.
- Turnirda 2–8 o‘yinchi, 5+2, har raqibga bittadan partiya. G‘alaba 1 ball, durang 0,5 ball. Ball teng bo‘lsa g‘alabalar soni qo‘llanadi. Ikkalasi ham teng bo‘lsa chempionlik bo‘linadi.
- Turnir sovrini SaidChess chempioni nishoni. Server yurish, navbat, soat va natijani tekshiradi. Tashqi engine bo‘yicha xabarni moderator ko‘rib chiqadi. Reytingli natijalar, turnir holati va chat serverda, dars hamda masala progressi qurilmada saqlanadi.
- Chess.js partiya qoidalarini tekshiradi. Standart Bullet va oldindan yurish mavjud. Taxta chetidan qaytadigan Billiard Chess varianti alohida qoida turidir.

## Tekshiruv

`npm test` reyting, mat, soat, parallel taklifga ulanish, SQLite’dan tiklanish, do‘stlik, turnir va barcha masalalar yechimini tekshiradi. Cloudflare’da yangilagach, ikkita haqiqiy Telegram akkauntida menyudan kirish, taklif kodi va raqib qidiruvini sinang.
