import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv } from 'node:util';
import { updateEnvironment } from '../deploy/manage-credentials.mjs';

const values={mysqlPassword:'new-test-mysql',redisPassword:'new-test-redis',adminPassword:'new-test-admin'};

test('rotation preserves unrelated config and updates optional connection URLs and all credential fields',()=>{
  const original='# keep this\r\nGRAPH_API_KEYS="test-graph"\r\nCANDIDATE_MYSQL_PASSWORD="old-mysql"\r\n'+
    'export CANDIDATE_REDIS_PASSWORD=old-redis\r\nCANDIDATE_MYSQL_URL="mysql://candidate:old@localhost:3306/test?x=y"\r\n'+
    'CANDIDATE_REDIS_URL=redis://candidate:old@localhost:6379/2\r\nOTHER="two\nlines"\r\n';
  const result=updateEnvironment(original,values),parsed=parseEnv(result);
  assert.ok(result.startsWith('# keep this\r\nGRAPH_API_KEYS="test-graph"\r\n'));
  assert.equal(parsed.OTHER,'two\nlines');
  assert.equal(parsed.CANDIDATE_MYSQL_ADMIN_USER,'muskswap_admin');
  assert.equal(parsed.CANDIDATE_MYSQL_ADMIN_PASSWORD,values.adminPassword);
  assert.equal(parsed.CANDIDATE_MYSQL_PASSWORD,values.mysqlPassword);
  assert.equal(parsed.CANDIDATE_REDIS_PASSWORD,values.redisPassword);
  assert.equal(parsed.CANDIDATE_MYSQL_URL,'mysql://candidate:new-test-mysql@localhost:3306/test?x=y');
  assert.equal(parsed.CANDIDATE_REDIS_URL,'redis://candidate:new-test-redis@localhost:6379/2');
});

test('ambiguous local credential edits fail without revealing their content',()=>{
  for(const original of ['CANDIDATE_MYSQL_PASSWORD=secret-a\nCANDIDATE_MYSQL_PASSWORD=secret-b\n',
    'CANDIDATE_MYSQL_PASSWORD="secret-a\nsecret-b"\n',
    'CANDIDATE_MYSQL_URL="mysql://root:secret-a@localhost/test"\n']){
    assert.throws(()=>updateEnvironment(original,values),(e:any)=>/^[A-Z_]+$/.test(e.message)&&!e.message.includes('secret'));
  }
});
