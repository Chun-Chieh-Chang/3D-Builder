# ADR 0326：組合件 PropertyManager 補「定義狀態」與「結合清單」兩群

日期：2026-12-28。狀態：**已採用**。文件格式不變（不動 Schema、不動核心、不動求解器）。

## 1. 問題

組合件模式下，PropertyManager 分頁對一個選到的零組件只給一張四欄的名片（名稱／種類／狀態／檔案），全部唯讀（`apps/web/src/components/SelectionPanel.tsx` 的 `AssemblySelection`）。使用者回報：「PropertyManager 似乎只有顯示少量零件資訊的功能，似乎沒甚麼用。」

對照之下，這些資料其實**早就算好了**，只是沒有進面板：

- **定義狀態與自由度**：`asm.solution.components` 每個零組件都有 `{ status: 'fixed' | 'under' | 'full' | 'over', dof }`（`packages/assembly/src/solver.ts`）。目前只在狀態列顯示一個全域的「定義不足／過多定義」（`apps/web/src/components/StatusBar.tsx`），與樹上每個零組件前面的 `(f)`／`(-)`／`(+)` 記號（`componentPrefix`）。
- **結合的狀態**：`asm.solution.mates` 每個結合都有解出來的狀態（正常／矛盾／不支援／缺件／已抑制）。目前只在樹的結合列與「錯誤為何？」裡。

SolidWorks 的零組件 PropertyManager 放的就是這類東西（零件屬性、抑制／固定狀態、結合），所以這裡是確定的缺口。

## 2. 決定（使用者 2026-12-28 選定方案 A）

1. **組合件 PropertyManager 補兩個群組**（只在選到零組件時出現；選到結合時維持原樣）：
   - **定義狀態**：定義（固定／定義不足／完全定義／過多定義／不適用（已抑制）／尚未求解）與剩餘自由度。
   - **結合清單**：約束這個零組件的每一個結合，各有一列（名稱、結合種類、狀態）；**點一下就直接開那個結合的 PropertyManager**。
2. **只讀已解出來的結果，不猜**：
   - 定義狀態與自由度直接讀 `asm.solution`；沒有解（尚未求解、或零件讀不到）就寫「尚未求解」，**不填一個猜的數字**。被抑制的零組件不在解裡（它不在組合件中），顯示「不適用（已抑制）」。
   - 結合狀態直接讀 `asm.solution.mates`；求解器給了原因（不支援／缺件）就一併顯示。矛盾由面板自己用一句話說明（求解器只給殘差，沒有句子）。
3. **哪些結合算這個零組件的**：結合的任一端點到這個零組件就是。次組合件內部的元素，其結合端點寫的是**次組合件**（加上它內部的路徑），所以那個結合算次組合件的結合，而不是它內部零件的——次組合件在本組合件裡是一個整體，它自己的結合在它自己的檔案裡解。
4. **不做的事**：
   - 不加位姿、體積、質量、干涉結果（要 worker 往返，另議；使用者選了「同步資料即可」的最小範圍）。
   - 不把面板搬位、不改左側分頁、不改結合面板。
   - 不動 Schema、不動求解器、不動核心。

## 3. 實作

- **純邏輯**：`apps/web/src/state/assemblyPm.ts`（`componentDefinition`、`componentMates`）。主執行緒不碰 WASM：型別來自 `@3db/model` 與 `@3db/assembly`（`BodyResult`、`MateState`），後者是既有主執行緒就有的套件（`MATE_LABEL` 來自同一處）。
- **面板**：`apps/web/src/components/SelectionPanel.tsx` 的 `AssemblySelection` 補兩個 `PMGroup`（`data-group="definition"`／`"mates"`），結合列用 `data-mate="{id}"`、`data-field="mate-state-{id}"`。
- **文字**：繁中／英文 `sel.*` 鍵（`packages/i18n/src/{zh-TW,en}/ui.ts`）；定義狀態沿用狀態列既有的 `sketchStatus.fully`／`under`／`over`，所以面板與狀態列用同一個詞。說明內文（`help.conceptPropertyManager.body`，中英）寫進這個能力。
- **樣式**：`app.css` 的 `.pm-mate-list`／`.pm-mate`（用設計 token，無字級／圓角／色碼的字面值）。

## 4. 紅隊四問（AGENTS.md §2.1）

1. **輸入破壞**：面板不吃輸入，只有讀取。純邏輯的邊界：抑制優先於求解結果（被抑制的零組件即使有殘留結果也顯示「不適用」）；沒有解時自由度是 `null`（面板顯示「—」，不顯示 0）；`dof` 原樣顯示求解器的值（0–6），不自行推算。單元測試逐個狀態覆蓋。
2. **拓樸／幾何相交**：本變更不碰幾何、不碰布林。結合的歸屬靠**端點的零組件 id**（`m.a.component`／`m.b.component`），不靠幾何位置，所以不會因零件移動而改變歸屬。子組合件的情況（`path`）在單元測試裡以真實結構驗過：內部零件的 id 不是本組合件的零組件。
3. **依賴鏈完整性**：`schema.ts`（`Mate`／`Component`）→ `packages/assembly/src/solver.ts`（`BodyResult`／`MateState`）→ `packages/regen/src/assembly.ts`（`AssemblyResult`）→ `apps/web/src/state/assembly.ts`（`state.solution`）→ `apps/web/src/state/assemblyPm.ts`（新純邏輯）→ `apps/web/src/components/SelectionPanel.tsx` → `packages/i18n` → 說明文件 → e2e。每段都經過。
4. **規格真實性與零 Mock**：面板顯示的每個數字都來自求解器，沒有 hardcode 的假資料。驗收用真實瀏覽器裡真的組合件（定位板＋V 型塊＋一個重合結合）：固定的板顯示「固定／0」，浮動的 V 型塊顯示求解器算出的定義狀態與自由度，結合列顯示真實的結合名稱、種類與狀態。

## 5. 驗證

- 單元：`apps/web/test/assembly-pm.test.ts`（8／8 通過）——六種定義狀態、抑制優先、沒有解時不猜、結合的歸屬（含次組合件的路徑）、六種結合狀態、抑制的結合優先於求解結果。
- 瀏覽器 e2e：`npm run verify:ui -- --only "manual-asm-selection"`（PASS 1／1，10.4 s）。新增步驟 8、9：固定的板在面板裡是「固定／0」且結合清單有那一個結合（種類「重合」、狀態「正常」）；浮動的 V 型塊顯示求解器的定義狀態；點結合列直接開那個結合的工作階段。
- 型別與守門：`npm run typecheck`、`npm run lint:i18n`、`npm run lint:rules` 全過。
- 完整 `npm run verify:ui`：見 DEV_LOG 同日條目。

## 6. 取捨與風險

- **面板的內容是「讀解的結果」，不是「設定」**：這兩群都不含可改的欄位。它們回答的是「這個零件現在是什麼狀態、靠什麼被約束住」，不是「改它」。要改參數仍是右側的參數編輯器（特徵）或結合的工作階段（結合）。
- **點結合名稱直接開工作階段**：與樹上雙擊結合列的行為一致（`onDoubleClick={() => a?.editMate(m.id)}`），但只有一個動作，少了「先選取再看」的機會。選到結合時面板仍照舊顯示它的識別與參考 A／B，所以要「先看」可以先在樹上點它。
- **沒有解時不給數字**：剛開檔、零件還在讀、或零件讀不到時，面板說「尚未求解」。這比填 0 或 6 誠實，但使用者可能想立刻看到數字——那是「尚未求解」而不是「0」。
- **次組合件的結合不在這個清單裡**：次組合件內部的結合在它自己的檔案裡解；本面板列出的是本組合件裡約束它的結合。
