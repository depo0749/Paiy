import {Router} from 'express';
import {createCipheriv,createDecipheriv,createHash,randomBytes,randomUUID} from 'node:crypto';
import https from 'node:https';
import {lookup as dnsLookup} from 'node:dns/promises';
import {isIP,type LookupFunction} from 'node:net';
import {z} from 'zod';
import {pool} from './db.js';
import {config} from './config.js';
import {connection as redis} from './queue.js';

export const aiRouter=Router();
type ProviderHttpResult={status:number;data:any};
function isPublicAddress(address:string):boolean {
  const family=isIP(address);
  if(family===4){
    const p=address.split('.').map(Number);
    const [a,b]=p;
    if(p.length!==4||p.some(n=>!Number.isInteger(n)||n<0||n>255))return false;
    if(a===0||a===10||a===127||a>=224)return false;
    if(a===100&&b>=64&&b<=127)return false;
    if(a===169&&b===254)return false;
    if(a===172&&b>=16&&b<=31)return false;
    if(a===192&&(b===0||b===168))return false;
    if(a===192&&b===88&&p[2]===99)return false;
    if(a===198&&(b===18||b===19||b===51&&p[2]===100))return false;
    if(a===203&&b===0&&p[2]===113)return false;
    return true;
  }
  if(family===6){
    const ip=address.toLowerCase().split('%')[0];
    if(ip.startsWith('::ffff:')||ip==='::'||ip==='::1'||ip.startsWith('fc')||ip.startsWith('fd')||
       /^fe[89ab]/.test(ip)||ip.startsWith('ff')||ip.startsWith('2001:db8:'))return false;
    return /^[23]/.test(ip);
  }
  return false;
}
async function postCompatibleJson(url:string,headers:Record<string,string>,body:unknown):Promise<ProviderHttpResult>{
  const target=new URL(url);
  const host=target.hostname.replace('[','').replace(']','').toLowerCase();
  if(target.protocol!=='https:'||target.username||target.password||target.hash||
     (target.port!==''&&target.port!=='443')||!host||isIP(host)||
     host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local')||
     host.endsWith('.internal')||host.endsWith('.test')) {
    throw new Error('UNSAFE_OPENAI_COMPATIBLE_URL');
  }
  const addresses=await dnsLookup(host,{all:true,verbatim:true});
  if(!addresses.length||addresses.some(a=>!isPublicAddress(a.address))) {
    throw new Error('OPENAI_COMPATIBLE_HOST_MUST_RESOLVE_TO_PUBLIC_IPS');
  }
  const selected=addresses[0];
  const pinnedLookup=((_hostname:string,options:unknown,callback:(...args:any[])=>void)=>{
    if(options&&typeof options==='object'&&'all' in options&&(options as {all?:boolean}).all)callback(null,addresses);
    else callback(null,selected.address,selected.family);
  }) as LookupFunction;
  return await new Promise<ProviderHttpResult>((resolve,reject)=>{
    const request=https.request(target,{
      method:'POST',headers,servername:host,lookup:pinnedLookup,
      signal:AbortSignal.timeout(90_000),
    },response=>{
      const chunks:Buffer[]=[];let size=0;
      response.on('data',(chunk:Buffer)=>{
        size+=chunk.length;
        if(size>2*1024*1024){request.destroy(new Error('PROVIDER_RESPONSE_TOO_LARGE'));return;}
        chunks.push(Buffer.from(chunk));
      });
      response.on('end',()=>{
        let data:any;
        try{data=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{reject(new Error('INVALID_PROVIDER_JSON_RESPONSE'));return;}
        resolve({status:response.statusCode??0,data});
      });
      response.on('error',reject);
    });
    request.on('error',reject);
    request.end(JSON.stringify(body));
  });
}
async function aiChatRateLimit(req:import('express').Request,res:import('express').Response,next:import('express').NextFunction){
  try{
    const id=res.locals.userId as string;
    const bucket=Math.floor(Date.now()/60_000);
    const key='rate:ai-chat:'+id+':'+bucket;
    const count=await redis.incr(key);
    if(count===1)await redis.expire(key,61);
    if(count>30){res.setHeader('Retry-After','60');res.status(429).json({error:'AI_RATE_LIMITED',message:'Dakikada en fazla 30 doğrudan AI isteği gönderebilirsin.'});return;}
    next();
  }catch(e){next(e);}
}

const key=createHash('sha256').update(config.ENCRYPTION_KEY).digest();
function encrypt(value:string){const iv=randomBytes(12);const cipher=createCipheriv('aes-256-gcm',key,iv);const body=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);return [iv.toString('base64'),cipher.getAuthTag().toString('base64'),body.toString('base64')].join('.');}
function decrypt(value:string){const [iv,tag,body]=value.split('.');if(!iv||!tag||!body)throw new Error('Stored AI credential is malformed');const decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(iv,'base64'));decipher.setAuthTag(Buffer.from(tag,'base64'));return Buffer.concat([decipher.update(Buffer.from(body,'base64')),decipher.final()]).toString('utf8');}
const user=(res:any)=>res.locals.userId as string;
const messageSchema=z.object({role:z.enum(['system','user','assistant']),content:z.string().min(1).max(30000)});
export type AIMessage=z.infer<typeof messageSchema>;

export async function executeAI(connectionId:string,userId:string,messages:AIMessage[]){
  const owned=await pool.query('SELECT id,provider,model,base_url,encrypted_api_key FROM ai_connections WHERE id=$1 AND user_id=$2',[connectionId,userId]);
  if(!owned.rowCount)throw new Error('AI_CONNECTION_NOT_FOUND');
  const c=owned.rows[0];const secret=decrypt(c.encrypted_api_key);
  const headers:Record<string,string>={'Content-Type':'application/json'};let url='',body:any={};
  if(c.provider==='anthropic'){url=c.base_url.replace(/\/$/,'')+'/v1/messages';headers['x-api-key']=secret;headers['anthropic-version']='2023-06-01';body={model:c.model,max_tokens:2048,messages:messages.filter(m=>m.role!=='system'),system:messages.find(m=>m.role==='system')?.content};}
  else if(c.provider==='google'){url=c.base_url.replace(/\/$/,'')+'/v1beta/models/'+encodeURIComponent(c.model)+':generateContent';headers['x-goog-api-key']=secret;body={contents:messages.filter(m=>m.role!=='system').map(m=>({role:m.role==='assistant'?'model':'user',parts:[{text:m.content}]})),...(messages.find(m=>m.role==='system')?{systemInstruction:{parts:[{text:messages.find(m=>m.role==='system')!.content}]}}:{})};}
  else{url=c.base_url.replace(/\/$/,'')+'/chat/completions';headers.Authorization='Bearer '+secret;body={model:c.model,messages,temperature:0.2};}
  let responseStatus:number;let data:any;
  if(c.provider==='openai-compatible'){
    const result=await postCompatibleJson(url,headers,body);responseStatus=result.status;data=result.data;
  }else{
    const response=await fetch(url,{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(90000),redirect:'error'});
    responseStatus=response.status;
    try{data=await response.json() as any;}catch{throw new Error('INVALID_PROVIDER_JSON_RESPONSE');}
  }
  if(responseStatus<200||responseStatus>=300)throw new Error('PROVIDER_ERROR '+responseStatus+': '+String(data?.error?.message??data?.message??'AI provider rejected the request').slice(0,500));
  const content=c.provider==='anthropic'?data.content?.filter((x:any)=>x.type==='text').map((x:any)=>x.text).join('\n'):c.provider==='google'?data.candidates?.[0]?.content?.parts?.map((x:any)=>x.text).join('\n'):data.choices?.[0]?.message?.content;
  if(typeof content!=='string')throw new Error('INVALID_PROVIDER_RESPONSE');
  return {message:{role:'assistant' as const,content},model:c.model,provider:c.provider};
}

const connectionInput=z.object({provider:z.enum(['openai','anthropic','google','openai-compatible']),label:z.string().trim().min(1).max(80),apiKey:z.string().min(8).max(500),model:z.string().trim().min(1).max(160),baseUrl:z.string().url().optional()});
aiRouter.get('/connections',async(req,res,next)=>{try{const q=await pool.query('SELECT id,provider,label,model,base_url AS "baseUrl",created_at AS "createdAt" FROM ai_connections WHERE user_id=$1 ORDER BY created_at DESC',[user(req)]);res.json({connections:q.rows});}catch(e){next(e);}});
aiRouter.post('/connections',async(req,res,next)=>{const p=connectionInput.safeParse(req.body);if(!p.success){res.status(400).json({error:'VALIDATION_ERROR',details:p.error.flatten()});return;}try{const v=p.data;const base=v.baseUrl??(v.provider==='openai'?'https://api.openai.com/v1':v.provider==='anthropic'?'https://api.anthropic.com':v.provider==='google'?'https://generativelanguage.googleapis.com':'');if(!base.startsWith('https://')){res.status(400).json({error:'HTTPS_REQUIRED'});return;}if(v.provider==='openai-compatible'&&!v.baseUrl){res.status(400).json({error:'BASE_URL_REQUIRED'});return;}const q=await pool.query('INSERT INTO ai_connections(id,user_id,provider,label,model,base_url,encrypted_api_key) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,provider,label,model,base_url AS "baseUrl",created_at AS "createdAt"',[randomUUID(),user(req),v.provider,v.label,v.model,base,encrypt(v.apiKey)]);res.status(201).json({connection:q.rows[0]});}catch(e){next(e);}});
aiRouter.delete('/connections/:id',async(req,res,next)=>{try{const q=await pool.query('DELETE FROM ai_connections WHERE id=$1 AND user_id=$2',[req.params.id,user(req)]);if(!q.rowCount){res.status(404).json({error:'CONNECTION_NOT_FOUND'});return;}res.status(204).end();}catch(e){next(e);}});
const chatInput=z.object({connectionId:z.string().uuid(),messages:z.array(messageSchema).min(1).max(40),projectId:z.string().uuid().optional()});
aiRouter.post('/chat',aiChatRateLimit,async(req,res,next)=>{const p=chatInput.safeParse(req.body);if(!p.success){res.status(400).json({error:'VALIDATION_ERROR',details:p.error.flatten()});return;}try{if(p.data.projectId){const project=await pool.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2',[p.data.projectId,user(req)]);if(!project.rowCount){res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}}const result=await executeAI(p.data.connectionId,user(req),p.data.messages);res.json(result);}catch(e){const message=e instanceof Error?e.message:'AI_REQUEST_FAILED';if(message==='AI_CONNECTION_NOT_FOUND'){res.status(404).json({error:message});return;}if(message.startsWith('PROVIDER_ERROR')){res.status(502).json({error:'PROVIDER_ERROR',message});return;}if(e instanceof Error&&e.name==='TimeoutError'){res.status(504).json({error:'PROVIDER_TIMEOUT'});return;}next(e);}});
