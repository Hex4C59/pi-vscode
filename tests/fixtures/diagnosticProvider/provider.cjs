// 桌面测试的诊断提供方：前四行各报告单一等级，第五行倒序报告四个等级。
const vscode = require("vscode");
exports.activate = (context) => {
  const collection = vscode.languages.createDiagnosticCollection("fixture-levels");
  const publish = (doc) => {
    if (!doc.fileName.endsWith("diagnostic-levels.txt")) return;
    const diagnostics = [];
    for (const severity of [3, 2, 1, 0]) {
      for (const line of [severity, 4]) {
        diagnostics.push(new vscode.Diagnostic(doc.lineAt(line).range, "请检查此表达式", severity));
      }
    }
    collection.set(doc.uri, diagnostics);
  };
  context.subscriptions.push(collection, vscode.workspace.onDidOpenTextDocument(publish));
  vscode.workspace.textDocuments.forEach(publish);
};
