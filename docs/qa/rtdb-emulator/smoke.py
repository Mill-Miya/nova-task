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
    u='users/'+OWNER; x='users/'+OTHER; a=token(OWNER); wrong=token(OTHER); unverified=token(OWNER,verified=False); nongoogle=token(OWNER,'password')
    assert req(u,'PUT',{'access':True,'schemaVersion':3},admin=True)[0]==200
    assert req(x,'PUT',{'access':True,'schemaVersion':3},admin=True)[0]==200
    expect('unauth read marker',False,u+'/access');expect('owner read marker',True,u+'/access',who=a);expect('wrong UID marker',False,u+'/access',who=wrong);expect('unverified marker',False,u+'/access',who=unverified);expect('nonGoogle marker',False,u+'/access',who=nongoogle);expect('other path',False,x+'/access',who=a);expect('whole owner read',False,u,who=a);expect('root read',False,'',who=a);expect('marker write',False,u+'/access','PUT',False,who=a);expect('schema marker write',False,u+'/schemaVersion','PUT',2,who=a)
    tid='00000000-0000-4000-8000-000000000001'; op='00000000-0000-4000-8000-000000000002'; op2='00000000-0000-4000-8000-000000000003'; p=u+'/tasks/'+tid
    task={'id':tid,'title':'DEMO','notes':'','status':'To Do','priority':'P2','due':'','category':'Other','tags':'','deleted':False,'rev':1,'lastOp':op,'updatedAt':{'.sv':'timestamp'},'schemaVersion':3,'dueTime':'','url':'','createdAt':0,'archived':False,'trashed':False,'subtasks':'[]','order':0,'relatedUrls':'[]'}
    expect('unauth task write',False,p,'PUT',task);expect('wrong UID task write',False,p,'PUT',task,who=wrong);expect('valid owner task create',True,p,'PUT',task,who=a);expect('owner task read',True,p,who=a);expect('unauth task read',False,p);expect('wrong UID task read',False,p,who=wrong)
    nxt=copy.deepcopy(task);nxt.update(rev=2,lastOp=op2,title='Edited demo')
    for label,patch in [('extra field',{'unexpected':1}),('bad rev',{'rev':3}),('fractional rev',{'rev':2.5}),('oversize',{'title':'x'*121}),('schema downgrade',{'schemaVersion':2}),('old timestamp',{'updatedAt':1}),('bad ID',{'id':'wrong'}),('bad status',{'status':'unknown'})]:
        expect(label,False,p,'PUT',dict(nxt,**patch),who=a)
    expect('physical delete',False,p,'PUT',None,who=a);expect('approved edit',True,p,'PUT',nxt,who=a);expect('replay old rev',False,p,'PUT',nxt,who=a)
    tomb=dict(nxt,rev=3,deleted=True);expect('tombstone',True,p,'PUT',tomb,who=a);expect('tombstone resurrection',False,p,'PUT',dict(tomb,rev=4,deleted=False),who=a)
    c={'id':'DEMO','name':'Synthetic','color':'#123456','order':0,'deleted':False,'rev':1,'lastOp':op,'updatedAt':{'.sv':'timestamp'}}; cp=u+'/categories/DEMO';expect('category owner create',True,cp,'PUT',c,who=a);expect('category wrong UID',False,cp,who=wrong);expect('category bad hex',False,cp,'PUT',dict(c,rev=2,color='blue'),who=a)
    pid='NOVA-PASS-AAAAAAAAAAAA';pr=u+'/passReceipts/'+pid;f='a'*64; sf='b'*64
    expect('reserve PASS',True,pr+'/envelopeFingerprint','PUT',f,who=a);expect('overwrite reservation',False,pr+'/envelopeFingerprint','PUT','c'*64,who=a)
    pt=dict(task,id='00000000-0000-4000-8000-000000000004',passSource={'source':'DEMO','externalId':'demo1','sourceVersion':1,'fingerprint':sf,'lastPassId':pid});pp=u+'/tasks/'+pt['id'];expect('PASS task create',True,pp,'PUT',pt,who=a)
    rr={'state':'applied','envelopeFingerprint':f,'taskId':pt['id'],'sourceFingerprint':sf,'sourceVersion':1,'appliedRev':1,'opId':op};ri=pr+'/items/0'
    expect('receipt wrong proof',False,ri,'PUT',dict(rr,appliedRev=2),who=a);expect('receipt correct proof',True,ri,'PUT',rr,who=a);expect('receipt replay overwrite',False,ri,'PUT',rr,who=a);expect('receipt nonowner read',False,ri,who=wrong)
    # Partial and multi-path mutation checks on a distinct synthetic task.
    qt=dict(task,id='00000000-0000-4000-8000-000000000005');qp=u+'/tasks/'+qt['id']
    expect('partial fixture',True,qp,'PUT',qt,who=a)
    expect('child-only edit no rev',False,qp+'/title','PUT','UNAUTH REV',who=a)
    expect('child-only delete required field',False,qp+'/title','PUT',None,who=a)
    expect('partial invalid field',False,qp,'PATCH',{'rev':2,'lastOp':op2,'updatedAt':{'.sv':'timestamp'},'unexpected':'x'},who=a)
    expect('partial correct rev edit',True,qp,'PATCH',{'rev':2,'lastOp':op2,'updatedAt':{'.sv':'timestamp'},'title':'VALID PARTIAL'},who=a)
    expect('whole owner multi-path forbidden marker',False,u,'PATCH',{'access':False,'tasks/'+qt['id']+'/title':'UNSAFE ATOMIC','tasks/'+qt['id']+'/rev':3,'tasks/'+qt['id']+'/updatedAt':{'.sv':'timestamp'},'tasks/'+qt['id']+'/lastOp':op},who=a)
    ss,bb=req(qp,who=a); observed=json.loads(bb);ok=ss==200 and observed['rev']==2 and observed['title']=='VALID PARTIAL'
    results.append(('failed multi-path leaves original intact',ok,ss));print('failed multi-path leaves original intact','PASS' if ok else 'FAIL',ss)
    expect('category fractional order',False,cp,'PATCH',{'rev':2,'order':1.5,'lastOp':op2,'updatedAt':{'.sv':'timestamp'}},who=a)
    expect('receipt extra field',False,pr+'/items/1','PUT',dict(rr,unexpected='x'),who=a)
    expect('owner tasks collection',True,u+'/tasks',who=a);expect('wrong user task collection',False,u+'/tasks',who=wrong)
    assert req(u+'/access','PUT',False,admin=True)[0]==200;expect('locked task read',False,p,who=a);expect('locked task write',False,p,'PUT',nxt,who=a)
    print(f'{sum(ok for _,ok,_ in results)}/{len(results)} rule cases passed')
    assert all(ok for _,ok,_ in results)
finally:
    proc.terminate()
    try:proc.wait(timeout=5)
    except subprocess.TimeoutExpired:proc.kill();proc.wait()
    log.close()

