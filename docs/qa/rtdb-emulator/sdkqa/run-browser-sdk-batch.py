from pathlib import Path
s=Path('../smoke.py').read_text()
s=s.split("    u='users/'+OWNER",1)[0] +'    assert req("users/"+OWNER,"PUT",{"access":True,"schemaVersion":3},admin=True)[0]==200\n    subprocess.run(["node","browser-sdk-batch-tests.cjs"],check=True,timeout=100)\n'+ 'finally:'+s.rsplit('finally:',1)[1]
s=s.replace('PORT=19000','PORT=19002').replace("Path('demo.rules.json')","Path('../demo.rules.json')").replace("'rtdb.jar'","'../rtdb.jar'")
exec(compile(s,'run-sdk.py','exec'))
