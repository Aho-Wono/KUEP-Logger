// サイトの設定。GAS をデプロイしたら GAS_URL に「ウェブアプリの URL」（…/exec）を入れる
export const CONFIG = {
  VERSION: '0.4.0',
  GAS_URL: 'https://script.google.com/macros/s/AKfycbzEC1dNjkJ4k3BoZTMJkJyAHXTEx6raGqvH2-7hXULXmWdmw59a_xfmHvkCYzdUfne5/exec',
  CALENDAR_EMBED: 'https://calendar.google.com/calendar/embed?src=4j9h5u08kqjfhe9faj31ui71i4%40group.calendar.google.com&ctz=Asia%2FTokyo',
  CALENDAR_ICS: 'https://calendar.google.com/calendar/ical/4j9h5u08kqjfhe9faj31ui71i4%40group.calendar.google.com/public/basic.ics',
  // 使う 3DP の選択肢（自由入力したものは次から選択肢に足される）
  PRINTERS: ['P1S 1号機', 'P1S 2号機', 'P2S 3号機'],
  MATERIALS: ['PLA', 'PETG', 'ABS', 'ASA', 'TPU', 'PA', 'PC', 'PVA', 'PLA-CF', 'PETG-CF', 'PA-CF'],
  // 1 g あたりの目安の値段（円）。管理ページの概算に使う
  YEN_PER_GRAM: { PLA: 3, PETG: 3, ABS: 3, ASA: 4, TPU: 5, default: 4 },
};
