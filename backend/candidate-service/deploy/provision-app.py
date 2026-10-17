"""Write allowlisted runtime settings supplied via SSH stdin, not argv."""
import sys, json, os, grp, pathlib
try:
    raw=sys.stdin.buffer.read(65537)
    if len(raw)>65536: raise ValueError()
    data=json.loads(raw)
    fixed={'CANDIDATE_MYSQL_URL','CANDIDATE_REDIS_URL','CANDIDATE_MYSQL_CA','GRAPH_API_KEYS'}
    rpc={'CANDIDATE_RPC_'+str(c) for c in [1,56,8453,42161,4663,196]}
    if not fixed.issubset(data) or not set(data).issubset(fixed|rpc): raise ValueError()
    if not all(isinstance(v,str) and 0<len(v)<8192 for v in data.values()): raise ValueError()
    path=pathlib.Path('/etc/muskswap-candidate/runtime.json')
    temporary=str(path)+'.pending'
    fd=os.open(temporary,os.O_WRONLY|os.O_CREAT|os.O_TRUNC,0o600)
    with os.fdopen(fd,'w') as out:
        os.fchown(out.fileno(),0,grp.getgrnam('muskcandidate').gr_gid)
        os.fchmod(out.fileno(),0o640)
        json.dump(data,out,separators=(',',':'))
        out.flush();os.fsync(out.fileno())
    os.replace(temporary,path)
    print('APP_CONFIGURATION_INSTALLED')
except Exception:
    print('APP_CONFIGURATION_FAILED',file=sys.stderr);sys.exit(1)
