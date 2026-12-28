// 使用導覽的每一步。格式和行為在 tour.js。這裡的字是兩個網站各自的，改了按鈕或表單要一起核對。
window.TUTOR_TOUR = [
  { id: 'start', page: 'home', part: 'use', target: '.tp-go a.main', title: '從這裡開始讀',
    text: '按這顆就會到你該讀的那一回，也可以往下挑任何一章。讀教材和作答都不用登入。' },
  { id: 'settings', page: 'home', part: 'use', target: '.top a[href*="settings"]', title: '進度存在這個瀏覽器',
    text: '不用另外存檔。要換裝置接著學，到「設定」同步或匯出進度。API key 也在那裡更換。' },
  { id: 'quiz', page: 'lesson', part: 'use', target: 'article .tq.probe', title: '每一節先猜一題',
    text: '這題不計分，選最接近你想法的就好。讀完那一節再做一題確認題，答錯會說明原因，再給你一題。' },
  { id: 'voice', page: 'lesson', part: 'use', panel: 'closed', target: '.tv-open', title: '想用說的上課，按這裡', next: '帶我設定', skip: '先不用',
    text: '語音家教（測試中）會邊講邊標出程式碼。要用你自己的 Gemini API key，費用算在你的 Google 帳號，須滿 18 歲。不設定也能讀教材和作答。' },
  { id: 'get-key', page: 'lesson', part: 'setup', panel: 'form', target: '.tv .tk a[href*="aistudio.google.com/apikey"]', title: '先拿一把 API key',
    text: '按這裡到 Google AI Studio，用 Google 帳號登入。第一次要先看過並同意 Google 的條款。把 key 整串複製，再回到這一頁。' },
  { id: 'paste-key', page: 'lesson', part: 'setup', panel: 'form', target: '.tv .tk input[type=password]', focus: true, title: '把 key 貼在這裡',
    text: '貼好後勾選最下面的同意，再按「儲存」。沒勾「記住」的話，關掉分頁就會清除。' },
  { id: 'begin', page: 'lesson', part: 'setup', panel: 'open', target: '.tv [data-do=start]', title: '存好 key，就按「開始」',
    text: '瀏覽器會問能不能用麥克風，選「允許」。之後家教會先問你一題，用說的或點選回答都可以。' },
];
