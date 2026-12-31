-- 排名不用每次讀全部玩家：前幾名走索引，其他人的名次看這張表。只加東西，舊版程式照樣能用。
-- 0001 已經套用在線上的資料庫，一個字都不要改，要改資料表就新增下一個檔。它的註解有兩點以這裡為準：
--   共用資料庫的可以是同一個帳號的任何幾個網站。visits 要讀者同意才有，讀者取消時整批刪掉。

-- 每個網站一列：各種「上完幾堂」各有幾人，例如 {"3":12,"5":4}。沒有任何人的代號或暱稱
CREATE TABLE boards (
  site TEXT PRIMARY KEY,
  at INTEGER NOT NULL,
  body TEXT NOT NULL
) WITHOUT ROWID;

CREATE INDEX players_rank ON players (site, blocked, finished DESC, reached);
