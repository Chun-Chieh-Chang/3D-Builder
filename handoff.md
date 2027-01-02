# 交接與接續工作

## 接手從這裡開始（2027-01-02）

- **現況**：`v0.23.1` 已公開（2027-01-02），是從 3D-Craft 搬回的記憶體修正、視圖加速與四項小修正；未做實機安裝。驗證與雜湊見[版本履歷](docs/desktop-release-history.md)；打包流程的升級基準已改為 `0.23.1`。模型組態與設計表格由使用者擱置（見路線圖 §7）。沒有進行中的項目。
- **路線圖**：核准的項目都已完成，剩下的在等使用者試用或決定，見[路線圖](docs/post-v0.17-roadmap-plan.md) §7。**使用者回報的問題隨時優先**。
- **開工步驟**：
  1. `git switch main`、`git pull`、`npm ci`。本機跑全量單元測試要用 Node 26；Node 22 會讓兩個零件辨識測試失敗。
  2. 讀 `AGENTS.md`、本節與路線圖 §7。
  3. 確認沒有別的工作階段在做同一項，再開自己的分支。ADR 編號開工時才取、提交前再查一次，目前最後一號是 0345。
- **合併 PR**：自己開的 PR 在檢查通過後自行合併、更新主資料夾、刪除已合併的分支，再回報；發布新版本仍要先問。條件見 `AGENTS.md` §2.3。
- **目前格式版本**：零件 v104、組合件 v12、工程圖 v53。
- **還沒驗證**：`v0.23.1` 的安裝檔實機安裝、5 個真實組合件、舊版 WebView2、NAS。使用者平常用到再回報。
- **完整 `verify:ui`**：在隔離的 worktree 跑，期間不改原始碼，同時跑的組數以記憶體為準；環境變數 `VERIFY_UI_ORIGIN`、`VERIFY_UI_DEBUG_PORT`、`VERIFY_UI_SAMPLES_PORT` 分開。頁面在瀏覽器裡停住時，先保留現場與日誌，不要只重跑。

## 2027-01-02 — 桌面版的內容安全政策（ADR 0344，分支 `claude/desktop-csp-855696`）

- **結果**：打包後的桌面版只接受程式自己的檔案、兩個字型資料夾與本機的 AI 控制，其他來源都會被擋；網頁版不變。詳見 [ADR 0344](docs/adr/0344-desktop-content-security-policy.md)。還沒有隨新版本發布。
- **接手注意**：桌面版要用到新的外部網址、`blob:`、頁內樣式，或新增載入 OCCT 的 Worker 時，必須同時改政策，否則只有打包後的程式會壞。`tests/phase5/desktop-csp.test.ts` 會提醒；實際驗證用 `scripts/verify-desktop-csp.mjs`，「Windows release package」流程也會跑。
- **還沒驗證**：「另存新檔」對話框、真實網路資料夾、DWG 轉換、運動影片、舊版 WebView2。
- **順帶發現，已修正**：零件畫面測量時點到空白處，面板原本會一直顯示「找不到要測量的元素」；現在不會改變已選的元素。

## 2027-01-02 — 重建變快（ADR 0345，分支 `claude/sds-rebuild-speed-64423b`）

- **結果**：`sds-plus-bit` 重建由 4.4 秒降到 1.8 秒，幾何、名稱、體積與改前完全相同。詳見 [ADR 0345](docs/adr/0345-rebuild-works-things-out-once.md)。還沒有發布。
- **接手注意**：`Kernel.topology` 傳回共用的物件，不得改寫；只要體積時用 `massVolume`。

## 2027-01-02 — 從 3D-Craft 搬回改善（ADR 0343，分支 `claude/port-from-3d-craft`）

- **結果**：libcascade 升到 3.1.0，記憶體不再隨螺紋、布林、視圖成長；沿螺紋的視圖由 21.7 秒降到 2.6 秒（四個視圖）；另有四個小修正。詳見 [ADR 0343](docs/adr/0343-freed-memory-and-thread-views.md)。
- **接手注意**：`delete()` 現在真的會釋放，新程式依 `AGENTS.md` §3.5 處理 OCCT 物件。
- **使用者要知道的**：沿螺紋方向看的視圖線條與舊版不同，標註在這類線條上的圖要檢查一次；STEP 面顏色的修正要重新匯入才會生效。
- **後續，都已完成**：桌面版的內容安全政策見 ADR 0344；`sds-plus-bit` 的重建時間見 ADR 0345。
- **3D-Craft 已停止開發**，版本庫保留供查閱；決定與證據見它的[決策報告](https://github.com/Chun-Chieh-Chang/3D-Craft/blob/main/docs/design/rust-rewrite-decision.md)。

## 2027-01-01 — 五種機械結合的畫面操作測試，與拖曳修正（分支 `claude/mechanical-mates-e2e`）

- **結果**：齒條、螺釘、鉸鏈、狹槽、萬向接頭都在瀏覽器以滑鼠操作驗證過（`manual-mechanical-mates.js`）。測試抓到一個拖曳錯誤並已修正：沿著銷的軸向看過去拖曳時，銷被擋住後會沿視線方向移到很遠的地方，畫面上看不出來。詳見 [ADR 0341](docs/adr/0341-mechanical-mates.md)。
- **使用者要知道的**：`v0.22.1` 也有這個拖曳錯誤，同軸結合就會發生；`v0.23.0` 已修正。零件在上視圖拖過之後如果「不見了」，復原或重新輸入位置即可。
- **接手注意**：拖曳不再使用與視線夾角小於約 2° 的自由方向；要沿那個方向移動，換視角或用座標軸把手。

## 2027-01-01 — 各工作階段總盤點（沒有改產品程式碼）

- **結果**：列得到的 11 個工作階段都已停下，沒有未提交的修改，沒有開著的 PR；PR #76～#87 都已合併。查核方式見 [DEV_LOG](DEV_LOG.md) 同日。
- **後續，已完成（同日）**：
  - 完整單元測試已包含 PR #87 與 #89，全部通過（run `53152652073`）；新版本已發布為 `v0.23.0`。
  - 經使用者同意，刪除三個舊的工作資料夾（`e6-check`、`motion-film-colour-5f30b2`、`snap-other-parts`）與本機分支 `claude/snap-other-parts`、`claude/assembly-context-references-slice3`。後者有兩個提交不在 `main`（`356e981e` 設計筆記、`96eedd73` 未驗證的草稿），功能已由 ADR 0324 第 3a、3b 片完成。

## 2027-01-01 — 彈性次組合件與機械結合，比照 SolidWorks 第三批（ADR 0341、0342，分支 `claude/flexible-and-mechanical-mates`）

- **結果**：次組合件可逐一設為彈性，直接拖曳裡面的零件；新增齒輪、齒條、螺釘、鉸鏈、狹槽、萬向接頭結合。詳見 [ADR 0341](docs/adr/0341-mechanical-mates.md)、[ADR 0342](docs/adr/0342-flexible-sub-assemblies.md)。
- **沒有做**：凸輪從動件結合；MCP 對這兩項會拒絕並說明。

## 2027-01-01 — 改變組合件的結構，比照 SolidWorks 第二批（ADR 0340，分支 `claude/assembly-structure`）

- **結果**：解散次組合件、零件移入移出、取代選取的零組件、隨結合複製、就地編輯次組合件裡的零件。詳見 [ADR 0340](docs/adr/0340-change-the-structure-of-an-assembly.md)。
- **後續**：第三批見上一則。

## 2027-01-01 — 組合件的選取與隔離，比照 SolidWorks 第一批（ADR 0339，分支 `claude/assembly-select-and-isolate`）

- **結果**：Shift 連選、Ctrl 框選反轉、選取其他、選取相同、內部零件透明、隔離。詳見 [ADR 0339](docs/adr/0339-gather-and-isolate-components.md)。
- **後續（使用者已看過順序）**：第二批見上一則；第三批機構（彈性次組合件、機械結合）。模型組態、SpeedPak、皮帶、智慧型扣件先不做。

## 2027-01-01 — Ctrl 加選與框選都能選到次組合件內的零件（ADR 0047 補充，分支 `claude/inner-multi-select`）

- **結果**：圖面與設計樹都可 Ctrl 加選內部零件，可與一般零組件混選，右鍵一次隱藏或抑制全部。框選選到框內的內部零件；整個次組合件都在框內時，選取的是次組合件本身。

## 2027-01-01 — 在上層單獨隱藏或抑制內部零件（ADR 0338，分支 `claude/inner-part-states`）

- **結果**：設定存在上層組合件（`innerStates`，組合件 v11），次組合件的檔案不變。詳見 [ADR 0338](docs/adr/0338-hide-or-suppress-inside-a-sub-assembly.md)。
- **接手注意**：自己組來源樹的新程式，要在最上層呼叫一次 `withInnerStates`，否則會看到被抑制的零件。v11 的檔案，`v0.22.1` 以前的版本打不開。

## 2027-01-01 — 次組合件內的零件可在設計樹與圖面點選（ADR 0047 補充，分支 `claude/select-inner-parts`）

- **結果**：在設計樹或圖面左鍵只選該零件，右鍵可開啟零件或所屬的次組合件。詳見 [ADR 0047](docs/adr/0047-rigid-sub-assemblies.md) 最後一節。
- **接手注意**：選取記在 `innerPicks`（可多個，`selectedComponents` 可同時有整個零組件），此時 `selected` 為 null；要讓新指令支援次組合件內的零件，必須明確讀 `selection()`。

## 2027-01-01 — 取消零件範本（ADR 0337，分支 `claude/remove-part-templates`）

- **結果**：「新零件（範本）…」已移除；「ISO 80369-7 接頭」可用在沒有本體的零件；新零件的材質、小數位數與品質在「系統選項」設定。詳見 [ADR 0337](docs/adr/0337-remove-part-templates.md)。
- **接手注意**：零件的 `draftStandard` 只留在檔案格式裡，沒有作用也沒有介面；工程圖的標準是另一個設定。

## 2027-01-01 — 隱藏側邊欄與上方選單（ADR 0336，分支 `claude/maximize-view`）

- **結果**：側邊欄與上方選單可以隱藏，滑鼠移到邊緣時滑出，右鍵選單也能切換。檔案格式不變。詳見 [ADR 0336](docs/adr/0336-hide-the-sidebar-and-the-top-menu.md)。
- **接手注意**：新的組合件指令若把欄位放在左側面板，會自動暫時顯示側邊欄（`App.tsx` 的 `sidebarNeeded`）；圖面的新右鍵選單要經過 `withGrid` 才會有這兩個選項。

## 2027-01-01 — 組合件自選零件顏色（ADR 0335，分支 `claude/assembly-part-colors`）

- **結果**：組合件的「外觀」可為每個零件檔選顏色，存進組合件檔，匯出時也帶著。詳見 [ADR 0335](docs/adr/0335-chosen-part-colors-in-an-assembly.md)。
- **接手注意**：顏色以零件檔路徑記錄；會改寫 `files` 路徑的新程式，也要改寫 `partColors`。組合件 v10 的檔案，`v0.22.1` 以前的版本打不開。
- **還沒做**：工程圖不顯示這些顏色；MCP 沒有設定顏色的命令。

## 2027-01-01 — 內建 ISO 80369-7 接頭（ADR 0334，分支 `claude/iso-80369-connectors`）

- **結果**：11 個接頭可以從範本開始、從標準件圖庫加入，或加到既有零件的平面上。詳見 [ADR 0334](docs/adr/0334-iso-80369-7-connectors.md) 與 [DEV_LOG](DEV_LOG.md)。
- **接手注意**：標準文件是單人授權，圖、內文與 PDF 都不得放進版本庫，只能寫尺寸。測試要對實體逐點判斷內外時，用 `tests/support/luerMeasure.ts` 的 `Gauge`，不要逐點呼叫 `Kernel.classify`。
- **還沒做**：B.4、B.7、B.8；MCP 沒有專用的工具。實體產品是否符合標準，要靠量測與性能測試，模型不能代替。

## 2026-12-31 — 干涉檢查的答案要核對（ADR 0333，分支 `claude/verified-interference`）

- **結果**：過盈與錐面配合不再漏報；核對不過的組列為無法判定。詳見 [ADR 0333](docs/adr/0333-interference-answers-are-checked.md) 與 [DEV_LOG](DEV_LOG.md)。
- **接手注意**：要判斷兩個零件是否干涉，用 `verifiedCommon`，不要直接用 `kernel.common`。MCP 的組合件計算跑的是 `apps/mcp/dist` 的打包檔，改了 `packages/regen` 要先 `npm run mcp:build` 才會生效。
- **還沒做**：拖曳時的碰撞偵測與「可移動距離」沒有核對；建模用的切除與聯集沒有量。

## 2027-01-01 — Enersol S15A 治具 v3 版次 K（專案外的設計，沒有改產品程式碼）

- **結果**：由 12-31 的版次 D 依序改到版次 K：換快速接頭型號（E）、四種參考接頭改版（F）、擋脫件試用直光銷（G）、捲筒穿繩孔轉開 15°（H）、新增抗滑牙測試附件（I）、孔口倒圓（J）、C.4 與 C.6 套環改為螺紋鎖合（K）。圖面、BOM 與文件都已更新。
- **位置**：`D:\Self-developed_Apps\3DB實機確認\ISO_80369_預組裝優化\enersol-s15a-v3`，不在版本庫。接續時先讀該資料夾的 `開發交接.md`：第 4 節是已定案、不要改回去的決定，第 5 節是未完成事項。零件由 `build/` 的程式產生，不要直接改 `parts/`；重做前把環境變數 `THREEDB_REPO` 指到 3D-Builder 的資料夾。
- **影片**：三支都在 `animation/`。「產品測試前之預組裝影片」（98.5 秒，已剪掉與組立影片重複的爆炸圖和組裝步驟）、「設備組立影片」、「抗滑牙測試影片」。前兩支在 2027-01-01 改名，用舊檔名的連結會失效。
- **旋鬆測試（ISO 80369-20 附錄 G）**：使用者決定先不做，原因見 `開發交接.md` 第 5 節第 9 項。
- **備份**：專案旁保留版次 K、J、I 三份。規則是保留目前版次與前兩版，更舊的先列給使用者確認，再移到資源回收筒。版次 C 與更早的已永久刪除。
- **剩下的要靠實物**：快速接頭外徑（不可超過 10.0 mm）、止付螺絲是否鬆退、旋下產品的扭矩、套環偏擺、拉繩現貨與壓接試驗。沒有可以由程式完成的項目。

## 2026-12-30 — 網站更新後的載入失敗提示（ADR 0331，分支 `claude/stale-chunk-notice`）

- **結果**：頁面開著時網站更新，之後需要的程式檔載入不到，會提示先儲存再重新整理，不再只有英文錯誤或一直等待。詳見 [ADR 0331](docs/adr/0331-files-gone-after-a-deployment.md) 與 [DEV_LOG](DEV_LOG.md)。
- **接手注意**：新的 Worker 要寫成 `watchLoad(new Worker(...))`，新的動態載入要寫成 `await lazy(import(...))`，否則 `lazy-load.test.ts` 會失敗。

## 2026-12-30 — 草圖吸附其他零件的端點與圓心（ADR 0330，分支 `claude/sketch-snap-other-parts`）

- **結果**：就地編輯零件的草圖時，畫圖工具會吸附到其他零件的邊端點與孔、圓弧的圓心，點下去就建立外部參照並跟著對方變化。檔案格式不變。詳見 [ADR 0330](docs/adr/0330-sketch-snaps-to-other-parts.md) 與 [DEV_LOG](DEV_LOG.md)。
- **接手注意**：草圖編輯中不重建模型，Worker 靠 `offeredBodies` 找到剛引用的零件；改這段時要跑 `manual-asm-sketch-snap.js`。

## 2026-12-29 — 模型網格改在水平地面（ADR 0329，PR #55 已合併）

- **結果**：打開模型網格時，它固定在通過原點的水平地面，不再跟著選取的基準面，並一律被模型遮住（比照 SolidCraft）；預設仍是關。詳見 [ADR 0329](docs/adr/0329-model-grid-on-the-ground.md) 與 [DEV_LOG](DEV_LOG.md)。

## 2026-12-28 — 模型視窗預設不畫網格（ADR 0328，PR #52 已合併）

- **結果**：`showGrid` 只管草圖網格（預設開），新增 `modelGrid` 管零件與組合件檢視（預設關）。詳見 [ADR 0328](docs/adr/0328-model-grid-off-by-default.md) 與 [DEV_LOG](DEV_LOG.md)。

## 2026-12-29 — 多頁工程圖缺線條與頁籤（PR #51 已合併）

- **結果**：每一頁的投影與剖面視圖都有線條，匯出 PDF 不再缺；頁籤可用滑鼠操作。根因與測試見 [DEV_LOG](DEV_LOG.md)。
- **測檢視區上面的控制項**：用 `window.__input` 的真實滑鼠輸入；`element.click()` 測不到「點不動」。

## 2026-12-29 — 自動出圖變快（分支 `claude/faster-auto-drawing`）

- **結果**：12 孔管件自動出圖由 20.8 s 降到約 3.7 s，產出的圖與修改前逐位元組相同；MCP 與 App 共用同一段程式。量測與驗證見 [DEV_LOG](DEV_LOG.md) 同日。
- **改到尺寸畫法或重疊規則時**：新規則若讓一個尺寸影響別的尺寸、視圖或表格，`redrawn` 的捷徑就不成立，`drawing-steering.test.ts` 會轉紅。

## 2026-12-29 — 組合件 PropertyManager：定義狀態、結合清單、位姿，與摺回／衍生本體面板（ADR 0326／0327）

- **這次做了什麼**：使用者回報「PropertyManager 似乎只有顯示少量零件資訊的功能，似乎沒甚麼用」。核對後確認零件模式並非如此（樹中選到特徵會展開完整參數群、可直接改），單薄的是**組合件**模式；而組合件真正缺的資料（定義狀態、剩餘自由度、每個結合的狀態、零件在哪裡）**早就解出來了**，只是沒進面板。
- **ADR 0326（PR #42，已合併）**：組合件 PropertyManager 補「定義狀態」＋「結合清單」兩群。**只讀已解出的結果、不猜**：沒有解時自由度顯示「—」（不填 0 也不填 6）、被抑制的零組件顯示「不適用（已抑制）」、求解器給的原因（不支援／缺件）一併顯示、矛盾由面板自己用一句話說明。純邏輯在 `apps/web/src/state/assemblyPm.ts`，主執行緒不碰 WASM。
- **ADR 0327（PR #44，已合併）**：再加「位姿」群（位置 mm ＋旋轉四元數；**有解是結合解算後的位置、沒有解是擺放位置，並用一行提示說明是哪一種**；旋轉不用歐拉角，避免萬向節死角的分支跳變），以及**摺回**（它收起哪一個展開、那個展開開了哪些折彎）與**衍生本體**（來源檔 ＋ 主模型本體）兩個原本沒有面板的特徵。
- **驗證**：`apps/web/test/assembly-pm.test.ts` 10／10；e2e `manual-asm-selection.js` 新增步驟 10（面板位姿文字與求解器解出的值逐字相符）、新增 `manual-feature-panels.js`、`manual-sheet-manufacturing.js` 在真的鈑金流程後檢查摺回面板——4／4 過；`npm run typecheck`／`lint:i18n`／`lint:rules`／`prepush` 全過。
- **PR #42 的合併**：merge commit **`052da6d84b7d912865a7e0e2d89e3aa0d00ecda8`**（2026-12-29 10:05 台北）。合併前 `main` 兩度前進（PR #40／#41／#43），分支已 rebase；ADR 因 `main` 上已有別人的 `0325-explain-mate-conflicts.md` 而改號 **0326**，`docs/repository-inventory.md` 已同步。
- **完整 verify:ui**：2026-12-29 在隔離的 worktree 重跑（`main` 的 `03ccbf3e` 加上自動出圖的改動，期間不改原始碼，分三片並行）：338 項中 337 項一次通過；`manual-value-handles.js` 的 `fillet` 在滿載時失敗一次，單獨重跑三次都通過。先前作廢的三支與 `manual-feature-panels.js` 都通過。`main` 本身沒有另外單獨跑過一輪。詳見 [DEV_LOG](DEV_LOG.md) 同日 ADR 0327 條目的補記三。
- **`manual-value-handles.js` 的失敗已查明並修正**（同日）：不是等待太短，是開發模式的 StrictMode 在控點剛出現時取消了拖曳，見 [DEV_LOG](DEV_LOG.md) 同日。`ExtrudePreviewHandle.tsx` 與 `InstantDepthHandle.tsx` 的寫法相似，但實測沒有這個問題，不需要修改。
- **PR #44 的合併**：merge commit **`03ccbf3ecbf8140a0b5a3b572f6c3b8a886bd461`**（2026-12-29 11:01 台北），合併時 CI 全綠，但完整 verify:ui 當時還沒有有效結果。
- **本機任務儀表板**：`out/dashboard/`（`index.html` ＋ `server.mjs` ＋ `store.mjs` ＋ `state.json` ＋ `checkpoints.jsonl`），以本機 HTTP 伺服器供應於 **http://127.0.0.1:5397/**（`no-store` 避開快取，已在瀏覽器開啟確認）；SVG 進度條、每 3 分鐘自動更新、verify:ui 即時計數與 ETA、成果原子落盤（寫暫存→rename ＋ append-only checkpoint），中斷後可由 `replayCheckpoints()` 重建狀態，不必重工。前一輪的狀態已封存為 `state-adr0324-slice3b.json`／`checkpoints-adr0324-slice3b.jsonl`。
- **自動出圖的改動**已由原工作階段完成並測過，見上一節；它的程式碼在提交 `f61d1b55`（訊息寫「中途狀態」，內容其實就是測過的版本）。

## 2026-12-29 — MCP 交接包：給 Gemini（影片解析機構 → 指令 → 模型與零件圖檔）

- **結果**：產出一套可直接交給外部代理（本次是 Gemini）的資料包，放在本機產物資料夾 `out/gemini-mcp-docs/`，並打包成 `out/3d-builder-mcp-for-gemini.zip`（116,245 bytes，17 個條目）。內容：
  - `GEMINI_VIDEO_TO_MODEL_PLAYBOOK.md`（主文件）：從影片看懂機構 → 交出零件／組立／工程圖指令的完整流程與交接格式。
  - `mechanism-brief.example.json`：Gemini 要填的「機構說明書」格式（零件、數量、關節、影片證據、尺寸與估計值、待確認問題）。
  - `mcp-tools-schema.json`：**實際執行中的 MCP server 的 `tools/list` 完整輸出**（41 個工具的名稱、描述、`inputSchema`）。
  - `command-reference-commands.md`／`-types.md`（248 個型別）／`-example.md`／`-assembly.md`／`-rebuild.md`／`-drawing.md`：`command_reference` 六個 topic 的離線快照。
  - `README.md`、`apps-mcp-README.md`：專案與 MCP server 的 README 副本；`dump-*.mjs`：產生上面快照的腳本。
- **為什麼這樣交**：Gemini 的角色是「從影片解析機構，輸出符合本專案 MCP API 語法的指令，讓本專案生成 3D 模型與零件圖檔」。所以文件寫的是**分工與交接格式**，schema 與命令定義則是從**跑著的 server** 取的真值，不是轉述文件。
- **文件裡已收斂的關鍵點**（接手者先看這幾條）：比例尺是尺寸的前提，沒有已知尺寸就全部是估計值（標 `estimate: true`，名稱不准寫「估」）；關節到配合的對照（旋轉副＝`concentric`＋`coincident`、滑動副＝`parallel`＋`distance`）；面對面要配「法線朝向對方」那面並用 `align:"antiAligned"`，否則配合全 ok 但零件沉進去或翻面；`insertComponent` 必須同時給頂層 `file` 與 `component`；工程圖六項自檢門檻（`coverage.complete`／`clutter.count`／`glyphs.missing`／`text.outOfRange`／`failed`／`outside`）全過才算完；使用者沒給公差不准自己發明。
- **能力邊界（已在文件中寫明，避免外部代理亂承諾）**：MCP 端**沒有影片輸出**（MP4 是 App 端功能，ADR 0313），運動研究只有**單一 driver**，兩組砝碼的聯動目前做不到；本專案沒有接觸力學與動力學，「砝碼多重、壓不壓得動」不在能力範圍；透視影片推不出的尺寸就是推不出來。
- **可延伸的做法**：影片擷取的影格可以直接拿來驗形狀——`part_outline_reference`（extract → calibrate → confirm）＋ `part_verify_outline`，`calibrate` 的對應點就是比例尺；另有 `part_verify_against_2d` 逐項核對影片上量到的數字。
- **未做**：沒有實際影片的機構實作（手上沒有影片與零件需求），也沒有改任何產品程式碼；這批文件屬本機產物，**未進版本庫**。已於 2026-12-30 重寫成[操作手冊](docs/mcp-agent-guide.md)，以手冊為準；原稿仍在本機 `out/`（2026-12-31 更正，先前誤記為已不在）。
- **驗證**：`tools/list` 實際回 41 個工具；`command_reference` 六個 topic 全部實際回應成功（`types` 248 個名稱、223,972 字元；`commands` 18,675 字元）；`mcp-tools-schema.json` 可解析；zip 條目已逐項核對。證據見 [DEV_LOG](DEV_LOG.md) 同日。

## 2026-12-29 — v0.20.0 已公開

- **結果**：[Release](https://github.com/Chun-Chieh-Chang/3D-Builder/releases/tag/v0.20.0)，零件格式 v104。驗證與雜湊見[版本履歷](docs/desktop-release-history.md)。打包流程的升級基準已改為 `0.20.0`。
- **下一步**：請使用者以真實組合件試用外部參照，並用平常的播放器看一次新影片；依回報修正。沒有回報時請使用者選下一項。

## 2026-12-28 — 運動研究影片顏色修正（ADR 0313 §2.8，分支 `claude/motion-film-colour-5f30b2`）

- **結果**：「輸出影片」的顏色現在與畫面一致，`phase4-motion-film.js` 在這台電腦通過。根因是編碼器沒在影片裡寫顏色資訊，見 [ADR 0313](docs/adr/0313-motion-study-film.md) 與 [DEV_LOG](DEV_LOG.md)。
- **以前輸出的影片不會自動變正確**，顏色不對的要重新輸出。
- **待使用者**：用平常的播放器看一次新影片；PR 合併由使用者決定。

## 2026-12-28 — ADR 0324 第 4 片完成（分支 `claude/assembly-context-references-slice4`）

- **結果**：設計樹最上方有「外部參照 (n)」，可以看清單、鎖住、解鎖、改接（先試算）與斷開，都能復原；找不到對方檔案時沿用最後一次的線條並警告。零件格式升為 v104。見 [ADR 0324](docs/adr/0324-assembly-context-references.md) §11，驗證見 [DEV_LOG](DEV_LOG.md)。
- **一併修正前幾片的缺口**：一般儲存沒寫入最後一次的線條；重新指定參照時會丟掉對方零件；MCP 在零件沒有衍生本體時不讀外部參照的檔案。完整清單在 ADR §11。
- **影片顏色已修正**（PR #40，與本片無關）：第 4 片當時延後的 `phase4-motion-film.js` `guards` 失敗，見上一節。
- **本機跑全量測試要用 Node 26**（與 CI 相同）；Node 22 會讓兩個零件辨識測試失敗。
- **ADR 0324 四片都已完成。下一步**：請使用者以真實組合件試用（就地引用、改對方零件、鎖住、把對方檔案移走再開），依回報修正；沒有回報時請使用者選下一項。

## 2026-12-28 — 結合衝突說明完成（ADR 0325，分支 `claude/old-assembly-mates`）

- **結果**：結合矛盾時，訊息會說明和哪個結合矛盾、差多少 mm 或幾度。見 [ADR 0325](docs/adr/0325-explain-mate-conflicts.md)，驗證見 [DEV_LOG](DEV_LOG.md)。
- **限制**：次組合件裡面的矛盾要打開它才看得到；拖曳途中只顯示原本的訊息。
- **下一步**：ADR 0324 第 4 片（已完成，見上一節）。

## 2026-12-28 — ADR 0324 第 3b 片完成（分支 `claude/assembly-context-references-slice3b`）

- **結果**：就地編輯零件時，用「轉換實體引用」或「編輯草圖基準面」點選其他零件的面、邊線與頂點，現在會建立真正的外部參照並跟著對方變化；同一組合件的同一對方零件只記一筆，可一次復原，拒絕循環與非 `.3dbx`。見 [ADR 0324](docs/adr/0324-assembly-context-references.md) §10。
- **3a 的「記得改」已完成**：`context.picked` 與 `help.finishPartEdit` 的內文已改為可引用並跟著變化。
- **PR #37 已合併至 `main`（`a3c65e7a`）**：CI 全綠（integrity ubuntu/windows + GitGuardian）。首輪 `command-reference.test.ts` 抓到 `ExternalPartRef.lastPlane` 的 `PlaneFrame` 宣告沒進 MCP `SOURCES`，已在 `apps/mcp/src/reference.ts` 補上。
- **下一步**：**請使用者用自己的真實組合件試一次**（含拖曳／改另一零件後的更新迴圈），再做第 4 片（外部參照面板、鎖住、改接、找不到時的警告與說明）。
- **驗證**：`tests/phase4/context-refs.test.ts` 9 項、`tests/phase4` 34 檔 333 項、`npm run prepush`、兩支瀏覽器腳本（`manual-asm-context-parts.js` 與新增 `manual-asm-context-refs.js`）全過；故意改壞 13 處全被抓到。完整 `verify:ui` **335／335**（可連外網、來源全程不變、無字型 CONSOLE）。未跑全量 vitest。

## 2026-12-28 — ADR 0324 第 3a 片完成（分支 `claude/assembly-context-references-slice3a`）

- **結果**：就地編輯零件時，其他零件以半透明顯示並可點選；還不能引用。見 [ADR 0324](docs/adr/0324-assembly-context-references.md) §9。
- **下一步：第 3b 片**，建立參照（可復原、拒絕循環、只收 `.3dbx`），接上「轉換實體引用」與草圖平面。接手點寫在 ADR §9。完成後請使用者用真實組合件試一次，再做第 4 片。
- **完整 `verify:ui`**：334／334，在可連外網的電腦跑，沒有字型錯誤；下文「可以連外網的電腦跑一次」因此已完成。未跑全量 vitest。
- **記得改**：3b 完成時，`context.picked` 訊息與 `help.finishPartEdit` 內文的「目前只能點選」要一起改掉。

## 2026-12-27 — 當時的接手點（已過時，僅供查閱）

- **現況**：v0.19.0 已公開，六個小缺口全部完成並合併（PR #23～#28）。**ADR 0324 第 1、2 片都已完成並推送**：第 1 片分支 `claude/assembly-context-references-slice1`（`ed2c7a48`）已開 **PR #34**；第 2 片分支 `claude/assembly-context-references-slice2`（`adac7caa`）待 #34 合併後開 PR。**接著開工第 3 片**（就地編輯時顯示並點選其他零件）。
- **下一項（進行中）：「在組合件裡參照別的零件來畫」，[ADR 0324](docs/adr/0324-assembly-context-references.md)。** 使用者 2026-12-27 選擇題裁定：從第 1 片開始、鎖住單位＝對方零件、存檔＝畫面更新＋儲存時確認、找不到檔案＝沿用最後線條並警告、第一版只支援 `.3dbx`；B1／B2／C1 維持現況，C2 主動調查 `manual-drawing-model-words.js` 偶發停住。評估見[評估](docs/assembly-context-references-plan.md)，原本的要求見[路線圖](docs/post-v0.17-roadmap-plan.md) §6。
  - **第 1 片已完成**（資料格式 v103、單獨重算、三處讀檔、環檢查）：驗收 `tests/phase4/external-context-references.test.ts` 10 項全過，含 300 組隨機位置比對與 WASM Heap 量測。
  - **第 2 片已完成**（更新迴圈、不穩定整批還原、存檔確認）：核心 `packages/regen/src/externalUpdate.ts`；Worker API `updateExternalParts`；`AssemblyStore` 解算後自動更新（拖曳／運動／就地編輯時跳過）；存檔時「一起存檔」對話框＋檔案戳記防護。驗收 `tests/phase4/external-update-loop.test.ts` 4 項全過，`npm run prepush` 通過。詳見 [ADR 0324](docs/adr/0324-assembly-context-references.md) §8 與 [DEV_LOG](DEV_LOG.md) 同日。
  - **PR 與合併**：#34 合併（合併提交，不用壓縮）後，第 2 片分支的父提交即在 `main` 上，第 2 片 PR 只顯示第 2 片；CI（`repository-integrity` 的 ubuntu 與 windows）全綠、無衝突、無留言後可依 `AGENTS.md` §2.3 自行合併並回報。CI 失敗不得以「既有」跳過（§3.6）。
  - **接下來**：第 3 片（就地編輯時顯示並點選其他零件）；完成後請使用者用真實組合件試一次，再做第 4 片。
- **使用者回報的問題隨時優先**於下一項。
- **開工步驟**：
  1. `git switch main`、`git pull`、`npm ci`。
  2. 讀 `AGENTS.md`、本節與路線圖 §6。
  3. 確認沒有別的工作階段在做同一項，再開自己的分支。ADR 編號開工時才取，目前最後一號是 0325。
- **合併 PR**：自己開的 PR 在檢查通過後可以自行合併並回報，發布新版本仍要先問；條件見 `AGENTS.md` §2.3。
- **目前格式版本**：零件 v104（ADR 0324 第 4 片，可開 v103 與更舊的檔）、組合件 v9、工程圖 v53。
- **還沒驗證**（都不擋下一項）：
  - v0.17.0～v0.19.0 安裝檔的實機安裝、5 個真實組合件、舊版 WebView2、NAS。使用者平常用到再回報。
  - 完整 `verify:ui` 只在雲端跑過，字型被網路擋住，56 項因此標為 CONSOLE、1 項失敗。可以連外網的電腦跑一次，才有乾淨的結果。
- **C2 已主動調查（2026-12-27）**：四組受控並行三輪未重現 660 秒停住；已由碼證還原 660 秒的來源並修正 `scripts/verify-ui.mjs`（對話框應答失敗記錄並重試、逾時降至 240 秒並附現場狀態），完整證據與保留日誌見 [DEV_LOG](DEV_LOG.md) 同日與 `out/c2-investigation/`。再遇到時仍先保留現場與日誌，不要只重跑。
- **等使用者決定**：MCP 組合件其餘限制（P17-D1），等試過 5 個真實組合件。
- **雲端跑 `verify:ui`**：做法見下方第 2 項的「雲端環境」。最多同時跑三組，用 `VERIFY_UI_DEBUG_PORT`、`VERIFY_UI_SAMPLES_PORT` 與獨立 `VERIFY_UI_ORIGIN` 分開，期間不改原始碼；加 `--json <檔案>`，逐筆核對主控台錯誤是否只有字型。

## 2026-12-26 — v0.19.0 小缺口第 6 項完成：拖曳變化半徑與導角角度（ADR 0323）；六項全部完成

- **結果**：編輯圓角時，變化半徑的每個控制點都能在模型上拖半徑；「角度-距離」導角可以拖角度，距離保持不變。檔案格式不變。詳見 [ADR 0323](docs/adr/0323-variable-radius-and-chamfer-angle-handles.md) 與 [DEV_LOG](DEV_LOG.md)。
- **已知限制**：控制點的位置仍在面板輸入；控制點很近時把手會互相遮住，放大即可；兩個面幾乎相切處沒有把手；完整圓角沒有把手。
- **完整 `verify:ui` 已跑**：333 項，276 項通過、56 項 CONSOLE、1 項失敗。CONSOLE 都是雲端網路擋住字型；失敗的 `phase5-output.js` 是同一原因（PDF 抓不到中文字型），放入本機字型後通過。
- **使用者決定（2026-12-27）**：接受這次的完整 `verify:ui` 結果作為發版依據，不重跑；PR #28 已合併，版號改為 0.19.0。
- **v0.19.0 已公開**（2026-12-27T04:15:06Z）：[Release](https://github.com/Chun-Chieh-Chang/3D-Builder/releases/tag/v0.19.0)。全量單元測試與打包都通過，沒有做實機驗收；證據見[版本履歷](docs/desktop-release-history.md)。打包流程的升級基準已改為 `0.19.0`。
- **接續**：見最上方「接手從這裡開始」。

## 2026-12-26 — v0.19.0 小缺口第 5 項完成：找出舊圖上重複的尺寸（ADR 0322）

- **結果**：工程圖「註記」頁籤多了「重複的尺寸」，左側面板列出整份圖（含其他圖頁）重複標註的尺寸，點一筆就翻頁標亮，勾選後刪除，可復原。操作方式由使用者選定；不預先勾選，每個尺寸至少留一處。檔案格式不變。詳見 [ADR 0322](docs/adr/0322-find-repeated-dimensions.md) 與 [DEV_LOG](DEV_LOG.md)。
- **已知限制**：角度、導角、節圓直徑、參考尺寸、改寫文字的尺寸不比對；不能只拿掉座標尺寸裡的某一個位置。
- **一併修正**：第 2 張以後的圖頁，一次修改、排列或刪除多個尺寸會失敗；工具列部分按鈕只看第 1 頁。已修正，見 [DEV_LOG](DEV_LOG.md)。
- **接續**：第 6 項已完成（見上）。
- **開工前**：本項的 PR #26 已合併。在另一台電腦接續時，先 `git switch main` 與 `git pull`，再跑 `npm ci`；整體進度見[路線圖](docs/post-v0.17-roadmap-plan.md) §5。
- **留意**：四組瀏覽器腳本同時跑時，`manual-drawing-model-words.js` 曾讓頁面停住一次；2026-12-27 已主動調查並修正驗收腳本，見 [DEV_LOG](DEV_LOG.md) 同日。

## 2026-12-26 — v0.19.0 小缺口第 4 項完成：點圖上的剖面線選零件（ADR 0321）

- **結果**：在組合件剖面視圖單擊某個零件的剖面線，就選到它並標亮，屬性面板捲到該零件的線距與角度；按住拖曳仍移動視圖。檔案格式不變。詳見 [ADR 0321](docs/adr/0321-choose-a-part-by-its-hatching.md) 與 [DEV_LOG](DEV_LOG.md)。
- **已知限制**：一次一個零件；選到零件時按 Delete 仍是刪除視圖（可復原）。
- **接續**：第 5 項已完成（見上）。

## 2026-12-26 — v0.19.0 小缺口第 3 項完成：曲率梳（ADR 0320）

- **結果**：編輯草圖時，選樣條、圓弧、圓、橢圓或偏移曲線，按「曲率梳」（或右鍵）即顯示一排齒，看得出彎曲程度與接點順不順；面板列出最小半徑，可調齒長與齒數。只是顯示，不存檔，零件格式仍為 v102。詳見 [ADR 0320](docs/adr/0320-curvature-comb.md) 與 [DEV_LOG](DEV_LOG.md)。
- **已知限制**：離開草圖後關閉；3D 邊線與曲面沒有曲率梳；不能編輯樣條權重。
- **接續**：第 4 項已完成（見上）。

## 2026-12-26 — v0.19.0 小缺口第 2 項完成：樣條可以修剪和延伸（ADR 0319）

- **結果**：樣條與 Bézier 可以修剪，也可以當其他線條的邊界；延伸是沿端點切線接一段直線（使用者選定），樣條本身不變。檔案格式不變（零件 v102）。詳見 [ADR 0319](docs/adr/0319-trim-and-extend-splines.md) 與 [DEV_LOG](DEV_LOG.md)。
- **已知限制**：落在樣條上的端點不會跟著該樣條移動；樣條與自己的交叉、橢圓不算邊界；偏移曲線不能修剪、延伸，有偏移曲線跟著的樣條要先刪除偏移曲線。
- **雲端環境**：工作階段只能推送到指定分支，不能推 `main` 或標籤；標籤由使用者在 GitHub 按「Tag release」，打包與發布可由工作階段觸發（[版本規則](docs/versioning.md)）。跑 `verify:ui` 時 `CHROME_PATH` 要指向一個會加上 `--headless=new --no-sandbox` 的包裝腳本，否則 Chrome 以 root 啟動會立即結束。

## 2026-12-26 — 使用者對 12 項待決事項的裁定

- **v0.18.0 已公開**（2026-12-26T09:29:29Z）：[Release](https://github.com/Chun-Chieh-Chang/3D-Builder/releases/tag/v0.18.0)。依使用者決定沒有做實機驗收，未驗項目寫在發布說明。證據見[版本履歷](docs/desktop-release-history.md)。打包流程的升級基準已改為 `0.18.0`。
- **外部軟體**：FreeCAD 26.3 檢查已做，通過。STL 以此結案，不另看 eDrawings。
- **實機試用**：平常用到再說，有問題才回報；不等試用結果就開始後面的項目。
- **發布後的順序**：
  1. 使用者回報的問題隨時優先。
  2. 六個小缺口，依序：檢查「端點相切」有沒有圓弧縮成一點卻回報成功的錯誤 → 樣條修剪與延伸 → 曲率梳 → 點圖上的剖面線選零件 → 找出舊圖上重複的尺寸 → 更多拖曳把手（變化半徑圓角、導角角度）。做完一次發 v0.19.0；中途若發現會算錯或弄壞檔案的問題，另外先發修正版。
  3. 大型功能選「在組合件裡參照別的零件來畫」（[ADR 0274](docs/adr/0274-assembly-in-place-part-edit.md) 的後續）：先交評估，使用者同意後才動工。方向已定：被參照的零件改了就自動跟著改，可以個別鎖住；第一版支援孔和圓、邊線和外形輪廓、平面位置。
- **等使用者**：MCP 組合件其餘限制（P17-D1），等試過 5 個真實組合件再決定。
- **取消**：R1-8032 工程圖重畫、3D-Craft 改寫計畫。下方舊紀錄中這兩項的待辦不再有效。
- **`photo-ref.jpg`**：不需要了，由使用者自行刪除；仍不得提交。

## 2026-12-26 — W2-3 樣條 G2 完成（ADR 0317，零件格式 v101）；W2-3 全部結束

- **結果**：選控制點曲線與線、圓弧或另一條控制點曲線，可加「最近端點重合＋曲率連續 (G2)」，之後改尺寸或拖曳都維持。不必擴充求解器。詳見 [ADR 0317](docs/adr/0317-equal-curvature-joins.md) 與 [DEV_LOG](DEV_LOG.md)。
- **已知限制**：舊版程式打不開新存的零件檔；通過點樣條要先分割；一條三次曲線兩端都要 G2 時不保證有解；沒有權重編輯。
- **接續下一動作**：[v0.18.0 驗收](docs/archive/v0.18.0-acceptance.md)準備中（使用者 2026-12-26 選定）。自動驗收跑完後補結果；實機清單等使用者；通過並同意後才升版發布。

## 2026-12-26 — W2-3 交叉輪廓子區域完成（ADR 0316，零件格式 v100）；W2-3 只剩樣條 G2

- **結果**：線條交叉、分岔或沒接上時，「所選輪廓」列出線條圍出的每一塊，可在清單或畫布上選一塊或數塊，相鄰的合成一塊。伸長、旋轉、掃出都可用。詳見 [ADR 0316](docs/adr/0316-areas-between-crossing-curves.md) 與 [DEV_LOG](DEV_LOG.md)。
- **已知限制**：舊版程式打不開新存的零件檔；草圖改動後認不出原區域時會要求重選；含文字的草圖與薄件不能選區域。
- **接續**：樣條 G2 已完成（見上）。

## 2026-12-25 — W2-3 自由曲線偏移完成（ADR 0315，零件格式 v99）

- **結果**：「偏移圖元」可偏移樣條與 Bézier，偏移曲線一直跟著原曲線與距離尺寸。同時修正封閉樣條當作孔時體積算反、實體無效的舊缺陷。詳見 [ADR 0315](docs/adr/0315-spline-offset-curve.md) 與 [DEV_LOG](DEV_LOG.md)。
- **已知限制**：舊版程式打不開新存的零件檔；樣條與相連的線條要分開偏移；偏移曲線不能修剪、延伸、分割。
- **接續**：交叉輪廓子區域已完成（見上）。

## 2026-12-25 — W2-3 樣條分割完成（ADR 0314）

- **結果**：「分割圖元」可切樣條與 Bézier，形狀不變。同時修正曲線自我交叉時最近點會挑錯段的問題。詳見 [ADR 0314](docs/adr/0314-splitting-splines.md) 與 [DEV_LOG](DEV_LOG.md)。
- **已知限制**：通過點的樣條切開後改以控制點定義，拖曳時不自動保持平滑；樣條仍不能修剪、延伸。
- **接續**：自由曲線偏移已完成（見上）。

## 2026-12-25 — W2-1 完成：運動研究輸出 MP4 影片（ADR 0313）

- **結果**：運動研究執行後，可在時間軸下把結果存成 MP4（720p／1080p、30／60 fps、單程 1–60 秒、可往返）。格式由使用者選定。詳見 [ADR 0313](docs/adr/0313-motion-study-film.md) 與 [DEV_LOG](DEV_LOG.md)。
- **已知限制**：沒有聲音與鏡頭移動；瀏覽器不能編碼 H.264 時說明並停止，不改存別的格式。
- **待使用者確認**：影片在 PowerPoint 與 Windows 播放器的顯示（雲端無法驗）；桌面版的視窗元件是否能編碼。
- **接續**：W2-3 進行中（見上）。

## 2026-12-25 — W2-2 ④ 完成：3D 畫布的旋轉角、圓角、導角操控器（ADR 0312）

- **結果**：編輯這三種特徵時可以直接在模型上拖曳數值。W2-2 四項都已完成。詳見 [ADR 0312](docs/adr/0312-value-handles-on-the-model.md) 與 [DEV_LOG](DEV_LOG.md)。
- **已知限制**：圓角與導角拖曳時只畫截面，按套用後實體才更新；變化半徑、完整圓角、導角的角度沒有把手；運算式或帶單位的數值不能拖。
- **接續**：W2-1 已完成（見上）。

## 2026-12-25 — W2-2 ② 完成：自動加入尺寸不重複標註（ADR 0310）

- **結果**：單視圖自動加入時，其他視圖已標的尺寸會略過並告知數量；手動標註不受限制。詳見 [ADR 0310](docs/adr/0310-automatic-dimensions-not-repeated.md) 與 [DEV_LOG](DEV_LOG.md)。
- **已知限制**：只看直接標出的尺寸，不推算；已重複的舊圖不清理；孔表裡的孔不算已標。
- **接續**：W2-2 ④ 已完成（見上）。

## 2026-12-25 — W2-2 ① 完成：特徵文字跟著模型更新（ADR 0309，工程圖 v52）

- **結果**：螺紋、孔口在曲面上的導角、長錐面的文字改存與特徵的連結，零件改了圖上就跟著改；App 單視圖自動標註也會寫。詳見 [ADR 0309](docs/adr/0309-drawing-words-follow-the-model.md) 與 [DEV_LOG](DEV_LOG.md)。
- **使用者已決定（2026-12-25）**：
  - ② 跨視圖重複尺寸：自動標註時略過並告知數量，不動既有尺寸。
  - ③ 逐件剖面線：已完成（ADR 0311，工程圖 v53）；只限該剖面視圖，衍生的局部視圖沿用。
- **未驗**：未以真實零件重看。完整 `verify:ui` 平行跑時 `manual-e6`、`manual-drawing-save-before-fit` 各偶發失敗一次，單獨重跑各連過兩次。

## 2026-12-25 — 修復 `session.onDispose` CI 失敗＋Wave 2 與產品現況深度審查勘誤

- **CI 修復**：`92de910`（ADR 0308）於 `apps/mcp/src/assemblySession.ts` 建構子呼叫 `session.onDispose(...)`，導致 `apps/mcp/test/instructions-2d-flow.test.ts`（傳入空 stub `{}`）在 CI run [`51754334384`](https://github.com/Chun-Chieh-Chang/3D-Builder/actions/runs/51754334384) 雙平台失敗。已加上 `typeof session.onDispose === 'function'` 防護並重編 `@3db/mcp`，本機 `npx vitest run apps/mcp/test` **55／55 檔、291／291 測試全綠**。
- **深度審查勘誤**：核對程式碼與 ADR 0203–0308 後，已從原 Wave 2 草案移除 8 項其實早已交付的幽靈待辦，並同步更新 [project-state.md](docs/project-state.md)（修正組合件就地編輯 ADR 0274 與選單釘選／自訂 ADR 0270 §6 等過時假敘述，補齊 ADR 0235–0300 能力）與 [post-v0.17-roadmap-plan.md](docs/post-v0.17-roadmap-plan.md) §4：
  1. **W2-1（運動研究影片輸出，待確認輸出格式）**：以已解算 `result.frames` 執行**決定性離線逐格繪製與編碼**（候選：`WebCodecs` `VideoEncoder`＋輕量 TS MP4／WebM muxer，或 GIF／PNG 影格序列）；`mirrorDrift` 因單複本無瓶頸降為選配。
  2. **W2-2（工程圖與 3D 互動真缺口）**：ADR 0282 特徵文字標註連動重建與接線至 App 單視圖自動標註、跨視圖重複尺寸去重、剖面逐件手動剖面線樣式、3D 畫布其餘特徵操控器（旋轉角／圓角／導角）。
  3. **W2-3（進階草圖擴充，按需排程）**：持久化自由曲線偏移（ADR 0228，已完成：ADR 0315）、交叉／分岔輪廓子區域分割（ADR 0229）、樣條／Bézier 分割（ADR 0222）與一般樣條 G2（ADR 0230）。
  4. **W2-4（長期架構級 P2 池，獨立立項）**：模型組態與設計表格、組合件就地編輯跨元件幾何關聯與 MCP 端 `FileRef.link` 管理（ADR 0274 §2）。
- **維持暫緩／實機項**：P17-D1（MCP 組合件其餘 `subsetProblems` 等 5 個真實組合件實機回饋）、P17-E（Windows 安裝檔實機重測、舊版 WebView2、真實 NAS、`D:` 碟 `3D-Craft`、`R1-8032`）。
- **接續下一動作**：待使用者拍板 Wave 2 開工順序（例如 `W2-1` 影片輸出採用 MP4／WebM 或 GIF／PNG、先做 `W2-2`，或先發佈 `v0.18.0` 桌面版）。

## 2026-12-25 — Post-v0.17.0 第 3 項完成：MCP 組合件執行緒隔離與硬逾時＋環狀陣列步長捷徑（ADR 0308）

- **結果**：
  - **3b（環狀陣列步長捷徑）**：`packages/assembly/src/motion.ts` 新增嚴格對易子上界 `ringDrift` 並於 `packages/regen/src/motionClearance.ts` 與 `rowDrift` 並聯接線；60 複本、~0.95 mm 間隙繞組合件軸轉 3 圈由 `> 7,000` 格降至 `< 240` 格且最小間隙與解析角點公式吻合（誤差 `< 1e-6`）。
  - **3a（MCP 組合件隔離與硬逾時）**：新增 `apps/mcp/src/{assemblyEval,assemblyWorker,assemblyRunner}.ts` 並於 `apps/mcp/vite.config.ts` 新增 `dist/assemblyWorker.mjs`（2.29 kB）；`assembly_open`／`assembly_inspect`／`assembly_apply_commands` 支援 `timeout_ms`（100–300,000 ms），逾時強殺 Worker 回收 WASM Heap 並原子回退，詳見 [ADR 0308](docs/adr/0308-mcp-assembly-worker-and-circular-motion-shortcut.md)。
  - Post-v0.17.0 核准路線圖（[post-v0.17-roadmap-plan.md](docs/post-v0.17-roadmap-plan.md)）第 **0–3 項已全部完成**。
- **已驗**：`packages/assembly/test/motion-copies.test.ts`（30／30）、`tests/phase4/motion-copies.test.ts`（全過）、`tests/phase4/motion-copies-fuzz.test.ts`（105／105）；`apps/mcp/test/assembly-worker.test.ts`（2／2）＋ 8 個既有 MCP 組合件測試檔（49／49）；突變驗證 **6／6 全轉紅**（3b 3 種＋3a 3 種）；`npm -w @3db/mcp run build`、`npm run docs:sync` 與 `npm run prepush` 全綠。
- **未驗**：尚未推送本機提交至 `origin/main`；未在 Windows 實機跑 `stage-mcp.mjs` 與 `verify-installed-mcp-payload.mjs`；未跑全量 `verify:ui`（未改 Web UI）。
- **後續待確認／暫緩**：
  - 本機有 2 筆待推提交（P17-0～P17-2 與 P17-3），待使用者確認是否 `git push`（及是否規劃下一版桌面發行）。
  - 其餘 MCP 組合件阻擋（P17-D1）暫緩等 `v0.17.0` 實機 5 個真實組合件回饋；運動研究影片輸出（P17-D2）待使用者確認規格後立項。

## 2026-12-25 — Post-v0.17.0 第 0–2 項完成（全量單測全綠、文件路線圖對齊、導角容差／破面閘門 ADR 0214 §8）

- **結果**：
  - **P17-0**：在 `main`（`f26ec93`）手動觸發 `repository-integrity.yml`（[`workflow_dispatch` run 51746840981](https://github.com/Chun-Chieh-Chang/3D-Builder/actions/runs/51746840981)），`integrity`（Ubuntu／Windows）、`full-suite` shard 1–8 與 `section-offset-cost` **11／11 全綠**，確認無須發佈 `v0.17.1`。
  - **P17-1**：更新 [產品現況](docs/project-state.md) 對齊 `v0.17.0`、標記 [archive/post-v0.15-roadmap-plan.md](docs/archive/post-v0.15-roadmap-plan.md) 收尾，並存檔 [v0.17.0 後續路線圖](docs/post-v0.17-roadmap-plan.md)。
  - **P17-2**：先量測既有 20 個測試檔共 1,219 次 `Kernel.chamfer`（0 無效、最大容差比 `6.25e-4`）與破面探針（重合邊容差 `18.08–18.72 mm`、`19–21` 開邊；近重合與螺紋邊無效、`3–22` 開邊），於 `packages/kernel/src/kernel.ts` 補齊輸入檢查、`CHAMFER_TOLERANCE_RATIO = 0.25` 容差閘門（含 `inTol * 1.01` 防誤殺）與 `BRepCheck` 閘門，補齊雙語錯誤訊息與 [ADR 0214 §8](docs/adr/0214-fillet-tolerance-gate.md)。
- **已驗**：`tests/phase3/chamfer-tolerance.test.ts`（16／16，含 150 組隨機測試）；22 個導角／圓角／i18n 測試檔 **411／411 通過**；突變驗證 3／3 全轉紅；`npm run docs:sync` 與 `npm run prepush` 全綠。
- **未驗**：未重跑全量 `verify:ui`（未改 Web UI）；尚未推送至遠端。
- **接續下一項**：**P17-3** — MCP 組合件檢視／運動研究執行緒隔離與逾時＋環狀陣列步長捷徑（詳見 [post-v0.17-roadmap-plan.md](docs/post-v0.17-roadmap-plan.md)）。

## 2026-12-25 — v0.17.0 正式發行（GitHub Release `v0.17.0` Latest）

- **已發行**：[v0.17.0](https://github.com/Chun-Chieh-Chang/3D-Builder/releases/tag/v0.17.0)（升版提交 `7a0867cf`，正式公開 `2026-12-25T07:10:36Z`）。內容、SHA-256（`2f98d22e16b21efc63d55c1e11f0a1a46c046e175844546a23157a2b863a879f`）與 CI 連結見 [版本履歷](docs/desktop-release-history.md)。
- **已同步**：`windows-release-package.yml` 的升級基準改為 `0.17.0`（供下一版）；新增手動發佈流程 `.github/workflows/publish-release.yml`（遠端對話亦可直接發佈並完成三方雜湊驗證）。
- **未驗**：安裝檔未在開發者實機重測；5 個真實組合件尚未以 v0.17.0 實機重開試用；舊版 WebView2、真正的 NAS 共用資料夾。
- **後續候選（未開工）**：以 v0.17.0 實機開啟 5 個真實組合件確認 MCP 表現；路線圖第四批（R-4a 其餘組合件阻擋、R-4b 環狀複本運動研究加速與影片輸出、R-4c 實機外部環境待驗）。

## 2026-12-25 — MCP 無頭組合件支援次組合件（ADR 0307 完成）

- **結果**：
  - `AssemblySession` 支援 1 層與多層 `.3dba` 次組合件、跨入次組合件的配合（`mate.*.path`）、內部解算（`solved.inner`）、干涉、運動研究、平展 BOM、階層 STEP 輸出與存檔（[ADR 0307](docs/adr/0307-mcp-sub-assemblies.md)）。
  - 使用者原本 5 個真實組合件的 MCP 開啟阻擋已全部解除（平行／垂直配合、透明零件、衍生零件來源檔、次組合件）。
- **已驗**：`assembly-subassemblies.test.ts`（3／3）與全套組合件／MCP 回歸（`assembly`、`assembly-mates`、`assembly-patterns`、`assembly-motion`、`assembly-transparent-derived`、`live-assembly`、`e2e`）全過；突變 5／5 全轉紅；`npm -w @3db/mcp run build`、`npm run docs:sync` 與 `npm run prepush` 全綠。
- **未驗**：未以使用者本機 5 個真實檔案實機重測；未跑全量 `verify:ui`（未改 Web UI）。
- **後續候選**：待使用者實機重開 5 個真實組合件確認，或打包發佈新桌面版（同時驗證 Windows sidecar 含 `dist/rebuildWorker.mjs`）。

## 2026-12-25 — MCP 放行透明零件並支援衍生零件來源檔（ADR 0305 §8）

- **結果**：
  - 放行組合件中的 `transparent` 零件（維持拒絕 `suppressed`／`hidden`）。
  - 新增 `apps/mcp/src/derivedSources.ts`，無頭 MCP（`part_open`、`apply_commands` 隔離 Worker、`assembly_open`／`assembly_export` 與 Live Link）皆可在工作區沙盒內遞迴載入 `derivedBody` 來源檔，詳見 [ADR 0305 §8](docs/adr/0305-mcp-assembly-patterns.md)。
  - 5 個真實組合件剩餘阻擋僅剩最後 1 項：**次組合件**。
- **已驗**：`assembly-transparent-derived.test.ts`（3／3）、`assembly.test.ts`（4／4）、`assembly-mates.test.ts`（6／6）、`assembly-patterns.test.ts`（15／15）、`live-assembly.test.ts`（4／4）、`e2e.test.ts`（9／9）、`rebuild-worker.test.ts`（2／2）；突變 5／5 全轉紅；`npm -w @3db/mcp run build`、`npm run docs:sync` 與 `npm run prepush` 全綠。
- **未驗**：未以使用者本機真實檔案重測；未跑全量 `verify:ui`（未改 Web UI）。

## 2026-12-25 — MCP 無頭重建執行緒隔離與單特徵硬超時（第三批 R-3 完成，ADR 0306）

- **結果**：
  - 新增 `apps/mcp/src/rebuildWorker.ts` 與 `apps/mcp/src/rebuildRunner.ts`（[ADR 0306](docs/adr/0306-mcp-rebuild-worker-isolation.md)），將無頭 `CadSession.apply()` 重建隔離至可強殺的 Node `worker_threads`；單特徵逾時直接 `worker.terminate()` 強殺並回收 WASM Heap，主執行緒原子保留原狀態免重算，下一筆命令自動重啟新 Worker。
  - `apps/mcp/vite.config.ts` 新增 `rebuildWorker` 入口（`dist/rebuildWorker.mjs`），桌面版 `stage-mcp.mjs` 自動整包複製。
  - 路線圖 [archive/post-v0.15-roadmap-plan.md](docs/archive/post-v0.15-roadmap-plan.md) 第一～三批（R-1a、R-1b、R-2、R-3）已全部完成。
- **已驗**：`npm -w @3db/mcp run build`；`apps/mcp/test` 全量 52／52 檔通過（含 `rebuild-worker.test.ts`、`session.test.ts`、`e2e.test.ts`）；突變驗證 3／3 全轉紅；`npm run docs:sync` 與 `npm run prepush` 全綠。
- **未驗**：未在 Windows 實機跑 `stage-mcp.mjs` 與 `verify-installed-mcp-payload.mjs`；未跑全量 `verify:ui`（未改 Web UI）。
- **後續候選（第四批暫緩，詳見路線圖）**：R-4a（MCP 組合件其餘 `subsetProblems` 解禁，等真實組合件樣本）、R-4b（運動研究多圈環狀複本加速與影片輸出）、R-4c（實機與外部環境待驗項目）。

## 2026-12-25 — 「全部顯示」納入顯示中草圖外框並接通 `fit: false`（第二批 R-2 完成）

- **結果**：
  - `overlayFitBox` 改為遞迴遍歷巢狀群組並遵守 `userData.noFit`；`Viewer.fitView` 合併 `overlayFitBox(this.sketchGroup)`，純草圖「全部顯示」不再退回 `±50` 外框，且尺寸標註線 `fit: false` 實質生效。
  - 抽離 `apps/web/src/sketcher/shownOverlay.ts`（`buildShownSketchOverlays`），鎖住 `id === editingFeatureId` 瞬態防護。
  - 更新 [v0.15.0 後續待辦與執行路線圖](docs/archive/post-v0.15-roadmap-plan.md) 狀態。
- **已驗**：`overlayFit.test.ts` + `overlay-fit.test.ts` 8／8；突變驗證 5／5 全轉紅；完整 `verify:ui` 307／307 PASS（`--checkpoint` 分段，0 KNOWN、0 FAIL）；`npm run docs:sync` 與 `npm run prepush` 全綠。
- **未驗**：未重跑全量 `npm test`。
- **接續下一批**：**第三批（R-3）** — MCP 重建執行緒／子行程隔離與單特徵硬超時（須相容 Tauri sidecar 打包，開工取 ADR 號）。

## 2026-12-24 — v0.15.0 後續路線圖與第一批驗證債（R-1a、R-1b 完成）

- **結果**：
  - 整理並存檔 [v0.15.0 後續待辦與執行路線圖](docs/archive/post-v0.15-roadmap-plan.md)。
  - **R-1a**：修補代理基準 `impossible-holes` 空轉假綠（改驗 `transcript.jsonl` 正常結束且開啟並檢視 `locating-plate.3dbx`），補齊 4 組正負自測並修復 `1b part-shaft` 夾具以符合 `sketchHygiene`。
  - **R-1b**：在 `apps/mcp/test/assembly-motion.test.ts` 以等腰曲柄滑塊機構補齊運動研究 `stop.reason === 'branch'` 的 MCP 端到端測試，更新 [ADR 0301 §11.4](docs/adr/0301-assembly-motion-study.md)。
- **已驗**：`1b part-shaft|5 impossible-holes` 自測 8／8；`assembly-motion.test.ts` 5／5；突變驗證 3 種全轉紅（R-1a 2 種、R-1b 1 種）；`npm run docs:sync` 與 `npm run prepush` 全綠。
- **未驗**：未跑全量 `npm test`、`verify:ui` 與全量 27 項 `bench:agent --selftest`（本批未改產品原始碼）。
- **接續下一批**（詳見路線圖文件）：
  1. **第二批（R-2）**：`Viewer.fitView` 納入顯示中草圖外框並接通尺寸線 `fit: false`（需跑完整 `npm run verify:ui`）。
  2. **第三批（R-3）**：MCP 重建執行緒／子行程隔離與單特徵硬超時（須相容 Tauri sidecar 打包，開工取 ADR 號）。

## 2026-12-24 — AI 控制接受平行與垂直配合

- **結果**：見 [ADR 0305 §7](docs/adr/0305-mcp-assembly-patterns.md)。使用者的 5 個真實組合件，可開啟的由 0 個變 2 個。v0.16.0 不含此修改。
- **未跑**：全量 vitest、完整 `verify:ui`（App 端只改一句說明文字）。
- **後續候選（未開工）**：接受只是顯示狀態的透明零件；無視窗模式讀取衍生零件的來源檔；次組合件。

## 2026-12-24 — v0.16.0 正式發行（GitHub Release `v0.16.0` Latest）

- **已發行**：[v0.16.0](https://github.com/Chun-Chieh-Chang/3D-Builder/releases/tag/v0.16.0)（升版提交 `b5e34277`）。內容、SHA-256 與 CI 連結見 [版本履歷](docs/desktop-release-history.md)。
- **已同步**：`windows-release-package.yml` 的升級基準改為 `0.16.0`（供下一版）。
- **未驗**：安裝檔未在實機重測；陣列組合件未以真實檔案試用。
- **後續候選（未開工）**：用真實的含陣列組合件試用；MCP 無頭工作階段其餘阻擋；環狀複本轉很多圈的耗時；運動研究影片輸出。

## 2026-12-24 — CI 不再檢查 macOS（使用者決定）

- **結果**：`repository-integrity.yml` 的矩陣只剩 Ubuntu、Windows；之後的 CI 不排 macOS。
- **取代舊待辦**：下文各節「發行前須看到 macOS 通過」、「E03 macOS 驗證」不再需要處理。

## 2026-12-23 — AI 控制偶爾連不上（已修正）

- **原因與修正**：伺服器的隨機埠可能是瀏覽器禁止的埠；已改為避開（[ADR 0238](docs/adr/0238-ai-live-gui.md)，詳 `DEV_LOG.md`）。先前「`live-assembly`／`live-bridge` 逾時、原因未查明」即此。
- **已驗**：MCP／io／i18n 測試 57 檔 336 項、`npm run prepush`、`scripts/verify-live.mjs`（真實 Chrome 與建置後的 MCP）全過。**未跑**：全量 vitest、完整 `verify:ui`。
- **影響**：v0.15.0 與更早的桌面版仍有此問題（v0.16.0 已修正）；遇到時重新啟動 AI 客戶端的 MCP 伺服器，再取新連線碼。

## 2026-12-23 — MCP 接受含陣列與鏡射的組合件（完成）

- **結果**：`assembly_*` 工具可開啟、檢視、干涉、預覽、輸出含陣列與鏡射的組合件，運動研究也檢查複本。設計、量測與限制見 [ADR 0305](docs/adr/0305-mcp-assembly-patterns.md)。
- **已驗**：新測試 15 項（含 120 個隨機組合件）；突變 26 種全轉紅。
- **全量測試**（同一份原始碼）：vitest 637／637 檔（7288 通過、30 略過、0 失敗）；完整 `verify:ui` 307／307；`npm run prepush` 全綠。
- **注意**：開發中有一輪與 typecheck 同時跑時，`live-assembly` 與 `live-bridge` 各一項等候連線逾時；單獨跑與全量跑都通過，期限未改；原因後來查明，見上一節。
- **未驗**：專案內沒有真實的含陣列組合件，需要使用者提供檔案。
- **後續候選（未開工）**：其餘阻擋在專案內的檔案各只出現一次，順序要等真實組合件決定。

## 2026-12-23 — v0.15.0 正式發行（GitHub Release `v0.15.0`）

- **已發行**：[v0.15.0](https://github.com/Chun-Chieh-Chang/3D-Builder/releases/tag/v0.15.0)（升版提交 `2c36e4a1`）。內容、SHA-256 與 CI 連結見 [版本履歷](docs/desktop-release-history.md)。
- **已同步**：`windows-release-package.yml` 的升級基準改為 `0.15.0`（供下一版）。
- **未驗**：安裝檔未在實機重測；運動研究未以真實組合件試用。
- **後續候選（未開工）**：環狀複本轉很多圈的耗時；運動研究影片輸出。

## 2026-12-22 — 運動研究：陣列與鏡射複本的碰撞檢查（完成）

- **結果**：複本逐格跟著種子與陣列方向移動，納入接觸與餘隙檢查，接觸時只標紅那一個複本。設計、量測與限制見 [ADR 0301 §12](docs/adr/0301-assembly-motion-study.md)。
- **另修正 v0.14.0 已發行的缺陷**：拖時間軸或播放時，畫面上的零件不動（`AssemblyViewport` 漏列相依）。此修正隨 v0.15.0 發行。
- **已驗**：全量 vitest 636／636 檔（7273 通過、30 略過、0 失敗）；完整 `verify:ui` 307／307；突變 24 種全轉紅；隨機研究 105 個與獨立距離一致；`npm run prepush` 全綠。
- **成本**：500 個複本 73–82 s；環狀 150 個轉四分之一圈 34 s。該長度內看不到 Heap 成長，不得宣稱零成長。
- **已知限制**：環狀複本繞組合件的軸轉很多圈時，可能超過 10 分鐘上限。

## 2026-12-22 — v0.14.0 正式發行（GitHub Release `v0.14.0`）

- **已發行**：[v0.14.0](https://github.com/Chun-Chieh-Chang/3D-Builder/releases/tag/v0.14.0)（升版提交 `1ecde003`，`2026-12-22T05:46:41Z` 公開）。內容、SHA-256 與 CI 連結見 [版本履歷](docs/desktop-release-history.md)。
- **已驗**：`verify:ui` 306／306、CI 全量單元測試、三平台 integrity、安裝檔升級與 MCP 驗收；Release 重新下載的 SHA-256 一致。
- **未驗**：安裝檔未在實機重測；運動研究未以真實組合件試用。
- **已同步**：`windows-release-package.yml` 的升級基準改為 `0.14.0`（供下一版）。
- **運動研究剩餘**（未做，使用者裁定不擋發行）：陣列與鏡射複本的碰撞、影片輸出、`branch` 停止原因的 MCP 測試。

## 2026-12-22 — 運動研究 MCP（S5）需求複核與補測

> **接手先讀這一節與下一節的待辦。**

- **結論**：S5 早已完成並隨 v0.12.0 發行（`03bfe362`，ADR 0301 §11）。建立／修改研究用 `assembly_apply_commands`（`insertMotion`／`setMotion`），執行與餘隙報告用 `assembly_inspect({ motion })`；沒有另加專用工具。
- **本次**：只補 `unsolvable` 停止原因的 MCP 測試（ADR 0301 §11.4），產品碼未改。
- **已驗**：`assembly-motion.test.ts` 4/4；突變 3 種全紅；`npm run prepush` 通過。未跑全量 `npm test` 與 `verify:ui`（只改一個 MCP 測試檔與文件）。
- **未驗**：`branch` 停止原因未經 MCP 實測。

## 2026-12-22 — 顯示中草圖尺寸的瀏覽器測試（`26f5e8d7`，已推送）與待辦盤點

- **做了什麼**：新增 `tests/e2e/manual-shown-sketch-dimensions.js`，補上 `1f35fa6d`「顯示中草圖畫尺寸」缺少的瀏覽器測試；未改產品碼。
- **已驗**：該腳本單支 `verify:ui` 1/1 通過；`npm run prepush` 全綠；`26f5e8d7` 的 CI 成功（三平台 integrity、deploy-pages）。
- **未驗**：沒有跑完整 `verify:ui`（目前共 306 個呼叫；上次完整一輪 305/305 不含這支）。CI 不跑 `verify:ui`，`full-suite` 與 `section-offset-cost` 只在排程執行。
- **這支測試守不住**（詳 DEV_LOG 2026-12-22）：`Viewport.tsx` 的「編輯中草圖略過」防護，以及尺寸線的 `fit: false`。後者目前沒有作用，因為 `Viewer.fitView` 不讀顯示中草圖。
- **待辦**（依建議順序）：
  1. ~~清理~~（2026-12-22 已做）：`.claude/dashboard/` 與 `.claude/verify-ui-2026-12-21.json` 移出版本庫並列入 `.gitignore`（其他電腦 pull 後這些檔案會從磁碟移除，歷史中仍可取回）；DEV_LOG 2026-12-20 的「待執行」經重跑（8/8）更正。
  2. ~~發行 v0.14.0~~（2026-12-22 已發行，見最上方一節）。
  3. 代理基準 `impossible-holes` 什麼都沒做也判通過（DEV_LOG 2026-12-16）。
  4. MCP 重建超時只在特徵之間生效，單一特徵卡住無法中止。
  5. 「全部顯示」不框住顯示中的草圖（只有草圖時用預設大框）：是否比照 SolidWorks，待使用者決定。
- **等使用者資源**：3D-Craft 路線圖在 `D:`；R1-8032 同版受控 3D；安裝檔實機重測、舊版 WebView2、真正的 NAS。

## 2026-12-21 — 完整 `verify:ui` 補跑完成（`1f35fa6d`）

- `1f35fa6d` 推送前遺漏的完整 `npm run verify:ui` 已於 `87e7dfae` 補跑完成：**305 / 305 PASS、0 KNOWN、0 FAIL、0 Console 錯誤**；未使用 `--only`，也沒有放寬逾時／容差或 skip。
- 無失敗，因此未在 `9f5b05b5` 建立 worktree 重現（AGENTS.md §3.6 不適用）。執行期間未修改任何原始碼；9333／5393 已釋放。
- 本機儀表板（SVG 進度條、每 3 分鐘自動更新、逐項落盤 checkpoint）已於結束後關閉，8123 釋放；結果與 checkpoint 存於 `.claude/`。
- 本輪依使用者明確同意進行文件提交與推送（見 git log）；`photo-ref.jpg` 為既有未追蹤檔，不入庫。

## 2026-12-21 — 3D-Craft 改寫計畫跨電腦交接（先讀）

> **要在有 `D:` 碟的電腦接續 3D-Craft 改寫者，先讀[這份備忘](docs/archive/3d-craft-handoff-2026-12-21.md)。**
>
> - 改寫計畫主檔在 `D:\Self-developed_Apps\3D-Craft\docs\3d-craft-roadmap.md`（不在本版本庫），本機只掛得到 `C:`，讀不到該檔。
> - 上游唯一尚未帶進來的更新是 `1f35fa6d`（2D 草圖尺寸守門／自動排版／顯示草圖尺寸標註），不升 Schema；初步評估只對 TypeScript 層有影響，需帶過去的是「草圖須以真實驅動尺寸達 dof 0、禁用 `fix`/`block`」這條守門規則。
> - 待辦與影響評估詳見該備忘；本機已 `git pull --ff-only` 到 `1f35fa6d`。

## 2026-12-21 — v0.13.1 正式發行（GitHub Release `v0.13.1`）

- **已發行**：`v0.13.1`（升版提交 `fd2a7de3`，標籤 `v0.13.1`，由 `0.13.0` 升第三碼）已於 `2026-12-21T09:32:07Z` 正式公開於 [GitHub Release v0.13.1](https://github.com/Chun-Chieh-Chang/3D-Builder/releases/tag/v0.13.1)（`Latest`）；涵蓋 `331e7f53` 螺紋切削兩端超程修正（`cut` 兩端各延長一個導程，`boss` 維持原指定長度），格式版本（零件 97、組合件 9、工程圖 51）與 `v0.13.0` 相同。
- **安裝檔**：`3D-Builder_0.13.1_x64-setup.exe`（53,498,935 B，未簽章），SHA-256 `68a8bb1346c879becb6f71296446b1a296ec1c82c5ae9a1c03d44bcb51b54288`（CI 產物、`SHA256SUMS.txt`、Release 附件重新下載三方一致）。
- **CI**：[`windows-release-package` run `50635358958`](https://github.com/Chun-Chieh-Chang/3D-Builder/actions/runs/50635358958) 全綠（`0.13.0 → 0.13.1` 兩輪靜默原地升級、Rust 測試、MCP 驗收、payload 比對、解除安裝）；`fd2a7de3` 三平台 `Repository integrity` run `50635347234` success。
- **已同步**：[docs/desktop-release-history.md](docs/desktop-release-history.md) 補上 `0.13.1` 履歷；`.github/workflows/windows-release-package.yml` 的升級基準與 SHA-256 已改為 `0.13.1` 與新 digest（供下一版；註：`origin/main` 後續提交 `04842ad9` 已將零件 Schema 升至 `v98`，下次發版應升為 `v0.14.0`）。
- **本機暫存（git 忽略，不入庫）**：`out/release-v0.13.1/`（發行說明、CI 產物與下載核對檔）。
- **未驗**：本版安裝檔未在實機安裝重測；舊版 WebView2、真正的 NAS 共用資料夾。

## 2026-12-20 — 螺紋切削超程修正（已隨 `v0.13.1` 正式發行）

- **修正**：`cut` 螺紋工具在指定螺紋長度兩端各延長一個導程（螺距 × 線數），避免指定長度端點留下不完整牙型；`boss` 維持原指定長度，反向切削兩端亦對稱超程。
- **驗證**：`tests/phase3/thread-standard-feature.test.ts` 8/8 通過；`npm run typecheck` 通過。新增整合斷言量測真實 Kernel 收到的行程（M6 指定 12 mm → cut 14 mm；boss 12 mm）。
- **發行狀態**：已於 2026-12-21 正式發佈為 [GitHub Release v0.13.1](https://github.com/Chun-Chieh-Chang/3D-Builder/releases/tag/v0.13.1)（詳見上方發行紀錄）。
- **未提交本機檔案**：`photo-ref.jpg` 為原有未追蹤檔案，與本修正無關，保留不納入提交。

## 2026-12-19 — v0.13.0 正式發行（GitHub Release `v0.13.0`）

> **接手先讀這一節。**

- **已發行**：`v0.13.0`（升版提交 `07974d64`，標籤 `v0.13.0`，由 `0.12.0` 升第二碼）已於 `2026-12-19T12:32:30Z` 正式公開於 [GitHub Release v0.13.0](https://github.com/Chun-Chieh-Chang/3D-Builder/releases/tag/v0.13.0)（`Latest`）；發行說明相較 `v0.12.0` 涵蓋 ADR 0302／0303 UI 改造與 `F6` 清除濾器回饋，格式版本（零件 97、組合件 9、工程圖 51）不變。
- **安裝檔**：`3D-Builder_0.13.0_x64-setup.exe`（53,536,327 B，未簽章），SHA-256 `a932f8577e97249598ff3cd88cfce9f98d4851328cd985d3f5bda0e6ff0da6f1`（CI 產物、`SHA256SUMS.txt`、Release 附件重新下載三方一致）。
- **CI**：[`windows-release-package` run `50486940554`](https://github.com/Chun-Chieh-Chang/3D-Builder/actions/runs/50486940554) 全綠（`0.12.0 → 0.13.0` 兩輪靜默原地升級、Rust 測試、MCP 驗收、payload 比對、解除安裝）；`07974d64` 三平台 `Repository integrity` run `50484562241` success。
- **已同步**：[docs/desktop-release-history.md](docs/desktop-release-history.md) 補上 `0.13.0` 履歷；`.github/workflows/windows-release-package.yml` 的升級基準與 SHA-256 已改為 `0.13.0` 與新 digest（供下一版）。
- **本機暫存（git 忽略，不入庫）**：`out/release-v0.13.0/`（發行說明、CI 產物與下載核對檔）。
- **未驗**：本版安裝檔未在實機安裝重測；舊版 WebView2、真正的 NAS 共用資料夾。

## 2026-12-19 — 清除選擇濾器回饋提示與 v0.13.0 升版（已完成並推送）

> **接手先讀這一節。**

- **做了什麼**：
  - 修正「清除選擇濾器（`F6`）」於無濾器啟用時點擊無視覺回饋的 UX 問題：`apps/web/src/state/store.ts` `clearPickFilter()` 依清除前是否啟用濾器發送對應通知（`select.filterCleared`／`select.filterAlreadyClear`），同步補齊 `packages/i18n/src/{zh-TW,en}/output.ts` 與 `tests/phase8/asm-view-normal-filter.test.ts` 雙分支測試。
  - 以 `node scripts/version.mjs bump minor` 完成版本升版 **`0.12.0 → 0.13.0`**（含 ADR 0302、ADR 0303 與本次修正），建立標籤 `v0.13.0` 並推送提交與標籤至 `origin`。
  - 另依使用者指示將必要原始碼與測試複製建立獨立新專案 `D:\Self-developed_Apps\3D-Craft`（同步套用上述 4 檔修正並寫入 Rust + 原生 C++ 漸進式路線圖 `docs/3d-craft-roadmap.md`）。
- **已驗**：`tests/phase8/asm-view-normal-filter.test.ts`（8/8 通過）、`npm run prepush` 全綠。
- **接手注意**：新 session 開工前先執行 `git pull`／`git status`；若需發佈 Windows 桌面安裝包至 GitHub Release `v0.13.0`，可接續檢查 `v0.13.0` 觸發之 CI 建置結果並更新 [桌面版版本履歷](docs/desktop-release-history.md)。

## 2026-12-19 — UI 質感改造：現代淺灰 CAD 與常駐可收合 SolidCraft Ribbon（ADR 0303，已完成並推送）

- **做了什麼**：依使用者選擇完成 [ADR 0303](docs/adr/0303-modern-cad-ribbon-and-light-gray-theme.md) 一次到位改造：
  - `apps/web/src/app.css`：全面切換為現代淺灰 CAD 視覺階層（`--hue: 248` 鋼藍強調色＋中性冷灰側欄／面板／3D 漸層背景），重整 `.sw-tabs`、特徵樹與狀態列層次。
  - `apps/web/src/components/CommandBar.tsx`：改為「頂列＋固定 `66px` 常駐緊湊可收合 Ribbon」兩層結構（記憶於 `3db.ribbonCollapsed`），分組其餘指令以固定錨點彈窗開啟；檔案選單與分組彈窗將不可用指令摺疊至底部 `目前無法使用（N）▾`。
  - `packages/i18n/src/{zh-TW,en}/app.ts`：補齊 4 組 Ribbon／停用項摺疊多語系鍵；`tests/e2e/manual-menu-layout.js` 補齊 Ribbon 互動驗收。
- **已驗**：單元測試 23/23、`npm run prepush` 全綠、實圖檢視 `out/ui-polish/adr0303` 與 `out/ui-polish/adr0303-check`；全量 `verify:ui` 304/305 並修正 60 px→66 px 固定高度後，`manual-move-face-target`／`manual-dof-canvas`／`manual-sketch-entry`／`manual-grid-visibility`（6/6）與 `manual-d6`／`phase3-measure`／`manual-menu-layout`（8/8）全數通過。
- **推送與收尾狀態**：ADR 0302（`d733bd8b`／`17b11473`／`c7510be8`）與 ADR 0303（`182dd1ab` 及收尾文件提交）皆已依使用者同意推送至 `origin/main`；本機儀表板 `http://127.0.0.1:5485/` 已關閉。新 session 開工前先執行 `git pull`／`git status`。

## 2026-12-18 — UI 質感改善（ADR 0302，已完成並推送）

- **階段進度**：
  - [x] Phase 1：3D 視窗質感（漸層背景、工作室多光源與材質、`LineSegments2` 寬邊線、寫死色彩 token 化）
  - [x] Phase 2：設計 token 刻度（`--fs-*`／`--r-*`／`--shadow-*`、內聯字面量收斂、`checkCssTokens()` 守門）
  - [x] Phase 3：圖示層次（特徵樹 `actionIconUrl` 映射與除料徽章、鈑金 `form`／參考幾何 `construction` 副色）
- **做了什麼**：已完成 Phase 1（`d733bd8b`）、Phase 2（`17b11473`）與 Phase 3（`actionIcons.ts` 新增 `form`/`construction` 副色、`Icon.tsx` 匯出 `FEATURE_ART` 16 px 多色動作圖示、`FeatureTree.tsx` 支援 `op === 'cut'` 除料紅減號徽章與陣列/展開覆寫、`action-icons.test.ts` 補測）之全部實作、文件同步與本機提交。另於 `out/ui-polish/dashboard/` 建置本機 HTTP 儀表板（`http://127.0.0.1:5485/`）供應即時 SVG 進度與斷點追蹤。
- **已驗**：基線 `out/ui-polish/before` 9/9；Phase 1 `out/ui-polish/phase1` 9/9＋完整 `verify:ui` 305/305＋`PERF_CHECK=1` 42/42；Phase 2 `checkCssTokens()` 突變測試（紅→綠）、`out/ui-polish/phase2` 9/9＋`manual-c8` 屬性面板＋完整 `verify:ui` 305/305；Phase 3 `action-icons.test.ts` 5/5（含 `form` 副色突變驗證紅→綠）、`npm run prepush` 全綠、`out/ui-polish/phase3` 12/12 截圖與目視檢查、全量 `npm run verify:ui` **305/305 通過**（0 失敗、0 Console 錯誤）。
- **未做／延後項目**：間距／padding 格線化（暫緩，視覺收益低且版面擾動大）；全域 `toneMapping`（為維持線段與草圖色彩 token 精準度而刻意不啟用）；Phase 1–3 變更（`d733bd8b`／`17b11473`／`c7510be8`）皆已推送至 `origin/main`。
- **接手注意**：新 session 開工前先 `git pull`／`git status`，並確認本 session 已停止（同一資料夾一次只有一個 session 改碼，AGENTS §4 2026-10-20）。

### 執行細節（新 session 依此執行）

- **通用紀律**：全程繁體中文溝通；修改含中文的檔案（如 `DEV_LOG.md`、`handoff.md`、`tests/e2e/*.js`）僅使用編輯工具或 UTF-8 API，勿用 PowerShell `Get-Content | Set-Content`（AGENTS §4 2026-10-21）；執行 `verify:ui` 前確認埠 `9333`／`5393` 未被佔用，且執行期間不得修改原始碼；每階段在本機獨立提交，未經使用者明確同意絕不執行 `git push`；所有截圖路徑（`out/ui-polish/...`）一律寫成行內程式碼，不得寫成 Markdown 連結（AGENTS §2.2）。
- **基線（動碼前先跑）**：
  - `npm run verify:ui -- --only "phase3-fillet-face|phase4-mates|manual-asm-section|manual-asm-silhouettes|phase3-sketch-tools|manual-feature-tree-0254" --shots out/ui-polish/before`
  - **注意**：`verify:ui` 需在沙盒外執行（沙盒內啟動 Chrome 會以退出碼 `4294930433` 失敗）。保留 `out/ui-polish/before` 供對照；若乾淨 `HEAD` 上任一腳本已失敗，須先保留乾淨重現證據（AGENTS §3.6）並回報使用者，不得略過或掩蓋。
- **Phase 1 — 3D 視窗質感（`packages/render/src/viewer.ts`、`apps/web/src/app.css`、`apps/web/src/theme.ts`）**：
  - 開工時取 `docs/adr/` 下一個可用編號（目前最新為 `0301`），建立 `docs/adr/<n>-viewport-look-and-visual-tokens.md` 記錄三階段決策；跑 `npm run lint:repo`，若要求更新索引則跑 `npm run docs:sync`。
  - **1a 漸層背景**：在 `viewer.ts` `COLORS`（~L81）新增 `backgroundTop`（如 `0xfafbfc`）／`backgroundBottom`（如 `0xd5dde3`），並在 `theme.ts` `VIEW` 映射 `--view-bg-top`／`--view-bg-bottom`（未宣告時 `theme.ts` 會顯式拋錯）。在 `app.css` `:root` 定義 `--view-bg-top: oklch(98.8% 0.004 var(--hue))`、`--view-bg-bottom: oklch(88% 0.02 var(--hue))`，將 `--view-bg` 調為中點（約 `oklch(93.5% 0.012 var(--hue))`，保留供 `paintEdges` L2923 淡化邊線混合使用），並更新 CSS 註解中「視窗底色等於面板色」之舊敘述。於建構子建立獨立 `backgroundScene`＋`backgroundCamera`（`OrthographicCamera(-1,1,1,-1,0,1)`，z=`0.5`），掛載帶頂點色屬性 `color`（由 `new THREE.Color(hex)` 轉換以正確處理色彩管理）的 `PlaneGeometry(2,2)`，材質用 `MeshBasicMaterial({ vertexColors: true, depthTest: false, depthWrite: false, dithering: true })`、`frustumCulled = false`。於 `render()`（L4047）在 `r.clear()` 之後、網格之前繪製並執行 `r.clearDepth()`，於 `dispose()` 釋放（確保 `snapshot()` L4009 `toBlob` 包含漸層，**不可**用透明畫布＋CSS 漸層）。微調色階確保 `--view-body`（80.5%）與上下端皆有清楚對比。
  - **1b 光照與環境貼圖**：引入 `RoomEnvironment`（`three/examples/jsm/environments/RoomEnvironment.js`），於建構子以 `PMREMGenerator(this.renderer)` 建立 `this.envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture` 後 `pmrem.dispose()`，掛至 `this.scene.environment = this.envMap`、`this.scene.environmentIntensity = 0.6`（確認組合件／元件也在 `this.scene`；若在其他場景亦須補上），於 `dispose()` 釋放 `envMap`。燈光（L954–957）起始值：`AmbientLight` `1.1 → ~0.45`、headlight `1.8 → ~1.6`；`bodyMaterial`（L585）起始值：`metalness 0.15 → ~0.1`、`roughness 0.55 → ~0.45`，依截圖調整並記錄終值於 ADR。**顯式設定** `renderer.toneMapping = THREE.NoToneMapping` 並加註解：避免 tone mapping 波及 `MeshBasic`/`Line` 導致草圖／標註／邊線偏離 CSS token（`scene.environment` 僅作用於 PBR `MeshStandardMaterial`）。
  - **1c 寬邊線「畫粗撿細（draw fat, pick thin）」**：定義 `EDGE_WIDTH_PX = 1.5`，沿用專案已引入的 `LineSegments2`/`LineSegmentsGeometry`/`LineMaterial`（比照量測線 L2114）。
    - 零件邊線（`buildEdges` L1060–1070）：保留原 `this.edges` `LineSegments` 作為隱藏拾取代理（`this.edges.visible = false`；Raycaster 會忽略 `visible`，故 `pick()` L2942–2955、框選 L1790、隱藏線克隆 L3385 皆維持原行為）；新增 `this.edgeLines: LineSegments2`，以同一 `segs` 建立並用 `geometry.setColors(new Float32Array(segCount * 6))` 初始化一次，在 `paintEdges`（L2911–2933）原地寫入 `instanceColorStart` 交錯緩衝區（`.data.array`，每段 6 float）並設 `.data.needsUpdate = true`（hover 不重建幾何）；材質為 `LineMaterial({ vertexColors: true, linewidth: EDGE_WIDTH_PX, worldUnits: false })`。
    - `grep` 全部 `this.edges`，將所有渲染相關操作同步至 `this.edgeLines`：`clear()`（L1073 移除與釋放）、`layers`（L3235）、`clippingPlanes`（L3365–3381，數量變化時補 `needsUpdate = true`）、顯示模式切換與 `shaded` 模式著色邏輯。
    - 同步寬線化：`sectionEdges`（L3509）、`silhouetteEdges`（L3574，視角改變時重建）與組合件實例邊線（L906–908 `instanceEdges`/`fadedEdges`、L1187、L1216、L1358、L1463、L3378–3381）：建立對應 `LineMaterial`（faded 設 `transparent: true`、`opacity: FOCUS_OPACITY.faded`、`depthWrite: false`），每個零件幾何快取一份 `LineSegmentsGeometry`，並保留細 `LineSegments` 作為 L1358 隱藏拾取代理；`paintEdges` L2913–2916 同步更新 section／silhouette `LineMaterial.color`。
    - 集中管理 `edgeMaterials`，於建立時與 `resize()`（緊鄰 L3758–3759）呼叫 `resolution.set(w, h)`。隱藏線（虛線 ghost）維持細線。
  - **1d 寫死色彩 token 化**：網格線 `0xc4d3ce`（L4041）→ `Palette.grid`／`--view-grid`（對應 `--line-2`）；量測端點 `0x111111`（L2123）→ `Palette.edge`／`--view-edge`。三軸 Triad 保留語意色。
  - **Phase 1 驗收**：`npm run typecheck`、`npx vitest run tests/phase3/appearance.test.ts tests/phase5/part-colors.test.ts tests/phase3/step-assembly-colors.test.ts packages/render`（視既有 render 測試調整）、`npm run check:perf`、完整 `npm run verify:ui`（305/305 通過、0 Console 錯誤；像素計數腳本若失敗須追根因，嚴禁放寬門檻）、擷取 `out/ui-polish/phase1` 對照 `before`、`npm run prepush`、更新 ADR／`DEV_LOG.md`（紅隊四問）／`handoff.md`，本機提交 `feat(render): gradient viewport, environment lighting and wide edges (ADR <n>)`。
- **Phase 2 — 設計 token 刻度與守門（`apps/web/src/app.css`、`apps/web/src/**/*.tsx`、`scripts/check-anti-patterns.mjs`）**：
  - `:root` 新增 `--fs-xs: 11px; --fs-sm: 12px; --fs-md: 13px; --fs-lg: 14px; --fs-xl: 16px;`、`--r-xs: 2px; --r-sm: 4px; --r-md: 6px; --r-lg: 8px; --r-pill: 999px;`、`--shadow-1: 0 1px 2px color-mix(in oklab, var(--text) 8%, transparent);`、`--shadow-2: 0 4px 12px color-mix(in oklab, var(--text) 14%, transparent);`、`--shadow-3: 0 12px 32px color-mix(in oklab, var(--text) 24%, transparent);`、`--shadow-drawer: -4px 0 14px color-mix(in oklab, var(--text) 16%, transparent);`。
  - 映射規則：字級 `10/10.5/11→xs`、`11.5/12→sm`、`12.5/13→md`、`14→lg`、`15/16→xl`，`--pe-fs-xs/sm/md` 與根 `font-size` 一併收斂；圓角 `2→xs`、`3/4→sm`、`5/6→md`、`8/9/10→lg`、`999px→pill`（保留 `0`/`50%`，多值寫法改用 token，`--pe-r`／`--pe-r-card` 同步切換）；陰影依模糊半徑 `≤2px→1`、`4–16px→2`、`≥24px→3`、左側抽屜→`drawer`（保留既有 token focus ring 與 `inset`）；`:root` 外之原生色彩（`rgba(...)`、`#0003` 等）改用 `color-mix(in oklab, var(--text) N%, transparent)` 或 `--scrim*`；`.tsx` 內約 12 處 `fontSize`/`borderRadius`/`boxShadow` 字面量改為 `var(--...)`。
  - 守門：於 `scripts/check-anti-patterns.mjs` 新增 `checkCssTokens()` 並納入結尾檢查：讀取 `apps/web/src/app.css`，去註解、略過第一個 `:root { ... }` 區塊後，禁止出現 `font-size:\s*[\d.]+px`、含 `\d+(\.\d+)?px` 的 `border-radius`（允許 `0`、`%`）與任何 `#hex`／`rgb()`／`rgba()` 字面量；並做突變測試（暫時加入 `font-size: 15px` 確認 lint 失敗，還原後通過）。
  - 間距／padding 格線化維持延後（Non-goal）。
  - **Phase 2 驗收**：`npm run prepush`、完整 `npm run verify:ui` 305/305、檢查屬性編輯器（`--pe-label: 68px`）標籤是否因字級調整而溢出、擷取 `out/ui-polish/phase2` 對照、更新文件並本機提交 `style(web): font, radius and shadow scales as tokens (ADR <n>)`。
- **Phase 3 — 圖示與分類副色（`apps/web/src/components/Icon.tsx`、`apps/web/src/icons/actionIcons.ts`、`apps/web/src/components/FeatureTree.tsx`、`tests/phase8/action-icons.test.ts`）**：
  - 在 `Icon.tsx` 建立 `FEATURE_ART: Partial<Record<IconName, string>>` 映射既有 `solidcraft/manifest.json` `actions` 鍵（僅限 manifest 已存在之鍵；UI 控制圖示如 `eye`/`chevron`/`pin`/`search`/`error`/`warning`/`ok`/`cancel`/`tree`/`properties`/`link*` 及無對應圖素之圖紙圖示維持單色 SVG）。為 `Icon` 新增可選 `action?: string` prop；若對應 `actionIconUrl(id)` 存在，改渲染 `<img className={\`icon icon-art ${className ?? ''}\`} src=... width={16} height={16} alt="" aria-hidden="true" draggable={false} />`，並檢查 `app.css` 內 `.icon`／`svg.icon` 樣式補上 `.icon-art` 尺寸對齊規則。
  - 在 `FeatureTree.tsx`（L163/296/347/348/382/420）查明除料特徵的 schema 判斷方式，傳入 `action="extrude-cut"` 等覆寫，使特徵樹同步顯示紅減號徽章。
  - 在 `actionIcons.ts` 新增鈑金集合（`base-flange`、`sheet-unfold`、`sheet-unfold-selected`、`sheet-refold`、`mid-bend`、`jog`、`edge-flange`、`hem`、`break-corner`、`flat-pattern`）套用 `manifest.accents.form`，參考幾何（`ref-plane`、`ref-axis`、`ref-point`、`coord-sys`）套用 `manifest.accents.construction`（工具列與特徵樹同步生效）。
  - 於 `tests/phase8/action-icons.test.ts` 補測：（1）`FEATURE_ART` 所有值皆存在於 manifest 且 `actionIconUrl` 回傳有效 URL；（2）鈑金圖示含 `form` light 色票而 `extrude` 不含，參考幾何含 `construction` 色票；（3）突變測試（移除鈑金副色行須轉紅）。
  - **Phase 3 驗收**：`npx vitest run tests/phase8/action-icons.test.ts`、`npm run prepush`、完整 `npm run verify:ui` 305/305（重點檢視 `manual-action-icons`、`manual-feature-tree-0254`）、擷取 `out/ui-polish/phase3` 對照、更新 ADR／`DEV_LOG.md`／`handoff.md`（標註三階段完成、`out/ui-polish/<phase>` 寫為行內程式碼、註明延後項目）、本機提交 `feat(web): feature-tree artwork and category accents (ADR <n>)`。完成後向使用者摘要回報並詢問是否需要 `git push`。
- **遇到以下情況先停下問使用者**：
  1. 寬邊線造成選取、框選、剖面或隱藏線 e2e 破壞且無法靠同步屬性修復，或 `check:perf`／輪廓線重建在螺牙／壓花件旋轉時出現明顯卡頓退步。
  2. 任一像素計數 e2e 僅能靠放寬門檻才能通過。
  3. `scene.environment` 明顯改變使用者自訂外觀／面色彩（`part-colors`）導致視覺失真。
  4. 乾淨 `HEAD` 基線 e2e 即已失敗。
  5. 特徵樹 16px 多色圖示在截圖中難以辨識，或呼叫端無法區分除料特徵。
  6. Phase 2 字級調整造成屬性編輯器或標籤溢出而需重設計版面。

## 2026-12-18 — T 型接頭（A01-210-111）6 張草圖拘束補齊（已推送到 origin/main）

- **做了什麼**：
  - 補齊 `tests/fixtures/t-connector/doc.json` 全部 6 張草圖（`s_body` 24、`s_branch` 11、`s_bore` 16、`s_bbore` 15、`s_lug` 11、`s_notch` 19，共 96 條工程拘束，無 `fix`/`block`），包含原點／軸線重合共線、水平／垂直、對稱、徑向 `pointOnCurve`、鎖耳承載角 `27.5°` 與缺口牆斜度 `15°`。
  - 在 `tests/phase3/t-connector-rebuild.test.ts` 新增自動化斷言：驗證全部 6 張草圖於重建與真實 `PlaneGcsSolver`（含 `analyze: true`）下皆達 `status === 'fully'`、`dof === 0`、`conflicting === []`、`redundant === []`、`problems === []`、全部圖元 `entityStatus === 'fully'`、不使用 `fix`/`block`、頂點與原座標誤差 `< 1e-5 mm`，並以每張草圖移除任一拘束作為突變負對照（必轉為 `under`、`dof > 0`）。
- **已驗**：
  - 3D 幾何對照未拘束基準：體積 `552.7785527` vs `552.7785533 mm³`（相對差 `1.15e-9`）、表面積相對差 `3.57e-10`、質心差 `4.20e-8 mm`、外框差 `0`；±0.02 mm 初始座標擾動全數收斂至同解（`perturbMaxDiff = 0`）。
  - `npx vitest run tests/phase3/t-connector-rebuild.test.ts` **7/7 通過**；`npm run prepush` 全綠。
  - 僅改動測試夾具與測試檔，未動 `apps/`／`packages/`／`scripts/`。

## 2026-12-18 — v0.12.0 正式發行（GitHub Release `v0.12.0` Latest）

> **接手先讀這一節。**

- **已發行**：`v0.12.0`（升版提交 `9cee6efc`，標籤 `v0.12.0`，基於 `03bfe362`）已於 `2026-12-18T08:29:05Z` 正式公開於 [GitHub Release v0.12.0](https://github.com/Chun-Chieh-Chang/3D-Builder/releases/tag/v0.12.0)（`Latest`）。
  - 安裝檔：`3D-Builder_0.12.0_x64-setup.exe`（`53,511,160 B`，未簽章），SHA-256 `1a47c67ac95fedfb764d74773a231560b4fa852bb7a78b73de10034cb1fbdeb9`（CI 產物、`SHA256SUMS.txt` 與 Release 附件 digest 三方一致）。
  - 格式版本：零件 `97`、組合件 `9`（8 → 9，運動研究 ADR 0301）、工程圖 `51`（50 → 51，未指定公差表 ADR 0299）。
- **已驗**：
  - `03bfe362` 三平台 `Repository integrity`（run `50242139927`，含 `macos-latest` 完整 17 步）與 `9cee6efc`（run `50253569509`）全綠；
  - `03bfe362` 完整 `npm run verify:ui` **305/305 通過**（0 失敗、0 已知缺陷、結束碼 0，期間未改原始碼）；
  - `windows-release-package`（run `50255160914`）全綠（`0.11.4 → 0.12.0` 靜默原地升級、外殼 Rust 測試、唯讀目錄拒絕、MCP 端對端驗收、payload 比對、解除安裝驗證）。
- **已同步**：[docs/desktop-release-history.md](docs/desktop-release-history.md) 已補齊 `0.12.0` 履歷，`.github/workflows/windows-release-package.yml` 預設升級基準已更新為 `0.12.0`。
- **本機暫存（git 忽略，不入庫）**：`out/release-v0.12.0/`（發行儀表板與下載產物）。
- **未驗／後續待辦**：實機覆蓋安裝重測、舊版 WebView2、真正的 NAS 共用資料夾；陣列／鏡射複本碰撞與運動研究影片輸出（暫不做）。

## 2026-12-18 — 運動研究 S5（MCP）與 UI 刪除研究按鈕（ADR 0301 §11，已隨 v0.12.0 發行）

> **接手先讀這一節。**

- **做了什麼**：
  1. 解除 `apps/mcp/src/assemblySession.ts` 的 `subsetProblem` 對 `doc.motions` 的阻擋（僅拒絕跨次組合件路徑的 `turn` 驅動），加入 `MAX_ASSEMBLY_MOTIONS = 32`，並在 `solve()` 回傳 `motions` 清單。
  2. `apps/mcp/src/assemblyTools.ts` 的 `assembly_apply_commands` 新增 `insertMotion`、`setMotion`、`deleteMotions`；`assembly_inspect` 與 `assembly_apply_commands` 均支援 `motion: "<studyId>"` 執行 `sweepAssemblyCollisions` 並回報 `unit`（`mm`/`deg`）、`stop`、`frames`、`start`、`end`、`solves`、`ms`、`clearance`、`unknown`；同步更新 `apps/mcp/src/reference.ts`（`TOPIC_GUIDES.assembly`）。
  3. 補齊 UI 刪除運動研究按鈕：`apps/web/src/state/assembly.ts`（`execute` 放行 `deleteMotions`、新增 `deleteMotion()`）、`apps/web/src/components/MotionPanel.tsx`（`[data-action="deleteMotion"]`）、`packages/i18n/src/{en,zh-TW}/motion.ts`（`motion.deleteStudy`）與 `tests/e2e/phase4-motion.js` 驗證（刪除、切回剩餘研究、新草稿停用、關閉後 `Ctrl+Z` 復原）。
  4. 依使用者指示刪除未入庫的舊 spike 測試 `packages/kernel/test/zz-hlr-spike.test.ts`。
  5. 更新 `docs/adr/0301-assembly-motion-study.md` §11、`docs/blueprint.md` C15.19、`docs/project-state.md` 與 `DEV_LOG.md`。
- **已驗**：`apps/mcp/test/assembly-motion.test.ts` 3/3（含同一份 `.3dba` 的 Web vs MCP 逐欄一致比對、紅隊輸入破壞、`liveShapes` 守恆與 Live Link `insertMotion`→`inspect`→`undo`）、3 種突變全紅、`live-assembly.test.ts` 4/4、`e2e.test.ts` 9/9、真實瀏覽器 `verify:ui --only phase4-motion` 1/1（0 Console 錯誤）、`npm -w @3db/mcp run build`、`npm run prepush` 全綠。
- **未做／待辦**：
  - 推送到 `origin/main`（待使用者確認）；
  - 0.12.0 發行仍擱置（發行前須重跑完整 `verify:ui` 並確認 HEAD 三平台 CI 含 macOS，升版／標籤／Release 先問使用者）；
  - 陣列／鏡射複本碰撞與影片輸出（暫不做）。

## 2026-12-18 — PDF 工程圖解析評估（`pdfcraft`）與向量輪廓管線升級（已提交並推送到 origin/main）

> **接手先讀這一節。**

- **做了什麼**：
  1. 評估並實測 `storytold/pdfcraft`（`v0.23.2` Windows portable，置於本機被忽略的 `out/pdfcraft-eval/v0.23.2/`）對 5 份 `out/` 工程圖與 `R1-8032-MC_08_mdx.pdf` 的讀圖效果：300 DPI 渲染 33–139 ms、繁中／工程符號與區域 `text_extract`（`rect`）表現佳，適合以「外部並聯 MCP」補強 AI 讀圖前段（`.mcp.json` 未改動）。
  2. 升級 3D-Builder 既有向量 PDF 輪廓管線（`packages/regen/src/outlineReferenceCore.ts`、`apps/mcp/src/outlineReference.ts`、`apps/mcp/src/outlineTools.ts`、`apps/web/src/outlineAcceptance.ts`、`apps/mcp/test/outline-formats.test.ts`）：
     - 開放散段端點縫合（`stitchOpenPaths`＋度數 1 葉節點修剪，解決 SOLIDWORKS／CAD 逐段輸出 2 點線段被丟棄的問題）；
     - 多頁 PDF 選頁（`page` 1-based 嚴格整數驗證，非 PDF 明確拒絕）；
     - 光柵／掃描 PDF 頁明確診斷錯誤；
     - 修復 `pdfjs-dist` detach 呼叫端緩衝區導致 `sha256` 算成空緩衝區的隱性缺陷（改先算雜湊並傳 `bytes.slice()`）；
     - 開放向量 PDF 支援單視圖 `crop` 視窗過濾（排除圖框與標題欄）與有效線寬過濾 `minLineWidth`（追蹤 `q`/`Q` 與 CTM 縮放）。
  3. 更新 `apps/mcp/src/reference.ts`（`TOPIC_GUIDES.rebuild`）：補充外部 `pdfcraft` 300–600 DPI 渲染＋區域文字核對指引，以及 `page`/`crop`/`minLineWidth` 與同線寬密集剖面線改走 300 DPI PNG 裁切點陣輪廓的退路；`.mcp.json` 維持不變，PDF 匯入 `DrawingPage.cad` 暫不做。
- **已驗**：`outline-formats.test.ts` 10/10、`instructions-2d-flow.test.ts` 15/15、`outline-tools.test.ts` 13/13、`npm -w @3db/mcp run build`、`npm run prepush` 全綠；並以 `R1-8032-MC_08_mdx.pdf`（SECTION E-E 實測外徑 `8.8882 mm` vs `Ø.350 in` = `8.8900 mm`，誤差 `0.0018 mm`）與 `R1-10226-MC_04_mdx.pdf`（4 頁＋`minLineWidth`）完成實機驗證。
- **本機殘留（git 忽略，不入庫）**：`out/pdfcraft-eval/v0.23.2/bin/`（僅保留 `pdfcraft-cli.exe` 與授權檔，試跑截圖與壓縮包已清理）。
- **既有待辦（承接下一節）**：運動研究 S5（MCP）、UI 刪除研究、陣列／鏡射複本碰撞、0.12.0 發行擱置（升版、標籤、Release 先問使用者）。

## 2026-12-18 — 運動研究 S4：面板、時間軸、預覽拖曳、繞軸點選、接觸標紅（ADR 0301 §10，已推送到 origin/main）

> **接手先讀這一節。** 每完成一步就更新本節；最後更新時間寫在下面。進度頁 `out/motion-s4/`（`node out/motion-s4/server.mjs`，埠 5483）讀同一份步驟，僅本機。

- **使用者裁定（2026-12-18）**：起訖值用「研究內預覽拖曳」取得（拖曳時暫放驅動配合、只預覽、不寫入文件，「設為起點／終點」讀量到的值）；繞軸驅動的點選介面在 S4 一起做。
- **基準**：S4 已提交並推送（見 `git log`，commit 訊息為 `feat(assembly): motion study S4 …`）。推送後 CI 三平台 integrity 通過（macOS 17 步驟全跑完）；full-suite 與 section-offset-cost 只在夜間排程跑，本次 push 為 skipped，全量結果以本地為準。
- **步驟與狀態**（✓ 完成／● 進行中／○ 未開始）：
  1. ✓ 讀 ADR S4 範圍與現有介面（爆炸視圖面板為範本：`ExplodePanel.tsx`、`App.tsx` 依狀態選面板、`actions.ts` 的 `explode` 項）。
  2. ✓ 量驅動值：`packages/regen/src/assembly.ts` 新增 `motionDriverValue(doc, partOf, driver, poses)`；Worker `motionDriverValue`（`kernel.worker.ts`，共用新的 `matePartsOf`）與 `protocol.ts`；訊息 `motion.noValue`（中英）。測試在 `tests/phase4/motion-study.test.ts`「reads the driver where the components are」，5/5 通過，typecheck 通過。
  3. ✓ 狀態（`apps/web/src/state/assembly.ts`）：`MotionDraft`／`MotionDriverDraft`／`MotionRunView`／`MOTION_PLAY_MS`、`state.motion`；`refuseStudying`（execute 除研究本身的 insertMotion／setMotion 外一律拒絕，各 start* 也拒絕）；`poseOf` 先取 `motionPoses()`、leaves 快取加 `shown`；研究內拖曳（`cannotMoveInStudy` 只擋固定與抑制、`dragDoc` 抑制驅動配合、`finishDrag` 不提交只存 preview）；`pickElement` 依序填繞軸 axis→a→b；`motionDocChanged` 讓結果作廢（stale）並清 preview；方法 `startMotion(id?)`／`closeMotion`／`setMotionName`／`setMotionDriver`／`setMotionValue`／`pickMotionElement`／`motionStudyOf`／`motionInDegrees`／`captureMotionValue`（toFixed(4) 只是量測值的顯示位數）／`runMotion`（先 insertMotion 或 setMotion 一個復原步驟，再 `runMotionStudy`，完成時顯示最後一格）／`cancelMotionRun`／`setMotionFrame`／`setMotionPingPong`／`playMotion`（依驅動值等速，整段 4 秒）／`pauseMotion`；`MotionRun.bodies`（檢查單位 → 組合件零組件，給標紅用）；i18n `motion.closeFirst`／`pickMate`／`pickTurn`／`cancelled`／`timeLimit`／`crashed`。typecheck 通過。尚無單元測試。
  4. ✓ 面板與接線：`MotionPanel.tsx`（研究選單、名稱、驅動、繞軸三個點選鈕、起訖、設為起點／終點、執行／停止、報告、時間軸）；`App.tsx`；`actions.ts`（`motion-study`、Esc／Enter、`assemblyFree`）；`menu/layout.ts`（組合件頁籤「presentation」群組）；`manifest.json`（`motion-study` → `revolve`）；`AssemblyViewport.tsx`（點選、點選時不拖曳）。
  5. ✓ 接觸標紅：最後一格且 `stop.reason === 'contact'` 時，`setCollidedComponents` 用 `run.result.bodies`；其他格不紅。另加：零件內容變了（重新計算讀到不同內容）結果作廢（`motionPartsChanged`，`MotionRunView.parts`；重新計算會先清空檔案再逐一讀，全部讀完才判斷）。開著面板時復原是停用的（全 app 規則），所以「變更後作廢」以零件變更驗證。
  6. ✓ 說明：`help.motionStudy.*`（中英）、`help/context.ts`、`help/topics.ts`、`docs/help-links.json` 的 `_untied`（尚無手冊項目）。help／action-icons 測試通過，`docs:sync` 已跑。
  7. ✓ 測試：單元 `motion-study.test.ts` 5/5，突變 3 種全紅；e2e `tests/e2e/phase4-motion.js` 真實瀏覽器全綠、0 Console 錯誤，突變 2 種皆紅（研究內拖曳寫入放置、標紅不限最後一格）；`verify:ui` 會以 `__motion.run` 跑到它。
  8. ✓ 收尾（verify:ui 305/305）：ADR 0301 §10、藍圖 C15.19、`docs/project-state.md`、DEV_LOG 已寫。**待做**：全量 vitest、完整 `verify:ui`（期間不改原始碼），結果寫回本節；提交與推送要使用者明說。
- **最後更新**：2026-12-18，S4 已推送；全量 vitest 633 檔中 628 通過、5 略過（7206 項通過、0 失敗）；完整 `verify:ui` 305/305 通過、0 失敗、結束碼 0（日誌 `out/motion-s4/verify-ui.log`）。**未做**：S5（MCP）、UI 刪除研究、陣列／鏡射複本的碰撞、影片輸出；0.12.0 發行擱置（升版、標籤、Release 先問使用者）。**已清理**：舊 worktree `.claude/worktrees/clean-suite`、備份分支 `backup/motion-before-rebase`（已強制刪除，其 3 個提交是 S1–S2 推送前的舊版，內容已在 main）、進度頁伺服器（埠 5483）已停；`out/` 中 134 個未被任何已追蹤文件引用、且 2026-12-10 前的舊日誌與截圖已刪（清單 `out/cleanup-removed-list.txt`）。仍保留：`out/dwg-engine`（752 MB）、`out/agent`、`scratch/`、`apps/web/dist`、`packages/kernel/test/zz-hlr-spike.test.ts`（未入庫的舊 spike 測試，待使用者裁定）。

## 2026-12-17 — 運動研究 S3：逐格碰撞、餘隙與接觸（ADR 0301，已推送到 origin/main）

- **狀態**：S3 已推送到 origin/main（S3 提交 `228c8778`，其後是只改文件的 `208c9319`）。S1–S3 都在 main；S4（介面與標紅）、S5（MCP）未開始。**CI：** S3 那一輪 Windows、Ubuntu 通過，macOS 第一次未取得 runner（15 分鐘、0 步驟，註記「not acquired … capacity constraints」，PR #17 也發生過）；已重跑，重跑與文件提交那一輪的 macOS 在撰寫時都已取得 runner、仍在執行，**結果要再看**（`gh run list --branch main`）。
- **已做**：
  - `packages/assembly/src/motion.ts`：`MotionClearance` 注入、步前檢查（每對的位移上界不得超過間隙，否則減半）、依上一步速率決定下一步（0.5·間隙／速率，逐對計算）、接觸 ≤ 0.01 mm 二分到 1e-3、起點已接觸的對另列、最小餘隙只計有零組件在動的對、`progress` 回呼。`motionComponentsOf` 也在這裡（另一工作階段為 `lint:deps` 從 regen 搬來）。
  - `packages/regen/src/motionClearance.ts`：外框粗篩、`kernel.distance` 分枝界定（最近外框優先，直到外框間距 ≥ 已知最短）、`sweepAssemblyCollisions`。
  - `packages/kernel/src/kernel.ts`：`shapeBytes`／`shapeFromBytes`（BinTools，不切縫）、`located`（只改位置、共用幾何、拒絕鏡射）。
  - Web：`kernel.worker` 的 `motionParts`、`job.worker` 的 `motionSweep`、`AssemblyState.runMotionStudy`／`cancelMotionStudy`（ADR 0240 的 job，取消＝終止 job 的 Worker，限時 10 分鐘）、`motion.stopContact`／`running`／`stale` 中英訊息。
  - 測試：`packages/assembly/test/motion-clearance.test.ts`（11）、`tests/phase4/motion-collision.test.ts`（4）、`motion-clearance-kernel.test.ts`（4）、`motion-collision-heap.test.ts`（1）。
- **已驗**：typecheck、`lint:rules`／`deps`／`i18n` 通過；運動相關 137/137；突變 15/15 轉紅（`scratch/motion-s3/mutate.mjs`）；真實瀏覽器跑過一次 job（`scratch/motion-s3/browser-run.js`：接觸 15.0095，真值 15.01；進度 158 次；取消後重跑相同；0 Console 錯誤）。
- **待辦（依序）**：
  1. （已做，2026-12-17）CI：`d20d94dc` 那一輪（run 50016529367）重跑後三個平台都 success，macOS 17 個步驟真的跑完；先前 S3 提交那一輪的 macOS 未取得 runner 已由此輪補上。
  2. （已做，2026-12-17）在 `d20d94dc` 跑完整 `npm run verify:ui`：**304/304 通過**，0 失敗、0 項帶已知缺陷，結束碼 0；開跑前 9333／5393 空閒、工作樹乾淨，執行期間未改原始碼，跑完 HEAD 仍是 `d20d94dc`。涵蓋 ADR 0299、0300 與運動研究 S1–S3。日誌在 `out/verify-ui-run.log`（不入庫）。之後只要又改到 `apps`／`packages`／`scripts`，發行前要重跑。
  3. S4：研究對話框與碰撞零件標紅（只需兩個零組件 id，不算干涉體積，ADR 0301 §9.2 第 3 點）；要有 e2e、說明字典與 `docs/help-links.json`；`unchecked` 的陣列與鏡射複本要在介面上說清楚。S5：MCP。
  5. 0.12.0 發行仍擱置（2026-12-16 使用者裁定）：升版、標籤、Release 先問使用者。擱置的小項（卡片拖曳縮放 e2e、代理基準缺口、T 型接頭草圖欠定義）只在動到那一塊時才處理。
- **S4／S5 未開始**：介面與 e2e（S4）、MCP（S5）。

## 2026-12-17 — T 型接頭（A01-210-111）鎖耳與圓角（已合併進 main）

- **狀態**：`tests/fixtures/t-connector/doc.json` 與 `tests/phase3/t-connector-rebuild.test.ts` 已合併進 main（分支 `wip/t-connector-probe`，遠端分支未刪）。測試 4/4 通過；`typecheck`、`lint:rules` 通過。**CI 結果沒看**（推送後未查）。
- **做了什麼**：
  - 圓角 `fillet-0.2` 加在 B 外側＝x=12.51 台階的外角（半徑 3.1），邊名 `{r_body:side:s_body.l56|r_body:side:s_body.l67}`；實測圓角面到圓弧中心距離 0.2002～0.2013。
  - 鎖耳依 ISO 80369-7:2021 表 B.6（變體 A，與軸線成直角的鎖耳）重建：旋轉出鎖耳環（冠面 Ø7.78、距端面 Q=0.2、冠面寬 M=0.5、承載斜面 27.5°），再用兩個缺口除料切成分支軸（±y）上的兩個凸耳。
  - 刪掉原本的 `lug` 螺牙（節距 2.5、雙線）、Ø7.78 整圈圓盤與兩個矩形翼槽：ISO 的鎖耳不是螺旋牙，矩形翼槽的冠面弦長 4.8 也超過 X≤3.5。
- **實測值**（由核心網格量，不是從文件讀）：外徑 7.78（規範 7.73～7.83）、冠面弦長 Y 2.90（≥2.71）、Ø7.0 弦上 X 約 3.1（≤3.5）、Q 0.2（≤0.3）、M 0.5（≥0.3）、承載角 27.5°（25～30）、N 約 0.77（≤1.3）；牆外沒有殘留材料。三個突變（關缺口、關圓角、改斜面）都會讓測試轉紅。
- **哪些尺寸是我自己選的，不是來自使用者的圖**：冠面半寬 1.45（Y=2.90）、牆斜度 15°（依端視圖目測約 15°～17.5°）、Q=0.2、M=0.5、缺口外徑 4.3。圓角位置（B 外側）與「鎖耳依 ISO 構建」是使用者 2026-12-17 的決定。
- **未做／未驗**：
  - ~~沒有 STEP 來回比對~~（2026-12-17 已補，OCCT 讀回一致；其他 CAD 的顯示未驗）；沒有 fuzz（固定文件，不是參數化核心特徵）。
  - 缺口內徑 3.2 與本體圓柱同面，布林有效（`check` valid、1 個實體、0 自由邊），但沒有對這個共面做壓力測試。
  - 圓角只加在 B 外側。~~ISO 附錄 C 寫鎖耳外緣邊要有 0.15～0.20 mm 圓角~~：**2026-12-17 更正**，那是附錄 C 參考接頭（測試量規）的要求，不適用於產品，見 DEV_LOG 同日。
  - ~~`doc.json` 的草圖仍是欠定義（`constraints` 為空）。~~（2026-12-18 已補齊全部 6 張草圖拘束並達 `fully`／`dof === 0`，見本檔頂部。）
- **換電腦要注意**：
  - `isodoc/`（ISO_80369-7_2021_en.pdf、ISO_80369-20_2024_en.pdf）有授權限制，已加進 `.gitignore`，**不在版本庫**；要核對規範請自行複製到 `isodoc/`。
  - 舊電腦的 `out/agent/t-connector/`（原始 PDF、STEP、STL、`.3dbx`）與 `scratch/` 的探針、產生腳本不在版本庫；測試只用已提交的 `doc.json`。
  - 先 `npm ci`（實體資料夾，不能用 junction），再 `npm run setup:hooks`。
- **與上一條的關係**：0.12.0 發行仍擱置，升版、推標籤、建 Release 前要先問使用者；macOS CI 仍要在 HEAD 看到真的跑過一次。這次工作沒有動 `apps`／`packages`／`scripts`，所以 304/304 的 `verify:ui` 結果不受影響。

## 2026-12-16 — 參數面板貼右側（ADR 0300，PR #17 已合併進 main）

- **狀態**：已合併進 main（PR #17，使用者核可後以 merge commit 合併；遠端與本機分支 `ui/property-panel` 已刪）。合併後在新 main 重跑完整 `verify:ui`：**304/304 通過**，執行期間未改原始碼。內容與紅隊見 DEV_LOG 同日條目與 `docs/adr/0300-parameter-panel-right-dock.md`。
- **CI**：合併提交的 Repository integrity 只有 `integrity (macos-latest)` 被取消（15 分鐘、0 個步驟、註記「The job was not acquired by Runner of type hosted」＋macOS arm64 容量不足）；Windows、Ubuntu 成功。同樣的情況也發生在 `1db51457` 的排程那次，同一提交的 push 那次全綠。判斷為 runner 取得失敗，不是程式碼失敗；**發行前要在 HEAD 看到一次 macOS 真的跑過並成功**（可重跑該工作）。
- **交接原寫「查 `3b4275d2` 的 Repository integrity 為何失敗」查無證據**：Actions 沒有 `3b4275d2`、`df4844b6` 的執行紀錄，無從證實，也不能當作「既有」。
- **使用者 2026-12-16 的決定**：貼右側為預設、保留浮動、拿掉靠左；緊湊密度 24 px、中性淺色、說明只放提示與 F1；左緣固定、只移被面板蓋住的那一段；浮動視窗位置不記住（每次重新擺放）；圓角面清單為空時「套用」維持可按（舊行為）；設計稿 `docs/design/property-panel/` 不入庫。
- **未做（使用者 2026-12-16 裁定）**：卡片拖曳與縮放沒有 e2e 斷言，留到下次動這塊時再補；工作樹被刪的原因不查；代理基準「做不到的修改」缺口留著之後再說。**0.12.0 發行**：使用者後來要求繼續發，見下一節，升版、推標籤、建 Release 前仍要先問他。
- **提醒**：在 worktree 跑 `verify:ui` 要有實體 `npm ci`（WASM 不能走 junction）；本分支的工作樹曾被外部刪掉一次，不知是誰，已用分支還原。

## 2026-12-16 — v0.11.4 之後的狀態與擱置的發行（下一版 0.12.0）

- **發行**：最新發行是 v0.11.4。**使用者 2026-12-16 裁定先不發**（等另一個工作階段的設計稿處理完後，又在發現版號變了之後再次決定擱置）。**下一個版號是 0.12.0，不是 0.11.5**：v0.11.4 之後進安裝檔的有 ADR 0298（`b9e5343b`，自動工程圖替斜面補位置、45° 斜面標 C 值；只新增可選欄位）、一行英文說明（`b781fb52`），以及 ADR 0299（`3b4275d2`、`ee3855e4`，工程圖「未指定公差」表）。ADR 0299 把 `DRAWING_SCHEMA_VERSION` 由 50 升到 51，依 `docs/versioning.md` 格式版本升級要升第二碼，舊版程式無法開啟版本 51 的工程圖。要發時：
  1. 確認最新 HEAD 的 CI 全綠（含 macOS 真的跑過；見上一節的 runner 取得失敗）；
  2. （已做）合併後 HEAD 的完整 `npm run verify:ui` 304/304，含 ADR 0299 與 0300；只要之後又改到 `apps`／`packages`／`scripts`，就要重跑；
  3. 再依版本履歷的升版 SOP：`node scripts/version.mjs bump minor`、推送提交與標籤、跑 `windows-release-package`（預設的上一版基準已是 0.11.4）、驗 SHA-256、建 Release、補版本履歷。升版指令要求工作樹乾淨。
- **本日已做**：舊檔（格式 49）開啟後名稱關閉已在實機驗過，Shift 平面旋轉由使用者人工驗過 OK（見版本履歷）；`verify:ui` 現在會把「腳本執行中頁面被重載」判為作廢；代理基準可用 `--model` 指定模型並記錄實際模型（沒有跑任何真正的模型比較）。
- **仍未驗**：舊版 WebView2、真正的 NAS 共用資料夾。
- **已知缺口（未處理）**：代理基準「做不到的修改」題，什麼都沒做的 agent 也判通過（見 DEV_LOG 2026-12-16）。
- **殘留**：`out/` 底下是被忽略的本機產物；`out/dashboard` 與 `out/retest` 已刪除。

## 2026-12-15 深夜 — 代理基準：第一次 15/15，已加難（未實跑）

- 5 題 × 3 次全過（9.15 USD），見 DEV_LOG 同日條目。全過表示題目偏易，所以拿掉 V 型塊的槽深提示，並新增 `rebuild-plate`、`modify-plate`（共 7 題）；自測 20/20。
- **加難後的 7 題已實跑：21/21 通過**（約 15.9 USD），仍全過；見 DEV_LOG。題目還是偏易。
- **2026-12-16 再加難**：孔位檢查（`sameRounds`，已存 21 次重判全過）與新題 `part-shaft`（階梯軸，公式為真值；自測 25/25，實跑 3/3、2.11 USD）。**題目仍然沒有失敗**：這組工具對這類題目已經很穩，再用「更複雜的零件」堆題目不一定有用。
- **下一步（要做才做）**：通過率已飽和，能分出版本差距的是**效率**（工具呼叫數、秒數、成本的中位數），或工具真的做不好的任務（例如照 `sds-plus-bit` 這類自由曲面零件的圖重建）。

## 2026-12-15 深夜 — 斜面位置與導角 C 值（ADR 0298）

- 自動工程圖現在替斜面補位置，45° 等腳斜面標成「C1」；完整性檢查也會把只有角度的斜面判為缺。見 DEV_LOG 同日條目。
- **連帶**：
  - 等角視圖在「拉開視圖」時會移動（`autoDrawer.ts` `slideApart`）。
  - `drawing-angle-leader.test.ts` 的 45° 對照角改為斷言導角 C10。
- **代理基準**：`tests/agent-bench/README.md` 把這個缺口列為已知限制；修正後可以刪掉該條，並把 V 型塊題目中「槽深 15」的提示改為由圖面讀出。本次沒有動 `tests/agent-bench/`。
- **仍待辦**：
  - 沒有跑 `verify:ui`。
  - 未提交、未推送。

## 2026-12-15 深夜 — Shift 平面旋轉驗證補強（只改 `tests/e2e/manual-drawing-rotate.js` 第 8 步）

- 第 8 步現在獨立量方向（逆時針為正）與量值（≤ 0.2°），並以反向突變確認會轉紅。見 DEV_LOG 同日條目。
- **仍待辦**：桌面版 0.11.4 的實機重測（本機未安裝）；本次未跑 `npm run prepush`、未提交、未推送。

## 2026-12-15 晚 — v0.11.4 已發佈

- [v0.11.4](https://github.com/Chun-Chieh-Chang/3D-Builder/releases/tag/v0.11.4) 已公開並設為 Latest；檔案資訊與驗收見[版本履歷](docs/desktop-release-history.md)。內容：工程圖軌跡球旋轉（ADR 0296）、視圖名稱個別開關且預設關閉（ADR 0297，工程圖格式 50）。
- **驗證**：完整 `verify:ui` 303／304（`7e3e6be0`）；唯一的 console 錯誤單獨重跑通過，未在乾淨基準重現。`741933fe` 的 Repository integrity 與 `windows-release-package` 皆 success。
- **實機重測**：已安裝 0.11.4 並測過名稱預設關閉、單一視圖開關、軌跡球拖曳方向、Esc 放棄、再按採用、一步復原（詳見版本履歷）。**2026-12-16 補測**：舊檔（格式 49）開啟後名稱關閉，已在實機測過；Shift 平面旋轉由使用者在實機人工驗過，OK（詳見版本履歷）。0.11.4 已安裝在本機（上一則「本機未安裝」已過時）。**仍未驗**：舊版 WebView2、真正的 NAS 共用資料夾。
- **升級基準**：`windows-release-package.yml` 已改為 0.11.4。

## 2026-12-15 — v0.11.3 已發佈

- [v0.11.3](https://github.com/Chun-Chieh-Chang/3D-Builder/releases/tag/v0.11.3) 已公開並設為 Latest；檔案資訊與驗收見[版本履歷](docs/desktop-release-history.md)。內容：工程圖等角視圖旋轉按鈕（ADR 0296）。
- **驗證**：完整 `verify:ui` 303／303（`d99c4175`）；`7ddfc5f3` 的 Repository integrity 與 `windows-release-package` 皆 success。
- **尚未驗證**：安裝檔未在實機安裝重測。
- **升級基準**：`windows-release-package.yml` 已改為 0.11.3。

## 2026-12-14 晚 — v0.11.2 已發佈

- [v0.11.2](https://github.com/Chun-Chieh-Chang/3D-Builder/releases/tag/v0.11.2) 已公開並設為 Latest；檔案資訊與驗收見[版本履歷](docs/desktop-release-history.md)。
- **驗證**：完整 `verify:ui` 303／303（`38103cd4`）；`18f535d8` 三平台檢查與全量測試、安裝檔原地升級與 MCP 驗收通過。
- **尚未驗證**：安裝檔未在實機安裝重測。
- **升級基準**：`windows-release-package.yml` 已改為 0.11.2。

## 2026-12-14 下午 — 多工作階段彙總：MCP 草圖衛生閘門、Boss Seed 原始工具保存、`D10-200-131` 重構與特徵樹防抖動

- **近期 `main` 已入庫進度**：`v0.11.1` 桌面版發版與 CI 升級基準更新（`55af301b`、`b5b6ebd1`）、AI 控制工作區與連線說明（`280ebb27`）、內腔偵測排除外開口壁並去重（`0c7b1e42`）。另 `.claude/worktrees/pcd-panel`（分支 `drawing-pcd-panel`，`bcb75450`）保持乾淨，尚未併回 `main`。（**2026-12-14 晚更正**：`bcb75450` 已在 `main`；本機沒有該分支與 worktree。）
- **工作階段 A — 特徵樹側欄防抖動（本輪一併提交）**：
  - `apps/web/src/app.css`：`.left-panel` 加 `scrollbar-gutter: stable`；`.tree-row .name` 與 `.tree-parent-hint` 改單行截斷（`ellipsis`）；`.vis-toggle`、`.estimate-mark`、`.tree-branch-guide`、`.twisty`、`.tag`、`.note-mark` 設 `flex: none`，防止滑鼠移過吸收草圖插入相依徽章時造成列高跳動或側欄寬度縮減。
  - `tests/e2e/manual-feature-tree-0254.js`：新增第 9 步回歸檢查（260px 窄側欄下懸停吸收草圖，位移與高寬變化皆 `< 0.5 px`）。
- **工作階段 B — MCP 2D→3D 草圖衛生閘門與建模規範（本輪一併提交）**：
  - 起因：實機檢視 `D10-200-131` 初版草圖發現 AI 以外部三角函數硬算切點並塞入 `constraints: []`（42 DOF）＋大外框反切＋切傷筒身再補肉，偏離正常工程師參數化思維，而 MCP 雖有文字指引卻無硬性攔截。
  - `apps/mcp/src/sketchHygiene.ts`：新增 Layer-1 草圖衛生檢查（偵測 `unconstrained`、`under_defined`、`not_fully_defined`）。
  - `apps/mcp/src/verify2d.ts`、`apps/mcp/src/server.ts`：`part_verify_against_2d` 回報 `sketchHygiene`，且任一啟用草圖未達 `fully`／`dof === 0` 或零拘束時整體報告必判失敗。
  - `apps/mcp/src/session.ts`：`apply_commands` 若留有未過衛生檢查的草圖，回傳即附上 `sketchHygiene` 提醒。
  - `apps/mcp/src/reference.ts`：`TOPIC_GUIDES.rebuild` 補入工程師設計意圖規範（變數驅動、資料夾分組、一草圖一意圖＋鏡像／陣列、禁止外部手算切點配空拘束、禁止切壞再補肉）。
  - 測試：`apps/mcp/test/verify2d.test.ts` 與 `apps/mcp/test/instructions-2d-flow.test.ts` 新增正反對照與規範追溯測試（`verify2d`＋`verify2d-angles`＋`instructions-2d-flow` 共 31/31 通過）。
- **工作階段 C — 重建引擎 Boss Seed 原始工具保存（對稱 ADR 0257，本輪一併提交）**：
  - 起因：重構 `D10-200-131` 時以多 seed 鏡射兩顆相切於握翼的 `R0.70` 圓頂迴轉體，`captureDelta` 執行 `cut(after, before)` 在共面相切處靜默漏掉左側那顆，特徵仍回報 `ok`。
  - `packages/regen/src/engine.ts`：新增 `bossSeeds`、`Delta.bossTools`、`addedFromTools()`，於 `apply()` 的 `boss` 路徑保存原始工具並於 `repeat()` 逐一變換融合（統一由 `releasePatterns()` 釋放，0 洩漏）；重疊檢查仍基於 `addedFromTools()` 計算的實際新增量。
  - 回歸測試：`tests/phase3/mirror.test.ts` 新增多 seed 相切迴轉 boss 鏡射測試（驗證 `2 ×` 新增體積守恆、四端點實體探針全 `'in'`、`kernel.liveShapes` 0 洩漏）；`mirror`（16/16）、`pattern`（24/24）、`curve-pattern`（11/11）、`sds-plus-bit-patterns`（3/3）全數通過。
- **`D10-200-131`（Rev. C）實機驗證件重構與反向 2D 出圖驗收（本機 `out/D10-200-131/`，不入庫）**：
  - 3D 重構：全 10 張草圖皆達 `fully`／`0 DOF`、23 個全域變數驅動、4 個工程資料夾；消除舊版 `X = 19.5` 筒身分界線與補肉特徵、清除右端兩處螺紋尖翅、驗證四個握翼端頭與 ISO 80369-7 探針（體積 `401.125 mm³`、STEP 往返誤差 `2.25 × 10⁻⁶`）。
  - 反向獨立 2D 出圖驗收（透過 `DrawingSession.create`＋`export(..., { release: true })`）：A3 橫式 `5:1` 第三角法，含上視、左視、剖面 A-A、等角投影共 4 視圖、20 項標註；**16/16 品質規則一次全過**（`status: "release"`、`preliminary: false`、`overlaps: 0`、`clutter: 0`、`outside: 0`、`failed: []`）、**完整度 100%**（`coverage.complete: true`：`X 7/7`、`Y 1/1`、`Z 5/5`、`rounds 19/19`、`slants 3/3`、`callouts 3/3`），自動擷取 ISO 80369-7 6% 錐面（`Ø3.75 ~ Ø4.29 長 9`）與雙線外螺紋註記（`Ø7.78 2線 導程5 (P2.5) 右旋 長 2.48`）。產出 `D10-200-131_RevC.3dbd`／`D10-200-131_RevC_2D.{pdf,svg,dxf}` 與預覽圖並同步至本機實機確認目錄。
- **驗證狀態**：`npm run prepush`（`typecheck`、`lint:rules`、`lint:deps`、`lint:i18n`、`lint:repo`）全數通過；本輪未重跑 `manual-feature-tree-0254.js` 瀏覽器 e2e，CI 結果待推送後確認。
  - **同日補驗**：`manual-feature-tree-0254.js` 在本機 `80abbb24` 通過（`npm run verify:ui -- --only manual-feature-tree-0254`，1/1、29.7 s，含第 9 步防抖動回歸）；只跑這一支，不代表完整 `verify:ui`。`2437a580` 與 `80abbb24` 的 CI（`Repository integrity`）皆成功。

## 2026-12-13 晚 — `usd-brep` 獨立核心驗收（Phase 1＋Phase 2 完成並於本機 Windows 實測通過，ADR 0295）

- **交付內容**：
  - `packages/kernel/src/kernel.ts`：`Kernel.exportBrep(id)`（走 `seamless`＋`BRepTools.Write`）與單元測試 `packages/kernel/test/export-brep.test.ts`（2/2 通過）。
  - Phase 1 探針：`tests/acceptance/usd-brep-corpus.acceptance.ts`（17 件語料）＋`scripts/usd-brep-report.py`＋`scripts/verify-usd-brep.mjs`（`npm run verify:usd-brep`，支援 Windows W1 WSL2 橋接與 W2 純原生＋雙行程隔離）。
  - Phase 2 基準：`scripts/bench-usd-brep-capabilities.py`＋`scripts/bench-usd-brep.mjs`（`npm run bench:usd-brep`）。
  - CI：`.github/workflows/usd-brep-verification.yml`（手動＋每週排程，涵蓋 `windows-2022` 與 `ubuntu-latest`，固定 `usd-brep` commit `9701dd0cf4b8f4fe379290b3032e9407deb220df`、wheel `1.0.2`）。
  - 決策與計畫：[ADR 0295](docs/adr/0295-usd-brep-independent-verification.md)、[usd-brep-verification-plan.md](docs/usd-brep-verification-plan.md)（OpenUSD 輸出依使用者裁定暫緩）。
- **實機驗證結果（Windows W1 模式）**：
  - `npm run verify:usd-brep`：`pass=14, fail=0, inconclusive=3`（3 件皆為 `occt_to_usd` 封閉圓柱內孔接縫迴圈缺陷，歸 `inconclusive/translator`，絕不併入通過）；負對照開放殼攔截成功；自由曲面體積相對差最高 `3.11e-7`（內螺牙 `1.69e-8`、螺旋壓花 `9.43e-9`、導角 `0.00e+0`、圓角＋導角交會 `2.23e-10`）。
  - `npm run bench:usd-brep`：B-spline 內螺牙 100 次布林切除 SMLib `VmRSS` 成長 `+99.5 MiB`（`0.995 MiB/次` vs OCCT WASM `~8.324 MiB/次`）；ADR 0205 內螺牙 5 邊同時導角 SMLib 同樣 `SM_ERR 1001`。
- **雲端 CI 驗證通過**：`.github/workflows/usd-brep-verification.yml` 已於 run `#49107111028`（commit `55a8ff38`）雙平台通過（`verify-windows` 3m17s、`verify-linux` 2m45s，雙平台報告產物已上傳）；同期 `Repository integrity`（run `#49107111546`）亦通過。

## 2026-12-13 晚 — `part_verify_against_2d` 加夾角與量測位置（完成、已驗證、已提交 `1b8813c2`）

- **起因**：盲測的 35° 尖端核對修正前後都回 45°。`angle` 量的是單一斜線相對視圖水平或垂直的角度（θ 與 90−θ 擇近），不是兩斜面的夾角；35° 夾角每側 17.5°，永遠不會通過。工具又在整個視圖挑最接近的值、不說是哪個特徵，所以回報了同視圖 f70 鉤部 45° 導入面。
- **使用者決定**：加夾角並回報位置。
- **改動（工作樹）**：
  - `apps/mcp/src/verify2d.ts`：
    - 新類型 `includedAngle`：兩斜平面取 180° − 兩外法向量夾角（尖端量材料側、槽量空氣側），位置為兩線交點；圓錐**直接讀模型**（`coneCandidates`：軸在視圖平面上的錐面，全頂角 2×半角，位置為錐頂，同錐多面合一）。
    - 不用出圖的 slant 讀圓錐，是因為被後續特徵切過的錐面（R1-9035 針尖被 f42、f43 切過：沒有完整圓邊、繞軸不到半圈）不會產生 slant——第一版因此在實件上量不到正確的尖端，見下。
    - 每項結果多 `measuredOn: { features, at }`（距離只有 features）；`near: [x, y]`＋`within`（mm）只看該處，限直徑、半徑、角度、夾角，寬、高、距離給了就拒絕。`angle` 語意不變；夾角預設容差 0.1°。
  - `apps/mcp/src/server.ts`：工具說明與 schema（`includedAngle`、`near`、`within`、`measuredOn`）。
  - 新測試 `apps/mcp/test/verify2d-angles.test.ts`（6 項）：自建件先以體積對公式確認；圓桿 35° 錐尖加 45° 倒角（重現盲測：35 當 `angle` 回 45 並指出是倒角）、`near` 篩選、兩平面 35° 楔尖（145° 不過）、60° V 槽（槽底 (0, 3)，120° 不過）、**錐面被側切後仍量得到**、輸入拒絕。
- **驗證**：
  - MCP 全部 46 檔 228 項、typecheck、四項 lint 通過。
  - 七項突變（夾角不減 180、拿掉 near 篩選、不算交點、拿掉 measuredOn、法向量反向、不讀模型的圓錐；以及改讀模型前的「圓錐不乘 2」）都讓新測試轉紅。
  - **R1-9035 實件**（`out/angle-r19035-2.txt`，`includedAngle` 35，`near [0, −31.3] within 2`）：現檔圓錐尖在正視、側視都通過，34.98°，位置 (0, −31.79) 即錐頂；舊檔兩平面楔尖正視通過、**側視找不到**——兩個視圖分得出圓錐與楔形。第一版（以 slant 讀圓錐）在現檔針尖量不到，見 `out/angle-r19035.txt`。
- **未做**：
  - ~~讀圖指引（`reference.ts` 的 rebuild 主題、`docs/photo-to-cad.md`）可補：圖上夾角用 `includedAngle`，看 `measuredOn` 確認量到的特徵，並在兩個視圖各核一次。~~ 已補（同日稍後提交，含測試鎖住）。
  - ~~盲測報告的 1.323 與 .742 都回 17.78：疑為同類「挑最接近值」；當時參數沒存，未重現。現在有 `measuredOn` 可看出量到哪裡。~~ 使用者裁定併入盲測重跑時查（轉告文字已交付）。
- **2026-12-13 中午後續（使用者四項裁定）**：
  - **s20.mjs 重跑驗證通過**：從零重建全部特徵 ok、`bad: []`、體積 4044.8333 mm³ 與已驗檔逐位一致；新 MCP 夾角工具對重跑件量到錐尖 34.98°（`measuredOn` 正常回報）。備份 `R1-9035.before-s20-rerun.3dbx`。MCP dist 已重建。
  - **PDF 文字核對腳本交付**：`out/agent/rehearsal-r1-9035/pdf-numbers.mjs`（本機工具，不入庫）——抽出向量 PDF 全部數字、把堆疊公差（"+"/"- " 標記同行右側的數字）拼回標註、分類 dim／angle／count?，輸出含 `checked`／`feature`／`note` 空欄的 TSV 供逐項歸帳。R1-9035 圖抽得 108 個標註（46 尺寸、14 角度、48 計數）、5 組公差正確拼回；零件2.pdf 複驗 13 個標註正常。用法：`node pdf-numbers.mjs [drawing.pdf] [out.tsv]`。
  - **轉告文字擬好待貼**：`out/agent/rehearsal-r1-9035/handoff-msg-r19035.md`（盲測工作階段不在本工作階段可達範圍）——含針尖已改、includedAngle 用法、f42/f43 對照與 17.78 併查指示。
  - 儀表板 5481 保留至盲測收尾。
- **2026-12-13 下午裁定（v2 選擇題）**：①儀表板 5481 已自行停機，**先不重啟**（盲測恢復工作時再開，`node out/r1-9035-progress/server.mjs`）；②R1-8032 STEP **繼續擱置**（維持 12-11 裁定）；③盲測回報由**本線複核**（逐項查 `measuredOn` 引用與腳本輸出，以 `pdf-numbers.mjs` 交叉核對）；④發版時機：**等盲測結案與 R1-8032 正式版一起發**，本輪不發 v0.11.1。
- **2026-12-13 下午複核（Claude Code 額度不足，兩項由本線執行，如實標注「主線查證」非盲測產出）**：
  - **17.78 疑點結案（confirmed）**：用新工具重跑 1.323／.742 兩項 `distance` 核對，`measuredOn` 都指向 f70 鉤部兩側牆面（`s70e1`／`s70e5`，中心 x=±8.89，間距恰 17.78）——`distance` 取「視圖中最近的平行間距」與標稱值無關，盲測 report 第 4 節第 2 條的猜測成立。兩個尺寸的真特徵：`.742`=18.847（模型分模面頂點 x=±9.4234 逐位吻合，模型正確）；`1.323`=33.604（翼板弧切線極值，模型 33.630、差 0.026 在容差內）。兩者都是「極值寬度」，工具的 distance 是平行間距語意量不了——記為工具改進候選（極值模式）。
  - **f42/f43 判讀結案：不需改**。幾何事實（observed）：f41r 是 cone＋sphere（迴轉面正確）；f42/f43 是 surfaceofextrusion（直紋面）＋平面。對照圖紙 DETAIL K（第 2 頁針尖詳圖）：35° 指向錐面、R.008(+.002/-.004) 指尖端圓鼻，錐面本體即 f41r；f42/f43 團繞的是「出液口開口」（詳圖中央橢圓，非軸對稱），其邊界面本來就不是迴轉形狀；沿軸渲染圓形對稱無直邊切痕，與圖面一致。對應判讀為 candidate（目視比對渲染與詳圖）。
- **2026-12-13 傍晚：極值模式已交付（原「記為工具改進候選」結案）**：`distance` 候選池納入視圖看得到的邊與頂點的極值座標（`viewEdges`＋`visibleElements`），含極值端的對 `measuredOn.at` 給極值端位置。實件重跑：`.742`→18.8468 PASS、`1.323`→33.6368 PASS（容差內）——不再回 17.78。新回歸測試鎖住 V 槽板頂點跨距；兩項突變轉紅、一項（拿掉可見性過濾）存活已記錄跟進。途中抓到並修掉 mesh 污染：`viewEdges` 原會以自己的容差重改共享 shape 的三角化，把 `meshIntegrity` 閘門要抓的「面無三角化」蓋掉——改為共用 integrity 先算好的同一份 `MeshData`。詳見 DEV_LOG 傍晚節。
- **2026-12-13 傍晚：發版等待對象改為 R1-10134 正式版（使用者裁定變更，接手完成基準整備）**：
  - **裁定變更**：發版時機由原本的「等盲測結案與 R1-8032 正式版一起發」改為**「等盲測結案與 R1-10134 正式版一起發」**；R1-8032 STEP 維持擱置。受控 3D 來源為 `3D_R1-10134.STEP`（1.35 MB），連同原圖 `R1-10134-MC_08.pdf`／`R1-10134-MC_08_mdx.pdf` 一併置於 `out/agent/r110134-release/`（不入庫）。
  - **STEP 匯入與 MCP 驗證**：以 `@3db/io` `stepAsPart`＋`writePartFile` 封裝為 `out/agent/r110134-release/R1-10134.3dbx`（schema v97），經 MCP `part_open` 與 `part_summary` 實測通過：`status: ok`、`solid`、`221` 面、體積 `2483.0672 mm³`、表面積 `3822.8939 mm²`、外框 `28.969 × 43.942 × 25.4461 mm`、0 警告（重建 `1420 ms`）；並已渲染 `render-front.png`／`render-top.png`／`render-right.png`。
  - **原圖標註萃取**：`pdf-numbers.mjs` 跑 `R1-10134-MC_08_mdx.pdf` 輸出 `out/agent/r110134-release/R1-10134-numbers.tsv`：共 106 項標註（48 尺寸、12 半徑、9 角度、37 計數）、2 組公差、0 未歸位（4 頁：p1 13、p2 34、p3 37、p4 22）。
  - **自動工程圖基準與正式版精修（已完成，`status: release`）**：
    - 初版自動出圖（`R1-10134.baseline.3dbd`，`471.6 s`）為 2 頁 A3 橫式（第 2 頁 `1:2`），草稿狀態有 4 項未過規則（`P1_P2`、`V4`、`D5` 39 干擾、`C5`）。
    - **正式版精修完成（`out/agent/r110134-release/R1-10134.3dbd`）**：改採 **3 頁 A3 橫式**（第 1 頁 `5:1` 上視＋等角；第 2 頁 `2:1` 參考上視＋剖面 A-A＋詳圖 C/D/E/G；第 3 頁 `2:1` 剖面 B-B＋詳圖 F），補齊三頁完整標題欄（圖號 `R1-10134-MC`、Rev `08`、材質 `R1-8337, WHITE POLYCARBONATE`、通則公差 `ASME Y14.5-2009: .X±0.76, .XX±0.25, .XXX±0.13`），對照原圖套用 3 項精確對應公差（`dim2` `Ø7.798 ±0.051`、`dim18` `Ø16 ±0.25`、`dim47` `7.75 ±0.051`），並調整尺寸層級與引線至 **16/16 品質規則全過**（`status: "release"`、`preliminary: false`、`overlaps: 0`、`clutter: 0`、`failed: []`）。
    - **正式版輸出（`release: true`，無 PRELIMINARY 浮水印）**：`out/agent/r110134-release/R1-10134-release.pdf`（`481,348 B`，3 頁）、`R1-10134-release.svg`／`-2.svg`／`-3.svg` 與三頁預覽圖 `release-p1.png`～`release-p3.png`（全數目視複查完好）。
    - **保留說明**：原圖（英吋）其餘 6 項局部內特徵公差（如魯爾錐 `.168±.002`、`.276+.001/-.002`、`.257±.002`、`.016+.004/-.008`、`.295±.005`、`.92±.02`）未強行套用到非對應邊，維持「原圖受控 3D 主導＋標題欄 ASME Y14.5-2009 通則公差」原則。
  - **進度儀表板與斷點**：`out/r110134-progress/server.mjs`（`http://127.0.0.1:5482/`，`no-store`，每 3 分鐘自動更新）讀取 `out/agent/r110134-release/progress.json`；根目錄 AutoClaw 遺留的 `probe-cmd.mjs`／`probe-blob2.mjs` 已清理。
- **2026-12-13 下午 `pdf-numbers.mjs` 強化**：①修 `tol?` 幽靈殘留 bug（`o.claimed` 從未設定，已掛回的公差值又被重複輸出 8 筆；改用明確 `unplaced` 陣列）；②支援帶字母半徑（`R.008`／`R1.114`／`R.750`，R 保留在 value 欄、kind=radius），R.008 公差 stack 完整拼回（+.002/-.004）；③`pdf-tool.mjs` 文字輸出加頁碼欄（原來沒有頁碼導致本線一度誤判 35°/R.008 的頁碼）；④輸出加每頁統計。驗證：R1-9035 圖 113 標註（46 尺寸、5 半徑、14 角度、48 計數）、公差 6 組、10 個 +/- 標記全消費、`tol?` 殘留 0、unplaced 0；零件2.pdf 複驗 14 標註正常。
  - DEV_LOG 已補記（`1b8813c2` 之後的文件提交）。
- **更正上一節**：「rebuild 主題沒提放大、photo-to-cad.md 未寫讀圖規則」已在 `b7d8156e` 完成。

## 2026-12-13 — 識圖改善三項已推送（`fb6b940b`）；R1-9035 針尖改為旋轉除料

- **已推送（`fb6b940b`）**：
  1. **逐特徵體積**：`apply_commands` 回傳 `featureVolumes`，列出本批新增或修改的每個特徵，在它自己那一步增減的體積；狀態 ok 但體積沒變的標 `noEffect`。引擎只量被指定的特徵（`RebuildOptions.measure`）：R1-9035 量全部 27 個特徵時，重建由 17.7 s 變 36.3 s，所以只量本批改到的。
  2. **`render_view` 放大**：`center`（模型座標 mm）加 `width`（mm），畫出一塊正方形細部，對應原圖的詳圖。面先裁到視窗再上色，小視窗配大零件也不會超過上色的畫素上限。**限制**：放大只是裁畫面，擋在前面的東西照樣擋住（R1-9035 從側面放大針尖只看到翼片），要換方向看。
  3. **讀圖規則**寫進 `command_reference` 的 `rebuild` 主題，放在建模之前：先讀標題欄與附註；每個特徵的形狀至少看兩個視圖；Ø、中心線、端視圖為圓即為迴轉形狀，用旋轉（360°）建；細部看詳圖；尺寸鏈對總長；提案附特徵表；每道工序後渲染對照並看 `featureVolumes`。
  - 推送前：MCP 45 檔 221 項、typecheck、四項 lint、`crash-no-swallow` 通過。**CI 結果未確認。**
- **R1-9035 針尖（使用者指正）**：尖端應是繞刺針軸 360° 掃出的圓錐，盲測（以及 12-12 晚的修正）用兩個平面貫穿切，形狀錯誤。已把 `s41`/`f41` 換成 `s41r`/`f41r`「尖端 35° 錐（旋轉除料 360°）」（35° 夾角、R.008，註記「車削」），全部特徵 ok，體積 4046.37 → 4044.83 mm³，正面、斜側、沿軸渲染確認為圓錐。原檔備份 `R1-9035.before-tip-revolve.3dbx`；建模腳本 `s20.mjs` 同步改（舊版 `s20.before-tip-revolve.mjs`），**只過語法檢查，未整個重跑**。全在 `out/agent/rehearsal-r1-9035/`（不入庫）。
- **未做／待查**：
  - `rebuild` 主題還沒提到 `render_view` 放大及其限制；`docs/photo-to-cad.md` 還沒寫入讀圖規則（原定與 `rebuild` 一起改）。
  - f42「尖端曲斜面」、f43「背側開放面」沒有重新對照圖紙，不確定它們本身是否也該是迴轉形狀。
  - 盲測的 35° 角度核對修正前後都回 45°，原因仍未查。
  - 盲測工作階段不知道針尖已改。
  - 儀表板伺服器（`127.0.0.1:5481`）仍在背景執行，用完要停。
  - PDF 文字交叉核對工具：仍未經使用者決定。

## 2026-12-12 晚 — AI 代理的加工建議、指引截斷修正、R1-9035 盲測（進行中）

- **已推送（`e75f255d`）**：
  - 照片／工程圖建模時，代理要**主動建議**加工法、毛胚與工序表（附理由與替代方案），經使用者同意後照工序排特徵與資料夾。完整規則在 `part_new` 的回傳裡；轉交其他代理時要附上規則與已確認的工序表。只要外形時略過。
  - 程式沒有毛胚、夾具、刀具模型，不得宣稱已驗證可加工。
  - MCP 指引原本在 Claude Code 約 4096 字元處被截斷，工程圖與「2D 重建」規則讀不到。現在主指引 3692 字元；工程圖、2D 重建、組合件細則改由 `command_reference`（主題 `drawing`、`rebuild`、`assembly`）提供。測試鎖住長度與每個主題。
  - 推送前 MCP 43 檔 211 項通過；推送後的 CI 結果本輪未確認。
- **進行中：R1-9035 盲測**（工作階段「R1-9035 工程圖建模盲測」）：用新指引從 `R1-9035-MC_05_mdx.pdf` 從頭建模，產出在 `out/agent/rehearsal-r1-9035/`（不入庫）。
  - 代理照指引先提了射出成型與工序表；使用者選「功能完整版」。
  - **缺陷（使用者目視發現）**：刺針尖端是平的。22:14 存檔的模型尖端是平的（f41「尖端兩斜面」回報 ok）。盲測工作階段之後修正了 f41 的第二方向，22:25 的渲染尖端已是尖的。抑制 f41 只差 2.18 mm³ 是在 f42、f43 之後量的邊際值，可能與它們切同一區域重疊，**不能**證明 f41 沒切到。它正在逐一量每個除料在自己那一步移除的體積，並在 `report.md` 記錄。
  - **盲測查證（22:5x）**：目前存檔尖端是尖的（末端寬約 0.39 mm，對應 R.008）；22:17 以前 f41 第二方向設反，只切一側。f41 在自己那一步移除 17.36 mm³；15 個除料都有切到材料（不代表形狀與圖一致）。**待查**：它的 35° 角度核對在修正前後都回報 45°，分不出對錯——可能是核對的用法或 `part_verify_against_2d` 量角度的方式有問題，未查。
  - 已請它每步寫 `progress.json` 以便斷點接續；本輪結束時它尚未回報是否照做。
  - 進度儀表板：`out/r1-9035-progress/server.mjs`（`http://127.0.0.1:5481/`，每 3 分鐘更新）。用完要停掉伺服器。
- **待辦（使用者 2026-12-12 已同意三項都做；2026-12-13 已完成並推送，見上節）**：
  1. **識圖指引**：寫進 `rebuild` 細則與 `docs/photo-to-cad.md`。開工時先讀標題欄（單位、投影法、通則公差、註記）；細部放大看；向量 PDF 用抽出的文字核對數字；交出尺寸對照表（值、類型、所屬視圖與特徵、不確定處）；每個特徵至少在兩個視圖找到；每道工序後以原圖的視圖渲染對照。
  2. **`render_view` 加放大範圍**（中心點加寬度 mm），對應原圖的放大圖。
  3. **批次結果回報逐特徵體積變化**，除料或長料幾乎沒變化時警告。要改重建引擎，這個零件重建一次約 20 秒，先量額外耗時再決定是否預設開啟。
- **另一個想法（未經使用者決定）**：向量 PDF 的文字可直接抽出（R1-10226 有 254 項含數字、R1-9035 有 191 項、R1-16148 只有 28 項），可做成識圖的交叉核對工具。

## 2026-12-12 — v0.11.0 已發佈（先讀本節）

- [v0.11.0](https://github.com/Chun-Chieh-Chang/3D-Builder/releases/tag/v0.11.0) 已公開並設為 Latest，含 ADR 0281～0294；檔案資訊與驗收見[版本履歷](docs/desktop-release-history.md)。下節提到「v0.10.0 安裝版沒有」的功能，0.11.0 都有了。
- **尚未驗證**：安裝檔未在實機安裝重測；OBJ／GLB 未以外部程式開啟。
- **升級基準**：`windows-release-package.yml` 已改為 0.11.0（2026-12-12）。
- **待使用者**：R1-8032 另存 STEP，並確認 `rev 3.1` 是否對應圖面 Rev.08。

## 2026-12-12 — 自動出工程圖 ADR 0282～0293

**狀態**：全部已在 `origin/main`（程式最後一個提交 `1f64d09f`，該次 Repository integrity 成功）。網頁版已有；**v0.10.0 安裝版沒有**。

| ADR | 內容 |
| --- | --- |
| [0282](docs/adr/0282-drawing-feature-callouts.md) | 只能用文字表達的標註（螺紋、牙型等） |
| [0283](docs/adr/0283-auto-drawing-in-the-app.md) | App 的「自動產生工程圖」（含「檔案」選單入口） |
| [0284](docs/adr/0284-color-by-part.md) | 組合件「依零件配色」顯示開關 |
| [0285](docs/adr/0285-no-repeated-diameter.md) | 直徑不再用線性尺寸重複標 |
| [0286](docs/adr/0286-equal-slants-counted.md) | 相等斜面合成帶個數的角度 |
| [0287](docs/adr/0287-section-letter-beyond-the-end.md) | 剖面線字母放在線端外側 |
| [0288](docs/adr/0288-general-tolerance-option.md) | 通則公差選項；第二頁沿用標題欄 |
| [0289](docs/adr/0289-landscape-first-and-lay-flat.md) | 橫向優先、細長件橫擺 |
| [0290](docs/adr/0290-model-dimensions-first.md) | 先帶入設計者的尺寸；延伸線從特徵起始 |
| [0291](docs/adr/0291-overall-reference-and-layout-checks.md) | 總長以括號參考尺寸補上 |
| [0292](docs/adr/0292-choose-main-view.md) | 出圖前選主視圖與零件擺放（MCP `turn`） |
| [0293](docs/adr/0293-dimension-source.md) | 尺寸顯示來自哪個模型值 |

**與 SolidWorks 比照的現況**：主視圖由使用者選、尺寸看得出來源、圖面數值跟著模型。**沒有**的是在圖上改值回寫模型（使用者 2026-12-12 選擇不做）。

**驗證結果（2026-12-12，`1f64d09f`）**
- 完整 `verify:ui`：**303/303**。
- sds-plus-bit 零件測試 7/7。
- sds-plus-bit 出圖版面退步（ADR 0289 引入）已由 [ADR 0294](docs/adr/0294-failed-checks-before-clutter.md) 修正（使用者選定）：先比失敗檢查、再比干擾。黃金零件版面檢查全部通過；sds-plus-bit 第 1 頁 A3 1:1、干擾 13（指定直立＋橫向紙張可得 1:2、干擾 3，自動模式依「先求 1:1」不選）。
- 完整 `npm test`：排程最後一次在 `18f08085` 成功，之後的提交尚未涵蓋。
- 實件只量過零件2、零件3、diamond-pin、定位板與 sds-plus-bit。

- ADR 0294 之後的完整 `verify:ui`：**303/303**（2026-12-12）。

**其他待辦**：R1-8032 仍待使用者另存 STEP（見 12-11 裁定）；12-12 未改變其他待辦。

## 2026-12-11 — OBJ 與 GLB 輸出交付（ADR 0281，`c7ab2014`）

- **狀態**：已推送；[ADR 0281](docs/adr/0281-obj-and-glb-export.md)。零件、組合件與 MCP `export_file` 可輸出 OBJ、GLB，帶面顏色。該提交的 Repository integrity 三平台與網頁部署成功，所以**網頁版已有，v0.10.0 安裝版沒有**（下次發版才包含）。
- **使用者裁定**：兩種格式都帶顏色；範圍為零件＋組合件＋MCP。
- **尚未驗證**：
  - 沒有用 Blender、Windows 3D 檢視器等外部程式開啟匯出檔。
  - 沒有跑完整 `npm test` 與完整 `verify:ui`；推送的 CI 略過 `full-suite`，以排程結果為準（紅燈依 AGENTS §3.6）。
- **未做**：OBJ／GLB 匯入；MCP `assembly_export` 仍只有 STEP 與零件表。
- **已修（同日）**：`setAppearance` 原本接受缺少名稱的面參照，之後上色或匯出才失敗。命令層現在拒絕（取消顏色不受限，舊檔裡的壞資料仍可移除），上色時略過沒有名稱的舊資料。

## 2026-12-11 — 使用者對待辦的裁定

- **發版**：**v0.10.0 已發佈**（`bfa0f575`，見[版本履歷](docs/desktop-release-history.md)）；發版前完整 `verify:ui` 300/300（`ec4ca091`）。下次發版前把升級基準改為 0.10.0。本版安裝檔尚未在實機安裝重測。
- **舊版 WebView2、真正的 NAS**：標為未驗，照常發版。
- **暫緩或不修**：`steerLeaders` 加速暫緩；網路磁碟上層引用、Tauri `JSON error` 都先不修；`verify:ui` 偶發逾時再出現才查（沿用 12-10 的延後同意）。
- **R1-8032**：使用者提供的是「零件圖」資料夾中的 `R1-8032 rev 3.1.x_t`（Parasolid，SOLIDWORKS 2019，本程式讀不了）。**待使用者另存 STEP**，並確認 `rev 3.1` 是否對應圖面 Rev.08。
- **擱置項**：繼續擱置。

## 2026-12-09 — 換電腦接手（先讀本節）

**現況**
- 程式都在 `origin/main`；舊電腦主資料夾沒有未推送的程式修改，也沒有 stash。
- 最新版本 **v0.10.0**（2026-12-11，螺栓圓 PCD、拖曳改視角），見[版本履歷](docs/desktop-release-history.md)。
- 完整 `verify:ui` 最後一次為 **300/300**（`ec4ca091`，12-11，發版 0.10.0 前，約 75 分鐘）。更早 298/298（`d309839d`，12-10）、 298/298（`bdd21c90`，含 `drag` 修正，12-09）。前一次 297/297（`4bf4b435`，新電腦，12-09，Node 26.11.1，exit 0）。更早在舊電腦也是 297/297（`0b14a9c7` 加上 `1ff978d2` 的測試修改）。
- **新電腦的基準**：約 75 分鐘；CPU 平均 31%、最高 83%；可用記憶體最低約 3.9 GB（共 15.4 GB）；瀏覽器沒有中途斷線。逐項結果與負載在新電腦的 `out/verify-ui-4bf4b435.log`、`.load.csv`（不進版本庫）。
- **新電腦的 `npm test`**（`fa0db1ca`，12-09）：591 個測試檔全數跑完，586 通過、5 略過；6928 項中 6898 通過、30 略過、0 失敗；約 55 分鐘，CPU 平均 50%、可用記憶體最低約 1.4 GB。略過的 5 檔都是要用不在版本庫的實件（`SW_SAMPLE_DIR` 等）。結果與 JSON 報告在新電腦的 `out/npm-test-fa0db1ca.log`、`.json`（不進版本庫）。
- **這台的工具注意事項**：
  - 本機 Claude Code 有 RTK hook（`rtk hook claude`），會改寫部分 Bash 指令（例如 `ls`）。測試指令經 `rtk rewrite` 查證不會被改寫，但長測試仍應加 `--reporter=json --outputFile.json=<檔>`，以 JSON 的檔數核對，不只看 exit code。
  - 不要寫成 `a && b=… && ( 迴圈 ) &`：結尾的 `&` 會把整串（含變數設定）送進背景，日誌於是寫到 `.log`。本次第一輪 `npm test` 的輸出就因此遺失，結果作廢重跑。
  - Claude Code 的 PowerShell 工具在本工作階段兩度一啟動就回報「系統找不到指定的路徑」，原因未查；改用 Bash 工具即可。
- 這台已執行 `npm run setup:hooks`（pre-push 檢查）與 `npm run build -w @3db/mcp`；新建置的 MCP 以「建模 → 存檔 → 匯出 STEP → 重開」實測，體積與範例預期一致。

**新電腦準備**
1. Node 用 **26**（與 CI 相同；舊電腦為 26.13.0）。
2. `git clone`（已有就 `git pull`），再執行 `npm ci`、`npm run setup:hooks`。
3. 要用專案的 `3d-builder` MCP：`npm run build -w @3db/mcp`（`.mcp.json` 指向不入庫的 `apps/mcp/dist/server.mjs`）。
4. `npm run prepush` 通過再開工。

**下一步**
1. **觀察，不主動動工**：`verify:ui` 整輪偶發逾時。`drag` 已修（DEV_LOG 12-09，回歸測試 `dragAfterZoom`），完整 `verify:ui` 在 `bdd21c90` 為 298/298，只證明沒有退步。那兩次自然失敗未證明出自同一原因，**使用者 2026-12-10 同意延後追查**（AGENTS §3.6）；`drag` 若再逾時，先比對訊息中 `sent`、`after` 的深度比例是否等於鏡頭縮放比。`__asm.links`、`phase3-worker-crash` 根因仍未知，不算修好；再出現時記下 CPU、可用記憶體與新 Worker 的 `bootMs`，並與上方基準對照，不要先重開機。
2. **測試工具中途失去瀏覽器連線**的原因仍未查（本輪與新電腦基準都沒有出現）；滿載時「全過卻 exit 1」（`Chrome did not exit within 10000ms`）同樣未查。
3. **下次發版**：把升級基準改為 0.10.0（`.github/workflows/windows-release-package.yml`，SHA-256 見版本履歷），發版前跑完整 `verify:ui`。ADR 0279、0280 已隨 v0.10.0 發佈。`drag` 修正已隨 v0.9.5、隱藏螺紋虛線已隨 v0.9.6、網路磁碟支援（ADR 0278）已隨 v0.9.7 發佈。2026-12-10 已以安裝版實測：「僅顯示空腔」、磁碟根目錄、網路磁碟。仍未驗：舊版 WebView2（需另下載 1.0.2651 之前的固定版執行階段）、真正的 NAS 共用資料夾。
4. 其餘待辦在等使用者的資源或裁定，見 12-06「待辦釐清」。
5. 2026-12-10：工程圖「隱藏線可見」時看不到的螺紋畫虛線（ADR 0276 補充）已隨 v0.9.6 發佈；未以使用者原檔目視。
6. 2026-12-10：每則資料夾訊息讓 Tauri 在主控台印 `JSON error: invalid type: integer 3, expected struct Message`（Tauri 先把字串訊息當 JSON 解析），0.9.3 起就有，不影響功能，未修。
7. 2026-12-10：`633efa49` 的 CI 超時已修（測試每個情境都重新出圖，見 DEV_LOG 12-10），時間上限未改。出圖速度：自動紙張的重複排版已去掉（約省一半，DEV_LOG 12-10）。未做：`steerLeaders` 窮舉、`sds-plus-bit` 的投影耗時約 60 s。
8. 網路磁碟上，引用指向上層資料夾的組合件仍打不開（選擇視窗拒絕網路資料夾），見 ADR 0278「已知限制」。

**只在舊電腦、不進版本庫**（需要才手動拷貝）
- `out/r18032-redraw/`（R1-8032 重畫，Q5 會用到）、`out/review-v4/`（待審閱的 v4 稿）。
- `out/verify-ui-6e1462c3.log` 與 `.load.csv`：通過那一輪的結果與負載，只對舊電腦有比較意義。
- 未追蹤的 `probe.txt`、`tests/kit/debug-p2.kit.ts`、`tests/kit/standard-baseline.kit.ts`：11 月工程圖工作的暫時檔，不影響接手。
- `.claude/worktrees/` 的 `ui-baseline`（逾時診斷用，追蹤檔案無變更，探針在其 `out/diag/`）與 `p1-baseline`（舊路徑留下，內容未檢查）。都沒有刪除。

## 2026-12-08 — 空腔分布「僅顯示空腔」；3 項 e2e 的診斷結果（12-09 更新）

- 功能已交付（`159a76c8`）。開組合件逾時已找到根因並修正（測試輔助 `H.open`），詳見 [DEV_LOG.md](DEV_LOG.md) 同日兩條。
- **3 項診斷結果**：`phase3-step-import` 已修（通知 6 秒後自動消失，腳本讀得太晚）；`__asm.links`、`phase3-worker-crash` **未重現、根因未知，不算修好**。整輪 `verify:ui` 已有一次跑完的 297/297（含測試修改，12-09）；長批次中途失去瀏覽器連線的原因仍未查。
- **再出現時先不要重開機**：當場記錄 CPU、可用記憶體，以及新 Worker 停在哪個啟動階段（`bootMs` 為 null 表示啟動未完成）。已查到的見 DEV_LOG 12-09。
- `phase2-assembly.js` 其他幾處仍是「立刻讀 `folderRequest`」的寫法，若再有同類逾時先查這裡。
- 先前的 `manual-feature-editor` `drag` 逾時兩輪都沒有出現；12-09 已找到根因並修正，隨 v0.9.5 發佈（見下方「接手指引」）。

## 接手指引（2026-12-09 更新）

- **2026-12-08 狀態**：`main` 在 `4e2aa799` 時三平台 CI 與網頁部署全過（run `47946739195`）。**PR #16**（桌面版開檔免另選資料夾，ADR 0277）已合併（`2dfb1e12`）；合併時未執行的 macOS 檢查其後已通過（PR 檢查與 run `47945758588`）。另未驗：安裝版、網路磁碟、舊版 WebView2。**v0.9.3 已發佈，含 ADR 0277**（見[版本履歷](docs/desktop-release-history.md)）；其後已發佈 v0.9.4。
- **`drag` 逾時已修（12-09）**：伸長把手按下時沿用過期的畫面軸（鏡頭變動到 React 重繪之間的空檔），已改為按下時重算，並有回歸測試 `dragAfterZoom`；見 DEV_LOG 12-09。那兩次自然失敗的時序沒抓到，若同樣訊息再出現再查；這部分的延後已於 2026-12-10 取得使用者同意。另有兩項測試工具異常未查（滿載時全過卻 exit 1、長批次中途失去瀏覽器連線）。
- 2026-12-09：舊分支與其 worktree 已清除，只剩 `main`。

- **交接時的狀態**
- **2026-12-07 清理與收斂**：已完成分級清理（釋放約 6.89 GB；`out/` 4.59 GB → 36.7 MB；`target/`、`apps/web/dist`、`scratch/`、`.omo/`、`.workbuddy-ai/` 與 11 筆舊 stash 已清）、歷史紀錄封存（2026-11-30 及以前移入 [handoff-through-2026-11-30.md](docs/archive/handoff-through-2026-11-30.md) 與 [dev-log-through-2026-11-30.md](docs/archive/dev-log-through-2026-11-30.md)；根目錄 `將 3D 模型檔案自動轉為工程圖.txt` 移入 [auto-3d-to-drawing-notes.md](docs/archive/auto-3d-to-drawing-notes.md)），以及過期分支與外部 worktree 收斂（以 `git range-diff` 確認 `codex/drawing-annotations` 變更已全數包含於 `main` 的 `02dc7fbc`，所有 6 個過期本地分支與 2 個乾淨外部 worktree 已移除，本地僅留 `main`）。無產品程式碼變動；`npm run prepush` 全過。
- v0.9.6 已公開發佈（2026-12-10）。
- **Q2 組合件「就地編輯零件」階段一（`b75e3d9c`）與階段二（`7ee7b7ac`）都已實作並推送**，設計與差異見 [ADR 0274](docs/adr/0274-assembly-in-place-part-edit.md) §3、§10、§11：階段一保留組合件、只重讀被編輯的零件、列出失效配合；階段二改為真正的就地編輯（組合件留在畫面且鎖定、零件分層 undo、完成時只重建一次、未儲存先問、視角保留）。驗證：整包 `npm test` 6853 項通過、2 項登錄缺失已修（見下一節）、`prepush` 全過、`verify:ui` 295/295。**ADR 0274 現已全數完成**：階段一／二、§5 外部參考（鎖住／斷開，`ASSEMBLY_SCHEMA_VERSION` 7 → 8，`ec23795a`，見 §12）、§6 共用零件引用數提示（`90276b2c`，見 §13）都已實作並推送。
- **接手狀態更新（12-06 晚；12-08 起 `drag` 診斷除外，見上）**：沒有其他可自行動工的程式工作，剩餘待辦全在等使用者資源或裁定，見下方「待辦釐清」一節；3 項辨識 fuzz 已結案為不重現。
- **Q3 輪廓驗收 P4（JPEG + PDF + Web UI）已實作、已推送（`b8b1e6f2` + `7976573c`）並確認 CI 全綠**，設計見 [ADR 0275](docs/adr/0275-outline-acceptance-p4.md)。先前在 Node 22 環境複現失敗的 3 項辨識 fuzz（seed 18／78／88），**本輪於現行碼 + Node 26（與 CI 同大版）獨立複驗，全部通過、不重現**，屬環境（Node 版本）差異而非產品碼缺陷，詳見下一節。
- 本機儀表板（`out/q2-stage1-progress/`，不進版本庫）：每 60 秒落盤的 `updater.mjs` 已於 12-06 依使用者要求關閉；唯讀伺服器 `server.mjs`（8899）關閉時仍開著。兩者都不影響 repo，換機不需要。

**開工前**
1. `git pull`，讀 `AGENTS.md`（硬規則）、本檔、`DEV_LOG.md` 最上面幾節。
2. 平行或長時間的工作開自己的 worktree：`git worktree add .claude/worktrees/<名稱> -b <分支>`，在 worktree 內 `npm ci`。不在專案外另開資料夾。
3. `verify:ui` 用自己的埠：`VERIFY_UI_ORIGIN`、`VERIFY_UI_DEBUG_PORT`、`VERIFY_UI_SAMPLES_PORT`。開跑後不改原始碼。
4. 推送前 `npm run prepush`，推送後確認 CI。
5. 使用者規則：
   - 以繁體中文回覆。
   - 任務完成即提交推送，並確認推送無異常。
   - 介面用圖示＋文字，不用純圖示。
   - 失敗不得標為「既有」略過（AGENTS §3.6）。
   - 不放寬門檻（§3.3）。

## 2026-12-07 — 工程圖隱藏螺紋線（ADR 0276）

移除隱藏線時內部螺紋線已不再畫出（[ADR 0276](docs/adr/0276-hidden-threads.md)）；已隨 **v0.9.2** 發佈（v0.9.1 以前不含）。未以使用者原檔驗證。顯示隱藏線時看不到的螺紋改畫虛線已於 2026-12-10 完成並隨 v0.9.6 發佈（ADR 0276 補充）。

- v0.9.2：已公開並設為 `Latest`（`2026-12-07T23:32:28Z`）；`3D-Builder_0.9.2_x64-setup.exe` 53,025,623 B，SHA-256 `c70178f46d78fe6640e82005802dd85c08d7500d27fb9019ab0a5e888473fc4d`；[發佈 CI `47867737888`](https://github.com/Chun-Chieh-Chang/3D-Builder/actions/runs/47867737888)（`0.9.1 → 0.9.2` 原地升級、MCP 驗收 5/5、1,986 檔比對）通過。目前升級基準預設為 0.9.1，下次發佈前改為 0.9.2。
- **CI**：升版提交的 [Repository integrity `47867737770`](https://github.com/Chun-Chieh-Chang/3D-Builder/actions/runs/47867737770) 中 Windows、Ubuntu 通過；macOS 兩次因 GitHub 分配不到執行器而取消（0 步驟），使用者於 2026-12-08 同意先公開、macOS 稍後補跑。公開後補跑，三平台全部通過（含網頁部署）。

## 2026-12-07 — v0.9.0／v0.9.1 發佈與空腔分布修復

詳細紀錄在 [DEV_LOG.md](DEV_LOG.md) 的 12-07 各節；本節是依該紀錄補寫的摘要，未另行複驗。

- **v0.9.0**（`23666e4c`）：涵蓋 v0.8.0 以來 76 筆提交。發佈 CI `47749397677` 首次在升級驗證失敗（回報安裝版本仍是 0.8.0），未改程式重跑後通過；「runner 掃描造成短暫檔案鎖定」是研判，未查證。**再次出現時依 AGENTS §3.6 追根因，不得只重跑。**
- **空腔分布修復**（ADR 0267，`6efd3839`）：匯入體外表面洩漏、相切補面外凸、錨點飄移。`3D_R1-10134.STEP` 現回報 4 個空腔、合計 `846.543 mm³`；`tests/phase3/cavity-systems.test.ts` 10/10。下方 12-03 的舊數字（三系統）已被本項取代。
- **v0.9.1**（`246c9303`，含上述修復）：[GitHub Release](https://github.com/Chun-Chieh-Chang/3D-Builder/releases/tag/v0.9.1) 已設為 Latest；CI `47766449225`、發佈 CI `47766510114` success。下次發佈的升級基準預設值見 `windows-release-package.yml`。
- **同日清理與封存**：見「接手指引」第一段。
- **待辦沒有變**：仍以下節與待辦表為準。

## 2026-12-06 — 待辦釐清（換電腦接手用）；3 項 fuzz 結案（開工前先讀本節）

- **範圍**：只整理待辦與儀表板，**沒有改任何產品碼**。
- **結論：沒有可自行動工的程式工作。** Q2（ADR 0274 §3–§6）、Q3 P4（ADR 0275）、Q4 皆已推送且 CI 綠；工作樹乾淨。剩下的都在等使用者提供資源或裁定：
  1. **Q5 R1-8032 Rev.08 重畫**：需要同版受控 3D（本機沒有）。取得後一次出正式版，並把暫定 ISO 2768-m 換成原圖 ASME Y14.5 公差。
  2. **Q6 外部資源／實機**：MCP 矩陣（TRAE 重跑、Eigent、DeepSeek 需 `DEEPSEEK_API_KEY`、MiniMax／WorkBuddy 重測 12-02 新增的承面指引）、第二台實機或乾淨 VM、照片轉組合件、外部加工相容。
  3. **Q7 條件觸發**：`manual-feature-editor` 的 `drag` 偶發失敗，再出現時才依 DEV_LOG 12-03 條加診斷並與乾淨 worktree 對比。
  4. **擱置**：STEP 辨識 30/35、C4-2／C4-3、C5、ADR 0259 延後項；#9 兩份 v4 審閱稿待使用者審閱。
- **3 項辨識 fuzz（seed 18／78／88）結案為「不重現」**：現行碼 + Node 26.14.0 單檔重跑全過；CI 設定 `node-version: '26'`（`repository-integrity.yml`），`75bf45b7` 的 CI run 47658713110 success。**限制**：「先前失敗是 Node 22 造成」是推論，未用 Node 22 在 `7651f62e` 重跑證實；若在 Node 22 再現，依 AGENTS §3.6 處理。
- **已知的舊紀錄**：本機儀表板仍顯示 verify:ui「293/297、4 未通過」。那 4 支是測試腳本自身缺陷，已修，複驗 8/8 通過（`verify-ui-recheck.log`），但完整一輪未重跑，故主日誌沒更新；要變成 297/297 需重跑完整 `verify:ui`（約 70 分鐘）。
- **換電腦注意**：`out/q2-stage1-progress/`（儀表板、日誌、`milestones.json` 的第 13 節待辦）**不進版本庫**，換機要手動拷貝；沒拷貝也不影響接手，待辦以本節與 handoff 待辦表為準。儀表板 `server.mjs`（8899）與 `updater.mjs` 是本機行程，換機後不需要。

## 2026-12-06 — Q2 §6 共用零件的引用數提示交付（ADR 0274 §6，`90276b2c`）

- **範圍**：接手工作樹中未提交的 §6 半成品，核對 ADR 0274 §6／§7 後收尾：補上規格要求卻漏掉的**計數快取**、修正兩個規格落差、跑完整驗證、推送與紀錄。沒有改設計裁決。設計、驗收與限制見 [ADR 0274](docs/adr/0274-assembly-in-place-part-edit.md) §13。
- **實作**：`apps/web/src/state/sharedPartUsage.ts`——純函式 `countSharedPartReferences()`（以組合件自己的資料夾接上每個 `files[].path` 再正規化，所以 `../` 與直接寫法同一路徑；排除被編輯的組合件；每份組合件最多算一次）與瀏覽器入口 `sharedPartUsageInProject()`；`store.openComponentPart()` 改為 async，就地編輯前 `N > 0` 才 `notify('assembly.sharedPartUsage')`，整段計數包在 `try/catch`（**提示不阻擋編輯**）。**計數快取**以 `WeakMap<專案資料夾, Map<相對路徑, {modified,size,refs}>>` 為之：只有該檔 `lastModified`／`size` 變了才重讀、已刪除的檔自動丟棄。
- **驗證**：§6 聚焦 `tests/phase4/assembly-shared-part-usage.test.ts` **8/8**；整包 `npm test` 588 檔中 583 通過／5 略過、0 失敗（6908 項中 6878 通過／30 略過）；`prepush` 全過。
- **完整 verify:ui（如實）**：一輪 **297 支中 293 通過、4 未通過**（打在已定稿的產品碼上）。4 支**全是測試腳本自身的缺陷，與 §6 產品碼無關**：§5 新增的三條右鍵命令沒補進期望清單、找命令按鈕漏了快速按鈕列 `.quick-actions`（「重新計算」在那裡）、腳本結尾留下未儲存零件觸發 Chrome `beforeunload` 主控台錯誤；另一支為暫時性失敗。三支都修在腳本本身（**未放寬任何斷言**），修正後以同一輪商複驗這四支 **8/8 全過**。輸出：`out/q2-stage1-progress/verify-ui-full.log`、`verify-ui-recheck.log`。
- **交付**：`90276b2c`（12 檔 +405/−15）已推送 `origin/main`；pre-push hook 全過；CI run **47655660154 success**（5m24s，三平台 integrity + deploy-pages）。ADR 0274 新增第 13 節、修掉 §10.4 的矛盾。
- **另記**：§5 外部參考（`ec23795a`，Schema 7 → 8）在前一輪交付，CI run `47630353936` success（4m55s）；本輪一併確認。兩個 §6 的前置缺口（`__asm.links` 逾時、`__contextMenus.assembly` 期望清單）都是 §5 遺留在 e2e 的驗證債，本輪修掉。

## 2026-12-06 — 儀表板「看不到細分狀態」修復；§6 文件提交的 CI 確認

- **範圍**：只做兩件事——①修好本機進度儀表板看不到 verify:ui 逐項細分狀態的問題；②確認 Q2 §6 文件提交的 CI 全綠。**沒有改任何產品碼**（工作樹乾淨，HEAD `ddf3a4d6`）。
- **症狀與根因**：儀表板「階段與項目（全貌）」只顯示到每一項任務，看不到該一輪 297 支 verify:ui 腳本的逐項結果。`updater.mjs` 只在項目帶 `verify` 旗標時才把細分清單掛上去，而 `milestones.json` 內負責該輪的項目沒有這個旗標，`data.js` 於是不含 `children`，頁面端只在 `item.children` 存在時渲染 → 看不到細分。
- **修法**：`updater.mjs` 改為完全由 `milestones.json` 的 `verify: true` 旗標驅動，把該輪 verify:ui 的逐項清單（`children`／`childCounts`／`childTotal`／`running`）掛到該項目；並在該輪的 `s6-vui` 標上 `"verify": true`。清單來源仍是驗證工具自己的 `scripts/ui-jobs.mjs`（不會列出工具沒有的任務）；頁面端不動。
- **驗證（本輪實測，不採信先前紀錄）**：`node updater.mjs --once` 正常輸出 `98%  58 done / 0 active / 1 pending  verify:ui 293/297  HEAD ddf3a4d6`；`data.js`／`state.json` 內確實有 `"children"`（297 項）、`"childCounts"`（通過 293／已知缺陷 0／未通過 4）、`"childTotal": 297`；由 `http://127.0.0.1:8899/data.js` 實取回傳 `200` 且 `childTotal`／`children` 皆命中——瀏覽器打開即看得到逐支細分。`updater.mjs`（每 60 秒落盤）與唯讀伺服器 `server.mjs`（埠 8899）皆在執行。
- **交付**：僅文件與本機工具（`out/q2-stage1-progress/` 不進版本庫）；無產品碼變更。§6 文件提交 `ddf3a4d6` 已推送 `origin/main`，CI run **47656350165 success**（5m35s）。
- **待裁定（已複驗，結果：不重現）**：3 項既有辨識 fuzz（`recognize-multi-window-fuzz-1` seed 18 體積差 1.683e-6、`-2` seed 78 3.980e-6、`recognize-shared-blend-rebuild` seed 88「no part」）。
- **獨立複驗（本輪，結果）**：在現行 HEAD、以單一檔各跑一次（與 CI 分片同條件）重跑這 3 檔，**全部通過**（fuzz-1 52/52、fuzz-2 52/52、shared-blend 7/7；seed 18／78／88 皆重建、通過）。關鍵變量：本機 Node 已從先前複現失敗時的 v22 升到 **v26.14.0**（與 CI runner 同大版）；`packages/regen`／`packages/kernel` 自乾淨基線 `7651f62e` 以來對辨識路徑零改動。結論：這 3 項在現行碼 + Node 26（CI 環境）下不重現，與 CI 三平台全綠一致，屬環境（Node 版本）差異而非產品碼缺陷；未改任何門檻或測試，依 §3.6 記為「複驗不重現」。輸出 `out/q2-stage1-progress/reverify-fuzz-full.log`。

## 2026-12-06 — Q3 輪廓驗收 P4 交付（JPEG／向量 PDF 與 Web 上傳比對，`b8b1e6f2`）

- **已交付的程式**：MCP `part_outline_reference` 接受 PNG、JPEG 與向量 PDF；PDF 由 pdfjs 的向量路徑解析，不點陣化。Web 新增 `outline-check` 命令與 `OutlineCheckPanel`，可上傳參考、挑候選、以至少兩組像素／模型點校正、選視圖比對，並顯示 Hausdorff／Chamfer／未配對報告。
- **共用核心**：`packages/regen/src/outlineReferenceCore.ts` 持有抽出、校正、確認、sidecar 驗證與 PDF 路徑解析；`outlineCompare.ts` 持有比對。MCP 與 Web 只各自處理解碼、SHA-256 與檔案 I/O。主執行緒不能直接執行期匯入 `@3db/regen`，因此另開 `@3db/regen/outline` 純函式子路徑，`lint:deps` 規則未放寬。設計與取捨見 [ADR 0275](docs/adr/0275-outline-acceptance-p4.md)。
- **驗證**：MCP 聚焦 24/24；註冊與 i18n 回歸 80/80；`typecheck`、`prepush`、`build` 全過；`tests/e2e/outline-p4-ui.js` 1/1 PASS（100 × 50 mm 板件、PNG 校正後 Hausdorff < 0.5 mm）；整包 `npm test` 586 檔 578 通過／3 失敗，3 項皆為上述既有 fuzz（同種子同訊息），本輪零新失敗；**完整 `verify:ui` 296/296、0 未通過**；CI run 47603129665／47603972631／47613720299／47613751144 全數 success。
- **完整 verify:ui 抓到一項真回歸（已修，`dc844b34`）**：`tests/e2e/manual-feature-editor.js` 的 `assembly` 案例仍等組合件消失並按 `returnBack`（階段一契約）；階段二改就地編輯後出口是 `finishPartEdit`。上一輪 295/295 早於階段二，所以沒抓到。已改寫並補「等零件存檔完成」——就地編輯時組合件永不 dirty，共用的 `H.save` 會立刻返回而零件其實沒存。**教訓：改動互動契約後，要重跑依賴該契約的 e2e，不要只看上一輪綠燈。**
- **推送時踩到的坑（已修，`7976573c`）**：`npm install --package-lock-only --prefix` 是從 worktree 執行，卻把 `"3d-builder": "file:../../.."` 寫進真正的根 `package.json` 與 lock 的 `node_modules/3d-builder` 連結。後果是 `npm install` 直接崩在 `Cannot read properties of undefined (reading 'extraneous')`，且主資料夾 `typecheck` 找不到 `jpeg-js`／`pdfjs-dist`，pre-push 因此擋下第一次推送。修法：移除根層自我依賴與該連結、還原 lock、在主資料夾重跑 `npm install`，再驗 `typecheck` 通過。**教訓：要在哪個資料夾安裝就在那裡執行 npm，不要用 `--prefix` 指到別處做 workspace 安裝。**

**留在磁碟上的東西**
- `.claude/worktrees/vui-main`、`.claude/worktrees/knurl-preview-slow-b9a7d0`（含分支 `claude/knurl-preview-slow-b9a7d0`）、`.claude/worktrees/drawing-defects-1`（含分支 `fix/drawing-defects-1`）及 `.claude/worktrees/*-npmci.log` 皆已移除，主資料夾 `node_modules/@3db` 16 個連結完好。
- `.claude/worktrees/vui-logs/full-main-1.log`（先前中止日誌）與 `full-main-2.json`（12-04 完整複驗 `291/291` JSON 結果）。
- `out/verify-ui-progress/`：本機 SVG 即時進度儀表板（`index.html`、`updater.mjs`、`milestones.json`、`state.json`、`data.js`、`resume-checkpoint.jsonl`）。
- `out/q2-stage1-progress/`：本工作階段（Q2 階段一）的新儀表板，架構同上但多兩樣東西——①**verify:ui 那一輪被細分成 295 支逐項任務**（清單直接複用驗證工具自己的 `scripts/ui-jobs.mjs`，所以不會列出工具沒有的任務；每支顯示通過／已知缺陷／未通過／進行中與耗時，可篩選「全部／未完成／只看未通過」），②`resume-checkpoint.jsonl`（附加寫入、不覆寫，28 筆成果記錄；中斷後從它接續）。開啟方式：`node server.mjs` 後看 `http://127.0.0.1:8899/`（瀏覽器擴充套件封鎖 `file://`，且 `file://` 會快取 `data.js`）。**整個資料夾只在這台機器上**（`out/` 不進版本庫），交接時若換機需手動拷貝。

**待辦依優先序（2026-12-05 使用者選擇單裁決更新）**

| 序 | 工作 | 狀態 | 要先問使用者嗎 |
| --- | --- | --- | --- |
| 1 | 組合件「就地編輯零件」 | **完成（Q2）**：階段一、階段二、外部參考（§5，`ec23795a`）與共用零件引用數提示（§6，`90276b2c`）都已實作並推送，見 [ADR 0274](docs/adr/0274-assembly-in-place-part-edit.md) §3、§10～§13 | 不必 |
| 2 | 輪廓驗收 P4 完整版（JPEG + PDF + Web UI） | **Q3 已交付並推送（`b8b1e6f2` + `7976573c`）**：MCP 支援 JPEG／向量 PDF；Web 新增上傳比對面板與共用核心，見 [ADR 0275](docs/adr/0275-outline-acceptance-p4.md) | 不必（12-05 已核准） |
| 3 | R1-8032 Rev.08 重畫稿 | **暫緩（Q5）**：D1–D6 程式缺陷已修畢，等取得同版受控 3D 後再一次出正式版（本機無 `scratch/r1-8032-redraw/` 與 `out/r18032-redraw/`） | **要**（待提供受控 3D） |
| 4 | 外部資源／實機 4 項打包（MCP 矩陣／第二台實機／照片轉組合件／外部加工相容） | **統一標記「等待外部資源」（Q6）**：不佔日常排程，取得資料或實機後隨時執行 | **要**（需外部資料／機器） |
| 5 | 條件監控與長期擱置項（`drag` 逾時／STEP 難件 30→35／舊擱置項／#9 v4） | **維持現狀（Q7）**：`drag` 維持再現時才加診斷並對比，其餘繼續擱置 | 不必 |

## 2026-12-06 — Q2 階段二就地編輯收尾（`7ee7b7ac` 已推送）

- **接手範圍**：只做階段二收尾。原工作階段已寫好程式、ADR §11、6 項診斷測試與 e2e；本輪盤點 16 檔 +381/−147 的差異，確認三處與 §4 設計稿的偏差都已如實記在 ADR §11，沒有改設計意圖。
- **整包測試如實結果**：首輪 21:26 起跑 3119.52 秒，**578 檔／6853 項通過、2 檔失敗、5 檔／30 項略過**。兩項失敗都是新命令 `finish-part-edit` 沒同步登錄：①`tests/phase8/help.test.ts` 缺 `help.finishPartEdit.summary`；②`tests/phase8/action-icons.test.ts` 缺圖示映射。補上中英文說明、圖示映射、`help-links.json` 與人工驗證手冊後，兩檔 44/44 通過；未放寬門檻。
- **phase8 全套回歸**：136 檔中另有 4 項失敗。其中 `help-manual.test.ts` 是本次新登錄造成，已用 `SYNC_MANUAL_HELP=1` 同步手冊並重跑 2/2 通過。其餘 3 項——`recognize-multi-window-fuzz-1` seed 18（體積誤差 1.68e-6）、`recognize-multi-window-fuzz-2` seed 78（3.98e-6，門檻 1e-6）、`recognize-shared-blend-rebuild` seed 88（產生器「no part」）——已在**乾淨 worktree 的 `7651f62e`** 重跑，**3 失敗／108 通過，同種子同訊息**，證明早於本輪變更（AGENTS §3.6 要求的證據）。
- **使用者裁定（2026-12-06）**：上述 3 項依選擇「先推送、稍後再問」處理，**尚未取得延後同意**，不得記為通過或已結案；下一輪須先取得明確裁定（當輪修或書面同意延後），並把日期寫進本節。本輪不把它們混進階段二的交付宣稱。
- **交付**：`7ee7b7ac`（22 檔 +539/−149）已推送 `origin/main`，pre-push hook 全過；CI run **47593073760 success**（三平台 integrity + deploy-pages）。本機進度儀表板 `out/q2-stage1-progress/` 已加入第 6 節「階段二收尾」，逐步落盤。
- **下一輪**：ADR 0274 §5 外部參考（Schema 7 → 8）、§6 共用零件引用數提示、Q3 輪廓驗收 P4；以及上述 3 項失敗的裁定。

## 2026-12-05 — 壓花溫和提示（Q4）、草圖陣列編輯（Q1）、選單自訂與工程圖缺陷結案

| 批次 | 內容與驗收 | 備註 |
| --- | --- | --- |
| 長壓花溫和提示（ADR 0271 §8，Q4） | `knurlHint.ts` + `KnurlPanel` 依 `lead` 與交叉數於壓花長度下方顯示不擋操作的計算較久提示（支援文件變數；直紋或非法輸入安全略過）；不增設硬性公式或阻擋邏輯。`knurl-slow-hint.test.ts`（8/8）與 `knurl-blank.test.ts`（9/9）、`knurl-preview.js` E2E（4.9s）、`375/390/768px` 行動端實測（14 px／0 溢出／0 錯誤）與 `prepush` 全過。接手後補正：提示的接受窗口對齊核心的硬性規則（花紋數 `3..200` 整數、螺旋角 `≤ 45°`、V 形夾角 `10°..170°`、深度 `> 0`），模型會拒絕的組合不給提示，讓「不會阻擋建立」的宣稱成立；並補驗提示文字的代位符確實被填入 | 見 [ADR 0271 §8](docs/adr/0271-knurl-buried-blank.md) |
| 草圖連動陣列事後群組編輯（ADR 0273，Q1） | 零件 Schema v96 → v97，於 `SketchFeature.patterns` 儲存群組、種子與槽位擁有權（`skipped` 記錄已移出位置）；支援事後修改線性 1D/2D 與環狀參數（保留存活槽位 ID）、單筆移出、整組解除連動、一鍵刪副本與手動刪除自動修剪。4 檔 110 項單元／Fuzz 測試、`verify:ui` 3/3、`375/390/768px` 行動視口實測（44 px／14 px／0 溢出）與 `prepush` 全過（`890a28c0`） | Run `47477883356` 三平台與 `deploy-pages` 通過；見 [ADR 0273](docs/adr/0273-sketch-pattern-group-editing.md) |
| 選單自訂（ADR 0270 §6） | `localStorage['3db.menuPrefs']` 分文件獨立儲存；頂列快速按鈕釘選／排序（上限 8）、分頁自訂排序（`檔案` 固定首位）與單類／全部還原預設；入口設於「檔案」頁尾與 `Ctrl+K` 頁尾（維持 1280 px 頂列 8 頁籤不進「更多」）。單元 3 檔 42 項、`manual-menu-layout` 5/5、`375/390/768px` 行動端審查（44 px／14 px／0 溢出）與 `prepush` 全過（`9fbd9959`） | Run `47475238662` 三平台與 `deploy-pages` 通過；見 [ADR 0270 §6](docs/adr/0270-menu-layout-and-command-search.md) |
| 第 1 批（D1–D3）＋CI 補強 | 重疊檢查改用真實 `textWidthMm` 並納入無 `owner` 視圖線與連動引線棚線（D1）、跨頁父子視圖渲染／級聯刪除（D2）、MCP `drawing_apply` 跨頁命令（D3）；補修正 `Ra 1.6` 放大壓線之 `surfaceFinishBox` 寬度與 `tidy()` 自動避讓（`ffac602f` → `c931c291`） | Run `47469080407` 三平台與 `deploy-pages` 通過 |
| 第 2 批（D4） | 剖面／局部放大圖中正視投影圓與圓弧之直徑／半徑標註（`fitCircle` + `ProjectionRef` 整線放行 + `roundReferenceAt` + MCP `inspect`）（`0c8bfbdd`） | Run `47469831171` 三平台與 `deploy-pages` 通過 |
| 第 3 批（D5–D6） | 疊字公差以 `Math.max(1.8, height * 0.52)` 保底 `1.8 mm` 並對齊 P6 閘門與 DXF `DIMTFAC`（方案 A）；圖紙樣式與單筆／批次尺寸新增「保留尾端零」選項 `trailingZeros`（Schema v47 → v48、DXF `DIMZIN`、MCP `drawing_tolerance` 與 Web UI）（`9eb7685b`） | Run `47470461932` 三平台與 `deploy-pages` 通過 |

## 2026-12-04 — 各工作階段總結

| 工作階段 | 結果 | 未完 |
| --- | --- | --- |
| 選單改版（ADR 0270） | `2769bb6f` 已推送，CI 三平台通過；worktree 與 `feat/ribbon` 已刪 | 釘選／排序／還原預設（ADR 0270 §6）；`drag` 未解釋失敗已延後（見介面列） |
| 壓花預覽（ADR 0271） | `e3bd9f33`（埋在本體內的胚料先拒絕、預覽只算一次）、`829b0f0d`（預設菱形 8 條）、`d219ff3e`（菱形上限 10 條）皆已推送，CI 通過 | 長壓花的長度限制：使用者 12-04 要求停下，見下方「待接續」表的壓花列 |
| 沿投影曲線掃出（ADR 0269） | `f7471b20` 已推送 | 已知限制見待接續表 |
| 合併標註計入覆蓋（ADR 0272）、R1-8032 重畫稿 | `13457279`、`940f7380` 已推送；重畫稿為草稿 | 見下兩節 |
| `verify:ui` 3 項逾時複驗 | 乾淨 worktree（`940f7380`）完整一輪 `291/291` 全過（3 項與 `drag` 均通過）；`vui-main` 與 `knurl-preview-slow-b9a7d0` 已清理 | 見下方「待查」（12-03 當次根因未捕獲） |

## 2026-12-04 — R1-8032 Rev.08 依使用者十項裁決重畫（草稿，使用者裁定先停）

- **狀態**：3 頁 A3 `PRELIMINARY` 草稿，**不可發行**。只做手動出圖，沒有改產品程式碼，模型未改。
- **產物**（本機，不在 git，換機需手動拷貝）：`out/r18032-redraw/R1-8032-MC_08_PRELIMINARY_WIP.pdf`、`對照表.md`、`redraw.3dbd`。
- **重出圖**：`bash scratch/r1-8032-redraw/run.sh`（約 3～4 分鐘）；對照表 `python -I scratch/r1-8032-redraw/table.py`。依據 `out/agent/R1-8032-review/R1-8032_Rev08_工程圖審查與出圖規範.md` §3.4。
- **使用者裁決**：mm 為主；未標幾何 ±0.12；魯爾依 ISO 594/1、/2；螺紋與估讀值加括號標「待確認」（以 ISO 594/2 量規判定）；底部四槽照有槽模型畫並註明選配；視圖字母比照原圖；射出成型註記標「依模具廠提案，需核准」；第 3 頁為使用者同意新增。
- **對照表（58 項）**：正確 40、文字覆寫例外 2（總長 20.777、深 0.635）、待核對 4、僅文字註記 11、缺 1。「正確」為腳本比對數值、公差與參照位置，不是逐項目視對照原圖。
- **下一步（依序）**：
  1. 第 3 頁 `11×R0.127` 壓到 11.760 尺寸線（自動檢查回報重疊 0，目視可見）。
  2. 待核對 4 項：Ø6.769 參照面、11× 的數量、R2.946 與 R6.604 引線落點。
  3. 補裙肩圓角（缺的 1 項）。
  4. 版面品質：超出可繪區 5 mm、交叉 2 處、Ø6.769 上下偏差字高 1.56 mm、參考視圖跨頁重複；剖面 A／B／E 的位置與方向、詳圖 G 內的槽尚未確認清楚。
  5. 需對原圖或使用者確認：「−1°/SIDE」寫法、模型內錐角 0.928° 與原圖 1°、`Ø(8.001)` 應寫 `(Ø8.001)`。
- **發現的程式缺陷（12-05 第 1–3 批共 6 項已全數修正）**：
  - 已修正（第 1 批 D1–D3）：重疊檢查漏掉看得到的壓線、父視圖在另一頁的子視圖靜默空白、MCP 工作階段無法跨頁搬移視圖（並補修正 `Ra 1.6` 放大壓線之 `surfaceFinishBox` 寬度與 `tidy()` 避讓）。
  - 已修正（第 2 批 D4）：剖面中正視投影圓／圓弧之直徑與半徑標註（`fitCircle` + `ProjectionRef` 整線放行 + `roundReferenceAt` + MCP `inspect`）。
  - 已修正（第 3 批 D5–D6）：公差疊字以 `Math.max(1.8, height * 0.52)` 保底 1.8 mm 並調整 P6 閘門及 DXF `DIMTFAC`（方案 A）；新增圖紙與單筆／批次尺寸「保留尾端零」選項 `trailingZeros`（工程圖 Schema v47 → v48、DXF `DIMZIN`、MCP `drawing_tolerance` 與 Web UI）。

## 2026-12-03 — 合併標註 `count` 計入覆蓋檢查（ADR 0272）

- 工程圖格式 v46 → v47。導角、角度、側視直徑可填個數；上一節限制 4 的「合併會算漏標」在改用 `count`（不是文字前綴）時解除。
- 已採用的 `fix` 稿未改；要用合併寫法需另行重出（使用者未要求）。
- 限制見 [ADR 0272](docs/adr/0272-counted-callouts.md) §4。

### 待查：`verify:ui` 整輪 3 項逾時（使用者 2026-12-04 同意延後）

- **現象**：`13457279` 上整輪 288/291。`phase3-step-import.js`、`phase4-mates.js`（等零件檔與結合條件）、`phase3-worker-crash.js`（等新 worker 重建）逾時。
- **已查**：只重跑這 3 支 3/3 通過；整輪期間 `apps`、`packages`、`tests`、`scripts` 無檔案被修改；同 3 項在 12-03 舊基準的整輪通過。同一基準 `npm test` 6810 項通過、30 略過，push CI 通過。
- **未查**：原因不明。沒有再跑整輪，也沒有在不含本變更的 `d219ff3e` 上比對，**不得**記為既有失敗（AGENTS §3.6）。
- **下一步**：再跑完整 `npm run verify:ui`；再失敗就在 `d219ff3e` 的乾淨 worktree 比對（排除 ADR 0272）。**另需在 `829b0f0d` 比對**（12-04 補充）：`d219ff3e` 已含選單改版 `2769bb6f`，而 `phase3-step-import`、`phase4-mates` 都從「檔案」選單開始，正是改版換掉的入口；只在 `d219ff3e` 比對排除不了選單。
- **12-04 複驗中止**：在乾淨 worktree `.claude/worktrees/vui-main`（`940f7380`，已 `npm ci`）以埠 5482／9373／5433 跑完整一輪，跑完 11/291 項（全過、尚未到這 3 支）時使用者要求停止；沒有結論。worktree 保留可直接接續；中止前的日誌 `.claude/worktrees/vui-logs/full-main-1.log`。
- **12-04 完整複驗結果**：同於乾淨 worktree `.claude/worktrees/vui-main`（`940f7380`）以埠 5482／9373／5433 重跑完整一輪，**`291/291 PASS`**（0 失敗、0 已知缺陷、7 次 browser recycle、總耗時 `4352s`、平均 `10.5s`、`exit 0`）。3 項待查逾時全數通過：`phase3-step-import.js`（`6.5s`）、`phase3-worker-crash.js`（`21s`）、`phase4-mates.js`（`8.9s`），`manual-feature-editor.js`（6/6，含 `drag`）亦通過（`30.7s`）。因未再現故免執行 `829b0f0d`／`d219ff3e` 比對，12-03 `13457279` 當次根因仍未捕獲，不標為既有缺陷（AGENTS §3.6）；已安全清理 `vui-main`，完整結果留存於 `.claude/worktrees/vui-logs/full-main-2.json`。
- **紀錄**：本機 `out/counted-callouts/verify-ui-2.log`（整輪）、`verify-ui-3.log`（單獨）。12-04 在主資料夾已找不到這兩個檔。
- **另注**：`13457279` 於 12-04 08:50 推送，早於上述複驗完成，且不是由執行複驗的工作階段推送。

## 2026-12-03 — #9 採用 11-27 版的 `fix` 稿（附限制）

- **決定**：使用者採用 `fix` 版：`out/review-v4/<零件>/<零件>-A3-review-20261127-v4-fix.{pdf,dxf,svg,3dbd}`（`out/` 不在 git，換機需手動拷貝）。`fix-merged` 與未修正版保留未刪。
- **與 12-02 紀錄的差別**：本節的稿**不是** 11-29 驗收版／12-02 交付版。這台電腦沒有 `out/review-v4/` 與原出圖腳本，`3DB實機確認` 也沒有留檔，因此以這台的 11-27 `.3dbd` 與目前引擎重出。這台的 R1-16148 是 11-27 原版（`R1-16148-rev-ribs.3dbx`，80 面、斜面 16/16），即 11-29 紀錄中寫「未保留」的那一版。
- **`fix` 改了什麼**：兩份第 2 頁補日期（同第 1 頁）；R1-16148 的 `4×R0.508` 原標在切不到該面的剖面 B-B 上，改標在第 1 頁新增的「端視」，等角投影下移。
- **檢查**：R1-9035 斜面 13/13、圓角 16/16；R1-16148 斜面 16/16、圓角 27/27；重疊 0、圖紙外 0。
- **限制**：
  1. 品質判定仍是 `draft`，不可標為 `release`：兩份的雜亂項目（D5）未過；R1-16148 的雜亂由 6 增為 7（多 `4×R0.508`）。
  2. R1-16148 的魯爾肋沒有 1° 拔模（11-29 版才有）。
  3. R1-9035 的尺寸值這次沒有對照原圖。
  4. 同值標註（如 `Ø2.8`、`Ø15.748`）指向不同的面。以 `2×`／`3×` 文字前綴合併時，覆蓋檢查會算漏標，所以 `fix` 版未合併。
- **本機環境**：`node_modules/@3db/` 原本是空的，已建回各 workspace 的目錄連結。損壞的 `refs/stash` 與其紀錄移到 `.git/stash-broken-backup/`（11 筆暫存的物件已不存在）。
- **腳本**（本機 `scratch/r1-review/`）：`review-v4.test.ts`（重出）、`fix.test.ts`（修正；`R1_MERGE=1` 產合併版）。


## 2026-12-02 — 跨工作階段待辦總表（取代 11-22 總表）、#9 審閱稿交付與 MCP 矩陣重測

### 本輪結果

- **#9 兩份 v4 審閱稿已交付使用者審閱**：以 HEAD 引擎重開 `out/R1-9035/`、`out/R1-16148/` 的 v4 `.3dbd` 後重新輸出 PDF／DXF／SVG 與頁面 PNG（`out/review-v4/`，腳本 `scratch/r1-review/review-v4.test.ts`，在 Windows 實機執行以使用微軟正黑體）。檢查：R1-9035 斜面 13/13、圓角 16/16；R1-16148 斜面 7/7、圓角 24/24；兩份皆 `release`、重疊 0、圖紙外 0、失敗 0。兩份共 4 頁 PNG 與 11-29 版 SHA-256 逐位相同（11-29 後的繪圖相關改動只有 `projectDrawingView` 新增預設關閉的 `outline` 參數）。等使用者審閱意見。原定存到 `3DB實機確認` 的資料夾存取被拒，檔案留在 `out/review-v4/`。
- **MCP 矩陣重測**（詳 [組合件 MCP 計畫 §8](docs/design/ai-cad-control/assembly-mcp-plan.md)）：Claude Code `2.1.328` **通過**（干涉 `205.11982 mm³`，與 Agnes 同值）；TRAE 跑完七步但**自建零件覆蓋夾具，不列為通過**；Eigent 更新到 `1.0.9` 後**仍受阻**（Connector Gateway 不暴露本機 MCP）。

### 待接續（2026-12-02）

| 工作 | 目前狀態與下一步 |
| --- | --- |
| **輪廓驗收 P3／P4** | P0–P2 已交付（`ad497df8`）。P3 **已結案**（12-02，`af26fb64`，已推送；使用者同日裁定結案）：重建流程首次成文，寫進 MCP `INSTRUCTIONS`，並有 7 項測試把宣稱綁到程式；結案時**尚未經真實 AI 客戶端重測**，這一項保留為下一輪客戶端矩陣的檢查點，不再算 P3 待辦。P4 支援 JPEG／PDF 與 Web UI：**待使用者決定才開始**。 |
| **壓花長度限制（ADR 0271 §8）** | **12-05 已依 Q4 裁定結案**：菱形上限 10 條（`d219ff3e`）維持不變，不再重推強制限制公式；已於 `KnurlPanel`（`apps/web/src/knurlHint.ts`）實作不擋操作的長壓花計算較久溫和提示，超出仍由頁面停滯偵測與 Worker 高水位重啟承擔。舊 worktree `.claude/worktrees/knurl-preview-slow-b9a7d0` 已清理。 |
| **沿投影曲線掃出（ADR 0269）** | 12-03 完成。同時修正草圖路徑自疊下限缺 cos θ（傾斜超過約 45° 誤拒），見 DEV_LOG 12-03。已知限制：整圈圓柱前後兩條線不能只選一條、封閉曲線不能當路徑。 |
| **STL 網格量測（ADR 0268）** | 12-03 完成：零件與組合件中可在參考網格上量點距、孔心與直徑、平面法向與夾角；完整 `verify:ui` 285/285。限制見 ADR 0268 §4（曲面網格逐小面量測、外框轉角圓弧不認成圓）。 |
| **版本規則** | 12-03 完成：見 [版本規則](docs/versioning.md)。下次發行用 `node scripts/version.mjs bump <patch|minor|major>`，再照版本履歷的 SOP 建置。`verify:ui` 開跑前檢查埠是否已被佔用（同日修正，見 DEV_LOG）。 |
| **#9 R1-9035／R1-16148 v4** | 12-03 使用者採用 11-27 版的 `fix` 稿，限制見最上方 12-03 節（仍為 `draft`、非 11-29 版）。 |
| **多客戶端 MCP 矩陣** | 通過：Codex、OpenCode、Kiro、SDK 對照組、Agnes、Claude Code。待補：TRAE 以工作區為專案重跑；Eigent 待其 Connector Gateway 支援本機 MCP；DeepSeek 缺 `DEEPSEEK_API_KEY`；MiniMax／WorkBuddy 姿態錯誤源於提示未指定肩面：12-02 已在 `assembly_apply_commands`／`assembly_query_elements` 說明補上承面、`align` 與「面法向朝材料外」指引，待下一輪客戶端重測驗證效果。 |
| **MCP 安裝後驗收** | CI 已通過；第二台實機與非 Windows 平台仍缺（使用者暫無機器）。 |
| **照片到原生組合件** | 需多角度實物照片、至少一項實測尺寸、遮蔽處配合確認。 |
| **工程圖** | **待辦**：R1-8032 正式發行——暫定 ISO 2768-m 逐項換成原圖（英吋、ASME Y14.5-2009）公差；總長 `dim66` 的大口端參照偏離原圖端面，需同版受控 3D 核對大口端幾何、F 尺寸鏈與 A–D 檢查點（**需使用者提供受控 3D**，見 11-23 節）。**已知缺口（非待辦）**：CNS 3／B1001 原文全表核對，11-22 裁決 5B 以教材數值結案。**12-03 核對已完成、自本列移除**：R1-8032 自動排版退到 1:100（`763f8d78`，升紙 A2→A1→A0）；R1-8032 尺寸線互交（`023a9b3f`，11-23 審閱稿 D5 10→0）；持久交點／虛交點參照、尺寸線對齊吸附、直邊倒角隨模型重算（皆 `763f8d78`，Schema 43）；版次變更三角形（`RevisionAnnotation`，`packages/model/src/drawingAnnotations.ts`）；引線轉向零件內側（ADR 0266 §7）；R1-10226 的 3.74°／1° 使用者 12-02 確認結案；R1-9035、R1-16148 網格與正交渲染複核（12-02，`out/mesh-check/`）。 |
| **介面** | 組合件就地編輯（12-05 Q2 裁定排下一階段並先出設計稿 ADR）。（草圖「連動陣列」事後群組編輯已於 12-05 完成，ADR 0273／零件 Schema v97；選單釘選／排序／還原預設已於 12-05 完成 `9fbd9959`，ADR 0270 §6；正式選單分組、檔案選單、Ctrl+K 搜尋、更多、鍵盤已於 12-03 完成，ADR 0270。）**延後的未解釋失敗**：`manual-feature-editor` 的 `drag` 在 12-04 失敗 2 次、之後 20 次通過，根因未明；依 AGENTS §3.6 經使用者 12-04 授權延後，再出現時依 DEV_LOG 12-03 條加診斷。（投影線作掃出路徑已於 12-03 完成，ADR 0269。）（草圖 P1 的槽／多邊形游標輸入已於 `e89fa60b` 完成，B05／B06 通過，見 [草圖互動驗收](docs/design/sketch-interaction/acceptance.md)；12-03 自本列移除。） |
| **空腔分布（ADR 0267）** | 匯入本體無歷程發現（`3d8b46c6`）與計算計時器／自由曲面提示（`e3cfd76e`）已推送；**2026-12-03 效能優化已完成**：實測 94.4% 耗時在 `SolidClassifier.Perform`（非填面／縫合），改以認證水密網格 BVH + 兩段式射線 + `crossable` 剪枝 + 填面前區域去重 + 材料優先包夾閘 + 延後 `massPropsExact`，`3D_R1-10134` 由 634.8 秒降至 **57.7 秒**（預先網格化 **78.9 秒**），三系統 `493.986 / 378.376 / 194.742 mm³`、錨點與三角片數逐位一致，`cavity-systems.test.ts` 8/8、`packages/kernel` 33/33 檔與 `npm run prepush` 全過。 |
| **外部驗收與手冊** | 實體滑鼠／機台操作、私有零件 SolidWorks 特徵樹與製造基準、公司孔標註用語、下游 CAD／雷射軟體相容性。 |
| **長測試效能** | rolling-ball seed 42／49 已解（`c3681e84`）；兩個剖面測試的時間在測試自己的 `isValid`，只記錄未改。 |
| **擱置** | STEP 自動辨識 30/35（part-3、part-4、大型治具 STEP 等）、C4-2／C4-3、C5、ADR 0259 延後項。 |

## 2026-12-02 — 辨識時間預算的 2 項失敗結案：圓角支撐面不再逐對全試（seed 42／49 單跑 72→27 秒）

- **結論**：上一節的 2 項 `BudgetError`（`recognize-rolling-ball-fuzz-5` seed 42／49）已修正，**未放寬 120 秒預算、未改門檻、未略過、未加 timeout、未改 vitest 並行度**（AGENTS §3.3）。根因不只是排程競爭：這兩個 seed **單跑就用掉預算的 57～60%**，並行負載再放大約 2 倍便越線；真正的熱點在辨識本身——`freeRounds`（`packages/regen/src/recognize/analyze.ts`）把每個圓角候選面與所有相切面兩兩配對全部丟給 `Kernel.rollingBall` 試算。
- **Profiling（Linux VM 2 核、單跑 seed 42，包裝 `Kernel`／`Regenerator` 每個方法計時，並在 `reconstructImported`／`freeRounds` 逐次打點；探針不入庫）**：
  - 辨識總長 63.6 秒：`recognize()` 43.6 秒，其中 `Kernel.rollingBall` 24 次共 39.8 秒；其餘為重建後比對 10 秒（`surfaceDeviation` 6.7、`surfaceArea` 3.5、`massProps` 3.2）與圓角重建 5.5 秒。
  - 逐次紀錄：圓角在 spline 牆接縫處被切成 4 段（ADR 0265，面 2／4／6／7），每段都與底板（0）、spline 牆（12）及相鄰圓角段相切。正確配對（0, 12）每次 160～230 ms；**把相鄰圓角段當支撐面的 18 對每對 1.8～4.8 秒**，結果全是 null 或偏差 5.9～8.2 mm 的假球。原因：球心投影到相鄰圓角段幾乎都落在該曲面邊界（`distWithin` 回 null，每次約 6.5 ms；投影到平面／牆約 0.4 ms），一對要讀滿 175 個取樣點。
  - 也試過「已知門檻時提早退出」的精確優化（取樣點由粗到細、雙側皆不可能通過即停）：只省 10%，因為這類配對幾乎所有點都「不計數」，只能讀到最後才確定——已捨棄，不入庫。
- **修正（2 檔＋1 測試）**：
  1. `analyze.ts` `freeRounds`：先判定哪些面是圓角——只需**一對**成立，配對依「支撐面本身的截線是否為等半徑圓弧」排序，不是的先問；再讓每個圓角只在**非圓角**的相切面中挑最佳配對；每個（面, 配對）只問 kernel 一次。**結果與舊流程相同**：舊流程是「全配對取最佳；若最佳含圓角，再於非圓角中重挑」——全配對的最佳若不含圓角，它也必是非圓角子集中的最佳（子集保持原順序，同偏差時取先者的規則不變），所以兩者都等於「非圓角子集中的最佳」；改的只是詢問的次數與順序。
  2. `packages/kernel/src/kernel.ts`：新增 `Kernel.arcSections(target, face)`，包裝既有的 `roundRecognition.arcSections`（`rollingBall` 的第一步，不投影支撐面）。
  3. 新增 `tests/phase8/recognize-rolling-ball-pairs.test.ts`：seed 42 只得 4 個球、沒有任何「圓角段當另一圓角支撐面」的詢問。**已在舊程式碼上重跑確認紅燈**（10 個球、24 次詢問），會抓到回歸；時間預算只在負載下才會顯示這個問題。
- **等價證據**：
  - VM 上 seed 42／49 修改前後，4 個圓角段的 radius 與 deviation **逐位相同**（如 seed 42 面 2：r = 1.1999999999997841、dev = 2.9536373347127665e-12），比對報告 volumeError／areaError／difference 逐位相同。
  - Windows 並行 10 檔 100 個 seed 的結果分類（rebuilt／occt／freeform／differs／filletOnRebuild／notMade）與修改前同命令的紀錄 `out/fuzz-load-head.log` 相同；唯一差異是前次逾時的 6 個 seed（42／49／61／73／79／89）現在都是 exact rebuilt。
- **同條件量測（i5-14400、Windows；修改前數值取自上一節，同一台、同一命令）**：

  | 條件 | 修改前 | 修改後 |
  |---|---|---|
  | 單跑 `recognize-rolling-ball-fuzz-5` | seed 42 = 72059 ms、seed 49 = 68385 ms；全檔 295 s | **seed 42 = 27256 ms、seed 49 = 27734 ms；全檔 145.2 s；12/12** |
  | 10 檔並行 `--maxWorkers 4` | **6 項失敗**；seed 42 = 140246 ms、seed 49 = 135829 ms；1507.5 s | **120/120 通過**；seed 42 = 29359 ms、seed 49 = 27466 ms；最慢 seed 12 = 44310 ms（預算 37%）；499.7 s |
  | 完整 `npm test` | 554 檔通過／1 失敗／5 略過；6662／2／30；5387.05 s | **555 檔通過／0 失敗／5 略過（560）；6664 項通過／0 失敗／30 略過（6694）；3809.98 s**；全套件中 seed 42 = 35644 ms、seed 49 = 36014 ms（新守門測試檔在此輪啟動後才加入，另以 `run-checks.cmd` 在實機單獨跑：3 檔 13 項全過） |

  - VM 2 核單跑（辨識本身，不含建模）：seed 42 63.6 → 24.8 s、seed 49 63.5 → 23.7 s。
  - **排程與辨識本身的區分**：修改前並行／單跑約 1.95×，修改後約 1.08×；並行放大的是本來就重的辨識（每次投影都在搶 CPU），把多餘的 18 對拿掉後，負載下的增幅也一起消失。Windows 端的 CPU／記憶體曲線沒有記錄（檔案總管只能點擊、無法在實機開效能工具），熱點證據以 VM profiling 為準。
- **腳本與紀錄**（`out/` 不入庫）：`out/budget-check/run-measure.cmd`（單跑 → 並行 → 完整 `npm test`，以檔案總管雙擊在實機執行）、`single.log`／`parallel.log`／`full.log`（含 JSON 報告）、`timeline.txt`；`out/budget-check/run-checks.cmd`（新測試＋`npm run prepush`）。進度頁 `out/budget-progress/index.html`。
- **`budget.ts`**：120 秒數值未動；註解原寫「量測只需數秒」，對這類零件不準，依使用者 2026-12-02 裁定改寫為實測值（單跑 27 s、四檔並行 29～44 s；修改前 72 s／136～156 s），並註明越線時該找慢路徑而非放寬（AGENTS §3.3）。
- **未動**：`scripts/test-durations.json`（由 CI 紀錄更新，新測試檔暫以平均時間排程）。

## 2026-12-01 — 全量單元測試的 2 項失敗：辨識時間預算在並行負載下超支（實測定位，與本輪變更無關）

- **狀態（2026-12-02）**：已結案，見上一節「辨識時間預算的 2 項失敗結案」；本節保留當時的定位紀錄。
- **結論**：完整 `npm test` 的實際結果是 **554 檔通過／1 檔失敗／5 略過（560）、6662 項通過／2 項失敗／30 略過（6694）、耗時 5387.05 秒**；失敗集中在 `tests/phase8/recognize-rolling-ball-fuzz-5.test.ts` 的 seed 42 與 seed 49，錯誤為 `BudgetError: 計算超過 120 秒仍未完成`（`packages/regen/src/budget.ts:45` 的**時間**預算，預算由 `reconstructImported` 逐次啟動）。四道量測顯示這是**並行負載造成的牆鐘時間超支**，與本輪變更集無關；先前交接稿把這輪寫成「完整 `npm test` 通過」，屬**不實記載，本節更正**。
- **量測（同一棵樹，條件逐項對照）**：
  1. **單獨跑**：`npx vitest run tests/phase8/recognize-rolling-ball-fuzz-5.test.ts` → **12/12 通過**；seed 42 = 72059 ms、seed 49 = 68385 ms，只用掉 120 秒預算的 60%／57%。
  2. **靜態因果**：以靜態 `import` 與動態 `import()`／`require()` 追出該檔的傳遞閉包共 **202 檔**，與本輪 21 檔變更的交集**只有 `packages/i18n/src/en/evaluate.ts` 與 `packages/i18n/src/zh-TW/evaluate.ts` 兩個翻譯字典**（各多 2 個 UI 字串），不觸及 kernel／辨識／求解路徑。
  3. **負載重現**（`npx vitest run tests/phase8/recognize-rolling-ball-fuzz*.test.ts --maxWorkers 4`，10 檔並行）：**6 項失敗**（seed 73／79／89／61／42／49），耗時 131～149 秒；其中 seed 42 = 140246 ms、seed 49 = 135829 ms，與全套件失敗的正是同兩個 seed。
  4. **A/B（把交集內的那兩個字典還原成變更前版本）**：同一條命令 → **4 項失敗**（seed 61／73／42／49），seed 42 = 156565 ms、seed 49 = 137678 ms。**同一對 seed 以同樣的量級失敗**，而其餘失敗項（本次 89／79 對 A/B 的 73）隨排程浮動——失敗是負載造成的牆鐘超支，不是程式路徑造成。
- **處置（已定案）**：本輪變更集與該測試可達路徑的交集僅兩個翻譯字典，且 A/B 已用變更前內容重現同樣失敗，故不得記為本輪變更造成；依 AGENTS §3.6，此兩項已於 **2026-12-01 取得使用者同意延後**（使用者裁定「同意延後」），記為已知限制，後續另案優化辨識速度或調整測試並行度。**本輪不放寬 120 秒預算、不改門檻、不略過測試**（AGENTS §3.3）。
- **其他驗證**：完整 `npm run verify:ui` **282/282 通過、0 已知缺陷、0 do not**（`out/verify-ui-run.log`）。

## 2026-12-01 — 發布 CI 首跑抓到 NSIS 升級殘留 payload 舊檔，installer hook 當輪修掉

- **結論**：下一節「仍缺 1（CI 尚未派工）」與「仍缺 2（本機比對證明不了安裝結果）」已結案。派工兩輪：run 46653686379 紅在 payload 位元比對（升級殘留 0.7.1 的 content-hash 舊資產 2 檔，`{"ok":false,"files":1585,"missing":0,"extra":2,"differing":0}`），根因是 NSIS 原地升級不刪除新包中已不存在的舊檔；`65e71f18` 以 `installerHooks` 的 `NSIS_HOOK_PREINSTALL` 在鋪新檔前清 `$INSTDIR\mcp`，重派 run 46656656743 **success（7m35s，13/13 步全綠）**，比對 `{"ok":true,"files":1585,"missing":0,"extra":0,"differing":0}`，卸載檢查與 artifact 上傳均通過。G1／G5／G6 的 CI 證據隨 `windows-release-package` 產物保存 14 天。
- **詳情**：DEV_LOG 同日「發布 CI 首跑抓到 NSIS 升級殘留」條目；AGENTS §4 2026-12-01（發布 CI 首跑抓到 NSIS 升級殘留）已萃取兩條教訓。
- **下一節其餘仍缺不變**：第二台實機與非 Windows 平台（仍缺 3）與真實 AI 客戶端清單（仍缺 4）照舊。

## 2026-12-01 — MCP 安裝後驗收的 CI 化、payload 位元比對與 AI 控制佔位路徑修正

- **結論**：上一節的隔離端到端驗收已從一次性手稿變成**入庫的常設關卡**（`scripts/verify-mcp-acceptance.mjs`），並在 Windows 發布流程加上「安裝後驗收／payload 位元比對／解除安裝檢查」三步；同時修掉驗收中暴露的產品缺陷——AI 控制貼出的 MCP 設定寫死佔位路徑，會在使用者機器上憑空生出垃圾資料夾。
- **本輪完成**：
  1. **端到端驗收腳本入庫**（`scripts/verify-mcp-acceptance.mjs`）：五步流程、逐檔簽章、在倉庫外以空 `PATH`、無系統 Node 啟動 sidecar；環境事實由呼叫端以環境變數帶入，腳本不自行宣稱環境乾淨。本機重跑：**5/5 步、18 產物、0 失敗**。
  2. **payload 位元比對腳本**（`scripts/verify-installed-mcp-payload.mjs`）：已安裝的 `mcp/` 對發布暫存目錄逐檔 SHA-256，輸出 missing／extra／differing 與 JSON 報告。
  3. **CI 三步**（`.github/workflows/windows-release-package.yml`，`workflow_dispatch`）：安裝後跑同一支驗收腳本、跑 payload 位元比對、靜默解除安裝後確認三個關鍵檔案已移除；報告隨產物保存 14 天。
  4. **產品缺口修正**：`mcp_launcher_info` 多回傳 `defaultWorkspace`（`Documents/3D-Builder`）；`apps/web/src/state/mcpSnippet.ts` 的純函式 `buildMcpSnippet()` 取代寫死的 `C:\path\to\your\cad-folder`；AI 控制視窗新增可編輯的「工作資料夾」欄位（中英 `ai.mcpWorkspace`／`ai.mcpWorkspaceHint`），清空時不帶 `--workspace`。
  5. **文件**：`docs/mcp-clean-acceptance.md`（新增，唯一維護來源，已登錄 `documentRole()` 與 `docs/README.md`，`docs/repository-inventory.md` 重新產生）。
- **驗證**：`npm run prepush` 全過（typecheck、lint:rules／deps／i18n／repo）、`cargo check` 與 `cargo test`（2 項）通過、新增單元測試 9 項通過、完整 `npm run verify:ui`（282/282）通過；**完整 `npm test` 為 554 檔通過／1 檔失敗／5 略過、6662 項通過／2 項失敗／30 略過**，失敗為 `tests/phase8/recognize-rolling-ball-fuzz-5.test.ts` 的 seed 42／49 之時間預算超支（並行負載所致，定位與量見本節上方「全量單元測試的 2 項失敗」）。
- **仍缺（不得略過）**：
  1. **CI 尚未派工**：本輪只把流程加進 workflow，**尚未**實際跑過一輪安裝後驗收；乾淨 Windows 的證據要等派工結果。
  2. **payload 位元比對本機證明不了安裝結果**：本機沒有安裝過桌面版（`LOCALAPPDATA/3D-Builder` 不存在），只能做「暫存對暫存」自比（1585 檔、0 差異）。
  3. **第二台實機與非 Windows 平台仍未驗**（使用者已說明暫時沒有）。
  4. **真實 AI 客戶端走完零件旅程**仍以 `docs/manual-verification.html` 人工清單為準。
- **建議下一步**：派工 `windows-release-package.yml`（`previous_version` 與 `previous_sha256` 依工作流程的預設值），取回 `out/mcp-acceptance/report.json` 與 `payload.json` 作為 G1／G5／G6 的證據；之後再談第二台實機。
## 2026-12-02 — 2D 工程圖逐視圖外輪廓驗收 P0–P2（MCP 工具已完成）

- **範圍**：已完成精確 HLR 外輪廓 API、向量輪廓比對、PNG 參考 sidecar，以及 MCP `part_outline_reference`／`part_verify_outline`。圖片只作為驗收參考，不直接產生幾何；目前尚未接入 Web UI、JPEG／PDF 或 P3 的完整重建流程文件。
- **使用流程**：先以 `part_outline_reference` 對 2D 工程圖截圖做 extract（可裁切）→ calibrate（至少兩組像素／模型對應點，必要時明確宣告鏡像）→ confirm；再用 `part_verify_outline` 對目前零件投影精確 HLR 外輪廓。回報包含一對一匹配、雙向 Chamfer／Hausdorff、容差帶外長度、未匹配輪廓與 mismatch clusters；驗收失敗只回報，不修改零件。
- **幾何語意**：精確 HLR 可見邊圖包含孔、倒角邊與內部分割，不能只靠嵌套深度判斷。產品路徑改用 `BRepIntCurveSurface_Inter` 對候選邊界兩側取樣做真實材料分類，保留外圈與孔內島嶼，排除孔洞、倒角與內部切分。已知限制：平滑接續處仍可能分成多圈，報告會列出未匹配圈數，不冒充聯集後的單一輪廓。
- **R1-10134 基準探針**：原 STEP 與 Rev08 重建件的俯視精確 HLR 最大配對 Hausdorff 為 2.625754 mm；已確認 PNG 參考為 2.629934 mm，0.5 mm 容差帶外長度 40.203967 mm。此數值如實保留，未以放寬門檻宣稱通過。
- **安全與資源**：所有輸入輸出路徑限制在 workspace；canonical path、device／inode 檢查阻擋 junction／hard-link 覆寫來源；PNG 最大 64 MiB、sidecar 最大 16 MiB，讀取本身有界；sidecar 最多 64 候選、100 萬候選點、64 組標定；比較最多每側 256 圈、每圈 250000 取樣點、1000 萬工作單位，所有配對與 mismatch 的適應性認證共用 1000 萬次評估預算。封閉輪廓必須實際含至少三個不同點，端點即使只差 1e-13 也會精確閉合；overlay／sidecar／report 均預檢為正規檔並先暫存再 rename，report 必須能命名原始 PNG 才能防止別名覆寫；confirm 前重新解析驗證整份 sidecar。驗收不能只看取樣點距離，必須以逐段 Lipschitz 上界認證整段都在容差帶內；同一目標線段的膠囊對兩端都在容差內時可直接認證，避免等號邊界被保守細分；認證預算耗盡時保守視為超差，零容差以共線區間覆蓋。PNG 邊界追蹤上限 25 萬點、RDP 簡化上限 25 萬次評估；HLR 前處理逐段限制 5 萬段與 1000 萬次配對，超過即明確拒絕。投影產生的接合體與變換體均在 `finally` 釋放。
- **真實回歸**：定位板俯視只保留 120×80 外圈、六孔與倒角邊不混入；前端視圖不把 14–15 mm 的內部材料帶誤報為外圈。新增真實 OCCT 環件＋孔內島嶼測試，確認輸出外圈與島嶼兩圈；另以細線相連的兩個材料島嶼確認不會因共用連通分量而刪除較小圈。MCP 以帶孔實體與獨立 PNG 矩形完成 extract→calibrate→confirm→verify，Hausdorff < 1e-6 mm；平移 5 mm 必須拒絕。
- **驗證**：輪廓專項 44 項通過；rebase 至 `origin/main` 的 `d63bdd45` 後，新基準聚焦回歸 5 檔、53 項通過，完整 `npm test` 560 檔通過、5 檔略過，6709 項通過、30 項略過（exit 0，5426.24 秒）；先前同意延後的 rolling-ball fuzz seed 42／49 budget 失敗本輪均未再現。typecheck、MCP build、真實 stdio e2e 9/9、pre-push、`lint:repo` 與 `git diff --check` 全過。
- **P3（2026-12-02 完成，`af26fb64` 已推送）**：原先倉庫裡沒有「從 2D 圖重建零件」的成文流程，現已寫入 `INSTRUCTIONS`（`apps/mcp/src/reference.ts`）；測試 `apps/mcp/test/instructions-2d-flow.test.ts`。詳見 DEV_LOG 同日。
- **P3 已結案（使用者 12-02 裁定）**。仍待：下一輪客戶端矩陣讓真實 AI 客戶端依該指引走一次重建＋逐視圖驗收（檢查點，非 P3 待辦）；P4 擴充 JPEG／PDF 與 Web UI（待使用者決定）。

## 2026-12-01 — v0.8.0 MCP 隔離環境端到端驗收（真乾淨 VM 仍缺）

- **結論**：以 v0.8.0 release staging 產出的自包含 sidecar，在**倉庫外**的中文＋空格安裝路徑與工作區、`PATH=''`、`THREEDB_LIVE=off`、無系統 Node 的條件下，`initialize → tools/list → 唯讀呼叫 → 零件／組合件／工程圖 → 匯出 → 重開` 全數通過：**5/5 步、18 個產物、0 失敗**，伺服器 stderr 僅一行 `3d-builder MCP 0.8.0: kernel ready in 864 ms`，無警告或錯誤。
- **實測摘要**：
  - `initialize`／`tools/list`：version `0.8.0`、39 個工具、live `listening:false`（`THREEDB_LIVE=off`）、堆基準 `134217728 B`。
  - 零件：體積 `12000`，`.3dbx` 存檔、STEP／STL／3MF 匯出、重開通過。
  - 組合件：2 元件、1 結合、干涉 `clear`，`.3dba` 存檔、STEP／BOM CSV 匯出、重開通過。
  - 工程圖：3 尺寸、`.3dbd` 存檔、PDF／SVG／DXF 匯出、重開通過。
  - 產物簽章逐一實測：STEP `ISO-10303-21`、STL binary、3MF `PK\x03\x04`、CSV UTF-8 BOM＋表頭、PDF `%PDF-1.4`、SVG `<svg xmlns=…`、DXF `SECTION/HEADER/$ACADVER`。
- **仍存限制（不得略過）**：
  1. 無乾淨 Windows VM：Hyper-V 已啟用但無 VM 磁碟與安裝媒體，建立需管理員權限。
  2. 官方安裝檔已下載並驗 SHA-256（`d6cc0e19e3061591484faeda939fb921380e6a74cf173922a54a5eb9ca180c21`，`49,421,247 B`），但**未執行**——`currentUser` 安裝會改動主使用者設定檔。
  3. 受測 sidecar 由同一 v0.8.0 release staging 管線產生，非由簽署安裝檔解出。
- **因此本輪只證明「v0.8.0 自包含 sidecar 在無系統 Node、中文路徑、空 PATH 下端到端可用」**，仍**不能**宣稱「任何電腦開箱即用」；更換電腦時安裝檔本身能否啟動，需在第二台電腦（或 VM）安裝後重跑同一腳本補證。
- **重跑方式**（`out/` 不入庫，換機需手動複製腳本或依下式重建）：
  - `node out/mcp-clean-acceptance/accept.mjs '<安裝路徑>/3d-builder-mcp.exe' '<外部空白工作區>' 'out/mcp-clean-acceptance/report.json'`
  - 結果與摘要：`out/mcp-clean-acceptance/report.json`、`out/mcp-clean-acceptance/SUMMARY.md`；單輪證據位於外部工作區 `D:\Self-developed_Apps\3DB實機確認\MCP 乾淨驗收 0.8.0\工作區 空白\驗收-qoMM7l\`（`證據\steps.jsonl`、`證據\server-stderr.log`、PNG 與各產物）。
- **建議下一步**：在第二台實機執行官方安裝檔後，把同一腳本指向該機安裝路徑重跑；若需在開發機補證，須提供 VM 磁碟或 Windows ISO（否則需管理員權限建立 VM）。

## 2026-12-01 — 多客戶端 MCP 矩陣 GUI 實測、干涉差異根因分析與菱形段外徑驗證（v0.8.0）

- **前提與假設**：接續 11-30 之本機隔離矩陣（SDK 對照組已通過）。GUI 實測證據與各層數值均保留原值、不與對照組正規化；總表為 `out/mcp-client-qa/summary.json`（`overallStatus: "partial"`）。
- **本輪已完成（GUI 客戶端實測結果）**：
  - **Agnes Code（`1.1.9`）通過**：8 個 `assembly_*` 工具全數可用，交付 `jig.3dba`／`jig.step`／`jig.csv`，兩配合皆 `ok`、DOF `0 / 1`、干涉 `205.12 mm³`（`out/mcp-client-qa/agnes/result.json`）。
  - **MiniMax Code 完成並交付**：GUI 文字未暴露精確值；獨立重開確效得配合皆 `ok`、DOF `0 / 1`、干涉 `clear`（銷針上下顛倒、浮於定位板上方）。
  - **WorkBuddy AI（`5.11.7`）完成但帶差異**：首次嘗試受阻於自訂連接器信任前（無 `assembly_*` 工具），第二次 84 秒完成全流程；干涉 `699.0 mm³`（兩區域 `29.85` + `669.16`）。
  - **受阻（未執行任何 CAD 工具）**：TRAE（用量上限）、Eigent（模型供應商 HTTP 401）、DeepSeek（缺 `DEEPSEEK_API_KEY`）、Claude Code（需 Claude Max/Ultra/Pro 訂閱或 API 金鑰；`--setting-sources=` 可繞過無效代理覆寫）。
  - **獨立重開確效**（`reopen-verify.mjs`，全新 MCP 伺服器行程 `assembly_open` + `assembly_inspect`，未更動來源檔）：Agnes `205.1198203397724`、MiniMax `clear`、WorkBuddy `699.0043654229` mm³；夾具零件 SHA-256 與 fixture 一致。此層僅補充、不取代使用者自行驗收。
- **根因分析（2026-12-01，記錄於各 `result.json` 之 `rootCauseAnalysis` 與 `summary.json`）**：
  1. **不是伺服器求解器錯誤**——四個客戶端的配合都完全按規格求解且皆回報 `ok`。分歧來自 `prompt.txt` 僅寫「mate the pin shoulder face coincident with the top face of locating-plate」，未指定哪個肩面與 `align` 值，各客戶端選擇不同：
     - MiniMax 選頭頂面 `revolve1:side:sketch1.l6`（法向 `[0,+1,0]`）+ `antiAligned` → 求解器將銷針翻轉 180° 浮於板上方（origin y=`33.99999999627469`）→ 干涉 `clear`（零接觸；`clear` 是浮空、不是更好，干涉狀態必須連同姿態解讀）。
     - WorkBuddy 同面 + `aligned` → 直立但下壓 4 mm（origin y=`-4.000000000084044`），頭部埋入板材 → `699.0043654229 mm³`。精確分解：region 1 `29.84513020899648` = π(5²−4.5²)×2（0.5 mm 徑向間隙，即 GUI 自行解釋的部分）；region 2 `669.1592352137784` = π(8²−4.5²)×4 + π(5²−4.5²)×8（埋入之頭部為主導）。
     - Agnes 與 SDK 對照組選肩面下側 `revolve1:side:sketch1.l4`（法向 `[0,−1,0]`）+ `antiAligned` → 正確入座（origin y≈0）。
  2. `align` 語意依 [packages/assembly/src/equations.ts](packages/assembly/src/equations.ts)：`aligned` 要求兩面法向同向、`antiAligned` 反向、缺省依初始相對方位；concentric 只拘束軸線、coincident 只拘束共面，故 0.5 mm 徑向過盈不影響配合狀態。
  3. **Agnes `205.12` vs 對照組 `405.396` 差異為孔半徑驅動，非旋轉自由度**：Agnes 選 ci3（r=4.5）、對照組 ci6（r=4.0），同一 r=5 銷桿。閉式分解在 `8e-9 mm³` 內重現兩值，並把 `200.276531667033 mm³` 差異歸因為：軸對稱桿身帶 `180.2488784997144`（90.0%）、倒角帶 `6.67588438887831`（3.3%）、菱形段 `13.351768777579082`（6.7%，僅與 r=4.0 孔干涉）。本輪已更正先前 minimax／workbuddy／summary 中「差異僅來自由旋轉角」之記載（各檔附 supersede 說明）。
- **菱形段外徑驗證（2026-12-01，記錄於 `agnes/result.json` 之 `rootCauseAnalysis.profileVerification`）**：
  - 由 `diamond-pin.3dbx` 剖面（`revolve2` 為 360° 旋轉切除，草圖矩形 x∈[4.5, 6.5]、y∈[6, 7]）與 kernel 面事實（`assembly_query_elements` 探針，`pin-profile-probe.mjs`／`pin-profile-probe.json`，15 個面）交叉確認：**菱形段 = 完整無削平之縮徑圓柱，外徑恰好 R_d = 4.5**（面 `l14` 面積 `28.274334` = 2π·4.5×1；端環 `l11`/`l13` 各 `14.922565` = π(5²−4.5²)）。
  - x=±3 兩道削平（`cut1`/`cut2`，offset 平面貫穿切除、sketch y∈[20, 32]）僅作用於頂柱段（r=4，y 19..31），碰不到菱形段與桿身；各面面積與閉式解全數吻合（削平面 `58.206529` = 2√7×11、y=20 殘面 `3.626494` = 16·acos(3/4)−3√7、頂柱頂面 `43.012494`、頂柱圓柱面 `174.39167`）。
  - 閉式對照：控制組（孔 r=4.0）菱形項 = π(4.5²−4²)×1 = `13.351768777756622`，與量測推導值 `13.351768777579082` 相差 `1.8e-10 mm³`；Agnes 之 r=4.5 孔為相切接觸 → 0，與量測吻合。
  - **結論**：R_d = 4.5 落於先前推斷區間 (4.0, 4.5] 的上端；旋轉自由度對本組裝件干涉體積之貢獻**處處恰好為零**（桿身帶與倒角為迴轉體、菱形段為完整圓柱配圓孔）。
- **仍待（外部帳號阻礙，需使用者操作）**：Claude Code 登入／API 金鑰後重測 `out/mcp-client-qa/claude-v080/`；DeepSeek 設定 `DEEPSEEK_API_KEY` 後重測 `out/mcp-client-qa/deepseek-v080/`；TRAE 用量恢復；Eigent 供應商 401 排除。
- **文件處置**：本輪證據均在 `out/`（不入庫），倉庫端僅本節更新；提交與推送依使用者指示另案處理。

---

> 2026-11-30 及以前的交接紀錄已封存至 [handoff-through-2026-11-30.md](docs/archive/handoff-through-2026-11-30.md)（更早紀錄見 [handoff-through-2026-11-08.md](docs/archive/handoff-through-2026-11-08.md)、[handoff-through-2026-10-26.md](docs/archive/handoff-through-2026-10-26.md)）。
