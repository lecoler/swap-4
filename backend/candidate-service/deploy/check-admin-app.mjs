// Run on the application host. Credentials arrive only over SSH stdin.
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

const require=createRequire('/opt/muskswap-candidate/current/package.json');
const {createConnection}=require('mysql2/promise');
const ensure=(ok,code)=>{if(!ok)throw Error(code);};

async function main(){
  let text='';
  for await(const chunk of process.stdin){
    text+=chunk.toString();
    ensure(Buffer.byteLength(text)<=4096,'ADMIN_APP_INPUT_TOO_LARGE');
  }
  const data=JSON.parse(text);
  ensure(Object.keys(data).length===1&&typeof data.adminPassword==='string'
    &&data.adminPassword.length>=20&&data.adminPassword.length<=256,'ADMIN_APP_INPUT_INVALID');
  const config={host:'192.168.0.234',port:3306,user:'muskswap_admin',password:data.adminPassword,
    connectTimeout:5000,ssl:{ca:await readFile('/etc/muskswap-candidate/mysql-ca.pem'),rejectUnauthorized:true}};
  const db=await createConnection(config);
  const name='admin_access_check_'+randomUUID().replaceAll('-','');
  let created=false;
  try{
    const [identity]=await db.query('SELECT CURRENT_USER() AS account');
    ensure(identity[0].account==='muskswap_admin@192.168.0.104','ADMIN_APP_HOST_MISMATCH');
    const [tls]=await db.query("SHOW SESSION STATUS LIKE 'Ssl_cipher'");
    ensure(Boolean(tls[0]?.Value),'ADMIN_APP_TLS_MISSING');
    const [rows]=await db.query('SHOW GRANTS');
    const grants=rows.map(row=>Object.values(row)[0]).join('\n');
    ensure(['WITH GRANT OPTION','CREATE USER','SUPER','SYSTEM_USER'].every(p=>grants.includes(p)),
      'ADMIN_APP_PRIVILEGES_MISSING');
    console.log('ADMIN_APP_LOGIN_TLS_AND_GRANTS_OK');
    await db.query('USE `routefi_admin`');
    console.log('ADMIN_APP_ROUTEFI_DATABASE_ACCESS_OK');
    await db.query('CREATE DATABASE `'+name+'`');created=true;
    await db.query('CREATE TABLE `'+name+'`.probe(id INT PRIMARY KEY,value INT)');
    await db.query('INSERT INTO `'+name+'`.probe VALUES(1,1)');
    await db.query('UPDATE `'+name+'`.probe SET value=2 WHERE id=1');
    const [value]=await db.query('SELECT value FROM `'+name+'`.probe WHERE id=1');
    ensure(value[0]?.value===2,'ADMIN_APP_CRUD_FAILED');
    await db.query('DELETE FROM `'+name+'`.probe WHERE id=1');
    const [empty]=await db.query('SELECT COUNT(*) AS count FROM `'+name+'`.probe');
    ensure(empty[0].count===0,'ADMIN_APP_DELETE_FAILED');
    console.log('ADMIN_APP_CREATE_DATABASE_TABLE_AND_CRUD_OK');
  }finally{
    try{if(created)await db.query('DROP DATABASE `'+name+'`');}
    finally{await db.end();}
  }
  console.log('ADMIN_APP_TEST_DATABASE_CLEANUP_OK');
  // Do not treat arbitrary network/driver errors as proof of authentication denial.
  for(const [code,options,errors] of [
    ['ADMIN_APP_PLAINTEXT_REJECTED_OK',{...config,ssl:undefined},[1045,3159]],
    ['ADMIN_APP_WRONG_PASSWORD_REJECTED_OK',{...config,password:randomUUID()+randomUUID()},[1045]],
  ]){
    let connection,error;
    try{connection=await createConnection(options);}catch(e){error=e;}
    if(connection)await connection.end();
    ensure(!connection&&errors.includes(error?.errno),'ADMIN_APP_DENIAL_CHECK_FAILED');
    console.log(code);
  }
  console.log('ADMIN_APP_VERIFICATION_OK');
}

main().catch(error=>{
  const code=String(error.message);
  console.error(/^[A-Z_]{5,100}$/.test(code)?code:'ADMIN_APP_VERIFICATION_FAILED');
  process.exitCode=1;
});
