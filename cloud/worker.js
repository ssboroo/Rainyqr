import {Buffer} from 'node:buffer';
import {createHash,createHmac,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import QRCode from 'qrcode/lib/server.js';
import schema from './schema.sql';
import {exchange,sendOutlook,validMailbox,base,scope} from './graph.ts';

const random=()=>randomBytes(32).toString('base64url');
const hash=b=>createHash('sha256').update(b).digest('hex');
const json=Response.json.bind(Response);
const error=(status,message='Үйлдлийг гүйцэтгэж чадсангүй.')=>json({error:message},{status});
const done=()=>new Response(null,{status:204});
const day=86400000;
const status=d=>d.revoked?'revoked':d.expires && d.expires<=Date.now()?'expired':d.max_downloads && d.downloads>=d.max_downloads?'limit':'active';
const clean=s=>typeof s==='string'?s.replace(/[\x00-\x1f\x7f/\\]/g,'').trim().slice(0,180).toWellFormed():'';
const cookies=(req,name)=>req.headers.get('cookie')?.split(/; */).find(s=>s.startsWith(name+'='))?.slice(name.length+1)||'';
function redirect(url,name,value,age){
  return new Response(null,{status:303,headers:{Location:url,'Set-Cookie':name+'='+value+'; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age='+age}});
}
function encrypt(key,data){
  const iv=randomBytes(12), cipher=createCipheriv('aes-256-gcm',key,iv);
  return Buffer.concat([iv,cipher.update(Buffer.from(JSON.stringify(data))),cipher.final(),cipher.getAuthTag()]).toString('base64url');
}
function decrypt(key,value){
  const b=Buffer.from(value,'base64url'), cipher=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));
  cipher.setAuthTag(b.subarray(-16));
  return JSON.parse(Buffer.concat([cipher.update(b.subarray(12,-16)),cipher.final()]).toString());
}
function options(b){
  const expires=b.expires?Date.parse(b.expires):null,max=b.maxDownloads?Number(b.maxDownloads):null;
  if(expires!==null && !(expires>Date.now()) || max!==null && (!Number.isInteger(max)||max<1||max>1000000))return null;
  return [expires,max];
}
let ready=false;
async function route(req,env){
  const u=new URL(req.url),p=u.pathname,origin=u.origin,method=req.method;
  const asset=path=>env.ASSETS.fetch(new URL(path,origin).href);
  if(p==='/')return asset('/index.html');
  if(p==='/logo')return asset('/logo.png');
  if(/^\/d\/[\w-]{43}$/.test(p))return asset('/viewer.html');
  if(p==='/api/brand')return json({organization:'RAINY QR Secure',outlook:true});
  if(!/^\/(api|auth)\//.test(p)&&p!=='/healthz')return env.ASSETS.fetch(req);
  if(!env.DB || !env.PDF || !/^[a-f0-9]{64}$/i.test(env.QR_KEY||'') || !env.MS_CLIENT_ID || !env.MS_CLIENT_SECRET)
    return error(503,'Cloudflare болон Microsoft тохиргоо дутуу байна.');
  if(env.PUBLIC_ORIGIN && env.PUBLIC_ORIGIN!==origin)return error(403);
  const db=env.DB,key=Buffer.from(env.QR_KEY,'hex'),now=Date.now();
  const q=(sql,...args)=>args.length?db.prepare(sql).bind(...args):db.prepare(sql);
  if(!ready){await db.batch(schema.trim().split('\n').filter(Boolean).map(line=>q(line)));ready=true}
  if(p==='/healthz')return json({status:'ok'});
  const callback=origin+'/auth/callback';
  const sid=hash(cookies(req,'__Host-rainy'));
  const save=(id,data,end)=>q('INSERT INTO sessions VALUES(?,?,?)',id,encrypt(key,data),end).run();
  const log=(d,action,ok=1)=>q('INSERT INTO events VALUES(?,?,?,?,?)',d.owner,now,d.name,action,ok);
  if(p==='/auth/outlook' && method==='GET'){
    const state=random(),verifier=random(),browser=random();
    await q('DELETE FROM sessions WHERE expires<=?',now).run();
    await save(hash(browser+state),{verifier},now+300000);
    return redirect(base+'authorize?'+new URLSearchParams({client_id:env.MS_CLIENT_ID,redirect_uri:callback,
      response_type:'code',prompt:'select_account',scope,state,code_challenge_method:'S256',
      code_challenge:createHash('sha256').update(verifier).digest('base64url')}),'__Host-flow',browser,300);
  }
  if(p==='/auth/callback'){
    try{
      const browser=cookies(req,'__Host-flow'),state=u.searchParams.get('state'),code=u.searchParams.get('code');
      if(!browser||!state||!code)throw Error();
      const flow=await q('DELETE FROM sessions WHERE id=? AND expires>? RETURNING value',hash(browser+state),now).first();
      const account=await exchange(env,callback,code,decrypt(key,flow.value).verifier);
      const id=random();
      await q('DELETE FROM sessions WHERE id=?',sid).run();
      await save(hash(id),{...account,csrf:random()},account.expires);
      return redirect('/','__Host-rainy',id,Math.floor((account.expires-Date.now())/1000));
    }catch{return redirect('/?login=failed','__Host-flow','',0)}
  }
  async function read(d){
    const file=await env.PDF.get(d.id);
    if(!file)throw Error();
    const bytes=Buffer.from(await file.arrayBuffer());
    if(hash(bytes)!==d.checksum)throw Error();
    return bytes;
  }
  const pdf=(d,bytes,download)=>new Response(bytes,{headers:{'Content-Type':'application/pdf',
    'Content-Disposition':(download?'attachment':'inline')+"; filename=document.pdf; filename*=UTF-8''"+encodeURIComponent(d.name).replaceAll("'","%27")}});
  const pub=p.match(/^\/api\/public\/([\w-]{43})\/(open|preview|download)$/);
  if(pub && method==='GET'){
    const d=await q('SELECT * FROM docs WHERE hash=?',hash(pub[1])).first(),action=pub[2];
    if(!d)return json({status:'missing'},{status:404});
    if(status(d)!=='active')return json({status:status(d)},{status:410});
    const bytes=action==='open'?null:await read(d);
    const change=action==='download'?'downloads=downloads+1, download_count=download_count+1':
      action==='open'?'access_count=access_count+1':'downloads=downloads';
    const result=await q('UPDATE docs SET '+change+' WHERE id=? AND hash=? AND revoked=0 AND (expires IS NULL OR expires>?) AND (max_downloads IS NULL OR downloads<max_downloads)',d.id,d.hash,Date.now()).run();
    if(!result.meta.changes)return json({status:'revoked'},{status:410});
    await log(d,action).run();
    return bytes?pdf(d,bytes,action==='download'):json({name:d.name,size:d.size,created:d.created,expires:d.expires,code:200});
  }
  const row=await q('SELECT value FROM sessions WHERE id=? AND expires>?',sid,now).first();
  if(!row)return error(401,'Outlook-оор нэвтэрнэ үү.');
  const {owner,csrf,address,token}=decrypt(key,row.value);
  if(!owner||!csrf)return error(401);
  if(method!=='GET'&&(req.headers.get('Origin')!==origin||req.headers.get('X-CSRF-Token')!==csrf))return error(403);
  if(p==='/api/admin/logout'&&method==='POST'){
    await q('DELETE FROM sessions WHERE id=?',sid).run();
    return new Response(null,{status:204,headers:{'Set-Cookie':'__Host-rainy=; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'}});
  }
  if(p==='/api/admin/state'){
    const [docs,logs,totals,activity]=await db.batch([
      q('SELECT id,name,size,checksum,created,expires,max_downloads,downloads,revoked,access_count,download_count FROM docs WHERE owner=? ORDER BY created DESC',owner),
      q('SELECT occurred,document_name,action,success FROM events WHERE owner=? ORDER BY occurred DESC LIMIT 100',owner),
      q('SELECT action,count(*) AS n FROM events WHERE owner=? AND success=1 GROUP BY action',owner),
      q('SELECT occurred/86400000 AS day,action,count(*) AS count FROM events WHERE owner=? AND occurred>=? GROUP BY day,action',owner,now-30*day)]);
    return json({outlook:true,mailFrom:address,csrf,demoEnds:null,documents:docs.results.map(d=>({...d,status:status(d)})),
      logs:logs.results,totals:Object.fromEntries(totals.results.map(r=>[r.action,r.n])),activity:activity.results});
  }
  const sign=nonce=>createHmac('sha256',key).update('qr:'+nonce).digest('base64url');
  if(p==='/api/admin/documents'&&method==='POST'){
    if(Number(req.headers.get('Content-Length'))>11*1024*1024)return error(413);
    const body=Object.fromEntries(await req.formData()),file=body.pdf,opt=options(body);
    const name=clean(file?.name);
    if(!opt||!name.toLowerCase().endsWith('.pdf')||file.size>10485760)return error(400);
    const data=Buffer.from(await file.arrayBuffer());
    if(!data.subarray(0,8).toString().startsWith('%PDF-')||!data.subarray(-1024).toString().trimEnd().endsWith('%%EOF'))return error(400);
    const id=crypto.randomUUID(),nonce=random(),checksum=hash(data);
    await env.PDF.put(id,data);
    try{
      await db.batch([q('INSERT INTO docs(id,owner,name,size,checksum,created,nonce,hash,expires,max_downloads) VALUES(?,?,?,?,?,?,?,?,?,?)',id,owner,name,file.size,checksum,now,nonce,hash(sign(nonce)),...opt),log({owner,name},'upload')]);
    }catch(e){
      await env.PDF.delete(id);
      if(String(e).includes('storage_limit'))return error(413,'9 ГБ багтаамж дүүрсэн байна.');
      throw e;
    }
    return json({id},{status:201});
  }
  const m=p.match(/^\/api\/admin\/documents\/([\w-]+)(?:\/(preview|link|email))?$/);
  if(!m)return error(404);
  const d=await q('SELECT * FROM docs WHERE id=? AND owner=?',m[1],owner).first();
  if(!d)return error(404);
  const url=origin+'/d/'+sign(d.nonce);
  const png=()=>QRCode.toBuffer(url,{width:256,margin:4});
  if(method==='GET'&&m[2]==='preview')return pdf(d,await read(d),false);
  if(method==='GET'&&m[2]==='link'&&status(d)==='active')
    return json({url,png:'data:image/png;base64,'+(await png()).toString('base64')});
  if(method==='DELETE'&&!m[2]){
    await db.batch([q('DELETE FROM docs WHERE id=? AND owner=?',d.id,owner),log(d,'delete')]);
    await env.PDF.delete(d.id);
    return done();
  }
  if(!['POST','PATCH'].includes(method))return error(404);
  const b=await req.json();
  if(method==='PATCH'&&!m[2]){
    const name=clean(b.name);
    if(!name.toLowerCase().endsWith('.pdf'))return error(400,'Файлын нэр .pdf өргөтгөлтэй байна.');
    await db.batch([q('UPDATE docs SET name=? WHERE id=? AND owner=?',name,d.id,owner),log(d,'rename')]);
    return done();
  }
  if(method==='POST'&&m[2]==='link'){
    const opt=options(b),nonce=random();
    let op;
    if(b.action==='revoke')op=q('UPDATE docs SET revoked=1 WHERE id=? AND owner=?',d.id,owner);
    else if(!opt)return error(400);
    else if(b.action==='rotate')op=q('UPDATE docs SET revoked=0,downloads=0,nonce=?,hash=?,expires=?,max_downloads=? WHERE id=? AND owner=?',nonce,hash(sign(nonce)),...opt,d.id,owner);
    else if(b.action==='settings')op=q('UPDATE docs SET expires=?,max_downloads=? WHERE id=? AND owner=?',...opt,d.id,owner);
    else return error(400);
    await db.batch([op,log(d,b.action)]);
    return done();
  }
  if(method==='POST'&&m[2]==='email'){
    if(!validMailbox(b.to)||typeof b.message!=='string'||b.message.length>1000||status(d)!=='active')return error(400);
    const attach=b.delivery==='pdf';
    if(attach&&d.size>2800000)return error(413,'QR холбоос сонгоно уу.');
    const result=await sendOutlook(token,b.to,'PDF · '+d.name,[b.message,d.name,attach?'':url].filter(Boolean).join('\n\n'),
      attach?d.name:'rainy-qr.png',attach?'application/pdf':'image/png',attach?await read(d):await png());
    await log(d,'email',Number(result===202)).run();
    return result===202?done():error(502,'Outlook илгээлтийг баталгаажуулсангүй.');
  }
  return error(404);
}
export default {
  async fetch(req,env){
    let r;
    try{r=await route(req,env)}catch(e){console.error(e.name);r=error(500)}
    const response=new Response(r.body,r);
    response.headers.set('Cache-Control','private, no-store');
    response.headers.set('Referrer-Policy','no-referrer');
    response.headers.set('X-Content-Type-Options','nosniff');
    response.headers.set('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; font-src 'self' data: blob:; frame-ancestors 'self'; object-src 'none'; base-uri 'none'");
    return response;
  }
};
