import test from 'node:test';
import assert from 'node:assert/strict';
import { createUnitySceneProject, validateUnitySceneFiles } from './unity-scene.js';

const scene = {
  sceneName: 'Paiy Starter Scene',
  objects: [
    { id:'cube-1', name:'Ground', primitive:'Cube', position:{x:0,y:-0.5,z:0}, rotation:{x:0,y:0,z:0}, scale:{x:12,y:1,z:12}, color:'#64748B' },
    { id:'sphere-1', name:'Hero', primitive:'Sphere', position:{x:0,y:1,z:0}, rotation:{x:0,y:0,z:0}, scale:{x:1,y:1,z:1}, color:'#7C91FF' },
    { id:'light-1', name:'Key Light', primitive:'Light', position:{x:2,y:6,z:-2}, rotation:{x:35,y:30,z:0}, scale:{x:1,y:1,z:1}, color:'#FFF0C2' },
    { id:'camera-1', name:'Main Camera', primitive:'Camera', position:{x:4,y:3,z:-6}, rotation:{x:15,y:145,z:0}, scale:{x:1,y:1,z:1}, color:'#FFFFFF' },
  ],
};

test('creates a Unity project scaffold with JSON scene and Editor importer',()=>{
  const project=createUnitySceneProject('unity/starter',scene);
  assert.equal(project.files.length,5);
  assert.ok(project.files.some(file=>file.path.endsWith('Assets/Editor/PaiySceneImporter.cs')));
  assert.ok(project.files.some(file=>file.path.endsWith('Assets/Paiy/scene.json')));
  assert.ok(project.files.find(file=>file.path.endsWith('Assets/Editor/PaiySceneImporter.cs'))?.content.includes('EditorSceneManager.SaveScene'));
});

test('validates Unity project structure and scene objects',()=>{
  const project=createUnitySceneProject('unity/starter',scene);
  const report=validateUnitySceneFiles(project.files,'unity/starter');
  assert.equal(report.valid,true,report.errors.join(','));
  assert.equal(report.objectCount,4);
  assert.equal(report.sceneName,'Paiy Starter Scene');
});

test('rejects duplicate IDs, path traversal roots, oversized transforms and unsafe primitive names',()=>{
  assert.throws(()=>createUnitySceneProject('../unity/starter',scene),/UNITY_PROJECT_ROOT_INVALID/);
  assert.throws(()=>createUnitySceneProject('unity/starter',{...scene,objects:[scene.objects[0],{...scene.objects[1],id:'cube-1'}]}),/UNITY_SCENE_OBJECT_INVALID/);
  assert.throws(()=>createUnitySceneProject('unity/starter',{...scene,objects:[{...scene.objects[0],position:{x:1001,y:0,z:0}}]}),/UNITY_SCENE_OBJECT_INVALID/);
  assert.throws(()=>createUnitySceneProject('unity/starter',{...scene,objects:[{...scene.objects[0],primitive:'Rigidbody'}]}),/UNITY_SCENE_OBJECT_INVALID/);
});

test('fails validation when the scene importer is absent',()=>{
  const project=createUnitySceneProject('unity/starter',scene);
  const files=project.files.filter(file=>!file.path.endsWith('Assets/Editor/PaiySceneImporter.cs'));
  const report=validateUnitySceneFiles(files,'unity/starter');
  assert.equal(report.valid,false);
  assert.ok(report.errors.some(error=>error.includes('UNITY_PROJECT_FILE_MISSING')));
});
