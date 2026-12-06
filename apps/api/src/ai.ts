import {Router} from 'express';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {pool} from './db.js';
import {config} from './config.js';
import {connection as redis} from './queue.js';

import {postCompatibleJson,isSafeCompatibleBaseUrl} from './ai-network.js';
export const aiRouter=Router();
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
import { encryptSecret, decryptSecret } from './secrets.js';
const user=(res:any)=>res.locals.userId as string;
const messageSchema=z.object({role:z.enum(['system','user','assistant']),content:z.string().min(1).max(30000)});
export type AIMessage=z.infer<typeof messageSchema>;

export async function executeAI(connectionId:string,userId:string,messages:AIMessage[]){
  const owned=await pool.query('SELECT id,provider,model,base_url,encrypted_api_key FROM ai_connections WHERE id=$1 AND user_id=$2',[connectionId,userId]);
  if(!owned.rowCount)throw new Error('AI_CONNECTION_NOT_FOUND');
  const c=owned.rows[0];const secret=decryptSecret(c.encrypted_api_key);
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


import { validateAIWorkflowSelection, type AIWorkflowMode } from './ai-workflow-policy.js';

function workflowGoal(messages:AIMessage[]):string {
  return messages.filter(message=>message.role==='user').map(message=>message.content).join('\n\n').slice(0,30000);
}

function systemMessage(content:string):AIMessage {
  return {role:'system',content};
}

export async function executeAIWorkflow(
  connectionIds:string[],
  userId:string,
  messages:AIMessage[],
  mode:AIWorkflowMode,
  savedCheckpoint:Record<string,unknown>={},
  onCheckpoint?:(key:string,value:unknown)=>Promise<void>,
):Promise<unknown>{
  const validationError=validateAIWorkflowSelection(connectionIds,mode);
  if(validationError)throw new Error(validationError);
  const uniqueIds=[...connectionIds];
  const accessible=await pool.query('SELECT id FROM ai_connections WHERE user_id=$1 AND id=ANY($2::uuid[])',[userId,uniqueIds]);
  if(accessible.rowCount!==uniqueIds.length)throw new Error('AI_CONNECTION_NOT_FOUND');
  const checkpoint={...savedCheckpoint};
  type AIResponse=Awaited<ReturnType<typeof executeAI>>;
  const readCheckpoint=(key:string):AIResponse|null=>{
    const value=checkpoint[key] as AIResponse|undefined;
    return value&&typeof value==='object'&&typeof value.provider==='string'&&typeof value.model==='string'&&value.message&&typeof value.message.content==='string'?value:null;
  };
  const saveCheckpoint=async(key:string,value:AIResponse)=>{
    checkpoint[key]=value;
    await onCheckpoint?.(key,value);
  };
  const executeOrResume=async(key:string,connectionId:string,promptMessages:AIMessage[]):Promise<AIResponse>=>{
    const saved=readCheckpoint(key);
    if(saved)return saved;
    const result=await executeAI(connectionId,userId,promptMessages);
    await saveCheckpoint(key,result);
    return result;
  };
  if(mode==='single'){
    const result=await executeOrResume('single',uniqueIds[0],messages);
    return {mode,result};
  }

  const goal=workflowGoal(messages);
  type SuccessfulAgentResult={connectionId:string;ok:true;provider:string;model:string;message:{role:'assistant';content:string}};
  type FailedAgentResult={connectionId:string;ok:false;error:string};
  type AgentResult=SuccessfulAgentResult|FailedAgentResult;
  const runIndependent=async(ids:string[],promptMessages:AIMessage[],prefix:string):Promise<AgentResult[]>=>{
    const runs=await Promise.allSettled(ids.map(async(connectionId)=>({
      connectionId,
      result:await executeOrResume(prefix+connectionId,connectionId,promptMessages),
    })));
    return runs.map((run,index):AgentResult=>run.status==='fulfilled'
      ?{connectionId:run.value.connectionId,ok:true,provider:run.value.result.provider,model:run.value.result.model,message:run.value.result.message}
      :{connectionId:ids[index],ok:false,error:run.reason instanceof Error?run.reason.message:'AI_AGENT_FAILED'});
  };
  if(mode==='parallel'){
    const agents=await runIndependent(uniqueIds,messages,'parallel:');
    if(agents.every(agent=>!agent.ok))throw new Error('ALL_AI_AGENTS_FAILED');
    return {mode,goal,agents};
  }
  if(mode==='compare'){
    const candidates=await runIndependent(uniqueIds,messages,'compare:candidate:');
    const successful=candidates.filter((item):item is SuccessfulAgentResult=>item.ok);
    if(!successful.length)throw new Error('ALL_AI_AGENTS_FAILED');
    const evaluatorPrompt:AIMessage[]=[
      systemMessage('Sen tarafsız bir teknik değerlendirme yöneticisisin. Aşağıdaki aday yanıtları doğruluk, uygulanabilirlik, güvenlik, bakım maliyeti ve kullanıcının isteğine uyum açısından karşılaştır. Hatalı varsayımları belirt, ortak noktaları çıkar ve önerdiğin yaklaşımı gerekçelendir. Dosya değiştirdiğini iddia etme.'),
      {role:'user',content:'Kullanıcı isteği:\n'+goal+'\n\nAday yanıtlar:\n'+JSON.stringify(successful.map((item,index)=>({candidate:index+1,connectionId:item.connectionId,provider:item.provider,model:item.model,content:item.message.content.slice(0,10000)})))},
    ];
    const comparison=await executeOrResume('compare:evaluator',uniqueIds[0],evaluatorPrompt);
    return {mode,goal,candidates,comparison};
  }

  const plannerId=uniqueIds[0];
  const plan=await executeOrResume('team:plan',plannerId,[
    systemMessage('Sen çok ajanlı yazılım ekibinin teknik liderisin. İsteği en fazla dört bağımsız uzman görevine ayır. Dosya çakışmalarını önleyecek rol ve sorumlulukları tarif et. Plan, kabul koşulları ve riskleri belirt. Kod yazdığını veya dosya değiştirdiğini iddia etme.'),
    {role:'user',content:goal},
  ]);
  const contributorIds=uniqueIds.slice(1);
  const contributions=await runIndependent(contributorIds,[
    systemMessage('Sen çok ajanlı bir yazılım ekibinde uzman katkıcısın. Teknik liderin planına ve sana atanan göreve odaklan. Somut çözüm, örnek kod/pseudocode ve test koşulları üret. Diğer ajanların alanını tekrar etme. Dosya yazdığını iddia etme.'),
    {role:'user',content:'Kullanıcı hedefi:\n'+goal+'\n\nEkip planı:\n'+plan.message.content+'\n\nSorumluluğun: Bu plan için kendi uzmanlık katkını, uygulanabilir adımları ve riskleri hazırla.'},
  ],'team:contributor:');
  const successful=contributions.filter((item):item is SuccessfulAgentResult=>item.ok);
  if(!successful.length)throw new Error('ALL_AI_CONTRIBUTORS_FAILED');
  const synthesis=await executeOrResume('team:synthesis',plannerId,[
    systemMessage('Sen proje teknik liderisin. Planı ve uzman katkılarını birleştir. Çelişkileri çöz, eksikleri belirt ve uygulanabilir tek bir sonuç üret. Üretilen sonucu dosyalara yazdığını iddia etme.'),
    {role:'user',content:'Hedef:\n'+goal+'\n\nPlan:\n'+plan.message.content+'\n\nKatkılar:\n'+JSON.stringify(successful.map(item=>({connectionId:item.connectionId,provider:item.provider,model:item.model,content:item.message.content.slice(0,10000)})))},
  ]);
  return {mode,goal,plan,contributions,synthesis};
}

const connectionInput=z.object({provider:z.enum(['openai','anthropic','google','openai-compatible']),label:z.string().trim().min(1).max(80),apiKey:z.string().min(8).max(500),model:z.string().trim().min(1).max(160),baseUrl:z.string().url().optional()});
aiRouter.get('/connections',async(req,res,next)=>{try{const q=await pool.query('SELECT id,provider,label,model,base_url AS "baseUrl",created_at AS "createdAt" FROM ai_connections WHERE user_id=$1 ORDER BY created_at DESC',[user(req)]);res.json({connections:q.rows});}catch(e){next(e);}});
aiRouter.post('/connections',async(req,res,next)=>{const p=connectionInput.safeParse(req.body);if(!p.success){res.status(400).json({error:'VALIDATION_ERROR',details:p.error.flatten()});return;}try{const v=p.data;const base=v.baseUrl??(v.provider==='openai'?'https://api.openai.com/v1':v.provider==='anthropic'?'https://api.anthropic.com':v.provider==='google'?'https://generativelanguage.googleapis.com':'');if(v.provider==='openai-compatible'&&!v.baseUrl){res.status(400).json({error:'BASE_URL_REQUIRED'});return;}if(v.provider!=='openai-compatible'&&v.baseUrl){res.status(400).json({error:'CUSTOM_BASE_URL_NOT_ALLOWED'});return;}if(!base.startsWith('https://')){res.status(400).json({error:'HTTPS_REQUIRED'});return;}if(v.provider==='openai-compatible'&&!isSafeCompatibleBaseUrl(base)){res.status(400).json({error:'UNSAFE_OPENAI_COMPATIBLE_URL'});return;}const q=await pool.query('INSERT INTO ai_connections(id,user_id,provider,label,model,base_url,encrypted_api_key) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,provider,label,model,base_url AS "baseUrl",created_at AS "createdAt"',[randomUUID(),user(req),v.provider,v.label,v.model,base,encryptSecret(v.apiKey)]);res.status(201).json({connection:q.rows[0]});}catch(e){next(e);}});
aiRouter.delete('/connections/:id',async(req,res,next)=>{try{const q=await pool.query('DELETE FROM ai_connections WHERE id=$1 AND user_id=$2',[req.params.id,user(req)]);if(!q.rowCount){res.status(404).json({error:'CONNECTION_NOT_FOUND'});return;}res.status(204).end();}catch(e){next(e);}});
const chatInput=z.object({connectionId:z.string().uuid(),messages:z.array(messageSchema).min(1).max(40),projectId:z.string().uuid().optional()});
aiRouter.post('/chat',aiChatRateLimit,async(req,res,next)=>{const p=chatInput.safeParse(req.body);if(!p.success){res.status(400).json({error:'VALIDATION_ERROR',details:p.error.flatten()});return;}try{if(p.data.projectId){const project=await pool.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2',[p.data.projectId,user(req)]);if(!project.rowCount){res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}}const result=await executeAI(p.data.connectionId,user(req),p.data.messages);res.json(result);}catch(e){const message=e instanceof Error?e.message:'AI_REQUEST_FAILED';if(message==='AI_CONNECTION_NOT_FOUND'){res.status(404).json({error:message});return;}if(message.startsWith('PROVIDER_ERROR')){res.status(502).json({error:'PROVIDER_ERROR',message});return;}if(e instanceof Error&&e.name==='TimeoutError'){res.status(504).json({error:'PROVIDER_TIMEOUT'});return;}next(e);}});
