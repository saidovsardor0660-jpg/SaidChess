# SaidChess 6.2 — Shaxmat va shashka

## V6 dan yangilash

ZIP ichidagi `src`, `public` va `test` papkalarini mavjud GitHub loyihasining asosiy katalogiga birga yuklang. Mavjud papkalarni o‘chirmang. Cloudflare’da yangilanish tugagach, botning shaxsiy chatiga `/start` yuboring. Fon rasmi va ikkita o‘yin tugmasi chatda chiqadi. Avval yuborilgan xabarlar o‘zgarmaydi.

## Kirish va takliflar

- Shaxmat va shashka uchun jami 2 ta bepul partiya. V6 dagi eski kirishlar hisobga olinmaydi. Oldingi do‘stlar, reyting va takliflar hisoblagichi saqlanadi. Oynani qayta ochish, masalalar, darslar va qidiruv bepul.
- Kompyuter yoki bir qurilmadagi o‘yinda birinchi yurishdan boshlab partiya hisoblanadi. Undan keyin chiqib ketish ham bitta imkoniyatni ishlatadi. Onlayn va do‘stlik partiyasi natija qayd etilganda hisoblanadi. Natijasiz bekor qilingan onlayn partiya hisobga kirmaydi. Turnir boshlanishi uchun har bir ishtirokchiga barcha partiyalari uchun imkoniyat yetishi kerak.
- Ikkinchi partiyadan keyin bot Telegram chatiga taklif tugmasini yuboradi. Natijani ko‘rib, orqaga qayting. Agar xabar kelmasa yoki hisoblagichni yangilash kerak bo‘lsa, chatda `/start` yuboring. 5 ta yangi Telegram akkaunti shaxsiy havoladan kirib Start tugmasini bosgach, ikkala o‘yin cheksiz ochiladi. Bitta akkaunt bir marta sanaladi. O‘zini taklif qilish va eski akkauntlar hisobga kirmaydi.
- Taklif uchun havola va hisoblagich faqat Telegram chatida. Ilovadagi «Birga o‘ynash» va partiya kodi mavjud do‘stlar bilan o‘yin boshlash uchun ishlatiladi.
- Profil, do‘stlik va umumiy daraja ikkala o‘yinda bir xil. Reytinglar, onlayn qidiruv va darslar alohida. Profil orqali o‘yinchini toping, so‘rov yuboring. Qabul qilgan do‘stingizga taklif yuborayotganda o‘zingizga oq, qora yoki tasodifiy rangni tanlang.
- 8×8 ruscha shashkada 12 tadan dona bor. Olish majburiy, orqaga olish mumkin. Ketma-ket olishda har bir qo‘nish katagini bosing. Damka uzoq diagonal bo‘ylab yuradi. Oxirgi qatorga olish bilan yetgan dona shu yurishning o‘zida damka bo‘lib olishni davom ettiradi. Shashkada 108 ta masala va 14 ta rasmli slayd mavjud. Har kuni Toshkent vaqti bilan har ikki o‘yin uchun kun masalasi yangilanadi.


## Ishga tushirish

Node.js 22.13 yoki yangirog‘i bilan mavjud repo ichida quyidagi buyruqlarni bajaring.

```sh
npm install
npm test
npm run build
```

Cloudflare Workers Builds uchun build buyrug‘i `npm test && npm run build`, deploy buyrug‘i `npx wrangler deploy`. Yangilangan fayllar repo ildizida va avvalgi papkalarida turishi kerak. Asosiy kirish nuqtalari `src/worker.js` va `public/index.html`. Worker nomi, `ARENA` binding’i, `v1` migratsiyasi va `BOT_TOKEN` siri mavjud sozlamalarga mos. Birinchi ishga tushishda eski partiyalar, profillar va turnirlar SQLite jadvallariga ko‘chiriladi. Migratsiyadan keyingi o‘yinlarni saqlash uchun eski versiyaga qaytishdan oldin SQLite ma’lumotlarini hisobga oling.

- `MODERATOR_IDS` ga turnir xabarlarini tekshiradigan Telegram ID’larni vergul bilan yozing. Moderator tekshiruvga PGN va yurishlardagi soat ma’lumotini oladi. Xabar tekshirilguncha turnir nishoni ushlab turiladi.
- To‘liq Telegram profil havolasi uchun `BOT_USERNAME` ga botning `@` belgisiz username’ini saqlang. Qiymat bo‘lmasa bot nomi Telegram getMe orqali aniqlanadi. Shaxsiy havola chiqmasa, BOT_USERNAME qiymatini tekshiring.
- Avvalgi webhook ishlayotgan bo‘lsa, qayta sozlash talab qilinmaydi. Mavjud `WEBHOOK_SECRET` qiymati amaldagi Telegram webhook’iga mos bo‘lishi kerak.

## O‘yin va reyting

- Onlayn navbat bir xil o‘yin turi, daqiqa va qo‘shimcha soniya bo‘yicha ishlaydi. WebSocket yurish va chatni kelishi bilan yangilaydi. Aloqa uzilsa ilova server holatini interval bilan tekshiradi. Do‘stlik taklifi kodi 24 soat amal qiladi. Do‘stlik partiyasi reytingsiz.
- Bullet, Blits va Rapid alohida hisoblanadi. Hisob har bir tomon uchun `Δ = round(K × (S − E))` tamoyiliga asoslanadi, ikki tomonning o‘zgarishi teng va qarama-qarshi. `E = 1 / (1 + 10^((Raqib − Siz) / 400))`. Mat, vaqt tugashi, taslim va partiya uzunligi K ga ta’sir qiladi. O‘yin natijasida eski va yangi reyting, K hamda kutilgan natija ko‘rsatiladi. Umumiy tarixiy Elo alohida davom etadi.
- Turnirda 2–8 o‘yinchi, 5+2, har raqibga bittadan partiya. G‘alaba 1 ball, durang 0,5 ball. Ball teng bo‘lsa g‘alabalar soni qo‘llanadi. Ikkalasi ham teng bo‘lsa chempionlik bo‘linadi.
- Turnir sovrini SaidChess chempioni nishoni. Server yurish, navbat, soat va natijani tekshiradi. Tashqi engine bo‘yicha xabarni moderator ko‘rib chiqadi. Reytingli natijalar, turnir holati va chat serverda, dars hamda masala progressi qurilmada saqlanadi.
- Chess.js partiya qoidalarini tekshiradi. Standart Bullet va oldindan yurish mavjud. Taxta chetidan qaytadigan Billiard Chess varianti alohida qoida turidir.

## Tekshiruv

`npm test` reyting, mat, soat, parallel taklifga ulanish, SQLite’dan tiklanish, do‘stlik, turnir va barcha masalalar yechimini tekshiradi. Cloudflare’da yangilagach, haqiqiy Telegram akkauntlarida /start rasmini, ikkala tugmani, do‘st taklifini, 5/5 hisoblagichni va raqib qidiruvini sinang.
