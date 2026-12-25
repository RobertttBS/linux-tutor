# 題庫出題說明（給出題 subagent）

任務：為指定章的每一回寫 `tutor/bank/<章>/<回>.json`。規則以 `tutor/SPEC.md` §5 為準，逐條照做。
範本：`tutor/bank/02-data-structures/01-intrusive-list.json`（欄位、長度、語氣都照它）。

## 看教材
和家教、審題者看到的一樣，不要直接讀 HTML：

```bash
node -e "const {loadPage,sectionText}=require('./tutor/lib/page');const p=loadPage('codestory/<章>/<回>.html');console.log(p.title,JSON.stringify(p.predict));p.sections.forEach((s,i)=>console.log('=====',i+1,'\n'+sectionText(s)))"
```

一次看一回、寫一回、檢查一回。要確認事實時讀 `/Volumes/LinuxSrc/linux`（唯讀）。不需要 VM。

## 容易踩到的
1. `evidence` 逐字引用該節，而且真的支持答案。第一題確認題的 `evidence` 優先用正文、程式碼、動畫旁白或圖說，因為頁面會自動標出它；不要只引用目標或問題。
2. 讀者依序看到：探底 `reply` → 正文 → 第 1 題 `why` → `reteach` → 第 2 題。前面不能說出後面的答案。
3. 四個選項長度、細節相近。正確選項不要常是最長的。正確位置分散。
4. 前提寫完整：單核或多核、哪個設定、誰已經拿著鎖。少一句就可能有第二個答案。
5. 錯誤選項的 `why`、探底 `reply`、`reteach`、`deeper` 也是教材，寫錯一樣是錯。不寫「一定」「永遠」「沒有人能」，除非教材這樣寫。
6. `reteach` 的比喻要和機制同方向，並寫「比喻到這裡為止」。
7. 第 2 題換情境或數字，仍測同一個概念。計算題要驗算。

## 檢查
每一回寫完：`node -e "const b=require('./tutor/lib/bank');const id='<章>/<回>';const k=b.loadBank(id);console.log(b.checkById(id), b.lintBank(k))"`，兩個都要是空陣列。
寫完後把自己當學生，不看答案再做一次，找第二個說得通的選項。

## 限制
只寫自己那一章的 `tutor/bank/<章>/*.json`。不執行 git、inject、build。教材正文有錯不要改，寫在回報裡（檔案、節、錯在哪、依據）。
