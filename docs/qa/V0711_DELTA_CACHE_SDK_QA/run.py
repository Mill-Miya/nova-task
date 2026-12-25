import base64,copy,json,socket,subprocess,time,urllib.request,urllib.parse,urllib.error,os
from pathlib import Path
PORT=19022; PROJECT='demo-nova-task'; OWNER='DEMO_OWNER_ONLY'; OTHER='DEMO_OTHER_ONLY'
BASE=f'http://127.0.0.1:{PORT}'
with socket.socket() as p:
    assert p.connect_ex(('127.0.0.1',PORT))!=0,'port occupied'
raw=Path('synthetic-latest.rules.json').read_text(); assert raw.count(OWNER)>9 and len(raw)<200000
rules=json.loads(raw)
enc=lambda d:base64.urlsafe_b64encode(json.dumps(d,separators=(',',':')).encode()).decode().rstrip('=')
def token(uid,provider='google.com',verified=True):
    t=int(time.time()); return enc({'alg':'none','type':'JWT'})+'.'+enc({'iss':'https://securetoken.google.com/'+PROJECT,'aud':PROJECT,'iat':t,'exp':t+3600,'auth_time':t,'sub':uid,'user_id':uid,'firebase':{'sign_in_provider':provider,'identities':{}},'email_verified':verified})+'.'
client=urllib.request.build_opener(urllib.request.ProxyHandler({}))
def req(path,method='GET',payload=None,who=None,admin=False):
    query={'ns':PROJECT}; h={}
    if who is not None:query['auth']=who
    if admin:h['Authorization']='Bearer owner'
    data=None if method=='GET' else json.dumps(payload).encode(); h['Content-Type']='application/json'
    url=BASE+'/'+path.lstrip('/')+'.json?'+urllib.parse.urlencode(query)
    assert url.startswith(BASE+'/')
    try:
        with client.open(urllib.request.Request(url,data=data,headers=h,method=method),timeout=4) as r:return r.status,r.read().decode()
    except urllib.error.HTTPError as e:return e.code,e.read().decode()
results=[]
def expect(label,allow,*args,**kw):
    s,b=req(*args,**kw); ok=(200<=s<300) if allow else (s in (401,403) and 'permission' in b.lower())
    results.append((label,ok,s));print(label,'PASS' if ok else 'FAIL',s,flush=True)
    if not ok:print('Unexpected response category:',b[:300],flush=True)
    return ok
log=open('emulator.log','w'); proc=subprocess.Popen(['java','-Xmx256m','-XX:+IgnoreUnrecognizedVMOptions','-XX:UseAVX=2','-Duser.language=en','-jar',str(Path(os.environ['NOVA_QA_RTDB_JAR']).resolve()),'--host','127.0.0.1','--port',str(PORT),'--single_project_mode','Warning'],stdout=log,stderr=subprocess.STDOUT)
try:
    end=time.monotonic()+25
    while time.monotonic()<end:
        if proc.poll() is not None:raise RuntimeError('emulator exited; inspect log')
        try:
            with socket.create_connection(('127.0.0.1',PORT),timeout=.3): break
        except OSError:time.sleep(.3)
    else:raise RuntimeError('emulator readiness timeout')
    s,b=req('.settings/rules','PUT',rules,admin=True); assert s==200,(s,b[:300]);print('rules compile/load HTTP 200')

    u='users/'+OWNER; assert req(u,'PUT',{'access':True,'schemaVersion':3},admin=True)[0]==200
    records=[]
    for i in [1,2,3,4,5]:
        tid='00000000-0000-4000-8000-'+str(i).zfill(12)
        t=int(time.time()*1000)-(3600000 if i!=2 else 1000)
        task={'id':tid,'title':'Synthetic task '+str(i),'notes':'Cloud latest value','status':'Backlog','priority':'P2','due':'','category':'Other','tags':'','deleted':False,'rev':2,'lastOp':'00000000-0000-4000-8000-000000000009','updatedAt':t,'schemaVersion':3,'dueTime':'','url':'','createdAt':t-1000,'archived':False,'trashed':False,'subtasks':'[]','order':4096,'relatedUrls':'[]','categoryId':'base-6'}
        remote=task if i!=4 else dict(task,rev=3,title='Updated by other device',notes='Preserve changed cloud notes',lastOp='00000000-0000-4000-8000-000000000010'); assert req(u+'/tasks/'+tid,'PUT',remote,admin=True)[0]==200
        records.append(task)
    Path('fixtures.json').write_text(json.dumps(records))
    subprocess.run(['node','browser-sdk-tests.cjs'],check=True,timeout=75)
finally:
    proc.terminate()
    try:proc.wait(timeout=5)
    except subprocess.TimeoutExpired:proc.kill();proc.wait()
    log.close()

