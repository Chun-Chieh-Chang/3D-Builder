# 給 AI 代理的操作手冊

這份手冊給接手操作 3D-Builder 的 AI 代理（Claude、Gemini 等），也給要把工作交給代理的人。它說明分工、流程、交接格式與能力邊界。

指令與型別的定義不在這裡重抄，以執行中的伺服器為準：

| 要查什麼 | 去哪裡查 |
|---|---|
| 有哪些工具、每個工具收什麼 | MCP 的 `tools/list` |
| 指令、型別、可執行的範例 | `command_reference`，主題 `commands`、`types`（加 `names`）、`example` |
| 工程圖、照圖重建、組合件的完整規則 | `command_reference`，主題 `drawing`、`rebuild`、`assembly`；動手前先讀 |
| 安裝、連線、各工具用法 | [MCP 說明](../apps/mcp/README.md) |
| 從照片建模 | [從 Agent 發起照片建模](photo-to-cad.md) |

## 先記住的規則

1. 單位是 mm 與度，模型的 y 軸朝上。
2. 檔案只能讀寫在伺服器的工作區資料夾內。組合件的存檔與匯出遇到同名檔會拒絕；零件與工程圖的存檔與匯出會直接覆寫，所以先確認檔名，預設用新檔名。
3. 先試跑再套用：`apply_commands` 與 `assembly_apply_commands` 都有 `dry_run: true`。整批成立才會保留，只要有一項失敗，整批不算。
4. 面、邊、孔的參照一律先查再用（`query_elements`、`assembly_query_elements`），把回傳的 `ref` 原樣放進指令，不要自己編名稱。
5. 猜的尺寸要標成估計值（`estimate: true`），不要把「估」寫進名稱。使用者沒有給的公差不要自己加。
6. 在基準面上除料要加 `reverse: true` 才會切進材料。
7. 要製造的零件，先提出加工法、毛胚與工序，使用者同意後再建模。
8. 回報時照實寫：哪些量過、哪些是估計、哪些沒做。

## 完整範例：板、銷、組合件、工程圖

以下每一步都是一次工具呼叫，可以照順序執行。`apps/mcp/test/agent-guide.test.ts` 會照這份手冊跑一遍，範例失效時測試會失敗。

### 1. 建板並存檔

`command_reference` 主題 `example` 會回傳一組指令：60×40×10 的板，中間一個 Ø10 貫穿孔。把那個陣列放進 `commands`。

```json
{ "tool": "part_new", "arguments": {} }
```

```json
{ "tool": "apply_commands", "arguments": { "commands": "<example 主題的指令陣列>" } }
```

核對回傳的 `after.mass.volume` 是 23214.6 mm³，再存檔。

```json
{ "tool": "part_save", "arguments": { "path": "plate.3dbx" } }
```

### 2. 出板的工程圖

先用 `drawing_plan` 取得主視圖建議，把圖與理由給使用者選。使用者說「照建議」時：

```json
{ "tool": "drawing_plan", "arguments": {} }
```

```json
{ "tool": "drawing_create", "arguments": {} }
```

看回傳的圖片，並確認自檢全部通過（見「工程圖交付前的檢查」）。通過後才匯出：

```json
{ "tool": "drawing_export", "arguments": { "format": "pdf", "path": "plate.pdf" } }
```

### 3. 建銷並存檔

```json
{ "tool": "part_new", "arguments": {} }
```

```json
{ "tool": "cad_execute_feature", "arguments": { "feature": { "operation": "create_primitive", "shape": "cylinder", "id": "pin", "radius": 5, "height": 25 } } }
```

```json
{ "tool": "part_save", "arguments": { "path": "pin.3dbx" } }
```

### 4. 查參照

```json
{ "tool": "assembly_new", "arguments": {} }
```

```json
{ "tool": "assembly_query_elements", "arguments": { "path": "plate.3dbx" } }
```

```json
{ "tool": "assembly_query_elements", "arguments": { "path": "pin.3dbx" } }
```

從回傳結果挑出：板的孔壁、板的底面（法線朝下）、銷的外圓、銷的底面（法線朝下）。

### 5. 組裝

板固定，銷先放在旁邊，再用兩個結合裝進孔裡，底面與板底齊平。先試跑，並要求檢查干涉：

```json
{ "tool": "assembly_apply_commands", "arguments": { "dry_run": true, "interference": true, "commands": [
  { "type": "insertComponent", "file": { "id": "plate-file", "path": "plate.3dbx" },
    "component": { "id": "plate", "file": "plate-file", "instance": 1, "fixed": true, "placement": { "position": [0, 0, 0], "rotation": [0, 0, 0, 1] } } },
  { "type": "insertComponent", "file": { "id": "pin-file", "path": "pin.3dbx" },
    "component": { "id": "pin", "file": "pin-file", "instance": 1, "fixed": false, "placement": { "position": [60, 30, 0], "rotation": [0, 0, 0, 1] } } },
  { "type": "insertMate", "mate": { "id": "axis", "name": "銷與孔同心", "type": "concentric", "align": "aligned",
    "a": { "component": "plate", "ref": { "kind": "face", "name": "c1:side:s2.hole" } },
    "b": { "component": "pin", "ref": { "kind": "face", "name": "pin:side:pin:profile.circle" } } } },
  { "type": "insertMate", "mate": { "id": "flush", "name": "底面齊平", "type": "coincident", "align": "aligned",
    "a": { "component": "plate", "ref": { "kind": "face", "name": "e1:cap:start" } },
    "b": { "component": "pin", "ref": { "kind": "face", "name": "pin:cap:start" } } } }
] } }
```

看四件事：`valid` 為真、每個結合的 `status` 都是 `ok`、銷的位置是原點、干涉沒有重疊。給使用者看過後，去掉 `dry_run` 用同一批指令再送一次，然後存檔與匯出：

```json
{ "tool": "assembly_save", "arguments": { "path": "jig.3dba" } }
```

```json
{ "tool": "assembly_export", "arguments": { "path": "jig.step", "format": "step" } }
```

## 組合件的要點

- **插入零件**：第一次用到某個檔案時，`insertComponent` 要同時給 `file` 與 `component`；`component.file` 填 `file.id`。
- **兩個面貼在一起**：挑法線朝向對方的那兩個面，用 `coincident` 加 `align: "antiAligned"`。用錯面或寫成 `aligned`，結合一樣會顯示成立，但零件會沉進去或翻面，所以位置與干涉要一起看。
- **兩個面朝同一方向齊平**（如上面的範例）：用 `aligned`。
- **`parallel` 與 `perpendicular`** 只轉正零件，不決定位置。
- **固定**：`setFixed` 會把零件固定在當下結合求出的位置。前面的結合不成立時，整批會被拒絕。
- **干涉**：壓入配合本來就會重疊，不一定是錯；`incomplete` 表示有沒檢查到的部分。

| 想要的關節 | 用哪些結合 |
|---|---|
| 旋轉 | `concentric` 加 `coincident` |
| 沿平面滑動 | `coincident`（貼合）加 `parallel`（防轉）；要控制行程再加 `distance` |
| 固定不動 | `setFixed`，或用結合限制到自由度為 0 |
| 螺旋、凸輪、齒輪、接觸帶動 | 這裡做不到，要向使用者說明 |

## 從影片或照片整理機構

代理先看懂機構，交出下面這份說明，使用者確認後才建模。

1. **先找比例尺**：畫面裡要有已知尺寸的東西。沒有就全部是估計值。
2. **列零件**：名稱、數量、看得到的特徵、尺寸與來源。
3. **列關節**：哪兩個零件、怎麼動、在影片第幾秒看到。
4. **列看不到的地方**：背面、孔深、內部。直接問使用者，不要補上去。

```jsonc
{
  "scale": { "known": "底板寬 60 mm", "source": "使用者提供" },
  "parts": [
    { "id": "plate", "name": "底板", "quantity": 1,
      "dimensions": { "width": 60 }, "estimated": { "thickness": 10 },
      "openQuestions": ["孔是否貫穿？"] }
  ],
  "joints": [
    { "between": ["plate", "pin"], "type": "旋轉", "evidence": "0:12 銷在孔內轉動", "confidence": "高" }
  ],
  "drawings": ["plate"]
}
```

這份格式是給人和代理溝通用的，程式不會讀它。

影片的影格或照片若接近正投影，可以拿來核對外形（`part_outline_reference` 加 `part_verify_outline`）；量到的數字用 `part_verify_against_2d` 逐項核對。有透視的畫面不能直接當尺寸依據。

## 工程圖交付前的檢查

`drawing_create` 與之後每次修改都會回傳自檢。以下全部符合才算完成；做不到時，要說明缺哪一項與原因。草稿匯出會蓋上「PRELIMINARY」；正式出圖時在 `drawing_export` 加 `release: true`，有任何品質規則沒過就會拒絕：

| 項目 | 要求 |
|---|---|
| `coverage.complete` | 真：每個尺寸都定義了 |
| `clutter.count` | 0：沒有文字或線互相壓到 |
| `glyphs.missing` | 空：沒有寫不出來的字。`glyphs.cjk` 為假表示這台電腦沒有中文字型（常見於 Linux）：安裝一套，或以環境變數 `DRAWING_FONT` 指定字型檔後重啟伺服器 |
| `text.outOfRange` | 空：字高在範圍內 |
| `failed` | 空：沒有畫不出來的尺寸 |
| `outside` | 0：沒有超出圖框 |

## 做不到的事

不要承諾以下項目：

- **組合件**：
  - 最多 32 個元件、64 個結合。
  - 結合只支援重合、同心、距離、平行、垂直。
  - 有隱藏或抑制的元件、抑制的結合、爆炸視圖的組合件打不開；使用者在程式裡開不受影響。
  - 不能新增或修改零組件陣列。
  - 不能刪除元件或結合。試跑正確再套用；套用錯了，連線到程式時可以用 `undo` 收回上一批。
- **運動研究**：一個研究只能有一個驅動來源；兩組各自驅動的動作不能放在同一個研究。代理也不能輸出影片，影片由使用者在程式裡匯出。
- **力學**：沒有重量帶動、摩擦、碰撞反應或強度分析。不能說「壓得動」或「撐得住」。
- **加工**：程式不檢查刀具能否到達或能否夾持。不能說「已驗證可加工」。

## 常見的拒絕

| 狀況 | 怎麼處理 |
|---|---|
| `broken` 列出特徵 | 整批沒有保留；依訊息修正，再試跑 |
| 草圖沒有完全定義 | 補關係與尺寸，直到 `dof` 為 0；不要用固定座標代替 |
| 名稱或 id 重複 | 換一個；訊息會建議可用的名稱 |
| 結合 `conflict` | 看 `with`（和哪些結合衝突）與 `gap`（差多少） |
| 組合件的檔案已存在 | 換檔名 |
| 組合件 `assembly_new`／`open`／`save` 被拒絕 | 正連著使用者開啟的組合件；開檔與存檔由使用者做 |
