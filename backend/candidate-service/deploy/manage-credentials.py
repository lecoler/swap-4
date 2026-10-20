"""Credential-only maintenance. Secrets arrive on stdin; output is fixed status text."""
import hashlib
import importlib.util
import json
import os
import pathlib
import re
import subprocess
import sys
import uuid
from urllib.parse import urlsplit, urlunsplit, quote, unquote

spec = importlib.util.spec_from_file_location('provision_data', pathlib.Path(__file__).with_name('provision-data.py'))
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)
HOSTS = {'192.168.0.104', '127.0.0.1', 'localhost', '192.168.0.234'}
ADMIN = 'muskswap_admin'
ADMIN_HOSTS = {'127.0.0.1', 'localhost', '192.168.0.104'}
RUNTIME = pathlib.Path('/etc/muskswap-candidate/runtime.json')
ACL = pathlib.Path('/etc/muskswap-data/redis-users.acl')


def require(ok, code):
    if not ok:
        raise RuntimeError(code)


def execute(args, **kwargs):
    return subprocess.run(args, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=40, **kwargs)


def mysql_login(user, password, statement, host='127.0.0.1', ssl_mode='VERIFY_CA'):
    # Password only in child environment, never argv or diagnostics.
    return execute([base.MYSQL, '--no-defaults', '--protocol=TCP', '-h'+host, '-P3306', '-u'+user,
                    '--ssl-mode='+ssl_mode, '--ssl-ca=/var/lib/muskswap-mysql/ca.pem',
                    '--batch', '--skip-column-names'], input=statement,
                   env={**os.environ, 'MYSQL_PWD': password})


def redis_login(password, *command):
    return execute(['redis-cli', '--raw', '--user', 'candidate', '-h', '127.0.0.1', '-p', '6379', *command],
                   env={**os.environ, 'REDISCLI_AUTH': password})


def acl_password(text, password):
    lines = text.splitlines()
    indices = [i for i, line in enumerate(lines) if line.split()[:2] == ['user', 'candidate']]
    require(len(indices) == 1, 'REDIS_ACL_USER_MISMATCH')
    i = indices[0]
    tokens = lines[i].split()
    require('on' in tokens and 'nopass' not in tokens and any(t.startswith('#') for t in tokens), 'REDIS_ACL_PASSWORD_MISMATCH')
    # Preserve the existing command/key permissions, replace every previous password.
    tokens = [t for t in tokens if not t.startswith(('#', '>', '<', '!')) and t != 'resetpass']
    tokens.insert(3, '#'+hashlib.sha256(password.encode()).hexdigest())
    lines[i] = ' '.join(tokens)
    return '\n'.join(lines)+'\n'


def accounts():
    actual = set(base.checked("SELECT Host FROM mysql.user WHERE User='candidate';").splitlines())
    require(actual == HOSTS, 'MYSQL_CANDIDATE_HOSTS_CHANGED')
    admin_hosts = set(filter(None, base.checked("SELECT Host FROM mysql.user WHERE User='muskswap_admin';").splitlines()))
    require(admin_hosts.issubset(ADMIN_HOSTS), 'MYSQL_ADMIN_HOSTS_CHANGED')


def preflight_data(data):
    require(base.checked('SELECT VERSION();') == '8.0.37', 'MYSQL_VERSION_MISMATCH')
    require(base.checked('SELECT @@general_log,@@slow_query_log,@@log_bin;') == '0\t0\t0', 'MYSQL_QUERY_LOGGING_ENABLED')
    accounts()
    acl_password(ACL.read_text(), data['redisPassword'])
    mysql_ok = mysql_login('candidate', data['oldMysqlPassword'], 'SELECT 1;').returncode == 0
    redis_ok = redis_login(data['oldRedisPassword'], 'PING').stdout.strip() == 'PONG'
    if data['resume']:
        mysql_ok = mysql_ok or mysql_login('candidate', data['mysqlPassword'], 'SELECT 1;').returncode == 0
        redis_ok = redis_ok or redis_login(data['redisPassword'], 'PING').stdout.strip() == 'PONG'
    require(mysql_ok, 'MYSQL_LOCAL_PASSWORD_MISMATCH')
    require(redis_ok, 'REDIS_LOCAL_PASSWORD_MISMATCH')


def apply_data(data):
    accounts()
    for host in sorted(HOSTS):
        account = "'candidate'@"+base.literal(host)
        base.checked("SET SESSION sql_mode='NO_BACKSLASH_ESCAPES'; ALTER USER "+account+
                     ' IDENTIFIED BY '+base.literal(data['mysqlPassword'])+' REQUIRE SSL;')
        base.checked('ALTER USER '+account+' DISCARD OLD PASSWORD;')
    for host in sorted(ADMIN_HOSTS):
        account = base.literal(ADMIN)+'@'+base.literal(host)
        base.checked("CREATE USER IF NOT EXISTS "+account+' IDENTIFIED BY '+base.literal(data['adminPassword'])+' REQUIRE SSL;')
        base.checked('ALTER USER '+account+' IDENTIFIED BY '+base.literal(data['adminPassword'])+' REQUIRE SSL;')
        base.checked('ALTER USER '+account+' DISCARD OLD PASSWORD;')
        # Owner explicitly requested full DBA privileges, including account/grant management.
        base.checked('GRANT ALL PRIVILEGES ON *.* TO '+account+' WITH GRANT OPTION;')
    # Password changes alone do not invalidate previously authenticated sessions.
    ids = base.checked("SELECT ID FROM information_schema.PROCESSLIST WHERE USER IN ('candidate','muskswap_admin');")
    for item in ids.splitlines():
        require(item.isdigit(), 'MYSQL_CONNECTION_ID_INVALID')
        result = base.sql('KILL CONNECTION '+item+';')
        require(result.returncode == 0 or 'ERROR 1094' in result.stderr, 'MYSQL_OLD_SESSION_CLOSE_FAILED')
    base.write_private(ACL, acl_password(ACL.read_text(), data['redisPassword']), 'muskredis')
    require(execute(['systemctl', 'restart', 'muskswap-redis']).returncode == 0, 'REDIS_RESTART_FAILED')


def app_config(data, apply=False):
    config = json.loads(RUNTIME.read_text())
    for name, scheme, key, old in [('CANDIDATE_MYSQL_URL', 'mysql', 'mysqlPassword', 'oldMysqlPassword'),
                                   ('CANDIDATE_REDIS_URL', 'redis', 'redisPassword', 'oldRedisPassword')]:
        url = urlsplit(config[name])
        require(url.scheme == scheme and url.username == 'candidate' and url.hostname == '192.168.0.234', 'APP_STORAGE_TARGET_CHANGED')
        if not apply:
            allowed = [data[old], data[key]] if data['resume'] else [data[old]]
            require(unquote(url.password or '') in allowed, 'APP_LOCAL_PASSWORD_MISMATCH')
        config[name] = urlunsplit(url._replace(netloc='candidate:'+quote(data[key], safe='')+'@'+url.netloc.split('@', 1)[1]))
    if apply:
        base.write_private(RUNTIME, json.dumps(config, separators=(',', ':')), 'muskcandidate')


def verify_data(data):
    accounts()
    for host in ['127.0.0.1', '192.168.0.234']:
        result = mysql_login('candidate', data['mysqlPassword'], 'SELECT chain_id FROM muskswap_candidates.candidate_pools LIMIT 1;', host)
        require(result.returncode == 0, 'MYSQL_NEW_PASSWORD_FAILED')
        old = mysql_login('candidate', data['oldMysqlPassword'], 'SELECT 1;', host)
        require(old.returncode != 0 and 'ERROR 1045' in old.stderr, 'MYSQL_OLD_PASSWORD_NOT_REJECTED')
    for host in sorted(HOSTS):
        grants = base.checked("SHOW GRANTS FOR 'candidate'@"+base.literal(host)+';')
        require(len(grants.splitlines()) == 2 and 'GRANT SELECT, INSERT, UPDATE ON `muskswap_candidates`.*' in grants,
                'MYSQL_CANDIDATE_PRIVILEGES_CHANGED')
    # Exercise the owner's actual Navicat tasks in a uniquely named disposable database.
    db = 'credential_check_'+uuid.uuid4().hex
    statements = 'CREATE DATABASE `'+db+'`; USE `'+db+'`; CREATE TABLE probe(id INT PRIMARY KEY, value INT); '+\
                 'INSERT INTO probe VALUES(1,1); UPDATE probe SET value=2; SELECT value FROM probe; DELETE FROM probe; DROP TABLE probe;'
    try:
        result = mysql_login(ADMIN, data['adminPassword'], statements)
        require(result.returncode == 0 and result.stdout.strip() == '2', 'MYSQL_ADMIN_CRUD_FAILED')
        for host in sorted(ADMIN_HOSTS):
            grants = base.checked('SHOW GRANTS FOR '+base.literal(ADMIN)+'@'+base.literal(host)+';')
            require('WITH GRANT OPTION' in grants and 'CREATE USER' in grants
                    and 'SUPER' in grants and 'SYSTEM_USER' in grants, 'MYSQL_ADMIN_PRIVILEGES_FAILED')
    finally:
        require(bool(re.fullmatch('credential_check_[0-9a-f]{32}', db)), 'TEST_DATABASE_NAME_INVALID')
        base.checked('DROP DATABASE IF EXISTS `'+db+'`;')
    denied_db = 'candidate_denied_'+uuid.uuid4().hex
    result = mysql_login('candidate', data['mysqlPassword'], 'CREATE DATABASE `'+denied_db+'`;')
    if result.returncode == 0:
        base.checked('DROP DATABASE `'+denied_db+'`;')
        raise RuntimeError('MYSQL_CANDIDATE_CREATE_UNEXPECTEDLY_ALLOWED')
    require('ERROR 1044' in result.stderr, 'MYSQL_CANDIDATE_DENIAL_UNVERIFIED')
    require(redis_login(data['redisPassword'], 'PING').stdout.strip() == 'PONG', 'REDIS_NEW_PASSWORD_FAILED')
    old = redis_login(data['oldRedisPassword'], 'PING')
    require(old.stdout.strip() != 'PONG', 'REDIS_OLD_PASSWORD_ACCEPTED')
    require('WRONGPASS' in old.stderr+old.stdout or ('AUTH failed' in old.stderr and 'NOAUTH' in old.stdout),
            'REDIS_OLD_AUTH_RESULT_UNCLASSIFIED')
    denied = redis_login(data['redisPassword'], 'GET', 'outside-candidate-prefix')
    require('NOPERM' in denied.stdout+denied.stderr, 'REDIS_KEY_SCOPE_CHANGED')


def admin_input(data):
    require(set(data) == {'adminPassword'}, 'ADMIN_CHECK_FIELDS_INVALID')
    require(isinstance(data['adminPassword'], str) and 20 <= len(data['adminPassword']) <= 256
            and all(ord(c) >= 32 for c in data['adminPassword']),
            'LOCAL_ADMIN_PASSWORD_INVALID')


def grant_admin_app(data):
    admin_input(data)
    require(base.checked('SELECT @@general_log,@@slow_query_log,@@log_bin;') == '0\t0\t0',
            'MYSQL_QUERY_LOGGING_ENABLED')
    accounts()
    result = mysql_login(ADMIN, data['adminPassword'], 'SELECT CURRENT_USER();')
    require(result.returncode == 0 and result.stdout.strip() == ADMIN+'@127.0.0.1',
            'MYSQL_ADMIN_LOGIN_FAILED')
    target = "'muskswap_admin'@'192.168.0.104'"
    # Existing local accounts and their passwords are never altered by this operation.
    base.checked("SET SESSION sql_mode='NO_BACKSLASH_ESCAPES'; CREATE USER IF NOT EXISTS "+target+
                 ' IDENTIFIED BY '+base.literal(data['adminPassword'])+' REQUIRE SSL;')
    base.checked('ALTER USER '+target+' REQUIRE SSL;')
    base.checked('GRANT ALL PRIVILEGES ON *.* TO '+target+' WITH GRANT OPTION;')
    state = base.checked("SELECT ssl_type,account_locked,password_expired FROM mysql.user "
                         "WHERE User='muskswap_admin' AND Host='192.168.0.104';")
    require(state == 'ANY\tN\tN', 'MYSQL_ADMIN_APP_STATE_FAILED')
    source_grants = base.checked("SHOW GRANTS FOR 'muskswap_admin'@'127.0.0.1';")
    target_grants = base.checked('SHOW GRANTS FOR '+target+';')
    require(sorted(source_grants.splitlines()) == sorted(target_grants.replace(
        '`muskswap_admin`@`192.168.0.104`', '`muskswap_admin`@`127.0.0.1`').splitlines()),
        'MYSQL_ADMIN_APP_GRANTS_MISMATCH')


def check_admin(data):
    admin_input(data)
    for mode in ['VERIFY_CA', 'REQUIRED', 'DISABLED']:
        result = mysql_login(ADMIN, data['adminPassword'], 'SELECT CURRENT_USER();', ssl_mode=mode)
        error = re.search(r'ERROR (\d+)', result.stderr)
        print(json.dumps({'check': 'admin-login', 'tlsMode': mode, 'success': result.returncode == 0,
                          'mysqlError': int(error.group(1)) if error else None}))
        if mode != 'DISABLED':
            require(result.returncode == 0 and result.stdout.strip() == ADMIN+'@127.0.0.1', 'MYSQL_ADMIN_LOGIN_FAILED')
        else:
            require(result.returncode != 0 and error is not None, 'MYSQL_ADMIN_TLS_REQUIREMENT_FAILED')


def main():
    raw = sys.stdin.buffer.read(4097)
    require(len(raw) <= 4096, 'CREDENTIAL_INPUT_TOO_LARGE')
    data = json.loads(raw)
    if len(sys.argv) == 2 and sys.argv[1] == 'grant-admin-app':
        grant_admin_app(data)
        print('GRANT_ADMIN_APP_OK')
        return
    if len(sys.argv) == 2 and sys.argv[1] == 'check-admin':
        check_admin(data)
        print('CHECK_ADMIN_OK')
        return
    require(set(data) == {'mysqlPassword','redisPassword','adminPassword','oldMysqlPassword','oldRedisPassword','resume'}, 'CREDENTIAL_FIELDS_INVALID')
    for name in ['mysqlPassword','redisPassword','adminPassword']:
        require(isinstance(data[name], str) and re.fullmatch('[A-Za-z0-9_-]{64}', data[name]), 'NEW_PASSWORD_INVALID')
    for name in ['oldMysqlPassword','oldRedisPassword']:
        require(isinstance(data[name], str) and 20 <= len(data[name]) <= 256, 'OLD_PASSWORD_INVALID')
    actions = {'preflight-data': preflight_data, 'apply-data': apply_data, 'verify-data': verify_data,
               'preflight-app': app_config, 'apply-app': lambda value: app_config(value, True)}
    require(len(sys.argv) == 2 and sys.argv[1] in actions, 'CREDENTIAL_ACTION_INVALID')
    actions[sys.argv[1]](data)
    print(sys.argv[1].upper().replace('-', '_')+'_OK')


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        code = str(error)
        print(code if re.fullmatch('[A-Z_]{5,80}', code) else 'CREDENTIAL_OPERATION_FAILED', file=sys.stderr)
        sys.exit(1)
