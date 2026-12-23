import base64,copy,json,socket,subprocess,time,urllib.request,urllib.parse,urllib.error
from pathlib import Path
PORT=19000; PROJECT='demo-nova-task'; OWNER='DEMO_OWNER_ONLY'; OTHER='DEMO_OTHER_ONLY'
BASE=f'http://127.0.0.1:{PORT}'
with socket.socket() as p:
    assert p.connect_ex(('127.0.0.1',PORT))!=0,'port occupied'
raw=Path('demo.rules.json').read_text(); assert raw.count(OWNER)==9 and len(raw)<25000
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
log=open('emulator.log','w'); proc=subprocess.Popen(['java','-Xmx256m','-XX:+IgnoreUnrecognizedVMOptions','-XX:UseAVX=2','-Duser.language=en','-jar','rtdb.jar','--host','127.0.0.1','--port',str(PORT),'--single_project_mode','Warning'],stdout=log,stderr=subprocess.STDOUT)
try:
    end=time.monotonic()+25
    while time.monotonic()<end:
        if proc.poll() is not None:raise RuntimeError('emulator exited; inspect log')
        try:
            with socket.create_connection(('127.0.0.1',PORT),timeout=.3): break
        except OSError:time.sleep(.3)
    else:raise RuntimeError('emulator readiness timeout')
    s,b=req('.settings/rules','PUT',rules,admin=True); assert s==200,(s,b[:300]);print('rules compile/load HTTP 200')
    import threading, concurrent.futures
    u='users/'+OWNER; a=token(OWNER); b=token(OWNER); assert req(u,'PUT',{'access':True,'schemaVersion':3},admin=True)[0]==200
    def request_etag(path,method='GET',payload=None,who=a,etag=None):
        url=BASE+'/'+path.lstrip('/')+'.json?'+urllib.parse.urlencode({'ns':PROJECT,'auth':who})
        assert url.startswith(BASE+'/')
        h={'Content-Type':'application/json','X-Firebase-ETag':'true'}
        if etag is not None:h['if-match']=etag
        data=None if method=='GET' else json.dumps(payload).encode()
        local=urllib.request.build_opener(urllib.request.ProxyHandler({}))
        try:
            with local.open(urllib.request.Request(url,data=data,headers=h,method=method),timeout=5) as r:
                return r.status,json.loads(r.read()),r.headers.get('ETag')
        except urllib.error.HTTPError as e:
            return e.code,json.loads(e.read()),e.headers.get('ETag')
    def case(label,ok,*extra):
        results.append((label,bool(ok),extra)); print(label,'PASS' if ok else 'FAIL',*extra,flush=True)
    def race(path,v1,v2,e1,e2):
        go=threading.Barrier(2,timeout=3)
        def write(v,t,tag):
            go.wait();return request_etag(path,'PUT',v,who=t,etag=tag)
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            f1=pool.submit(write,v1,a,e1);f2=pool.submit(write,v2,b,e2)
            return f1.result(timeout=8),f2.result(timeout=8)
    tid='00000000-0000-4000-8000-000000000010'; p=u+'/tasks/'+tid
    def op(i):return f'00000000-0000-4000-8000-{i:012d}'
    sv={'.sv':'timestamp'}
    task={'id':tid,'title':'DEMO','notes':'','status':'To Do','priority':'P2','due':'','category':'Other','tags':'','deleted':False,'rev':1,'lastOp':op(10),'updatedAt':sv,'schemaVersion':3,'dueTime':'','url':'','createdAt':0,'archived':False,'trashed':False,'subtasks':'[]','order':0,'relatedUrls':'[]'}
    assert req(p,'PUT',task,who=a)[0]==200
    g1=request_etag(p,who=a);g2=request_etag(p,who=b)
    case('two clients same revision and ETag',g1[0]==g2[0]==200 and g1[1]['rev']==g2[1]['rev']==1 and bool(g1[2]) and g1[2]==g2[2])
    assert g1[2] and g1[2]==g2[2],'emulator did not provide shared ETag; cannot validate CAS'
    t1=dict(task,title='client A',rev=2,lastOp=op(11));t2=dict(task,title='client B',rev=2,lastOp=op(12))
    r1,r2=race(p,t1,t2,g1[2],g2[2]);codes=[r1[0],r2[0]]
    case('concurrent CAS exactly one winner',codes.count(200)==1 and all(s in (200,401,403,412) for s in codes),codes)
    winner=t1 if r1[0]==200 else t2
    current=request_etag(p);cv=current[1]
    case('winner proof readback',current[0]==200 and cv['rev']==2 and cv['title']==winner['title'] and cv['lastOp']==winner['lastOp'] and current[2]!=g1[2])
    retry=dict(cv,title='explicit fresh retry',rev=3,lastOp=op(13),updatedAt=sv)
    stale=request_etag(p,'PUT',retry,etag=g1[2]);same=request_etag(p)
    case('stale ETag rejects otherwise valid next revision',stale[0]==412 and same[1]==cv and same[2]==current[2],stale[0])
    now=int(time.time()*1000);ts0=g1[1]['updatedAt'];ts1=cv['updatedAt']
    case('serverTimestamp resolved monotonic',type(ts0) is int and type(ts1) is int and ts0<=ts1 and abs(now-ts1)<=10000,ts1-ts0)
    fresh=request_etag(p,'PUT',retry,etag=same[2]);g3=request_etag(p)
    case('fresh retry accepted explicitly',fresh[0]==200 and g3[1]['rev']==3 and g3[1]['lastOp']==op(13),fresh[0])
    tomb=dict(g3[1],rev=4,deleted=True,lastOp=op(14),updatedAt=sv)
    td=request_etag(p,'PUT',tomb,etag=g3[2]);gone=request_etag(p)
    case('tombstone CAS accepted',td[0]==200 and gone[1]['deleted'] is True and gone[1]['rev']==4,td[0])
    oldedit=request_etag(p,'PUT',dict(g3[1],rev=4,title='stale',lastOp=op(15),updatedAt=sv),etag=g3[2])
    case('stale edit after tombstone rejected',oldedit[0] in (401,403,412) and request_etag(p)[1]==gone[1],oldedit[0])
    resurrect=request_etag(p,'PUT',dict(gone[1],rev=5,deleted=False,lastOp=op(16),updatedAt=sv),etag=gone[2])
    case('fresh ETag cannot resurrect tombstone',resurrect[0] in (401,403) and request_etag(p)[1]==gone[1],resurrect[0])
    pid='NOVA-PASS-BBBBBBBBBBBB'; pr=u+'/passReceipts/'+pid; rp=pr+'/envelopeFingerprint'
    q1=request_etag(rp,who=a);q2=request_etag(rp,who=b); assert q1[0]==q2[0]==200 and q1[1] is None and q2[1] is None and bool(q1[2]) and q1[2]==q2[2]
    f1='a'*64; f2='b'*64; s1,s2=race(rp,f1,f2,q1[2],q2[2]);rv=request_etag(rp);chosen=f1 if s1[0]==200 else f2
    case('duplicate reservation exactly one wins',[s1[0],s2[0]].count(200)==1 and all(z[0] in (200,401,403,412) for z in (s1,s2)) and rv[1]==chosen,[s1[0],s2[0]])
    overwrite=request_etag(rp,'PUT','c'*64,etag=rv[2]);case('fresh ETag cannot overwrite reservation',overwrite[0] in (401,403) and request_etag(rp)[1]==chosen,overwrite[0])
    pt=dict(task,id=op(20),lastOp=op(21),passSource={'source':'DEMO','externalId':'demo-cas','sourceVersion':1,'fingerprint':'d'*64,'lastPassId':pid});pp=u+'/tasks/'+pt['id'];pnull=request_etag(pp)
    assert pnull[0]==200 and pnull[1] is None and pnull[2]
    request_etag(pp,'PUT',pt,etag=pnull[2]);observed=request_etag(pp)
    case('lost task reply reconciled by readback',observed[0]==200 and observed[1]['lastOp']==op(21) and observed[1]['rev']==1 and observed[1]['passSource']==pt['passSource'])
    ri=pr+'/items/0';rn=request_etag(ri);assert rn[0]==200 and rn[1] is None and rn[2]
    receipt={'state':'applied','envelopeFingerprint':chosen,'taskId':pt['id'],'sourceFingerprint':'d'*64,'sourceVersion':1,'appliedRev':1,'opId':op(21)}
    request_etag(ri,'PUT',receipt,etag=rn[2]);confirmed=request_etag(ri)
    again=request_etag(ri,'PUT',receipt,etag=rn[2]);again_fresh=request_etag(ri,'PUT',receipt,etag=confirmed[2]);final=request_etag(ri)
    case('lost receipt reply and duplicate reconciled',confirmed[0]==200 and confirmed[1]==receipt and again[0] in (401,403,412) and again_fresh[0] in (401,403) and final[1]==receipt,[again[0],again_fresh[0]])
    print(f'{sum(ok for _,ok,_ in results)}/{len(results)} targeted CAS cases passed')
    assert all(ok for _,ok,_ in results)

finally:
    proc.terminate()
    try:proc.wait(timeout=5)
    except subprocess.TimeoutExpired:proc.kill();proc.wait()
    log.close()

