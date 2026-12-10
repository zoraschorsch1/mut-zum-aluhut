import test from 'node:test';
import assert from 'node:assert/strict';
import {server} from './support.mjs';
test('VPS: PHP-Backport-Ausnahme verlangt exakt geprüfte Ubuntu-Pakete und den passenden Interpreter',async t=>{
  const app=await server();t.after(()=>app.close());
  const baseline={action:'php-baseline',version:'8.5.4',os:{ID:'ubuntu',VERSION_ID:'26.04'},binary:'/usr/bin/php8.5',packages:Object.fromEntries(['php8.5-cli','php8.5-common','php8.5-fpm'].map(name=>[name,'8.5.4-0ubuntu1.6']))};
  assert.equal(app.fixture(baseline),true);
  for(const patch of [{version:'8.5.3'},{os:{ID:'debian',VERSION_ID:'26.04'}},{os:{ID:'ubuntu',VERSION_ID:'24.04'}},{binary:'/usr/local/bin/php'},{packages:{}},{packages:{...baseline.packages,'php8.5-fpm':'8.5.4-0ubuntu1.5'}}])assert.equal(app.fixture({...baseline,...patch}),false);
  for(const version of ['8.4.28','8.5.13','8.6.0'])assert.equal(app.fixture({...baseline,version,os:{},packages:{},binary:'/custom/php'}),true);
  assert.equal(app.fixture({...baseline,version:'8.3.1'}),false);
});
