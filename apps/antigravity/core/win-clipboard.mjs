import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);

/**
 * Builds a Windows CF_HTML UTF-8 byte-accurate payload.
 * Spec: https://learn.microsoft.com/en-us/windows/win32/dataxchg/html-clipboard-format
 */
export function buildCfHtmlBytes(htmlDocument) {
  const html = String(htmlDocument || "");
  const body = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  const bodyStart = body ? body.index + body[0].indexOf(">") + 1 : 0;
  const fragment = body ? body[1] : html;
  const prefix = (body ? html.slice(0, bodyStart) :
    '<!doctype html><html><head><meta charset="utf-8"></head><body>') + "<!--StartFragment-->";
  const suffix = "<!--EndFragment-->" + (body ? html.slice(bodyStart + fragment.length) : "</body></html>");
  const wrapped = prefix + fragment + suffix;

  const headerTemplate =
    "Version:0.9\r\n" +
    "StartHTML:0000000000\r\n" +
    "EndHTML:0000000000\r\n" +
    "StartFragment:0000000000\r\n" +
    "EndFragment:0000000000\r\n";

  const headerByteLength = Buffer.byteLength(headerTemplate, "utf8");
  const startHtml = headerByteLength;
  const htmlBytes = Buffer.from(wrapped, "utf8");
  const endHtml = startHtml + htmlBytes.length;
  const startFragment = startHtml + Buffer.byteLength(prefix, "utf8");
  const endFragment = startFragment + Buffer.byteLength(fragment, "utf8");

  const pad = (n) => String(n).padStart(10, "0");
  const header =
    "Version:0.9\r\n" +
    `StartHTML:${pad(startHtml)}\r\n` +
    `EndHTML:${pad(endHtml)}\r\n` +
    `StartFragment:${pad(startFragment)}\r\n` +
    `EndFragment:${pad(endFragment)}\r\n`;

  return Buffer.concat([Buffer.from(header, "utf8"), htmlBytes]);
}

const CLIPBOARD_PS = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -ReferencedAssemblies System.Windows.Forms -TypeDefinition @"
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

public static class ChatFacetClipboard {
    private const uint UnicodeText = 13;
    private const int MaxBytes = 16 * 1024 * 1024;
    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool OpenClipboard(IntPtr owner);
    [DllImport("user32.dll")]
    private static extern bool CloseClipboard();
    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool EmptyClipboard();
    [DllImport("user32.dll")]
    private static extern uint GetClipboardSequenceNumber();
    [DllImport("user32.dll")]
    private static extern IntPtr GetClipboardData(uint format);
    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr SetClipboardData(uint format, IntPtr data);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern uint RegisterClipboardFormat(string name);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr GlobalAlloc(uint flags, UIntPtr bytes);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr GlobalLock(IntPtr handle);
    [DllImport("kernel32.dll")]
    private static extern bool GlobalUnlock(IntPtr handle);
    [DllImport("kernel32.dll")]
    private static extern UIntPtr GlobalSize(IntPtr handle);
    [DllImport("kernel32.dll")]
    private static extern IntPtr GlobalFree(IntPtr handle);

    private static void Open(IntPtr owner) {
        for (int i = 0; i < 12; i++) {
            if (OpenClipboard(owner)) return;
            Thread.Sleep(20);
        }
        throw new Win32Exception(Marshal.GetLastWin32Error());
    }

    private static byte[] Read(uint format) {
        IntPtr handle = GetClipboardData(format);
        if (handle == IntPtr.Zero) return new byte[0];
        ulong length = GlobalSize(handle).ToUInt64();
        if (length > MaxBytes) throw new InvalidOperationException("Clipboard selection is too large.");
        byte[] bytes = new byte[(int)length];
        IntPtr pointer = GlobalLock(handle);
        if (pointer == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
        try { Marshal.Copy(pointer, bytes, 0, bytes.Length); }
        finally { GlobalUnlock(handle); }
        return bytes;
    }

    public static string[] ReadTextAndHtml() {
        uint htmlFormat = RegisterClipboardFormat("HTML Format");
        Open(IntPtr.Zero);
        try {
            byte[] html = Read(htmlFormat);
            byte[] text = Read(UnicodeText);
            int end = Array.IndexOf<byte>(html, 0);
            return new string[] {
                Encoding.UTF8.GetString(html, 0, end < 0 ? html.Length : end),
                Encoding.Unicode.GetString(text).Split((char)0)[0],
                GetClipboardSequenceNumber().ToString()
            };
        } finally { CloseClipboard(); }
    }

    private static IntPtr Allocate(byte[] bytes) {
        IntPtr handle = GlobalAlloc(2, (UIntPtr)bytes.Length);
        if (handle == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
        IntPtr pointer = GlobalLock(handle);
        if (pointer == IntPtr.Zero) {
            GlobalFree(handle);
            throw new Win32Exception(Marshal.GetLastWin32Error());
        }
        try { Marshal.Copy(bytes, 0, pointer, bytes.Length); }
        finally { GlobalUnlock(handle); }
        return handle;
    }

    public static bool Write(string cfHtml, string text, uint? expectedSequence) {
        uint htmlFormat = RegisterClipboardFormat("HTML Format");
        if (htmlFormat == 0) throw new Win32Exception(Marshal.GetLastWin32Error());
        IntPtr htmlHandle = IntPtr.Zero;
        IntPtr textHandle = IntPtr.Zero;
        NativeWindow owner = new NativeWindow();
        try {
            owner.CreateHandle(new CreateParams());
            textHandle = Allocate(Encoding.Unicode.GetBytes(text + "\0"));
            if (!String.IsNullOrEmpty(cfHtml))
                htmlHandle = Allocate(Encoding.UTF8.GetBytes(cfHtml + "\0"));

            Open(owner.Handle);
            try {
                if (expectedSequence.HasValue && GetClipboardSequenceNumber() != expectedSequence.Value)
                    return false;
                if (!EmptyClipboard()) throw new Win32Exception(Marshal.GetLastWin32Error());
                if (SetClipboardData(UnicodeText, textHandle) == IntPtr.Zero)
                    throw new Win32Exception(Marshal.GetLastWin32Error());
                textHandle = IntPtr.Zero;
                if (htmlHandle != IntPtr.Zero) {
                    if (SetClipboardData(htmlFormat, htmlHandle) == IntPtr.Zero)
                        throw new Win32Exception(Marshal.GetLastWin32Error());
                    htmlHandle = IntPtr.Zero;
                }
                return true;
            } finally { CloseClipboard(); }
        } finally {
            if (htmlHandle != IntPtr.Zero) GlobalFree(htmlHandle);
            if (textHandle != IntPtr.Zero) GlobalFree(textHandle);
            owner.DestroyHandle();
        }
    }
}
"@
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
`;

function clipboardArgs(script) {
  const encoded = Buffer.from(CLIPBOARD_PS + "\n" + script, "utf16le").toString("base64");
  return ["-NoProfile", "-NonInteractive", "-STA", "-EncodedCommand", encoded];
}

const nativeWriter = fileURLToPath(new URL("./clipboard-win64.exe", import.meta.url));

export function nativeClipboardChunks(text, rich, expectedSequence) {
  const unicode = Buffer.from(text, "utf16le");
  const header = Buffer.alloc(16);
  header.writeUInt32LE(unicode.length, 0);
  header.writeUInt32LE(rich.length, 4);
  if (expectedSequence != null) {
    header.writeUInt32LE(1, 8);
    header.writeUInt32LE(expectedSequence, 12);
  }
  return [header, unicode, rich];
}

// All payload bytes travel via stdin, never a file or command-line argument.
export async function writeWordClipboard({ html, plainText, expectedSequence }) {
  const rich = html ? buildCfHtmlBytes(html) : Buffer.alloc(0);
  const text = String(plainText ?? "");
  if (process.platform === "win32" && process.arch === "x64") {
    try {
      return await runWriter(nativeWriter, [], nativeClipboardChunks(text, rich, expectedSequence));
    } catch (error) {
      // Only fall back if no writer ran. Never repeat a partial write.
      if (error.code !== "ENOENT") throw error;
    }
  }
  const args = clipboardArgs(`
    $request = [Console]::In.ReadToEnd() | ConvertFrom-Json
    if ($null -eq $request) { throw "Missing clipboard payload." }
    if (-not [ChatFacetClipboard]::Write([string]$request.html, [string]$request.text, $request.expectedSequence)) {
        exit 3
    }
  `);
  const payload = JSON.stringify({ html: rich.toString("utf8"), text, expectedSequence: expectedSequence ?? null });
  return runWriter("powershell.exe", args, [payload]);
}

function runWriter(exe, args, chunks) {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { windowsHide: true, stdio: ["pipe", "ignore", "ignore"] });
    const deadline = setTimeout(() => {
      child.kill();
      reject(new Error("Writing the Windows clipboard timed out."));
    }, 10000);
    child.once("error", (error) => { clearTimeout(deadline); reject(error); });
    child.once("close", (code) => {
      clearTimeout(deadline);
      if (code === 0) resolve();
      else reject(new Error(code === 3 ? "The clipboard has changed." : "Could not write the Windows clipboard."));
    });
    child.stdin.on("error", (error) => { clearTimeout(deadline); reject(error); });
    for (const chunk of chunks) child.stdin.write(chunk);
    child.stdin.end();
  });
}

/**
 * Extracts the exact UTF-8 byte range from CF_HTML. Older producers also use comment markers.
 */
export function extractCfHtmlFragment(cfHtml) {
  if (!cfHtml) return "";
  const header = cfHtml.slice(0, 4096).split(/<(?=[a-z!])/i, 1)[0];
  const start = Number(header.match(/^StartFragment:[ \t]*(-?\d+)/mi)?.[1]);
  const end = Number(header.match(/^EndFragment:[ \t]*(-?\d+)/mi)?.[1]);
  if (Number.isInteger(start) && Number.isInteger(end) && start > 0 && end >= start) {
    const bytes = Buffer.from(cfHtml, "utf8");
    if (end <= bytes.length) return bytes.subarray(start, end).toString("utf8");
  }

  const startMarker = /<!--\s*StartFragment\s*-->/i.exec(cfHtml);
  const endMarker = /<!--\s*EndFragment\s*-->/i.exec(cfHtml);
  if (startMarker && endMarker && endMarker.index > startMarker.index) {
    return cfHtml.slice(startMarker.index + startMarker[0].length, endMarker.index);
  }
  if (/^Version:[\d.]+/i.test(cfHtml)) return "";
  return cfHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? cfHtml;
}

/**
 * Reads plain Unicode text from the Windows clipboard.
 */
export async function readClipboardText() {
  const { text } = await readClipboardHtmlAndText();
  return text;
}

/**
 * Reads both CF_HTML fragment (if present) and CF_UNICODETEXT from the Windows clipboard.
 */
export async function readClipboardHtmlAndText() {
  const args = clipboardArgs(`
    $clip = [ChatFacetClipboard]::ReadTextAndHtml()
    @{ text = $clip[1]; html = $clip[0]; sequence = [uint32]$clip[2] } |
        ConvertTo-Json -Compress | ForEach-Object { [Console]::Out.Write($_) }
  `);
  const { stdout } = await execFileAsync("powershell.exe", args, {
    windowsHide: true, timeout: 10000, maxBuffer: 48 * 1024 * 1024
  });
  const { text, html, sequence } = JSON.parse(stdout);
  return { text, html, htmlFragment: extractCfHtmlFragment(html), sequence };
}
