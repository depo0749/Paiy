import { normalizeProjectPath } from './project-files.js';

export const UNITY_PRIMITIVES = ['Cube','Sphere','Capsule','Cylinder','Plane','Light','Camera'] as const;
export type UnityPrimitive = typeof UNITY_PRIMITIVES[number];
export type UnityVector3 = { x:number; y:number; z:number };
export type UnitySceneObject = {
  id:string; name:string; primitive:UnityPrimitive;
  position:UnityVector3; rotation:UnityVector3; scale:UnityVector3; color:string;
};
export type UnitySceneDocument = { sceneName:string; editorVersion:string; objects:UnitySceneObject[] };
export type UnitySceneReport = {
  valid:boolean; root:string; sceneName?:string; objectCount:number;
  checkedFiles:number; errors:string[]; warnings:string[];
};

const rootPattern=/^unity\/[a-z0-9_-]{1,48}$/;
const idPattern=/^[a-zA-Z0-9_-]{1,48}$/;
const colorPattern=/^#[0-9a-fA-F]{6}$/;
const editorVersion='2022.3.62f1';
const maxObjects=80;

function isRecord(value:unknown):value is Record<string,unknown>{
  return Boolean(value)&&typeof value==='object'&&!Array.isArray(value);
}
function isVector(value:unknown,min:number,max:number):value is UnityVector3{
  if(!isRecord(value))return false;
  return ['x','y','z'].every((key)=>{
    const n=value[key];
    return typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
  });
}
function cleanText(value:string):string{
  return value.replace(/[\r\n\u0000-\u001f]/g,' ').trim();
}
function normalizeScene(input:unknown):UnitySceneDocument{
  if(!isRecord(input))throw new Error('UNITY_SCENE_INVALID_SHAPE');
  const sceneName=typeof input.sceneName==='string'?cleanText(input.sceneName):'';
  if(!sceneName||sceneName.length>64)throw new Error('UNITY_SCENE_NAME_INVALID');
  if(!Array.isArray(input.objects)||input.objects.length<1||input.objects.length>maxObjects){
    throw new Error('UNITY_SCENE_OBJECT_COUNT_INVALID');
  }
  const ids=new Set<string>();
  const objects:UnitySceneObject[]=input.objects.map((raw)=>{
    if(!isRecord(raw))throw new Error('UNITY_SCENE_OBJECT_INVALID');
    const id=typeof raw.id==='string'?raw.id:'';
    const name=typeof raw.name==='string'?cleanText(raw.name):'';
    const primitive=raw.primitive;
    if(!idPattern.test(id)||ids.has(id)||!name||name.length>64||
      !UNITY_PRIMITIVES.includes(primitive as UnityPrimitive)||
      !isVector(raw.position,-1000,1000)||
      !isVector(raw.rotation,-36000,36000)||
      !isVector(raw.scale,0.01,100)||
      typeof raw.color!=='string'||!colorPattern.test(raw.color)){
      throw new Error('UNITY_SCENE_OBJECT_INVALID');
    }
    ids.add(id);
    return {
      id,name,primitive:primitive as UnityPrimitive,
      position:{x:raw.position.x,y:raw.position.y,z:raw.position.z},
      rotation:{x:raw.rotation.x,y:raw.rotation.y,z:raw.rotation.z},
      scale:{x:raw.scale.x,y:raw.scale.y,z:raw.scale.z},
      color:raw.color.toUpperCase(),
    };
  });
  return {sceneName,editorVersion,objects};
}

function unityImporterSource():string{
  return \`using System;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;

[Serializable]
public class PaiyVector3Data { public float x; public float y; public float z; }

[Serializable]
public class PaiySceneObjectData
{
    public string id;
    public string name;
    public string primitive;
    public PaiyVector3Data position;
    public PaiyVector3Data rotation;
    public PaiyVector3Data scale;
    public string color;
}

[Serializable]
public class PaiySceneDocumentData
{
    public string sceneName;
    public string editorVersion;
    public PaiySceneObjectData[] objects;
}

public static class PaiySceneImporter
{
    private const string JsonPath = "Assets/Paiy/scene.json";
    private const string ScenePath = "Assets/Scenes/PaiyScene.unity";

    [MenuItem("Paiy/Import Scene JSON & Save Scene")]
    public static void ImportScene()
    {
        TextAsset source = AssetDatabase.LoadAssetAtPath<TextAsset>(JsonPath);
        if (source == null) { Debug.LogError("Paiy scene JSON not found at " + JsonPath); return; }
        PaiySceneDocumentData document = JsonUtility.FromJson<PaiySceneDocumentData>(source.text);
        if (document == null || document.objects == null) { Debug.LogError("Paiy scene JSON is invalid."); return; }

        System.IO.Directory.CreateDirectory("Assets/Scenes");
        AssetDatabase.Refresh();
        var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
        GameObject root = new GameObject(string.IsNullOrEmpty(document.sceneName) ? "Paiy Scene" : document.sceneName);

        foreach (PaiySceneObjectData item in document.objects)
        {
            GameObject instance;
            switch (item.primitive)
            {
                case "Sphere": instance = GameObject.CreatePrimitive(PrimitiveType.Sphere); break;
                case "Capsule": instance = GameObject.CreatePrimitive(PrimitiveType.Capsule); break;
                case "Cylinder": instance = GameObject.CreatePrimitive(PrimitiveType.Cylinder); break;
                case "Plane": instance = GameObject.CreatePrimitive(PrimitiveType.Plane); break;
                case "Light":
                    instance = new GameObject();
                    Light light = instance.AddComponent<Light>();
                    light.type = LightType.Point;
                    light.intensity = 1.2f;
                    break;
                case "Camera":
                    instance = new GameObject();
                    Camera camera = instance.AddComponent<Camera>();
                    camera.fieldOfView = 60f;
                    break;
                default: instance = GameObject.CreatePrimitive(PrimitiveType.Cube); break;
            }
            instance.name = item.name;
            instance.transform.SetParent(root.transform, false);
            instance.transform.localPosition = ToVector(item.position);
            instance.transform.localEulerAngles = ToVector(item.rotation);
            instance.transform.localScale = ToVector(item.scale);
            if (item.primitive != "Light" && item.primitive != "Camera")
            {
                Renderer renderer = instance.GetComponent<Renderer>();
                if (renderer != null)
                {
                    Material material = new Material(Shader.Find("Standard"));
                    Color color;
                    if (ColorUtility.TryParseHtmlString(item.color, out color)) material.color = color;
                    renderer.sharedMaterial = material;
                }
            }
        }
        EditorSceneManager.SaveScene(scene, ScenePath);
        Selection.activeGameObject = root;
        Debug.Log("Paiy imported " + document.objects.Length + " objects into " + ScenePath);
    }

    private static Vector3 ToVector(PaiyVector3Data value)
    {
        if (value == null) return Vector3.zero;
        return new Vector3(value.x, value.y, value.z);
    }
}
\`;
}

export function createUnitySceneProject(rootValue:string,input:unknown):{
  root:string; document:UnitySceneDocument; files:Array<{path:string;content:string}>;
}{
  const root=rootValue.trim().replace(/\/+$/,'');
  if(!rootPattern.test(root)||normalizeProjectPath(root)!==root)throw new Error('UNITY_PROJECT_ROOT_INVALID');
  const document=normalizeScene(input);
  const base=root+'/';
  const files=[
    {path:base+'Assets/Paiy/scene.json',content:JSON.stringify(document,null,2)+'\n'},
    {path:base+'Assets/Editor/PaiySceneImporter.cs',content:unityImporterSource()},
    {path:base+'Packages/manifest.json',content:JSON.stringify({dependencies:{}},null,2)+'\n'},
    {path:base+'ProjectSettings/ProjectVersion.txt',content:'m_EditorVersion: '+editorVersion+'\n'},
    {path:base+'README.md',content:[
      '# '+document.sceneName,'','Paiy Unity scene starter · Editor version '+editorVersion,'',
      '## Open in Unity','',
      '1. Extract this project folder.',
      '2. Open the folder in Unity Hub using Unity '+editorVersion+' or a compatible 2022.3 LTS editor.',
      '3. After the project opens, choose Paiy > Import Scene JSON & Save Scene from the Unity menu.',
      '4. Open Assets/Scenes/PaiyScene.unity and press Play in Unity.','',
      'The scene JSON is the source of truth. Re-run the importer after editing the scene plan in Paiy.',
      'The browser viewport is an isometric preview; it does not execute Unity physics, scripts, lighting or Play Mode.','',
    ].join('\n')},
  ];
  return {root,document,files};
}

export function validateUnitySceneFiles(files:Array<{path:string;content:string}>,rootValue:string):UnitySceneReport{
  const root=rootValue.trim().replace(/\/+$/,'');
  const errors:string[]=[];
  const warnings:string[]=[];
  if(!rootPattern.test(root)||normalizeProjectPath(root)!==root){
    return {valid:false,root,objectCount:0,checkedFiles:0,errors:['UNITY_PROJECT_ROOT_INVALID'],warnings};
  }
  const prefix=root+'/';
  const selected=files.filter(file=>file.path.startsWith(prefix));
  const byPath=new Map(selected.map(file=>[file.path.slice(prefix.length),file.content]));
  const sceneText=byPath.get('Assets/Paiy/scene.json');
  const importer=byPath.get('Assets/Editor/PaiySceneImporter.cs');
  const packageManifest=byPath.get('Packages/manifest.json');
  const version=byPath.get('ProjectSettings/ProjectVersion.txt');
  for(const [path,value] of [
    ['Assets/Paiy/scene.json',sceneText],
    ['Assets/Editor/PaiySceneImporter.cs',importer],
    ['Packages/manifest.json',packageManifest],
    ['ProjectSettings/ProjectVersion.txt',version],
  ] as Array<[string,string|undefined]>){
    if(value===undefined)errors.push('UNITY_PROJECT_FILE_MISSING:'+path);
    else if(Buffer.byteLength(value,'utf8')>512*1024)errors.push('UNITY_PROJECT_FILE_TOO_LARGE:'+path);
  }
  if(selected.length>200)errors.push('UNITY_PROJECT_FILE_COUNT_LIMIT');
  let document:UnitySceneDocument|undefined;
  if(sceneText!==undefined){
    try{document=normalizeScene(JSON.parse(sceneText));}
    catch(error){errors.push(error instanceof Error?error.message:'UNITY_SCENE_JSON_INVALID');}
  }
  if(importer!==undefined&&(!importer.includes('EditorSceneManager.SaveScene')||!importer.includes('JsonUtility.FromJson'))){
    errors.push('UNITY_SCENE_IMPORTER_INCOMPLETE');
  }
  if(packageManifest!==undefined){
    try{
      const manifest=JSON.parse(packageManifest);
      if(!manifest||typeof manifest!=='object'||!manifest.dependencies||typeof manifest.dependencies!=='object'){
        errors.push('UNITY_PACKAGE_MANIFEST_INVALID');
      }
    }catch{errors.push('UNITY_PACKAGE_MANIFEST_INVALID_JSON');}
  }
  if(version!==undefined&&!/^m_EditorVersion:\s*\d{4}\.\d+/.test(version.trim())){
    errors.push('UNITY_EDITOR_VERSION_INVALID');
  }
  if(document&&!document.objects.some(object=>object.primitive==='Light'))warnings.push('UNITY_SCENE_HAS_NO_LIGHT');
  return {
    valid:errors.length===0,root,
    ...(document?{sceneName:document.sceneName}:{}),
    objectCount:document?.objects.length??0,checkedFiles:selected.length,errors,warnings,
  };
}
