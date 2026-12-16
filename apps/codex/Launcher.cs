using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.WebSockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("ChatFacet for Codex")]
[assembly: AssemblyProduct("ChatFacet for Codex")]
[assembly: AssemblyVersion("0.2.1.0")]

internal static class Launcher {
    const string Family="OpenAI.Codex_2p2nqsd0c76g0";
    const string Title="ChatFacet for Codex";
    internal static readonly string Self=Assembly.GetExecutingAssembly().Location;
    static readonly string PS=Path.Combine(Environment.SystemDirectory,@"WindowsPowerShell\v1.0\powershell.exe");
    static string ErrorText(int code){
        switch(code){
          case 2: return "没有找到当前 Windows 账户安装的正式版 Codex。请先安装或更新 Codex 桌面版。";
          case 3: return "当前 Codex 安装包的入口与本版不兼容。";
          case 4: return "缺少 Windows PowerShell 或 Appx 组件，或系统策略限制使用。";
          case 5: return "Windows 未能启动 Codex 安装包中的程序，请检查应用控制策略。";
          case 6: return "此电脑需要 64 位 Windows 和 .NET Framework 4.8 或更高版本。";
          case 7: return "Codex 当前已在运行。请保存工作并从托盘完全退出，再使用 ChatFacet 打开。本次没有关闭或修改现有窗口。";
          default: return "启动时发生错误，退出码 "+code+"。";
        }
    }
    static void Info(string text){MessageBox.Show(text,Title,MessageBoxButtons.OK,MessageBoxIcon.Information);}
    static void Error(string text){MessageBox.Show(text,Title,MessageBoxButtons.OK,MessageBoxIcon.Warning);}
    static bool Busy(){
        int session=Process.GetCurrentProcess().SessionId;
        foreach(Process p in Process.GetProcessesByName("ChatGPT"))
            using(p){try{if(!p.HasExited && p.SessionId==session)return true;}catch(InvalidOperationException){}}
        return false;
    }
    // Only fixed PowerShell expressions. The launcher path is data in the child
    // environment, never interpolated as PowerShell source or shell arguments.
    internal static int CheckOrStart(bool launch) {
        if(!Environment.Is64BitOperatingSystem ||
           Convert.ToInt32(Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full","Release",0))<528040) return 6;
        if(!File.Exists(PS))return 4;
        string cmd=@"$ErrorActionPreference='Stop';try {
          $pkg=Get-AppxPackage -Name OpenAI.Codex | Where-Object {$_.PackageFamilyName -eq 'OpenAI.Codex_2p2nqsd0c76g0'} | Sort-Object Version -Descending | Select-Object -First 1
          if(!$pkg){exit 2}
          if(!(Test-Path -LiteralPath (Join-Path $pkg.InstallLocation 'app\ChatGPT.exe') -PathType Leaf)){exit 3}
          $manifest=Get-AppxPackageManifest -Package $pkg.PackageFullName
          if(!($manifest.Package.Applications.Application | Where-Object {$_.Id -eq 'App' -and ($_.Executable -replace '/','\') -ieq 'app\ChatGPT.exe'})){exit 3}
          $null=Get-Command Invoke-CommandInDesktopPackage -ErrorAction Stop
        }catch{exit 4}
        ";
        if(launch)cmd+=@"try{
          Invoke-CommandInDesktopPackage -PackageFamilyName $pkg.PackageFamilyName -AppId 'App' -Command $env:CHATFACET_ENTRY -Args '--package-child' -PreventBreakaway -ErrorAction Stop
        }catch{exit 5}
        ";
        cmd+="exit 0";
        var start=new ProcessStartInfo(PS,"-NoProfile -NonInteractive -Command \""+cmd+"\"");
        start.CreateNoWindow=true;start.UseShellExecute=false;
        start.EnvironmentVariables["CHATFACET_ENTRY"]=Self;
        using(var helper=Process.Start(start)){
            if(!helper.WaitForExit(30000))return 8;
            return helper.ExitCode;
        }
    }
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)] static extern int GetCurrentPackageFamilyName(ref int n,StringBuilder s);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)] static extern int GetCurrentPackagePath(ref int n,StringBuilder s);
    static int Packaged(){
        int n=512;var name=new StringBuilder(n);
        if(GetCurrentPackageFamilyName(ref n,name)!=0 || name.ToString()!=Family)return 3;
        n=32768;var path=new StringBuilder(n);
        if(GetCurrentPackagePath(ref n,path)!=0)return 3;
        string exe=Path.Combine(path.ToString(),@"app\ChatGPT.exe");
        if(!File.Exists(exe))return 3;
        bool owns;
        using(var mutex=new Mutex(true,@"Local\ChatFacet.Codex.Standalone.020",out owns)){
            if(!owns || Busy())return 7;
            var start=new ProcessStartInfo(exe,"--remote-debugging-address=127.0.0.1 --remote-debugging-port=0");
            start.WorkingDirectory=Path.GetDirectoryName(exe);start.UseShellExecute=false;
            start.EnvironmentVariables.Remove("CHATFACET_ENTRY");
            using(var app=Process.Start(start)){
                return Bridge.Monitor(app);
            }
        }
    }
    internal static void Install(string folder,string desktop) {
        string dest=Path.Combine(folder,"ChatFacet.exe");
        string linkPath=Path.Combine(desktop,Title+".lnk");
        Directory.CreateDirectory(folder);
        if(File.Exists(dest) && FileVersionInfo.GetVersionInfo(dest).ProductName!=Title)
            throw new IOException("安装目录存在同名的其他程序。请改用免安装版。");
        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic link=shell.CreateShortcut(linkPath);
        if(File.Exists(linkPath) && !String.Equals((string)link.TargetPath,dest,StringComparison.OrdinalIgnoreCase))
            throw new IOException("桌面已有指向其他程序的同名快捷方式，未覆盖。");
        using(var embedded=Assembly.GetExecutingAssembly().GetManifestResourceStream("program")){
            if(embedded==null)throw new IOException("安装文件不完整，请重新获取 ChatFacet-Setup.exe。");
            using(var file=new FileStream(dest,FileMode.Create,FileAccess.Write,FileShare.None))embedded.CopyTo(file);
        }
        link.TargetPath=dest;link.WorkingDirectory=folder;link.Arguments="";
        link.IconLocation=dest+",0";link.Description="启动 Codex 并加载 ChatFacet";link.Save();
        if(!File.Exists(dest)||!File.Exists(linkPath))throw new IOException("无法创建程序或桌面快捷方式。");
    }
    [STAThread] static int Main(string[] args){
        bool quiet=args.Length==1 && args[0]=="--check-only";
        try{
            if(quiet)return CheckOrStart(false);
            if(args.Length==1 && args[0]=="--licenses"){
                using(var sr=new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("notices"))){
                    using(var view=new Form()){
                        view.Text=Title+" · Third-party notices";view.Width=800;view.Height=640;
                        var box=new TextBox{Multiline=true,ReadOnly=true,ScrollBars=ScrollBars.Vertical,Dock=DockStyle.Fill};
                        box.Text=sr.ReadToEnd().Replace("\r\n","\n").Replace("\n","\r\n");view.Controls.Add(box);view.ShowDialog();
                    }
                }return 0;
            }
            if(args.Length==1 && args[0]=="--check"){
                int status=CheckOrStart(false);
                if(status==0)Info("基础环境检查通过。\n已找到正式版 Codex、.NET Framework 和 Windows 应用包启动组件。\n尚未启动 Codex，也未测试实时加载。");
                else Error(ErrorText(status));return status;
            }
            if(args.Length==1 && args[0]=="--package-child"){
                int code=Packaged();
                if(code!=0)Error(ErrorText(code));
                return code;
            }
            if(args.Length!=0)return 9;
            if(Array.IndexOf(Assembly.GetExecutingAssembly().GetManifestResourceNames(),"program")>=0){
                if(!Environment.Is64BitOperatingSystem || Convert.ToInt32(Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full","Release",0))<528040){Error(ErrorText(6));return 6;}
                string folder=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs",Title);
                if(MessageBox.Show("仅安装 ChatFacet 到当前账户，创建桌面快捷方式。\n\n"+folder+"\n\n从此快捷方式启动时会启用本机临时调试接口。仅在可信电脑上使用。\n安装不会启动或关闭 Codex。继续吗？",Title,MessageBoxButtons.OKCancel,MessageBoxIcon.Question)!=DialogResult.OK)return 0;
                Install(folder,Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory));
                Info("安装完成。请保存工作并完全退出 Codex。\n以后双击桌面的 ChatFacet for Codex，选中回答后点「复制到 Word」。");return 0;
            }
            if(Busy()){Error(ErrorText(7));return 7;}
            int result=CheckOrStart(true);
            if(result!=0)Error(ErrorText(result));
            return result;
        }catch(Exception e){
            if(!quiet)Error("操作未完成。\n"+e.GetBaseException().Message);
            return 10;
        }
    }
}
