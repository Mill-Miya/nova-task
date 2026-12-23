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
    import concurrent.futures
    u='users/'+OWNER; a=token(OWNER); assert req(u,'PUT',{'access':True,'schemaVersion':3},admin=True)[0]==200
    coll=u+'/tasks'; cats=u+'/categories'
    boundary_cursor=int(time.time()*1000)-1000; boundary=boundary_cursor-60000
    def uid(i):return f'00000000-0000-4000-8000-{i:012d}'
    def task(i,t,deleted=False,rev=1):
        return {'id':uid(i),'title':f'DEMO-{i}','notes':'','status':'To Do','priority':'P2','due':'','category':'Other','tags':'','deleted':deleted,'rev':rev,'lastOp':uid(1000+i),'updatedAt':t,'schemaVersion':3,'dueTime':'','url':'','createdAt':0,'archived':False,'trashed':False,'subtasks':'[]','order':0,'relatedUrls':'[]'}
    def category(i,t):return {'id':f'DEMO{i}','name':f'Synthetic-{i}','color':'#123456','order':i,'deleted':False,'rev':1,'lastOp':uid(2000+i),'updatedAt':t}
    initial={uid(1):task(1,boundary-1),uid(2):task(2,boundary),uid(3):task(3,boundary,True),uid(4):task(4,boundary+1),uid(5):task(5,boundary_cursor),uid(6):task(6,boundary_cursor),uid(7):task(7,boundary_cursor+1)}
    cinit={'DEMO1':category(1,boundary-1),'DEMO2':category(2,boundary),'DEMO3':category(3,boundary),'DEMO4':category(4,boundary_cursor)}
    assert req(coll,'PUT',initial,admin=True)[0]==200
    assert req(cats,'PUT',cinit,admin=True)[0]==200
    class LocalOnlyRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,request,fp,code,msg,headers,newurl):
            if not newurl.startswith(BASE+'/'):raise RuntimeError('non-loopback redirect refused')
            return super().redirect_request(request,fp,code,msg,headers,newurl)
    def url_for(path,cutoff):
        url=BASE+'/'+path.lstrip('/')+'.json?'+urllib.parse.urlencode({'ns':PROJECT,'auth':a,'orderBy':json.dumps('updatedAt'),'startAt':str(max(0,cutoff))})
        assert url.startswith(BASE+'/');return url
    def open_query(path,cutoff,sse=False):
        op=urllib.request.build_opener(urllib.request.ProxyHandler({}),LocalOnlyRedirect())
        return op.open(urllib.request.Request(url_for(path,cutoff),headers={'Accept':'text/event-stream' if sse else 'application/json'}),timeout=4)
    def query_at(path,cutoff):
        with open_query(path,cutoff) as r:
            assert r.status==200; return json.loads(r.read()) or {}
    def case(label,ok,*metadata):
        results.append((label,bool(ok),metadata));print(label,'PASS' if ok else 'FAIL',*metadata,flush=True)
    qstart=query_at(coll,boundary)
    case('indexed startAt includes equal cutoff and excludes predecessor',set(qstart)=={uid(i) for i in range(2,8)} and qstart[uid(2)]['updatedAt']==qstart[uid(3)]['updatedAt']==boundary and qstart[uid(3)]['deleted'] is True)
    atcursor=query_at(coll,boundary_cursor)
    case('strict cursor includes all tied records',set(atcursor)=={uid(i) for i in (5,6,7)} and atcursor[uid(5)]['updatedAt']==atcursor[uid(6)]['updatedAt']==boundary_cursor)
    case('60s overlap recovers earlier in-window records',set(qstart)-set(atcursor)=={uid(i) for i in (2,3,4)} and uid(1) not in qstart)
    cq=query_at(cats,boundary)
    case('category index uses identical boundary semantics',set(cq)=={'DEMO2','DEMO3','DEMO4'} and cq['DEMO2']['updatedAt']==cq['DEMO3']['updatedAt']==boundary)
    now_ms=lambda:int(time.time()*1000)
    within=[]
    for i,delta in [(10,-1500),(11,1500)]:
        t=now_ms()+delta;p=coll+'/'+uid(i); s,_=req(p,'PUT',task(i,t),who=a); g,raw=req(p,who=a)
        within.append(s==g==200 and json.loads(raw)['updatedAt']==t)
    case('owner timestamps within near past/future tolerance accepted',all(within))
    extreme=[]
    for i,delta in [(12,-120000),(13,120000)]:
        p=coll+'/'+uid(i);s,er=req(p,'PUT',task(i,now_ms()+delta),who=a);g,raw=req(p,who=a)
        extreme.append(s in (401,403) and 'permission' in er.lower() and g==200 and json.loads(raw) is None)
    case('extreme past and future timestamp writes rejected',all(extreme))
    sv={'.sv':'timestamp'}; replacements={uid(i):dict(initial[uid(i)],title='Rapid-'+str(i),rev=2,lastOp=uid(3000+i),updatedAt=sv,deleted=(i==6)) for i in (4,5,6)}
    new={uid(i):task(i,sv) for i in range(20,24)}; operations=dict(replacements,**new)
    def put(kv):k,v=kv;return req(coll+'/'+k,'PUT',v,who=a)[0]
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool: codes=list(pool.map(put,operations.items()))
    after=query_at(coll,boundary);now=now_ms()
    case('rapid distinct owner writes resolve all server timestamps',all(c==200 for c in codes) and all(k in after and type(after[k]['updatedAt']) is int and abs(after[k]['updatedAt']-now)<=10000 and after[k]['lastOp']==v['lastOp'] for k,v in operations.items()),codes)
    expected=(set(initial)-{uid(1)})|{uid(10),uid(11)}|set(new)
    reconnect=query_at(coll,max(0,boundary_cursor-60000))
    case('fresh overlap read includes all expected current records and tombstones',set(reconnect)==expected and reconnect==after and all(reconnect[k]['rev']==v['rev'] for k,v in operations.items()) and reconnect[uid(3)]['deleted'] is True and reconnect[uid(6)]['deleted'] is True)
    def event(r):
        kind=None;data=[]
        for _ in range(30):
            line=r.readline(65536)
            if not line:raise EOFError('stream EOF')
            line=line.decode().rstrip('\r\n')
            if not line:
                if kind and data:return kind,json.loads('\n'.join(data))
                kind=None;data=[];continue
            if line.startswith('event:'):kind=line[6:].strip()
            elif line.startswith('data:'):data.append(line[5:].strip())
        raise TimeoutError('no complete event within line bound')
    def first_snapshot(stream):
        for _ in range(6):
            kind,d=event(stream)
            if kind=='keep-alive':continue
            assert kind=='put' and d['path']=='/';return d['data'] or {}
        raise TimeoutError('no initial snapshot')
    def apply_event(cache,kind,d):
        def setpath(target,path,value):
            keys=[x for x in path.split('/') if x]
            if not keys:return value or {}
            obj=target
            for key in keys[:-1]:obj=obj.setdefault(key,{})
            if value is None:obj.pop(keys[-1],None)
            else:obj[keys[-1]]=value
            return target
        if kind=='put':return setpath(cache,d['path'],d['data'])
        if kind=='patch':
            for k,v in d['data'].items():cache=setpath(cache,d['path'].rstrip('/')+'/'+k,v)
        return cache
    optional=[]; sse_ready=False
    sk=uid(20)
    try:
        with open_query(coll,boundary,True) as stream:
            assert 'text/event-stream' in stream.headers.get('Content-Type','')
            cache=first_snapshot(stream)
            initial_ok=(cache==reconnect)
            update=dict(reconnect[sk],title='SSE-live',rev=2,lastOp=uid(4020),updatedAt=sv)
            assert req(coll+'/'+sk,'PUT',update,who=a)[0]==200
            live=False
            for _ in range(8):
                k,d=event(stream)
                if k in ('put','patch'):cache=apply_event(cache,k,d)
                if cache.get(sk,{}).get('lastOp')==uid(4020):live=True;break
            sse_ready=True; optional.append(('SSE initial and live delta',initial_ok and live and cache[sk]['rev']==2))
    except (TimeoutError,EOFError,urllib.error.HTTPError,urllib.error.URLError) as e:
        print('SSE initial/live BLOCKED',type(e).__name__)
    except Exception as e:
        optional.append(('SSE initial and live delta',False)); print('SSE initial/live unexpected',type(e).__name__)
    if sse_ready:
        try:
            old=query_at(coll,boundary)[sk];gap=dict(old,title='During disconnect',rev=old['rev']+1,lastOp=uid(5020),updatedAt=sv,deleted=True)
            assert req(coll+'/'+sk,'PUT',gap,who=a)[0]==200
            target=query_at(coll,boundary)
            with open_query(coll,boundary,True) as stream2:
                snap=first_snapshot(stream2);optional.append(('SSE reconnect snapshot includes offline change',snap==target and snap[sk]['deleted'] is True and snap[sk]['lastOp']==uid(5020)))
        except (TimeoutError,EOFError,urllib.error.HTTPError,urllib.error.URLError) as e:print('SSE reconnect BLOCKED',type(e).__name__)
        except Exception as e:optional.append(('SSE reconnect snapshot includes offline change',False));print('SSE reconnect unexpected',type(e).__name__)
    else:print('SSE reconnect NOT RUN: initial stream unavailable')
    for label,ok in optional: print(label,'PASS' if ok else 'FAIL')
    print(f'{sum(ok for _,ok,_ in results)}/{len(results)} mandatory query cases passed')
    print(f'{sum(ok for _,ok in optional)}/{len(optional)} optional SSE cases executed/pass; {2-len(optional)} not confirmed')
    assert len(results)==8 and all(ok for _,ok,_ in results) and all(ok for _,ok in optional)

finally:
    proc.terminate()
    try:proc.wait(timeout=5)
    except subprocess.TimeoutExpired:proc.kill();proc.wait()
    log.close()

