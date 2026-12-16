using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using Map = System.Collections.Generic.Dictionary<string,object>;

internal sealed class Installer {
    const string Id = "scifacet-native";
    const string Side = Id + "/native";
    const string Receipt = ".scifacet-install.json";
    readonly string home, cfg, plugins, data, target, config;
    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 16777216 };
    static readonly Encoding Utf8 = new UTF8Encoding(false,true);
    public string Target { get { return target; } }
    public bool Installed { get { return Directory.Exists(target); } }
    public string Backup { get; private set; }

    public Installer(string profile) {
        home = Path.GetFullPath(profile);
        cfg = Path.Combine(home, ".gemini", "config");
        config = Path.Combine(cfg, "config.json");
        plugins = Path.Combine(cfg, "plugins");
        target = Path.Combine(plugins, Id);
        data = Path.Combine(home, ".gemini", "antigravity", "plugin_data", Id);
    }
    static void Require(bool condition, string why) {
        if (!condition) throw new InvalidOperationException(why);
    }
    void CheckPath(string file) {
        for (string p=file; p!=null && !String.Equals(p,home,StringComparison.OrdinalIgnoreCase); p=Path.GetDirectoryName(p)) {
            try {
                Require((File.GetAttributes(p) & FileAttributes.ReparsePoint)==0, "检测到目录链接，已停止操作。请检查 "+p);
            } catch (FileNotFoundException) {} catch (DirectoryNotFoundException) {}
        }
    }
    static string Digest(Stream input) {
        using (var sha=SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(input)).Replace("-","").ToLowerInvariant();
    }
    static Stream Payload() {
        var s=Assembly.GetExecutingAssembly().GetManifestResourceStream("payload");
        Require(s!=null,"安装包资源缺失。");
        if (Digest(s)!=Build.Digest) { s.Dispose(); throw new InvalidDataException("安装包校验失败，请重新获取安装器。"); }
        s.Position=0;
        return s;
    }
    public static void Verify() {
        using (var stream=Payload())
        using (var z=new ZipArchive(stream,ZipArchiveMode.Read))
            Require(z.Entries.Count==Build.Files && z.GetEntry("runtime/node.exe")!=null && z.GetEntry("core/clipboard-win64.exe")!=null,"安装包不完整。");
    }
    static void Extract(string stage, Action<int,string> report) {
        string root=Path.GetFullPath(stage)+Path.DirectorySeparatorChar;
        using (var stream=Payload())
        using (var z=new ZipArchive(stream, ZipArchiveMode.Read)) {
            Require(z.Entries.Count==Build.Files,"安装包文件数不符。");
            int n=0;
            foreach (var entry in z.Entries) {
                var path=Path.GetFullPath(Path.Combine(root,entry.FullName));
                Require(path.StartsWith(root,StringComparison.OrdinalIgnoreCase) && !entry.FullName.Contains(":"),"安装包路径异常。");
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                using (var input=entry.Open())
                using (var output=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
                    input.CopyTo(output);
                    Require(output.Length==entry.Length,"文件长度校验失败。");
                }
                if (++n%100==0) report(8+n*66/Build.Files,"正在展开插件文件    "+n+" / "+Build.Files);
            }
        }
    }
    Map Read(string file, string content) {
        try {
            var obj=json.DeserializeObject(content) as Map;
            if (obj!=null) return obj;
        } catch (Exception) {}
        throw new InvalidDataException("无法读取 JSON，未覆盖原文件。请检查 "+file);
    }
    static Map Section(Map parent,string key) {
        object value;
        if (!parent.TryGetValue(key,out value) || value==null) parent[key]=value=new Map();
        Require(value is Map,"AGY 配置项格式异常，已停止操作。请检查 "+key);
        return (Map)value;
    }
    string Configure(string previous,bool remove) {
        var root=previous==null ? new Map() : Read(config,previous);
        bool changed=false;
        foreach (string key in new[]{"plugins","sidecars"}) {
            if (remove && !root.ContainsKey(key)) continue;
            var entries=Section(root,key);
            string name=key=="plugins" ? Id : Side;
            if (remove) changed|=entries.Remove(name);
            else {
                var item=Section(entries,name);
                object enabled;
                if (!item.TryGetValue("enabled",out enabled) || !true.Equals(enabled)) {
                    item["enabled"]=true; changed=true;
                }
            }
        }
        return changed ? json.Serialize(root)+Environment.NewLine : previous;
    }
    static string Current(string path) {
        return File.Exists(path) ? File.ReadAllText(path,Utf8) : null;
    }
    void Register(string stage) {
        string node=Path.Combine(target,"runtime","node.exe");
        string side=Path.Combine(stage,"sidecars","native","sidecar.json");
        var desc=Read(side,Current(side));
        desc["command"]=node;
        File.WriteAllText(side,json.Serialize(desc),Utf8);
        var command=new {command=node,args=new[]{Path.Combine(target,"lib","mcp.mjs")}};
        File.WriteAllText(Path.Combine(stage,"mcp_config.json"),json.Serialize(new {mcpServers=new Map{{Id,command}}}),Utf8);
        File.WriteAllText(Path.Combine(stage,Receipt),json.Serialize(new {name=Id,version=Build.Version,packageSha256=Build.Digest}),Utf8);
    }
    static void SmokeTest(string stage) {
        var script="import './lib/actions.mjs'; import './ui/native.js'; import './lib/cdp.mjs'; import './lib/web-ui.mjs'; import '@modelcontextprotocol/sdk/server/mcp.js'; import 'zod';";
        var psi=new ProcessStartInfo(Path.Combine(stage,"runtime","node.exe"),"--input-type=module -e \""+script+"\"") {
            UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=stage,RedirectStandardError=true
        };
        psi.EnvironmentVariables.Remove("NODE_OPTIONS");
        psi.EnvironmentVariables.Remove("NODE_PATH");
        using (Process p=Process.Start(psi)) {
            p.BeginErrorReadLine();
            if(!p.WaitForExit(30000)) { p.Kill(); p.WaitForExit(); throw new TimeoutException("插件自检超时。"); }
            Require(p.ExitCode==0,"内置 Node.js 未通过插件加载自检，已停止安装。");
        }
    }
    bool Owned() {
        Require(!File.Exists(target),"安装目录被同名文件占用。");
        if(!Installed) return false;
        string receipt=Path.Combine(target,Receipt);
        CheckPath(receipt);
        Require(File.Exists(receipt),"同名目录缺少 ChatFacet 安装记录，已保留原目录。");
        var record=Read(receipt,Current(receipt));
        object id,version;
        Version v;
        Require(record.TryGetValue("name",out id) && Id.Equals(id),"无法确认同名目录的归属，已停止操作。");
        if (record.TryGetValue("version",out version) && Version.TryParse(version as string,out v))
            Require(v<=new Version(Build.Version),"已安装更高版本，请使用对应版本的安装器。");
        return true;
    }
    public string Run(bool remove, Action<int,string> report) {
        using(var mutex=new Mutex(false,@"Local\SciFacetSetup-"+Digest(new MemoryStream(Utf8.GetBytes(home.ToUpperInvariant()))))) {
            bool held=false;
            try {
                try { held=mutex.WaitOne(0); } catch(AbandonedMutexException) { held=true; }
                Require(held,"已有一个安装器正在运行。");
                return Apply(remove,report);
            } finally { if(held) mutex.ReleaseMutex(); }
        }
    }
    string Apply(bool remove,Action<int,string> report) {
        report(2,"正在检查安装环境");
        Require(Environment.Is64BitOperatingSystem,"需要 64 位 Windows。");
        string archives=Path.Combine(data,"backups");
        CheckPath(target); CheckPath(archives); CheckPath(config);
        Require(!File.Exists(Path.Combine(plugins,".scifacet-native-install.lock")),"本地安装脚本正在运行或留有锁文件。");
        bool existing=Owned();
        if(remove && !existing) return "未检测到已安装的 ChatFacet。";
        Require(!Directory.Exists(config),"AGY 配置路径是目录，无法写入。");
        string before=Current(config);
        string after=Configure(before,remove);
        Directory.CreateDirectory(plugins);
        Directory.CreateDirectory(data);
        string token=Guid.NewGuid().ToString("N");
        // Keep the longest dependency paths below the .NET Framework path
        // limit without staging under AGY's live plugin discovery directory.
        string stage=Path.Combine(home,".gemini",".sf-"+token.Substring(0,16));
        string swap=Path.Combine(cfg,".scifacet-"+token+".tmp");
        string backup=Path.Combine(archives,"sf-"+token.Substring(0,16));
        if(!remove) {
            report(5,"正在校验离线安装包");
            Require(!Directory.Exists(stage),"临时目录已存在，请重试。");
            Directory.CreateDirectory(stage);
            Extract(stage,report);
            Register(stage);
            report(79,"正在验证内置运行环境与插件模块");
            SmokeTest(stage);
        }
        if(before!=after) {
            using(var f=new FileStream(swap,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
                byte[] bytes=Utf8.GetBytes(after);
                f.Write(bytes,0,bytes.Length); f.Flush(true);
            }
        }
        report(90,"正在更新当前用户的插件配置");
        bool archived=false, activated=false;
        try {
            Require(Owned()==existing && Current(config)==before,"安装期间 AGY 配置发生变化，请重新运行。");
            if(existing) {
                Directory.CreateDirectory(archives);
                try { Directory.Move(target,backup); }
                catch(IOException) { throw new IOException("原插件目录被占用或无法移动。请保存工作，完全退出 AGY 后重试。"); }
                archived=true;
            }
            if(!remove) { Directory.Move(stage,target); activated=true; }
            Require(Current(config)==before,"安装期间 AGY 配置发生变化，请重新运行。");
            if(before!=after) {
                if(before==null) File.Move(swap,config);
                else File.Replace(swap,config,null);
            }
        } catch(Exception original) {
            try {
                if(activated) Directory.Move(target,stage);
                if(archived) Directory.Move(backup,target);
            } catch(Exception rollback) {
                throw new IOException(original.Message+" 回退未完成。请检查 "+backup+" 和 "+stage+"。"+rollback.Message);
            }
            throw;
        }
        if(archived) Backup=backup;
        return remove ? "已卸载 ChatFacet。设置和原插件备份已保留。" : "安装完成。请在手头任务结束后重新打开 AGY。";
    }
}
