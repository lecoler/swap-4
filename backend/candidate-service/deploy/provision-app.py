"""Write allowlisted runtime settings supplied via SSH stdin, not argv."""
import sys, json, os, grp, pathlib, re
try:
    raw=sys.stdin.buffer.read(65537)
    if len(raw)>65536: raise ValueError()
    data=json.loads(raw)
    path=pathlib.Path('/etc/muskswap-candidate/runtime.json')
    if sys.argv[1:] == ['--merge-uniswap']:
        if set(data) != {'CANDIDATE_UNISWAP_API_KEY'} or not isinstance(data['CANDIDATE_UNISWAP_API_KEY'],str) or not re.fullmatch(r'[A-Za-z0-9_-]{16,256}',data['CANDIDATE_UNISWAP_API_KEY']): raise ValueError()
        existing=json.loads(path.read_text())
        existing.update(data)
        data=existing
    elif sys.argv[1:]: raise ValueError()
    fixed={'CANDIDATE_MYSQL_URL','CANDIDATE_REDIS_URL','CANDIDATE_MYSQL_CA','GRAPH_API_KEYS'}
    rpc={'CANDIDATE_RPC_'+str(c) for c in [1,56,8453,42161,4663,196]}
    if not fixed.issubset(data) or not set(data).issubset(fixed|rpc|{'CANDIDATE_UNISWAP_API_KEY'}): raise ValueError()
    if not all(isinstance(v,str) and 0<len(v)<8192 for v in data.values()): raise ValueError()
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
