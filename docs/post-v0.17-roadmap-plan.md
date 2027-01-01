# v0.17.0 後續待辦與執行路線圖

> **文件角色：階段／設計計畫快照。** 本文承接已收尾的 [v0.15.0 後續待辦與執行路線圖](archive/post-v0.15-roadmap-plan.md)，整理 `v0.17.0` 正式發行後的核准執行順序、驗收門檻與暫緩邊界；不預先佔用 ADR 或 Schema 編號（需寫 ADR 時於開工當下取號）。最新交付與能力邊界以 [產品現況](project-state.md)、[handoff](../handoff.md) 與 [DEV_LOG](../DEV_LOG.md) 為準。

- 建立日期：2026-12-25
- 基準提交：`f26ec93`（`v0.17.0` 發行與履歷同步）

---

## 1. 排序原則

1. **先補清 `v0.17.0` 完整單元測試驗證債**：先在最新 `main` 跑完整 8-shard 單元測試與 `section-offset-cost`；有任何失敗依 [AGENTS.md](../AGENTS.md) §3.6 立即追查並評估是否發佈 `v0.17.1`。
2. **同步文件與現況基線**：將停在 2026-11-05 的 [產品現況](project-state.md) 對齊至 `v0.17.0`，收尾舊路線圖並存檔本計畫，避免後續對話讀到過期狀態。
3. **補齊幾何品質硬缺口（導角破面閘門）**：[ADR 0214](adr/0214-fillet-tolerance-gate.md) §7 已明確記載 `Kernel.chamfer` 缺乏 `BRepCheck` 與容差檢查；先以現有語料實測分布定門檻，再用真實破面／模糊測試鎖住。
4. **再做 MCP 組合件隔離與運動研究效能**：將無頭組合件檢視／運動研究納入可強殺執行緒隔離與逾時保護，並以步長／對稱捷徑加速多圈環狀複本掃描。
5. **缺實機回饋或需求未拍板者不預先開工**：其餘 MCP 組合件阻擋暫緩等 5 個真實組合件實機回饋；運動研究影片輸出列為需使用者確認。

---

## 2. 路線圖一覽

| 順序 | 編號 | 項目 | 目標與範圍 | ADR／Schema | 狀態 |
|---|---|---|---|---|---|
| 0 | P17-0 | `v0.17.0` 完整單元測試驗證債 | 在 `main`（`f26ec93`）手動觸發 `repository-integrity.yml`（`workflow_dispatch`）跑 8-shard 全量單元測試與 `section-offset-cost`；有失敗立即追查並評估 `v0.17.1` | 免 ADR／不升版 | 已完成（2026-12-25，run `51746840981` 全綠，無須 `0.17.1`） |
| 1 | P17-1 | 產品現況與路線圖文件對齊 | 更新 [產品現況](project-state.md) 至 `v0.17.0`、標記 [archive/post-v0.15-roadmap-plan.md](archive/post-v0.15-roadmap-plan.md) 收尾、存檔本檔 | 免 ADR／不升版 | 已完成（2026-12-25） |
| 2 | P17-2 | 導角容差與破面檢查（補完 [ADR 0214](adr/0214-fillet-tolerance-gate.md)） | 為 `Kernel.chamfer` 補上 `BRepCheck` 與最大容差閘門；先量測現有語料分布定門檻，補破面回歸、隨機模糊測試與突變驗證 | 擴充 [ADR 0214](adr/0214-fillet-tolerance-gate.md) §8／不升版 | 已完成（2026-12-25） |
| 3 | P17-3 | MCP 組合件檢視／運動研究執行緒隔離與逾時＋環狀陣列步長捷徑 | 無頭 `AssemblySession` 檢視／干涉／運動研究隔離至可強殺 Worker 並加硬逾時（相容 Tauri sidecar）；運動研究繞軸多圈環狀複本步長捷徑加速 | [ADR 0308](adr/0308-mcp-assembly-worker-and-circular-motion-shortcut.md)／不升版 | 已完成（2026-12-25） |
| 暫緩 | P17-D1 | MCP 組合件其餘 `subsetProblems` 阻擋 | 隱藏／抑制元件、爆炸視圖、抑制配合、其餘配合種類、跨次組合件 `turn`／`pattern` 軸 `path` | 待定 | 等 `v0.17.0` 實機回饋 |
| 需確認 | P17-D2 | 運動研究影片輸出 | 時間軸動畫匯出影片（格式、解析度／影格率與 UI 入口待確認） | 待定 | 需使用者確認後立項 |
| 外部 | P17-E | 實機與外部環境待驗 | Windows `v0.17.0` 安裝檔實機重測、5 個真實組合件以 `v0.17.0` 實機試用、舊版 WebView2、真實 NAS 共用資料夾 | — | 等使用者實機環境 |

---

## 3. 各項執行規格與驗收門檻

### 0. 補跑 `v0.17.0` 完整單元測試（P17-0）

- **動機**：`v0.17.0` 發佈前執行了 `repository-integrity.yml` 的精選矩陣與 `windows-release-package.yml`，尚未在 `f26ec93` 上跑完 8-shard 全量單元測試與 `section-offset-cost`。
- **執行**：於 `main`（`f26ec93`）觸發 `gh workflow run repository-integrity.yml --ref main`（run `51746840981`）。
- **驗收**：`integrity`（Ubuntu／Windows）、`full-suite`（shard 1–8）與 `section-offset-cost` 全綠；若有任一失敗，依 [AGENTS.md](../AGENTS.md) §3.6 追查根因並評估是否發佈 `v0.17.1`。

---

### 1. 文件現況與路線圖對齊（P17-1）

- **內容**：
  1. 更新 [docs/project-state.md](project-state.md) 對齊 `v0.17.0`（涵蓋 ADR 0302／0303／0304／0305／0306／0307、草圖尺寸守門與「全部顯示」、macOS CI 停用與 `v0.17.0` 驗證現況）。
  2. 標記 [docs/archive/post-v0.15-roadmap-plan.md](archive/post-v0.15-roadmap-plan.md) 已收尾並指向本檔。
  3. 存檔本檔並執行 `npm run docs:sync` 與 `npm run prepush` 確認連結與索引一致。

---

### 2. 導角容差與破面檢查（P17-2，補完 ADR 0214）

- **現況根因**（[ADR 0214](adr/0214-fillet-tolerance-gate.md) §7）：
  - `Kernel.fillet` 已有 `BRepCheck` 與最大容差閘門（`maxTolerance > minRadius * 0.25` 拒絕並以 `feature.filletTolerance` 說明）；
  - `Kernel.chamfer` 目前既無 `BRepCheck` 也無容差閘門，且未曾對既有語料做容差分布量測。
- **實作重點**：
  1. **語料先行量測**：在修改門檻前，量測現有測試套件中所有 `Kernel.chamfer` 結果的 `isValid`、`maxTolerance`、相對導角距離比值（對等距與雙距離／距離＋角度模式分別以最小有效尺度計）與網格開邊數，取得正常群與損壞群的真實分布。
  2. **閘門與錯誤訊息**：在 [`packages/kernel/src/kernel.ts`](../packages/kernel/src/kernel.ts) 為 `Kernel.chamfer` 補上有效性與容差檢查，並補齊雙語（`zh-TW`／`en`）錯誤訊息（顯示實測容差、導角尺度與建議處理方式，不靜默壓縮容差或修改使用者數值）。
  3. **紅隊與回歸測試**：建立真實破面／邊界重現（含等距、非對稱雙距離、距離＋角度、相鄰特徵重合邊）與 ≥ 100 組隨機模糊測試（對照獨立網格開邊計數），外加反向突變測試（停用門檻必轉紅）。
- **驗收門檻**：
  - 新增導角容差測試全過且突變全轉紅；既有導角／圓角／零件測試全綠；
  - 更新 [ADR 0214](adr/0214-fillet-tolerance-gate.md)、[產品現況](project-state.md)、[DEV_LOG](../DEV_LOG.md)（含紅隊四問）與 [handoff](../handoff.md)；`npm run docs:sync` 與 `npm run prepush` 全綠。

---

### 3. MCP 組合件檢視／運動研究執行緒隔離與逾時＋環狀陣列步長捷徑（P17-3）

- **3a — MCP 組合件執行緒隔離與硬逾時**：
  - 承接 [ADR 0306](adr/0306-mcp-rebuild-worker-isolation.md) 經驗，將無頭 `AssemblySession` 的高耗時運算（組合件求解／干涉檢查／運動研究掃描）隔離至可強殺的 Node `worker_threads`，提供明確 `timeout_ms` 驗證與硬強殺恢復，避免大型組合件或病態掃描卡死 MCP 主執行緒並能徹底回收 Worker WASM Heap，同時維持 Tauri sidecar 打包相容性。
- **3b — 運動研究環狀陣列步長捷徑**：
  - 針對 [ADR 0301](adr/0301-assembly-motion-study.md) §12 記錄的已知限制（繞組合件軸均勻環狀陣列之大量複本旋轉多圈時耗時過長），在不犧牲接觸／餘隙精度與不改變停止原因語意的前提下，利用旋轉週期與步長對稱性（或等效嚴格幾何剪枝）縮減重複距離計算，並以隨機對照獨立距離驗證零誤差退化。
- **驗收門檻**：
  - 兩項均須具備真實量測前後對照、隨機對照真值測試、突變驗證全轉紅、`liveShapes` 守恆、`npm -w @3db/mcp run build` 與 `npm run prepush` 全綠，開工時取正式 ADR 號。

---

## 4. 第二波規劃（Wave 2：深度審查勘誤後真餘項，2026-12-25）

第一波核准項目（P17-0～P17-3）已完成並推送（`3d7b299`、`92de910`；並於後續提交修復 `92de910` 引入之 `session.onDispose` CI 失敗）。

2026-12-25 逐檔核對程式碼與 [ADR 0203](adr/0203-floating-editor-assembly-source-and-live-extrusion.md)–[0308](adr/0308-mcp-assembly-worker-and-circular-motion-shortcut.md) 後，已從原草案移除 **8 項其實早已交付的幽靈待辦**（並已補齊至 [產品現況](project-state.md)）：工程圖文字自由二維偏移（`textOffset`）、跨尺寸對齊磁吸（`snapDimensionLine`）、平面直邊導角重建求值與斜退縮（[ADR 0225](adr/0225-tapered-chamfer-callout.md)／[0298](adr/0298-slant-corners.md)）、持久交點／虛交點參照（`'intersection'`）、草圖獨立 `split`（線／弧／圓，[ADR 0222](adr/0222-sketch-split-probe.md) §10）、草圖軸鏡射 hover 預覽與進階探針（[ADR 0228](adr/0228-sketch-curve-offset-probe.md)–[0230](adr/0230-sketch-spline-g2-probe.md)）、連動草圖陣列群組事後編輯（[ADR 0273](adr/0273-sketch-pattern-group-editing.md)）、選單釘選與自訂（[ADR 0270](adr/0270-menu-layout-and-command-search.md) §6）、以及兩段式組合件就地編輯與檔案級外部參照連結（[ADR 0274](adr/0274-assembly-in-place-part-edit.md)）。

以下僅保留經程式碼確認的**真實剩餘缺口**，依風險、日常價值與架構影響排序（開工時再取 ADR／Schema 號，不預先佔號）：

### 4.1 Wave 2 分批一覽

| 順序 | 編號 | 項目 | 真實範圍與技術方案 | Schema／架構影響 | 狀態 |
|---|---|---|---|---|---|
| 1 | W2-1 | 運動研究影片輸出 | 以已解算的 `result.frames` 執行**決定性離線逐格繪製與編碼**（避免即時 `captureStream`＋`MediaRecorder` 在重場景掉格或 CI 抖動），支援解析度、FPS、單程／往返；使用者選定 **MP4（H.264）**，以 `VideoEncoder` 編碼、自寫 MP4 封裝——**已完成**（[ADR 0313](adr/0313-motion-study-film.md)）。註：鏡射步長捷徑（`mirrorDrift`）僅有單一複本且無實測瓶頸，降為選配不列主線 | 不升版 | 完成 |
| 2 | W2-2 | 工程圖與 3D 互動真缺口 | ① [ADR 0282](adr/0282-drawing-feature-callouts.md) 特徵文字標註（螺紋／孔口倒角／長錐面）連動模型重建並接線至 App 單視圖自動標註——**已完成**（[ADR 0309](adr/0309-drawing-words-follow-the-model.md)）；② 跨視圖重複尺寸：自動標註時略過並告知數量，不動既有尺寸——**已完成**（[ADR 0310](adr/0310-automatic-dimensions-not-repeated.md)）；③ 剖面逐件手動剖面線樣式，只限該剖面視圖——**已完成**（[ADR 0311](adr/0311-section-hatching-of-single-parts.md)）；④ 3D 畫布其餘特徵操控器（旋轉角／圓角半徑／導角距離）——**已完成**（[ADR 0312](adr/0312-value-handles-on-the-model.md)） | 低～中（視是否存每件樣式決定） | ①②③④ 完成 |
| 3 | W2-3 | 進階草圖擴充（按需排程） | 承接既有技術探針落地產品功能：① 持久化自由曲線偏移——**已完成**（[ADR 0315](adr/0315-spline-offset-curve.md)，零件格式 v99）；② 交叉／分岔輪廓子區域分割——**已完成**（[ADR 0316](adr/0316-areas-between-crossing-curves.md)，零件格式 v100）；③ 樣條／Bézier 分割——**已完成**（[ADR 0314](adr/0314-splitting-splines.md)）；④ 樣條端點 G2——**已完成**（[ADR 0317](adr/0317-equal-curvature-joins.md)，零件格式 v101） | 中 | ①②③④ 完成 |
| 4（長期） | W2-4 | 大型架構級藍圖 P2 待辦池 | ① **模型組態與設計表格**（跨零件／BOM／工程圖／MCP）；② **組合件就地編輯跨元件幾何關聯**（就地編輯時投影／參照另一元件幾何）與 **MCP 端 `FileRef.link` 外部參照管理**（[ADR 0274](adr/0274-assembly-in-place-part-edit.md) §2）；須單獨技術評審與立項 | 高（必升 Schema 與跨模組架構） | ②的跨元件參照已完成（[ADR 0324](adr/0324-assembly-context-references.md)，見 §6）；①模型組態與②的 MCP 端參照管理仍為長期池（獨立立項） |

### 4.2 各批驗收準則（共用）

- **幾何／求解類（W2-2 自動標註與去重、W2-3）**：真實核心／PlaneGCS 真值比對、≥ 60～100 組隨機模糊測試、突變驗證全轉紅、`liveShapes` 守恆。
- **UI／輸出類（W2-1、W2-2 操控器與樣式）**：新增或更新瀏覽器腳本並跑完整 `npm run verify:ui`（0 失敗、0 Console 錯誤）；影片輸出須以真實編碼檔案頭與影格數驗證（不靠 mock），遵守主執行緒 0 WASM 與 `npm run prepush` 全綠。
- **不混入暫緩與實機項**：P17-D1（MCP 組合件其餘 `subsetProblems`）與 P17-E（Windows 安裝檔／5 個真實組合件實機試用等）維持獨立追蹤，不阻塞 Wave 2。

---

## 5. v0.19.0：六個小缺口（使用者 2026-12-26 裁定）

第二波 W2-1～W2-3 已完成並隨 `v0.18.0` 公開。使用者回報的問題隨時優先；其餘依序進行，做完發一次 `v0.19.0`。

| 順序 | 項目 | 狀態 |
|---|---|---|
| 1 | 端點相切折返檢查 | 已完成（[ADR 0318](adr/0318-smooth-tangency.md)） |
| 2 | 樣條修剪與延伸 | 已完成（[ADR 0319](adr/0319-trim-and-extend-splines.md)） |
| 3 | 曲率梳 | 已完成（[ADR 0320](adr/0320-curvature-comb.md)） |
| 4 | 點圖上的剖面線選零件 | 已完成（[ADR 0321](adr/0321-choose-a-part-by-its-hatching.md)） |
| 5 | 找出舊圖上重複的尺寸；一併修正第 2 張圖頁起的批次編輯 | 已完成（[ADR 0322](adr/0322-find-repeated-dimensions.md)，PR #26 已合併） |
| 6 | 更多拖曳把手（變化半徑圓角、導角角度） | 已完成（[ADR 0323](adr/0323-variable-radius-and-chamfer-angle-handles.md)） |

六項都已完成。接下來：

1. 完整 `verify:ui` 已跑（333 項，1 項失敗，原因是雲端網路擋住字型，見 [DEV_LOG](../DEV_LOG.md)）；使用者 2026-12-27 接受這個結果，`v0.19.0` 已於同日公開（[版本履歷](desktop-release-history.md)）。
2. 評估「在組合件裡參照別的零件來畫」（W2-4 ②），見 §6。

---

## 6. 下一項：在組合件裡參照別的零件來畫（已裁定；第 1～4 片都完成，待使用者以真實組合件試用）

使用者 2026-12-26 選定為下一個大型功能；2026-12-27 先決定不開工，同日稍後改為開始寫評估，當日再以選擇題裁定開工與 §7 的四個問題。**[ADR 0324](adr/0324-assembly-context-references.md)：第 1 片（資料格式、單獨重算、三處讀檔、環檢查）、第 2 片（組合件更新迴圈、不穩定整批還原、存檔確認）、第 3a 片（顯示並點選其他零件，PR #36 已合併）與第 3b 片（建立外部參照、復原、環拒絕）、第 4 片（外部參照清單、鎖住、改接、斷開、找不到時的警告與說明）皆已完成；接下來請使用者用真實組合件試一次**；[評估](assembly-context-references-plan.md)保留當時的範圍與要求。已定方向更新為：鎖住單位＝對方零件、存檔＝畫面更新＋儲存時確認、找不到檔案＝沿用最後線條並警告、第一版只支援 `.3dbx`。

### 6.1 使用者已定的方向（不必再問）

- 被參照的零件改了，參照它的零件**自動跟著改**。
- 可以鎖住，鎖住後不跟著改；**2026-12-27 裁定改為以「對方零件」為單位**（一次鎖住從它取來的所有線），覆蓋原本「個別鎖住某個參照」。
- 第一版支援三種：孔和圓、邊線和外形輪廓、平面位置。

### 6.2 現在已經有的

- 組合件就地編輯零件與檔案層級的連結狀態（跟隨／鎖住／斷開）：[ADR 0274](adr/0274-assembly-in-place-part-edit.md) §11、§12。`FileRef.link` 管的是整個檔案，不是單一參照。
- 就地編輯只支援組合件直接持有的零件，子組合件裡的不支援（ADR 0274 §11.5）。
- 藍圖對應項目：B4.4 一般外部參考、C15.17 由上而下設計（[藍圖](blueprint.md)）。

### 6.3 評估要回答的問題

1. **存在哪裡**：參照要記錄哪個組合件、哪個元件、哪個元素。零件檔可以單獨開啟，也可能同時用在多個組合件，這時以誰為準？
2. **單獨開啟零件時**：找不到組合件或被參照的零件時，畫面上顯示什麼？是否保留最後一次的形狀？
3. **元件位置改變時**：被參照的零件沒改，但配合讓它移動了，草圖要不要跟著動？
4. **循環**：甲參照乙、乙又參照甲，或參照影響配合、配合又影響參照，怎麼發現並拒絕？
5. **更新順序與復原**：自動跟著改會動到另一個零件檔。何時寫檔、復原算在哪一份文件、檔案被別人改過時怎麼辦？
6. **參照遺失**：被參照的孔或邊刪掉、改名後，如何告知並重新指定？
7. **格式與相容**：零件與組合件格式是否都要升版，舊版程式開啟時會不會畫錯而不報錯？
8. **影響範圍**：工程圖、BOM、STEP 匯出、MCP 與「共用零件」提示各要改什麼？
9. **成本**：大型組合件裡改一個零件會連帶重算多少，記憶體成長多少？要有實測，不用推估。

### 6.4 完成條件

- 一份評估文件：各問題的答案與依據、至少兩種做法的比較與建議、分批切片、風險、每一批的驗收方式。
- 技術上不確定的地方用探針量過，附指令與數字；探針不進產品程式。
- 列出需要使用者決定的事項，一次問完。
- 使用者同意後才取 ADR 號並動工。

---

## 7. v0.20.0 之後（2026-12-29）

§2～§6 核准的項目都已完成。`v0.20.0` 之後的改動來自使用者回報與修正，集中在 `v0.21.0`（2026-12-29 已公開）：

- 組合件屬性面板的定義狀態、結合清單與位姿（[ADR 0326](adr/0326-assembly-property-manager-groups.md)、[ADR 0327](adr/0327-assembly-pose-and-feature-panels.md)）。
- 模型視窗預設不畫網格（[ADR 0328](adr/0328-model-grid-off-by-default.md)）。
- 自動出圖變快、多頁工程圖缺線條與頁籤點不動、數值控點出現在舊位置（見 [DEV_LOG](../DEV_LOG.md)）。

`v0.21.0` 之後的改動集中在 `v0.22.0`（2026-12-30 已公開）：

- 草圖吸附其他零件的端點與圓心（[ADR 0330](adr/0330-sketch-snaps-to-other-parts.md)）。
- 組合件剖面圖裡，離剖面線原點遠的零件補上剖面線（[ADR 0332](adr/0332-section-cuts-parts-far-from-the-plane-origin.md)）。
- 模型網格固定在水平地面（[ADR 0329](adr/0329-model-grid-on-the-ground.md)）。
- 網站更新後，舊分頁載入不到程式檔時會提示（[ADR 0331](adr/0331-files-gone-after-a-deployment.md)）。

`v0.22.0` 之後只有修正，集中在 `v0.22.1`（2026-12-30 已公開）：另存快速鍵、固定零組件的位置、欄位內存檔、檔案對話框後的快速鍵、字型權限詢問的時機。內容見[版本履歷](desktop-release-history.md)。

`v0.22.1` 之後的改動已在 `main`，**還沒有發布新版本**（2027-01-01）：

- 干涉檢查的答案會核對（[ADR 0333](adr/0333-interference-answers-are-checked.md)）；工程圖表格的欄寬依文字決定。
- 內建 ISO 80369-7 接頭（[ADR 0334](adr/0334-iso-80369-7-connectors.md)）；取消零件範本（[ADR 0337](adr/0337-remove-part-templates.md)）。
- 組合件自選零件顏色（[ADR 0335](adr/0335-chosen-part-colors-in-an-assembly.md)）；隱藏側邊欄與上方選單（[ADR 0336](adr/0336-hide-the-sidebar-and-the-top-menu.md)）。
- 次組合件內的零件可以點選、隱藏與抑制（[ADR 0338](adr/0338-hide-or-suppress-inside-a-sub-assembly.md)）。
- 比照 SolidWorks 的三批組合件功能，全部完成：選取與隔離（[ADR 0339](adr/0339-gather-and-isolate-components.md)）、改變結構（[ADR 0340](adr/0340-change-the-structure-of-an-assembly.md)）、機械結合與彈性次組合件（[ADR 0341](adr/0341-mechanical-mates.md)、[ADR 0342](adr/0342-flexible-sub-assemblies.md)）。

還沒開工的項目：

| 項目 | 等什麼 |
|---|---|
| 齒條、螺釘、鉸鏈、狹槽、萬向接頭結合的畫面操作測試 | 不用等，可以直接做：目前只有計算測試，瀏覽器腳本只做了齒輪 |
| 發布新版本 | 等使用者決定；發布前先確認每晚排程的完整單元測試包含 PR #87 且通過 |
| 凸輪從動件結合 | 沒有排程：需要另一種方程式（ADR 0341） |
| SpeedPak、皮帶、智慧型扣件 | 先不做（第三批規劃時的範圍） |
| 外部參照以真實組合件試用，影片在使用者的播放器看一次 | 不另外安排（使用者 2026-12-30）：平常用到再回報 |
| 開工程圖時的字型權限提示 | 已修正（2026-12-30，`v0.22.1`）：匯出需要中文字型的 PDF 時才問，見 [DEV_LOG](../DEV_LOG.md) |
| MCP 組合件其餘限制（P17-D1） | 等真實組合件的試用結果再決定（使用者 2026-12-30） |
| 模型組態與設計表格（W2-4 ①） | **擱置**（使用者 2026-12-30）：[評估](configurations-plan.md)已寫，但目前沒有真實的系列零件可以驗收；有了再依其 §7 決定 |
| MCP 端外部參照管理（W2-4 ② 的其餘部分） | **先不做**（使用者 2026-12-30）：程式畫面上已能管理 |
| 給外部代理的 MCP 操作手冊 | 已完成（2026-12-30）：[操作手冊](mcp-agent-guide.md) |
