# 題庫審題說明（給審題 subagent）

你沒看過出題過程。假設每一回至少有一個真的問題。規則以 `tutor/SPEC.md` §5 為準。

每一回照順序做：
1. 看教材（指令見 `tools/bank-brief.md`「看教材」）。不要先看 `tutor/bank/`。
2. 盲答：`node tutor/review.js show <章-回>` 只印題目。只用教材回答每一題確認題和探底題，寫下答案和「有沒有第二個說得通的選項」，再往下。
3. 核對：`node tutor/review.js grade <章-回> <答案…>`。這時才看答案、`why`、`reply`、`reteach`、`deeper`、`evidence`。
4. 逐字核對說法。教材不夠時讀 `/Volumes/LinuxSrc/linux`（v7.4，唯讀）。計算題重算一次。

P1（必須修）：答案錯、有第二個說得通的選項、寫了錯的事實、只靠教材答不出來、洩漏後面題目的答案。
P2（建議修）：語氣、長度、用聽的不好懂、比喻沒寫適用範圍、`evidence` 不夠直接。

你可以直接改題庫修掉 P1 和 P2，只改必要的字。改到題意或答案的題目，要請另一個審題者重新盲答，所以不要自己標通過，列在回報的「需要重審」。
同一題改兩次仍不行，就整題重寫。
沒有 P1、或只做了文字修正的回：`node tutor/review.js pass <章-回> --blind <答對>/<總數> --note "<一句話>"`。
改完任何題庫都要再跑一次 `tools/bank-brief.md`「檢查」的指令。題庫改過後要重新 `pass`，因為關卡會比對內容。
只改自己那一章的 `tutor/bank/` 和 `tutor/reviews/`。不執行 git、inject、build。教材正文的錯只回報。
