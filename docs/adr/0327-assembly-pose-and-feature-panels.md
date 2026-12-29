# ADR 0327：組合件 PropertyManager 加「位姿」群，摺回與衍生本體有自己的面板

日期：2026-12-29。狀態：**已採用**。文件格式不變（不動 Schema、不動核心、不動求解器）。

## 1. 問題

ADR 0326 把組合件 PropertyManager 的「定義狀態」與「結合清單」補上之後，還剩三個使用者會問的問題：

1. **這個零件現在在哪裡、轉了多少？** 面板沒有位姿；位姿其實在 `asm.solution.poses`（解算後）或零組件自己的 `placement`（擺放位置）裡，兩者語意不同，卻都沒有說明。
2. **「摺回」這個特徵是什麼？** `sheetRefold` 在模型裡是樹的一列，點它時 PropertyManager 什麼都不顯示——它沒有面板。
3. **「衍生本體」是什麼？** `derivedBody` 同樣沒有面板；它記的是主模型的檔案與主模型裡的本體。

## 2. 決定（使用者 2026-12-29 選定方案 1）

1. **組合件 PropertyManager 加「位姿」群**：位置（X／Y／Z，mm）與旋轉（四元數 x／y／z／w）。
   - **哪一種位姿要說清楚**：有解時顯示結合解算後的位置，沒有解（尚未求解、零件讀不到）時顯示零組件自己的擺放位置，並用一行提示說明「這是結合解算後的位置」或「尚未結合解算：這是擺放位置」。不讓使用者把兩者搞混。
   - **旋轉用四元數，不用歐拉角**：歐拉角有萬向節死角的分支跳變，兩個都「對」卻差 180°；四元數是唯一值，顯示的就是存的那個。
2. **摺回有自己的面板**：它重新折彎的是哪一個展開（名稱），以及那個展開開了哪些折彎（未指定時是「全部折彎」）。
3. **衍生本體有自己的面板**：來源檔（相對路徑）與主模型本體（主模型裡的 id），並說明形狀來自主模型、面與邊的名稱沿用主模型。
4. **只讀文件裡有的東西**：不改 Schema、不加欄位、不動核心與求解器；面板顯示的每一個字都來自文件或已解出的結果。

## 3. 實作

- **位姿**：`apps/web/src/state/assemblyPm.ts` 的 `componentPose(poses, component)`（ADR 0326 的同一個純邏輯模組）：有解取解算位姿，沒有取擺放位姿，並回報是哪一種。面板在 `SelectionPanel.tsx` 的 `AssemblySelection` 裡，位姿群排在「定義狀態」與「結合清單」之間。
- **摺回面板**：`PropertyManager.tsx` 的 `SheetRefoldPanel`（`data-sheet-refold-panel`），在 `FeatureParams` 依 `f.type === 'sheetRefold'` 分派。
- **衍生本體面板**：`PropertyManager.tsx` 的 `DerivedBodyPanel`（`data-derived-body-panel`），依 `f.type === 'derivedBody'` 分派。
- **文字**：繁中／英文 `sel.pose*`（`ui.ts`）與 `pm.sheetRefold.*`／`pm.derivedBody.*`（`features.ts`）；說明內文（`help.conceptPropertyManager.body`、`help.sheetRefold.body`，中英）寫進這個能力。

## 4. 紅隊四問（AGENTS.md §2.1）

1. **輸入破壞**：面板沒有輸入，只有讀取。邊界：位姿取自求解器或文件，數字原樣顯示（位置 3 位小數、四元數 4 位小數）；沒有解時用 `null` 分支，不顯示 0；旋轉不轉歐拉角，沒有分支跳變；摺回的展開若已被刪除，顯示 id 本身而不是空白或「0」。
2. **拓樸／幾何相交**：不碰幾何。位姿的歸屬靠零組件 id；摺回與展開的關係靠 `f.unfold`（文件記錄，命令層已驗證展開必須在摺回之前且型別是 `sheetUnfold`）。
3. **依賴鏈完整性**：`schema.ts`（`Pose`／`Quat`／`SheetRefoldFeature`／`DerivedBodyFeature`）→ `packages/assembly/src/solver.ts`（解出的 `poses`）→ `packages/regen/src/assembly.ts`（`AssemblyResult.poses`）→ `apps/web/src/state/assembly.ts`（`state.solution`）→ `assemblyPm.ts` → `SelectionPanel.tsx`／`PropertyManager.tsx` → `packages/i18n` → 說明文件 → e2e，每一段都經過。
4. **規格真實性與零 Mock**：面板顯示的位姿是求解器解出來的真值（e2e 以求解器的值逐項比對面板文字），不是寫死的數字；摺回與衍生本體用真的零件檔（真的鈑金流程、真的衍生本體特徵）驗收。

## 5. 驗證

- 單元：`apps/web/test/assembly-pm.test.ts`（10／10）——位姿有解取解算值、沒有取擺放值、別的零組件的解不算這個零組件的。
- 瀏覽器 e2e：`manual-asm-selection.js` 新增步驟 10（位姿的文字與求解器的值逐字相符，且提示是「結合解算後」）；`manual-feature-panels.js`（新增）驗衍生本體面板的來源檔與主模型本體、摺回面板的展開名稱與折彎清單；`manual-sheet-manufacturing.js` 在真的鈑金流程（鈑金 → 展開加工 → 摺回）後檢查摺回面板。
- 型別與守門：`npm run typecheck`、`npm run lint:i18n`、`npm run lint:rules`、`npm run prepush` 全過；完整 `npm run verify:ui` 見 DEV_LOG 同日條目。

## 6. 取捨與風險

- **旋轉顯示四元數而不是角度**：對一般使用者不直觀，但它是唯一值。要「看角度」可在之後另加一行以軸與角度表示（軸＋角度除了單位旋轉外唯一）。
- **衍生本體只能顯示主模型裡的 id**：主模型的檔案由 Worker 讀，頁面手上沒有它的特徵名稱，所以只顯示 id；要顯示名稱需要把主模型讀進頁面（另議）。
- **位姿不是可編輯欄位**：它是被解出來的結果；要改位置仍用「移動零組件」。
- **摺回／衍生本體仍不可改**：它們是狀態與來源標記，不是可調參數；面板只說明它們是什麼。
