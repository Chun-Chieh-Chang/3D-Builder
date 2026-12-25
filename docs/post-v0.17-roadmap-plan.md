# v0.17.0 後續待辦與執行路線圖

> **文件角色：階段／設計計畫快照。** 本文承接已收尾的 [v0.15.0 後續待辦與執行路線圖](post-v0.15-roadmap-plan.md)，整理 `v0.17.0` 正式發行後的核准執行順序、驗收門檻與暫緩邊界；不預先佔用 ADR 或 Schema 編號（需寫 ADR 時於開工當下取號）。最新交付與能力邊界以 [產品現況](project-state.md)、[handoff](../handoff.md) 與 [DEV_LOG](../DEV_LOG.md) 為準。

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
| 1 | P17-1 | 產品現況與路線圖文件對齊 | 更新 [產品現況](project-state.md) 至 `v0.17.0`、標記 [post-v0.15-roadmap-plan.md](post-v0.15-roadmap-plan.md) 收尾、存檔本檔 | 免 ADR／不升版 | 已完成（2026-12-25） |
| 2 | P17-2 | 導角容差與破面檢查（補完 [ADR 0214](adr/0214-fillet-tolerance-gate.md)） | 為 `Kernel.chamfer` 補上 `BRepCheck` 與最大容差閘門；先量測現有語料分布定門檻，補破面回歸、隨機模糊測試與突變驗證 | 擴充 [ADR 0214](adr/0214-fillet-tolerance-gate.md) §8／不升版 | 已完成（2026-12-25） |
| 3 | P17-3 | MCP 組合件檢視／運動研究執行緒隔離與逾時＋環狀陣列步長捷徑 | 無頭 `AssemblySession` 檢視／干涉／運動研究隔離至可強殺 Worker 並加硬逾時（相容 Tauri sidecar）；運動研究繞軸多圈環狀複本步長捷徑加速 | [ADR 0308](adr/0308-mcp-assembly-worker-and-circular-motion-shortcut.md)／不升版 | 已完成（2026-12-25） |
| 暫緩 | P17-D1 | MCP 組合件其餘 `subsetProblems` 阻擋 | 隱藏／抑制元件、爆炸視圖、抑制配合、其餘配合種類、跨次組合件 `turn`／`pattern` 軸 `path` | 待定 | 等 `v0.17.0` 實機回饋 |
| 需確認 | P17-D2 | 運動研究影片輸出 | 時間軸動畫匯出影片（格式、解析度／影格率與 UI 入口待確認） | 待定 | 需使用者確認後立項 |
| 外部 | P17-E | 實機與外部環境待驗 | Windows `v0.17.0` 安裝檔實機重測、5 個真實組合件以 `v0.17.0` 實機試用、舊版 WebView2、真實 NAS 共用資料夾、`D:` 碟 `3D-Craft` 同步、`R1-8032` 同版受控 3D | — | 等使用者實機環境 |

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
  2. 標記 [docs/post-v0.15-roadmap-plan.md](post-v0.15-roadmap-plan.md) 已收尾並指向本檔。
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
