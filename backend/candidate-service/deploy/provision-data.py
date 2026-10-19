"""Read only the deployment credentials from SSH stdin; never emit SQL or values."""
import sys, json, os, grp, secrets, hashlib, subprocess, time, pathlib, socket

MYSQL = '/opt/muskswap-mysql/mysql-8.0.37/bin/mysql'
ROOT = pathlib.Path('/etc/muskswap-data/root.cnf')

def write_private(path, text, group=None):
    temporary = str(path) + '.pending'
    fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w') as out:
        if group:
            os.fchown(out.fileno(), 0, grp.getgrnam(group).gr_gid)
            os.fchmod(out.fileno(), 0o640)
        out.write(text)
        out.flush()
        os.fsync(out.fileno())
    os.replace(temporary, path)

def sql(text):
    args = [MYSQL, '--defaults-extra-file='+str(ROOT)] if ROOT.exists() else [MYSQL, '--no-defaults']
    args += ['--protocol=SOCKET', '--socket=/run/muskswap-mysql/mysql.sock', '-uroot', '--batch', '--skip-column-names']
    return subprocess.run(args, input=text, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=30)

def checked(text):
    result = sql(text)
    if result.returncode:
        raise RuntimeError('MYSQL_SETUP_FAILED')
    return result.stdout.strip()

def literal(value):
    return "'" + value.replace("'", "''") + "'"

def configure_candidate(password, hosts):
    for host in hosts:
        account = "'candidate'@" + literal(host)
        checked("SET SESSION sql_mode='NO_BACKSLASH_ESCAPES';\n"
                "CREATE USER IF NOT EXISTS "+account+" IDENTIFIED BY "+literal(password)+" REQUIRE SSL;\n"
                "ALTER USER "+account+" IDENTIFIED BY "+literal(password)+" REQUIRE SSL;\n"
                "GRANT SELECT, INSERT, UPDATE ON muskswap_candidates.* TO "+account+";")

def main():
    data = json.loads(sys.stdin.buffer.read(16385))
    if set(data) != {'mysqlPassword','redisPassword'}:
        raise ValueError()
    for password in data.values():
        if not isinstance(password, str) or not 20 <= len(password) <= 256 or any(ord(c)<32 for c in password):
            raise ValueError()
    for _ in range(40):
        if sql('SELECT 1;').returncode == 0:
            break
        time.sleep(0.5)
    if checked('SELECT VERSION();') != '8.0.37':
        raise RuntimeError('MYSQL_VERSION_MISMATCH')
    if not ROOT.exists():
        root_password = secrets.token_urlsafe(48)
        checked("ALTER USER 'root'@'localhost' IDENTIFIED BY '" + root_password + "';")
        write_private(ROOT, '[client]\npassword='+root_password+'\n')
    checked("CREATE DATABASE IF NOT EXISTS muskswap_candidates CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;")
    schema = (pathlib.Path(__file__).resolve().parent.parent / 'schema.sql').read_text()
    checked('USE muskswap_candidates;\n'+schema)
    configure_candidate(data['mysqlPassword'], ['192.168.0.104', '127.0.0.1', 'localhost', '192.168.0.234'])
    digest = hashlib.sha256(data['redisPassword'].encode()).hexdigest()
    write_private('/etc/muskswap-data/redis-users.acl',
        'user default off\nuser candidate on #'+digest+' ~candidate:* +get +set +mget +del +incr +expire +eval +multi +exec +ping +info +select +client +hello\n', 'muskredis')
    write_private('/etc/muskswap-data/redis.conf',
        'bind 127.0.0.1 192.168.0.234\nport 6379\nprotected-mode yes\ndaemonize no\n'
        'aclfile /etc/muskswap-data/redis-users.acl\nmaxmemory 1536mb\nmaxmemory-policy allkeys-lru\n'
        'save ""\nappendonly no\nlogfile ""\n', 'muskredis')
    bootstrap = pathlib.Path('/etc/systemd/system/muskswap-mysql.service.d/bootstrap.conf')
    bootstrap.unlink(missing_ok=True)
    for args in [['systemctl','daemon-reload'],['systemctl','enable','muskswap-mysql','muskswap-redis'],
                 ['systemctl','restart','muskswap-mysql','muskswap-redis']]:
        subprocess.run(args, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print('DATA_CONFIGURED')

if __name__ == '__main__':
    try:
        main()
    except Exception:
        print('DATA_CONFIGURATION_FAILED', file=sys.stderr)
        sys.exit(1)
