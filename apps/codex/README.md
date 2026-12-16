# ChatFacet for Codex

Windows x64 · 0.2.1 · Codex desktop

1. 安装并登录 Windows 正式版 Codex。保存工作并完全退出 Codex（包括托盘）。
2. 运行安装程序并确认。以后从桌面的 **ChatFacet for Codex** 打开。
3. 标题栏的 **ChatFacet** 控制复制功能。在同一条助手回复内选中文字和公式，点 **复制到 Word**，切换到 Word 后按 **Ctrl+V**。

普通正文沿用粘贴处格式。H₂O、Br₃⁻ 等带上下标的文本会按科学文本处理。纯文本 H2O 不自动改写。公式需要可识别的源码或结构化标记。图片、代码块、跨回答选区不支持。转换失败时可按菜单提示另选文本回退。粘贴时请选择保留格式。

原 Codex 图标仍可用，从原图标启动时不会载入本工具。安装器不更改原有快捷方式。新入口会临时启用本机调试连接，同机程序可能访问该接口。仅在可信设备上使用。无需手工指定端口。开关只在当前页面内生效。

需要 Windows 10/11 x64、.NET Framework 4.8、Windows PowerShell 5.1、Appx 组件及可创建快捷方式的 Windows Script Host。适配基线为 OpenAI.Codex 26.1212.4238.0。客户端更新可能改变菜单或公式结构。安装包不含 Codex 或 Word。

更新前完全退出应用并运行新版安装器。卸载时退出应用，将桌面快捷方式和 %LOCALAPPDATA%\Programs\ChatFacet for Codex 目录移到回收站。原客户端数据保持不变。

## English

Install and sign in to Codex for Windows. Save work and exit Codex, including the tray. Run the installer, confirm, then start **ChatFacet for Codex** from the desktop. Select text in one assistant reply, click **复制到 Word** (Copy to Word) and paste with formatting. Toggle the feature from the title bar. The original shortcut starts Codex without ChatFacet.

The launcher enables a local debugging endpoint while Codex runs. Use only on a trusted computer. To remove, close the app and recycle the shortcut and the installation folder shown above.
