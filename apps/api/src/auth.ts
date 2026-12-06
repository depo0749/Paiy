import {Router,type Response} from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {randomBytes,randomUUID} from 'node:crypto';
import {z} from 'zod';
import {pool} from './db.js';
import {config} from './config.js';
import {connection} from './queue.js';
export const authRouter=Router();
const cookie='paiy_session';
const cookieOptions={httpOnly:true,secure:config.COOKIE_SECURE==='true',sameSite:'lax' as const,path:'/',maxAge:7*86400000};
const setSession=(res:Response,id:string)=>res.cookie(cookie,jwt.sign({sub:id},config.JWT_SECRET,{expiresIn:'7d',issuer:'paiy-api'}),cookieOptions);
const view=(u:Record<string,unknown>)=>({id:u.id,email:u.email,displayName:u.display_name,githubLogin:u.github_login,avatarUrl:u.avatar_url});
authRouter.post('/register',async(req,res,next)=>{
 const p=z.object({email:z.string().trim().email().max(320),password:z.string().min(10).max(128),displayName:z.string().trim().min(2).max(120)}).safeParse(req.body);
 if(!p.success){res.status(400).json({error:'VALIDATION_ERROR',details:p.error.flatten()});return;}
 try{const {email,password,displayName}=p.data;const hash=await bcrypt.hash(password,12);
 const q=await pool.query('INSERT INTO users(id,email,display_name,password_hash) VALUES($1,$2,$3,$4) RETURNING id,email,display_name,github_login,avatar_url',[randomUUID(),email.toLowerCase(),displayName,hash]);
 setSession(res,q.rows[0].id);res.status(201).json({user:view(q.rows[0])});
 }catch(e){if((e as {code?:string}).code==='23505'){res.status(409).json({error:'EMAIL_ALREADY_EXISTS'});return;}next(e);}
});
authRouter.post('/login',async(req,res,next)=>{
 const p=z.object({email:z.string().email(),password:z.string().min(1).max(128)}).safeParse(req.body);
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
authRouter.get('/github',async(_req,res)=>{
 if(!config.GITHUB_CLIENT_ID||!config.GITHUB_CLIENT_SECRET){res.status(503).json({error:'GITHUB_OAUTH_NOT_CONFIGURED'});return;}
 const state=randomBytes(32).toString('hex');await connection.set('oauth:github:'+state,'1','EX',600);
 const q=new URLSearchParams({client_id:config.GITHUB_CLIENT_ID,redirect_uri:config.GITHUB_CALLBACK_URL,scope:'read:user user:email',state});
 res.redirect('https://github.com/login/oauth/authorize?'+q.toString());
});
authRouter.get('/github/callback',async(req,res)=>{
 const code=typeof req.query.code==='string'?req.query.code:'';const state=typeof req.query.state==='string'?req.query.state:'';
 if(!code||!state||!(await connection.getdel('oauth:github:'+state))){res.redirect(config.FRONTEND_URL+'/?auth=github_state_error');return;}
 try{
 const tr=await fetch('https://github.com/login/oauth/access_token',{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({client_id:config.GITHUB_CLIENT_ID,client_secret:config.GITHUB_CLIENT_SECRET,code,redirect_uri:config.GITHUB_CALLBACK_URL})});
 const td=await tr.json() as {access_token?:string};if(!tr.ok||!td.access_token)throw new Error('OAuth exchange failed');
 const h={Authorization:'Bearer '+td.access_token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'};
 const [pr,er]=await Promise.all([fetch('https://api.github.com/user',{headers:h}),fetch('https://api.github.com/user/emails',{headers:h})]);
 if(!pr.ok||!er.ok)throw new Error('GitHub profile lookup failed');
 const profile=await pr.json() as {id:number;login:string;name?:string|null;avatar_url?:string};
 const emails=await er.json() as Array<{email:string;primary:boolean;verified:boolean}>;
 const email=emails.find(x=>x.primary&&x.verified)?.email;if(!email)throw new Error('Verified primary email required');
 const q=await pool.query(`INSERT INTO users(id,email,display_name,github_id,github_login,avatar_url) VALUES($1,$2,$3,$4,$5,$6)
 ON CONFLICT(github_id) DO UPDATE SET email=EXCLUDED.email,display_name=EXCLUDED.display_name,github_login=EXCLUDED.github_login,avatar_url=EXCLUDED.avatar_url,updated_at=NOW() RETURNING id`,
 [randomUUID(),email.toLowerCase(),profile.name||profile.login,profile.id,profile.login,profile.avatar_url??null]);
 setSession(res,q.rows[0].id);res.redirect(config.FRONTEND_URL);
 }catch{res.redirect(config.FRONTEND_URL+'/?auth=github_error');}
});