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
using Map=System.Collections.Generic.Dictionary<string,object>;

internal static class Bridge {
    static readonly JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=2097152,RecursionLimit=32};
    const string Site="app://-/index.html";
    const string Probe="(()=>{if(location.href.split(/[?#]/)[0]!=='app://-/index.html')return 'skip';if(globalThis.__localCodexWordCopy)return document.querySelector('button[data-chatfacet-toggle]')?'attached':'waiting';return document.querySelector('#application-menu-trigger-help-menu,[data-app-action-timeline-scroll]')?'ready':'waiting'})()";
    [DllImport("iphlpapi.dll")] static extern uint GetExtendedTcpTable(IntPtr table,ref int bytes,bool order,int family,int kind,uint reserved);
    // TCP_TABLE_OWNER_PID_LISTENER, IPv4 only. No port file or user profile needed.
    internal static List<int> Ports(int owner) {
        var result=new List<int>();
        int bytes=0;GetExtendedTcpTable(IntPtr.Zero,ref bytes,false,2,3,0);
        if(bytes<4 || bytes>16777216)return result;
        var table=Marshal.AllocHGlobal(bytes);
        try{
          if(GetExtendedTcpTable(table,ref bytes,false,2,3,0)!=0)return result;
          int count=Marshal.ReadInt32(table);
          for(int i=0;i<count && i<(bytes-4)/24;i++){
            int row=4+24*i;
            if(Marshal.ReadInt32(table,row+20)!=owner || Marshal.ReadInt32(table,row+4)!=0x0100007f)continue;
            result.Add(256*Marshal.ReadByte(table,row+8)+Marshal.ReadByte(table,row+9));
          }
          return result;
        }finally{Marshal.FreeHGlobal(table);}
    }
    static object Get(int port,string route){
        var req=(HttpWebRequest)WebRequest.Create("http://127.0.0.1:"+port+route);
        req.Proxy=null; req.AllowAutoRedirect=false;req.Timeout=1400;req.ReadWriteTimeout=1400;
        using(var response=(HttpWebResponse)req.GetResponse()){
            if(response.StatusCode!=HttpStatusCode.OK)throw new IOException();
            using(var sr=new StreamReader(response.GetResponseStream(),Encoding.UTF8)){
                var buf=new char[4096];var sb=new StringBuilder();int got;
                while((got=sr.Read(buf,0,buf.Length))>0){if(sb.Length+got>2097152)throw new IOException();sb.Append(buf,0,got);}
                return json.DeserializeObject(sb.ToString());
            }
        }
    }
    internal static string Bundle(){
        using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("payload"))
        using(var zip=new GZipStream(stream,CompressionMode.Decompress))
        using(var sr=new StreamReader(zip,Encoding.UTF8))return sr.ReadToEnd();
    }
    static string Field(Map obj,string k){
        object v;return obj!=null&&obj.TryGetValue(k,out v)?v as string:null;
    }
    static string Eval(ClientWebSocket socket,int id,string source,CancellationToken ct){
        var request=new {id=id,method="Runtime.evaluate",@params=new {expression=source,returnByValue=true,silent=true}};
        var bytes=Encoding.UTF8.GetBytes(json.Serialize(request));
        socket.SendAsync(new ArraySegment<byte>(bytes),WebSocketMessageType.Text,true,ct).GetAwaiter().GetResult();
        var buf=new byte[8192];
        while(!ct.IsCancellationRequested){
            using(var mem=new MemoryStream()){
                WebSocketReceiveResult reply;
                do{
                    reply=socket.ReceiveAsync(new ArraySegment<byte>(buf),ct).GetAwaiter().GetResult();
                    if(reply.MessageType!=WebSocketMessageType.Text || mem.Length+reply.Count>262144)throw new IOException();
                    mem.Write(buf,0,reply.Count);
                }while(!reply.EndOfMessage);
                var msg=(Map)json.DeserializeObject(Encoding.UTF8.GetString(mem.ToArray()));
                if(!msg.ContainsKey("id") || Convert.ToInt32(msg["id"])!=id)continue;
                var result=(Map)msg["result"];
                if(result.ContainsKey("exceptionDetails"))throw new IOException();
                return Field((Map)result["result"],"value");
            }
        }
        throw new TimeoutException();
    }
    static bool Attach(string url){
        using(var socket=new ClientWebSocket())
        using(var deadline=new CancellationTokenSource(5000)){
            socket.Options.Proxy=null;
            var ct=deadline.Token;
            socket.ConnectAsync(new Uri(url),ct).GetAwaiter().GetResult();
            string state=Eval(socket,1,Probe,ct);
            if(state=="ready"){
                string result=Eval(socket,2,Bundle(),ct);
                if(result!="loaded" && result!="already-loaded")return false;
                state=Eval(socket,3,Probe,ct);
            }
            return state=="attached";
        }
    }
    internal static bool Sync(Process app,ref int port,ref string endpoint){
        if(app.HasExited)return false;
        var ports=Ports(app.Id);
        if(port!=0 && !ports.Contains(port))return false;
        foreach(int candidate in ports){
            if(port!=0 && candidate!=port)continue;
            try{
                string prefix="ws://127.0.0.1:"+candidate+"/devtools/";
                string found=Field(Get(candidate,"/json/version") as Map,"webSocketDebuggerUrl");
                if(found==null || !found.StartsWith(prefix+"browser/",StringComparison.Ordinal) ||
                  !Regex.IsMatch(found.Substring(prefix.Length+8),@"\A[A-Fa-f0-9-]{16,64}\z"))continue;
                if(endpoint!=null && endpoint!=found)return false;
                if(app.HasExited || !Ports(app.Id).Contains(candidate))return false;
                port=candidate;endpoint=found;
                bool ok=false;
                foreach(object obj in (object[])Get(port,"/json/list")){
                    var t=obj as Map;
                    string id=Field(t,"id"),url=Field(t,"url");
                    if(Field(t,"type")!="page" || url==null || url.Split('?','#')[0]!=Site ||
                       String.IsNullOrEmpty(id) || !Regex.IsMatch(id,@"\A[A-Za-z0-9-]{1,80}\z")) continue;
                    string ws=prefix+"page/"+id;
                    if(ws!=Field(t,"webSocketDebuggerUrl") || app.HasExited)continue;
                    try{if(Attach(ws))ok=true;}catch(Exception){ }
                }
                return ok;
            }catch(Exception){ }
        }
        return false;
    }
    internal static int Monitor(Process app) {
        int port=0;string endpoint=null;
        var failed=Stopwatch.StartNew();
        bool attached=false;
        while(!app.HasExited){
            if(Sync(app,ref port,ref endpoint)){
                failed.Restart(); attached=true;
            }else if(failed.Elapsed.TotalSeconds>=90){
                if(!app.HasExited)MessageBox.Show("未能确认 ChatFacet 已挂载。请检查 Codex 版本和本机调试策略。加载器已停止，Codex 保持原状。","ChatFacet",MessageBoxButtons.OK,MessageBoxIcon.Warning);
                return 0;
            }
            if(app.WaitForExit(attached?5000:1100))break;
        }
        return 0;
    }
}
