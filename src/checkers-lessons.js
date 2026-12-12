import { layout } from "./draughts.js";
export const checkersLessons = [
  {
    title: "Taxta va birinchi yurish",
    icon: "wm",
    slides: [
      [
        "12 ta oq, 12 ta qora",
        "Har ikki tomonda 12 tadan dona bor. O‘yin qoramtir kataklarda kechadi. Birinchi yurish oqdan.",
        null,
        ["a3", "c3", "e3", "g3"],
      ],
      [
        "Diagonal yurish",
        "c3 dagi oddiy oq dona oldinga bir katak yuradi. b4 yoki d4 ni tanlang.",
        layout("c3", "f6"),
        ["c3", "b4", "d4"],
      ],
      [
        "Markaz",
        "Markazdan ikki tomonga yo‘l ochiq. Taxta chetidagi oddiy dona esa faqat bir yo‘nalishda yura oladi.",
        layout("a3 e3", "f6"),
        ["b4", "d4", "f4"],
      ],
    ],
  },
  {
    title: "Majburiy olish",
    icon: "bm",
    slides: [
      [
        "Dona ustidan sakrash",
        "c3 dagi oq dona d4 dagi qora donadan sakrab e5 ga tushadi. Olish mumkin bo‘lsa oddiy yurish taqiqlanadi.",
        layout("a3 c3", "d4"),
        ["c3", "d4", "e5"],
      ],
      [
        "Orqaga olish",
        "Oddiy dona ham orqaga olishi mumkin. e5 dan d4 ustidan sakrab c3 ga tushing.",
        layout("e5", "d4"),
        ["e5", "d4", "c3"],
      ],
      [
        "Ketma-ket olish",
        "a3 dan c5 ga, keyin e7 ga sakrang. Ikkinchi olish ham majburiy. Navbat butun yo‘l tugagach almashadi.",
        layout("a3", "b4 d6"),
        ["a3", "c5", "e7"],
      ],
      [
        "Yo‘l tanlash",
        "c3 dan a5 yoki e5 ga sakrash mumkin. Bir nechta yo‘l bo‘lsa, eng ko‘p dona oladiganini tanlash majburiy emas.",
        layout("c3", "b4 d4 f6"),
        ["a5", "e5", "g7"],
      ],
    ],
  },
  {
    title: "Damka bilan o‘ynash",
    icon: "wD",
    slides: [
      [
        "Oxirgi qator",
        "Oq dona 8-qatorga, qora dona 1-qatorga yetganda damkaga aylanadi. Damka toj bilan belgilanadi.",
        layout("c7", "g5"),
        ["b8", "d8"],
      ],
      [
        "Uzun diagonal",
        "Damka bo‘sh diagonal bo‘ylab oldinga va orqaga istalgan masofaga yuradi.",
        layout("Dd4", "e7"),
        ["a1", "b2", "c3", "e5", "f6", "g7", "h8"],
      ],
      [
        "Qo‘nish katagi",
        "Damka diagonal bo‘ylab birinchi raqib donasidan o‘tib, uning ortidagi bo‘sh kataklardan biriga tushadi. Davom etish mumkin bo‘lsa olishni davom ettiring.",
        layout("Da1", "d4"),
        ["e5", "f6", "g7", "h8"],
      ],
      [
        "Yurish o‘rtasida damka",
        "b6 dan d8 ga sakrab damka bo‘ling. So‘ng f6 dagi donani olib g5 yoki h4 ga tushing.",
        layout("b6", "c7 f6"),
        ["b6", "d8", "g5", "h4"],
      ],
    ],
  },
  {
    title: "Kombinatsiya va yakun",
    icon: "bD",
    slides: [
      [
        "To‘siqni hisoblang",
        "Olingan donalar yurish tugaguncha yo‘lni to‘sadi. Damka bir yurishda o‘sha donadan yana sakrab o‘ta olmaydi.",
        layout("Dd4", "b2 f6"),
        ["a1", "g7", "h8"],
      ],
      [
        "Yo‘lni yoping",
        "Qora a3 da. Oq donalar b2 va a1 da turibdi. Qora oldinga yura olmaydi, olish uchun ham bo‘sh katak yo‘q. Oq yutdi.",
        layout("a1 b2", "a3", "b"),
        ["a1", "b2", "a3"],
      ],
      [
        "Durang",
        "Bir xil holat bir xil tomon navbatida uch marta uchrasa durang. Faqat damkalar olishsiz 15 tadan yurish qilganda ham durang qayd etiladi.",
        layout("Da1", "Dh6"),
        ["a1", "h6"],
      ],
    ],
  },
];
