// 示範課的講稿（教材，各站自己寫）。題目、回應、答錯的說明和換個講法都用題庫的，這裡只寫開場、講解、收尾。
// 改講稿或 2-1 第 2 節的內容時要一起核對。測試會檢查這一節走得完、標示的位置都在。
export const SCRIPT = {
  bank: '02-data-structures/01-intrusive-list', section: 2,
  page: 'codestory/02-data-structures/01-intrusive-list.html',
  first: 'codestory/01-overview/01-where-it-runs.html',
  hello: '這是示範課，帶你走完一小節。真的上課時我會用講的，這裡先用字幕。這一節要回答：核心把節點插進串列時，為什麼不用分情況。先猜一題，不計分。',
  teach: [
    { point: { block: 4, step: 1 }, say: '看標出來的動畫。核心的串列是一個環，永遠有一個頭，所以每個節點都有前一個 A 和後一個 B。' },
    { point: { block: 4, step: 2 }, say: '第一步，B 的 prev 改指新節點。' },
    { point: { block: 4, step: 3 }, say: '第二步，新節點的 next 指向 B。' },
    { point: { block: 4, step: 4 }, say: '第三步，新節點的 prev 指向 A。' },
    { point: { block: 4, step: 5 }, say: '最後才改 A 的 next，從這時起，順著 next 走的人才會經過新節點。空串列也用同樣四行，不用寫 if，因為這時 A 和 B 都是頭自己。換你試一題。' },
  ],
  end: '這一節上完了。每一節都是這樣：先猜、再講，最後確認一次。真的上課時，你可以直接用說的回答，也可以隨時打斷我發問。',
};
