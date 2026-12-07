import {useEffect,useState,type FormEvent,type ReactNode} from 'react';
import {Github,LockKeyhole,Mail,UserRound,Sparkles} from 'lucide-react';

type User={id:string;email:string;displayName:string};
type AuthProviders={emailPassword:boolean;githubOAuth:boolean};
const API=import.meta.env.VITE_API_URL||'http://localhost:4000';

function authErrorMessage(code:string):string {
  switch(code) {
    case 'EMAIL_ALREADY_EXISTS': return 'Bu e-posta adresiyle zaten bir hesap var. Giriş yapmayı dene.';
    case 'INVALID_CREDENTIALS': return 'E-posta veya parola hatalı.';
    case 'VALIDATION_ERROR': return 'Bilgileri kontrol et. Parola en az 10 karakter olmalı; görünen ad en az 2 karakter olmalı.';
    case 'RATE_LIMITED': return 'Çok fazla deneme yapıldı. Bir süre bekleyip tekrar dene.';
    case 'CSRF_ORIGIN_REJECTED': return 'Güvenlik kontrolü isteği reddetti. Sayfayı yenileyip tekrar dene.';
    default: return 'İşlem tamamlanamadı. Bağlantını kontrol edip tekrar dene.';
  }
}

export default function AuthGate({children}:{children:ReactNode}) {
  const [user,setUser]=useState<User|null>(null);
  const [ready,setReady]=useState(false);
  const [providers,setProviders]=useState<AuthProviders|null>(null);
  const [mode,setMode]=useState<'login'|'register'>('login');
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [displayName,setDisplayName]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);

  useEffect(()=>{
    const params=new URLSearchParams(window.location.search);
    const code=params.get('auth');
    if(code==='github_not_configured')setError('GitHub girişi henüz yapılandırılmadı. OAuth uygulamasının Client ID ve Client Secret bilgileri sunucuya eklenmeli.');
    else if(code==='github_error')setError('GitHub doğrulaması tamamlanamadı. OAuth uygulamasının callback adresini ve doğrulanmış e-posta iznini kontrol et.');
    else if(code==='github_state_error')setError('GitHub oturum isteği doğrulanamadı. Sayfayı yenileyip tekrar dene.');
    if(code)window.history.replaceState({},'',window.location.pathname+window.location.hash);
  },[]);

  useEffect(()=>{
    let active=true;
    async function loadSession(){
      try {
        const [sessionResponse,providerResponse]=await Promise.all([
          fetch(API+'/api/auth/me',{credentials:'include'}),
          fetch(API+'/api/auth/providers',{credentials:'include'}),
        ]);
        if(!active)return;
        if(sessionResponse.ok) {
          const session=await sessionResponse.json() as {user:User};
          setUser(session.user);
        } else {
          setUser(null);
        }
        if(providerResponse.ok) {
          const value=await providerResponse.json() as AuthProviders;
          setProviders(value);
        } else {
          setProviders({emailPassword:true,githubOAuth:false});
        }
      } catch {
        if(active) {
          setUser(null);
          setProviders({emailPassword:true,githubOAuth:false});
        }
      } finally {
        if(active)setReady(true);
      }
    }
    void loadSession();
    return ()=>{active=false;};
  },[]);

  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy)return;
    setBusy(true);
    setError('');
    try {
      const endpoint=mode==='login'?'login':'register';
      const payload=mode==='login'
        ?{email:email.trim(),password}
        :{email:email.trim(),password,displayName:displayName.trim()};
      const response=await fetch(API+'/api/auth/'+endpoint,{
        method:'POST',
        credentials:'include',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify(payload),
      });
      const data=await response.json().catch(()=>null) as {user?:User;error?:string}|null;
      if(!response.ok||!data?.user) {
        setError(authErrorMessage(data?.error||'REQUEST_FAILED'));
        return;
      }
      setUser(data.user);
    } catch {
      setError('Sunucuya ulaşılamadı. İnternet bağlantını kontrol edip tekrar dene.');
    } finally {
      setBusy(false);
    }
  }

  async function logout(){
    try {
      await fetch(API+'/api/auth/logout',{method:'POST',credentials:'include'});
    } finally {
      setUser(null);
    }
  }

  if(!ready)return <div className="auth-loading">DEV PLATFORM yükleniyor…</div>;
  if(user)return <>{children}<button className="session-exit" onClick={()=>void logout()}>{user.displayName} · Çıkış</button></>;

  const githubEnabled=providers?.githubOAuth===true;
  return <main className="auth-screen">
    <section className="auth-card">
      <div className="auth-brand">
        <span><Sparkles size={20}/></span>
        <div><b>DEV PLATFORM</b><small>AI DEVELOPMENT WORKSPACE</small></div>
      </div>
      <h1>{mode==='login'?'Tekrar hoş geldin':'Hesabını oluştur'}</h1>
      <p className="auth-subtitle">Projelerine güvenli şekilde eriş ve geliştirmeye devam et.</p>
      <button
        className="github-auth"
        type="button"
        disabled={!githubEnabled}
        onClick={()=>window.location.assign(API+'/api/auth/github')}
        title={githubEnabled?'GitHub hesabınla devam et':'GitHub OAuth ayarları henüz tamamlanmadı'}
      >
        <Github size={18}/> GitHub ile devam et
      </button>
      <div className="auth-divider"><span>veya e-posta ile</span></div>
      <form onSubmit={submit} className="auth-form">
        {mode==='register'&&<label>
          <span><UserRound size={15}/> Görünen ad</span>
          <input
            value={displayName}
            onChange={event=>setDisplayName(event.target.value)}
            minLength={2}
            maxLength={120}
            autoComplete="name"
            required
            placeholder="Adın"
          />
        </label>}
        <label>
          <span><Mail size={15}/> E-posta</span>
          <input
            type="email"
            autoComplete="email"
            value={email}
            onChange={event=>setEmail(event.target.value)}
            required
            maxLength={320}
            placeholder="ornek@mail.com"
          />
        </label>
        <label>
          <span><LockKeyhole size={15}/> Parola</span>
          <input
            type="password"
            autoComplete={mode==='login'?'current-password':'new-password'}
            minLength={mode==='register'?10:1}
            maxLength={128}
            value={password}
            onChange={event=>setPassword(event.target.value)}
            required
            placeholder={mode==='register'?'En az 10 karakter':'Parolan'}
          />
        </label>
        {error&&<div className="auth-error" role="alert">{error}</div>}
        <button className="auth-submit" type="submit" disabled={busy}>
          {busy?'İşleniyor…':mode==='login'?'Giriş yap':'Hesap oluştur'}
        </button>
      </form>
      <p className="auth-switch">
        {mode==='login'?'Henüz hesabın yok mu?':'Zaten hesabın var mı?'}
        {' '}
        <button type="button" onClick={()=>{
          setMode(mode==='login'?'register':'login');
          setError('');
        }}>
          {mode==='login'?'Kayıt ol':'Giriş yap'}
        </button>
      </p>
      {!githubEnabled&&<small className="auth-note">
        GitHub girişi geçici olarak kapalı. E-posta ile giriş ve kayıt kullanılabilir; GitHub OAuth ayarları tamamlandığında düğme otomatik etkinleşir.
      </small>}
    </section>
  </main>;
}
