# ChatFacet for Antigravity

Windows x64 · 0.4.9 · Antigravity

1. 保存工作并完全退出 Antigravity。运行安装程序，点击「安装」或「更新 / 修复」。
2. 双击桌面的 **ChatFacet for Antigravity**。进入左侧 **ChatFacet → 框内划词**，开启 **复制到 Word**。
3. 选中一段回复，点击 **复制到 Word**，再在 Word 中粘贴。请保留富文本格式。

首次安装时复制和翻译开关均关闭。升级会沿用原设置。旧版 SciFacet 的内部注册名 scifacet-native 保持不变。遇到重复工具条时，请确认是否同时启用了其他划词扩展。

桌面快捷方式适用于默认安装位置。若安装在其他位置，请为 Antigravity.exe 新建快捷方式，在「目标」路径的右引号后加一个空格和以下参数。

~~~
--remote-debugging-address=127.0.0.1 --remote-debugging-port=0
~~~

此入口启用临时本机调试连接。同机程序可能访问该接口，请仅在可信设备上使用。安装器不会结束正在运行的客户端。软件包内置 Node.js，安装时无需下载依赖。

复制在本机处理。翻译、润色、总结与解释使用 NextAI Translator 配置，调用时会把选区内容发送给所选服务。无需翻译时可保持关闭。

再次运行安装器，点击「卸载」并确认，然后将本版桌面快捷方式移至回收站。设置和旧版插件备份保留在本机。

## English

Save work and exit Antigravity. Run the installer and choose 安装 (Install). Start **ChatFacet for Antigravity** from the desktop. In **ChatFacet → 框内划词**, enable **复制到 Word** (Copy to Word). Select a reply, choose that action and paste into Word with formatting.

The shortcut enables local debugging. Use only on a trusted device. For a custom install location, append the flags above to a separate shortcut. Translation is optional and sends the selection to the service configured in NextAI Translator. Run the installer again and choose 卸载 (Uninstall), then recycle the shortcut. Settings and backups are retained.
