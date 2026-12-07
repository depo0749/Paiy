import {Router,type Response,type Request,type NextFunction} from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {z} from 'zod';
import {pool} from './db.js';
import {encryptSecret} from './secrets.js';
import {config} from './config.js';
import {connection} from './queue.js';
export const authRouter=Router();
authRouter.get('/providers',(_req,res)=>res.json({emailPassword:true,githubOAuth:Boolean(config.GITHUB_CLIENT_ID&&config.GITHUB_CLIENT_SECRET)}));
const cookie='paiy_session';
const githubStateCookie='paiy_github_oauth_state';
const githubConnectCookie='paiy_github_connect_state';
const githubStateCookieOptions={httpOnly:true,secure:config.COOKIE_SECURE==='true',sameSite:'lax' as const,path:'/api/auth/github/callback',maxAge:10*60*1000};
function authRateLimit(scope:string,limit:number,windowSeconds:number){return async(req:Request,res:Response,next:NextFunction)=>{try{const bucket=Math.floor(Date.now()/1000/windowSeconds);const key='rate:auth:'+scope+':'+req.ip+':'+bucket;const count=await connection.incr(key);if(count===1)await connection.expire(key,windowSeconds+1);if(count>limit){res.setHeader('Retry-After',String(windowSeconds));res.status(429).json({error:'RATE_LIMITED',message:'Çok fazla deneme yapıldı. Bir süre sonra tekrar dene.'});return;}next();}catch(e){next(e);}};}
const cookieOptions={httpOnly:true,secure:config.COOKIE_SECURE==='true',sameSite:'lax' as const,path:'/',maxAge:7*86400000};
const setSession=(res:Response,id:string)=>res.cookie(cookie,jwt.sign({sub:id},config.JWT_SECRET,{expiresIn:'7d',issuer:'paiy-api'}),cookieOptions);
const view=(u:Record<string,unknown>)=>({id:u.id,email:u.email,displayName:u.display_name,githubLogin:u.github_login,avatarUrl:u.avatar_url});
authRouter.post('/register',authRateLimit('register',5,3600),async(req,res,next)=>{
 const p=z.object({email:z.string().trim().email().max(320),password:z.string().min(10).max(128),displayName:z.string().trim().min(2).max(120)}).safeParse(req.body);
 if(!p.success){res.status(400).json({error:'VALIDATION_ERROR',details:p.error.flatten()});return;}
 try{const {email,password,displayName}=p.data;const hash=await bcrypt.hash(password,12);
 const q=await pool.query('INSERT INTO users(id,email,display_name,password_hash) VALUES($1,$2,$3,$4) RETURNING id,email,display_name,github_login,avatar_url',[randomUUID(),email.toLowerCase(),displayName,hash]);
 setSession(res,q.rows[0].id);res.status(201).json({user:view(q.rows[0])});
 }catch(e){if((e as {code?:string}).code==='23505'){res.status(409).json({error:'EMAIL_ALREADY_EXISTS'});return;}next(e);}
});
authRouter.post('/login',authRateLimit('login',10,900),async(req,res,next)=>{
 const p=z.object({email:z.string().trim().email().max(320),password:z.string().min(1).max(128)}).safeParse(req.body);
 if(!p.success){res.status(400).json({error:'VALIDATION_ERROR'});return;}
 try{const q=await pool.query('SELECT id,email,display_name,github_login,avatar_url,password_hash FROM users WHERE email=$1',[p.data.email.toLowerCase()]);
 const u=q.rows[0];if(!u?.password_hash||!(await bcrypt.compare(p.data.password,u.password_hash))){res.status(401).json({error:'INVALID_CREDENTIALS'});return;}
 setSession(res,u.id);res.json({user:view(u)});
 }catch(e){next(e);}
});
authRouter.post('/logout',(_req,res)=>{res.clearCookie(cookie,{httpOnly:true,secure:config.COOKIE_SECURE==='true',sameSite:'lax',path:'/'});res.status(204).end();});
authRouter.get('/me',async(req,res,next)=>{
 try{const token=req.cookies?.[cookie];if(!token){res.status(401).json({error:'UNAUTHENTICATED'});return;}
 const payload=jwt.verify(token,config.JWT_SECRET,{issuer:'paiy-api'}) as jwt.JwtPayload;
 const q=await pool.query('SELECT id,email,display_name,github_login,avatar_url FROM users WHERE id=$1',[payload.sub]);
 if(!q.rowCount){res.status(401).json({error:'UNAUTHENTICATED'});return;}res.json({user:view(q.rows[0])});
 }catch(e){if(e instanceof jwt.JsonWebTokenError){res.status(401).json({error:'UNAUTHENTICATED'});return;}next(e);}
});
authRouter.get('/github',authRateLimit('github',15,900),async(_req,res)=>{
 if(!config.GITHUB_CLIENT_ID||!config.GITHUB_CLIENT_SECRET){res.redirect(config.FRONTEND_URL+'/?auth=github_not_configured');return;}
 const state=randomBytes(32).toString('hex');await connection.set('oauth:github:'+state,'1','EX',600);res.cookie(githubStateCookie,state,githubStateCookieOptions);
 const q=new URLSearchParams({client_id:config.GITHUB_CLIENT_ID,redirect_uri:config.GITHUB_CALLBACK_URL,scope:'read:user user:email',state});
 res.redirect('https://github.com/login/oauth/authorize?'+q.toString());
});
authRouter.get('/github/callback',async(req,res)=>{
 const code=typeof req.query.code==='string'?req.query.code:'';const state=typeof req.query.state==='string'?req.query.state:'';
 const connectCookie=typeof req.cookies?.[githubConnectCookie]==='string'?req.cookies[githubConnectCookie]:'';
 if(connectCookie){
  res.clearCookie(githubConnectCookie,{httpOnly:true,secure:config.COOKIE_SECURE==='true',sameSite:'lax',path:'/api/auth/github/callback'});
  const stateMatches=!!state&&Buffer.byteLength(state)===Buffer.byteLength(connectCookie)&&timingSafeEqual(Buffer.from(state),Buffer.from(connectCookie));
  const expectedUser=stateMatches?await connection.getdel('oauth:github-connect:'+state):null;
  let sessionUser='';
  try{const session=jwt.verify(req.cookies?.[cookie]||'',config.JWT_SECRET,{issuer:'paiy-api'}) as jwt.JwtPayload;sessionUser=typeof session.sub==='string'?session.sub:'';}catch{}
  if(!code||!stateMatches||!expectedUser||expectedUser!==sessionUser){res.redirect(config.FRONTEND_URL+'/?github=state_error');return;}
  try{
   const tr=await fetch('https://github.com/login/oauth/access_token',{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({client_id:config.GITHUB_CLIENT_ID,client_secret:config.GITHUB_CLIENT_SECRET,code,redirect_uri:config.GITHUB_CALLBACK_URL}),signal:AbortSignal.timeout(30000),redirect:'error'});
   const td=await tr.json() as {access_token?:string;scope?:string};
   if(!tr.ok||!td.access_token)throw new Error('GITHUB_CONNECT_TOKEN_EXCHANGE_FAILED');
   const grantedScopes=(td.scope||'').split(/[\s,]+/).filter(Boolean);
   if(!grantedScopes.includes('repo'))throw new Error('GITHUB_REPO_SCOPE_NOT_GRANTED');
   const profileResponse=await fetch('https://api.github.com/user',{headers:{Authorization:'Bearer '+td.access_token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},signal:AbortSignal.timeout(30000),redirect:'error'});
   if(!profileResponse.ok)throw new Error('GITHUB_CONNECT_PROFILE_FAILED');
   const profile=await profileResponse.json() as {id:number;login:string;avatar_url?:string};
   await pool.query(
    'INSERT INTO github_accounts(id,user_id,github_id,login,avatar_url,encrypted_access_token,scopes) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(user_id,github_id) DO UPDATE SET login=EXCLUDED.login,avatar_url=EXCLUDED.avatar_url,encrypted_access_token=EXCLUDED.encrypted_access_token,scopes=EXCLUDED.scopes,updated_at=NOW()',
    [randomUUID(),sessionUser,profile.id,profile.login,profile.avatar_url??null,encryptSecret(td.access_token),td.scope??''],
   );
   res.redirect(config.FRONTEND_URL+'/?github=connected');
  }catch{res.redirect(config.FRONTEND_URL+'/?github=connect_error');}
  return;
 }
 const cookieState=typeof req.cookies?.[githubStateCookie]==='string'?req.cookies[githubStateCookie]:'';
 res.clearCookie(githubStateCookie,{httpOnly:true,secure:config.COOKIE_SECURE==='true',sameSite:'lax',path:'/api/auth/github/callback'});
 const stateMatches=!!state&&!!cookieState&&Buffer.byteLength(state)===Buffer.byteLength(cookieState)&&timingSafeEqual(Buffer.from(state),Buffer.from(cookieState));
 if(!code||!stateMatches||!(await connection.getdel('oauth:github:'+state))){res.redirect(config.FRONTEND_URL+'/?auth=github_state_error');return;}
 try{
 const tr=await fetch('https://github.com/login/oauth/access_token',{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({client_id:config.GITHUB_CLIENT_ID,client_secret:config.GITHUB_CLIENT_SECRET,code,redirect_uri:config.GITHUB_CALLBACK_URL})});
 const td=await tr.json() as {access_token?:string};if(!tr.ok||!td.access_token)throw new Error('OAuth exchange failed');
 const h={Authorization:'Bearer '+td.access_token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'};
 const [pr,er]=await Promise.all([fetch('https://api.github.com/user',{headers:h}),fetch('https://api.github.com/user/emails',{headers:h})]);
 if(!pr.ok||!er.ok)throw new Error('GitHub profile lookup failed');
 const profile=await pr.json() as {id:number;login:string;name?:string|null;avatar_url?:string};
 const emails=await er.json() as Array<{email:string;primary:boolean;verified:boolean}>;
 const email=emails.find(x=>x.primary&&x.verified)?.email;if(!email)throw new Error('Verified primary email required');
 const client=await pool.connect();
 let userId='';
 try{
  await client.query('BEGIN');
  const emailMatch=await client.query('SELECT id,github_id FROM users WHERE email=$1 FOR UPDATE',[email.toLowerCase()]);
  if(emailMatch.rowCount){
   const existing=emailMatch.rows[0];
   if(existing.github_id!==null&&String(existing.github_id)!==String(profile.id))throw new Error('GITHUB_EMAIL_ALREADY_LINKED_TO_ANOTHER_ACCOUNT');
   await client.query('UPDATE users SET github_id=$1,github_login=$2,display_name=$3,avatar_url=$4,updated_at=NOW() WHERE id=$5',
    [profile.id,profile.login,profile.name||profile.login,profile.avatar_url??null,existing.id]);
   userId=existing.id;
  }else{
   const inserted=await client.query(`INSERT INTO users(id,email,display_name,github_id,github_login,avatar_url) VALUES($1,$2,$3,$4,$5,$6)
    ON CONFLICT(github_id) DO UPDATE SET email=EXCLUDED.email,display_name=EXCLUDED.display_name,github_login=EXCLUDED.github_login,avatar_url=EXCLUDED.avatar_url,updated_at=NOW() RETURNING id`,
    [randomUUID(),email.toLowerCase(),profile.name||profile.login,profile.id,profile.login,profile.avatar_url??null]);
   userId=inserted.rows[0].id;
  }
  await client.query('COMMIT');
 }catch(error){
  await client.query('ROLLBACK').catch(()=>undefined);
  throw error;
 }finally{client.release();}
 setSession(res,userId);res.redirect(config.FRONTEND_URL);
 }catch{res.redirect(config.FRONTEND_URL+'/?auth=github_error');}
});