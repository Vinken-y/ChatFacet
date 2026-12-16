using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed class Setup : Form {
    readonly Installer installer;
    readonly Label status, description;
    readonly Button install, remove, cancel;
    readonly ProgressBar progress;
    static readonly Color Accent=Color.FromArgb(24,104,95), Ink=Color.FromArgb(26,50,48), Muted=Color.FromArgb(74,97,95);
    bool busy=false,done=false;
    Label TextAt(string text,int x,int y,int w,int h,float size,Color color,bool bold) {
        var l=new Label{Text=text,Location=new Point(x,y),Size=new Size(w,h),ForeColor=color,UseMnemonic=false,
            Font=new Font("Microsoft YaHei UI",size,bold?FontStyle.Bold:FontStyle.Regular,GraphicsUnit.Pixel),
            BackColor=Color.Transparent,TextAlign=ContentAlignment.MiddleLeft};
        Controls.Add(l);return l;
    }
    Button ActionAt(string label,int x,int w,bool primary) {
        var b=new Button{Text=label,Location=new Point(x,356),Size=new Size(w,39),
            FlatStyle=FlatStyle.Flat,UseVisualStyleBackColor=false,BackColor=primary?Accent:Color.White,
            ForeColor=primary?Color.White:Ink,Cursor=Cursors.Hand,Font=new Font("Microsoft YaHei UI",14,FontStyle.Regular,GraphicsUnit.Pixel)};
        b.FlatAppearance.BorderSize=primary?0:1;
        b.FlatAppearance.BorderColor=Color.FromArgb(201,216,212);
        Controls.Add(b);return b;
    }
    public Setup(Installer app) {
        installer=app;
        AutoScaleDimensions=new SizeF(96,96); AutoScaleMode=AutoScaleMode.Dpi;
        ClientSize=new Size(590,422); BackColor=Color.White; Text="ChatFacet 安装程序";
        StartPosition=FormStartPosition.CenterScreen; FormBorderStyle=FormBorderStyle.FixedDialog;
        MaximizeBox=false; MinimizeBox=true;
        Icon=Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location);
        using(var s=Assembly.GetExecutingAssembly().GetManifestResourceStream("logo")) using(var img=Image.FromStream(s))
            Controls.Add(new PictureBox{Location=new Point(30,28),Size=new Size(58,58),Image=new Bitmap(img),SizeMode=PictureBoxSizeMode.Zoom});
        TextAt("ChatFacet",104,21,220,40,29,Ink,true);
        TextAt("Antigravity 桌面插件",106,61,300,26,14,Muted,false);
        TextAt("v"+Build.Version+"   ·   Windows x64",346,32,214,28,14,Accent,true).TextAlign=ContentAlignment.MiddleRight;
        Controls.Add(new Panel{Location=new Point(30,108),Size=new Size(530,1),BackColor=Color.FromArgb(221,231,228)});
        TextAt("安装到当前用户",30,125,500,27,16,Ink,true);
        TextAt(app.Target,30,154,530,43,13,Muted,false);
        description=TextAt("安装插件并为默认位置的 Antigravity 创建桌面快捷方式。\n快捷方式会启用本机临时调试接口。请先保存工作并退出应用。",30,203,532,57,14,Ink,false);
        progress=new ProgressBar{Location=new Point(31,273),Size=new Size(528,7),Style=ProgressBarStyle.Continuous};
        Controls.Add(progress);
        status=TextAt(app.Installed?"检测到已有版本，更新时将备份原插件并保留个人设置。":"支持离线安装，无需管理员权限。",30,290,530,48,14,Accent,false);
        remove=ActionAt("卸载",30,83,false); remove.Visible=app.Installed;
        cancel=ActionAt("取消",327,90,false);
        install=ActionAt(app.Installed?"更新 / 修复":"安装",429,131,true);
        cancel.Click+=delegate{Close();};
        install.Click+=delegate{if(done) Close(); else Begin(false);};
        remove.Click+=delegate{
            if(MessageBox.Show(this,"确认卸载 ChatFacet？插件目录将移到备份区，个人设置会保留。","卸载 ChatFacet",
                MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)==DialogResult.Yes) Begin(true);
        };
        FormClosing+=(s,e)=>{if(busy)e.Cancel=true;};
        AcceptButton=install; CancelButton=cancel;
    }
    // Only the interactive installer offers a desktop entry. Never replace an existing link.
    internal static string AddShortcut(string desktop, string exe) {
        if(!File.Exists(exe)) return "未找到默认位置的 Antigravity，请参阅安装说明。";
        string path=Path.Combine(desktop,"ChatFacet for Antigravity.lnk");
        const string args="--remote-debugging-address=127.0.0.1 --remote-debugging-port=0";
        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic link=shell.CreateShortcut(path);
        if(File.Exists(path)) {
            if(!String.Equals((string)link.TargetPath,exe,StringComparison.OrdinalIgnoreCase) ||
               (string)link.Arguments!=args) return "同名快捷方式已保留，请参阅安装说明。";
        } else {
            link.TargetPath=exe;
            link.Arguments=args;
            link.WorkingDirectory=Path.GetDirectoryName(exe);
            link.Description="启动 Antigravity 并加载 ChatFacet";
            link.Save();
        }
        return "请完全退出 Antigravity，再从桌面的 ChatFacet for Antigravity 启动。";
    }
    async void Begin(bool uninstall) {
        busy=true;
        install.Enabled=cancel.Enabled=remove.Enabled=false;
        try {
            string result=await Task.Run(()=>installer.Run(uninstall,(n,message)=>{
                Invoke((Action)(()=>{progress.Value=n;status.Text=message;}));
            }));
            Environment.ExitCode=0;
            if(!uninstall) {
                try {
                    result="安装完成。"+AddShortcut(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","antigravity","Antigravity.exe"));
                } catch(Exception) { result="插件已安装，未创建快捷方式。请参阅安装说明。"; }
            }
            progress.Value=100; status.Text=result; done=true;
            remove.Visible=cancel.Visible=false;
            install.Text="完成";
            description.Text=uninstall?"插件已移除。请将桌面上的 ChatFacet for Antigravity 快捷方式移到回收站。":
                "在左侧 ChatFacet → 框内划词中打开「复制到 Word」。\n翻译可选，所选内容会发送给 NextAI 中配置的服务。";
        } catch(Exception ex) {
            Environment.ExitCode=1;
            status.Text="操作未完成。请查看错误信息后重试。";
            MessageBox.Show(this,ex.Message,"ChatFacet",MessageBoxButtons.OK,MessageBoxIcon.Warning);
        } finally {
            busy=false;install.Enabled=cancel.Enabled=remove.Enabled=true;
        }
    }
    [STAThread]
    static int Main(string[] args) {
        bool silent=args.Contains("/silent");
        try {
            if(args.Length==1 && args[0]=="/verify") {Installer.Verify();return 0;}
            if(args.Any(a=>a!="/silent" && a!="/uninstall" && !a.StartsWith("/home="))) return 2;
            string home=Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            var test=args.SingleOrDefault(a=>a.StartsWith("/home="));
            if(test!=null) {
                if(!silent || !Path.IsPathRooted(test.Substring(6)) || !File.Exists(Path.Combine(test.Substring(6),".scifacet-test-profile")))return 2;
                home=test.Substring(6);
            }
            var instance=new Installer(home);
            if(silent) {instance.Run(args.Contains("/uninstall"),(i,s)=>{});return 0;}
            if(args.Length!=0)return 2;
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new Setup(instance));
            return Environment.ExitCode;
        } catch(Exception ex) {
            if(!silent && !args.Contains("/verify")) MessageBox.Show(ex.Message,"ChatFacet",MessageBoxButtons.OK,MessageBoxIcon.Warning);
            return 1;
        }
    }
}
