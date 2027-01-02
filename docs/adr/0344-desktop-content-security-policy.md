# ADR 0344：桌面版的內容安全政策（CSP）

- 日期：2027-01-02
- 狀態：已採用
- 相關：[ADR 0052](0052-desktop-shell.md)（桌面外殼）、[ADR 0278](0278-desktop-network-folder.md)（網路資料夾）；做法參考 3D-Craft 的 ADR 1007

## 背景

`tauri.conf.json` 的 `security.csp` 原本是 `null`：萬一有不該有的程式碼混進頁面（例如套件被竄改、檔案內容被當成網頁執行），它可以執行任意文字、連到任何主機。CSP 讓 WebView2 只接受清單裡的來源。網頁版由靜態主機提供，不受本決定影響。

## 決定

### §1 頁面（`tauri.conf.json`）

預設全部拒絕，只開放程式真的用到的：

| 項目 | 允許 | 為什麼 |
|---|---|---|
| `script-src`、`worker-src`、`style-src` | `'self'` | 只有程式自己的檔案。頁面本身不執行 WebAssembly，不需要 `eval` |
| `img-src` | `'self' data:` | 塗彩視圖、草圖圖片、外形核對都以 `data:` 顯示 |
| `connect-src` | `http://ipc.localhost` | Tauri 在 Windows 的內部指令（網路資料夾、AI 控制） |
| | `ws://127.0.0.1:*` | AI 控制。埠由使用者決定，所以只能限制主機 |
| | jsdelivr 的兩個字型資料夾 | `fontManager.ts` 取中文字型，只開到資料夾，不開整個主機 |
| `base-uri`、`form-action` | `'none'` | 沒有用到 |

- React 的 `style` 屬性經由 CSSOM 設定，不受 `style-src` 限制，所以不必放寬成 `'unsafe-inline'`，也不必關掉 Tauri 的 `dangerousDisableAssetCspModification`。

### §2 背景工作（`worker_csp.rs`）

Worker 不繼承頁面的政策，只看自己那個檔案的回應標頭，而 Tauri 只在 HTML 加標頭。因此視窗改由程式建立（`"create": false`），在每個腳本的回應加上政策：

- 載入 OCCT 的三個（`kernel`、`job`、`probe`）：允許 `'unsafe-eval'` 與讀取程式自己的檔案。OCCT 的綁定程式（embind）用 `new Function` 產生呼叫程式，拿掉就不能用。
- 其餘：只有程式自己的腳本，不能執行文字，也不能連線。新的 Worker 沒有列入清單時，預設得到嚴格的這一份。

### §3 守門

- `tests/phase5/desktop-csp.test.ts`：政策必須逐項等於清單；載入 OCCT 的 Worker、字型網址、工作表的 SVG 與政策互相核對。19 種改壞方式（改回 `null`、放寬、漏掉、拿掉標頭……）都會被抓到。
- `worker_csp.rs` 的 Rust 測試。
- `scripts/verify-desktop-csp.mjs`：操作打包好的程式，記錄頁面與所有 Worker 的違規，做完 11 項功能後再逐一嘗試 34 種不允許的來源。「Windows release package」流程會對安裝後的程式跑一次。

## 量到的結果

- 有政策：11 項功能全部通過，0 次違規；34 種不允許的來源全部被擋。
- 對照組（同一份程式，只把頁面政策改回 `null`）：11 項功能同樣做得完，只有「政策存在」的檢查失敗；頁面的 14 項嘗試都沒有被政策擋下，其中 `eval`、頁內腳本、事件屬性、讀取字型主機的其他檔案確實執行成功。第 15 項（送出表單）把頁面帶走，對照組到此為止。所以擋下來的是政策，不是腳本測不到。

## 限制

- **OCCT 的三個 Worker 仍能執行文字**；但它們不能連到別的主機。
- **CSP 管不到整頁跳轉**：把資料放在網址裡跳走，不在它的範圍。
- **開發模式沒有政策**：頁面由 Vite 提供，不經過 Tauri。只有打包後的程式才驗得到。
- **`opfsWrite` 的備用 Worker 在桌面版會被擋**：它是 `blob:`，只在瀏覽器沒有 `createWritable` 時使用（舊版 Safari）；WebView2 有，所以不為它開放。
- **沒有實際操作過**：系統的「另存新檔」對話框、真實網路資料夾、DWG 轉換、運動影片、舊版 WebView2。程式碼盤點沒有發現它們需要其他來源。

## 沒有做

- 3D-Craft 另外限制了外殼指令的權限（ACL）。CSP 不依賴它，本次不做；`capabilities/default.json` 維持 `core:default`。

## 順帶發現（與政策無關，隨後另行修正）

- 零件畫面測量時點到空白處，會被記成一個不存在的面，之後一直顯示「找不到要測量的元素」，直到按「清除」。剛匯入的 STL 第一次點選時網格還沒準備好，也會遇到。有沒有政策都一樣。
