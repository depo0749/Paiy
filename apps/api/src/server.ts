import express,{type NextFunction,type Request,type Response} from 'express';
import cors from 'cors';import cookieParser from 'cookie-parser';import jwt from 'jsonwebtoken';
import {randomUUID} from 'node:crypto';import {z} from 'zod';import type {PoolClient} from 'pg';
import {config} from './config.js';
import {isAllowedApiMutation} from './csrf-origin.js';import {normalizeProjectPath} from './project-files.js';import {checkDatabase,pool} from './db.js';import {connection,taskQueue} from './queue.js';import {authRouter} from './auth.js';import {validateAIWorkflowSelection} from './ai-workflow-policy.js';import {aiRouter} from './ai.js';import {githubRouter} from './github.js';import {executeAI,executeAIWorkflow,type AIMessage} from './ai.js';import {createProjectBackup,diffSnapshot} from './backups.js';import {attachTerminalServer} from './terminal.js';import {parseAIProposal,parseAIProposalCandidates,type AIProposalAgentCandidate} from './ai-proposals.js';import {appendConversationMessage} from './conversations.js';import {normalizeCodeEntrypoint} from './runtime-validation.js';
import {createMinecraftDatapack,buildMinecraftDatapackZip,validateMinecraftDatapack} from './minecraft-datapack.js';
import {createMinecraftMap,validateMinecraftMap} from './minecraft-map.js';
import {createUnitySceneProject,validateUnitySceneFiles} from './unity-scene.js';
import {createTar} from './sandbox-archive.js';
import {createFabricModProject,FABRIC_PROFILE} from './minecraft-fabric.js';
import {createMinecraftResourcePack,validateMinecraftResourcePack,buildMinecraftResourcePackZip} from './minecraft-resource-pack.js';
import {executeMinecraftServerTest} from './minecraft-test-executor.js';
const app=express();app.disable('x-powered-by');
const allowedOrigins=new Set(config.CORS_ORIGIN.split(',').map(v=>v.trim()).filter(Boolean));
app.use(cors({origin:(origin,callback)=>{if(!origin||allowedOrigins.has(origin))callback(null,true);else callback(new Error('CORS_ORIGIN_DENIED'));},credentials:true}));
app.use(express.json({limit:'1mb'}));app.use(cookieParser());
app.use('/api',(req,res,next)=>{if(!['POST','PUT','PATCH','DELETE'].includes(req.method)){next();return;}const origin=req.get('origin')||undefined;const fetchSite=req.get('sec-fetch-site')||undefined;if(!isAllowedApiMutation(origin,fetchSite,allowedOrigins)){res.status(403).json({error:'CSRF_ORIGIN_REJECTED'});return;}next();});
app.get('/health',async(_req,res)=>{try{await Promise.all([checkDatabase(),connection.ping()]);res.json({status:'ok',services:{database:'ok',redis:'ok'}});}catch{res.status(503).json({status:'degraded',services:{database:'unknown',redis:connection.status}});}});
app.use('/api/auth',authRouter);
async function authenticate(req:Request,res:Response,next:NextFunction){try{const t=req.cookies?.paiy_session;if(!t){res.status(401).json({error:'UNAUTHORIZED'});return;}const p=jwt.verify(t,config.JWT_SECRET,{issuer:'paiy-api'}) as jwt.JwtPayload;if(!p.sub){res.status(401).json({error:'UNAUTHORIZED'});return;}res.locals.userId=p.sub;next();}catch{res.status(401).json({error:'UNAUTHORIZED'});}}
app.use('/api',authenticate);
app.use('/api/ai',aiRouter);
app.use('/api/github',githubRouter);
const projectSchema=z.object({name:z.string().trim().min(1).max(120),description:z.string().trim().max(2000).default(''),repositoryUrl:z.string().url().optional()});
app.get('/api/projects',async(_req,res,next)=>{try{const q=await pool.query('SELECT id,name,description,repository_url AS "repositoryUrl",github_account_id AS "githubAccountId",github_owner AS "githubOwner",github_repo AS "githubRepo",github_branch AS "githubBranch",github_commit_sha AS "githubCommitSha",created_at AS "createdAt",updated_at AS "updatedAt" FROM projects WHERE owner_id=$1 ORDER BY updated_at DESC',[res.locals.userId]);res.json({projects:q.rows});}catch(e){next(e);}});
app.delete('/api/projects/:id',async(req,res,next)=>{
 const id=z.string().uuid().safeParse(req.params.id);
 if(!id.success){res.status(400).json({error:'INVALID_PROJECT_ID'});return;}
 try{
  const q=await pool.query('DELETE FROM projects WHERE id=$1 AND owner_id=$2 RETURNING id',[id.data,res.locals.userId]);
  if(!q.rowCount){res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
  res.status(204).end();
 }catch(e){next(e);}
});
app.post('/api/projects',async(req,res,next)=>{const p=projectSchema.safeParse(req.body);if(!p.success){res.status(400).json({error:'VALIDATION_ERROR',details:p.error.flatten()});return;}try{const {name,description,repositoryUrl}=p.data;const q=await pool.query('INSERT INTO projects(id,owner_id,name,description,repository_url) VALUES($1,$2,$3,$4,$5) RETURNING id,name,description,repository_url AS "repositoryUrl",created_at AS "createdAt"',[randomUUID(),res.locals.userId,name,description,repositoryUrl??null]);res.status(201).json({project:q.rows[0]});}catch(e){next(e);}});
const fileInput=z.object({path:z.string().trim().min(1).max(240),content:z.string().max(200000)});
const restoreFileInput=z.object({path:z.string().trim().min(1).max(240),revision:z.number().int().positive()});
async function persistVersionedFile(client:PoolClient,projectId:string,userId:string,path:string,content:string){
 const current=await client.query('SELECT id,path,content,updated_at AS "updatedAt" FROM project_files WHERE project_id=$1 AND path=$2 FOR UPDATE',[projectId,path]);
 const usage=await client.query('SELECT COUNT(*)::int AS count,COALESCE(SUM(OCTET_LENGTH(content)),0)::int AS bytes FROM project_files WHERE project_id=$1',[projectId]);
 const nextBytes=usage.rows[0].bytes-(current.rowCount?Buffer.byteLength(current.rows[0].content,'utf8'):0)+Buffer.byteLength(content,'utf8');
 if((!current.rowCount&&usage.rows[0].count>=300)||nextBytes>5*1024*1024)throw new Error('PROJECT_FILE_QUOTA_EXCEEDED');
 if(current.rowCount&&current.rows[0].content===content){
  const latest=await client.query('SELECT COALESCE(MAX(revision),0)::int AS revision FROM project_file_versions WHERE file_id=$1',[current.rows[0].id]);
  if(latest.rows[0].revision>0)return {...current.rows[0],revision:latest.rows[0].revision};
 }
 const fileId=current.rowCount?current.rows[0].id:randomUUID();
 let saved;
 if(current.rowCount){
  saved=await client.query('UPDATE project_files SET content=$1,updated_at=NOW() WHERE id=$2 RETURNING path,content,updated_at AS "updatedAt"',[content,fileId]);
 }else{
  saved=await client.query('INSERT INTO project_files(id,project_id,path,content) VALUES($1,$2,$3,$4) RETURNING path,content,updated_at AS "updatedAt"',[fileId,projectId,path,content]);
 }
 const revision=await client.query('SELECT COALESCE(MAX(revision),0)::int+1 AS revision FROM project_file_versions WHERE file_id=$1',[fileId]);
 const revisionNumber=revision.rows[0].revision as number;
 await client.query('INSERT INTO project_file_versions(id,file_id,revision,content,created_by) VALUES($1,$2,$3,$4,$5)',[randomUUID(),fileId,revisionNumber,content,userId]);
 await client.query('DELETE FROM project_file_versions WHERE file_id=$1 AND revision<=$2',[fileId,revisionNumber-50]);
 await client.query('UPDATE projects SET updated_at=NOW() WHERE id=$1',[projectId]);
 return {...saved.rows[0],revision:revisionNumber};
}
app.get('/api/projects/:id/files',async(req,res,next)=>{try{
 const owned=await pool.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2',[req.params.id,res.locals.userId]);
 if(!owned.rowCount){res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
 const q=await pool.query('SELECT path,content,updated_at AS "updatedAt" FROM project_files WHERE project_id=$1 ORDER BY path LIMIT 300',[req.params.id]);
 res.json({files:q.rows});
}catch(e){next(e);}});
app.put('/api/projects/:id/files',async(req,res,next)=>{
 const parsed=fileInput.safeParse(req.body);if(!parsed.success){res.status(400).json({error:'VALIDATION_ERROR',details:parsed.error.flatten()});return;}
 const path=normalizeProjectPath(parsed.data.path);if(!path){res.status(400).json({error:'INVALID_PROJECT_PATH'});return;}
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const owned=await client.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2 FOR UPDATE',[req.params.id,res.locals.userId]);
  if(!owned.rowCount){await client.query('ROLLBACK');res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
  const file=await persistVersionedFile(client,req.params.id,res.locals.userId,path,parsed.data.content);
  await client.query('COMMIT');
  res.json({file});
 }catch(e){
  await client.query('ROLLBACK').catch(()=>undefined);
  if(e instanceof Error&&e.message==='PROJECT_FILE_QUOTA_EXCEEDED'){res.status(413).json({error:e.message});return;}
  next(e);
 }finally{client.release();}
});
app.get('/api/projects/:id/file-versions',async(req,res,next)=>{
 const pathValue=typeof req.query.path==='string'?req.query.path:'';
 const path=normalizeProjectPath(pathValue);if(!path){res.status(400).json({error:'INVALID_PROJECT_PATH'});return;}
 try{
  const owned=await pool.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2',[req.params.id,res.locals.userId]);
  if(!owned.rowCount){res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
  const q=await pool.query('SELECT v.revision,v.created_at AS "createdAt",u.display_name AS "createdBy" FROM project_file_versions v JOIN project_files f ON f.id=v.file_id LEFT JOIN users u ON u.id=v.created_by WHERE f.project_id=$1 AND f.path=$2 ORDER BY v.revision DESC LIMIT 50',[req.params.id,path]);
  res.json({versions:q.rows});
 }catch(e){next(e);}
});
app.post('/api/projects/:id/files/restore',async(req,res,next)=>{
 const parsed=restoreFileInput.safeParse(req.body);if(!parsed.success){res.status(400).json({error:'VALIDATION_ERROR',details:parsed.error.flatten()});return;}
 const path=normalizeProjectPath(parsed.data.path);if(!path){res.status(400).json({error:'INVALID_PROJECT_PATH'});return;}
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const owned=await client.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2 FOR UPDATE',[req.params.id,res.locals.userId]);
  if(!owned.rowCount){await client.query('ROLLBACK');res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
  const source=await client.query('SELECT v.content FROM project_file_versions v JOIN project_files f ON f.id=v.file_id WHERE f.project_id=$1 AND f.path=$2 AND v.revision=$3',[req.params.id,path,parsed.data.revision]);
  if(!source.rowCount){await client.query('ROLLBACK');res.status(404).json({error:'FILE_VERSION_NOT_FOUND'});return;}
  const file=await persistVersionedFile(client,req.params.id,res.locals.userId,path,source.rows[0].content);
  await client.query('COMMIT');
  res.json({file,restoredFromRevision:parsed.data.revision});
 }catch(e){
  await client.query('ROLLBACK').catch(()=>undefined);
  if(e instanceof Error&&e.message==='PROJECT_FILE_QUOTA_EXCEEDED'){res.status(413).json({error:e.message});return;}
  next(e);
 }finally{client.release();}
});
const aiProposalInput=z.object({
 taskId:z.string().uuid(),
 connectionId:z.string().uuid().optional(),
 connectionIds:z.array(z.string().uuid()).min(1).max(5).optional(),
}).transform(value=>({
 ...value,
 connectionIds:value.connectionIds??(value.connectionId?[value.connectionId]:[]),
})).refine(value=>value.connectionIds.length>=1&&new Set(value.connectionIds).size===value.connectionIds.length,{message:'Select one to five unique AI connections'});
app.post('/api/projects/:id/error-proposals',async(req,res,next)=>{
 const parsed=aiProposalInput.safeParse(req.body);if(!parsed.success){res.status(400).json({error:'VALIDATION_ERROR',details:parsed.error.flatten()});return;}
 const connectionIds=parsed.data.connectionIds;
 const selectionError=validateAIWorkflowSelection(connectionIds,'parallel');
 if(selectionError){res.status(400).json({error:selectionError});return;}
 try{
  const owned=await pool.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2',[req.params.id,res.locals.userId]);
  if(!owned.rowCount){res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
  const task=await pool.query("SELECT id,kind,status,error,result FROM tasks WHERE id=$1 AND project_id=$2 AND status='failed' AND kind IN ('build','test')",[parsed.data.taskId,req.params.id]);
  if(!task.rowCount){res.status(404).json({error:'FAILED_CODE_TASK_NOT_FOUND'});return;}
  const connections=await pool.query('SELECT id,label,provider,model FROM ai_connections WHERE user_id=$1 AND id=ANY($2::uuid[])',[res.locals.userId,connectionIds]);
  if(connections.rowCount!==connectionIds.length){res.status(404).json({error:'AI_CONNECTION_NOT_FOUND'});return;}
  const quota=await pool.query("SELECT COUNT(*)::int AS count FROM project_change_proposals WHERE created_by=$1 AND created_at>NOW()-INTERVAL '1 hour'",[res.locals.userId]);
  if(quota.rows[0].count+connectionIds.length>5){
   res.status(429).json({error:'AI_PROPOSAL_RATE_LIMIT',message:'Saatte en fazla beş AI kod düzeltme önerisi oluşturabilirsin. Daha az AI seç veya sonraki saat tekrar dene.'});return;
  }
  const files=await pool.query('SELECT path,content FROM project_files WHERE project_id=$1 AND OCTET_LENGTH(content)<=3500 ORDER BY path LIMIT 5',[req.params.id]);
  if(!files.rowCount){res.status(400).json({error:'PROJECT_HAS_NO_SOURCE_FILES'});return;}
  const contextFiles=files.rows.map((file:{path:string;content:string})=>({path:file.path,content:file.content}));
  const failureOutput=JSON.stringify({error:task.rows[0].error,result:task.rows[0].result}).slice(0,3500);
  const messages:AIMessage[]=[
   {role:'system',content:'Sen güvenli bir yazılım hata düzeltme ajanısın. Verilen hata çıktısını ve kaynak dosyalarını incele. Yalnızca verilen mevcut dosyalardan en fazla beşini düzelt. Tam dosya içeriğiyle, strict JSON döndür: {"summary":"...","changes":[{"path":"existing/path","content":"full new file content"}]}. Markdown fence veya JSON dışı metin ekleme. Yeni dosya oluşturma, dosya silme, package install/secret/network işlemi önerme. Çalıştırma ve test garantisi verme. Dosyalara kendin yazma; bu sadece kullanıcı onayına sunulacak bir taslaktır. Diğer AI bağlantıları da aynı hatayı bağımsız inceliyor; yalnızca kendi doğrulanabilir çözümünü döndür.'},
   {role:'user',content:'Proje hata görevi: '+parsed.data.taskId+'\nHata/çıktı:\n'+failureOutput+'\nKaynak dosyalar:\n'+JSON.stringify(contextFiles)},
  ];
  const workflow=await executeAIWorkflow(connectionIds,res.locals.userId,messages,'parallel') as {
   agents:Array<{connectionId:string;ok:boolean;provider?:string;model?:string;message?:{content:string};error?:string}>
  };
  const candidates=parseAIProposalCandidates(workflow.agents,contextFiles);
  const successful=candidates.filter((candidate):candidate is Extract<AIProposalAgentCandidate,{ok:true}>=>candidate.ok);
  if(!successful.length){
   const providerFailure=candidates.find(candidate=>!candidate.ok);
   throw new Error(providerFailure?.error||'AI_PROPOSAL_NO_VALID_AGENT_OUTPUT');
  }
  const connectionById=new Map<string,{label:string;provider:string;model:string}>(connections.rows.map((item:{id:string;label:string;provider:string;model:string})=>[item.id,{label:item.label,provider:item.provider,model:item.model}] as const));
  const client=await pool.connect();
  const proposals:Array<{id:string;projectId:string;taskId:string;status:'pending';summary:string;changes:Array<{path:string;before:string;after:string}>;connectionId:string;connectionLabel:string|null;provider:string|null;model:string|null;createdAt:string}>=[];
  try{
   await client.query('BEGIN');
   for(const candidate of successful){
    const id=randomUUID();
    const connection=connectionById.get(candidate.connectionId);
    const saved=await client.query(
     'INSERT INTO project_change_proposals(id,project_id,task_id,connection_id,created_by,status,summary,changes) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING created_at AS "createdAt"',
     [id,req.params.id,parsed.data.taskId,candidate.connectionId,res.locals.userId,'pending',candidate.proposal.summary,JSON.stringify(candidate.proposal.changes)],
    );
    proposals.push({
     id,projectId:req.params.id,taskId:parsed.data.taskId,status:'pending',
     summary:candidate.proposal.summary,changes:candidate.proposal.changes,
     connectionId:candidate.connectionId,connectionLabel:connection?.label??null,
     provider:candidate.provider??connection?.provider??null,model:candidate.model??connection?.model??null,
     createdAt:saved.rows[0].createdAt,
    });
   }
   await client.query('COMMIT');
  }catch(error){
   await client.query('ROLLBACK').catch(()=>undefined);
   throw error;
  }finally{client.release();}
  const proposalByConnection=new Map(proposals.map(proposal=>[proposal.connectionId,proposal] as const));
  const agents=candidates.map(candidate=>{
   const proposal=proposalByConnection.get(candidate.connectionId);
   return candidate.ok
    ?{connectionId:candidate.connectionId,ok:true,provider:candidate.provider,model:candidate.model,proposalId:proposal?.id,changeCount:candidate.proposal.changes.length}
    :{connectionId:candidate.connectionId,ok:false,error:candidate.error};
  });
  res.status(201).json({proposals,proposal:proposals[0],agents});
 }catch(e){
  const message=e instanceof Error?e.message:'AI_PROPOSAL_FAILED';
  if(message==='AI_CONNECTION_NOT_FOUND'){res.status(404).json({error:message});return;}
  if(message==='ALL_AI_AGENTS_FAILED'){res.status(502).json({error:message,message:'Seçilen AI bağlantılarından hiçbiri yanıt üretemedi. Sağlayıcı anahtarlarını ve limitlerini kontrol et.'});return;}
  if(message.startsWith('AI_PROPOSAL_')){res.status(422).json({error:message,message:'AI bağlantılarından hiçbiri geçerli ve güvenli bir dosya önerisi oluşturamadı. Tekrar deneyebilir veya hatayı kendin inceleyebilirsin.'});return;}
  if(message.startsWith('PROVIDER_ERROR')){res.status(502).json({error:'PROVIDER_ERROR',message});return;}
  if(e instanceof Error&&e.name==='TimeoutError'){res.status(504).json({error:'PROVIDER_TIMEOUT'});return;}
  next(e);
 }
});

const gameEditInput=z.object({instruction:z.string().trim().min(3).max(1500),connectionId:z.string().uuid()});
app.post('/api/projects/:id/game-edit',async(req,res,next)=>{
 const parsed=gameEditInput.safeParse(req.body);if(!parsed.success){res.status(400).json({error:'VALIDATION_ERROR',details:parsed.error.flatten()});return;}
 try{
  const owned=await pool.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2',[req.params.id,res.locals.userId]);
  if(!owned.rowCount){res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
  const quota=await pool.query("SELECT COUNT(*)::int AS count FROM project_change_proposals WHERE created_by=$1 AND created_at>NOW()-INTERVAL '1 hour'",[res.locals.userId]);
  if(quota.rows[0].count>=20){res.status(429).json({error:'AI_PROPOSAL_RATE_LIMIT',message:'Saatte en fazla yirmi AI değişiklik önerisi oluşturabilirsin.'});return;}
  const files=await pool.query("SELECT path,content FROM project_files WHERE project_id=$1 AND OCTET_LENGTH(content)<=14000 AND path ~ '\\.(html|css|js)$' ORDER BY path LIMIT 5",[req.params.id]);
  if(!files.rowCount){res.status(400).json({error:'PROJECT_HAS_NO_SOURCE_FILES',message:'Önce bir oyun şablonu oluştur.'});return;}
  const contextFiles=files.rows.map((file:{path:string;content:string})=>({path:file.path,content:file.content}));
  const messages:AIMessage[]=[
   {role:'system',content:'Sen tarayıcıda çalışan HTML5 Canvas/JavaScript oyunlarını geliştiren bir oyun yapım ajanısın. Kullanıcının isteğini verilen mevcut dosyalarda uygula. Yalnızca gerçekten değişen dosyaları döndür (en fazla üç), her biri tam yeni dosya içeriğiyle. Strict JSON döndür: {"summary":"Türkçe kısa özet","changes":[{"path":"existing/path","content":"full new file content"}]}. Markdown fence veya JSON dışı metin ekleme. Yeni dosya oluşturma, dosya silme, harici script/ağ isteği/CDN ekleme. Mevcut oyunu bozma; kontroller ve yapı korunsun. Bu yalnızca kullanıcı onayına sunulan bir taslaktır.'},
   {role:'user',content:'İstek: '+parsed.data.instruction+'\nMevcut dosyalar:\n'+JSON.stringify(contextFiles)},
  ];
  const result=await executeAI(parsed.data.connectionId,res.locals.userId,messages);
  const proposal=parseAIProposal(result.message.content,contextFiles);
  const id=randomUUID();
  const saved=await pool.query('INSERT INTO project_change_proposals(id,project_id,task_id,connection_id,created_by,status,summary,changes) VALUES($1,$2,NULL,$3,$4,$5,$6,$7) RETURNING created_at AS "createdAt"',[id,req.params.id,parsed.data.connectionId,res.locals.userId,'pending','[Oyun] '+proposal.summary,JSON.stringify(proposal.changes)]);
  res.status(201).json({proposal:{id,projectId:req.params.id,taskId:null,status:'pending',summary:'[Oyun] '+proposal.summary,changes:proposal.changes,connectionId:parsed.data.connectionId,provider:result.provider,model:result.model,createdAt:saved.rows[0].createdAt}});
 }catch(e){
  const message=e instanceof Error?e.message:'AI_PROPOSAL_FAILED';
  if(message==='AI_CONNECTION_NOT_FOUND'){res.status(404).json({error:message});return;}
  if(message.startsWith('AI_PROPOSAL_')){res.status(422).json({error:message,message:'AI geçerli ve güvenli bir değişiklik önerisi üretemedi. İsteği daha net yazıp tekrar dene.'});return;}
  if(message.startsWith('PROVIDER_ERROR')||message==='INVALID_PROVIDER_RESPONSE'||message==='INVALID_PROVIDER_JSON_RESPONSE'){res.status(502).json({error:'PROVIDER_ERROR',message});return;}
  if(e instanceof Error&&e.name==='TimeoutError'){res.status(504).json({error:'PROVIDER_TIMEOUT'});return;}
  next(e);
 }
});

app.get('/api/projects/:id/error-proposals',async(req,res,next)=>{
 try{
  const owned=await pool.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2',[req.params.id,res.locals.userId]);
  if(!owned.rowCount){res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
  const q=await pool.query('SELECT p.id,p.task_id AS "taskId",p.status,p.summary,p.changes,p.connection_id AS "connectionId",c.label AS "connectionLabel",c.provider,c.model,p.created_at AS "createdAt",p.updated_at AS "updatedAt" FROM project_change_proposals p LEFT JOIN ai_connections c ON c.id=p.connection_id WHERE p.project_id=$1 ORDER BY p.created_at DESC LIMIT 50',[req.params.id]);
  res.json({proposals:q.rows});
 }catch(e){next(e);}
});
app.post('/api/projects/:id/error-proposals/:proposalId/reject',async(req,res,next)=>{
 try{
  const q=await pool.query("UPDATE project_change_proposals p SET status='rejected',updated_at=NOW() FROM projects pr WHERE p.id=$1 AND p.project_id=$2 AND pr.id=p.project_id AND pr.owner_id=$3 AND p.status='pending' RETURNING p.id",[req.params.proposalId,req.params.id,res.locals.userId]);
  if(!q.rowCount){res.status(409).json({error:'PROPOSAL_NOT_PENDING_OR_NOT_FOUND'});return;}
  res.json({rejected:true,proposalId:q.rows[0].id});
 }catch(e){next(e);}
});
app.post('/api/projects/:id/error-proposals/:proposalId/approve',async(req,res,next)=>{
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const project=await client.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2 FOR UPDATE',[req.params.id,res.locals.userId]);
  if(!project.rowCount){await client.query('ROLLBACK');res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
  const proposal=await client.query("SELECT id,status,summary,changes FROM project_change_proposals WHERE id=$1 AND project_id=$2 FOR UPDATE",[req.params.proposalId,req.params.id]);
  if(!proposal.rowCount||proposal.rows[0].status!=='pending'){await client.query('ROLLBACK');res.status(409).json({error:'PROPOSAL_NOT_PENDING_OR_NOT_FOUND'});return;}
  const changes=proposal.rows[0].changes as Array<{path:string;before:string;after:string}>;
  if(!Array.isArray(changes)||changes.length<1||changes.length>5){throw new Error('INVALID_STORED_PROPOSAL');}
  for(const change of changes){
   const path=normalizeProjectPath(change.path);
   if(!path||path!==change.path||typeof change.before!=='string'||typeof change.after!=='string'||Buffer.byteLength(change.after,'utf8')>200*1024)throw new Error('INVALID_STORED_PROPOSAL');
   const current=await client.query('SELECT content FROM project_files WHERE project_id=$1 AND path=$2 FOR UPDATE',[req.params.id,path]);
   if(!current.rowCount||current.rows[0].content!==change.before){
    await client.query("UPDATE project_change_proposals SET status='stale',updated_at=NOW() WHERE id=$1",[req.params.proposalId]);
    await client.query('COMMIT');
    res.status(409).json({error:'PROPOSAL_STALE',message:'Öneri oluşturulduktan sonra dosyalardan en az biri değişti. Güncel hatayla yeni öneri oluştur.'});
    return;
   }
  }
  await createProjectBackup(client,req.params.id,res.locals.userId,'before_approval','AI değişikliği onaylanmadan önce');
  const applied=[];
  for(const change of changes){
   const saved=await persistVersionedFile(client,req.params.id,res.locals.userId,change.path,change.after);
   applied.push({path:saved.path,revision:saved.revision});
  }
  await client.query("UPDATE project_change_proposals SET status='approved',updated_at=NOW() WHERE id=$1",[req.params.proposalId]);
  await client.query('COMMIT');
  res.json({approved:true,summary:proposal.rows[0].summary,files:applied});
 }catch(e){
  await client.query('ROLLBACK').catch(()=>undefined);
  if(e instanceof Error&&e.message==='PROJECT_FILE_QUOTA_EXCEEDED'){res.status(413).json({error:e.message});return;}
  next(e);
 }finally{client.release();}
});
const unityVectorInputSchema=z.object({
 x:z.number().finite(),y:z.number().finite(),z:z.number().finite(),
});
const unitySceneInputSchema=z.object({
 slug:z.string().trim().regex(/^[a-z0-9_-]{1,48}$/),
 sceneName:z.string().trim().min(1).max(64),
 objects:z.array(z.object({
  id:z.string().regex(/^[a-zA-Z0-9_-]{1,48}$/),
  name:z.string().trim().min(1).max(64),
  primitive:z.enum(['Cube','Sphere','Capsule','Cylinder','Plane','Light','Camera']),
  position:unityVectorInputSchema,
  rotation:unityVectorInputSchema,
  scale:z.object({x:z.number().finite().min(0.01).max(100),y:z.number().finite().min(0.01).max(100),z:z.number().finite().min(0.01).max(100)}),
  color:z.string().regex(/^#[0-9a-fA-F]{6}$/),
 }).strict()).min(1).max(80),
});
const minecraftDatapackInputSchema=z.object({
 name:z.string().trim().min(1).max(80),
 namespace:z.string().trim().regex(/^[a-z0-9_.-]{1,64}$/),
 description:z.string().trim().min(1).max(256),
 targetVersion:z.string().trim().regex(/^[A-Za-z0-9._+-]{1,32}$/),
 dataPackFormat:z.string().trim().regex(/^\d+(?:\.\d+)?$/),
});
const minecraftMapInputSchema=z.object({
 name:z.string().trim().min(1).max(80),
 namespace:z.string().trim().regex(/^[a-z0-9_]{1,48}$/),
 description:z.string().trim().min(1).max(256),
 targetVersion:z.string().trim().regex(/^[A-Za-z0-9._+-]{1,32}$/),
 dataPackFormat:z.string().trim().regex(/^\d+(?:\.\d+)?$/),
 layers:z.string().min(1).max(16*1024),
 palette:z.record(z.string(),z.string()).refine(value=>Object.keys(value).length>=1&&Object.keys(value).length<=12),
});
const fabricModInputSchema=z.object({
 name:z.string().trim().min(1).max(80),
 modId:z.string().trim().regex(/^[a-z][a-z0-9_]{0,63}$/),
 description:z.string().trim().min(1).max(256),
 swordMaterial:z.enum(['WOOD','STONE','COPPER','IRON','GOLD','DIAMOND','NETHERITE']).optional(),
 swordAttackDamage:z.number().min(0).max(20).optional(),
 swordAttackSpeed:z.number().min(-4).max(4).optional(),
 swordDurability:z.number().int().min(1).max(100000).optional(),
});
app.post('/api/projects/:id/minecraft/fabric',async(req,res,next)=>{
 const parsed=fabricModInputSchema.safeParse(req.body);
 if(!parsed.success){res.status(400).json({error:'VALIDATION_ERROR',details:parsed.error.flatten()});return;}
 let generated;
 try{generated=createFabricModProject(parsed.data);}
 catch(e){res.status(400).json({error:e instanceof Error?e.message:'INVALID_FABRIC_MOD_INPUT'});return;}
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const owned=await client.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2 FOR UPDATE',[req.params.id,res.locals.userId]);
  if(!owned.rowCount){await client.query('ROLLBACK');res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
  const prefix=generated.modRoot+'/';
  const existing=await client.query('SELECT path FROM project_files WHERE project_id=$1 AND left(path,char_length($2))=$2 LIMIT 1',[req.params.id,prefix]);
  if(existing.rowCount){await client.query('ROLLBACK');res.status(409).json({error:'FABRIC_MOD_PATH_ALREADY_EXISTS',message:'Bu mod klasörü projede zaten var. Farklı bir mod ID kullan.'});return;}
  for(const file of generated.files)await persistVersionedFile(client,req.params.id,res.locals.userId,file.path,file.content);
  await client.query('COMMIT');
  res.status(201).json({modRoot:generated.modRoot,files:generated.files.map(file=>file.path),metadata:generated.metadata,profile:FABRIC_PROFILE});
 }catch(e){
  await client.query('ROLLBACK').catch(()=>undefined);
  if(e instanceof Error&&e.message==='PROJECT_FILE_QUOTA_EXCEEDED'){res.status(413).json({error:e.message});return;}
  next(e);
 }finally{client.release();}
});
const minecraftResourcePackInputSchema=z.object({
 name:z.string().trim().min(1).max(80),
 namespace:z.string().trim().regex(/^[a-z0-9_.-]{1,64}$/),
 description:z.string().trim().min(1).max(256),
});
app.post('/api/projects/:id/minecraft/resource-pack',async(req,res,next)=>{
 const parsed=minecraftResourcePackInputSchema.safeParse(req.body);
 if(!parsed.success){res.status(400).json({error:'VALIDATION_ERROR',details:parsed.error.flatten()});return;}
 let generated;
 try{generated=createMinecraftResourcePack(parsed.data);}
 catch(e){res.status(400).json({error:e instanceof Error?e.message:'INVALID_RESOURCE_PACK_INPUT'});return;}
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const owned=await client.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2 FOR UPDATE',[req.params.id,res.locals.userId]);
  if(!owned.rowCount){await client.query('ROLLBACK');res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
  const prefix=generated.packRoot+'/';
  const existing=await client.query('SELECT path FROM project_files WHERE project_id=$1 AND left(path,char_length($2))=$2 LIMIT 1',[req.params.id,prefix]);
  if(existing.rowCount){await client.query('ROLLBACK');res.status(409).json({error:'RESOURCE_PACK_PATH_ALREADY_EXISTS',message:'Bu resource pack klasörü projede zaten var. Farklı bir namespace seç.'});return;}
  for(const file of generated.files)await persistVersionedFile(client,req.params.id,res.locals.userId,file.path,file.content);
  await client.query('COMMIT');
  res.status(201).json({packRoot:generated.packRoot,files:generated.files.map(file=>file.path),targetVersion:'26.3',resourcePackFormat:'97.1'});
 }catch(e){
  await client.query('ROLLBACK').catch(()=>undefined);
  if(e instanceof Error&&e.message==='PROJECT_FILE_QUOTA_EXCEEDED'){res.status(413).json({error:e.message});return;}
  next(e);
 }finally{client.release();}
});
app.get('/api/projects/:id/minecraft/resource-pack/export',async(req,res,next)=>{
 const packRoot=typeof req.query.packRoot==='string'?req.query.packRoot:'';
 if(!/^minecraft\/resourcepacks\/[a-z0-9_.-]{1,64}_resourcepack$/.test(packRoot)||normalizeProjectPath(packRoot)!==packRoot){res.status(400).json({error:'INVALID_RESOURCE_PACK_ROOT'});return;}
 try{
  const owned=await pool.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2',[req.params.id,res.locals.userId]);
  if(!owned.rowCount){res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
  const q=await pool.query('SELECT path,content FROM project_files WHERE project_id=$1 AND left(path,char_length($2))=$2 ORDER BY path LIMIT 300',[req.params.id,packRoot+'/']);
  const report=validateMinecraftResourcePack(q.rows,packRoot);
  if(!report.valid){res.status(422).json({error:'RESOURCE_PACK_VALIDATION_FAILED',report});return;}
  const archive=buildMinecraftResourcePackZip(q.rows,packRoot);
  const filename=packRoot.slice('minecraft/resourcepacks/'.length)+'.zip';
  res.setHeader('Content-Type','application/zip');
  res.setHeader('Content-Disposition','attachment; filename="'+filename+'"');
  res.setHeader('Content-Length',String(archive.length));
  res.status(200).send(archive);
 }catch(e){next(e);}
});
app.post('/api/projects/:id/minecraft/datapack',async(req,res,next)=>{
 const parsed=minecraftDatapackInputSchema.safeParse(req.body);
 if(!parsed.success){res.status(400).json({error:'VALIDATION_ERROR',details:parsed.error.flatten()});return;}
 let generated;
 try{generated=createMinecraftDatapack(parsed.data);}
 catch(e){res.status(400).json({error:e instanceof Error?e.message:'INVALID_DATAPACK_INPUT'});return;}
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const owned=await client.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2 FOR UPDATE',[req.params.id,res.locals.userId]);
  if(!owned.rowCount){await client.query('ROLLBACK');res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
  const prefix=generated.packRoot+'/';
  const existing=await client.query('SELECT path FROM project_files WHERE project_id=$1 AND left(path,char_length($2))=$2 LIMIT 1',[req.params.id,prefix]);
  if(existing.rowCount){await client.query('ROLLBACK');res.status(409).json({error:'DATAPACK_PATH_ALREADY_EXISTS',message:'Bu datapack klasörü projede zaten var. Farklı bir namespace seç.'});return;}
  for(const file of generated.files)await persistVersionedFile(client,req.params.id,res.locals.userId,file.path,file.content);
  await client.query('COMMIT');
  res.status(201).json({packRoot:generated.packRoot,files:generated.files.map(file=>file.path),targetVersion:parsed.data.targetVersion,dataPackFormat:parsed.data.dataPackFormat});
 }catch(e){
  await client.query('ROLLBACK').catch(()=>undefined);
  if(e instanceof Error&&e.message==='PROJECT_FILE_QUOTA_EXCEEDED'){res.status(413).json({error:e.message});return;}
  next(e);
 }finally{client.release();}
});
app.post('/api/projects/:id/minecraft/map',async(req,res,next)=>{
 const parsed=minecraftMapInputSchema.safeParse(req.body);
 if(!parsed.success){res.status(400).json({error:'VALIDATION_ERROR',details:parsed.error.flatten()});return;}
 let generated;
 try{generated=createMinecraftMap(parsed.data);}
 catch(e){res.status(400).json({error:e instanceof Error?e.message:'INVALID_MINECRAFT_MAP_INPUT'});return;}
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const owned=await client.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2 FOR UPDATE',[req.params.id,res.locals.userId]);
  if(!owned.rowCount){await client.query('ROLLBACK');res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
  const prefix=generated.packRoot+'/';
  const existing=await client.query('SELECT path FROM project_files WHERE project_id=$1 AND left(path,char_length($2))=$2 LIMIT 1',[req.params.id,prefix]);
  if(existing.rowCount){await client.query('ROLLBACK');res.status(409).json({error:'MINECRAFT_MAP_PATH_ALREADY_EXISTS',message:'Bu harita datapack klasörü projede zaten var. Farklı bir namespace seç.'});return;}
  for(const file of generated.files)await persistVersionedFile(client,req.params.id,res.locals.userId,file.path,file.content);
  await client.query('COMMIT');
  res.status(201).json({packRoot:generated.packRoot,files:generated.files.map(file=>file.path),manifest:generated.manifest,buildCommands:generated.buildCommands,clearCommands:generated.clearCommands});
 }catch(e){
  await client.query('ROLLBACK').catch(()=>undefined);
  if(e instanceof Error&&e.message==='PROJECT_FILE_QUOTA_EXCEEDED'){res.status(413).json({error:e.message});return;}
  next(e);
 }finally{client.release();}
});
app.get('/api/projects/:id/minecraft/map/export',async(req,res,next)=>{
 const packRoot=typeof req.query.packRoot==='string'?req.query.packRoot:'';
 if(!/^datapacks\/[a-z0-9_.-]{1,48}_map_datapack$/.test(packRoot)||normalizeProjectPath(packRoot)!==packRoot){res.status(400).json({error:'INVALID_MINECRAFT_MAP_ROOT'});return;}
 try{
  const owned=await pool.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2',[req.params.id,res.locals.userId]);
  if(!owned.rowCount){res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
  const q=await pool.query('SELECT path,content FROM project_files WHERE project_id=$1 AND left(path,char_length($2))=$2 ORDER BY path LIMIT 300',[req.params.id,packRoot+'/']);
  const report=validateMinecraftMap(q.rows,packRoot);
  if(!report.valid){res.status(422).json({error:'MINECRAFT_MAP_VALIDATION_FAILED',report});return;}
  const archive=buildMinecraftDatapackZip(q.rows,packRoot);
  const filename=packRoot.slice('datapacks/'.length)+'.zip';
  res.setHeader('Content-Type','application/zip');
  res.setHeader('Content-Disposition','attachment; filename="'+filename+'"');
  res.setHeader('Content-Length',String(archive.length));
  res.status(200).send(archive);
 }catch(e){next(e);}
});
app.get('/api/projects/:id/minecraft/datapack/export',async(req,res,next)=>{
 const packRoot=typeof req.query.packRoot==='string'?req.query.packRoot:'';
 if(!/^datapacks\/[a-z0-9_.-]{1,64}_datapack$/.test(packRoot)||normalizeProjectPath(packRoot)!==packRoot){res.status(400).json({error:'INVALID_DATAPACK_ROOT'});return;}
 try{
  const owned=await pool.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2',[req.params.id,res.locals.userId]);
  if(!owned.rowCount){res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
  const q=await pool.query('SELECT path,content FROM project_files WHERE project_id=$1 AND left(path,char_length($2))=$2 ORDER BY path LIMIT 300',[req.params.id,packRoot+'/']);
  const report=validateMinecraftDatapack(q.rows,packRoot);
  if(!report.valid){res.status(422).json({error:'DATAPACK_VALIDATION_FAILED',report});return;}
  const archive=buildMinecraftDatapackZip(q.rows,packRoot);
  const filename=packRoot.slice('datapacks/'.length)+'.zip';
  res.setHeader('Content-Type','application/zip');
  res.setHeader('Content-Disposition','attachment; filename="'+filename+'"');
  res.setHeader('Content-Length',String(archive.length));
  res.status(200).send(archive);
 }catch(e){next(e);}
});
app.post('/api/projects/:id/unity/scene',async(req,res,next)=>{
 const parsed=unitySceneInputSchema.safeParse(req.body);
 if(!parsed.success){res.status(400).json({error:'VALIDATION_ERROR',details:parsed.error.flatten()});return;}
 const root='unity/'+parsed.data.slug;
 let generated;
 try{generated=createUnitySceneProject(root,{sceneName:parsed.data.sceneName,objects:parsed.data.objects});}
 catch(e){res.status(400).json({error:e instanceof Error?e.message:'INVALID_UNITY_SCENE'});return;}
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const owned=await client.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2 FOR UPDATE',[req.params.id,res.locals.userId]);
  if(!owned.rowCount){await client.query('ROLLBACK');res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
  for(const file of generated.files)await persistVersionedFile(client,req.params.id,res.locals.userId,file.path,file.content);
  await client.query('COMMIT');
  res.status(201).json({root:generated.root,files:generated.files.map(file=>file.path),sceneName:generated.document.sceneName,objectCount:generated.document.objects.length,editorVersion:generated.document.editorVersion});
 }catch(e){
  await client.query('ROLLBACK').catch(()=>undefined);
  if(e instanceof Error&&e.message==='PROJECT_FILE_QUOTA_EXCEEDED'){res.status(413).json({error:e.message});return;}
  next(e);
 }finally{client.release();}
});
app.get('/api/projects/:id/unity/export',async(req,res,next)=>{
 const root=typeof req.query.root==='string'?req.query.root:'';
 if(!/^unity\/[a-z0-9_-]{1,48}$/.test(root)||normalizeProjectPath(root)!==root){res.status(400).json({error:'INVALID_UNITY_PROJECT_ROOT'});return;}
 try{
  const owned=await pool.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2',[req.params.id,res.locals.userId]);
  if(!owned.rowCount){res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
  const q=await pool.query('SELECT path,content FROM project_files WHERE project_id=$1 AND left(path,char_length($2))=$2 ORDER BY path LIMIT 200',[req.params.id,root+'/']);
  const report=validateUnitySceneFiles(q.rows,root);
  if(!report.valid){res.status(422).json({error:'UNITY_PROJECT_VALIDATION_FAILED',report});return;}
  const archive=createTar(q.rows.map((file:{path:string;content:string})=>({path:file.path.slice((root+'/').length),content:file.content})));
  const filename=root.slice('unity/'.length)+'.tar';
  res.setHeader('Content-Type','application/x-tar');
  res.setHeader('Content-Disposition','attachment; filename="'+filename+'"');
  res.setHeader('Content-Length',String(archive.length));
  res.status(200).send(archive);
 }catch(e){next(e);}
});
const taskSchema=z.object({projectId:z.string().uuid(),kind:z.enum(['ai','build','test','minecraft','unity','game']),payload:z.record(z.string(),z.unknown()).default({})});
const conversationMessageSchema=z.object({
 role:z.enum(['user','assistant']),
 content:z.string().min(1).max(30000),
 taskId:z.string().uuid().optional(),
 connectionId:z.string().uuid().optional(),
});
app.get('/api/projects/:id/chat',async(req,res,next)=>{try{
 const owned=await pool.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2',[req.params.id,res.locals.userId]);
 if(!owned.rowCount){res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
 const conversation=await pool.query(
  'INSERT INTO ai_conversations(id,project_id) VALUES($1,$2) ON CONFLICT(project_id) DO UPDATE SET updated_at=NOW() RETURNING id',
  [randomUUID(),req.params.id],
 );
 const messages=await pool.query(
  'SELECT id,role,content,task_id AS "taskId",created_at AS "createdAt" FROM ai_conversation_messages WHERE conversation_id=$1 ORDER BY created_at DESC,id DESC LIMIT 200',
  [conversation.rows[0].id],
 );
 res.json({conversationId:conversation.rows[0].id,messages:messages.rows.reverse()});
}catch(e){next(e);}});
app.post('/api/projects/:id/chat/messages',async(req,res,next)=>{
 const parsed=conversationMessageSchema.safeParse(req.body);
 if(!parsed.success){res.status(400).json({error:'VALIDATION_ERROR',details:parsed.error.flatten()});return;}
 try{
  const owned=await pool.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2',[req.params.id,res.locals.userId]);
  if(!owned.rowCount){res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
  if(parsed.data.taskId){
   const task=await pool.query('SELECT id FROM tasks WHERE id=$1 AND project_id=$2',[parsed.data.taskId,req.params.id]);
   if(!task.rowCount){res.status(404).json({error:'TASK_NOT_FOUND'});return;}
  }
  if(parsed.data.connectionId){
   const connection=await pool.query('SELECT id FROM ai_connections WHERE id=$1 AND user_id=$2',[parsed.data.connectionId,res.locals.userId]);
   if(!connection.rowCount){res.status(404).json({error:'AI_CONNECTION_NOT_FOUND'});return;}
  }
  const message=await appendConversationMessage(pool,{
   projectId:req.params.id,
   role:parsed.data.role,
   content:parsed.data.content,
   taskId:parsed.data.taskId,
   connectionId:parsed.data.connectionId,
  });
  res.status(201).json({message});
 }catch(e){next(e);}
});
app.post('/api/tasks',async(req,res,next)=>{const p=taskSchema.safeParse(req.body);if(!p.success){res.status(400).json({error:'VALIDATION_ERROR',details:p.error.flatten()});return;}const {projectId,kind,payload}=p.data;if(kind==='ai'){
 const legacy=typeof payload.connectionId==='string'?[payload.connectionId]:[];
 const rawIds=Array.isArray(payload.connectionIds)?payload.connectionIds:legacy;
 const ids=rawIds.filter((value):value is string=>typeof value==='string');
 const mode=typeof payload.mode==='string'?payload.mode:(ids.length>1?'parallel':'single');
 const messagesSchema=z.array(z.object({role:z.enum(['system','user','assistant']),content:z.string().min(1).max(30000)})).min(1).max(40);
 const messages=messagesSchema.safeParse(payload.messages);
 const validationError=validateAIWorkflowSelection(ids,mode);
 if(validationError||!messages.success){
  res.status(400).json({error:validationError||'INVALID_AI_MESSAGES',message:'1–5 farklı AI bağlantısı, geçerli mesajlar ve desteklenen çalışma modu seçmelisin.'});return;
 }
 const accessible=await pool.query('SELECT id FROM ai_connections WHERE user_id=$1 AND id=ANY($2::uuid[])',[res.locals.userId,ids]);
 if(accessible.rowCount!==ids.length){res.status(404).json({error:'AI_CONNECTION_NOT_FOUND'});return;}
 payload.connectionIds=ids;payload.mode=mode;payload.messages=messages.data;delete payload.connectionId;
}
if(kind==='unity'){
 if(payload.operation!=='validate_scene'){
  res.status(400).json({error:'INVALID_UNITY_TASK',message:'Unity worker şu anda validate_scene işlemini destekliyor. Unity Editor Play Mode worker henüz bağlı değil.'});return;
 }
 const root=typeof payload.root==='string'?normalizeProjectPath(payload.root):null;
 if(!root||!/^unity\/[a-z0-9_-]{1,48}$/.test(root)){
  res.status(400).json({error:'INVALID_UNITY_PROJECT_ROOT'});return;
 }
 payload.root=root;
}
if(kind==='minecraft'){
 const operation=payload.operation;
 if(operation==='validate_map'||operation==='test_map'){
  const packRoot=typeof payload.packRoot==='string'?normalizeProjectPath(payload.packRoot):null;
  if(!packRoot||!/^datapacks\/[a-z0-9_.-]{1,48}_map_datapack$/.test(packRoot)){
   res.status(400).json({error:'INVALID_MINECRAFT_TASK',message:'Harita doğrulaması için geçerli bir map datapack klasörü seçmelisin.'});return;
  }
  if(operation==='test_map'&&payload.eulaAccepted!==true){
   res.status(400).json({error:'MINECRAFT_EULA_ACCEPTANCE_REQUIRED',message:'Gerçek Minecraft test sunucusunu başlatmadan önce EULA onayı gereklidir.'});return;
  }
  payload.packRoot=packRoot;
 }else if(operation==='validate_datapack'){

  const packRoot=typeof payload.packRoot==='string'?normalizeProjectPath(payload.packRoot):null;
  let remainder='';if(packRoot&&packRoot.startsWith('datapacks/'))remainder=packRoot.slice('datapacks/'.length);
  if(!remainder||!/^[a-z0-9_.-]{1,64}_datapack$/.test(remainder)){res.status(400).json({error:'INVALID_MINECRAFT_TASK',message:'Minecraft doğrulaması için geçerli bir datapack klasörü seçmelisin.'});return;}
  payload.packRoot=packRoot;
 }else if(operation==='validate_resource_pack'){
  const packRoot=typeof payload.packRoot==='string'?normalizeProjectPath(payload.packRoot):null;
  let remainder='';if(packRoot&&packRoot.startsWith('minecraft/resourcepacks/'))remainder=packRoot.slice('minecraft/resourcepacks/'.length);
  if(!remainder||!/^[a-z0-9_.-]{1,64}_resourcepack$/.test(remainder)){res.status(400).json({error:'INVALID_MINECRAFT_TASK',message:'Resource Pack doğrulaması için geçerli bir klasör seçmelisin.'});return;}
  payload.packRoot=packRoot;
 }else if(operation==='build_fabric'||operation==='test_fabric_server'){
  if(operation==='test_fabric_server'&&payload.eulaAccepted!==true){
   res.status(400).json({error:'MINECRAFT_EULA_ACCEPTANCE_REQUIRED',message:'Gerçek test sunucusunu başlatmadan önce Minecraft EULA onay kutusunu işaretlemelisin.'});return;
  }
  const modRoot=typeof payload.modRoot==='string'?normalizeProjectPath(payload.modRoot):null;
  let remainder='';if(modRoot&&modRoot.startsWith('minecraft/fabric/'))remainder=modRoot.slice('minecraft/fabric/'.length);
  if(!remainder||!/^[a-z][a-z0-9_]{0,63}$/.test(remainder)){res.status(400).json({error:'INVALID_MINECRAFT_TASK',message:'Fabric işlemi için geçerli bir mod klasörü seçmelisin.'});return;}
  payload.modRoot=modRoot;
 }else{res.status(400).json({error:'INVALID_MINECRAFT_TASK',message:'Desteklenmeyen Minecraft görevi.'});return;}
}
if(kind==='build'||kind==='test'){const runtime=payload.runtime;const entrypoint=typeof payload.entrypoint==='string'?payload.entrypoint:(runtime==='python'?'main.py':'main.js');const safeEntrypoint=normalizeCodeEntrypoint(runtime,entrypoint);if(!safeEntrypoint){res.status(400).json({error:'INVALID_CODE_TASK',message:'Node için .js/.cjs/.mjs, Python için .py giriş dosyası seçmelisin.'});return;}payload.entrypoint=safeEntrypoint;}try{const owned=await pool.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2',[projectId,res.locals.userId]);if(!owned.rowCount){res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}if(kind==='ai'){const quota=await pool.query("SELECT COUNT(*) FILTER (WHERE t.status IN ('queued','running'))::int AS active,COUNT(*)::int AS recent FROM tasks t JOIN projects p ON p.id=t.project_id WHERE p.owner_id=$1 AND t.kind='ai' AND t.created_at>NOW()-INTERVAL '1 hour'",[res.locals.userId]);if(quota.rows[0].active>=3){res.status(429).json({error:'AI_TASK_CONCURRENCY_LIMIT',message:'Aynı anda en fazla üç arka plan AI görevi çalıştırabilirsin.'});return;}if(quota.rows[0].recent>=60){res.status(429).json({error:'AI_TASK_HOURLY_LIMIT',message:'Saatlik AI görev sınırına ulaşıldı.'});return;}}if(kind==='build'||kind==='test'||kind==='minecraft'||kind==='unity'){const quota=await pool.query("SELECT COUNT(*) FILTER (WHERE t.status IN ('queued','running'))::int AS active,COUNT(*)::int AS recent FROM tasks t JOIN projects p ON p.id=t.project_id WHERE p.owner_id=$1 AND t.kind IN ('build','test','minecraft','unity') AND t.created_at>NOW()-INTERVAL '1 hour'",[res.locals.userId]);if(quota.rows[0].active>=2){res.status(429).json({error:'CODE_RUN_CONCURRENCY_LIMIT',message:'Aynı hesapta en fazla iki kod çalıştırma görevi aynı anda bekleyebilir veya çalışabilir.'});return;}if(quota.rows[0].recent>=30){res.status(429).json({error:'CODE_RUN_HOURLY_LIMIT',message:'Saatlik kod çalıştırma sınırına ulaşıldı.'});return;}}const id=randomUUID();const client=await pool.connect();try{await client.query('BEGIN');await client.query('INSERT INTO tasks(id,project_id,kind,status,payload) VALUES($1,$2,$3,$4,$5)',[id,projectId,kind,'queued',JSON.stringify(payload)]);if(kind==='ai'){const firstUser=(payload.messages as Array<{role:string;content:string}>).find(message=>message.role==='user');const firstConnection=Array.isArray(payload.connectionIds)?payload.connectionIds[0]:undefined;if(firstUser)await appendConversationMessage(client,{projectId,taskId:id,role:'user',content:firstUser.content,connectionId:typeof firstConnection==='string'?firstConnection:null});}await client.query('COMMIT');}catch(error){await client.query('ROLLBACK').catch(()=>undefined);throw error;}finally{client.release();}try{await taskQueue.add(kind,{taskId:id,projectId,payload},{jobId:id,attempts:kind==='ai'||(kind==='minecraft'&&payload.operation==='test_fabric_server')?1:3,backoff:{type:'exponential',delay:2000}});}catch(e){await pool.query("UPDATE tasks SET status='queue_error',error='Queue submission failed',updated_at=NOW() WHERE id=$1",[id]);throw e;}res.status(202).json({task:{id,projectId,kind,status:'queued'}});}catch(e){next(e);}});
app.post('/api/tasks/:id/retry',async(req,res,next)=>{
 try{
  const bucket=Math.floor(Date.now()/3_600_000);
  const rateKey='rate:task-retry:'+res.locals.userId+':'+bucket;
  const retryCount=await connection.incr(rateKey);
  if(retryCount===1)await connection.expire(rateKey,3601);
  if(retryCount>10){res.setHeader('Retry-After','3600');res.status(429).json({error:'TASK_RETRY_RATE_LIMIT',message:'Saatte en fazla 10 manuel görev yeniden denemesi yapılabilir.'});return;}
 }catch(error){next(error);return;}
 const client=await pool.connect();
 let queued:{id:string;projectId:string;kind:string;payload:Record<string,unknown>;attempts:number}|null=null;
 try{
  await client.query('BEGIN');
  const found=await client.query(
   'SELECT t.id,t.project_id AS "projectId",t.kind,t.payload,t.status,t.checkpoint,t.attempts FROM tasks t JOIN projects p ON p.id=t.project_id WHERE t.id=$1 AND p.owner_id=$2 FOR UPDATE OF t',
   [req.params.id,res.locals.userId],
  );
  if(!found.rowCount){await client.query('ROLLBACK');res.status(404).json({error:'TASK_NOT_FOUND'});return;}
  const task=found.rows[0];
  if(!['failed','queue_error'].includes(task.status)){await client.query('ROLLBACK');res.status(409).json({error:'TASK_NOT_RETRYABLE',message:'Yalnızca başarısız veya kuyruğa alınamamış görevler yeniden başlatılabilir.'});return;}
  if(task.attempts>=6){await client.query('ROLLBACK');res.status(409).json({error:'TASK_ATTEMPT_LIMIT',message:'Bu görev toplam altı çalıştırma denemesine ulaştı. Tekrar denemeden önce hatayı incele.'});return;}
  await client.query(
   "UPDATE tasks SET status='queued',error=NULL,progress=LEAST(90,(SELECT COUNT(*)::int*5 FROM jsonb_object_keys(COALESCE(checkpoint,'{}'::jsonb)))),heartbeat_at=NULL,finished_at=NULL,updated_at=NOW() WHERE id=$1",
   [task.id],
  );
  await client.query('INSERT INTO task_logs(id,task_id,level,message) VALUES($1,$2,$3,$4)',[randomUUID(),task.id,'info','Kullanıcı görevi yeniden kuyruğa aldı; kayıtlı AI checkpoint adımları korunuyor.']);
  await client.query('COMMIT');
  queued={id:task.id,projectId:task.projectId,kind:task.kind,payload:task.payload,attempts:Number(task.attempts)||0};
 }catch(e){
  await client.query('ROLLBACK').catch(()=>undefined);
  next(e);return;
 }finally{client.release();}
 if(!queued)return;
 try{
  await taskQueue.add(queued.kind,{taskId:queued.id,projectId:queued.projectId,payload:queued.payload},{jobId:randomUUID(),attempts:Math.min(3,Math.max(1,6-queued.attempts)),backoff:{type:'exponential',delay:2000}});
  res.status(202).json({task:{id:queued.id,projectId:queued.projectId,kind:queued.kind,status:'queued'}});
 }catch(e){
  await pool.query("UPDATE tasks SET status='queue_error',error='Queue retry submission failed',updated_at=NOW() WHERE id=$1",[queued.id]);
  await pool.query('INSERT INTO task_logs(id,task_id,level,message) VALUES($1,$2,$3,$4)',[randomUUID(),queued.id,'error','Görev tekrar Redis kuyruğuna eklenemedi.']).catch(()=>undefined);
  next(e);
 }
});

const taskControlQuery='SELECT t.id,t.project_id AS "projectId",t.kind,t.payload,t.status,t.attempts FROM tasks t JOIN projects p ON p.id=t.project_id WHERE t.id=$1 AND p.owner_id=$2 FOR UPDATE OF t';
app.post('/api/tasks/:id/pause',async(req,res,next)=>{
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const found=await client.query(taskControlQuery,[req.params.id,res.locals.userId]);
  if(!found.rowCount){await client.query('ROLLBACK');res.status(404).json({error:'TASK_NOT_FOUND'});return;}
  if(found.rows[0].status!=='queued'){await client.query('ROLLBACK');res.status(409).json({error:'TASK_NOT_PAUSABLE',message:found.rows[0].status==='running'?'Çalışmakta olan görev duraklatılamaz; iş bitince sonucu görebilirsin.':'Yalnızca sırada bekleyen görevler duraklatılabilir.'});return;}
  await client.query("UPDATE tasks SET status='paused',updated_at=NOW() WHERE id=$1",[req.params.id]);
  await client.query('INSERT INTO task_logs(id,task_id,level,message) VALUES($1,$2,$3,$4)',[randomUUID(),req.params.id,'info','Kullanıcı görevi duraklattı.']);
  await client.query('COMMIT');
  res.json({task:{id:req.params.id,status:'paused'}});
 }catch(e){await client.query('ROLLBACK').catch(()=>undefined);next(e);}finally{client.release();}
});
app.post('/api/tasks/:id/resume',async(req,res,next)=>{
 const client=await pool.connect();
 let queued:{id:string;projectId:string;kind:string;payload:Record<string,unknown>;attempts:number}|null=null;
 try{
  await client.query('BEGIN');
  const found=await client.query(taskControlQuery,[req.params.id,res.locals.userId]);
  if(!found.rowCount){await client.query('ROLLBACK');res.status(404).json({error:'TASK_NOT_FOUND'});return;}
  const task=found.rows[0];
  if(task.status!=='paused'){await client.query('ROLLBACK');res.status(409).json({error:'TASK_NOT_PAUSED',message:'Yalnızca duraklatılmış görevler devam ettirilebilir.'});return;}
  await client.query("UPDATE tasks SET status='queued',updated_at=NOW() WHERE id=$1",[task.id]);
  await client.query('INSERT INTO task_logs(id,task_id,level,message) VALUES($1,$2,$3,$4)',[randomUUID(),task.id,'info','Kullanıcı görevi devam ettirdi; yeniden kuyruğa alındı.']);
  await client.query('COMMIT');
  queued={id:task.id,projectId:task.projectId,kind:task.kind,payload:task.payload,attempts:Number(task.attempts)||0};
 }catch(e){await client.query('ROLLBACK').catch(()=>undefined);next(e);return;}finally{client.release();}
 if(!queued)return;
 try{
  await taskQueue.add(queued.kind,{taskId:queued.id,projectId:queued.projectId,payload:queued.payload},{jobId:randomUUID(),attempts:Math.min(3,Math.max(1,6-queued.attempts)),backoff:{type:'exponential',delay:2000}});
  res.status(202).json({task:{id:queued.id,status:'queued'}});
 }catch(e){
  await pool.query("UPDATE tasks SET status='queue_error',error='Queue resume submission failed',updated_at=NOW() WHERE id=$1",[queued.id]);
  next(e);
 }
});
app.post('/api/tasks/:id/cancel',async(req,res,next)=>{
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const found=await client.query(taskControlQuery,[req.params.id,res.locals.userId]);
  if(!found.rowCount){await client.query('ROLLBACK');res.status(404).json({error:'TASK_NOT_FOUND'});return;}
  if(!['queued','paused'].includes(found.rows[0].status)){await client.query('ROLLBACK');res.status(409).json({error:'TASK_NOT_CANCELLABLE',message:found.rows[0].status==='running'?'Çalışmakta olan görev iptal edilemez.':'Bu görev zaten sonlanmış.'});return;}
  await client.query("UPDATE tasks SET status='cancelled',progress=progress,finished_at=NOW(),updated_at=NOW() WHERE id=$1",[req.params.id]);
  await client.query('INSERT INTO task_logs(id,task_id,level,message) VALUES($1,$2,$3,$4)',[randomUUID(),req.params.id,'warn','Kullanıcı görevi iptal etti.']);
  await client.query('COMMIT');
  res.json({task:{id:req.params.id,status:'cancelled'}});
 }catch(e){await client.query('ROLLBACK').catch(()=>undefined);next(e);}finally{client.release();}
});

app.get('/api/projects/:id/backups',async(req,res,next)=>{try{
 const owned=await pool.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2',[req.params.id,res.locals.userId]);
 if(!owned.rowCount){res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
 const q=await pool.query('SELECT id,reason,label,file_count AS "fileCount",total_bytes AS "totalBytes",created_at AS "createdAt" FROM project_backups WHERE project_id=$1 ORDER BY created_at DESC LIMIT 30',[req.params.id]);
 res.json({backups:q.rows});
}catch(e){next(e);}});
app.post('/api/projects/:id/backups',async(req,res,next)=>{
 const label=typeof req.body?.label==='string'?req.body.label.trim().slice(0,120):'';
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const owned=await client.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2 FOR UPDATE',[req.params.id,res.locals.userId]);
  if(!owned.rowCount){await client.query('ROLLBACK');res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
  const rate=await client.query("SELECT COUNT(*)::int AS count FROM project_backups WHERE project_id=$1 AND reason='manual' AND created_at>NOW()-INTERVAL '1 hour'",[req.params.id]);
  if(rate.rows[0].count>=10){await client.query('ROLLBACK');res.status(429).json({error:'BACKUP_RATE_LIMIT',message:'Saatte en fazla 10 manuel yedek alınabilir.'});return;}
  const backup=await createProjectBackup(client,req.params.id,res.locals.userId,'manual',label);
  await client.query('COMMIT');
  res.status(201).json({backup});
 }catch(e){
  await client.query('ROLLBACK').catch(()=>undefined);
  if(e instanceof Error&&e.message==='BACKUP_TOO_LARGE'){res.status(413).json({error:e.message,message:'Proje yedeklenemeyecek kadar büyük (5 MB sınırı).'});return;}
  next(e);
 }finally{client.release();}
});
app.post('/api/projects/:id/backups/:backupId/restore',async(req,res,next)=>{
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const owned=await client.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2 FOR UPDATE',[req.params.id,res.locals.userId]);
  if(!owned.rowCount){await client.query('ROLLBACK');res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
  const backup=await client.query('SELECT files FROM project_backups WHERE id=$1 AND project_id=$2',[req.params.backupId,req.params.id]);
  if(!backup.rowCount){await client.query('ROLLBACK');res.status(404).json({error:'BACKUP_NOT_FOUND'});return;}
  const snapshot=(backup.rows[0].files as {path:string;content:string}[]).filter(f=>typeof f.path==='string'&&typeof f.content==='string'&&normalizeProjectPath(f.path)===f.path);
  const current=await client.query('SELECT path,content FROM project_files WHERE project_id=$1',[req.params.id]);
  const toRestore=diffSnapshot(snapshot,new Map(current.rows.map((r:{path:string;content:string})=>[r.path,r.content] as const)));
  await createProjectBackup(client,req.params.id,res.locals.userId,'before_restore','Geri yüklemeden önce otomatik yedek');
  const restored=[];
  for(const file of toRestore){const saved=await persistVersionedFile(client,req.params.id,res.locals.userId,file.path,file.content);restored.push({path:saved.path,revision:saved.revision});}
  await client.query('COMMIT');
  res.json({restored,unchangedCount:snapshot.length-toRestore.length});
 }catch(e){
  await client.query('ROLLBACK').catch(()=>undefined);
  if(e instanceof Error&&e.message==='PROJECT_FILE_QUOTA_EXCEEDED'){res.status(413).json({error:e.message});return;}
  next(e);
 }finally{client.release();}
});

app.get('/api/tasks',async(req,res,next)=>{try{const q=await pool.query('SELECT t.id,t.project_id AS "projectId",p.name AS "projectName",t.kind,t.payload->>\'operation\' AS "operation",t.status,t.progress,t.heartbeat_at AS "heartbeatAt",t.started_at AS "startedAt",t.finished_at AS "finishedAt",t.result,t.error,t.attempts,t.created_at AS "createdAt",t.updated_at AS "updatedAt" FROM tasks t JOIN projects p ON p.id=t.project_id WHERE p.owner_id=$1 ORDER BY t.created_at DESC LIMIT 100',[res.locals.userId]);res.json({tasks:q.rows});}catch(e){next(e);}});
app.get('/api/tasks/:id',async(req,res,next)=>{try{const q=await pool.query('SELECT t.id,t.project_id AS "projectId",t.kind,t.status,t.progress,t.heartbeat_at AS "heartbeatAt",t.started_at AS "startedAt",t.finished_at AS "finishedAt",t.payload,t.result,t.error,t.created_at AS "createdAt",t.updated_at AS "updatedAt" FROM tasks t JOIN projects p ON p.id=t.project_id WHERE t.id=$1 AND p.owner_id=$2',[req.params.id,res.locals.userId]);if(!q.rowCount){res.status(404).json({error:'TASK_NOT_FOUND'});return;}res.json({task:q.rows[0]});}catch(e){next(e);}});
app.get('/api/tasks/:id/artifacts/:artifactId',async(req,res,next)=>{try{
 const q=await pool.query(
  'SELECT a.file_name AS "fileName",a.content_type AS "contentType",a.size_bytes AS "sizeBytes",a.sha256,a.content FROM project_artifacts a JOIN projects p ON p.id=a.project_id WHERE a.task_id=$1 AND a.id=$2 AND p.owner_id=$3',
  [req.params.id,req.params.artifactId,res.locals.userId],
 );
 if(!q.rowCount){res.status(404).json({error:'TASK_ARTIFACT_NOT_FOUND'});return;}
 const artifact=q.rows[0];
 const safeName=String(artifact.fileName).replace(/[^A-Za-z0-9._-]/g,'_');
 res.setHeader('Content-Type',artifact.contentType);
 res.setHeader('Content-Disposition','attachment; filename="'+safeName+'"');
 res.setHeader('Content-Length',String(artifact.sizeBytes));
 res.setHeader('X-Artifact-SHA256',artifact.sha256);
 res.status(200).send(artifact.content);
}catch(e){next(e);}});
app.get('/api/tasks/:id/logs',async(req,res,next)=>{try{
 const task=await pool.query('SELECT t.id FROM tasks t JOIN projects p ON p.id=t.project_id WHERE t.id=$1 AND p.owner_id=$2',[req.params.id,res.locals.userId]);
 if(!task.rowCount){res.status(404).json({error:'TASK_NOT_FOUND'});return;}
 const q=await pool.query('SELECT id,level,message,created_at AS "createdAt" FROM task_logs WHERE task_id=$1 ORDER BY created_at DESC LIMIT 500',[req.params.id]);
 res.json({logs:q.rows.reverse()});
}catch(e){next(e);}});
app.use((e:unknown,_req:Request,res:Response,_next:NextFunction)=>{console.error(e);res.status(500).json({error:'INTERNAL_ERROR',message:'Sunucu işlemi tamamlayamadı.'});});
await checkDatabase();const httpServer=app.listen(config.PORT,'0.0.0.0',()=>console.log('API listening on :'+config.PORT));attachTerminalServer(httpServer,allowedOrigins);
async function shutdown(){await Promise.all([taskQueue.close(),connection.quit(),pool.end()]);process.exit(0);}process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);