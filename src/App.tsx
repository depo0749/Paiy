import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import AuthGate from './AuthGate';
import MinecraftVoxelPreview from './MinecraftVoxelPreview';
const CodeEditor = lazy(() => import('./CodeEditor'));
const LivePreview = lazy(() => import('./LivePreview'));
const TerminalPanel = lazy(() => import('./TerminalPanel'));
import { PLATFORMER_2D, TOPDOWN_ADVENTURE_2D } from './gameTemplates';
import {
  Activity, Bot, Boxes, Bug, ChevronDown, CircleHelp, Code2, Command, History,
  Cpu, FolderGit2, Gamepad2, Github, Layers3, Menu, Plus, Search,
  Settings2, ShieldCheck, Sparkles, Terminal, Workflow, X, Zap, RotateCcw, Trash2, Download, FileCheck, Package, Save,
} from 'lucide-react';

type Project = {id:string;name:string;description:string;repositoryUrl?:string;githubAccountId?:string|null;githubOwner?:string|null;githubRepo?:string|null;githubBranch?:string|null;githubCommitSha?:string|null;createdAt:string};
type AIConnection={id:string;provider:string;label:string;model:string};
type AIWorkflowMode='single'|'parallel'|'compare'|'team';
type GithubAccount={id:string;login:string;avatarUrl?:string;scopes:string};
type GithubRepo={id:number;fullName:string;name:string;private:boolean;defaultBranch:string;htmlUrl:string;permissions?:{push:boolean;admin:boolean}};
type CloudTask={id:string;projectId:string;projectName:string;kind:string;operation?:string|null;status:string;progress?:number;attempts?:number;heartbeatAt?:string|null;startedAt?:string|null;finishedAt?:string|null;error?:string;createdAt:string;result?:{runtime?:string;exitCode?:number;stdout?:string;stderr?:string;durationMs?:number;artifact?:{id:string;fileName:string;sizeBytes:number;sha256:string};reportArtifact?:{id:string;fileName:string;sizeBytes:number;sha256:string};test?:{passed?:boolean;serverStarted?:boolean;modLoaded?:boolean;clientInstalled?:boolean;clientConnected?:boolean;clientSpawned?:boolean;customItemRegistered?:boolean;mapBlockVerified?:boolean;mapBlockName?:string|null;mapExpectedBlock?:string|null;clientUsername?:string;error?:string|null};[key:string]:unknown}};
type ChatMessage={id?:string;role:'user'|'assistant';content:string;createdAt?:string;taskId?:string|null};
type AIProposal={id:string;projectId:string;taskId?:string;connectionId?:string|null;connectionLabel?:string|null;provider?:string|null;model?:string|null;status:'pending'|'approved'|'rejected'|'stale';summary:string;changes:{path:string;before:string;after:string}[];createdAt:string};
const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';
type UnityPrimitive='Cube'|'Sphere'|'Capsule'|'Cylinder'|'Plane'|'Light'|'Camera';
type UnityVector3={x:number;y:number;z:number};
type UnitySceneObject={id:string;name:string;primitive:UnityPrimitive;position:UnityVector3;rotation:UnityVector3;scale:UnityVector3;color:string};
function parseMinecraftMapLayers(value:string):string[][]{
  const source=value.trim();
  return source?source.split(/\r?\n\s*\r?\n/).map(section=>section.split(/\r?\n/).map(row=>row.trim())):[];
}
function projectUnityPoint(x:number,y:number,z:number,angle:number){
  const radians=angle*Math.PI/180;
  const rx=x*Math.cos(radians)-z*Math.sin(radians);
  const rz=x*Math.sin(radians)+z*Math.cos(radians);
  return {x:320+(rx-rz)*22,y:215+(rx+rz)*11-y*22};
}
function unityPolygon(points:{x:number;y:number}[]){return points.map(point=>point.x.toFixed(1)+','+point.y.toFixed(1)).join(' ');}
type UnityGlyphProps={object:UnitySceneObject;angle:number;selected:boolean;onSelect:()=>void};
function UnityObjectGlyph({object,angle,selected,onSelect}:UnityGlyphProps){
  const {x,y,z}=object.position;
  const hx=object.scale.x/2,hy=object.scale.y/2,hz=object.scale.z/2;
  const top=[
    projectUnityPoint(x-hx,y+hy,z-hz,angle),
    projectUnityPoint(x+hx,y+hy,z-hz,angle),
    projectUnityPoint(x+hx,y+hy,z+hz,angle),
    projectUnityPoint(x-hx,y+hy,z+hz,angle),
  ];
  const bottom=[
    projectUnityPoint(x-hx,y-hy,z-hz,angle),
    projectUnityPoint(x+hx,y-hy,z-hz,angle),
    projectUnityPoint(x+hx,y-hy,z+hz,angle),
    projectUnityPoint(x-hx,y-hy,z+hz,angle),
  ];
  const center=projectUnityPoint(x,y,z,angle);
  const line=selected?'#F8D477':'#A7B7D2';
  if(object.primitive==='Light'){
    return <g onClick={onSelect} role="button" tabIndex={0} aria-label={object.name} className="unity-object-glyph">
      <circle cx={center.x} cy={center.y} r={12} fill={object.color} fillOpacity=".28" stroke={line} strokeWidth={selected?3:1.3}/>
      <path d={Array.from({length:8},(_,i)=>{const a=i*Math.PI/4;const x1=center.x+Math.cos(a)*16;const y1=center.y+Math.sin(a)*16;const x2=center.x+Math.cos(a)*24;const y2=center.y+Math.sin(a)*24;return 'M'+x1+' '+y1+' L'+x2+' '+y2;}).join(' ')} stroke={object.color} strokeWidth="2"/>
      <text x={center.x+18} y={center.y-17} className="unity-object-label">{object.name}</text>
    </g>;
  }
  if(object.primitive==='Camera'){
    const p=[{x:center.x-15,y:center.y-10},{x:center.x+7,y:center.y-10},{x:center.x+7,y:center.y-17},{x:center.x+22,y:center.y},{x:center.x+7,y:center.y+17},{x:center.x+7,y:center.y+10},{x:center.x-15,y:center.y+10}];
    return <g onClick={onSelect} role="button" tabIndex={0} aria-label={object.name} className="unity-object-glyph">
      <polygon points={unityPolygon(p)} fill="#A8B5C8" fillOpacity=".55" stroke={line} strokeWidth={selected?3:1.3}/>
      <text x={center.x+24} y={center.y-17} className="unity-object-label">{object.name}</text>
    </g>;
  }
  if(object.primitive==='Sphere'||object.primitive==='Capsule'){
    return <g onClick={onSelect} role="button" tabIndex={0} aria-label={object.name} className="unity-object-glyph">
      <ellipse cx={center.x} cy={center.y} rx={Math.max(9,object.scale.x*10)} ry={Math.max(10,object.scale.y*10)} fill={object.color} fillOpacity=".9" stroke={line} strokeWidth={selected?3:1.3}/>
      <ellipse cx={center.x-object.scale.x*3} cy={center.y-object.scale.y*3} rx={Math.max(3,object.scale.x*3)} ry={Math.max(4,object.scale.y*4)} fill="#FFFFFF" fillOpacity=".22"/>
      <text x={center.x+18} y={center.y-18} className="unity-object-label">{object.name}</text>
    </g>;
  }
  const left=[top[0],top[3],bottom[3],bottom[0]];
  const right=[top[1],top[2],bottom[2],bottom[1]];
  return <g onClick={onSelect} role="button" tabIndex={0} aria-label={object.name} className="unity-object-glyph">
    <polygon points={unityPolygon(left)} fill={object.color} fillOpacity=".62" stroke={line} strokeWidth={selected?2.6:1}/>
    <polygon points={unityPolygon(right)} fill={object.color} fillOpacity=".82" stroke={line} strokeWidth={selected?2.6:1}/>
    <polygon points={unityPolygon(top)} fill={object.color} fillOpacity=".98" stroke={line} strokeWidth={selected?2.6:1}/>
    <text x={center.x+13} y={center.y-20} className="unity-object-label">{object.name}</text>
  </g>;
}
type Studio = 'Genel Bakış' | 'Projeler' | 'IDE Studio' | 'Error Center' | '3D Studio' | 'Minecraft Studio' | 'Game Studio' | 'GitHub Depoları' | 'Görev Yöneticisi';
const studios = [
  { name: 'IDE Studio' as const, icon: Code2, desc: 'Kodla, çalıştır, hata ayıkla ve önizle.', tag: 'GELİŞTİRME' },
  { name: 'Error Center' as const, icon: Bug, desc: 'Hataları analiz et, AI ile düzelt ve yeniden test et.', tag: 'KALİTE' },
  { name: '3D Studio' as const, icon: Boxes, desc: 'Sahneler, karakterler, modeller ve animasyonlar.', tag: '3D / UNITY' },
  { name: 'Minecraft Studio' as const, icon: Layers3, desc: 'Mod, harita, boss, eşya ve oyun içi test.', tag: 'MINECRAFT' },
  { name: 'Game Studio' as const, icon: Gamepad2, desc: '2D ve 3D oyunlarını üret ve anında dene.', tag: 'OYUN' },
];
function editorLanguage(path:string):string{
  const extension=path.split('.').pop()?.toLowerCase()||'';
  const languages:Record<string,string>={
    js:'javascript',jsx:'javascript',mjs:'javascript',cjs:'javascript',
    ts:'typescript',tsx:'typescript',py:'python',json:'json',jsonc:'json',
    html:'html',htm:'html',css:'css',scss:'scss',less:'less',
    md:'markdown',mdx:'markdown',yml:'yaml',yaml:'yaml',
    sh:'shell',bash:'shell',zsh:'shell',sql:'sql',xml:'xml',svg:'xml',
    java:'java',cs:'csharp',cpp:'cpp',c:'cpp',h:'cpp',go:'go',rs:'rust',
    php:'php',rb:'ruby',toml:'ini',ini:'ini',dockerfile:'dockerfile'
  };
  return languages[extension]||'plaintext';
}

function Dashboard() {
  const [active, setActive] = useState<Studio>('Genel Bakış');
  const [idePreviewOpen,setIdePreviewOpen]=useState(false);
  const [ideBackupsOpen,setIdeBackupsOpen]=useState(false);
  const [ideTerminalOpen,setIdeTerminalOpen]=useState(false);
  const [ideBackups,setIdeBackups]=useState<{id:string;reason:string;label:string;fileCount:number;totalBytes:number;createdAt:string}[]>([]);
  const [backupBusy,setBackupBusy]=useState(false);
  const [unityProjectId,setUnityProjectId]=useState('');
  const [unitySceneSlug,setUnitySceneSlug]=useState('main-scene');
  const [unitySceneName,setUnitySceneName]=useState('Paiy 3D Sahnesi');
  const [unityObjects,setUnityObjects]=useState<UnitySceneObject[]>([
    {id:'ground-1',name:'Ground',primitive:'Cube',position:{x:0,y:-0.55,z:0},rotation:{x:0,y:0,z:0},scale:{x:12,y:1,z:12},color:'#52647A'},
    {id:'hero-1',name:'Hero',primitive:'Capsule',position:{x:0,y:1,z:0},rotation:{x:0,y:0,z:0},scale:{x:1,y:1.8,z:1},color:'#778CFF'},
    {id:'light-1',name:'Key Light',primitive:'Light',position:{x:2,y:6,z:-2},rotation:{x:35,y:30,z:0},scale:{x:1,y:1,z:1},color:'#FFE9AF'},
    {id:'camera-1',name:'Main Camera',primitive:'Camera',position:{x:4,y:3,z:-6},rotation:{x:15,y:145,z:0},scale:{x:1,y:1,z:1},color:'#FFFFFF'},
  ]);
  const [unitySelectedObjectId,setUnitySelectedObjectId]=useState('hero-1');
  const [unityViewAngle,setUnityViewAngle]=useState(38);
  const [unityBusy,setUnityBusy]=useState(false);
  const [unitySceneRoot,setUnitySceneRoot]=useState('');
  const [unitySceneFiles,setUnitySceneFiles]=useState<string[]>([]);
  const [unityValidationTaskId,setUnityValidationTaskId]=useState('');
  const [unityAiTaskId,setUnityAiTaskId]=useState('');
  const [gameProjectId,setGameProjectId]=useState('');
  const [gameBusy,setGameBusy]=useState(false);
  const [gamePlayKey,setGamePlayKey]=useState(0);
  const [gameTemplate,setGameTemplate]=useState<'platformer'|'topdown'>('platformer');
  const [gameInstruction,setGameInstruction]=useState('');
  const [gameConnectionId,setGameConnectionId]=useState('');
  const [gameAiBusy,setGameAiBusy]=useState(false);
  const [gameProposals,setGameProposals]=useState<AIProposal[]>([]);
  const [search, setSearch] = useState('');
  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([{role:'assistant',content:'Merhaba! Projenin hedefini anlat; birlikte görev planı hazırlayalım.'}]);
  const [chatProjectId,setChatProjectId]=useState('');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [notice, setNotice] = useState('');
  const [projects,setProjects] = useState<Project[]>([]);
  const [projectBusy,setProjectBusy] = useState(false);
  const [projectError,setProjectError] = useState('');
  const [githubAccounts,setGithubAccounts]=useState<GithubAccount[]>([]);
  const [githubAccountId,setGithubAccountId]=useState('');
  const [githubRepos,setGithubRepos]=useState<GithubRepo[]>([]);
  const [githubBusy,setGithubBusy]=useState(false);
  const [aiConnections,setAiConnections]=useState<AIConnection[]>([]);
  const [selectedAIConnectionIds,setSelectedAIConnectionIds]=useState<string[]>([]);
  const [aiWorkflowMode,setAiWorkflowMode]=useState<AIWorkflowMode>('single');
  const [aiBusy,setAiBusy]=useState(false);
  const [errorProposals,setErrorProposals]=useState<AIProposal[]>([]);
  const [proposalBusy,setProposalBusy]=useState(false);
  const [cloudTasks,setCloudTasks]=useState<CloudTask[]>([]);
  const [taskLogs,setTaskLogs]=useState<Record<string,{id:string;level:string;message:string;createdAt:string}[]>>({});
  const [taskFilter,setTaskFilter]=useState<'all'|'active'|'failed'|'completed'>('all');
  const [selectedTaskId,setSelectedTaskId]=useState('');
  const [minecraftProjectId,setMinecraftProjectId]=useState('');
  const [minecraftPackName,setMinecraftPackName]=useState('Paiy Macera Paketi');
  const [minecraftNamespace,setMinecraftNamespace]=useState('paiy_adventure');
  const [minecraftDescription,setMinecraftDescription]=useState('Paiy ile oluşturulan Minecraft Java veri paketi');
  const [minecraftTargetVersion,setMinecraftTargetVersion]=useState('26.3');
  const [minecraftDataPackFormat,setMinecraftDataPackFormat]=useState('121.0');
  const [minecraftPackRoot,setMinecraftPackRoot]=useState('');
  const [minecraftFiles,setMinecraftFiles]=useState<string[]>([]);
  const [minecraftBusy,setMinecraftBusy]=useState(false);
  const [minecraftTaskId,setMinecraftTaskId]=useState('');
  const [minecraftMapName,setMinecraftMapName]=useState('Paiy Taş Kale Haritası');
  const [minecraftMapNamespace,setMinecraftMapNamespace]=useState('paiy_castle');
  const [minecraftMapLayers,setMinecraftMapLayers]=useState('SSSSSS\nSSSSSS\nSSSSSS\nSSSSSS\nSSSSSS\n\nGGGGGG\nG....G\nG.WW.G\nG....G\nGGGGGG');
  const [minecraftMapPalette,setMinecraftMapPalette]=useState('{"S":"minecraft:stone","G":"minecraft:grass_block","W":"minecraft:oak_planks"}');
  const [minecraftMapDescription,setMinecraftMapDescription]=useState('Paiy katmanlı harita planı');
  const [minecraftMapRoot,setMinecraftMapRoot]=useState('');
  const [minecraftMapFiles,setMinecraftMapFiles]=useState<string[]>([]);
  const [minecraftMapManifest,setMinecraftMapManifest]=useState<{width:number;depth:number;layerCount:number;functionId:string;probe:{x:number;y:number;z:number;block:string};buildCommands:number;clearCommands:number}|null>(null);
  const [minecraftMapTaskId,setMinecraftMapTaskId]=useState('');
  const [minecraftMapTestTaskId,setMinecraftMapTestTaskId]=useState('');
  const [minecraftMapSelectedLayer,setMinecraftMapSelectedLayer]=useState(0);
  const [minecraftMapSelectedSymbol,setMinecraftMapSelectedSymbol]=useState('S');
  const [minecraftMapSelectedCell,setMinecraftMapSelectedCell]=useState<{x:number;z:number}|null>(null);
  const [minecraftFabricName,setMinecraftFabricName]=useState('Paiy Macera Modu');
  const [minecraftFabricModId,setMinecraftFabricModId]=useState('paiy_adventure');
  const [minecraftFabricDescription,setMinecraftFabricDescription]=useState('Paiy ile oluşturulan Minecraft Java Fabric modu');
  const [minecraftFabricSwordMaterial,setMinecraftFabricSwordMaterial]=useState<'WOOD'|'STONE'|'COPPER'|'IRON'|'GOLD'|'DIAMOND'|'NETHERITE'>('DIAMOND');
  const [minecraftFabricSwordAttackDamage,setMinecraftFabricSwordAttackDamage]=useState(3);
  const [minecraftFabricSwordAttackSpeed,setMinecraftFabricSwordAttackSpeed]=useState(-2.4);
  const [minecraftFabricSwordDurability,setMinecraftFabricSwordDurability]=useState('');
  const [minecraftFabricRoot,setMinecraftFabricRoot]=useState('');
  const [minecraftFabricFiles,setMinecraftFabricFiles]=useState<string[]>([]);
  const [minecraftFabricTaskId,setMinecraftFabricTaskId]=useState('');
  const [minecraftFabricTestTaskId,setMinecraftFabricTestTaskId]=useState('');
  const [minecraftEulaAccepted,setMinecraftEulaAccepted]=useState(false);
  const [minecraftResourcePackName,setMinecraftResourcePackName]=useState('Paiy Macera Kaynak Paketi');
  const [minecraftResourceNamespace,setMinecraftResourceNamespace]=useState('paiy_adventure');
  const [minecraftResourceDescription,setMinecraftResourceDescription]=useState('Paiy Adventure kılıç modeli ve texture kaynak paketi');
  const [minecraftResourcePackRoot,setMinecraftResourcePackRoot]=useState('');
  const [minecraftResourcePackTaskId,setMinecraftResourcePackTaskId]=useState('');
  const [queueBusy,setQueueBusy]=useState(false);
  const [ideProjectId,setIdeProjectId]=useState('');
  const [ideRuntime,setIdeRuntime]=useState<'node'|'python'>('node');
  const [idePath,setIdePath]=useState('main.js');
  const [ideCode,setIdeCode]=useState('console.log("Merhaba Paiy!");\n');
  const [ideFiles,setIdeFiles]=useState<string[]>([]);
  const [ideBusy,setIdeBusy]=useState(false);
  const [ideTaskId,setIdeTaskId]=useState('');
  const [ideOutput,setIdeOutput]=useState('Henüz çalıştırma yapılmadı.');
  const [ideVersions,setIdeVersions]=useState<{revision:number;createdAt:string;createdBy?:string|null}[]>([]);
  const [ideVersionsOpen,setIdeVersionsOpen]=useState(false);
  const [ideHistoryBusy,setIdeHistoryBusy]=useState(false);
  useEffect(()=>{let alive=true;fetch(API+'/api/projects',{credentials:'include'}).then(async r=>{if(!r.ok)throw new Error('Projeler yüklenemedi.');return r.json();}).then(d=>{if(alive)setProjects(d.projects||[]);}).catch(e=>{if(alive)setProjectError(e.message);});return()=>{alive=false;};},[]);
  useEffect(()=>{if(!chatProjectId&&projects.length)setChatProjectId(projects[0].id);},[projects,chatProjectId]);
  useEffect(()=>{
    if(!chatProjectId){setMessages([{role:'assistant',content:'Merhaba! Projenin hedefini anlat; birlikte görev planı hazırlayalım.'}]);return;}
    let alive=true;
    const load=()=>fetch(API+'/api/projects/'+chatProjectId+'/chat',{credentials:'include'}).then(async r=>{if(!r.ok)throw new Error('Sohbet geçmişi alınamadı.');return r.json();}).then(d=>{
      if(alive)setMessages([{role:'assistant',content:'Merhaba! Projenin hedefini anlat; birlikte görev planı hazırlayalım.'},...(d.messages||[]).map((message:ChatMessage)=>({id:message.id,role:message.role,content:message.content,createdAt:message.createdAt,taskId:message.taskId}))]);
    }).catch(()=>{});
    load();const timer=window.setInterval(load,5000);
    return()=>{alive=false;window.clearInterval(timer);};
  },[chatProjectId]);

  useEffect(()=>{let alive=true;const load=()=>fetch(API+'/api/tasks',{credentials:'include'}).then(r=>r.ok?r.json():{tasks:[]}).then(d=>{if(alive)setCloudTasks(d.tasks||[]);}).catch(()=>{});load();const timer=window.setInterval(load,5000);return()=>{alive=false;window.clearInterval(timer);};},[]);
  useEffect(()=>{if(!ideProjectId&&projects.length)setIdeProjectId(projects[0].id);},[projects,ideProjectId]);
  useEffect(()=>{if(!minecraftProjectId&&projects.length)setMinecraftProjectId(projects[0].id);},[projects,minecraftProjectId]);
  useEffect(()=>{
    if(!minecraftProjectId)return;
    const latestTest=cloudTasks.find(task=>task.projectId===minecraftProjectId&&task.kind==='minecraft'&&task.operation==='test_fabric_server');
    setMinecraftFabricTestTaskId(current=>{
      const currentTask=cloudTasks.find(task=>task.id===current&&task.projectId===minecraftProjectId&&task.operation==='test_fabric_server');
      return currentTask?current:(latestTest?.id||'');
    });
  },[cloudTasks,minecraftProjectId]);
  useEffect(()=>{
    if(active!=='Minecraft Studio'||!minecraftProjectId)return;
    let alive=true;
    fetch(API+'/api/projects/'+minecraftProjectId+'/files',{credentials:'include'})
      .then(async r=>{if(!r.ok)throw new Error('Minecraft proje dosyaları alınamadı.');return r.json();})
      .then(d=>{
        if(!alive)return;
        const all=(d.files||[]) as {path:string;content:string}[];
        const roots=all.filter(file=>file.path.startsWith('datapacks/')&&file.path.endsWith('/pack.mcmeta')).map(file=>file.path.slice(0,-'/pack.mcmeta'.length));
        const fabricRoots=all.filter(file=>file.path.startsWith('minecraft/fabric/')&&file.path.endsWith('/src/main/resources/fabric.mod.json')).map(file=>file.path.slice(0,-'/src/main/resources/fabric.mod.json'.length));
        const resourceRoots=all.filter(file=>file.path.startsWith('minecraft/resourcepacks/')&&file.path.endsWith('/pack.mcmeta')).map(file=>file.path.slice(0,-'/pack.mcmeta'.length));
        const selectedResourceRoot=minecraftResourcePackRoot&&resourceRoots.includes(minecraftResourcePackRoot)?minecraftResourcePackRoot:(resourceRoots[0]||'');
        setMinecraftResourcePackRoot(selectedResourceRoot);
        const selectedFabricRoot=minecraftFabricRoot&&fabricRoots.includes(minecraftFabricRoot)?minecraftFabricRoot:(fabricRoots[0]||'');
        setMinecraftFabricRoot(selectedFabricRoot);
        setMinecraftFabricFiles(selectedFabricRoot?all.filter(file=>file.path.startsWith(selectedFabricRoot+'/')).map(file=>file.path):[]);
        const selectedRoot=minecraftPackRoot&&roots.includes(minecraftPackRoot)?minecraftPackRoot:(roots[0]||'');
        setMinecraftPackRoot(selectedRoot);
        setMinecraftFiles(selectedRoot?all.filter(file=>file.path.startsWith(selectedRoot+'/')).map(file=>file.path):[]);
      })
      .catch(e=>{if(alive)setNotice(e instanceof Error?e.message:'Minecraft dosyaları yüklenemedi.');});
    return()=>{alive=false;};
  },[active,minecraftProjectId]);
  useEffect(()=>{if(!ideProjectId)return;let alive=true;fetch(API+'/api/projects/'+ideProjectId+'/files',{credentials:'include'}).then(r=>r.ok?r.json():{files:[]}).then(d=>{if(!alive)return;const files=d.files||[];setIdeFiles(files.map((x:{path:string})=>x.path));const current=files.find((x:{path:string})=>x.path===idePath);if(current)setIdeCode(current.content);else setIdeCode(ideRuntime==='node'?'console.log("Merhaba Paiy!");\n':'print("Merhaba Paiy!")\n');}).catch(()=>{});return()=>{alive=false;};},[ideProjectId,idePath,ideRuntime]);
  useEffect(()=>{if(!ideProjectId||!idePath)return;let alive=true;fetch(API+'/api/projects/'+ideProjectId+'/file-versions?path='+encodeURIComponent(idePath),{credentials:'include'}).then(r=>r.ok?r.json():{versions:[]}).then(d=>{if(alive)setIdeVersions(d.versions||[]);}).catch(()=>{});return()=>{alive=false;};},[ideProjectId,idePath]);
  useEffect(()=>{if(!ideTaskId)return;const task=cloudTasks.find(t=>t.id===ideTaskId);if(!task||!task.result)return;const result=task.result;setIdeOutput('Durum: '+task.status+' | Çıkış kodu: '+String(result.exitCode??'-')+' | Süre: '+String(result.durationMs??'-')+' ms\n'+(result.stdout||'')+(result.stderr?'\n'+result.stderr:''));},[cloudTasks,ideTaskId]);
  useEffect(()=>{let alive=true;fetch(API+'/api/github/accounts',{credentials:'include'}).then(r=>r.ok?r.json():{accounts:[]}).then(d=>{if(alive){const accounts=d.accounts||[];setGithubAccounts(accounts);setGithubAccountId(current=>current||accounts[0]?.id||'');}}).catch(()=>{});return()=>{alive=false;};},[]);
  useEffect(()=>{if(!githubAccountId){setGithubRepos([]);return;}let alive=true;fetch(API+'/api/github/repositories?accountId='+encodeURIComponent(githubAccountId),{credentials:'include'}).then(r=>r.ok?r.json():{repositories:[]}).then(d=>{if(alive)setGithubRepos(d.repositories||[]);}).catch(()=>{});return()=>{alive=false;};},[githubAccountId]);
  useEffect(()=>{if(active!=='Error Center'||!projects.length)return;let alive=true;Promise.all(projects.map(async project=>{const r=await fetch(API+'/api/projects/'+project.id+'/error-proposals',{credentials:'include'});if(!r.ok)return[];const d=await r.json();return (d.proposals||[]).map((p:AIProposal)=>({...p,projectId:project.id}));})).then(groups=>{if(alive)setErrorProposals(groups.flat());}).catch(()=>{});return()=>{alive=false;};},[active,projects]);
  useEffect(()=>{let alive=true;fetch(API+'/api/ai/connections',{credentials:'include'}).then(r=>r.ok?r.json():{connections:[]}).then(d=>{if(alive){const items=d.connections||[];setAiConnections(items);setSelectedAIConnectionIds(current=>current.filter(id=>items.some((item:AIConnection)=>item.id===id)).length?current.filter(id=>items.some((item:AIConnection)=>item.id===id)):items.slice(0,1).map((item:AIConnection)=>item.id));}}).catch(()=>{});return()=>{alive=false;};},[]);
  const addAIConnection=async()=>{const provider=window.prompt('Sağlayıcı: openai, anthropic, google veya openai-compatible','openai');if(!provider||!['openai','anthropic','google','openai-compatible'].includes(provider))return;const label=window.prompt('Bağlantı adı',provider);if(!label)return;const model=window.prompt('Model adı',provider==='openai'?'gpt-4o-mini':provider==='anthropic'?'claude-3-5-sonnet-latest':provider==='google'?'gemini-2.0-flash':'model-name');if(!model)return;const apiKey=window.prompt('API anahtarı (sunucuda şifrelenerek saklanır)');if(!apiKey)return;setAiBusy(true);try{const r=await fetch(API+'/api/ai/connections',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({provider,label,model,apiKey})});const d=await r.json();if(!r.ok)throw new Error(d.error||'Bağlantı eklenemedi.');setAiConnections(c=>[d.connection,...c]);setNotice('AI bağlantısı güvenli şekilde kaydedildi.');}catch(e){setNotice(e instanceof Error?e.message:'AI bağlantısı eklenemedi.');}finally{setAiBusy(false);}};
  const createProject = async()=>{const name=window.prompt('Proje adı');if(!name?.trim())return;setProjectBusy(true);setProjectError('');try{const r=await fetch(API+'/api/projects',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:name.trim()})});const d=await r.json();if(!r.ok)throw new Error(d.error==='VALIDATION_ERROR'?'Proje bilgilerini kontrol et.':'Proje oluşturulamadı.');setProjects(p=>[d.project,...p]);setNotice('Proje başarıyla oluşturuldu.');}catch(e){setProjectError(e instanceof Error?e.message:'Sunucuya ulaşılamadı.');}finally{setProjectBusy(false);}};
  const deleteProject=async(project:Project)=>{
    if(!window.confirm('"'+project.name+'" projesi ve bu projeye ait görev/dosya kayıtları silinsin mi? Bu işlem geri alınamaz.'))return;
    setProjectBusy(true);
    try{
      const r=await fetch(API+'/api/projects/'+project.id,{method:'DELETE',credentials:'include'});
      if(!r.ok){const d=await r.json().catch(()=>({}));throw new Error(d.message||d.error||'Proje silinemedi.');}
      const remaining=projects.filter(item=>item.id!==project.id);
      setProjects(remaining);
      setCloudTasks(tasks=>tasks.filter(task=>task.projectId!==project.id));
      setErrorProposals(items=>items.filter(proposal=>proposal.projectId!==project.id));
      setIdeProjectId(current=>current===project.id?(remaining[0]?.id||''):current);
      setChatProjectId(current=>current===project.id?(remaining[0]?.id||''):current);
      setNotice('Proje ve ona bağlı dosya/görev kayıtları silindi.');
    }catch(e){setNotice(e instanceof Error?e.message:'Proje silinemedi.');}
    finally{setProjectBusy(false);}
  };
  const filtered = useMemo(() => studios.filter(s => s.name.toLowerCase().includes(search.toLowerCase())), [search]);
  const visibleCloudTasks = useMemo(() => cloudTasks.filter(task => {
    if (taskFilter === 'active') return ['queued','running','paused','interrupted','recovering'].includes(task.status);
    if (taskFilter === 'failed') return ['failed','queue_error','blocked'].includes(task.status);
    if (taskFilter === 'completed') return task.status === 'completed';
    return true;
  }), [cloudTasks, taskFilter]);
  const selectedCloudTask = cloudTasks.find(task => task.id === selectedTaskId);
  const activeTaskCount = cloudTasks.filter(task => ['queued','running','paused','interrupted','recovering'].includes(task.status)).length;
  const failedTaskCount = cloudTasks.filter(task => ['failed','queue_error','blocked'].includes(task.status)).length;
  const completedTaskCount = cloudTasks.filter(task => task.status === 'completed').length;
  useEffect(() => {
    if (active !== 'Görev Yöneticisi' || !cloudTasks.length) return;
    if (!selectedTaskId || !cloudTasks.some(task => task.id === selectedTaskId)) setSelectedTaskId(cloudTasks[0].id);
  }, [active, cloudTasks, selectedTaskId]);
  const queueAI = async () => {
    if(!prompt.trim()||queueBusy)return;
    if(!selectedAIConnectionIds.length){setNotice('Bulut görevi için en az bir AI bağlantısı seç.');return;}
    if(aiWorkflowMode==='single'&&selectedAIConnectionIds.length!==1){setNotice('Tekli modda yalnızca bir AI seç.');return;}
    if((aiWorkflowMode==='compare'||aiWorkflowMode==='team')&&selectedAIConnectionIds.length<2){setNotice('Karşılaştırma ve ekip modları en az iki AI bağlantısı ister.');return;}
    if(!projects.length){setNotice('Arka plan görevi için önce bir proje oluşturmalısın.');return;}
    const project=projects.find(item=>item.id===chatProjectId)||projects[0];
    const text=prompt.trim();setQueueBusy(true);
    try{const r=await fetch(API+'/api/tasks',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({projectId:project.id,kind:'ai',payload:{connectionIds:selectedAIConnectionIds,mode:aiWorkflowMode,messages:[{role:'user',content:text}]}})});const d=await r.json();if(!r.ok)throw new Error(d.message||d.error||'Görev kuyruğa alınamadı.');setChatProjectId(project.id);setSelectedTaskId(d.task.id);setMessages(current=>[...current,{role:'user',content:text}]);setCloudTasks(t=>[{id:d.task.id,projectId:project.id,projectName:project.name,kind:'ai',status:'queued',createdAt:new Date().toISOString()},...t]);setPrompt('');setNotice('AI '+aiWorkflowMode+' görevi bulut kuyruğuna alındı. Seçilen ajan sayısı: '+selectedAIConnectionIds.length+'.');}catch(e){setNotice(e instanceof Error?e.message:'Görev kuyruğa alınamadı.');}finally{setQueueBusy(false);}
  };
  const toggleAISelection=(id:string)=>setSelectedAIConnectionIds(current=>current.includes(id)?current.filter(value=>value!==id):[...current,id].slice(-5));
  const connectGithub=()=>{window.location.assign(API+'/api/github/connect');};
  const disconnectGithub=async(id:string)=>{
    if(!window.confirm('Bu GitHub hesabının depo erişimi kaldırılsın mı?'))return;
    try{const r=await fetch(API+'/api/github/accounts/'+id,{method:'DELETE',credentials:'include'});const d=await r.json();if(!r.ok)throw new Error(d.error||'GitHub hesabı kaldırılamadı.');setGithubAccounts(items=>items.filter(x=>x.id!==id));if(githubAccountId===id){setGithubAccountId(githubAccounts.find(x=>x.id!==id)?.id||'');}setNotice(d.remoteRevoked?'GitHub hesabı yerel bağlantıdan kaldırıldı ve OAuth izni iptal edildi.':'Yerel bağlantı kaldırıldı. GitHub tarafındaki izin otomatik iptal edilemedi; GitHub Settings → Applications bölümünden erişimi kaldır.');}
    catch(e){setNotice(e instanceof Error?e.message:'GitHub hesabı kaldırılamadı.');}
  };
  const importGithubRepo=async(repo:GithubRepo)=>{
    if(!githubAccountId||githubBusy)return;
    const projectName=window.prompt('Paiy proje adı',repo.name);
    if(!projectName?.trim())return;
    setGithubBusy(true);
    try{
      const r=await fetch(API+'/api/github/repositories/import',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({accountId:githubAccountId,repository:repo.fullName,projectName:projectName.trim()})});
      const d=await r.json();if(!r.ok)throw new Error(d.message||d.error||'Depo içe aktarılamadı.');
      const pr=await fetch(API+'/api/projects',{credentials:'include'});
      if(pr.ok){const list=await pr.json();setProjects(list.projects||[]);}
      setIdeProjectId(d.project.id);setActive('IDE Studio');setNotice(repo.fullName+' projesi '+d.importedFiles+' metin dosyasıyla içe aktarıldı. Atlanan dosya: '+d.skippedFiles+'.');
    }catch(e){setNotice(e instanceof Error?e.message:'GitHub deposu içe aktarılamadı.');}
    finally{setGithubBusy(false);}
  };
  const pushGithubProject=async(project:Project)=>{
    if(!project.githubAccountId)return;
    const message=window.prompt('Git commit mesajı','Update from DEV PLATFORM');
    if(!message?.trim())return;
    setGithubBusy(true);
    try{
      const r=await fetch(API+'/api/github/projects/'+project.id+'/push',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:message.trim()})});
      const d=await r.json();if(!r.ok)throw new Error(d.message||d.error||'GitHub push başarısız.');
      setProjects(items=>items.map(item=>item.id===project.id?{...item,githubCommitSha:d.commitSha}:item));
      setNotice('GitHub push başarılı: '+d.repository+' · '+d.commitSha.slice(0,8));
    }catch(e){setNotice(e instanceof Error?e.message:'GitHub push başarısız.');}
    finally{setGithubBusy(false);}
  };
  const createGameFromTemplate=async()=>{if(!gameProjectId){setNotice('Önce bir proje seç.');return;}setGameBusy(true);const template=gameTemplate==='topdown'?TOPDOWN_ADVENTURE_2D:PLATFORMER_2D;const templateName=gameTemplate==='topdown'?'Yukarıdan görünümlü macera':'2D platform';try{for(const [path,content] of Object.entries(template)){const r=await fetch(API+'/api/projects/'+gameProjectId+'/files',{method:'PUT',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({path,content})});if(!r.ok){const d=await r.json().catch(()=>({}));throw new Error(d.error||'Şablon dosyası kaydedilemedi: '+path);}}setGamePlayKey(k=>k+1);setNotice(templateName+' şablonu proje dosyalarına kaydedildi.');}catch(e){setNotice(e instanceof Error?e.message:'Şablon oluşturulamadı.');}finally{setGameBusy(false);}};
  const loadGameProposals=async(projectId:string)=>{try{const r=await fetch(API+'/api/projects/'+projectId+'/error-proposals',{credentials:'include'});const d=await r.json();if(r.ok)setGameProposals((d.proposals||[]).filter((x:AIProposal)=>x.summary.startsWith('[Oyun]')).map((x:AIProposal)=>({...x,projectId})));}catch{/* sessiz */}};
  const requestGameEdit=async()=>{if(!gameProjectId||!gameInstruction.trim()||!gameConnectionId||gameAiBusy)return;setGameAiBusy(true);try{const r=await fetch(API+'/api/projects/'+gameProjectId+'/game-edit',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({instruction:gameInstruction.trim(),connectionId:gameConnectionId})});const d=await r.json();if(!r.ok)throw new Error(d.message||d.error||'AI önerisi oluşturulamadı.');setGameProposals(items=>[d.proposal,...items]);setGameInstruction('');setNotice('AI değişiklik önerisi hazır. İncele ve onayla.');}catch(e){setNotice(e instanceof Error?e.message:'AI önerisi oluşturulamadı.');}finally{setGameAiBusy(false);}};
  const decideGameProposal=async(proposal:AIProposal,decision:'approve'|'reject')=>{if(gameAiBusy)return;if(decision==='approve'&&!window.confirm('Bu AI değişikliği '+proposal.changes.length+' dosyaya uygulansın mı? Önceki içerik revizyon olarak korunur.'))return;setGameAiBusy(true);try{const r=await fetch(API+'/api/projects/'+proposal.projectId+'/error-proposals/'+proposal.id+'/'+decision,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:'{}'});const d=await r.json();if(!r.ok){if(d.error==='PROPOSAL_STALE')setGameProposals(items=>items.map(i=>i.id===proposal.id?{...i,status:'stale'}:i));throw new Error(d.message||d.error||'Karar uygulanamadı.');}setGameProposals(items=>items.map(i=>i.id===proposal.id?{...i,status:decision==='approve'?'approved':'rejected'}:i));if(decision==='approve'){setGamePlayKey(k=>k+1);setNotice('Değişiklik uygulandı; oyun yeniden yüklendi.');}}catch(e){setNotice(e instanceof Error?e.message:'Karar uygulanamadı.');}finally{setGameAiBusy(false);}};
  useEffect(()=>{if(active==='Game Studio'&&gameProjectId)loadGameProposals(gameProjectId);},[active,gameProjectId]);
  const taskControl=async(task:CloudTask,action:'pause'|'resume'|'cancel')=>{
    if(action==='cancel'&&!window.confirm('Bu görev iptal edilsin mi? İptal edilen görev yeniden başlatılamaz.'))return;
    try{
      const r=await fetch(API+'/api/tasks/'+task.id+'/'+action,{method:'POST',credentials:'include'});
      const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.message||d.error||'İşlem uygulanamadı.');
      const status=action==='pause'?'paused':action==='resume'?'queued':'cancelled';
      setCloudTasks(items=>items.map(item=>item.id===task.id?{...item,status}:item));
      loadTaskLogs(task.id);
      setNotice(action==='pause'?'Görev duraklatıldı.':action==='resume'?'Görev devam ettirildi.':'Görev iptal edildi.');
    }catch(e){setNotice(e instanceof Error?e.message:'İşlem uygulanamadı.');}
  };
  const loadBackups=async(projectId:string)=>{if(!projectId)return;try{const r=await fetch(API+'/api/projects/'+projectId+'/backups',{credentials:'include'});const d=await r.json();if(r.ok)setIdeBackups(d.backups||[]);}catch{/* sessiz */}};
  const createBackup=async()=>{if(!ideProjectId||backupBusy)return;const label=window.prompt('Yedek adı (isteğe bağlı)','')??null;if(label===null)return;setBackupBusy(true);try{const r=await fetch(API+'/api/projects/'+ideProjectId+'/backups',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({label})});const d=await r.json();if(!r.ok)throw new Error(d.message||d.error||'Yedek alınamadı.');setNotice('Yedek alındı ('+d.backup.fileCount+' dosya).');await loadBackups(ideProjectId);}catch(e){setNotice(e instanceof Error?e.message:'Yedek alınamadı.');}finally{setBackupBusy(false);}};
  const restoreBackup=async(id:string)=>{if(!ideProjectId||backupBusy)return;if(!window.confirm('Proje dosyaları bu yedekteki hâline döndürülsün mü? Önce otomatik bir yedek alınır; yedekte olmayan dosyalar silinmez.'))return;setBackupBusy(true);try{const r=await fetch(API+'/api/projects/'+ideProjectId+'/backups/'+id+'/restore',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:'{}'});const d=await r.json();if(!r.ok)throw new Error(d.message||d.error||'Geri yüklenemedi.');const files=await fetch(API+'/api/projects/'+ideProjectId+'/files',{credentials:'include'}).then(x=>x.ok?x.json():{files:[]});const list=(files.files||[]) as {path:string;content:string}[];setIdeFiles(list.map(f=>f.path));const cur=list.find(f=>f.path===idePath);if(cur)setIdeCode(cur.content);setNotice(d.restored.length+' dosya geri yüklendi.');await loadBackups(ideProjectId);}catch(e){setNotice(e instanceof Error?e.message:'Geri yüklenemedi.');}finally{setBackupBusy(false);}};
  const saveIdeFile=async()=>{
    if(!ideProjectId){setNotice('Önce bir proje oluşturmalısın.');return false;}
    if(!idePath.trim()){setNotice('Dosya yolunu yazmalısın.');return false;}
    const r=await fetch(API+'/api/projects/'+ideProjectId+'/files',{method:'PUT',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:idePath,content:ideCode})});
    const d=await r.json();if(!r.ok)throw new Error(d.error||'Dosya kaydedilemedi.');
    setIdeFiles(files=>files.includes(idePath)?files:[...files,idePath].sort());await refreshIdeVersions();setNotice('Dosya proje alanına kaydedildi.');return true;
  };
  const refreshIdeVersions=async()=>{
    if(!ideProjectId||!idePath)return;
    setIdeHistoryBusy(true);
    try{const r=await fetch(API+'/api/projects/'+ideProjectId+'/file-versions?path='+encodeURIComponent(idePath),{credentials:'include'});const d=await r.json();if(!r.ok)throw new Error(d.error||'Dosya geçmişi alınamadı.');setIdeVersions(d.versions||[]);}
    catch(e){setNotice(e instanceof Error?e.message:'Dosya geçmişi alınamadı.');}
    finally{setIdeHistoryBusy(false);}
  };
  const restoreIdeVersion=async(revision:number)=>{
    if(!ideProjectId||!window.confirm('Dosya '+revision+'. revizyona geri yüklensin mi? Mevcut içerik yeni bir revizyon olarak korunacak.'))return;
    setIdeHistoryBusy(true);
    try{
      const r=await fetch(API+'/api/projects/'+ideProjectId+'/files/restore',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:idePath,revision})});
      const d=await r.json();if(!r.ok)throw new Error(d.error||'Dosya geri yüklenemedi.');
      setIdeCode(d.file.content);setIdeOutput('Dosya '+revision+'. revizyondan geri yüklendi. Yeni revizyon: '+d.file.revision);
      setNotice('Dosya geçmişten geri yüklendi; önceki sürümler korundu.');
      await refreshIdeVersions();
    }catch(e){setNotice(e instanceof Error?e.message:'Geri yükleme başarısız.');}
    finally{setIdeHistoryBusy(false);}
  };
  const runIdeCode=async()=>{
    if(ideBusy)return;
    if(!ideProjectId){setNotice('IDE çalıştırması için önce bir proje oluşturmalısın.');return;}
    setIdeBusy(true);setIdeOutput('Kod güvenli çalışma konteynerine gönderiliyor…');
    try{
      const saved=await fetch(API+'/api/projects/'+ideProjectId+'/files',{method:'PUT',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:idePath,content:ideCode})});
      const sd=await saved.json();if(!saved.ok)throw new Error(sd.error||'Kaynak dosya kaydedilemedi.');
      const r=await fetch(API+'/api/tasks',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({projectId:ideProjectId,kind:'build',payload:{runtime:ideRuntime,entrypoint:idePath}})});
      const d=await r.json();if(!r.ok)throw new Error(d.message||d.error||'Çalıştırma görevi oluşturulamadı.');
      const project=projects.find(p=>p.id===ideProjectId);
      setIdeTaskId(d.task.id);setSelectedTaskId(d.task.id);setIdeFiles(files=>files.includes(idePath)?files:[...files,idePath].sort());await refreshIdeVersions();
      setCloudTasks(tasks=>[{id:d.task.id,projectId:ideProjectId,projectName:project?.name||'Proje',kind:'build',status:'queued',createdAt:new Date().toISOString()},...tasks]);
      setIdeOutput('Görev sunucu kuyruğuna alındı. Worker sonucu bekleniyor…');
    }catch(e){const message=e instanceof Error?e.message:'Çalıştırma başarısız.';setIdeOutput('Hata: '+message);setNotice(message);}finally{setIdeBusy(false);}
  };
  const analyzeTaskError=async(task:CloudTask)=>{
    if(aiBusy)return;
    if(!aiConnections.length){setNotice('Hata analizi için önce bir AI bağlantısı ekle.');return;}
    setAiBusy(true);setNotice('Hata kaydı bağlı AI hesaplarına gönderildi; analizler bekleniyor…');
    const output=task.result?.stdout||'';
    const detail=[`Proje: ${task.projectName}`,`Görev: ${task.kind}`,`Durum: ${task.status}`,`Hata: ${task.error||'Program sıfır dışı çıkış koduyla kapandı.'}`,`Çıkış kodu: ${task.result?.exitCode??'bilinmiyor'}`,`Çıktı/log: ${output}`].join('\n').slice(0,24000);
    const results=await Promise.allSettled(aiConnections.map(async connection=>{
      const r=await fetch(API+'/api/ai/chat',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({connectionId:connection.id,projectId:task.projectId,messages:[{role:'system',content:'Sen deneyimli bir yazılım hata analiz uzmanısın. Sağlanan log ve hata bilgilerini incele. Kök neden, kanıt, çözüm önerisi ve doğrulama adımlarını sırala. Dosyaları değiştirdiğini iddia etme; yalnızca öneri sun.'},{role:'user',content:detail}]})});
      const d=await r.json();if(!r.ok)throw new Error(d.message||d.error||'AI analizi başarısız.');return {label:connection.label,provider:connection.provider,content:d.message.content as string};
    }));
    const reports=results.map((result,index)=>result.status==='fulfilled'?`### ${result.value.label} (${result.value.provider})\n${result.value.content}`:`### ${aiConnections[index].label}\nAnaliz alınamadı: ${result.reason instanceof Error?result.reason.message:'Bilinmeyen hata'}`);
    const analysisText=`Error Center: ${task.projectName} / ${task.kind} hata analizi\n\n`+reports.join('\n\n');
    setMessages(current=>[...current,{role:'assistant',content:analysisText}]);
    fetch(API+'/api/projects/'+task.projectId+'/chat/messages',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({role:'assistant',content:analysisText})}).catch(()=>undefined);
    setNotice('Hata incelemesi tamamlandı. AI raporları sağdaki sohbet paneline eklendi; kaynak dosyalara otomatik müdahale edilmedi.');
    setAiBusy(false);
  };
  const retryCloudTask=async(task:CloudTask)=>{
    try{
      const r=await fetch(API+'/api/tasks/'+task.id+'/retry',{method:'POST',credentials:'include'});
      const d=await r.json();if(!r.ok)throw new Error(d.message||d.error||'Görev yeniden başlatılamadı.');
      setSelectedTaskId(task.id);setCloudTasks(items=>items.map(item=>item.id===task.id?{...item,status:'queued',error:undefined,finishedAt:null}:item));
      setNotice('Görev yeniden kuyruğa alındı. AI görevlerinde kaydedilmiş checkpoint adımları kullanılacak.');
    }catch(e){setNotice(e instanceof Error?e.message:'Görev yeniden başlatılamadı.');}
  };
  const minecraftVoxelPalette=useMemo(()=>{try{const parsed=JSON.parse(minecraftMapPalette);return parsed&&typeof parsed==='object'&&!Array.isArray(parsed)?parsed as Record<string,string>:{};}catch{return {}; }},[minecraftMapPalette]);
  const minecraftVoxelLayers=useMemo(()=>parseMinecraftMapLayers(minecraftMapLayers),[minecraftMapLayers]);
  const minecraftVoxelSymbols=Object.keys(minecraftVoxelPalette).filter(key=>/^[A-Z0-9]$/.test(key)&&/^minecraft:[a-z0-9_]{1,64}$/.test(minecraftVoxelPalette[key]));
  const minecraftVoxelSelectedSymbol=minecraftVoxelSymbols.includes(minecraftMapSelectedSymbol)?minecraftMapSelectedSymbol:(minecraftVoxelSymbols[0]||'');
  const minecraftVoxelLayerCount=minecraftVoxelLayers.length;
  const minecraftVoxelSafeLayer=Math.max(0,Math.min(minecraftMapSelectedLayer,Math.max(0,minecraftVoxelLayerCount-1)));
  const editMinecraftMapCell=(symbol:string)=>{
    if(!minecraftMapSelectedCell){setNotice('Önce izometrik önizlemede düzenlenecek hücreyi seç.');return;}
    if(symbol!=='.'&&!minecraftVoxelPalette[symbol]){setNotice('Seçilen blok sembolü palet içinde bulunamadı.');return;}
    const layers=parseMinecraftMapLayers(minecraftMapLayers);
    const layer=layers[minecraftVoxelSafeLayer];
    const {x,z}=minecraftMapSelectedCell;
    if(!layer||z<0||z>=layer.length||x<0||x>=layer[z].length){setNotice('Seçilen koordinat mevcut harita boyutlarının dışında.');return;}
    const rows=layer.map(row=>row.split(''));
    rows[z][x]=symbol;
    layers[minecraftVoxelSafeLayer]=rows.map(row=>row.join(''));
    setMinecraftMapLayers(layers.map(rows=>rows.join('\n')).join('\n\n'));
    setMinecraftMapRoot('');setMinecraftMapFiles([]);setMinecraftMapManifest(null);setMinecraftMapTaskId('');setMinecraftMapTestTaskId('');
    setNotice(symbol==='.'?'Plan hücresi boşaltıldı. Mevcut dünyadaki bloklar değiştirilmez.':'Harita hücresi '+symbol+' bloğuyla güncellendi. Yeniden datapack üretip doğrula.');
  };
  const selectedUnityObject=unityObjects.find(object=>object.id===unitySelectedObjectId)||null;
  const updateUnityObject=(id:string,patch:Partial<UnitySceneObject>)=>{
    setUnityObjects(items=>items.map(item=>item.id===id?{...item,...patch}:item));
    setUnitySceneRoot('');setUnitySceneFiles([]);setUnityValidationTaskId('');
  };
  const updateUnityVector=(id:string,key:'position'|'rotation'|'scale',axis:'x'|'y'|'z',value:number)=>{
    setUnityObjects(items=>items.map(item=>item.id===id?{...item,[key]:{...item[key],[axis]:value}}:item));
  };
  const addUnityObject=(primitive:UnityPrimitive)=>{
    const id='obj-'+Date.now().toString(36)+'-'+String(unityObjects.length+1);
    const name=primitive+' '+(unityObjects.filter(item=>item.primitive===primitive).length+1);
    const defaults:Record<UnityPrimitive,{scale:UnityVector3;color:string}> = {
      Cube:{scale:{x:1,y:1,z:1},color:'#6E86A7'},
      Sphere:{scale:{x:1,y:1,z:1},color:'#6F8FFF'},
      Capsule:{scale:{x:1,y:2,z:1},color:'#7B9BD5'},
      Cylinder:{scale:{x:1,y:1,z:1},color:'#6B9A8C'},
      Plane:{scale:{x:5,y:0.1,z:5},color:'#657C72'},
      Light:{scale:{x:1,y:1,z:1},color:'#FFE3A4'},
      Camera:{scale:{x:1,y:1,z:1},color:'#D1D8E3'},
    };
    const next:UnitySceneObject={id,name,primitive,position:{x:0,y:primitive==='Light'?4:0,z:0},rotation:{x:0,y:0,z:0},...defaults[primitive]};
    setUnityObjects(items=>[...items,next]);setUnitySelectedObjectId(id);
    setUnitySceneRoot('');setUnitySceneFiles([]);setUnityValidationTaskId('');
  };
  const saveUnitySceneProject=async()=>{
    if(unityBusy)return;
    if(!unityProjectId){setNotice('Unity sahnesi kaydetmek için önce bir proje seç.');return;}
    setUnityBusy(true);
    try{
      const r=await fetch(API+'/api/projects/'+unityProjectId+'/unity/scene',{
        method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({slug:unitySceneSlug,sceneName:unitySceneName,objects:unityObjects}),
      });
      const d=await r.json();if(!r.ok)throw new Error(d.message||d.error||'Unity sahnesi kaydedilemedi.');
      setUnitySceneRoot(d.root);setUnitySceneFiles(d.files||[]);setUnityValidationTaskId('');
      setNotice(d.sceneName+' sahnesi proje dosya sürümlerine kaydedildi. '+d.objectCount+' GameObject hazır; Unity Editor importer dosyası üretildi.');
    }catch(e){setNotice(e instanceof Error?e.message:'Unity sahnesi kaydedilemedi.');}
    finally{setUnityBusy(false);}
  };
  const validateUnitySceneProject=async()=>{
    if(unityBusy)return;
    if(!unityProjectId||!unitySceneRoot){setNotice('Önce Unity sahnesini proje alanına kaydet.');return;}
    setUnityBusy(true);
    try{
      const r=await fetch(API+'/api/tasks',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        projectId:unityProjectId,kind:'unity',payload:{operation:'validate_scene',root:unitySceneRoot}
      })});
      const d=await r.json();if(!r.ok)throw new Error(d.message||d.error||'Unity sahne doğrulaması başlatılamadı.');
      const project=projects.find(item=>item.id===unityProjectId);
      setUnityValidationTaskId(d.task.id);setSelectedTaskId(d.task.id);
      setCloudTasks(tasks=>[{id:d.task.id,projectId:unityProjectId,projectName:project?.name||'Proje',kind:'unity',operation:'validate_scene',status:'queued',createdAt:new Date().toISOString()},...tasks]);
      setNotice('Unity sahne manifesti, GameObject türleri ve importer dosyaları kalıcı worker kuyruğuna alındı.');
    }catch(e){setNotice(e instanceof Error?e.message:'Unity doğrulaması başlatılamadı.');}
    finally{setUnityBusy(false);}
  };
  const downloadUnityProject=async()=>{
    if(!unityProjectId||!unitySceneRoot){setNotice('Önce dışa aktarılacak Unity sahnesini kaydet.');return;}
    setUnityBusy(true);
    try{
      const r=await fetch(API+'/api/projects/'+unityProjectId+'/unity/export?root='+encodeURIComponent(unitySceneRoot),{credentials:'include'});
      if(!r.ok){const d=await r.json().catch(()=>({}));throw new Error(d.message||d.error||'Unity proje arşivi hazırlanamadı. Önce doğrulamayı çalıştır.');}
      const blob=await r.blob();const url=URL.createObjectURL(blob);const link=document.createElement('a');
      link.href=url;link.download=unitySceneRoot.split('/').pop()+'.tar';document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);
      setNotice('Unity proje TAR arşivi hazır. Unity Hub ile çıkardığın klasörü açabilirsin.');
    }catch(e){setNotice(e instanceof Error?e.message:'Unity projesi dışa aktarılamadı.');}
    finally{setUnityBusy(false);}
  };
  const openUnityProjectFile=async(path:string)=>{
    if(!unityProjectId)return;
    try{
      const r=await fetch(API+'/api/projects/'+unityProjectId+'/files',{credentials:'include'});
      const d=await r.json();if(!r.ok)throw new Error(d.error||'Proje dosyaları alınamadı.');
      const file=(d.files||[]).find((item:{path:string})=>item.path===path);
      if(!file)throw new Error('Dosya bulunamadı: '+path);
      setIdeProjectId(unityProjectId);setIdeFiles((d.files||[]).map((item:{path:string})=>item.path));setIdePath(path);setIdeCode(file.content);setActive('IDE Studio');
    }catch(e){setNotice(e instanceof Error?e.message:'Unity dosyası açılamadı.');}
  };
  const createMinecraftDatapack=async()=>{
    if(minecraftBusy)return;
    if(!minecraftProjectId){setNotice('Önce Minecraft için bir proje seç.');return;}
    setMinecraftBusy(true);
    try{
      const r=await fetch(API+'/api/projects/'+minecraftProjectId+'/minecraft/datapack',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        name:minecraftPackName,namespace:minecraftNamespace,description:minecraftDescription,
        targetVersion:minecraftTargetVersion,dataPackFormat:minecraftDataPackFormat
      })});
      const d=await r.json();
      if(!r.ok)throw new Error(d.message||d.error||'Datapack oluşturulamadı.');
      setMinecraftPackRoot(d.packRoot);
      setMinecraftFiles(d.files||[]);
      setNotice('Datapack iskeleti proje dosyalarına kaydedildi. '+(d.files||[]).length+' dosya oluşturuldu.');
    }catch(e){setNotice(e instanceof Error?e.message:'Datapack oluşturulamadı.');}
    finally{setMinecraftBusy(false);}
  };
  const validateMinecraftDatapack=async()=>{
    if(minecraftBusy)return;
    if(!minecraftProjectId||!minecraftPackRoot){setNotice('Önce bir datapack oluştur veya mevcut datapack klasörünü seç.');return;}
    setMinecraftBusy(true);
    try{
      const r=await fetch(API+'/api/tasks',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        projectId:minecraftProjectId,kind:'minecraft',payload:{operation:'validate_datapack',packRoot:minecraftPackRoot}
      })});
      const d=await r.json();
      if(!r.ok)throw new Error(d.message||d.error||'Minecraft doğrulama görevi başlatılamadı.');
      const project=projects.find(item=>item.id===minecraftProjectId);
      setMinecraftTaskId(d.task.id);
      setSelectedTaskId(d.task.id);
      setCloudTasks(tasks=>[{id:d.task.id,projectId:minecraftProjectId,projectName:project?.name||'Proje',kind:'minecraft',operation:'test_fabric_server',status:'queued',createdAt:new Date().toISOString()},...tasks]);
      setNotice('Minecraft datapack doğrulaması bulut kuyruğuna alındı. Görev bilgisayarın kapansa da worker üzerinde yürütülür.');
    }catch(e){setNotice(e instanceof Error?e.message:'Minecraft doğrulaması başlatılamadı.');}
    finally{setMinecraftBusy(false);}
  };
  const downloadMinecraftDatapack=async()=>{
    if(!minecraftProjectId||!minecraftPackRoot){setNotice('Önce indirilecek bir datapack oluştur.');return;}
    setMinecraftBusy(true);
    try{
      const url=API+'/api/projects/'+minecraftProjectId+'/minecraft/datapack/export?packRoot='+encodeURIComponent(minecraftPackRoot);
      const r=await fetch(url,{credentials:'include'});
      if(!r.ok){const d=await r.json().catch(()=>({}));throw new Error(d.message||d.error||'ZIP hazırlanamadı. Önce doğrulamayı çalıştır.');}
      const blob=await r.blob();
      const objectUrl=URL.createObjectURL(blob);
      const anchor=document.createElement('a');
      anchor.href=objectUrl;anchor.download=minecraftPackRoot.split('/').pop()+'.zip';
      document.body.appendChild(anchor);anchor.click();anchor.remove();URL.revokeObjectURL(objectUrl);
      setNotice('Minecraft datapack ZIP dosyası hazırlandı.');
    }catch(e){setNotice(e instanceof Error?e.message:'ZIP indirilemedi.');}
    finally{setMinecraftBusy(false);}
  };
  const createMinecraftMapProject=async()=>{
    if(minecraftBusy)return;
    if(!minecraftProjectId){setNotice('Önce Minecraft için bir proje seç.');return;}
    let palette:Record<string,string>;
    try{
      const parsed=JSON.parse(minecraftMapPalette);
      if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error('Palet JSON nesnesi olmalı.');
      palette=parsed as Record<string,string>;
    }catch(e){setNotice(e instanceof Error?'Blok paleti JSON hatası: '+e.message:'Blok paleti geçersiz.');return;}
    setMinecraftBusy(true);
    try{
      const r=await fetch(API+'/api/projects/'+minecraftProjectId+'/minecraft/map',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        name:minecraftMapName,namespace:minecraftMapNamespace,description:minecraftMapDescription,
        targetVersion:minecraftTargetVersion,dataPackFormat:minecraftDataPackFormat,
        layers:minecraftMapLayers,palette,
      })});
      const d=await r.json();
      if(!r.ok)throw new Error(d.message||d.error||'Minecraft haritası oluşturulamadı.');
      setMinecraftMapRoot(d.packRoot);setMinecraftMapFiles(d.files||[]);setMinecraftMapManifest(d.manifest||null);
      setNotice('Katmanlı harita planı kaydedildi. '+d.manifest.width+'×'+d.manifest.depth+'×'+d.manifest.layerCount+' hücre; '+d.buildCommands+' yerleştirme komutu üretildi.');
    }catch(e){setNotice(e instanceof Error?e.message:'Minecraft haritası oluşturulamadı.');}
    finally{setMinecraftBusy(false);}
  };
  const validateMinecraftMapProject=async()=>{
    if(minecraftBusy)return;
    if(!minecraftProjectId||!minecraftMapRoot){setNotice('Önce bir katmanlı harita planı oluştur.');return;}
    setMinecraftBusy(true);
    try{
      const r=await fetch(API+'/api/tasks',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        projectId:minecraftProjectId,kind:'minecraft',payload:{operation:'validate_map',packRoot:minecraftMapRoot}
      })});
      const d=await r.json();if(!r.ok)throw new Error(d.message||d.error||'Harita doğrulaması başlatılamadı.');
      const project=projects.find(item=>item.id===minecraftProjectId);
      setMinecraftMapTaskId(d.task.id);setSelectedTaskId(d.task.id);
      setCloudTasks(tasks=>[{id:d.task.id,projectId:minecraftProjectId,projectName:project?.name||'Proje',kind:'minecraft',operation:'validate_map',status:'queued',createdAt:new Date().toISOString()},...tasks]);
      setNotice('Harita planı güvenli komutlar ve katman sınırları açısından worker kuyruğuna alındı.');
    }catch(e){setNotice(e instanceof Error?e.message:'Harita doğrulaması başlatılamadı.');}
    finally{setMinecraftBusy(false);}
  };
  const testMinecraftMapInGame=async()=>{
    if(minecraftBusy)return;
    if(!minecraftProjectId||!minecraftMapRoot){setNotice('Önce bir harita planı oluştur.');return;}
    if(!minecraftEulaAccepted){setNotice('Gerçek Minecraft test sunucusu için EULA onayı gereklidir.');return;}
    const activeTest=cloudTasks.find(task=>task.id===minecraftMapTestTaskId&&['queued','running'].includes(task.status));
    if(activeTest){setNotice('Bu haritanın gerçek oyun testi zaten devam ediyor.');return;}
    setMinecraftBusy(true);
    try{
      const r=await fetch(API+'/api/tasks',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        projectId:minecraftProjectId,kind:'minecraft',payload:{operation:'test_map',packRoot:minecraftMapRoot,eulaAccepted:true}
      })});
      const d=await r.json();if(!r.ok)throw new Error(d.message||d.error||'Gerçek Minecraft harita testi başlatılamadı.');
      const project=projects.find(item=>item.id===minecraftProjectId);
      setMinecraftMapTestTaskId(d.task.id);setSelectedTaskId(d.task.id);
      setCloudTasks(tasks=>[{id:d.task.id,projectId:minecraftProjectId,projectName:project?.name||'Proje',kind:'minecraft',operation:'test_map',status:'queued',createdAt:new Date().toISOString()},...tasks]);
      setNotice('Harita geçici Minecraft dünyasına aktarılacak. Test istemcisi harita fonksiyonunu çalıştırıp hedef bloğu okuyacak.');
    }catch(e){setNotice(e instanceof Error?e.message:'Gerçek Minecraft harita testi başlatılamadı.');}
    finally{setMinecraftBusy(false);}
  };
  const downloadMinecraftMapZip=async()=>{
    if(!minecraftProjectId||!minecraftMapRoot){setNotice('Önce indirilecek bir harita planı oluştur.');return;}
    setMinecraftBusy(true);
    try{
      const r=await fetch(API+'/api/projects/'+minecraftProjectId+'/minecraft/map/export?packRoot='+encodeURIComponent(minecraftMapRoot),{credentials:'include'});
      if(!r.ok){const d=await r.json().catch(()=>({}));throw new Error(d.message||d.error||'Harita ZIP dosyası hazırlanamadı.');}
      const blob=await r.blob();const url=URL.createObjectURL(blob);const anchor=document.createElement('a');
      anchor.href=url;anchor.download=minecraftMapRoot.split('/').pop()+'.zip';document.body.appendChild(anchor);anchor.click();anchor.remove();URL.revokeObjectURL(url);
      setNotice('Harita datapack ZIP dosyası hazırlandı.');
    }catch(e){setNotice(e instanceof Error?e.message:'Harita ZIP indirilemedi.');}
    finally{setMinecraftBusy(false);}
  };
  const createMinecraftFabricProject=async()=>{
    if(minecraftBusy)return;
    if(!minecraftProjectId){setNotice('Önce Minecraft için bir proje seç.');return;}
    setMinecraftBusy(true);
    try{
      const r=await fetch(API+'/api/projects/'+minecraftProjectId+'/minecraft/fabric',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        name:minecraftFabricName,modId:minecraftFabricModId.toLowerCase(),description:minecraftFabricDescription,
        swordMaterial:minecraftFabricSwordMaterial,swordAttackDamage:minecraftFabricSwordAttackDamage,
        swordAttackSpeed:minecraftFabricSwordAttackSpeed,
        ...(minecraftFabricSwordDurability.trim()?{swordDurability:Number(minecraftFabricSwordDurability)}:{})
      })});
      const d=await r.json();
      if(!r.ok)throw new Error(d.message||d.error||'Fabric mod projesi oluşturulamadı.');
      setMinecraftFabricRoot(d.modRoot);
      setMinecraftFabricFiles(d.files||[]);
      setNotice('Fabric 26.3 mod projesi oluşturuldu. Java 25 kaynakları ve Gradle yapılandırması proje dosyalarına kaydedildi.');
    }catch(e){setNotice(e instanceof Error?e.message:'Fabric projesi oluşturulamadı.');}
    finally{setMinecraftBusy(false);}
  };
  const buildMinecraftFabricMod=async()=>{
    if(minecraftBusy)return;
    if(!minecraftProjectId||!minecraftFabricRoot){setNotice('Önce bir Fabric mod projesi oluştur.');return;}
    const activeBuild=cloudTasks.find(task=>task.id===minecraftFabricTaskId&&['queued','running'].includes(task.status));
    if(activeBuild){setNotice('Bu Fabric projesinin derlemesi zaten devam ediyor.');return;}
    setMinecraftBusy(true);
    try{
      const r=await fetch(API+'/api/tasks',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        projectId:minecraftProjectId,kind:'minecraft',payload:{operation:'build_fabric',modRoot:minecraftFabricRoot}
      })});
      const d=await r.json();
      if(!r.ok)throw new Error(d.message||d.error||'Fabric derleme görevi başlatılamadı.');
      const project=projects.find(item=>item.id===minecraftProjectId);
      setMinecraftFabricTaskId(d.task.id);
      setSelectedTaskId(d.task.id);
      setCloudTasks(tasks=>[{id:d.task.id,projectId:minecraftProjectId,projectName:project?.name||'Proje',kind:'minecraft',status:'queued',createdAt:new Date().toISOString()},...tasks]);
      setNotice('Fabric Gradle build bulut worker kuyruğuna alındı. Tarayıcıyı kapatsan da sunucuda devam eder.');
    }catch(e){setNotice(e instanceof Error?e.message:'Fabric derlemesi başlatılamadı.');}
    finally{setMinecraftBusy(false);}
  };
  const testMinecraftFabricServer=async()=>{
    if(minecraftBusy)return;
    if(!minecraftProjectId||!minecraftFabricRoot){setNotice('Önce bir Fabric mod projesi oluştur.');return;}
    if(!minecraftEulaAccepted){setNotice('Minecraft EULA onayı olmadan test sunucusu başlatılamaz.');return;}
    const activeTest=cloudTasks.find(task=>task.id===minecraftFabricTestTaskId&&['queued','running'].includes(task.status));
    if(activeTest){setNotice('Bu Fabric projesinin gerçek sunucu testi zaten devam ediyor.');return;}
    setMinecraftBusy(true);
    try{
      const r=await fetch(API+'/api/tasks',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        projectId:minecraftProjectId,kind:'minecraft',payload:{operation:'test_fabric_server',modRoot:minecraftFabricRoot,eulaAccepted:true}
      })});
      const d=await r.json();
      if(!r.ok)throw new Error(d.message||d.error||'Minecraft sunucu testi başlatılamadı.');
      const project=projects.find(item=>item.id===minecraftProjectId);
      setMinecraftFabricTestTaskId(d.task.id);
      setMinecraftEulaAccepted(false);
      setSelectedTaskId(d.task.id);
      setCloudTasks(tasks=>[{id:d.task.id,projectId:minecraftProjectId,projectName:project?.name||'Proje',kind:'minecraft',status:'queued',createdAt:new Date().toISOString()},...tasks]);
      setNotice('Fabric 26.3 gerçek sunucu + otomatik istemci testi bulut kuyruğuna alındı. Tarayıcıyı kapatsan da devam eder.');
    }catch(e){setNotice(e instanceof Error?e.message:'Minecraft sunucu testi başlatılamadı.');}
    finally{setMinecraftBusy(false);}
  };
  const createMinecraftResourcePack=async()=>{
    if(minecraftBusy)return;
    if(!minecraftProjectId){setNotice('Önce Minecraft için bir proje seç.');return;}
    setMinecraftBusy(true);
    try{
      const r=await fetch(API+'/api/projects/'+minecraftProjectId+'/minecraft/resource-pack',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        name:minecraftResourcePackName,namespace:minecraftResourceNamespace.toLowerCase(),description:minecraftResourceDescription
      })});
      const d=await r.json();
      if(!r.ok)throw new Error(d.message||d.error||'Resource Pack oluşturulamadı.');
      setMinecraftResourcePackRoot(d.packRoot);
      setMinecraftResourcePackTaskId('');
      setNotice('Minecraft 26.3 / Resource Pack 97.1 dosyaları proje deposuna kaydedildi.');
    }catch(e){setNotice(e instanceof Error?e.message:'Resource Pack oluşturulamadı.');}
    finally{setMinecraftBusy(false);}
  };
  const validateMinecraftResourcePack=async()=>{
    if(minecraftBusy)return;
    if(!minecraftProjectId||!minecraftResourcePackRoot){setNotice('Önce bir Resource Pack oluştur.');return;}
    setMinecraftBusy(true);
    try{
      const r=await fetch(API+'/api/tasks',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        projectId:minecraftProjectId,kind:'minecraft',payload:{operation:'validate_resource_pack',packRoot:minecraftResourcePackRoot}
      })});
      const d=await r.json();
      if(!r.ok)throw new Error(d.message||d.error||'Resource Pack doğrulama görevi başlatılamadı.');
      const project=projects.find(item=>item.id===minecraftProjectId);
      setMinecraftResourcePackTaskId(d.task.id);
      setSelectedTaskId(d.task.id);
      setCloudTasks(tasks=>[{id:d.task.id,projectId:minecraftProjectId,projectName:project?.name||'Proje',kind:'minecraft',status:'queued',createdAt:new Date().toISOString()},...tasks]);
      setNotice('Resource Pack doğrulaması kalıcı worker kuyruğuna alındı.');
    }catch(e){setNotice(e instanceof Error?e.message:'Resource Pack doğrulaması başlatılamadı.');}
    finally{setMinecraftBusy(false);}
  };
  const downloadMinecraftResourcePack=async()=>{
    if(!minecraftProjectId||!minecraftResourcePackRoot){setNotice('Önce indirilecek bir Resource Pack oluştur.');return;}
    setMinecraftBusy(true);
    try{
      const url=API+'/api/projects/'+minecraftProjectId+'/minecraft/resource-pack/export?packRoot='+encodeURIComponent(minecraftResourcePackRoot);
      const r=await fetch(url,{credentials:'include'});
      if(!r.ok){const d=await r.json().catch(()=>({}));throw new Error(d.message||d.error||'ZIP hazırlanamadı. Önce Resource Pack doğrulamasını çalıştır.');}
      const blob=await r.blob();
      const objectUrl=URL.createObjectURL(blob);
      const anchor=document.createElement('a');
      anchor.href=objectUrl;anchor.download=minecraftResourcePackRoot.split('/').pop()+'.zip';
      document.body.appendChild(anchor);anchor.click();anchor.remove();URL.revokeObjectURL(objectUrl);
      setNotice('Minecraft Resource Pack ZIP dosyası hazırlandı.');
    }catch(e){setNotice(e instanceof Error?e.message:'Resource Pack ZIP indirilemedi.');}
    finally{setMinecraftBusy(false);}
  };
  const openMinecraftFile=async(path:string)=>{
    if(!minecraftProjectId)return;
    try{
      const r=await fetch(API+'/api/projects/'+minecraftProjectId+'/files',{credentials:'include'});
      const d=await r.json();if(!r.ok)throw new Error(d.error||'Proje dosyaları alınamadı.');
      const files=(d.files||[]) as {path:string;content:string}[];
      const selected=files.find(file=>file.path===path);
      if(!selected)throw new Error('Dosya bulunamadı.');
      setIdeProjectId(minecraftProjectId);setIdeFiles(files.map(file=>file.path));setIdePath(path);setIdeCode(selected.content);setActive('IDE Studio');
    }catch(e){setNotice(e instanceof Error?e.message:'Dosya IDE alanında açılamadı.');}
  };
  const loadTaskLogs=async(taskId:string)=>{
    try{
      const r=await fetch(API+'/api/tasks/'+taskId+'/logs',{credentials:'include'});const d=await r.json();if(!r.ok)throw new Error(d.error||'Görev logları alınamadı.');
      setTaskLogs(current=>({...current,[taskId]:d.logs||[]}));
    }catch(e){setNotice(e instanceof Error?e.message:'Görev logları alınamadı.');}
  };
  const createErrorProposal=async(task:CloudTask)=>{
    if(proposalBusy)return;
    if(!selectedAIConnectionIds.length){setNotice('Kod düzeltme önerisi için sağdaki AI panelinden en az bir bağlantı seç.');return;}
    if(selectedAIConnectionIds.length>5){setNotice('Tek bir hata için aynı anda en fazla beş AI bağlantısı çalıştırabilirsin.');return;}
    setProposalBusy(true);setNotice(selectedAIConnectionIds.length+' AI bağlantısı hatayı paralel inceliyor; dosyalar onayına kadar değiştirilmeyecek…');
    try{
      const r=await fetch(API+'/api/projects/'+task.projectId+'/error-proposals',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({taskId:task.id,connectionIds:selectedAIConnectionIds})});
      const d=await r.json();if(!r.ok)throw new Error(d.message||d.error||'AI önerisi oluşturulamadı.');
      const proposals=(Array.isArray(d.proposals)?d.proposals:(d.proposal?[d.proposal]:[])).map((proposal:AIProposal)=>({...proposal,taskId:task.id,projectId:task.projectId}));
      if(!proposals.length)throw new Error('AI bağlantıları geçerli bir kod düzeltme taslağı döndürmedi.');
      setErrorProposals(items=>[...proposals,...items.filter(item=>!proposals.some((proposal:AIProposal)=>proposal.id===item.id))]);
      const failed=Array.isArray(d.agents)?d.agents.filter((agent:{ok:boolean})=>!agent.ok).length:0;
      setNotice(proposals.length+' bağımsız AI düzeltme taslağı hazır. '+proposals.reduce((total: number,proposal:AIProposal)=>total+proposal.changes.length,0)+' dosya değişikliği önerildi; her taslağı ayrı inceleyip onaylayabilirsin.'+(failed?' '+failed+' AI bağlantısı sonuç üretemedi.':''));
    }catch(e){setNotice(e instanceof Error?e.message:'AI önerisi oluşturulamadı.');}
    finally{setProposalBusy(false);}
  };
  const decideErrorProposal=async(proposal:AIProposal,decision:'approve'|'reject')=>{
    if(proposalBusy)return;
    if(decision==='approve'&&!window.confirm('Bu AI değişikliği '+proposal.changes.length+' dosyaya uygulansın mı? Her dosyanın önceki içeriği yeni revizyon olarak korunacak.'))return;
    setProposalBusy(true);
    try{
      const r=await fetch(API+'/api/projects/'+proposal.projectId+'/error-proposals/'+proposal.id+'/'+decision,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:'{}'});
      const d=await r.json();if(!r.ok){if(d.error==='PROPOSAL_STALE')setErrorProposals(items=>items.map(item=>item.id===proposal.id?{...item,status:'stale'}:item));throw new Error(d.message||d.error||'Öneri kararı uygulanamadı.');}
      setErrorProposals(items=>items.map(item=>item.id===proposal.id?{...item,status:decision==='approve'?'approved':'rejected'}:item));
      if(decision==='approve'){
        const files=await fetch(API+'/api/projects/'+proposal.projectId+'/files',{credentials:'include'}).then(response=>response.ok?response.json():{files:[]});
        if(ideProjectId===proposal.projectId){
          const selected=(files.files||[]).find((file:{path:string;content:string})=>file.path===idePath);
          if(selected)setIdeCode(selected.content);
          setIdeFiles((files.files||[]).map((file:{path:string})=>file.path));
        }
        setNotice('Onaylanan '+d.files.length+' dosya değişikliği uygulandı ve sürüm geçmişine kaydedildi. Sonraki adım olarak projeyi yeniden çalıştırıp test et.');
      }else setNotice('AI değişiklik önerisi reddedildi; proje dosyalarına dokunulmadı.');
    }catch(e){setNotice(e instanceof Error?e.message:'Öneri kararı uygulanamadı.');}
    finally{setProposalBusy(false);}
  };
  const retestErrorProposal=async(proposal:AIProposal)=>{
    if(!proposal.taskId||queueBusy)return;
    setQueueBusy(true);
    try{
      const source=await fetch(API+'/api/tasks/'+proposal.taskId,{credentials:'include'}).then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.error||'Kaynak görev bilgisi alınamadı.');return d.task;});
      const runtime=source.payload?.runtime;
      const entrypoint=source.payload?.entrypoint;
      if((runtime!=='node'&&runtime!=='python')||typeof entrypoint!=='string')throw new Error('Kaynak görev runtime/entrypoint bilgisi eksik.');
      const r=await fetch(API+'/api/tasks',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({projectId:proposal.projectId,kind:'test',payload:{runtime,entrypoint}})});
      const d=await r.json();if(!r.ok)throw new Error(d.message||d.error||'Yeniden test başlatılamadı.');
      const project=projects.find(p=>p.id===proposal.projectId);
      setCloudTasks(tasks=>[{id:d.task.id,projectId:proposal.projectId,projectName:project?.name||'Proje',kind:'test',status:'queued',createdAt:new Date().toISOString()},...tasks]);
      setNotice('AI değişikliklerinden sonra yeniden test görevi kuyruğa alındı.');
    }catch(e){setNotice(e instanceof Error?e.message:'Yeniden test başlatılamadı.');}
    finally{setQueueBusy(false);}
  };
  const persistChatMessage=async(role:'user'|'assistant',content:string,connectionId?:string)=>{
    if(!chatProjectId)return;
    const r=await fetch(API+'/api/projects/'+chatProjectId+'/chat/messages',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({role,content,connectionId})});
    if(!r.ok){const d=await r.json().catch(()=>({}));throw new Error(d.message||d.error||'Sohbet mesajı kaydedilemedi.');}
  };
  const send = async () => {
    if (!prompt.trim()||aiBusy) return;
    const text=prompt.trim();setPrompt('');
    const connectionId=selectedAIConnectionIds[0]||aiConnections[0]?.id;
    setMessages(current=>[...current,{role:'user',content:text}]);
    if(!connectionId){setNotice('Önce bir AI sağlayıcı bağlantısı eklemelisin.');return;}
    setAiBusy(true);
    try{
      await persistChatMessage('user',text,connectionId);
      const history=messages.slice(1).map(message=>({role:message.role,content:message.content}));
      const r=await fetch(API+'/api/ai/chat',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({connectionId,projectId:chatProjectId||undefined,messages:[...history,{role:'user',content:text}]})});
      const d=await r.json();if(!r.ok)throw new Error(d.message||d.error||'AI isteği başarısız.');
      setMessages(current=>[...current,{role:'assistant',content:d.message.content}]);
      await persistChatMessage('assistant',d.message.content,connectionId).catch(error=>setNotice(error instanceof Error?error.message:'AI yanıtı sohbet geçmişine kaydedilemedi.'));
    }catch(e){const errorText='Hata: '+(e instanceof Error?e.message:'AI yanıtı alınamadı.');setMessages(current=>[...current,{role:'assistant',content:errorText}]);setNotice(errorText);}
    finally{setAiBusy(false);}
  };
  return <div className="shell">
    <aside className={`sidebar ${sidebarOpen ? '' : 'sidebar-hidden'}`}>
      <div className="brand"><div className="brand-icon"><Command size={19}/></div><div><strong>DEV PLATFORM</strong><small>DEVELOPMENT WORKSPACE</small></div><button className="icon-button mobile-only" onClick={() => setSidebarOpen(false)} aria-label="Menüyü kapat"><X size={17}/></button></div>
      <button className="workspace"><span className="workspace-avatar">D</span><span><b>Kişisel çalışma alanı</b><small>Varsayılan alan</small></span><ChevronDown size={15}/></button>
      <div className="nav-caption">ÇALIŞMA ALANI</div>
      <button className={`nav-item ${active === 'Genel Bakış' ? 'selected' : ''}`} onClick={() => setActive('Genel Bakış')}><Activity size={17}/>Genel Bakış</button>
      <button className={`nav-item ${active === 'Projeler' ? 'selected' : ''}`} onClick={() => setActive('Projeler')}><FolderGit2 size={17}/>Projeler <span className="nav-number">{projects.length}</span></button>
      <div className="nav-caption nav-gap">STÜDYOLAR</div>
      {studios.map(studio => <button key={studio.name} className={`nav-item ${active === studio.name ? 'selected' : ''}`} onClick={() => setActive(studio.name)}><studio.icon size={17}/>{studio.name}</button>)}
      <div className="nav-caption nav-gap">YÖNETİM</div>
      <button className="nav-item" onClick={addAIConnection}><Bot size={17}/>AI bağlantıları</button>\n      <button className={`nav-item ${active==='GitHub Depoları'?'selected':''}`} onClick={()=>setActive('GitHub Depoları')}><Github size={17}/>GitHub depoları <span className="nav-number">{githubAccounts.length}</span></button>
      <button className={`nav-item ${active === 'Görev Yöneticisi' ? 'selected' : ''}`} onClick={() => setActive('Görev Yöneticisi')}><Workflow size={17}/>Görev yöneticisi <span className="nav-number">{cloudTasks.length}</span></button>
      <button className="nav-item" onClick={() => setNotice('Ayarlar servisi sonraki aşamada eklenecek.')}><Settings2 size={17}/>Ayarlar</button>
      <div className="sidebar-bottom">
        <div className="connection"><span className="connection-dot"/><span><b>API bağlı</b><small>{aiConnections.length} AI bağlantısı</small></span></div>
        <div className="profile"><span className="profile-avatar">U</span><span><b>Kullanıcı</b><small>Yerel önizleme</small></span><CircleHelp size={17}/></div>
      </div>
    </aside>
    <main className="main">
      <header className="topbar"><div className="breadcrumbs"><button className="icon-button" onClick={() => setSidebarOpen(v => !v)} aria-label="Menüyü aç/kapat"><Menu size={18}/></button><span>Çalışma alanı</span><i>/</i><b>{active}</b></div><div className="top-actions"><label className="search"><Search size={15}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Stüdyo ara..."/></label><a className="github-link" href="https://github.com/depo0749/Paiy" target="_blank" rel="noreferrer"><Github size={16}/> GitHub</a><span className="user-bubble">U</span></div></header>
      <div className="content">
        {notice && <div className="notice" role="status">{notice}<button onClick={() => setNotice('')} aria-label="Bildirimi kapat"><X size={15}/></button></div>}
        <section className="welcome"><div><div className="eyebrow"><Sparkles size={14}/> AI DESTEKLİ GELİŞTİRME ORTAMI</div><h1>{active === 'Genel Bakış' ? 'Geliştirme alanına hoş geldin.' : active}</h1><p>{active === 'Genel Bakış' ? 'Fikirlerini projelere dönüştür. Geliştirme araçların tek bir yerde.' : 'Çalışma alanını seç, projenin üretim sürecini yönet.'}</p></div><button className="primary-button" onClick={createProject} disabled={projectBusy}><Plus size={17}/> Yeni proje</button></section>
        {active==='Projeler'&&<section className="project-hub">
          <div className="project-hub-heading"><div><b><FolderGit2 size={17}/> Tüm projeler</b><p>Bu hesapta kayıtlı tüm projeler ve bağlı depolar</p></div><span>{projects.length} PROJE</span></div>
          {projects.length===0?<div className="project-hub-empty"><b>Henüz proje oluşturulmadı</b><small>İlk projen sunucuda saklanır ve farklı cihazlardan erişilebilir.</small><button className="primary-button" onClick={createProject} disabled={projectBusy}><Plus size={14}/> Proje oluştur</button></div>:<div className="project-hub-list">{projects.map(project=><article className="project-hub-row" key={project.id}>
            <span className="project-hub-icon"><FolderGit2 size={17}/></span><div className="project-hub-meta"><b>{project.name}</b><small>{project.githubOwner&&project.githubRepo?project.githubOwner+'/'+project.githubRepo:project.description||'Açıklama eklenmemiş'}</small><small>Oluşturulma: {new Date(project.createdAt).toLocaleDateString('tr-TR')}</small></div>
            <div className="project-hub-actions"><button className="secondary-button" onClick={()=>{setIdeProjectId(project.id);setActive('IDE Studio');}}>IDE'yi aç</button>{project.githubAccountId&&<button className="secondary-button" disabled={githubBusy} onClick={()=>pushGithubProject(project)}>GitHub'a gönder</button>}<button className="secondary-button project-delete-button" disabled={projectBusy} onClick={()=>deleteProject(project)}><Trash2 size={13}/> Sil</button></div>
          </article>)}</div>}
        </section>}
        {active==='Görev Yöneticisi'&&<section className="task-center">
          <div className="task-center-heading"><div><b><Workflow size={18}/> Kalıcı görev merkezi</b><p>AI, kod çalıştırma ve test görevlerinin sunucu tarafındaki durumunu izle.</p></div><span>{cloudTasks.length} GÖREV</span></div>
          <div className="task-center-stats">
            <div className="task-center-stat"><small>ÇALIŞAN / SIRADA</small><b>{activeTaskCount}</b><span>Worker kuyruğundaki işler</span></div>
            <div className="task-center-stat"><small>TAMAMLANDI</small><b>{completedTaskCount}</b><span>Sonuç üreten görevler</span></div>
            <div className="task-center-stat"><small>SORUNLU</small><b>{failedTaskCount}</b><span>Hata veya motor bekleyen işler</span></div>
            <div className="task-center-stat"><small>TOPLAM</small><b>{cloudTasks.length}</b><span>Son 100 görev kaydı</span></div>
          </div>
          <div className="task-center-toolbar">
            <div className="task-filter-set" role="group" aria-label="Görev durumuna göre filtrele">
              <button className={taskFilter==='all'?'selected':''} onClick={()=>setTaskFilter('all')}>Tümü</button>
              <button className={taskFilter==='active'?'selected':''} onClick={()=>setTaskFilter('active')}>Devam eden</button>
              <button className={taskFilter==='failed'?'selected':''} onClick={()=>setTaskFilter('failed')}>Sorunlu</button>
              <button className={taskFilter==='completed'?'selected':''} onClick={()=>setTaskFilter('completed')}>Tamamlanan</button>
            </div>
            <small>Durum ve worker sinyali yaklaşık 5 saniyede bir yenilenir.</small>
          </div>
          <div className="task-center-grid">
            <div className="task-center-list">
              {visibleCloudTasks.length===0?<div className="task-center-empty"><Workflow size={22}/><b>Bu filtrede görev bulunamadı</b><small>Yeni bir AI görevi veya IDE çalıştırması başlatıldığında burada görünecek.</small></div>:visibleCloudTasks.map(task=><button type="button" key={task.id} className={`task-center-item ${selectedTaskId===task.id?'selected':''}`} onClick={()=>{setSelectedTaskId(task.id);loadTaskLogs(task.id);}}>
                <span className={`task-center-dot status-${task.status}`}/>
                <span className="task-center-item-main"><b>{task.projectName}</b><small>{task.kind==='ai'?'AI orkestrasyonu':task.kind==='build'?'Kod çalıştırma':task.kind==='test'?'Test':task.kind} · {new Date(task.createdAt).toLocaleString('tr-TR')}</small></span>
                <span className={`task-status-badge status-${task.status}`}>{task.status==='queued'?'Sırada':task.status==='running'?'Çalışıyor':task.status==='paused'?'Duraklatıldı':task.status==='interrupted'?'Kesildi':task.status==='recovering'?'Kurtarılıyor':task.status==='completed'?'Tamamlandı':task.status==='failed'?'Başarısız':task.status==='blocked'?'Yürütücü bekliyor':task.status==='queue_error'?'Kuyruk hatası':task.status==='cancelled'?'İptal edildi':task.status}</span>
                {['queued','running','paused','interrupted','recovering'].includes(task.status)&&<span className="task-center-progress"><span style={{width:Math.max(0,Math.min(100,task.progress??0))+'%'}}/></span>}
              </button>)}
            </div>
            <div className="task-center-detail">
              {selectedCloudTask?<>
                <div className="task-center-detail-heading"><div><small>GÖREV AYRINTISI</small><b>{selectedCloudTask.projectName}</b><span>{selectedCloudTask.kind==='ai'?'AI görevi':selectedCloudTask.kind==='build'?'Kod çalıştırma':selectedCloudTask.kind==='test'?'Test görevi':selectedCloudTask.kind}</span></div><span className={`task-status-badge status-${selectedCloudTask.status}`}>{selectedCloudTask.status==='queued'?'Sırada':selectedCloudTask.status==='running'?'Çalışıyor':selectedCloudTask.status==='paused'?'Duraklatıldı':selectedCloudTask.status==='interrupted'?'Kesildi':selectedCloudTask.status==='recovering'?'Kurtarılıyor':selectedCloudTask.status==='completed'?'Tamamlandı':selectedCloudTask.status==='failed'?'Başarısız':selectedCloudTask.status==='blocked'?'Yürütücü bekliyor':selectedCloudTask.status==='queue_error'?'Kuyruk hatası':selectedCloudTask.status==='cancelled'?'İptal edildi':selectedCloudTask.status}</span></div>
                <div className="task-center-meta">
                  <div><small>İLERLEME</small><b>%{Math.max(0,Math.min(100,selectedCloudTask.progress??0))}</b></div>
                  <div><small>DENEME</small><b>{selectedCloudTask.attempts??'—'}</b></div>
                  <div><small>SON WORKER SİNYALİ</small><b>{selectedCloudTask.heartbeatAt?new Date(selectedCloudTask.heartbeatAt).toLocaleTimeString('tr-TR'):'Henüz yok'}</b></div>
                  <div><small>BAŞLANGIÇ</small><b>{selectedCloudTask.startedAt?new Date(selectedCloudTask.startedAt).toLocaleString('tr-TR'):'Başlamadı'}</b></div>
                </div>
                {selectedCloudTask.error&&<div className="task-center-error"><b>Görev hatası</b><p>{selectedCloudTask.error}</p></div>}
                <div className="task-center-output"><div><b>ÇALIŞTIRMA SONUCU</b><small>{selectedCloudTask.finishedAt?new Date(selectedCloudTask.finishedAt).toLocaleString('tr-TR'):'Henüz tamamlanmadı'}</small></div><pre>{selectedCloudTask.result?.stdout||selectedCloudTask.result?.stderr?[selectedCloudTask.result?.stdout,selectedCloudTask.result?.stderr].filter(Boolean).join('\n'):selectedCloudTask.result?JSON.stringify(selectedCloudTask.result,null,2):'Henüz çıktı üretilmedi.'}</pre></div>
                <div className="task-center-logs"><div><b>WORKER LOGLARI</b><button className="secondary-button" onClick={()=>loadTaskLogs(selectedCloudTask.id)}>Logları yenile</button></div><pre>{(taskLogs[selectedCloudTask.id]||[]).map(log=>'['+new Date(log.createdAt).toLocaleTimeString('tr-TR')+'] '+log.level.toUpperCase()+' '+log.message).join('\n')||'Loglar henüz yüklenmedi. Logları yenile.'}</pre></div>
                <div className="task-center-actions">
                  {selectedCloudTask.status==='queued'&&<button className="secondary-button" onClick={()=>taskControl(selectedCloudTask,'pause')}>Duraklat</button>}
                  {selectedCloudTask.status==='paused'&&<button className="secondary-button" onClick={()=>taskControl(selectedCloudTask,'resume')}>Devam ettir</button>}
                  {['queued','paused'].includes(selectedCloudTask.status)&&<button className="secondary-button" onClick={()=>taskControl(selectedCloudTask,'cancel')}>İptal et</button>}
                  {['failed','queue_error'].includes(selectedCloudTask.status)&&<button className="secondary-button" onClick={()=>retryCloudTask(selectedCloudTask)}><RotateCcw size={13}/> Yeniden kuyruğa al</button>}
                  {['failed','queue_error','blocked'].includes(selectedCloudTask.status)&&<button className="secondary-button" onClick={()=>setActive('Error Center')}><Bug size={13}/> Error Center'da incele</button>}
                </div>
              </>:<div className="task-center-empty"><Workflow size={22}/><b>Bir görev seç</b><small>Görev listesinde bir kayda tıklayarak durumunu, çıktısını ve worker loglarını görüntüle.</small></div>}
            </div>
          </div>
        </section>}
        {active==='GitHub Depoları'&&<section className="github-hub">
          <div className="github-hub-heading"><div><b><Github size={18}/> GitHub depo bağlantısı</b><p>GitHub ile oturum açmadan ayrı, açık izinli depo erişimi</p></div><button className="primary-button" onClick={connectGithub}><Github size={15}/> GitHub hesabı bağla</button></div>
          <div className="github-account-list">
            {githubAccounts.length?githubAccounts.map(account=><div className="github-account" key={account.id}><span className="github-avatar">{account.login.slice(0,1).toUpperCase()}</span><div><b>{account.login}</b><small>İzinler: {account.scopes||'scope bilgisi yok'}</small></div><button className="secondary-button" onClick={()=>disconnectGithub(account.id)}>Bağlantıyı kaldır</button></div>):<div className="github-empty"><Github size={24}/><b>Henüz bağlı GitHub hesabı yok</b><small>Depo listeleme ve push işlemleri için ayrıca yetki ver.</small></div>}
          </div>
          {githubAccounts.length>0&&<div className="github-repositories">
            <div className="github-repositories-heading"><div><b>Erişilebilir depolar</b><small>İçe aktarmak için bir depo seç</small></div><select aria-label="GitHub hesabı" value={githubAccountId} onChange={e=>setGithubAccountId(e.target.value)}>{githubAccounts.map(account=><option key={account.id} value={account.id}>{account.login}</option>)}</select></div>
            {githubRepos.length?githubRepos.map(repo=><div className="github-repo" key={repo.id}><div><b>{repo.fullName}</b><small>{repo.private?'Özel depo':'Herkese açık'} · Varsayılan branch: {repo.defaultBranch}</small></div><a href={repo.htmlUrl} target="_blank" rel="noreferrer">GitHub'da aç</a><button className="secondary-button" disabled={githubBusy} onClick={()=>importGithubRepo(repo)}>Paiy'e aktar</button></div>):<div className="github-empty"><small>Bu hesap için depo listesi boş veya henüz yüklenmedi.</small></div>}
            <div className="github-import-note">İçe aktarma metin tabanlı dosyalarla sınırlıdır: en fazla 300 dosya, 5 MB toplam, dosya başına 200 KB. Binary dosyalar aktarılmaz. Push işlemi mevcut GitHub dosyalarını günceller; silinen dosyalar için silme yönetimi henüz eklenmedi.</div>
          </div>}
        </section>}
        {active==='IDE Studio'&&<section className="ide-workspace">
          <div className="ide-toolbar">
            <div><b><Code2 size={16}/> IDE Studio</b><small>Kaydedilen dosyalar ve izole kod çalıştırma</small></div>
            <select aria-label="Proje seç" value={ideProjectId} onChange={e=>setIdeProjectId(e.target.value)}><option value="">Proje seç</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <select aria-label="Çalışma ortamı" value={ideRuntime} onChange={e=>{const v=e.target.value as 'node'|'python';setIdeRuntime(v);setIdePath(v==='node'?'main.js':'main.py');setIdeCode(v==='node'?'console.log("Merhaba Paiy!");\n':'print("Merhaba Paiy!")\n');}}><option value="node">Node.js 22</option><option value="python">Python 3.12</option></select>
            <button className="secondary-button" onClick={()=>{const path=window.prompt('Yeni dosya yolu','src/main.js');if(path)setIdePath(path);}}>Yeni dosya</button>
            <button className="secondary-button" onClick={()=>saveIdeFile().catch(e=>setNotice(e.message))}>Kaydet</button>
            <button className="secondary-button" onClick={()=>{setIdeVersionsOpen(v=>!v);refreshIdeVersions();}}><History size={14}/> Geçmiş ({ideVersions.length})</button>
            <button className="secondary-button" disabled={!ideProjectId} onClick={()=>{setIdeBackupsOpen(v=>!v);loadBackups(ideProjectId);}}>Yedekler ({ideBackups.length})</button>
            <button className="secondary-button" disabled={!ideProjectId} onClick={()=>setIdeTerminalOpen(v=>!v)}><Terminal size={14}/> {ideTerminalOpen?'Terminali kapat':'Terminal'}</button>
            <button className="secondary-button" onClick={()=>setIdePreviewOpen(v=>!v)}>{idePreviewOpen?'Önizlemeyi kapat':'Canlı önizleme'}</button>
            <button className="primary-button" disabled={ideBusy||!ideProjectId} onClick={runIdeCode}><Terminal size={15}/>{ideBusy?'Kuyruğa gönderiliyor':'Çalıştır ▶'}</button>
          </div>
          <div className={"ide-body"+(idePreviewOpen?" with-preview":"")}>
            <div className="ide-explorer"><b>PROJE DOSYALARI</b>{ideFiles.length?ideFiles.map(path=><button key={path} className={path===idePath?'active-file':''} onClick={()=>{setIdePath(path);fetch(API+'/api/projects/'+ideProjectId+'/files',{credentials:'include'}).then(r=>r.json()).then(d=>{const file=(d.files||[]).find((x:{path:string})=>x.path===path);if(file)setIdeCode(file.content);});}}>{path}</button>):<small>Henüz kayıtlı dosya yok</small>}</div>
            <div className="ide-editor-column"><div className="ide-filebar"><span>{idePath}</span><span>{editorLanguage(idePath)} · Ctrl+S Kaydet · Ctrl+Enter Çalıştır</span></div><Suspense fallback={<div className="ide-editor-loading">Kod editörü yükleniyor…</div>}><CodeEditor path={ideProjectId+'/'+idePath} language={editorLanguage(idePath)} value={ideCode} onChange={setIdeCode} onSave={()=>saveIdeFile().catch(e=>setNotice(e.message))} onRun={()=>runIdeCode().catch(e=>setNotice(e.message))}/></Suspense><div className="ide-terminal"><div><b><Terminal size={13}/> ÇALIŞTIRMA ÇIKTISI</b><small>{ideTaskId?'Görev '+ideTaskId.slice(0,8):'Beklemede'}</small></div><pre>{ideOutput}</pre></div>{ideVersionsOpen&&<div className="ide-version-list"><div><b><History size={13}/> DOSYA GEÇMİŞİ</b><small>{ideHistoryBusy?'Yükleniyor…':ideVersions.length+' kayıt'}</small></div>{ideVersions.length?ideVersions.map(version=><div className="ide-version-row" key={version.revision}><span><b>Rev. {version.revision}</b><small>{new Date(version.createdAt).toLocaleString('tr-TR')} {version.createdBy?'· '+version.createdBy:''}</small></span><button className="secondary-button" disabled={ideHistoryBusy} onClick={()=>restoreIdeVersion(version.revision)}><RotateCcw size={12}/> Geri yükle</button></div>):<small className="ide-no-versions">Bu dosya için sürüm kaydı yok.</small>}</div>}</div>
            {idePreviewOpen&&ideProjectId&&<div className="ide-preview-column"><Suspense fallback={<div className="ide-editor-loading">Önizleme yükleniyor…</div>}><LivePreview api={API} projectId={ideProjectId} entry={ideFiles.includes('index.html')?'index.html':(idePath.endsWith('.html')?idePath:'index.html')} overrides={{[idePath]:ideCode}}/></Suspense></div>}
          </div>
          {ideTerminalOpen&&ideProjectId&&<Suspense fallback={<div className="ide-editor-loading">Terminal yükleniyor…</div>}><TerminalPanel api={API} projectId={ideProjectId} runtime={ideRuntime}/></Suspense>}
          {ideBackupsOpen&&ideProjectId&&<div className="ide-version-list ide-backup-list"><div><b><History size={13}/> PROJE YEDEKLERİ</b><button className="secondary-button" disabled={backupBusy} onClick={createBackup}>Şimdi yedekle</button></div>{ideBackups.length?ideBackups.map(b=><div className="ide-version-row" key={b.id}><span><b>{b.label||(b.reason==='manual'?'Elle alınan yedek':b.reason==='before_approval'?'AI değişikliği öncesi (otomatik)':'Geri yükleme öncesi (otomatik)')}</b><small>{new Date(b.createdAt).toLocaleString('tr-TR')} · {b.fileCount} dosya · {Math.max(1,Math.round(b.totalBytes/1024))} KB</small></span><button className="secondary-button" disabled={backupBusy} onClick={()=>restoreBackup(b.id)}><RotateCcw size={12}/> Geri yükle</button></div>):<small className="ide-no-versions">Henüz yedek yok. AI değişikliği onaylandığında otomatik yedek alınır.</small>}</div>}
          <div className="ide-safety">Her çalıştırma yeni konteynerde yapılır · Ağ erişimi kapalı · 20 sn zaman sınırı · 256 MB bellek · Proje ana makineye mount edilmez</div>
        </section>}
        {active==='Error Center'&&<section className="error-center">
          <div className="error-center-heading"><div><b><Bug size={17}/> Error Center</b><p>Başarısız derleme ve çalıştırma görevlerinden hata kayıtları</p></div><span>{cloudTasks.filter(t=>t.status==='failed'||t.status==='queue_error').length} KAYIT</span></div>
          {cloudTasks.filter(t=>t.status==='failed'||!!t.error).length===0?<div className="error-empty"><ShieldCheck size={22}/><b>Açık hata kaydı yok</b><small>IDE'de başarısız bir çalıştırma olduğunda burada listelenecek.</small></div>:cloudTasks.filter(t=>t.status==='failed'||!!t.error).map(task=><article className="error-entry" key={task.id}>
            <div className="error-entry-top"><span className="error-severity"><Bug size={13}/> HATA</span><small>{new Date(task.createdAt).toLocaleString('tr-TR')}</small></div>
            <b>{task.projectName} · {task.kind}</b><p>{task.error||'Çalıştırma başarısız oldu.'}</p>
            {task.result?.stdout&&<pre>{task.result.stdout.slice(0,1800)}</pre>}
            <button className="secondary-button" disabled={aiBusy||!aiConnections.length} onClick={()=>analyzeTaskError(task)}><Sparkles size={14}/>{aiBusy?'AI analiz yapıyor…':'Bağlı AI hesaplarıyla incele'}</button><button className="secondary-button error-proposal-button" disabled={proposalBusy||!aiConnections.length} onClick={()=>createErrorProposal(task)}><Code2 size={14}/>{proposalBusy?'Taslak hazırlanıyor…':'Seçili AI bağlantılarıyla eşzamanlı düzelt'}</button>
          </article>)}
          {errorProposals.length>0&&<div className="error-proposals"><div className="error-proposals-title"><b>AI değişiklik önerileri</b><small>Onaylanana kadar dosyalar değişmez</small></div>{errorProposals.map(proposal=><article className="error-proposal" key={proposal.id}><div className="error-proposal-top"><b>{proposal.summary}</b>{(proposal.connectionLabel||proposal.provider||proposal.model)&&<small className="proposal-agent-label">{[proposal.connectionLabel,proposal.provider,proposal.model].filter(Boolean).join(' · ')}</small>}<span className={'proposal-status '+proposal.status}>{proposal.status==='pending'?'Onay bekliyor':proposal.status==='approved'?'Uygulandı':proposal.status==='stale'?'Eski dosya sürümü':'Reddedildi'}</span></div>{proposal.changes.map(change=><details key={change.path}><summary>{change.path}</summary><div className="proposal-diff"><div><b>ÖNCE</b><pre>{change.before}</pre></div><div><b>ÖNERİLEN</b><pre>{change.after}</pre></div></div></details>)}{proposal.status==='pending'&&<div className="proposal-actions"><button className="secondary-button" disabled={proposalBusy} onClick={()=>decideErrorProposal(proposal,'reject')}>Reddet</button><button className="primary-button" disabled={proposalBusy} onClick={()=>decideErrorProposal(proposal,'approve')}><ShieldCheck size={13}/> Değişiklikleri onayla</button></div>}{proposal.status==='approved'&&<div className="proposal-actions"><button className="secondary-button" disabled={queueBusy||!proposal.taskId} onClick={()=>retestErrorProposal(proposal)}><Terminal size={13}/> Yeniden test et</button></div>}</article>)}</div>}<small className="error-center-note">AI önerileri mevcut dosyalarla sınırlıdır. Onay, değişiklikleri atomik olarak uygular ve yeni dosya revizyonları oluşturur; dosyalar öneriden sonra değişmişse onay reddedilir. Ardından build/test göreviyle doğrulama yapılmalıdır.</small>
        </section>}
        {active==='3D Studio'&&<section className="unity-workspace">
          <div className="unity-heading">
            <div><b><Boxes size={18}/> 3D Studio <span className="unity-editor-version">Unity { '2022.3 LTS' }</span></b><p>GameObject sahnesi kur, Inspector değerlerini düzenle, Unity proje dosyalarını üret ve dışa aktar.</p></div>
            <span className="unity-workbench-status"><span/> SAHNE WORKBENCH</span>
          </div>
          <div className="unity-project-bar">
            <label>Hedef proje
              <select value={unityProjectId} onChange={e=>{setUnityProjectId(e.target.value);setUnitySceneRoot('');setUnitySceneFiles([]);setUnityValidationTaskId('');}}>
                <option value="">Proje seç</option>{projects.map(project=><option value={project.id} key={project.id}>{project.name}</option>)}
              </select>
            </label>
            <label>Sahne kimliği<input value={unitySceneSlug} onChange={e=>{setUnitySceneSlug(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g,'').slice(0,48));setUnitySceneRoot('');setUnitySceneFiles([]);setUnityValidationTaskId('');}} maxLength={48}/></label>
            <label>Sahne adı<input value={unitySceneName} onChange={e=>{setUnitySceneName(e.target.value);setUnitySceneRoot('');setUnitySceneFiles([]);setUnityValidationTaskId('');}} maxLength={64}/></label>
          </div>
          <div className="unity-toolbar">
            <div className="unity-toolbar-group">
              <button className="secondary-button" onClick={()=>addUnityObject('Cube')}><Plus size={13}/> Cube</button>
              <button className="secondary-button" onClick={()=>addUnityObject('Sphere')}><Plus size={13}/> Sphere</button>
              <button className="secondary-button" onClick={()=>addUnityObject('Capsule')}><Plus size={13}/> Capsule</button>
              <button className="secondary-button" onClick={()=>addUnityObject('Cylinder')}><Plus size={13}/> Cylinder</button>
              <button className="secondary-button" onClick={()=>addUnityObject('Plane')}><Plus size={13}/> Plane</button>
              <button className="secondary-button" onClick={()=>addUnityObject('Light')}><Plus size={13}/> Light</button>
              <button className="secondary-button" onClick={()=>addUnityObject('Camera')}><Plus size={13}/> Camera</button>
            </div>
            <div className="unity-toolbar-actions">
              <button className="secondary-button" disabled={!unityProjectId} onClick={()=>{setChatProjectId(unityProjectId);setPrompt('Unity 2022.3 LTS için bir sahne tasarla. Yalnızca mevcut 3D Studio primitive türlerini (Cube, Sphere, Capsule, Cylinder, Plane, Light, Camera) kullan. Nesneleri benzersiz id, ad, position, rotation, scale ve hex color ile JSON sahne manifesti olarak öner. Unity fizik, script veya Play Mode testi yaptığını iddia etme.');setNotice('AI sahne tasarımı isteği sağdaki proje sohbetine hazırlandı; göndermeden önce seçili AI bağlantılarını kontrol et.');}}><Sparkles size={13}/> AI ile sahne tasarla</button>
              <button className="secondary-button" disabled={unityBusy||!unityProjectId} onClick={saveUnitySceneProject}><Save size={13}/> Sahneyi kaydet</button>
              <button className="secondary-button" disabled={unityBusy||!unitySceneRoot} onClick={validateUnitySceneProject}><FileCheck size={13}/> Doğrula</button>
              <button className="primary-button" disabled={unityBusy||!unitySceneRoot} onClick={downloadUnityProject}><Download size={13}/> Unity projesini dışa aktar</button>
            </div>
          </div>
          <div className="unity-workbench-grid">
            <aside className="unity-hierarchy">
              <div className="unity-pane-title"><b>HIERARCHY</b><small>{unityObjects.length} OBJECT</small></div>
              <div className="unity-scene-root"><Boxes size={13}/><b>{unitySceneName||'Untitled Scene'}</b></div>
              {unityObjects.map(object=><button key={object.id} className={'unity-hierarchy-item'+(object.id===unitySelectedObjectId?' selected':'')} onClick={()=>setUnitySelectedObjectId(object.id)}>
                <span className={'unity-primitive-dot '+object.primitive.toLowerCase()}>{object.primitive==='Light'?'☼':object.primitive==='Camera'?'◉':object.primitive==='Sphere'?'●':'◆'}</span>
                <span>{object.name}</span><small>{object.primitive}</small>
              </button>)}
              {unityObjects.length===0&&<small className="unity-empty-hint">Sahne boş. Yukarıdan bir GameObject ekle.</small>}
              <div className="unity-hierarchy-foot"><small>Seçili nesne: {selectedUnityObject?.name||'—'}</small><button className="secondary-button" disabled={!selectedUnityObject} onClick={()=>{if(selectedUnityObject){setUnityObjects(items=>items.filter(item=>item.id!==selectedUnityObject.id));setUnitySelectedObjectId('');setUnitySceneRoot('');setUnitySceneFiles([]);setUnityValidationTaskId('');}}}><Trash2 size={12}/> Sil</button></div>
            </aside>
            <main className="unity-scene-view">
              <div className="unity-pane-title"><b>SCENE VIEW</b><span>ORTHOGRAPHIC · GRID</span><label>Orbit <input type="range" min="15" max="75" value={unityViewAngle} onChange={e=>setUnityViewAngle(Number(e.target.value))}/></label></div>
              <div className="unity-canvas">
                <svg viewBox="0 0 640 430" role="img" aria-label="İzometrik 3D sahne önizlemesi">
                  <defs>
                    <linearGradient id="unityBackground" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#182438"/><stop offset="1" stopColor="#0b121f"/></linearGradient>
                    <pattern id="unitySmallGrid" width="22" height="11" patternUnits="userSpaceOnUse"><path d="M 22 0 L 0 11" fill="none" stroke="#52627b" strokeOpacity=".12" strokeWidth=".7"/></pattern>
                  </defs>
                  <rect x="0" y="0" width="640" height="430" fill="url(#unityBackground)"/>
                  <rect x="0" y="0" width="640" height="430" fill="url(#unitySmallGrid)"/>
                  {Array.from({length:13},(_,index)=>index-6).map(n=>{const a=projectUnityPoint(n,0,-6,unityViewAngle);const b=projectUnityPoint(n,0,6,unityViewAngle);return <line key={'gx'+n} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#7185a2" strokeOpacity=".24" strokeWidth="1"/>;})}
                  {Array.from({length:13},(_,index)=>index-6).map(n=>{const a=projectUnityPoint(-6,0,n,unityViewAngle);const b=projectUnityPoint(6,0,n,unityViewAngle);return <line key={'gz'+n} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#7185a2" strokeOpacity=".24" strokeWidth="1"/>;})}
                  <path d="M36 382H604" stroke="#40506a" strokeOpacity=".55"/>
                  {unityObjects.map(object=><UnityObjectGlyph key={object.id} object={object} angle={unityViewAngle} selected={object.id===unitySelectedObjectId} onSelect={()=>setUnitySelectedObjectId(object.id)}/>)}
                  <g transform="translate(38 38)"><circle r="17" fill="#101a29" stroke="#435573"/><path d="M0 -12V12M-12 0H12" stroke="#b3c0d4"/><text x="17" y="-7" fill="#e58c8c" fontSize="8">X</text><text x="3" y="-15" fill="#95d4aa" fontSize="8">Y</text><text x="-17" y="20" fill="#9cbfff" fontSize="8">Z</text></g>
                </svg>
                <div className="unity-canvas-caption">Önizleme koordinatları Unity world units kullanır · Nesneleri seçerek Inspector'dan düzenle</div>
              </div>
              <div className="unity-scene-footer"><span>SCENE OBJECTS <b>{unityObjects.length}</b></span><span>SELECTED <b>{selectedUnityObject?.name||'NONE'}</b></span><span>EDITOR TARGET <b>2022.3 LTS</b></span></div>
            </main>
            <aside className="unity-inspector">
              <div className="unity-pane-title"><b>INSPECTOR</b><small>{selectedUnityObject?.primitive||'NO SELECTION'}</small></div>
              {selectedUnityObject?<div className="unity-inspector-form">
                <label>Object name<input value={selectedUnityObject.name} onChange={e=>updateUnityObject(selectedUnityObject.id,{name:e.target.value})} maxLength={64}/></label>
                <label>Primitive<select value={selectedUnityObject.primitive} onChange={e=>updateUnityObject(selectedUnityObject.id,{primitive:e.target.value as UnityPrimitive})}>{(['Cube','Sphere','Capsule','Cylinder','Plane','Light','Camera'] as UnityPrimitive[]).map(value=><option key={value}>{value}</option>)}</select></label>
                <div className="unity-inspector-section"><b>TRANSFORM · POSITION</b><div className="unity-vector-row">{(['x','y','z'] as const).map(axis=><label key={axis}><small>{axis.toUpperCase()}</small><input type="number" step=".1" value={selectedUnityObject.position[axis]} onChange={e=>updateUnityVector(selectedUnityObject.id,'position',axis,Number(e.target.value))}/></label>)}</div></div>
                <div className="unity-inspector-section"><b>ROTATION · DEGREES</b><div className="unity-vector-row">{(['x','y','z'] as const).map(axis=><label key={axis}><small>{axis.toUpperCase()}</small><input type="number" step="1" value={selectedUnityObject.rotation[axis]} onChange={e=>updateUnityVector(selectedUnityObject.id,'rotation',axis,Number(e.target.value))}/></label>)}</div></div>
                <div className="unity-inspector-section"><b>LOCAL SCALE</b><div className="unity-vector-row">{(['x','y','z'] as const).map(axis=><label key={axis}><small>{axis.toUpperCase()}</small><input type="number" min=".01" max="100" step=".1" value={selectedUnityObject.scale[axis]} onChange={e=>updateUnityVector(selectedUnityObject.id,'scale',axis,Math.max(.01,Math.min(100,Number(e.target.value)||.01)))}/></label>)}</div></div>
                <label className="unity-color-field">Gizmo / material color<input type="color" value={selectedUnityObject.color} onChange={e=>updateUnityObject(selectedUnityObject.id,{color:e.target.value.toUpperCase()})}/></label>
                <small className="unity-inspector-hint">Bu değerler scene.json dosyasına yazılır. Unity Editor importer nesneleri Unity sahnesinde oluşturur.</small>
              </div>:<div className="unity-empty-hint">Düzenlemek için Hierarchy veya Scene View içinden bir nesne seç.</div>}
            </aside>
          </div>
          {unitySceneRoot&&<div className="unity-project-output">
            <div className="unity-project-output-heading"><b><FolderGit2 size={14}/> UNITY PROJECT FILES</b><span>{unitySceneRoot}</span></div>
            <div className="unity-project-files">{unitySceneFiles.map(path=><button key={path} onClick={()=>openUnityProjectFile(path)}>{path.slice((unitySceneRoot+'/').length)}</button>)}</div>
          </div>}
          {unityValidationTaskId&&(()=>{const task=cloudTasks.find(item=>item.id===unityValidationTaskId);return task?<div className="unity-validation-result">
            <div><b>Persistent scene validation</b><span className={'minecraft-task-state '+task.status}>{task.status==='queued'?'Sırada':task.status==='running'?'Çalışıyor':task.status==='completed'?'Geçerli':'Hatalı'}</span></div>
            {task.result&&<p>{task.result.valid===true?'Sahne manifesti ve Unity proje dosyaları geçerli.':'Unity proje dosyalarının düzeltilmesi gerekiyor.'} Nesne: {String(task.result.objectCount??'—')} · Dosya: {String(task.result.checkedFiles??'—')}</p>}
            {Array.isArray(task.result?.errors)&&task.result.errors.length>0&&<pre>{(task.result.errors as string[]).join('\n')}</pre>}
            <button className="secondary-button" onClick={()=>{setSelectedTaskId(task.id);setActive('Görev Yöneticisi');}}>Görev yöneticisinde aç</button>
          </div>:null;})()}
          <div className="unity-runtime-note">
            <span><ShieldCheck size={14}/> SAHNE WORKBENCH HAZIR</span>
            <p>Tarayıcıdaki izometrik görünüm bir sahne önizlemesidir. Sahne JSON'u ve Unity Editor importer'ı üretilebilir; fakat bu sunucuda gerçek Unity Editor, fizik motoru, Play Mode veya GPU build worker henüz bağlı değildir. Dışa aktarılan projeyi Unity Hub'da açıp <b>Paiy → Import Scene JSON & Save Scene</b> menüsünü çalıştır.</p>
          </div>
        </section>}
        {active==='Minecraft Studio'&&<section className="minecraft-workspace">
          <div className="minecraft-heading">
            <div><b><Layers3 size={18}/> Minecraft Studio</b><p>Datapack ve katmanlı harita üret; Fabric mod ve Resource Pack dosyalarını düzenle, doğrula ve oyun içinde test et.</p></div>
            <span className="minecraft-status"><span/> MINECRAFT WORKBENCH</span>
          </div>
          <div className="minecraft-project-bar">
            <label>Proje
              <select value={minecraftProjectId} onChange={e=>{setMinecraftProjectId(e.target.value);setMinecraftPackRoot('');setMinecraftFiles([]);setMinecraftTaskId('');setMinecraftFabricRoot('');setMinecraftFabricFiles([]);setMinecraftFabricTaskId('');setMinecraftResourcePackRoot('');setMinecraftResourcePackTaskId('');setMinecraftMapRoot('');setMinecraftMapFiles([]);setMinecraftMapManifest(null);setMinecraftMapTaskId('');setMinecraftMapTestTaskId('');}}>
                <option value="">Proje seç</option>{projects.map(project=><option key={project.id} value={project.id}>{project.name}</option>)}
              </select>
            </label>
            <div><small>Varsayılan hedef</small><b>Minecraft Java Edition · {minecraftTargetVersion}</b></div>
            <button className="secondary-button" disabled={!minecraftProjectId} onClick={()=>{setChatProjectId(minecraftProjectId);setPrompt('Bu projedeki Minecraft Java datapack için görev sistemi, özel eşya tarifleri ve boss mekanikleri tasarla. Dosya yollarını ve sürüm uyumunu belirterek adım adım üret.');setNotice('AI komuta merkezi Minecraft projesine bağlandı. Sağ panelden görevi gönderebilirsin.');}}><Sparkles size={13}/> AI sohbetini bu projeye bağla</button>
          </div>
          <div className="minecraft-columns">
            <div className="minecraft-form-panel">
              <div className="minecraft-panel-title"><div><Package size={16}/><b>Yeni veri paketi</b></div><small>Java Edition</small></div>
              <label>Paket adı<input value={minecraftPackName} onChange={e=>setMinecraftPackName(e.target.value)} maxLength={80} placeholder="Örn. Kayıp Krallık"/></label>
              <label>Namespace<input value={minecraftNamespace} onChange={e=>setMinecraftNamespace(e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g,''))} maxLength={64} placeholder="paiy_adventure"/></label>
              <label>Açıklama<input value={minecraftDescription} onChange={e=>setMinecraftDescription(e.target.value)} maxLength={256}/></label>
              <div className="minecraft-form-row">
                <label>Minecraft sürümü<input value={minecraftTargetVersion} onChange={e=>setMinecraftTargetVersion(e.target.value)} maxLength={32}/></label>
                <label>Data pack format<input value={minecraftDataPackFormat} onChange={e=>setMinecraftDataPackFormat(e.target.value)} placeholder="121.0"/></label>
              </div>
              <button className="primary-button minecraft-create-button" disabled={minecraftBusy||!minecraftProjectId} onClick={createMinecraftDatapack}><Plus size={14}/>{minecraftBusy?'İşleniyor…':'Datapack iskeletini oluştur'}</button>
              <small className="minecraft-hint">Varsayılan 26.3 / 121.0. Başka Minecraft sürümleri için hedef sürüm ve formatı birlikte değiştir.</small>
            </div>
            <div className="minecraft-pack-panel">
              <div className="minecraft-panel-title"><div><FileCheck size={16}/><b>Proje datapack dosyaları</b></div><small>{minecraftFiles.length} DOSYA</small></div>
              {minecraftPackRoot?<><div className="minecraft-pack-root"><small>AKTİF PAKET KLASÖRÜ</small><b>{minecraftPackRoot}</b></div>
                <div className="minecraft-file-list">{minecraftFiles.map(path=><div className="minecraft-file-row" key={path}><span>{path.slice((minecraftPackRoot+'/').length)}</span><button className="secondary-button" onClick={()=>openMinecraftFile(path)}>IDE'de aç</button></div>)}</div>
                <div className="minecraft-actions">
                  <button className="secondary-button" disabled={minecraftBusy} onClick={validateMinecraftDatapack}><FileCheck size={13}/> Datapack doğrula</button>
                  <button className="primary-button" disabled={minecraftBusy} onClick={downloadMinecraftDatapack}><Download size={13}/> ZIP indir</button>
                </div>
              </>:<div className="minecraft-empty"><Package size={23}/><b>Henüz datapack yok</b><small>Soldaki formdan bir veri paketi oluştur. Dosyalar proje deposuna sürüm geçmişiyle kaydedilir.</small></div>}
            </div>
          </div>
          <section className="minecraft-fabric-panel minecraft-map-panel">
            <div className="minecraft-panel-title"><div><Layers3 size={16}/><b>Katmanlı Harita / Dünya Planlayıcı</b></div><small>JAVA DATAPACK · OYUN TESTİ</small></div>
            <div className="minecraft-map-grid">
              <div className="minecraft-fabric-form">
                <label>Harita adı<input value={minecraftMapName} onChange={e=>setMinecraftMapName(e.target.value)} maxLength={80}/></label>
                <label>Namespace<input value={minecraftMapNamespace} onChange={e=>setMinecraftMapNamespace(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g,''))} maxLength={48}/></label>
                <label>Açıklama<input value={minecraftMapDescription} onChange={e=>setMinecraftMapDescription(e.target.value)} maxLength={256}/></label>
                <label>Blok paleti (JSON)<textarea className="minecraft-map-textarea minecraft-map-palette" value={minecraftMapPalette} onChange={e=>{setMinecraftMapPalette(e.target.value);setMinecraftMapRoot('');setMinecraftMapFiles([]);setMinecraftMapManifest(null);setMinecraftMapTaskId('');setMinecraftMapTestTaskId('');}} spellCheck={false}/><small>S=stone, G=grass_block, W=oak_planks. Yalnızca minecraft: blok kimlikleri.</small></label>
                <label>Harita katmanları<textarea className="minecraft-map-textarea" value={minecraftMapLayers} onChange={e=>{setMinecraftMapLayers(e.target.value);setMinecraftMapRoot('');setMinecraftMapFiles([]);setMinecraftMapManifest(null);setMinecraftMapTaskId('');setMinecraftMapTestTaskId('');}} spellCheck={false}/><small>Satır genişlikleri eşit olmalı. Boş satır yeni yükseklik katmanı açar. . hücresi dünyadaki mevcut bloğu değiştirmez.</small></label>
                <div className="minecraft-fabric-actions">
                  <button className="secondary-button" disabled={minecraftBusy||!minecraftProjectId} onClick={createMinecraftMapProject}><Plus size={13}/> Harita planı üret</button>
                  <button className="primary-button" disabled={minecraftBusy||!minecraftMapRoot} onClick={validateMinecraftMapProject}><FileCheck size={13}/> Planı doğrula</button>
                  <button className="secondary-button" disabled={minecraftBusy||!minecraftMapRoot} onClick={downloadMinecraftMapZip}><Download size={13}/> ZIP indir</button>
                </div>
              </div>
              <div className="minecraft-fabric-files">
                <div className="minecraft-voxel-editor">
                  <div className="minecraft-voxel-heading"><b>İzometrik 3D dünya önizlemesi</b><small>{minecraftVoxelLayers[0]?.[0]?.length||0} × {minecraftVoxelLayers[0]?.length||0} · {minecraftVoxelLayerCount} KATMAN</small></div>
                  <MinecraftVoxelPreview layersText={minecraftMapLayers} palette={minecraftVoxelPalette} selectedLayer={minecraftVoxelSafeLayer} selectedCell={minecraftMapSelectedCell} onCellSelect={setMinecraftMapSelectedCell}/>
                  <div className="minecraft-voxel-controls">
                    <label>Yükseklik katmanı<select value={minecraftVoxelSafeLayer} onChange={e=>setMinecraftMapSelectedLayer(Number(e.target.value))}>{minecraftVoxelLayers.map((_,index)=><option key={index} value={index}>Katman {index+1}{index===0?' · zemin':''}</option>)}</select></label>
                    <label>Blok türü<select value={minecraftVoxelSelectedSymbol} onChange={e=>setMinecraftMapSelectedSymbol(e.target.value)}>{minecraftVoxelSymbols.map(symbol=><option key={symbol} value={symbol}>{symbol} · {minecraftVoxelPalette[symbol].replace('minecraft:','')}</option>)}</select></label>
                    <span className="minecraft-voxel-coordinate">Seçili hücre: {minecraftMapSelectedCell?'X '+minecraftMapSelectedCell.x+' / Z '+minecraftMapSelectedCell.z:'—'}</span>
                    <button className="secondary-button" disabled={!minecraftMapSelectedCell||!minecraftVoxelSelectedSymbol} onClick={()=>editMinecraftMapCell(minecraftVoxelSelectedSymbol)}>Bloğu yerleştir</button>
                    <button className="secondary-button" disabled={!minecraftMapSelectedCell} onClick={()=>editMinecraftMapCell('.')}>Plan hücresini sil</button>
                  </div>
                  <small className="minecraft-hint">Bir hücreye tıklayıp katman ve blok seçerek düzenle. . boş hücredir; oyun dünyasındaki mevcut blokları silmez. 32×32 × 8 sınırı korunur.</small>
                </div>
                {minecraftMapRoot?<><div className="minecraft-pack-root"><small>AKTİF HARİTA DATAPACK</small><b>{minecraftMapRoot}</b></div>
                  {minecraftMapManifest&&<div className="minecraft-map-stats">
                    <span><b>{minecraftMapManifest.width}×{minecraftMapManifest.depth}</b><small>GENİŞLİK × DERİNLİK</small></span>
                    <span><b>{minecraftMapManifest.layerCount}</b><small>YÜKSEKLİK KATMANI</small></span>
                    <span><b>{minecraftMapManifest.buildCommands}</b><small>YERLEŞTİRME KOMUTU</small></span>
                    <span><b>{minecraftMapManifest.probe.block}</b><small>OYUN İÇİ TEST BLOĞU</small></span>
                  </div>}
                  <div className="minecraft-file-list">{minecraftMapFiles.map(path=><div className="minecraft-file-row" key={path}><span>{path.slice((minecraftMapRoot+'/').length)}</span><button className="secondary-button" onClick={()=>openMinecraftFile(path)}>IDE'de aç</button></div>)}</div>
                </>:<div className="minecraft-empty"><Layers3 size={23}/><b>Henüz katmanlı harita yok</b><small>Blok paletini ve 2D katmanları tanımla. Paiy bunları gerçek Minecraft Java datapack haritasına dönüştürür.</small></div>}
              </div>
            </div>
            {minecraftMapTaskId&&(()=>{const task=cloudTasks.find(item=>item.id===minecraftMapTaskId);return task?<div className="minecraft-fabric-result">
              <div><b>Harita statik doğrulama</b><span className={'minecraft-task-state '+task.status}>{task.status==='queued'?'Sırada':task.status==='running'?'Çalışıyor':task.status==='completed'?'Geçerli':'Hatalı'}</span></div>
              {task.result&&<p>{task.result.valid===true?'Katmanlar, palet ve komut sınırları geçerli.':'Harita planını düzeltmen gerekiyor.'} Denetlenen dosya: {String(task.result.checkedFiles??'—')}</p>}
              {Array.isArray(task.result?.errors)&&task.result.errors.length>0&&<pre>{(task.result.errors as string[]).join('\n')}</pre>}
              <button className="secondary-button" onClick={()=>{setSelectedTaskId(task.id);setActive('Görev Yöneticisi');}}>Görev yöneticisinde aç</button>
            </div>:null;})()}
            <label className="minecraft-eula-consent"><input type="checkbox" checked={minecraftEulaAccepted} onChange={e=>setMinecraftEulaAccepted(e.target.checked)}/><span>Gerçek sunucu testi için Minecraft EULA koşullarını okudum ve kabul ediyorum. <a href="https://www.minecraft.net/eula" target="_blank" rel="noreferrer">Resmî Minecraft EULA</a></span></label>
            <div className="minecraft-fabric-actions"><button className="primary-button" disabled={minecraftBusy||!minecraftProjectId||!minecraftMapRoot||!minecraftEulaAccepted||!!cloudTasks.find(task=>task.id===minecraftMapTestTaskId&&['queued','running'].includes(task.status))} onClick={testMinecraftMapInGame}><ShieldCheck size={13}/> Gerçek Minecraft dünyasında test et</button></div>
            {minecraftMapTestTaskId&&(()=>{const task=cloudTasks.find(item=>item.id===minecraftMapTestTaskId);return task?<div className="minecraft-fabric-result minecraft-server-test-result">
              <div><b>Gerçek dünya yerleştirme testi</b><span className={'minecraft-task-state '+task.status}>{task.status==='queued'?'Sırada':task.status==='running'?'Dünya / istemci çalışıyor':task.status==='completed'?'Başarılı':'Başarısız'}</span></div>
              {task.error&&<p>{task.error}</p>}
              {task.result?.test&&<div className="minecraft-test-checks">{([
                ['Sunucu başladı',task.result.test.serverStarted],
                ['Test istemcisi bağlandı',task.result.test.clientConnected],
                ['Dünyaya spawn oldu',task.result.test.clientSpawned],
                ['Harita bloğu yerleştirildi ve okundu',task.result.test.mapBlockVerified],
              ] as [string,boolean|undefined][]).map(([label,passed])=><span className={passed?'passed':'failed'} key={label}>{passed?'✓':'✕'} {label}</span>)}</div>}
              {task.result?.test?.mapBlockName&&<p>Okunan blok: <code>{task.result.test.mapBlockName}</code> · Beklenen: <code>{task.result.test.mapExpectedBlock}</code></p>}
              {task.result?.reportArtifact&&<div className="minecraft-artifact-row"><div><b>{task.result.reportArtifact.fileName}</b><small>{(task.result.reportArtifact.sizeBytes/1024).toFixed(1)} KB · Sunucu ve istemci logları</small></div><a className="primary-button" href={API+'/api/tasks/'+task.id+'/artifacts/'+task.result.reportArtifact.id} download={task.result.reportArtifact.fileName}><Download size={13}/> Test raporunu indir</a></div>}
              <button className="secondary-button" onClick={()=>{setSelectedTaskId(task.id);setActive('Görev Yöneticisi');}}>Görev yöneticisinde aç</button>
            </div>:null;})()}
            <small className="minecraft-hint">Test sunucusu geçicidir ve EULA onayıyla açılır. Sunucu ve istemci izole özel ağda çalışır; grafik görüntü akışı bu aşamada yoktur.</small>
          </section>
<section className="minecraft-fabric-panel">
            <div className="minecraft-panel-title"><div><Package size={16}/><b>Fabric mod geliştirme</b></div><small>MINECRAFT 26.3 · JAVA 25</small></div>
            <div className="minecraft-fabric-grid">
              <div className="minecraft-fabric-form">
                <label>Mod adı<input value={minecraftFabricName} onChange={e=>setMinecraftFabricName(e.target.value)} maxLength={80} placeholder="Paiy Macera Modu"/></label>
                <label>Mod ID<input value={minecraftFabricModId} onChange={e=>setMinecraftFabricModId(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g,''))} maxLength={64} placeholder="paiy_adventure"/></label>
                <label>Açıklama<input value={minecraftFabricDescription} onChange={e=>setMinecraftFabricDescription(e.target.value)} maxLength={256}/></label>
                <div className="minecraft-fabric-weapon-grid">
                  <label>Kılıç malzemesi<select value={minecraftFabricSwordMaterial} onChange={e=>setMinecraftFabricSwordMaterial(e.target.value as 'WOOD'|'STONE'|'COPPER'|'IRON'|'GOLD'|'DIAMOND'|'NETHERITE')}>
                    <option value="WOOD">Ahşap</option><option value="STONE">Taş</option><option value="COPPER">Bakır</option><option value="IRON">Demir</option><option value="GOLD">Altın</option><option value="DIAMOND">Elmas</option><option value="NETHERITE">Netherit</option>
                  </select></label>
                  <label>Ek saldırı hasarı<input type="number" min="0" max="20" step="0.1" value={minecraftFabricSwordAttackDamage} onChange={e=>setMinecraftFabricSwordAttackDamage(Number(e.target.value))}/></label>
                  <label>Saldırı hızı<input type="number" min="-4" max="4" step="0.1" value={minecraftFabricSwordAttackSpeed} onChange={e=>setMinecraftFabricSwordAttackSpeed(Number(e.target.value))}/></label>
                  <label>Dayanıklılık <small>(boş = malzeme varsayılanı)</small><input type="number" min="1" max="100000" step="1" value={minecraftFabricSwordDurability} onChange={e=>setMinecraftFabricSwordDurability(e.target.value)} placeholder="Örn. 2500"/></label>
                </div>
                <div className="minecraft-fabric-actions">
                  <button className="secondary-button" disabled={minecraftBusy||!minecraftProjectId} onClick={createMinecraftFabricProject}><Plus size={13}/> Fabric projesi oluştur</button>
                  <button className="primary-button" disabled={minecraftBusy||!minecraftProjectId||!minecraftFabricRoot||!!cloudTasks.find(task=>task.id===minecraftFabricTaskId&&['queued','running'].includes(task.status))} onClick={buildMinecraftFabricMod}><Terminal size={13}/>{cloudTasks.find(task=>task.id===minecraftFabricTaskId&&['queued','running'].includes(task.status))?'Derleniyor…':'Gradle ile JAR oluştur'}</button>
                </div>
                <small className="minecraft-hint">Kılıç ayarları <code>src/main/resources/paiy/fabric-sword.json</code> dosyasına kaydedilir. Sonraki Gradle build bu dosyadan kayıt kodunu yeniden üretir. Proje build.gradle, buildSrc ve annotation processor kodları yürütülmez.</small>
                <label className="minecraft-eula-consent">
                  <input type="checkbox" checked={minecraftEulaAccepted} onChange={e=>setMinecraftEulaAccepted(e.target.checked)}/>
                  <span>Minecraft EULA koşullarını okudum ve kabul ediyorum. <a href="https://www.minecraft.net/eula" target="_blank" rel="noreferrer">Resmî Minecraft EULA</a></span>
                </label>
                <div className="minecraft-fabric-actions">
                  <button className="primary-button" disabled={minecraftBusy||!minecraftProjectId||!minecraftFabricRoot||!minecraftEulaAccepted||!!cloudTasks.find(task=>task.id===minecraftFabricTestTaskId&&['queued','running'].includes(task.status))} onClick={testMinecraftFabricServer}><ShieldCheck size={13}/> Gerçek sunucu / istemci testi</button>
                </div>
                <small className="minecraft-hint">Bu işlem yalnızca onayından sonra geçici Fabric 26.3 sunucusu açar; otomatik test istemcisi bağlanır, dünyaya spawn olur ve Paiy kılıcının kayıtlı olduğunu kontrol eder. Grafik oyun penceresi / canlı görüntü aktarımı bu aşamada yoktur.</small>

              </div>
              <div className="minecraft-fabric-files">
                {minecraftFabricRoot?<><div className="minecraft-pack-root"><small>AKTİF FABRIC MOD</small><b>{minecraftFabricRoot}</b></div>
                  <div className="minecraft-file-list">{minecraftFabricFiles.map(path=><div className="minecraft-file-row" key={path}><span>{path.slice((minecraftFabricRoot+'/').length)}</span><button className="secondary-button" onClick={()=>openMinecraftFile(path)}>IDE'de aç</button></div>)}</div>
                  <small className="minecraft-hint">Loader 0.20.1 · Loom 1.19-SNAPSHOT · Fabric API 0.169.0+26.3</small>
                </>:<div className="minecraft-empty"><Package size={23}/><b>Henüz Fabric mod projesi yok</b><small>Bir mod adı ve ID belirle. Paiy başlangıç Java sınıfını, fabric.mod.json ve Gradle yapılandırmasını oluşturacak.</small></div>}
              </div>
            </div>
            {minecraftFabricTestTaskId&&(()=>{const task=cloudTasks.find(item=>item.id===minecraftFabricTestTaskId);return task?<div className="minecraft-fabric-result minecraft-server-test-result">
              <div><b>Gerçek Minecraft sunucu / istemci testi</b><span className={'minecraft-task-state '+task.status}>{task.status==='queued'?'Sırada':task.status==='running'?'Sunucu / istemci çalışıyor':task.status==='completed'?(task.result?.test?.passed?'Test başarılı':'Test tamamlandı'):'Test başarısız'}</span></div>
              {task.error&&<p>{task.error}</p>}
              {task.result?.test&&<div className="minecraft-test-checks">
                {([
                  ['Sunucu başladı',task.result.test.serverStarted],
                  ['Mod yüklendi',task.result.test.modLoaded],
                  ['Test istemcisi kuruldu',task.result.test.clientInstalled],
                  ['İstemci bağlandı',task.result.test.clientConnected],
                  ['Dünyaya spawn oldu',task.result.test.clientSpawned],
                  ['Özel kılıç kaydı bulundu',task.result.test.customItemRegistered],
                ] as [string,boolean|undefined][]).map(([label,passed])=><span className={passed?'passed':'failed'} key={label}>{passed?'✓':'✕'} {label}</span>)}
              </div>}
              {task.result?.reportArtifact&&<div className="minecraft-artifact-row"><div><b>{task.result.reportArtifact.fileName}</b><small>{(task.result.reportArtifact.sizeBytes/1024).toFixed(1)} KB · Sunucu ve istemci logları</small></div><a className="primary-button" href={API+'/api/tasks/'+task.id+'/artifacts/'+task.result.reportArtifact.id} download={task.result.reportArtifact.fileName}><Download size={13}/> Test raporunu indir</a></div>}
              {task.result?.artifact&&<div className="minecraft-artifact-row"><div><b>{task.result.artifact.fileName}</b><small>{(task.result.artifact.sizeBytes/1024/1024).toFixed(2)} MB · SHA-256 {task.result.artifact.sha256.slice(0,16)}…</small></div><a className="secondary-button" href={API+'/api/tasks/'+task.id+'/artifacts/'+task.result.artifact.id} download={task.result.artifact.fileName}><Download size={13}/> Test edilen JAR</a></div>}
              {typeof task.result?.stdout==='string'&&<details className="minecraft-build-log"><summary>Fabric derleme çıktısını görüntüle</summary><pre>{task.result.stdout}</pre></details>}
              <button className="secondary-button" onClick={()=>{setSelectedTaskId(task.id);setActive('Görev Yöneticisi');}}>Görev yöneticisinde aç</button>
            </div>:null;})()}
            {minecraftFabricTaskId&&(()=>{const task=cloudTasks.find(item=>item.id===minecraftFabricTaskId);return task?<div className="minecraft-fabric-result">
              <div><b>Son Fabric derlemesi</b><span className={'minecraft-task-state '+task.status}>{task.status==='queued'?'Sırada':task.status==='running'?'Gradle çalışıyor':task.status==='completed'?'JAR hazır':task.status==='failed'?'Derleme hatası':task.status}</span></div>
              {task.error&&<p>{task.error}</p>}
              {task.result?.artifact&&<div className="minecraft-artifact-row"><div><b>{task.result.artifact.fileName}</b><small>{(task.result.artifact.sizeBytes/1024/1024).toFixed(2)} MB · SHA-256 {task.result.artifact.sha256.slice(0,16)}…</small></div><a className="primary-button" href={API+'/api/tasks/'+task.id+'/artifacts/'+task.result.artifact.id} download={task.result.artifact.fileName}><Download size={13}/> JAR indir</a></div>}
              {typeof task.result?.stdout==='string'&&<details className="minecraft-build-log"><summary>Gradle çıktısını görüntüle</summary><pre>{task.result.stdout}</pre></details>}
              <button className="secondary-button" onClick={()=>{setSelectedTaskId(task.id);setActive('Görev Yöneticisi');}}>Görev yöneticisinde aç</button>
            </div>:null;})()}
          </section>
          <section className="minecraft-fabric-panel">
            <div className="minecraft-panel-title"><div><Package size={16}/><b>Resource Pack / Texture Studio</b></div><small>MINECRAFT 26.3 · FORMAT 97.1</small></div>
            <div className="minecraft-fabric-grid">
              <div className="minecraft-fabric-form">
                <label>Paket adı<input value={minecraftResourcePackName} onChange={e=>setMinecraftResourcePackName(e.target.value)} maxLength={80} placeholder="Paiy Macera Kaynak Paketi"/></label>
                <label>Namespace<input value={minecraftResourceNamespace} onChange={e=>setMinecraftResourceNamespace(e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g,''))} maxLength={64} placeholder="paiy_adventure"/></label>
                <label>Açıklama<input value={minecraftResourceDescription} onChange={e=>setMinecraftResourceDescription(e.target.value)} maxLength={256}/></label>
                <div className="minecraft-fabric-actions">
                  <button className="secondary-button" disabled={minecraftBusy||!minecraftProjectId} onClick={createMinecraftResourcePack}><Plus size={13}/> Resource Pack oluştur</button>
                  <button className="primary-button" disabled={minecraftBusy||!minecraftResourcePackRoot} onClick={validateMinecraftResourcePack}><FileCheck size={13}/> Doğrula</button>
                  <button className="secondary-button" disabled={minecraftBusy||!minecraftResourcePackRoot} onClick={downloadMinecraftResourcePack}><Download size={13}/> ZIP indir</button>
                </div>
                <small className="minecraft-hint">97.1 formatı, item modeli, dil dosyası ve 16×16 PNG texture kontrol edilir; ZIP kökünde doğrudan pack.mcmeta bulunur.</small>
              </div>
              <div className="minecraft-fabric-files">
                {minecraftResourcePackRoot?<><div className="minecraft-pack-root"><small>AKTİF RESOURCE PACK</small><b>{minecraftResourcePackRoot}</b></div>
                  <div className="minecraft-resource-assets"><span>pack.mcmeta</span><span>items/paiy_sword.json</span><span>models/item/paiy_sword.json</span><span>textures/item/paiy_sword.png</span><span>lang/en_us.json</span></div>
                </>:<div className="minecraft-empty"><Package size={23}/><b>Henüz Resource Pack yok</b><small>Başlangıç paketi Paiy kılıcının görünümünü, item modelini ve İngilizce adını taşır.</small></div>}
              </div>
            </div>
            {minecraftResourcePackTaskId&&(()=>{const task=cloudTasks.find(item=>item.id===minecraftResourcePackTaskId);return task?<div className="minecraft-fabric-result">
              <div><b>Son Resource Pack doğrulaması</b><span className={'minecraft-task-state '+task.status}>{task.status==='queued'?'Sırada':task.status==='running'?'Çalışıyor':task.status==='completed'?'Geçerli':task.status==='failed'?'Hatalı':task.status}</span></div>
              {task.result&&<p>{task.result.valid===true?'Resource Pack yapısı geçerli.':'Doğrulama tamamlandı; sonuçları incele.'} Denetlenen dosya: {String(task.result.checkedFiles??'—')}</p>}
              {Array.isArray(task.result?.errors)&&task.result.errors.length>0&&<pre>{(task.result.errors as string[]).join('\\n')}</pre>}
              <button className="secondary-button" onClick={()=>{setSelectedTaskId(task.id);setActive('Görev Yöneticisi');}}>Görev yöneticisinde aç</button>
            </div>:null;})()}
          </section>
          {minecraftTaskId&&(()=>{const task=cloudTasks.find(item=>item.id===minecraftTaskId);return task?<div className="minecraft-validation-card"><div><b>Son doğrulama görevi</b><span className={'minecraft-task-state '+task.status}>{task.status==='queued'?'Sırada':task.status==='running'?'Çalışıyor':task.status==='completed'?'Başarılı':task.status==='failed'?'Hatalı':task.status}</span></div>{task.result&&<><p>{task.result.valid===true?'Datapack yapısı geçerli.':'Doğrulama tamamlandı; sonuçları incele.'} Denetlenen dosya: {String(task.result.checkedFiles??'—')}</p>{Array.isArray(task.result.errors)&&task.result.errors.length>0&&<pre>{(task.result.errors as string[]).join('\n')}</pre>}{Array.isArray(task.result.warnings)&&task.result.warnings.length>0&&<small>Uyarılar: {(task.result.warnings as string[]).join(' · ')}</small>}</>}<button className="secondary-button" onClick={()=>{setSelectedTaskId(task.id);setActive('Görev Yöneticisi');}}>Görev loglarını aç</button></div>:null;})()}
          <div className="minecraft-capability-note">
            <div><ShieldCheck size={17}/><b>Şu an çalışan kapsam</b></div>
            <p>Datapack ve Resource Pack dosya ağaçları, JSON/PNG metadata kontrolleri, sürümlü kayıt, ZIP dışa aktarma ve kalıcı doğrulama görevleri; ayrıca Fabric JAR derlemesi çalışır.</p>
            <div className="minecraft-capability-grid"><span>Çalışıyor: Datapack + Resource Pack ZIP</span><span>Çalışıyor: Fabric mod JAR derleme</span><span>Sonraki: NeoForge / Paper plugin</span><span>Sonraki: Harita / schematic editörü + gerçek oyun testi</span></div>
            <small>Bu doğrulama gerçek Minecraft istemcisini açmaz. Oyunda yükleme, oynama, boss/eşya davranışı ve performans testi için ayrı sunucu/istemci worker bağlantısı gereklidir.</small>
          </div>
        </section>}
        {active==='Game Studio'&&<section className="game-workspace">
          <div className="ide-toolbar">
            <div><b><Gamepad2 size={16}/> Game Studio</b><small>Tarayıcıda çalışan 2D oyun · Play/Test · FPS ve hata günlüğü</small></div>
            <select aria-label="Oyun projesi" value={gameProjectId} onChange={e=>setGameProjectId(e.target.value)}><option value="">Proje seç</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <select aria-label="Oyun şablonu" value={gameTemplate} onChange={e=>setGameTemplate(e.target.value as 'platformer'|'topdown')}><option value="platformer">2D Platform</option><option value="topdown">Yukarıdan Görünümlü Macera</option></select>
            <button className="secondary-button" disabled={gameBusy||!gameProjectId} onClick={()=>{if(window.confirm('index.html, style.css ve game.js dosyaları seçili projede yazılacak/güncellenecek. Devam edilsin mi?'))createGameFromTemplate();}}>Şablon oluştur</button>
            <button className="primary-button" disabled={!gameProjectId} onClick={()=>setGamePlayKey(k=>k+1)}>Play / Test ▶</button>
            <button className="secondary-button" disabled={!gameProjectId} onClick={()=>{setIdeProjectId(gameProjectId);setIdePath('game.js');fetch(API+'/api/projects/'+gameProjectId+'/files',{credentials:'include'}).then(r=>r.json()).then(d=>{const files=(d.files||[]) as {path:string;content:string}[];setIdeFiles(files.map(f=>f.path));const f=files.find(x=>x.path==='game.js');if(f)setIdeCode(f.content);setActive('IDE Studio');});}}>Kodu IDE'de düzenle ↗</button>
          </div>
          {gameProjectId&&<div className="game-ai-panel"><div><b><Sparkles size={14}/> AI ile oyunu geliştir</b><small>Değişiklik önce taslak olarak gelir; onaylamadan dosyalar değişmez.</small></div>
            <select aria-label="AI bağlantısı" value={gameConnectionId} onChange={e=>setGameConnectionId(e.target.value)}><option value="">AI bağlantısı seç</option>{aiConnections.map(c=><option key={c.id} value={c.id}>{c.label} · {c.model}</option>)}</select>
            <textarea value={gameInstruction} maxLength={1500} placeholder="Örn: Zıplayınca çift zıplama ekle ve düşman olarak gezen bir slime ekle." onChange={e=>setGameInstruction(e.target.value)}/>
            <button className="primary-button" disabled={gameAiBusy||!gameConnectionId||gameInstruction.trim().length<3} onClick={requestGameEdit}>{gameAiBusy?'AI çalışıyor…':'Taslak oluştur'}</button>
            {!aiConnections.length&&<small>Önce AI Yönetim Merkezi'nden bir AI bağlantısı ekle.</small>}
            {gameProposals.slice(0,5).map(proposal=><article className="error-proposal" key={proposal.id}><div className="error-proposal-top"><b>{proposal.summary.replace('[Oyun] ','')}</b><span className={'proposal-status '+proposal.status}>{proposal.status==='pending'?'Onay bekliyor':proposal.status==='approved'?'Uygulandı':proposal.status==='stale'?'Eski dosya sürümü':'Reddedildi'}</span></div>{proposal.changes.map(change=><details key={change.path}><summary>{change.path}</summary><div className="proposal-diff"><div><b>ÖNCE</b><pre>{change.before}</pre></div><div><b>ÖNERİLEN</b><pre>{change.after}</pre></div></div></details>)}{proposal.status==='pending'&&<div className="proposal-actions"><button className="secondary-button" disabled={gameAiBusy} onClick={()=>decideGameProposal(proposal,'reject')}>Reddet</button><button className="primary-button" disabled={gameAiBusy} onClick={()=>decideGameProposal(proposal,'approve')}><ShieldCheck size={13}/> Onayla ve oyna</button></div>}</article>)}
          </div>}
          {gameProjectId?<Suspense fallback={<div className="ide-editor-loading">Oyun yükleniyor…</div>}><LivePreview api={API} projectId={gameProjectId} entry="index.html" refreshKey={gamePlayKey} telemetry/></Suspense>:<div className="project-hub-empty"><b>Bir proje seç</b><small>Şablonu oluşturduktan sonra oyun burada anında oynanır. Oyun izole bir sandbox iframe içinde çalışır.</small></div>}
          <div className="ide-safety">Şu an: tarayıcı tabanlı 2D oyunlar (HTML5 Canvas/JS). Unity/Godot motor yürütücüleri ve 3D henüz yok.</div>
        </section>}
        <section className="architecture-note"><div className="note-icon"><ShieldCheck size={19}/></div><div><b>Çalışma alanı · Proje yönetimi etkin</b><p>Hesap ve proje kayıtları sunucuda. AI bağlantıları ve izole Node/Python kod çalıştırma etkin; diğer stüdyo motorları aşamalı olarak eklenecek.</p></div><span className="version">v0.1.0</span></section>
        <section className="section"><div className="section-title"><div><h2>Geliştirme stüdyoları</h2><p>İhtiyacına uygun çalışma ortamını seç.</p></div><span>{filtered.length} STÜDYO</span></div>
          <div className="studio-grid">{filtered.map(studio => <button key={studio.name} className="studio-card" onClick={() => setActive(studio.name)}><div className="studio-card-top"><span className="studio-icon"><studio.icon size={20}/></span><small>{studio.tag}</small></div><h3>{studio.name}</h3><p>{studio.desc}</p><div className="studio-open">Çalışma alanını aç <span>↗</span></div></button>)}</div>
        </section>
        <div className="bottom-grid">
          <section className="panel"><div className="panel-heading"><div><h3>Projelerim</h3><p>Hesabına bağlı sunucu kayıtları.</p></div><button className="subtle-button" onClick={createProject}>Yeni proje</button></div>{projectError&&<div className="project-error">{projectError}</div>}{projects.length===0?<div className="empty"><span className="empty-icon"><FolderGit2 size={22}/></span><b>Henüz proje yok</b><p>İlk projen sunucuya kaydedilecek.</p><button className="secondary-button" onClick={createProject} disabled={projectBusy}><Plus size={15}/> Proje oluştur</button></div>:<div className="project-list">{projects.slice(0,6).map(p=><div className="project-entry" key={p.id}><span className="empty-icon"><FolderGit2 size={18}/></span><div><b>{p.name}</b><small>{p.githubOwner&&p.githubRepo?p.githubOwner+'/'+p.githubRepo:p.description||'Açıklama eklenmemiş'}</small></div><time>{new Date(p.createdAt).toLocaleDateString('tr-TR')}</time>{p.githubAccountId&&<button className="secondary-button project-push-button" disabled={githubBusy} onClick={()=>pushGithubProject(p)}>GitHub'a gönder</button>}<button className="secondary-button project-delete-button" disabled={projectBusy} onClick={()=>deleteProject(p)} aria-label={p.name+' projesini sil'}><Trash2 size={13}/> Sil</button></div>)}</div>}</section>
          <section className="panel"><div className="panel-heading"><div><h3>Bulut görevleri</h3><p>Bilgisayarından bağımsız çalışan işler.</p></div><Cpu size={18} className="panel-accent"/></div>{cloudTasks.length===0?<div className="infra-hint"><Zap size={14}/> Henüz arka plan görevi yok.</div>:cloudTasks.slice(0,6).map(t=><div className="task-row" key={t.id}><span className={'task-dot '+(t.status==='completed'?'':'pending')}/><span>{t.projectName} · {t.kind}</span><small>{t.status} · %{t.progress??0}</small>{(t.status==='running'||t.status==='queued')&&<div className="task-progress"><span style={{width:Math.max(0,Math.min(100,t.progress??0))+'%'}}/></div>}<div className="task-row-actions"><details className="task-result"><summary>Loglar ({taskLogs[t.id]?.length??'?'})</summary><button className="secondary-button task-log-load" onClick={()=>loadTaskLogs(t.id)}>Logları yenile</button><pre>{(taskLogs[t.id]||[]).map(log=>'['+new Date(log.createdAt).toLocaleTimeString('tr-TR')+'] '+log.level.toUpperCase()+' '+log.message).join('\\n')||'Henüz log yok veya yüklenmedi.'}</pre></details>{t.result&&<details className="task-result"><summary>Sonucu aç</summary><pre>{JSON.stringify(t.result,null,2)}</pre></details>}{(t.status==='failed'||t.status==='queue_error')&&<button className="secondary-button task-retry-button" onClick={()=>retryCloudTask(t)}><RotateCcw size={12}/> Yeniden kuyruğa al</button>}</div></div>)}</section>
        </div>
        <footer>DEV PLATFORM <span>·</span> İlk geliştirme sürümü <span>·</span> <a href="https://github.com/depo0749/Paiy" target="_blank" rel="noreferrer">Kaynak kod</a></footer>
      </div>
    </main>
    <aside className="ai-panel"><div className="ai-header"><div><div className="ai-heading"><span><Sparkles size={15}/></span><b>AI Komuta Merkezi</b></div><small>PROJE ASİSTANI</small></div><button className="icon-button" onClick={() => setNotice('AI paneli ayarları bağlantı servisiyle birlikte eklenecek.')} aria-label="AI ayarları"><Settings2 size={17}/></button></div>
      <div className="project-context"><span/><select aria-label="Sohbet projesi" value={chatProjectId} onChange={e=>setChatProjectId(e.target.value)}><option value="">Genel sohbet (projeye kaydetme)</option>{projects.map(project=><option key={project.id} value={project.id}>{project.name}</option>)}</select><ChevronDown size={13}/></div><div className="provider-label">AI BAĞLANTILARI <span>{aiConnections.length} BAĞLI</span></div>
      <div className="no-providers">{aiConnections.length===0?<><Bot size={21}/><b>Henüz AI bağlı değil</b><p>OpenAI, Anthropic, Google veya uyumlu API sağlayıcısı ekleyebilirsin.</p></>:aiConnections.map(c=><button type="button" className={'provider-item '+(selectedAIConnectionIds.includes(c.id)?'provider-selected':'')} key={c.id} onClick={()=>toggleAISelection(c.id)} aria-pressed={selectedAIConnectionIds.includes(c.id)}><span className="provider-status"/><div><b>{c.label}</b><small>{c.provider} · {c.model}</small></div><small>{selectedAIConnectionIds.includes(c.id)?'Seçili':'Seç'}</small></button>)}<button className="secondary-button" onClick={addAIConnection} disabled={aiBusy}><Plus size={14}/> AI bağlantısı ekle</button></div>
      <div className="chat-history"><div className="chat-label">PROJE SOHBETİ {chatProjectId?'· KAYDEDİLİYOR':'· YALNIZCA BU OTURUM'}</div>{messages.map((message,index)=><div className="message" key={message.id||index}><span className="message-avatar">{message.role==='assistant'?<Sparkles size={13}/>: 'U'}</span><div><b>{message.role==='assistant'?'DEV Asistan':'Sen'}</b><p>{message.content}</p></div></div>)}</div>
      <div className="composer"><textarea value={prompt} onChange={e => setPrompt(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} placeholder="Bir görev tanımla..."/><div className="composer-actions"><span><Terminal size={13}/> {selectedAIConnectionIds.length+' AI seçili'}</span><select aria-label="AI görev modu" value={aiWorkflowMode} onChange={e=>setAiWorkflowMode(e.target.value as AIWorkflowMode)}><option value="single">Tek AI</option><option value="parallel">Paralel</option><option value="compare">Karşılaştır</option><option value="team">Ekip modu</option></select><button disabled={!prompt.trim()||aiBusy} onClick={send}>{aiBusy?'Yanıt bekleniyor…':'Gönder ↑'}</button><button className="queue-button" disabled={!prompt.trim()||queueBusy} onClick={queueAI}>{queueBusy?'Kuyruğa alınıyor…':'Bulutta çalıştır'}</button></div></div><div className="ai-foot">AI yanıtları için sağlayıcı bağlantısı gerekir.</div>
    </aside>
  </div>;
}

export default function App() { return <AuthGate><Dashboard /></AuthGate>; }
