// 页面 HTML：给 React 一个挂载点，并限定脚本、样式和图片的来源。
import type { Uri, Webview } from "vscode";
import { getLanguage, t } from "../../shared/i18n";

/** 用 CSP 限定资源来源；样式与脚本只能来自扩展自己的资源根目录。 */
export function chatHtml(webview: Webview, cssFile: Uri, jsFile: Uri) {
  const css = webview.asWebviewUri(cssFile).toString();
  const js = webview.asWebviewUri(jsFile).toString();
  return `<!DOCTYPE html>
<html lang="${getLanguage()}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src ${webview.cspSource}; img-src ${webview.cspSource} data:;">
  <link rel="stylesheet" href="${css}">
  <script defer src="${js}"></script>
  <title>Pi</title>
</head>
<body>
  <div id="root"></div>
  <div id="pi-startup" role="status" aria-label="${t("正在连接 Pi")}">
    <span class="startup-mark" aria-hidden="true"></span>
  </div>
</body>
</html>`;
}
