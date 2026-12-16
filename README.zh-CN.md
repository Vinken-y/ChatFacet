# ChatFacet

[English](README.md) · 简体中文　|　[隐私说明](PRIVACY.md) · [更新记录](CHANGELOG.md) · [源码与测试](CONTRIBUTING.md)

从 AI 对话中选中文字和公式，复制到 Microsoft Word。带上下标的科学文本保留上下标，可识别的数学公式转换为可编辑公式。

## 选择使用平台

| 平台 | 下载 | 首次使用 |
| --- | --- | --- |
| Chrome / Edge | **[浏览器版 1.7.1 · ZIP](https://github.com/Vinken-y/ChatFacet/releases/download/browser-v1.7.1/ChatFacet-Browser-1.7.1.zip)** | 解压，在扩展管理页打开开发者模式，选择「加载已解压的扩展程序」并选中含 manifest.json 的目录。[安装与使用](apps/browser/README.zh-CN.md) |
| Codex 桌面版 | **[Codex 0.2.1 · EXE](https://github.com/Vinken-y/ChatFacet/releases/download/codex-v0.2.1/ChatFacet-Codex-Setup-0.2.1-win-x64.exe)** | 运行安装器，以后双击桌面的 **ChatFacet for Codex**。标题栏可开关复制功能。[使用说明](apps/codex/README.md) |
| Antigravity 桌面版 | **[Antigravity 0.4.9 · EXE](https://github.com/Vinken-y/ChatFacet/releases/download/antigravity-v0.4.9/ChatFacet-Antigravity-Setup-0.4.9-win-x64.exe)** | 安装后双击 **ChatFacet for Antigravity**，在左侧 **ChatFacet → 框内划词** 开启 **复制到 Word**。[使用说明](apps/antigravity/README.md) |

桌面版适用于 Windows 10/11 x64 和 .NET Framework 4.8。请先安装对应客户端，保存工作并完全退出。安装器使用当前账户，不会关闭正在运行的客户端。两个安装器均未签名，下载后可对照 [发布页](https://github.com/Vinken-y/ChatFacet/releases) 中对应版本的 SHA-256 校验值。

## 复制到 Word

![选中一条回复中的内容，点击复制到 Word，在 Word 中保留格式粘贴](docs/copy-zh.svg)

以 H₂O、SO₄²⁻ 和分式为例。将光标放在 Word 文档中按 **Ctrl+V**，保留富文本格式。如果粘贴后只有普通字符，请检查粘贴选项与公式来源。图片中的公式无法直接转换。

- **浏览器**支持 ChatGPT、Claude、DeepSeek、Gemini 和 Microsoft Copilot。ChatGPT 与 Gemini 可分别设置字体和加粗文字颜色。
- **Codex** 使用同一条助手回复内的选区。原始快捷方式仍可单独使用。
- **Antigravity** 保留原 SciFacet 的设置和注册名。支持字体、粗体着色和可选的 NextAI 翻译。翻译默认关闭，主动调用时会将选区发送给配置的服务。

## 运行范围

复制与公式转换在本机完成。桌面快捷方式启动客户端时会启用临时本机调试接口，端口自动分配，同机进程可能访问该接口。请仅在可信设备上使用。客户端更新可能影响菜单定位及公式识别。

ChatFacet 为独立第三方项目。安装包不含 AI 客户端或 Microsoft Word。[安全报告](SECURITY.md) · [第三方许可](THIRD_PARTY_NOTICES.md) · [MIT](LICENSE)
