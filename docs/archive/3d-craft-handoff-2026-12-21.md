# 3D-Craft 改寫計畫交接備忘（2026-12-21）

> 這份文件記錄跨電腦接續所需的現況。本機（目前這台）只掛得到 `C:`，看不到 `D:`，因此讀不到改寫計畫主檔；請在有 `D:` 的電腦 pull 後接續。

## 1. 背景與本次任務

- 3D-Craft 是從 3D-Builder 複製出來的獨立新專案，目標是**改用 Rust + 原生 C++ 漸進式改寫部分程式碼**。
- 3D-Builder 上游持續有新 commit，希望 3D-Craft 跟上，因此要檢查「尚未帶進來的更新」是否需要更新改寫計畫。

## 2. 改寫計畫主檔在哪裡（關鍵）

`handoff.md` 2026-12-19 那一節有唯一記載：

> 另依使用者指示將必要原始碼與測試複製建立獨立新專案 `D:\Self-developed_Apps\3D-Craft`（同步套用上述 4 檔修正並寫入 **Rust + 原生 C++ 漸進式路線圖 `docs/3d-craft-roadmap.md`**）。

- 路線圖路徑：`D:\Self-developed_Apps\3D-Craft\docs\3d-craft-roadmap.md`
- **它不在 3D-Builder 版本庫裡**（`git log --all` 查無此檔，全庫全文搜尋只有 handoff 這一行）。
- 3D-Craft 專案是從 3D-Builder 複製「必要原始碼與測試」建立，並套用 F6 清除濾器回饋的 4 檔修正（`apps/web/src/state/store.ts`、`packages/i18n/src/{zh-TW,en}/output.ts`、`tests/phase8/asm-view-normal-filter.test.ts`）。
- 目前工作區 `C:\Users\USER\Downloads\3D-Craft` 是另一個空資料夾，不是那個有路線圖的專案。

## 3. 本次已完成的檢查

### 3.1 Git

- 真正的 repo 在 `C:\Users\USER\Downloads\3D-Builder`，`origin` = `https://github.com/Chun-Chieh-Chang/3D-Builder.git`。
- 對話一開始 `git pull` 為 Already up to date（HEAD `9f5b05b5`）；稍後 fetch 發現 `origin/main` 前進到 `1f35fa6d`（15:48 提交），是唯一尚未帶進來的更新。
- 本備忘撰寫前已 `git pull --ff-only` 到 `1f35fa6d`。

### 3.2 尚未帶進來的更新：`1f35fa6d`

訊息：`feat(sketch,mcp,render): enforce dimensioned sketchHygiene, stagger auto-dimensions and render dimensions on shown sketches`

DEV_LOG 標題：2026-12-21「2D 建模草圖尺寸強制守門、自動階梯排版與非編輯顯示草圖尺寸標註」。三項變更：

1. **方案 A — 草圖尺寸強制守門**（`apps/mcp/src/{sketchHygiene,session,server,reference}.ts`）
   - `sketchHygiene` 新增 `fixed_geometry`、`no_dimensions` 檢查，回報每張草圖的 `dimensions`、`fixed`、`fixedSketches`、`undimensionedSketches`。
   - `apply_commands` 在 `dry_run: false` 正式提交時預設 `enforceSketchHygiene: true`，新增 `allow_underdefined: true` 供草稿使用；拒絕以 `fix`/`block` 或空 constraints 取代真實驅動尺寸。
2. **方案 C — 自動尺寸階梯排版**（`packages/sketch/src/interact.ts` 的 `layoutSketchDimensions`，接入 `apps/web/src/sketcher/overlay.ts`）
3. **方案 B — 顯示草圖時繪製尺寸**（`packages/render/src/viewer.ts` 的 `sketchLabels` DOM 層、`apps/web/src/components/Viewport.tsx`、`app.css` 的 `.shown-sketch-dim`）
   - 尺寸線加 `fit: false` 不干擾「全部顯示」外框；輪廓點選與軸線預覽期間略過標註。
- 驗證：12 檔 95/95 通過，`npm -w @3db/mcp run build` 與 `npm run prepush` 全綠；推送前建議補跑 `npm run verify:ui`。
- **明確不升 Schema 版號**。
- 附帶更新 `docs/photo-to-cad.md` 與 MCP `TOPIC_GUIDES` 的建模指引。
- `handoff.md` 沒有被這個 commit 更新（`git show --stat` 可證）。

### 3.3 對改寫計畫的影響評估（初步）

- 這個 commit 動的都是 **TypeScript 的 MCP / sketch / render / web 層**，沒動 kernel（OCCT / C++）或 Tauri shell（Rust），也不升 Schema，因此對改寫計畫的**衝擊有限**。
- **唯一需要帶過去的約束**：草圖必須以真實驅動尺寸（`distance`、`distanceX`、`distanceY`、`radius`、`diameter`、`angle`）與幾何關係達到 dof 0，**不得以 `fix`/`block` 取代工程尺寸**；`apply_commands` 已把這條從建議升級為正式提交守門。若 3D-Craft 改寫後要維持與 3D-Builder 的檔案／驗證相容（沿用 `sketchHygiene.pass`、`part_verify_against_2d`），這條規則要寫進新實作規格；若改寫後自有驗證體系，可不必照搬。
- 尺寸自動排版與顯示草圖尺寸標註屬純 TS UI 層，可沿用或捨棄。
- 注意：DEV_LOG 裡其他 Rust 提及（Tauri 外殼 `roots.rs`、`cargo test`、評估 `pdfcraft`）都是**既有功能記錄**，不是改寫計畫。

## 4. 待在有 `D:` 的電腦上接續

1. Pull 本備忘，讀取 `D:\Self-developed_Apps\3D-Craft\docs\3d-craft-roadmap.md`，確認目前改寫階段與已完成的模組。
2. 對照本備忘 §3.2，判斷 `1f35fa6d` 的 `sketchHygiene` 守門規則是否已在路線圖／新實作中被涵蓋。
3. 決定是否要把 `1f35fa6d` 的變更移植到 3D-Craft（若 3D-Craft 仍共用 TS 層程式碼），以及是否更新路線圖。
4. 依 handoff 約定：新 session 開工先 `git pull`／`git status`；**未經使用者同意不 `git push`**。

## 5. 尚未解決

- 目前這台環境讀不到 `D:\Self-developed_Apps\3D-Craft\docs\3d-craft-roadmap.md`，因此**無法確認改寫計畫的實際內容**，也無法做「新 commit 是否與原計畫衝突」的最終判定。
