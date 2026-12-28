# ADR 0324：在組合件裡參照別的零件來畫（第 1 片：資料格式、單獨重算、三處讀檔、環檢查）

日期：2026-12-27。狀態：已裁定，第 1 片已實作並驗證。承接[評估](../assembly-context-references-plan.md)與[路線圖](../post-v0.17-roadmap-plan.md) §6，延續 [ADR 0274](0274-assembly-in-place-part-edit.md) 與 [ADR 0054](0054-derived-bodies.md)。零件格式 v102 → **v103**；組合件 v9、工程圖 v53 不變。

## 1. 使用者裁定（2026-12-27 選擇題）

| 題 | 裁定 |
|---|---|
| A1 | 同意開工，從第 1 片做起；做法 C（零件記住對方的檔案、元素名稱、相對位置，另存最後一次的線條）。 |
| A2 | **鎖住單位＝對方零件**：一次鎖住從該零件取來的所有線，不是每條線各鎖一次。 |
| A3 | **存檔＝畫面更新＋儲存時確認**：自動更新先改畫面並標示未儲存；按組合件儲存時列出要一起存的零件確認，不直接改寫零件檔；存檔前若檔案已被別的程式改過，不覆寫，重新讀檔後再更新。 |
| A4 | **找不到對方檔案＝沿用最後一次的線條並顯示警告**，零件仍可使用，但明確標示不是最新。 |
| A5 | **第一版只支援 `.3dbx`**，不把 STEP 零件放進第 1 片。 |
| B1／B2／C1 | 維持現況：實機驗證用到再回報；完整 `verify:ui` 之後有空再跑；MCP 組合件其餘限制（P17-D1）等 5 個真實組合件的實機回饋。 |
| C2 | **主動調查** `manual-drawing-model-words.js` 四組並行時偶發停住；重現時先保留現場與日誌，不要只重跑。 |

A2～A5 覆蓋評估原本的「個別鎖住參照」與「§7 四題待決」。A3／A4 的介面與面板在第 2、4 片落實，本片先把資料與重算行為定下來。

## 2. 資料（做法 C 的具體形狀）

`PartDoc` v103 新增 `externalRefs?: ExternalPartRef[]`，以**對方零件**為一筆（落實 A2）：

- `id`：參照編號，供 `Ref.external` 指向。
- `path`：對方 `.3dbx` 檔相對本零件資料夾的路徑；非 `.3dbx` 一律拒絕（A5）。
- `owner?`：建立參照的組合件、本零件元件與對方元件，用來判定歸屬（只有建立它的組合件會更新相對位置）。
- `pose`：對方零件在本零件座標中的位置與旋轉（A2 之外的相對位置來源）。
- `locked?`：鎖住與否；以整筆（對方零件）為單位。
- `lastGeometry?`：以 `<草圖 id>:<圖元 id>` 為鍵，存最後一次投影出來的線、圓、弧或樣條；供鎖住與找不到檔案時使用（A4）。
- `lastPlane?`：貼齊對方平面時最後一次的位置，供鎖住或找不到檔案時使用。

`Ref` 新增可選 `external?: Id`。草圖圖元、草圖平面、基準面等既有參照都沿用持久名稱，只多這個欄位，不新增另一套參照型別。因此 `refs.ts`、`dag.ts`、命令與求解器既有路徑都能辨識它，只需在把參照轉成**內部特徵依賴**時排除外部參照。

v102 migrate 到 v103 不改任何欄位；v103 檔被舊版程式開啟時依 `format.newer` 拒絕，不會畫錯（評估 §6 驗收門檻）。

## 3. 單獨重算

1. 本零件重算時，先從 `SourceProvider` 依 `externalRefs[].path` 取得對方零件；`Regenerator` 以記下的 `pose` 把草圖平面換算到對方零件座標，再用既有的 `projectEdge` 把對方持久名稱的邊投影到本零件草圖平面。探針實測與「真的把對方零件搬過來再投影」最大差 1.4e-13 mm（評估 §3），不必複製或移動實體。
2. 在組合件裡對方零件已由 Worker 建好時，直接取它的拓樸與名稱，不重算對方。
3. 對方零件的平面可供草圖平面貼齊：草圖的 `plane` 是帶 `external` 的 `face` 參照，由對方平面在相對位置下的位置決定。
4. **找不到檔案（A4）**：不讓特徵出錯，改用 `lastGeometry` 的線條並在重建警告列出缺少的檔案； locked 的參照同樣用 `lastGeometry`。
5. **環的檢查**：對方零件直接或間接（衍生本體或外部參照）參照回本零件時，依 `Regenerator` 的 `trail` 拒絕，報 `regen.externalCycle`；不無限遞迴。
6. **歸屬**：只有資料裡 `owner` 所指的組合件會更新 `pose`；本零件單獨重算、被別的組合件使用或在別的組合件重複實例化，都用記下的 `pose`，不互相干擾。

## 4. 一定要一起改的地方

- 讀取參照檔案三處：網頁版 `apps/web/src/state/sources.ts`、MCP `apps/mcp/src/derivedSources.ts`、打包 `packages/io/src/package.ts`。
- 內容鍵與檔案變動重讀：`sources.ts` 的 `contentKey` 隨來源清單涵蓋外部參照。
- `packages/regen/src/dag.ts`：外部參照不轉成內部特徵父親，避免與本零件同名的特徵誤連。
- 工程圖、質量、STEP 輸出沿用重算後的零件；材料表不把參照當成零件。

## 5. 分片與本片範圍

| 片 | 內容 | 狀態 |
|---|---|---|
| 1 | 資料格式、單獨重算、三處讀檔、環的檢查 | **已完成** |
| 2 | 組合件的更新迴圈、不穩定時整批還原並說明、存檔確認 | **已完成（本片）** |
| 3a | 就地編輯時顯示並點選其他零件（不建立參照） | **已完成** |
| 3b | 建立參照：接上「轉換實體引用」與草圖平面，環檢查、復原 | **已完成** |
| 4 | 外部參照面板、鎖住、改接、找不到時的警告與說明內文 | 待辦 |

每片一個 PR。第 3 片完成後請使用者用真實組合件試一次，再做第 4 片。第一版不做子組合件裡的零件、鏡射零組件、曲面輪廓線、自由曲線邊、MCP 建立參照工具；已有參照的零件 MCP 仍要能正確重算。

## 6. 本片驗收門檻

- 300 組隨機零件與位置，投影結果與「把對方搬過來再投影」比對。
- 對方零件改形狀時，本零件單獨重算跟著改；改相對位置時，在組合件更新（第 2 片）才會跟著改。
- 互相參照成環一律拒絕，零件不留下跑到一半的結果。
- 舊檔不變；有外部參照的 v103 檔被舊版拒絕開啟。
- 單獨開啟、工程圖、打包後在另一個資料夾、MCP 四種情況形狀一致。
- 重複更新的記憶體用量以唯一真實路徑 `(oc as any).wasmMemory?.buffer?.byteLength` 量測，並先斷言基準值大於 0。

## 7. 驗證

見 [DEV_LOG](../../DEV_LOG.md) 2026-12-27「ADR 0324 第 1 片」。10 項驗收測試在 `tests/phase4/external-context-references.test.ts`，含 300 組隨機位置比對、環拒絕、舊版拒絕與三處讀檔一致；30 次更新量到 +0.0 MiB（不宣稱零洩漏）且 `liveShapes` 不變。

## 8. 第 2 片：組合件的更新迴圈、整批還原與存檔（已完成）

**核心模組 `packages/regen/src/externalUpdate.ts`**：`updateExternalParts(req)` 逐輪比對 `externalRefs[].pose` 與組合件解算出的相對位置；有差就以新位置重算該零件（呼叫端提供 `rebuild`）、再解一次結合（`solve`），最多 `EXTERNAL_UPDATE_MAX_PASSES = 5` 輪（容差 `EXTERNAL_UPDATE_TOL = 1e-6`）。停不下來就**整批還原**：回傳原本的文件與位姿、`passes: 0`、相關零件路徑與結合名稱，訊息 `regen.externalUnstable` 列出兩者。locked 的參照、別的組合件擁有的參照一律跳過（A2、歸屬）。全程不碰磁碟（A3）。

**接線**：
- Worker `kernel.worker.ts` 的 `updateExternalParts(req)`（`ExternalUpdateRequest`／`ExternalUpdateReply`）：從組合件的樹取得各零件已建的文件（`builtSources` 記住每個 key 建立時的來源檔），`rebuild` 以 `writePartFile` → 既有 `build()` 重算，`externalRefsWithLastGeometry` 把最後線條與平面併入文件；`solve` 用 `solveAssembly`（更新過的零件用新拓樸，沒動的用原本的）；逐輪的 `Regenerator` 用完即 `dispose`；更新過的文件序列化成 `.3dbx` 位元組回傳。
- `AssemblyStore.solve()` 之後跑 `updateExternals()`：拖曳中、運動模擬中、就地編輯鎖住時跳過；`unchanged` 不做事；`unstable` 通知還原訊息；`stable` 把更新的零件以新內容鍵 `buildPart` 後顯示，記在 `externalUpdates`（路徑 → 位元組與建置鍵），`treeOf` 改用新鍵讓畫面即時更新，`dirty` 把這些未存檔零件也算進去，組合件文件本身不變。
- **存檔（A3）**：組合件存檔時若有未存零件，先以 `confirmUpdates` 對話框列出（`ConfirmUpdatesDialog`，「一起存檔」／「只存組合件」）；同意後逐一寫出，**寫前比對檔案的修改時間與大小戳記**，被別的程式改過的不覆寫、通知後重新讀檔再更新（§5）；只存組合件則零件留在畫面上、標記未存檔。重新讀檔（`readInto`、`reload`）會丟掉只在畫面上的更新。

**驗證**（`tests/phase4/external-update-loop.test.ts`，4 項全綠）：
1. A 變深且孔移位、B 被結合帶到新位置：更新收斂（1–5 輪），`lastGeometry` 記下新的圓（跟著孔位）。
2. **矛盾情境**：B 的草圖線參照 A 的右邊，同一個面又被 3 mm 距離結合壓住——每輪重算把線投影到新位置、求解又把零件搬回去，在 `Bx = 3 ↔ 0` 之間振盪；5 輪後整批還原，文件與位姿和更新前完全相同、列出相關結合、訊息含「還原」、恰好 5 次 `rebuild`。
3. 別的組合件擁有的參照：不更新、不重算。
4. locked 的參照：不跟隨。

測試設計的教訓（記給後面的片）：草圖圖元帶外部參照時，`followProjected` 會把線的兩端點「釘死」，與殘留約束構成冗餘（`rv1`、`rd`、`rw` 都會撞）；參照的邊端點方向與草圖線相反時求解器會因端點交叉而無法求解（改參照到端點平移方向的線）。矛盾情境的起跑位姿必須是「解算過的位姿」，不是擺放位姿。

## 9. 第 3a 片：顯示並點選其他零件（2026-12-28，已完成）

第 3 片依計畫 §8 的對策拆成兩個 PR：3a 只做「顯示並點選」，3b 才建立參照。**3a 不改任何文件**：點選只標示並說出名稱。

**顯示**：開著零件的草圖或特徵時，組合件裡的其他零件以半透明紫色畫在正在編輯的零件周圍（`Viewer.setContext`）。
- 位置取結合解算出的位置（`AssemblyStore.settledLeaves`），不取拖曳、運動模擬或爆炸視圖顯示的位置：參照要記的是前者。
- 它們不是模型：縮放至適當大小、量測、抓取、框選與剖面的填色都不算它們。零件還沒有實體時例外，縮放改看它們。
- 檢視列的「顯示其他零件」可以關掉，設定留在瀏覽器（`showOtherParts`，預設開）。

**點選**：只在「轉換實體引用」與編輯草圖基準面時（`setContextPicking`）；其他工具與特徵不變。順序是：
1. 正在編輯的零件的頂點、邊線與基準；
2. 其他零件的頂點、邊線（孔的邊線常貼在被鑽的那個面上，所以要勝過面）；
3. 正在編輯的零件的面；
4. 其他零件的面。

按住 Shift 時其他零件優先，與 SolidWorks 點選透明零件的做法相同。其他零件互相不遮擋，但被正在編輯的實體擋住的不能點。

**不能引用的**：點選時說明原因，不成為選取（`contextPartsOf` 的 `problem`）：同一個零件檔、陣列或鏡射產生的、子組合件裡的、不是 `.3dbx` 的。

**3b 接手點**：`store.pickContext()` 已取得元件、持久名稱與指紋（`UiState.contextPick`）；相對位置是 `contextParts()` 的 `pose`，方向與 `externalRefs[].pose` 相同（對方零件在本零件座標中的位置）。

**驗證**：`tests/phase4/context-parts.test.ts` 與 `tests/e2e/manual-asm-context-parts.js`，數字見 [DEV_LOG](../../DEV_LOG.md) 2026-12-28。

## 10. 第 3b 片：建立外部參照（2026-12-28，已完成）

在 3a 的點選之上，把點到的元素真正接成零件裡的外部參照。兩處入口：「轉換實體引用」把對方的面、邊線、頂點投影進草圖；「編輯草圖基準面」把草圖平面貼齊對方的平面。兩者都在**同一次復原步驟**裡完成，且拒絕會成環或無效的參照。

**一筆參照的建立（`apps/web/src/state/contextRefs.ts`、`store.ts`）**：
- `externalRefOf` 由正在編輯的零件路徑與對方零件的專案路徑算出相對路徑（必須是相對、`.3dbx`），由 `ContextPart.pose` 取得相對位置（方向與 `externalRefs[].pose` 相同），由 `AssemblyStore.ownProjectPath()`、`editingPart.componentId`、`part.component` 取得 `owner`。同一個組合件、同樣兩元件的同一檔案只建立一筆（`xref`），再點只更新 pose（鎖住單位＝對方零件，A2）。
- `externalRefCycle` 沿目標零件的 `externalRefs` 與derived-body `source` 走訪（深度上限 8），若走回正在編輯的零件就拒絕（`context.cycle`）；讀不到的檔案不算成環，交給重算時的警告（A4）。
- 新指令 `addExternalRef`（`packages/model/src/commands.ts`、`apps/mcp/src/commandTypes.ts`、`sketch-rules.ts`）驗證 id 格式、相對 `.3dbx` 路徑、有限且非退化 pose，並與既有 id 的路徑衝突檢查；`idsInUse` 把 `externalRefs` 的 id 也算進去。
- **原子復原**：先讓 Worker 投影、草圖試算，成功後才用 `history.amend({ type: 'addExternalRef', ref })` 把這筆參照併進同一個 `editSketch`／`redefineSketchPlane` 步驟；失敗時文件完全不變。取消編輯或 `undo` 一次就連參照帶圖元一起退回去。

**Worker 與重算**：
- `ConvertRequest.external` 帶 `{ id, key, pose }`；Worker 直接取 3a 已建好的 `BuiltPart`，不必重讀檔案，以 `poseFrame(frame, inversePose(pose))` 把草圖座標換算到對方零件座標，再由 `convertEdges`／`faceEdges` 投影（`scopeOf` 提供 `externals`、`lockedExternals`、`externalGeometry`）。
- `packages/regen/src/references.ts` 解析 `ref.external` 對應的外部 scope；`faceEdges` 把輸出的邊標上同一個外部 id；`packages/sketch/src/ops.ts` 的去重鍵加入 `ref.external`，避免兩零件持久名稱相同時誤判為已有。
- `Regenerator.externalBodyOf` 供重算時依 `externalRefs` 取回對方本體；`masterFiles` 與三處讀檔已含 `externalRefs`，所以存檔後單獨重開零件也能重算。

**介面內文**：3a 的「只能點選」改為可引用並跟著變化；新增 `context.markOnly`、`context.planeOnly`、`context.noAssemblyFile`、`context.cycle` 與 `help.finishPartEdit` 的更新（中英）。

**驗證**（見 [DEV_LOG](../../DEV_LOG.md) 2026-12-28）：`tests/phase4/context-refs.test.ts` 9 項（含 300 組隨機相對位置誤差 < 1e-9）；`tests/e2e/manual-asm-context-parts.js` 更新、`tests/e2e/manual-asm-context-refs.js` 新增，真實瀏覽器核對建立、復原／重做、一筆共用、存檔重開、基準面貼齊與投影座標；故意改壞 13 處全部被抓到。
