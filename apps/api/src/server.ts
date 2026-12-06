import express,{type NextFunction,type Request,type Response} from 'express';
import cors from 'cors';import cookieParser from 'cookie-parser';import jwt from 'jsonwebtoken';
import {randomUUID} from 'node:crypto';import {z} from 'zod';
import {config} from './config.js';import {checkDatabase,pool} from './db.js';import {connection,taskQueue} from './queue.js';import {authRouter} from './auth.js';import {aiRouter} from './ai.js';
const app=express();app.disable('x-powered-by');
const allowedOrigins=new Set(config.CORS_ORIGIN.split(',').map(v=>v.trim()).filter(Boolean));
app.use(cors({origin:(origin,callback)=>{if(!origin||allowedOrigins.has(origin))callback(null,true);else callback(new Error('CORS_ORIGIN_DENIED'));},credentials:true}));
app.use(express.json({limit:'1mb'}));app.use(cookieParser());
app.use('/api',(req,res,next)=>{if(!['POST','PUT','PATCH','DELETE'].includes(req.method)){next();return;}const origin=req.get('origin');const fetchSite=req.get('sec-fetch-site');if(fetchSite==='cross-site'||(origin&&!allowedOrigins.has(origin))){res.status(403).json({error:'CSRF_ORIGIN_REJECTED'});return;}next();});
app.get('/health',async(_req,res)=>{try{await Promise.all([checkDatabase(),connection.ping()]);res.json({status:'ok',services:{database:'ok',redis:'ok'}});}catch{res.status(503).json({status:'degraded',services:{database:'unknown',redis:connection.status}});}});
app.use('/api/auth',authRouter);
async function authenticate(req:Request,res:Response,next:NextFunction){try{const t=req.cookies?.paiy_session;if(!t){res.status(401).json({error:'UNAUTHORIZED'});return;}const p=jwt.verify(t,config.JWT_SECRET,{issuer:'paiy-api'}) as jwt.JwtPayload;if(!p.sub){res.status(401).json({error:'UNAUTHORIZED'});return;}res.locals.userId=p.sub;next();}catch{res.status(401).json({error:'UNAUTHORIZED'});}}
app.use('/api',authenticate);
app.use('/api/ai',aiRouter);
const projectSchema=z.object({name:z.string().trim().min(1).max(120),description:z.string().trim().max(2000).default(''),repositoryUrl:z.string().url().optional()});
app.get('/api/projects',async(_req,res,next)=>{try{const q=await pool.query('SELECT id,name,description,repository_url AS "repositoryUrl",created_at AS "createdAt",updated_at AS "updatedAt" FROM projects WHERE owner_id=$1 ORDER BY updated_at DESC LIMIT 200',[res.locals.userId]);res.json({projects:q.rows});}catch(e){next(e);}});
app.post('/api/projects',async(req,res,next)=>{const p=projectSchema.safeParse(req.body);if(!p.success){res.status(400).json({error:'VALIDATION_ERROR',details:p.error.flatten()});return;}try{const {name,description,repositoryUrl}=p.data;const q=await pool.query('INSERT INTO projects(id,owner_id,name,description,repository_url) VALUES($1,$2,$3,$4,$5) RETURNING id,name,description,repository_url AS "repositoryUrl",created_at AS "createdAt"',[randomUUID(),res.locals.userId,name,description,repositoryUrl??null]);res.status(201).json({project:q.rows[0]});}catch(e){next(e);}});
const fileInput=z.object({path:z.string().trim().min(1).max(240),content:z.string().max(200000)});
function normalizeProjectPath(raw:string):string|null{
 const path=raw.split(String.fromCharCode(92)).join('/');
 if(path.startsWith('/')||path.includes(String.fromCharCode(0)))return null;
 const parts=path.split('/');
 if(parts.some(part=>!part||part==='.'||part==='..'||part.toLowerCase()==='.git'||part.toLowerCase()==='node_modules'||!/^[A-Za-z0-9._ -]{1,80}$/.test(part)))return null;
 return path;
}
app.get('/api/projects/:id/files',async(req,res,next)=>{try{
 const owned=await pool.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2',[req.params.id,res.locals.userId]);
 if(!owned.rowCount){res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
 const q=await pool.query('SELECT path,content,updated_at AS "updatedAt" FROM project_files WHERE project_id=$1 ORDER BY path LIMIT 300',[req.params.id]);
 res.json({files:q.rows});
}catch(e){next(e);}});
app.put('/api/projects/:id/files',async(req,res,next)=>{const parsed=fileInput.safeParse(req.body);if(!parsed.success){res.status(400).json({error:'VALIDATION_ERROR',details:parsed.error.flatten()});return;}
 const path=normalizeProjectPath(parsed.data.path);if(!path){res.status(400).json({error:'INVALID_PROJECT_PATH'});return;}
 try{
  const owned=await pool.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2',[req.params.id,res.locals.userId]);
  if(!owned.rowCount){res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}
  const usage=await pool.query('SELECT COUNT(*)::int AS count,COALESCE(SUM(OCTET_LENGTH(content)),0)::int AS bytes,BOOL_OR(path=$2) AS has_path FROM project_files WHERE project_id=$1',[req.params.id,path]);
  if(!usage.rows[0].has_path&&(usage.rows[0].count>=300||usage.rows[0].bytes+Buffer.byteLength(parsed.data.content,'utf8')>5*1024*1024)){res.status(413).json({error:'PROJECT_FILE_QUOTA_EXCEEDED'});return;}
  const q=await pool.query('INSERT INTO project_files(id,project_id,path,content) VALUES($1,$2,$3,$4) ON CONFLICT(project_id,path) DO UPDATE SET content=EXCLUDED.content,updated_at=NOW() RETURNING path,content,updated_at AS "updatedAt"',[randomUUID(),req.params.id,path,parsed.data.content]);
  res.json({file:q.rows[0]});
 }catch(e){next(e);}});
const taskSchema=z.object({projectId:z.string().uuid(),kind:z.enum(['ai','build','test','minecraft','unity','game']),payload:z.record(z.unknown()).default({})});
app.post('/api/tasks',async(req,res,next)=>{const p=taskSchema.safeParse(req.body);if(!p.success){res.status(400).json({error:'VALIDATION_ERROR',details:p.error.flatten()});return;}const {projectId,kind,payload}=p.data;if((kind==='build'||kind==='test')&&(!['node','python'].includes(String(payload.runtime))||typeof payload.code!=='string'||!payload.code.length||Buffer.byteLength(payload.code,'utf8')>32*1024)){res.status(400).json({error:'INVALID_CODE_TASK',message:'Node/Python kodu 32 KB sınırında olmalıdır.'});return;}try{const owned=await pool.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2',[projectId,res.locals.userId]);if(!owned.rowCount){res.status(404).json({error:'PROJECT_NOT_FOUND'});return;}if(kind==='build'||kind==='test'){const quota=await pool.query("SELECT COUNT(*) FILTER (WHERE t.status IN ('queued','running'))::int AS active,COUNT(*)::int AS recent FROM tasks t JOIN projects p ON p.id=t.project_id WHERE p.owner_id=$1 AND t.kind IN ('build','test') AND t.created_at>NOW()-INTERVAL '1 hour'",[res.locals.userId]);if(quota.rows[0].active>=2){res.status(429).json({error:'CODE_RUN_CONCURRENCY_LIMIT',message:'Aynı hesapta en fazla iki kod çalıştırma görevi aynı anda bekleyebilir veya çalışabilir.'});return;}if(quota.rows[0].recent>=30){res.status(429).json({error:'CODE_RUN_HOURLY_LIMIT',message:'Saatlik kod çalıştırma sınırına ulaşıldı.'});return;}}const id=randomUUID();await pool.query('INSERT INTO tasks(id,project_id,kind,status,payload) VALUES($1,$2,$3,$4,$5)',[id,projectId,kind,'queued',JSON.stringify(payload)]);try{await taskQueue.add(kind,{taskId:id,projectId,payload},{jobId:id});}catch(e){await pool.query("UPDATE tasks SET status='queue_error',error='Queue submission failed',updated_at=NOW() WHERE id=$1",[id]);throw e;}res.status(202).json({task:{id,projectId,kind,status:'queued'}});}catch(e){next(e);}});
app.get('/api/tasks',async(req,res,next)=>{try{const q=await pool.query('SELECT t.id,t.project_id AS "projectId",p.name AS "projectName",t.kind,t.status,t.result,t.error,t.attempts,t.created_at AS "createdAt",t.updated_at AS "updatedAt" FROM tasks t JOIN projects p ON p.id=t.project_id WHERE p.owner_id=$1 ORDER BY t.created_at DESC LIMIT 100',[res.locals.userId]);res.json({tasks:q.rows});}catch(e){next(e);}});
app.get('/api/tasks/:id',async(req,res,next)=>{try{const q=await pool.query('SELECT t.id,t.project_id AS "projectId",t.kind,t.status,t.payload,t.result,t.error,t.created_at AS "createdAt",t.updated_at AS "updatedAt" FROM tasks t JOIN projects p ON p.id=t.project_id WHERE t.id=$1 AND p.owner_id=$2',[req.params.id,res.locals.userId]);if(!q.rowCount){res.status(404).json({error:'TASK_NOT_FOUND'});return;}res.json({task:q.rows[0]});}catch(e){next(e);}});
app.use((e:unknown,_req:Request,res:Response,_next:NextFunction)=>{console.error(e);res.status(500).json({error:'INTERNAL_ERROR',message:'Sunucu işlemi tamamlayamadı.'});});
await checkDatabase();app.listen(config.PORT,'0.0.0.0',()=>console.log('API listening on :'+config.PORT));
async function shutdown(){await Promise.all([taskQueue.close(),connection.quit(),pool.end()]);process.exit(0);}process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);