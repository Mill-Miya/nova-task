"""Reconstruct the isolated batch candidate. Never apply it to the production repository."""
from pathlib import Path
import hashlib, subprocess, sys
if len(sys.argv)!=2: raise SystemExit("usage: python3 prepare-batch-candidate.py /path/to/local/nova-task")
commit="97019c3346e2bbd7eb3a023f379a3de9c20c2537"
original=subprocess.check_output(["git","-C",str(Path(sys.argv[1]).resolve()),"show",commit+":js/firebase.js"])
local=Path("firebase.js").read_bytes()
assert hashlib.sha256(original).hexdigest()=="f5354a6681238f4447944211c6c7b2dce505533ab199480e1d6d936858b52726"
assert hashlib.sha256(local).hexdigest()=="aae16382a59e3805d56ea0eb96edee3e1679c7bec6908d79e5cb40351c203623"
pairs=[
("await fn();if(this.alive(g))this.changed();","const shouldRender=await fn();if(this.alive(g)&&shouldRender!==false)this.changed();"),
("const event=s=>enqueue(()=>this.initial.has(c.path)?this.store.mutate(st=>{if(this.alive(g)){const value=s.val();this.metrics.deltaEvents++;this.observeRecord(value);c.merge(st,value,true);this.queueStats(st);}}):Promise.resolve());","let batch=null;\n    const event=s=>{if(batch&&batch.length<128){batch.push(s);return;}const group=[s];batch=group;enqueue(async()=>{if(batch===group)batch=null;if(!this.initial.has(c.path))return false;await this.store.mutate(st=>{if(this.alive(g)){for(const item of group){const value=item.val();this.metrics.deltaEvents++;this.observeRecord(value);c.merge(st,value,true);}this.queueStats(st);}});});};"),
("this.offs.push(onValue(q,s=>enqueue(async()=>{","this.offs.push(onValue(q,s=>{batch=null;enqueue(async()=>{"),
("this.flush();}),err,{onlyOnce:true}));}","this.flush();});},err,{onlyOnce:true}));}")]
def patch(data):
    text=data.decode("utf-8")
    for old,new in pairs:
        assert text.count(old)==1
        text=text.replace(old,new)
    return text.encode("utf-8")
for src,name,expected in [
    (original,"firebase.batch.original.js","a053ae50bc8ad0ed28a0208718468df9c9514cbdebebccdfbe595df740249746"),
    (local,"firebase.batch.js","afcc4d42c8a74ae2800d665d1ce00b8678f33c3b3c88fffe391f97f01c80b1c4")]:
    out=patch(src)
    assert hashlib.sha256(out).hexdigest()==expected
    path=Path(name)
    assert not path.exists(), ("Use a new isolated candidate directory",name)
    path.write_bytes(out)
    print(name,expected)
