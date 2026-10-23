import test from 'node:test';
import assert from 'node:assert/strict';
import { deploymentConfig } from '../deploy/deploy-service.mjs';

const config = () => ({ CANDIDATE_MYSQL_PASSWORD: "test-only-LongPassword'\\#@/123", CANDIDATE_REDIS_PASSWORD: 'test-only-Redis-password@:/123',
  GRAPH_API_KEYS: 'a'.repeat(32), CANDIDATE_RPC_56: 'https://rpc.example.test/?token=test-only', UNRELATED_SECRET: 'must-not-transfer' });
test('deployment transfers only allowlisted settings and URI-encodes passwords', () => {
  const input = config(), value = deploymentConfig(input);
  assert.deepEqual(Object.keys(value.data).sort(), ['mysqlPassword', 'redisPassword']);
  assert.equal(decodeURIComponent(new URL(value.app.CANDIDATE_MYSQL_URL).password), input.CANDIDATE_MYSQL_PASSWORD);
  assert.equal(decodeURIComponent(new URL(value.app.CANDIDATE_REDIS_URL).password), input.CANDIDATE_REDIS_PASSWORD);
  assert.equal(new URL(value.app.CANDIDATE_MYSQL_URL).hostname, '192.168.0.234');
  assert.ok(!JSON.stringify(value).includes(input.UNRELATED_SECRET));
});
test('configuration failures mention names, never credential values', () => {
  const input = config();input.GRAPH_API_KEYS = 'private-invalid-sentinel';
  assert.throws(() => deploymentConfig(input), (e:any) => !e.message.includes(input.GRAPH_API_KEYS) && e.message.includes('GRAPH_API_KEYS'));
  const wrong = config();wrong.CANDIDATE_RPC_56 = 'private-invalid-rpc';
  assert.throws(() => deploymentConfig(wrong), (e:any) => !e.message.includes(wrong.CANDIDATE_RPC_56) && e.message.includes('CANDIDATE_RPC_56'));
  assert.throws(() => deploymentConfig({}), /CANDIDATE_MYSQL_PASSWORD/);
});

test('each configured chain accepts a comma-separated RPC list and validates every entry', () => {
  const input = { ...config(), CANDIDATE_RPC_56: 'https://first.example.test, https://second.example.test,https://first.example.test',
    CANDIDATE_RPC_1: 'https://eth-one.example.test,https://eth-two.example.test' };
  const app = deploymentConfig(input).app;
  assert.equal(app.CANDIDATE_RPC_56, 'https://first.example.test,https://second.example.test');
  assert.equal(app.CANDIDATE_RPC_1, input.CANDIDATE_RPC_1);
  input.CANDIDATE_RPC_56 = 'https://first.example.test,private-invalid-sentinel';
  assert.throws(() => deploymentConfig(input), (e:any) => e.message.includes('CANDIDATE_RPC_56') && !e.message.includes('private-invalid-sentinel'));
});

test('Uniswap authentication is optional, server-only and validated without exposing its value', () => {
  const app = deploymentConfig({ ...config(), CANDIDATE_UNISWAP_API_KEY: 'test-only-authorized-key' }).app;
  assert.equal(app.CANDIDATE_UNISWAP_API_KEY, 'test-only-authorized-key');
  assert.throws(() => deploymentConfig({ ...config(), CANDIDATE_UNISWAP_API_KEY: 'invalid\nsecret' }), (e:any) => e.message === 'CANDIDATE_UNISWAP_API_KEY 格式错误。');
});

test('DexPaprika credentials follow the deployment allowlist without exposing invalid values', () => {
  const name = 'CANDIDATE_DEXPAPRIKA_API_KEY';
  assert.equal(deploymentConfig({ ...config(), [name]: 'api_test-only-dexpaprika' }).app[name], 'api_test-only-dexpaprika');
  assert.equal(deploymentConfig(config()).app[name], undefined);
  assert.throws(() => deploymentConfig({ ...config(), [name]: 'invalid\nsecret' }), (e:any) => e.message === `${name} 格式错误。`);
});
