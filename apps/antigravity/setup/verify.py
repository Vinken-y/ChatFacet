"""Exercise the built EXE against disposable, explicitly marked profiles."""
import hashlib, json, os, subprocess, sys, uuid, time
from pathlib import Path
exe, work = map(Path,sys.argv[1:3])
base=work/('离线 验收 '+uuid.uuid4().hex[:6])
base.mkdir()
manifest=json.loads((work/'manifest.json').read_text())
name='scifacet-native'
key=name+'/native'
def write(p,data):
    p.parent.mkdir(parents=True,exist_ok=True)
    p.write_text(json.dumps(data,ensure_ascii=False),encoding='utf8')
def read(p):
    return json.loads(p.read_text(encoding='utf-8-sig'))
def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()
def select(label):
    global profile,root,cfg,target,data
    profile=base/label
    profile.mkdir()
    (profile/'.scifacet-test-profile').write_text("QA")
    root=profile/'.gemini'
    cfg=root/'config/config.json'
    target=root/'config/plugins'/name
    data=root/'antigravity/plugin_data'/name
def run(*opts,expected=0):
    cmd=[str(exe),'/silent','/home='+str(profile),*opts]
    env=dict(os.environ,USERPROFILE=str(profile),HOME=str(profile),PATH=os.environ['WINDIR']+r'\System32')
    p=subprocess.run(cmd,env=env,creationflags=subprocess.CREATE_NO_WINDOW,timeout=100)
    assert p.returncode==expected,(cmd,p.returncode)
def check():
    for file,digest in manifest.items():
        if file=='sidecars/native/sidecar.json':continue
        assert sha(target/file)==digest,file
    mcp=read(target/'mcp_config.json')['mcpServers'][name]
    side=read(target/'sidecars/native/sidecar.json')
    assert side['command']==mcp['command']==str(target/'runtime/node.exe')
    assert mcp['args']==[str(target/'lib/mcp.mjs')]
    assert read(target/'.scifacet-install.json')['version']==read(target/'plugin.json')['version']=='0.4.9'
    assert read(cfg)['plugins'][name]['enabled'] and read(cfg)['sidecars'][key]['enabled']
    print('all installed payloads match, paths and registration verified',flush=True)
def smoke():
    env=dict(os.environ, USERPROFILE=str(profile), HOME=str(profile), APPDATA=str(profile/'no-client'),SCIFACET_CDP_PORT_FILE=str(profile/'no-port'),SCIFACET_DATA_DIR=str(data),PATH=os.environ['WINDIR']+r'\System32')
    for keyname in ['NODE_PATH','NODE_OPTIONS']:env.pop(keyname,None)
    cmd=read(target/'mcp_config.json')['mcpServers'][name]
    packets=[{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"qa","version":"1"}}},{"jsonrpc":"2.0","method":"notifications/initialized"},{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}]
    p=subprocess.run([cmd['command'],*cmd['args']],env=env,input=''.join(json.dumps(x)+'\n' for x in packets),text=True,encoding='utf8',capture_output=True,timeout=20,creationflags=subprocess.CREATE_NO_WINDOW)
    result=[json.loads(line) for line in p.stdout.splitlines()]
    assert p.returncode==0 and {i['name'] for i in result[-1]['result']['tools']}=={'scifacet_open','scifacet_toggle_selection'},p.stderr
    print('MCP initialize and tools/list OK',flush=True)
    import http.client
    p=subprocess.Popen([cmd['command'],'main.mjs'],cwd=target/'sidecars/native',env=env,creationflags=subprocess.CREATE_NO_WINDOW,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    try:
        for i in range(100):
            if (data/'bridge.json').exists() or p.poll()!=None:break
            time.sleep(.1)
        info=read(data/'bridge.json')
        assert info["pid"]==p.pid
        conn=http.client.HTTPConnection('127.0.0.1',info['port'],timeout=4)
        conn.request('POST','/api/runtimeStatus',body='{}',headers={'x-scifacet-local-token':info['token']})
        resp=conn.getresponse()
        assert resp.status==200 and json.loads(resp.read())=={'windows':0,'diagnostic':'waiting-debugger'}
        conn.close()
        print('isolated sidecar OK, no window attached',flush=True)
    finally:
        if p.poll() is None:p.terminate()
        p.wait(timeout=10)
print(base,flush=True)
select("首次安装")
run()
check()
smoke()
custom={'replyBoldColor':'#2457a6','wordCopyEnabled':True,'test':'保留'}
write(data/'settings.json',custom)
other={'plugins':{'not-sci':{'enabled':True,'x':'abc + 汉字'}},'sidecars':{'third/abc':{'enabled':False}},'extra':[True,9,{'a':'中'}]}
write(cfg,other)
write(target/'old-test.json',{'old':True})
run()
check()
assert read(data/'settings.json')==custom
assert len(list((data/'backups').glob('*/old-test.json')))==1
print('upgrade preserves settings + archives previous version',flush=True)
run('/uninstall')
assert not target.exists() and read(cfg)==other and read(data/'settings.json')==custom and len(list((data/'backups').iterdir()))==2
run('/uninstall')
print('uninstall twice OK, other keys preserved',flush=True)
select('同名冲突')
write(target/'untouched.json',{'own':False})
run(expected=1)
assert not cfg.exists() and (target/'untouched.json').exists()
select('更高版本')
write(target/'.scifacet-install.json',{'name':name,'version':'8.1.2'})
run(expected=1)
assert not cfg.exists() and target.exists()
select('无效配置')
write(cfg,{'plugins':[]})
snapshot=sha(cfg)
run(expected=1)
assert sha(cfg)==snapshot and not target.exists()
cfg.write_text('{"incomplete":',encoding='utf8')
snapshot=sha(cfg)
run(expected=1)
assert sha(cfg)==snapshot and not target.exists()
print("unowned directory, newer version, invalid structure and invalid JSON refused",flush=True)
select('回滚')
write(cfg,other)
write(target/'.scifacet-install.json',{'name':name,'version':'0.4.7'})
write(target/'unchanged.json',custom)
snapshot=sha(cfg)
import ctypes
kernel=ctypes.WinDLL('kernel32',use_last_error=True)
kernel.CreateFileW.restype=ctypes.c_void_p
h=kernel.CreateFileW(str(cfg),0x80000000,1,None,3,0,None)
assert h and h!=ctypes.c_void_p(-1).value
try:
    run(expected=1)
    assert read(target/'unchanged.json')==custom and sha(cfg)==snapshot and not (target/'runtime').exists()
    assert list(root.glob('.sf-*/runtime/node.exe'))
    print('locked config: failed commit, restored original plugin and config',flush=True)
finally:kernel.CloseHandle(ctypes.c_void_p(h))
print('PASS',flush=True)
