import {Miniflare} from 'miniflare';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
const origin='https://test.example';
let identity='one';
const mf=new Miniflare({workers:[{name:"rainy",
  modules:true,modulesRoot:resolve(process.argv[2]),scriptPath:resolve(process.argv[2],'worker.js'),modulesRules:[{type:'Text',include:['**/*.sql']}],
  compatibilityDate:'2026-04-01',compatibilityFlags:['nodejs_compat'],
  d1Databases:['DB'],r2Buckets:['PDF'],bindings:{QR_KEY:'ab'.repeat(32),MS_CLIENT_ID:'test',MS_CLIENT_SECRET:'test'},
  outboundService:async req=>{
    if(req.url.endsWith('/token'))return Response.json({access_token:'fake',expires_in:3600});
    if(req.url.includes('/v1.0/me?'))return Response.json({id:identity,mail:identity+'@example.org'});
    if(req.url.endsWith('/sendMail'))return new Response(null,{status:202});
    return new Response(null,{status:403});
  }
}]});
let cookie='',csrf='';
async function call(path,method='GET',data){
  const headers={origin,cookie,'X-CSRF-Token':csrf};
  if(data&&!(data instanceof FormData)){headers['content-type']='application/json';data=JSON.stringify(data)}
  if(data instanceof FormData){const r=new Response(data);headers['content-type']=r.headers.get('content-type');data=await r.arrayBuffer()}
  return mf.dispatchFetch(origin+path,{method,headers,body:data,redirect:'manual'});
}
async function login(){
  const start=await call('/auth/outlook');
  assert.equal(start.status,303);
  cookie=start.headers.get('set-cookie').split(';')[0];
  const state=new URL(start.headers.get('location')).searchParams.get('state');
  const end=await call('/auth/callback?code=test&state='+state);
  assert.equal(end.headers.get('location'),'/');
  cookie=end.headers.get('set-cookie').split(';')[0];
  const library=await (await call('/api/admin/state')).json();
  csrf=library.csrf;
  return library;
}
try{
  assert.equal((await call('/healthz')).status,200);
  await login();
  const form=new FormData(),pdf='%PDF-1.7\nfixture\n%%EOF';
  form.append('pdf',new Blob([pdf],{type:'application/pdf'}),'test.pdf');
  form.append('maxDownloads','1');
  const uploaded=await call('/api/admin/documents','POST',form);
  assert.equal(uploaded.status,201);
  const path='/api/admin/documents/'+(await uploaded.json()).id;
  const link=await (await call(path+'/link')).json();
  assert.match(link.png,/^data:image\/png;base64,iVBOR/);
  const pub='/api/public/'+link.url.split('/').pop();
  assert.equal((await call(path+'/email','POST',{to:'a@example.org',message:'',delivery:'pdf'})).status,204);
  cookie='';
  assert.equal(await (await call(pub+'/preview')).text(),pdf);
  const downloads=await Promise.all([call(pub+'/download'),call(pub+'/download')]);
  assert.deepEqual(downloads.map(r=>r.status).sort(),[200,410]);
  await login();
  assert.equal((await call(path+'/link','POST',{action:'rotate'})).status,204);
  const next=await (await call(path+'/link')).json();
  assert.notEqual(next.url,link.url);
  await call(path+'/link','POST',{action:'revoke'});
  assert.equal((await call('/api/public/'+next.url.split('/').pop()+'/open')).status,410);
  identity='two';
  assert.equal((await login()).documents.length,0);
  assert.equal((await call(path+'/preview')).status,404);
  console.log('Cloud smoke test passed');
}finally{await mf.dispose()}
