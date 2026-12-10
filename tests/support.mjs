import {spawn, spawnSync} from 'node:child_process';
import {mkdtemp,writeFile,rm,mkdir} from 'node:fs/promises';
import {resolve,join,sep} from 'node:path';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {existsSync} from 'node:fs';
import {request as httpRequest} from 'node:http';
import assert from 'node:assert/strict';

export const root=resolve(import.meta.dirname,'..');
export async function finishCeremony(admin) {
  for(const kind of ['presentation','words'])for(const rank of [3,2,1])await admin.call('ceremony-step',{kind,rank,generation:admin.state.event.generation});
  await admin.call('ceremony-finish',{generation:admin.state.event.generation});
}
const runtime=join(root,'.runtime');
const bundledPhp=join(runtime,'php','php.exe');
const useBundledPhp=!process.env.PHP_BINARY&&existsSync(bundledPhp);
export const php=process.env.PHP_BINARY || (useBundledPhp?bundledPhp:'php');
export const phpArgs=[...(useBundledPhp?['-d',`extension_dir=${join(runtime,'php','ext')}`,'-d','extension=pdo_sqlite','-d','extension=mbstring']:[]),'-d','memory_limit=128M'];
// Unlike Fetch in recent Node releases, node:http sends an explicit Host header.
// Transport-security tests must exercise the header that actually reaches PHP.
export function request(url,{method='GET',headers={},body,timeoutMs=15000}={}) {
  return new Promise((resolve,reject)=>{
    const req=httpRequest(url,{method,headers},res=>{
      const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('error',reject);
      res.on('end',()=>{
        const responseHeaders=new Headers();
        for(let i=0;i<res.rawHeaders.length;i+=2)responseHeaders.append(res.rawHeaders[i],res.rawHeaders[i+1]);
        resolve(new Response(method==='HEAD'?null:Buffer.concat(chunks),{status:res.statusCode,headers:responseHeaders}));
      });
    });
    req.setTimeout(timeoutMs,()=>req.destroy(new Error('Test HTTP request timed out')));
    req.on('error',reject);req.end(body);
  });
}
export async function server({local=true,https=false,config={},seedPresentations=true,seedRecordings=true}={}) {
  await mkdir(runtime,{recursive:true});
  const storage=await mkdtemp(join(runtime,'security-'));
  await mkdir(join(storage,'tmp'));
  const configFile=join(storage,'config.php');
  await writeFile(configFile,`<?php return json_decode('${JSON.stringify(config).replaceAll('\\','\\\\').replaceAll("'","\\'")}', true);`);
  const portServer=createServer();portServer.listen(0,'127.0.0.1');await once(portServer,'listening');
  const port=portServer.address().port;await new Promise(r=>portServer.close(r));
  const env={...process.env,VSTA_STORAGE:storage,VSTA_DSN:'sqlite:'+join(storage,'vsta.sqlite'),VSTA_CONFIG_FILE:configFile,VSTA_SETUP_TOKEN:'',VSTA_PUBLIC_ORIGIN:'',VSTA_LOCAL:local?'1':'0',VSTA_TEST_ROUTER:'1',VSTA_TEST_HTTPS:https?'1':'0'};
  const child=spawn(php,[...phpArgs,'-d',`sys_temp_dir=${join(storage,'tmp')}`,'-d','display_errors=0','-d','display_startup_errors=0','-d','zend.exception_ignore_args=1','-d','expose_php=0','-S',`127.0.0.1:${port}`,'-t',join(root,'public'),join(root,'tests/router.php')],{cwd:root,env,windowsHide:true,stdio:['ignore','ignore','pipe']});
  let logs='',spawnError;child.stderr.on('data',b=>logs+=b);child.on('error',e=>spawnError=e);
  const url=`http://127.0.0.1:${port}`;
  let ready=false;
  for(let i=0;i<60;i++) {
    if(spawnError)throw spawnError;
    try{await fetch(url,{redirect:'manual'});ready=true;break;}catch{}
    await new Promise(r=>setTimeout(r,50));
  }
  assert.ok(ready,logs);
  return {
    storage,url,get logs(){return logs;},
    async close(){
      if(child.exitCode===null){const exited=once(child,'exit');child.kill();await exited;}
      const absolute=resolve(storage);
      if(!absolute.startsWith(resolve(runtime)+sep+'security-'))throw Error('Unexpected cleanup path');
      await rm(absolute,{recursive:true,force:true});
    },
    fixture(input){
      const result=spawnSync(php,[...phpArgs,join(root,'tests/fixture.php')],{cwd:root,env,input:JSON.stringify(input),encoding:'utf8',windowsHide:true});
      assert.equal(result.status,0,result.stderr);return JSON.parse(result.stdout);
    },
    preflight(){
      const result=spawnSync(php,[...phpArgs,join(root,'scripts/check-production.php'),'--json'],{cwd:root,env,encoding:'utf8',windowsHide:true});
      assert.equal(result.stderr,'');return {status:result.status,...JSON.parse(result.stdout)};
    },
    reset(args,input=''){
      // An empty string can leave a synchronous Windows pipe waiting for input.
      // Use a null stdin for EOF tests, and bound helpers so failures cannot hang the suite.
      return spawnSync(php,[...phpArgs,join(root,'scripts/reset.php'),...args],{cwd:root,env,input:input||undefined,stdio:[input?'pipe':'ignore','pipe','pipe'],timeout:30000,encoding:'utf8',windowsHide:true});
    },
    client(ip='127.0.0.1'){
      return {cookie:'',state:null,lastResponse:null,ip,
        get sid(){return this.cookie.slice(this.cookie.indexOf('=')+1);},
        async call(action='state',body,expected=200,{headers={},raw,method}={}) {
          const response=await request(`${url}/api.php?action=${action}`,{method:method||(body===undefined&&raw===undefined?'GET':'POST'),headers:{Cookie:this.cookie,'X-Test-Client-IP':this.ip,...(!local&&config.public_origin?{Host:new URL(config.public_origin).host}:{}),...(body!==undefined||raw!==undefined?{'Content-Type':'application/json','X-CSRF-Token':this.state?.csrf||''}:{}),...headers},body:raw??(body===undefined?undefined:JSON.stringify(body))});
          this.lastResponse=response;
          for(const value of response.headers.getSetCookie())this.cookie=value.split(';')[0];
          const responseText=await response.text();
          let result;
          try { result=JSON.parse(responseText); } catch { throw new Error(`${action}: HTTP ${response.status}: ${responseText.slice(0,1600)}`); }
          assert.equal(response.status,expected,`${action}: ${JSON.stringify(result)}`);
          // Unrelated suites use explicit completed-onboarding fixtures; recording suites opt out.
          if(seedRecordings && action==='register' && response.status===200 && result.me){
            const prepared=spawnSync(php,[...phpArgs,join(root,'tests/fixture.php')],{cwd:root,env,input:JSON.stringify({action:'player-recording',id:result.me.id}),encoding:'utf8',windowsHide:true});
            assert.equal(prepared.status,0,prepared.stderr);
            this.state=result;
            result=await this.call();
          }
          // Legacy suites exercise voting/auth, not conversion. Explicitly prepare their decks.
          // Presentation suites disable this fixture and test the real start/upload gates.
          if(seedPresentations && action==='register' && response.status===200 && result.me?.presentation?.isPresenter){
            const prepared=spawnSync(php,[...phpArgs,join(root,'tests/fixture.php')],{cwd:root,env,input:JSON.stringify({action:'presentation-ready',id:result.me.id}),encoding:'utf8',windowsHide:true});
            assert.equal(prepared.status,0,prepared.stderr);
            result.me.presentation=JSON.parse(prepared.stdout).presentation;
          }
          if(result.csrf)this.state=result;
          return result;
        },
      };
    },
  };
}
