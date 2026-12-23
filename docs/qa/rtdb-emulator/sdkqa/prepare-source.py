"""Reproduce the Node-only import adaptation; no application changes or network."""
from pathlib import Path
import hashlib, subprocess, sys
if len(sys.argv)!=2:
    raise SystemExit("usage: python3 prepare-source.py /path/to/local/nova-task-repo")
repo=Path(sys.argv[1]).resolve()
commit="97019c3346e2bbd7eb3a023f379a3de9c20c2537"
expected={
 "firebase":"2ccf2cd95031ce4c3c058b3a35d335c583faabd2",
 "model":"e10877850113e2ab79395def203bc426d6179583",
 "category":"563007ea14d614ab69d971a9d6083a9e13247280",
 "pass-ledger":"40b343e6a5ebdf24484ebe5a4bf2269dc10aa000",
 "pass-transport":"b65b22bc4e17100937ff375aff1c932dadd3e3bd",
 "pass":"85f961f9ce536d335e0fec6a0d61413c8d297f5d",
 "storage":"8843bb035b20826e73cd742e1b5ee6d5b7f7136e",
 "adapter":"5e9765b6234038f7701bbb7ba814d28d2757fdf9"}
for name,etag in expected.items():
    src=subprocess.check_output(["git","-C",str(repo),"show",commit+":js/"+name+".js"])
    blob=hashlib.sha1(b"blob "+str(len(src)).encode()+b"\x00"+src).hexdigest()
    assert blob==etag, (name,"unexpected source")
    if name=="firebase":
        source=src.decode("utf-8")
        swaps=[
         ("import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';","import {initializeApp} from '@firebase/app';"),
         ("import {getAuth,GoogleAuthProvider,signInWithPopup,onAuthStateChanged,signOut,setPersistence,browserLocalPersistence,inMemoryPersistence} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';","const noAuth=()=>{throw Error('Real auth prohibited in offline SDK QA');};const getAuth=noAuth,GoogleAuthProvider=noAuth,signInWithPopup=noAuth,onAuthStateChanged=noAuth,signOut=noAuth,setPersistence=noAuth,browserLocalPersistence=null,inMemoryPersistence=null;"),
         ("from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js';","from '@firebase/database';")]
        for old,new in swaps:
            assert source.count(old)==1
            source=source.replace(old,new)
        src=source.encode("utf-8")
        assert hashlib.sha256(src).hexdigest()=="aae16382a59e3805d56ea0eb96edee3e1679c7bec6908d79e5cb40351c203623"
    path=Path(name+".js")
    assert not path.exists(), ("use clean test directory",name)
    path.write_bytes(src)
print("8 audited client modules verified, Node-only import swap done")
