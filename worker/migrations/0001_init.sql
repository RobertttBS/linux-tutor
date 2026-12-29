-- 兩個網站共用一個資料庫，用 site 欄分開。zephyr-tutor 和 linux-tutor 的這個檔要逐字相同。
-- 不存 email、Google 名稱、IP，也不存每個人什麼時候看了哪一回。

-- 每個瀏覽器上過哪幾回。visitor 是瀏覽器自己產生的隨機編號，不連到任何帳號
CREATE TABLE visits (
  site TEXT NOT NULL,
  visitor TEXT NOT NULL,
  lesson TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (site, visitor, lesson)
) WITHOUT ROWID;

-- 每一回的人數。從 visits 算得出來，另外存是為了每次只讀幾列
CREATE TABLE counts (
  site TEXT NOT NULL,
  lesson TEXT NOT NULL,
  started INTEGER NOT NULL DEFAULT 0,
  finished INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (site, lesson)
) WITHOUT ROWID;

-- 自己選擇加入排名的人。id 是 Google 帳號代號的雜湊；nick_key 用來擋重複的暱稱
CREATE TABLE players (
  site TEXT NOT NULL,
  id TEXT NOT NULL,
  nickname TEXT NOT NULL,
  nick_key TEXT NOT NULL,
  finished INTEGER NOT NULL DEFAULT 0,
  reached INTEGER NOT NULL DEFAULT 0,
  blocked INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (site, id)
) WITHOUT ROWID;
CREATE UNIQUE INDEX players_nick ON players (site, nick_key);

CREATE TABLE finishes (
  site TEXT NOT NULL,
  player TEXT NOT NULL,
  lesson TEXT NOT NULL,
  PRIMARY KEY (site, player, lesson)
) WITHOUT ROWID;

-- 登入排名的裝置。只存通行碼的雜湊
CREATE TABLE sessions (
  token TEXT PRIMARY KEY,
  site TEXT NOT NULL,
  player TEXT NOT NULL,
  expires INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX sessions_player ON sessions (site, player);

-- 每天的用量上限。day 是 UTC 日期，舊的由每天的排程刪掉
CREATE TABLE quota (
  day TEXT NOT NULL,
  key TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (day, key)
) WITHOUT ROWID;
