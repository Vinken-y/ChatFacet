# ChatFacet

English · [简体中文](README.zh-CN.md)　|　[Privacy](PRIVACY.md) · [Changes](CHANGELOG.md) · [Build and test](CONTRIBUTING.md)

Copy text and equations from AI conversations into Microsoft Word. Scientific labels retain their subscripts and superscripts. Supported equations become editable Word math.

## Download for your platform

| Platform | Download | First use |
| --- | --- | --- |
| Chrome / Edge | **[Browser 1.7.1 · ZIP](https://github.com/Vinken-y/ChatFacet/releases/download/browser-v1.7.1/ChatFacet-Browser-1.7.1.zip)** | Extract the ZIP. Enable developer mode on the extensions page, choose **Load unpacked**, then select the folder containing manifest.json. [Browser guide](apps/browser/README.md) |
| Codex desktop | **[Codex 0.2.1 · EXE](https://github.com/Vinken-y/ChatFacet/releases/download/codex-v0.2.1/ChatFacet-Codex-Setup-0.2.1-win-x64.exe)** | Run the installer. Start **ChatFacet for Codex** from the desktop. The title bar switch controls copying. [Codex guide](apps/codex/README.md) |
| Antigravity desktop | **[Antigravity 0.4.9 · EXE](https://github.com/Vinken-y/ChatFacet/releases/download/antigravity-v0.4.9/ChatFacet-Antigravity-Setup-0.4.9-win-x64.exe)** | Install and open **ChatFacet for Antigravity**. Under **ChatFacet → 框内划词**, turn on **复制到 Word**. [Antigravity guide](apps/antigravity/README.md) |

Desktop installers target Windows 10/11 x64 with .NET Framework 4.8. Install the client first, save work and exit it fully. Setup runs for the current user and leaves running clients open. Desktop controls use Chinese labels. Both installers are unsigned. Compare SHA-256 with the corresponding [release](https://github.com/Vinken-y/ChatFacet/releases).

## Copy to Word

![Select part of one reply, choose Copy to Word and paste with formatting](docs/copy-en.svg)

Select a passage containing a label such as H₂O, an ion such as SO₄²⁻ or a fraction. Choose **Copy to Word** (复制到 Word), then press **Ctrl+V** in Word. Keep rich formatting when pasting. If the result is plain text, check the paste options and the source markup. Equations in images cannot be converted.

- **Browser** supports ChatGPT, Claude, DeepSeek, Gemini and Microsoft Copilot. ChatGPT and Gemini have separate font and bold color settings.
- **Codex** accepts selections within one assistant reply. The original client shortcut remains available.
- **Antigravity** retains existing SciFacet settings and registration. Font controls, bold color and optional NextAI translation are available. Translation starts disabled and sends selected text to the configured service when invoked.

## Runtime and privacy

Copying and formula conversion run locally. The desktop shortcuts enable temporary debugging on a local endpoint with an automatically assigned port. Other local processes may access it. Use a trusted device. Client updates can affect menu placement and equation recognition.

ChatFacet is an independent third-party project. Client applications and Microsoft Word are distributed separately. [Security](SECURITY.md) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [MIT](LICENSE)
