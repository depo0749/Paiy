import { Worker, type Job } from 'bullmq';
import { createHash, randomUUID } from 'node:crypto';
import { connection } from './queue.js';
import { pool } from './db.js';
import { executeAIWorkflow, type AIMessage } from './ai.js';
import type { AIWorkflowMode } from './ai-workflow-policy.js';
import { executeSandbox } from './sandbox.js';
import { appendConversationMessage } from './conversations.js';
import { validateMinecraftDatapack } from './minecraft-datapack.js';
import { validateMinecraftMap } from './minecraft-map.js';
import { prepareManagedFabricBuild } from './minecraft-fabric.js';
import { executeFabricModBuild } from './fabric-build-executor.js';
import { validateMinecraftResourcePack } from './minecraft-resource-pack.js';
import { executeMinecraftServerTest } from './minecraft-test-executor.js';
import { validateUnitySceneFiles } from './unity-scene.js';

type TaskData = { taskId: string; projectId: string; payload: Record<string, unknown> };
type LogLevel = 'info' | 'warn' | 'error';
async function writeTaskLog(taskId:string,level:LogLevel,message:string):Promise<void>{
  await pool.query('INSERT INTO task_logs(id,task_id,level,message) VALUES($1,$2,$3,$4)',[randomUUID(),taskId,level,message.slice(0,2000)]);
}
const worker = new Worker<TaskData>('platform-tasks', async (job: Job<TaskData>) => {
  const { taskId, projectId, payload } = job.data;
  const task = await pool.query(
    'SELECT t.id,t.kind,t.status,t.checkpoint,p.owner_id FROM tasks t JOIN projects p ON p.id=t.project_id WHERE t.id=$1 AND t.project_id=$2',
    [taskId, projectId],
  );
  if (!task.rowCount) throw new Error('TASK_NOT_FOUND');
  if (['completed','failed','blocked','queue_error','cancelled','paused'].includes(task.rows[0].status)) {
    return { alreadyFinalized: true, status: task.rows[0].status };
  }
  if (!['ai','build','test','minecraft','unity'].includes(task.rows[0].kind)) {
    const reason = 'EXECUTOR_NOT_CONFIGURED:' + task.rows[0].kind;
    const blocked = await pool.query(
      "UPDATE tasks SET status='blocked',error=$1,progress=100,finished_at=NOW(),heartbeat_at=NOW(),updated_at=NOW() WHERE id=$2 AND status='queued' RETURNING id",
      [reason, taskId],
    );
    if (blocked.rowCount) await writeTaskLog(taskId,'warn','Yürütücü henüz kurulmadı; görev blocked durumuna alındı.');
    return { status: blocked.rowCount ? 'blocked' : 'already_claimed', reason };
  }

  // Claim a queued task once. A running task can only be reclaimed after its
  // heartbeat expires, preventing duplicate BullMQ deliveries from invoking
  // paid AI APIs or executing the same user code concurrently.
  const claim = await pool.query(
    "UPDATE tasks SET status='running',attempts=attempts+1,error=NULL,started_at=COALESCE(started_at,NOW()),heartbeat_at=NOW(),progress=GREATEST(progress,1),finished_at=NULL,updated_at=NOW() WHERE id=$1 AND project_id=$2 AND (status='queued' OR (status='running' AND (heartbeat_at IS NULL OR heartbeat_at<NOW()-INTERVAL '25 seconds'))) RETURNING checkpoint,attempts",
    [taskId, projectId],
  );
  if (!claim.rowCount) {
    const current = await pool.query('SELECT status,heartbeat_at FROM tasks WHERE id=$1 AND project_id=$2',[taskId,projectId]);
    return { alreadyClaimed: true, status: current.rows[0]?.status ?? 'missing' };
  }
  const resumed=task.rows[0].status==='running' || Object.keys((claim.rows[0].checkpoint ?? {}) as Record<string,unknown>).length>0;
  const heartbeatTimer=setInterval(()=>{pool.query("UPDATE tasks SET heartbeat_at=NOW(),updated_at=NOW() WHERE id=$1 AND status='running'",[taskId]).catch(error=>console.error('Task heartbeat failed:',taskId,error));},15_000);
  heartbeatTimer.unref();
  try {
    await writeTaskLog(taskId,'info',resumed?'Worker görevi yeniden teslim aldı; kalıcı proje dosyaları korunuyor.':'Worker görevi başlattı.');
    let output: unknown;
    if (task.rows[0].kind === 'ai') {
      const legacyConnection = typeof payload.connectionId === 'string' ? payload.connectionId : '';
      const connectionIds = Array.isArray(payload.connectionIds)
        ? payload.connectionIds.filter((value): value is string => typeof value === 'string')
        : legacyConnection ? [legacyConnection] : [];
      const mode = (typeof payload.mode === 'string' ? payload.mode : connectionIds.length > 1 ? 'parallel' : 'single') as AIWorkflowMode;
      const rawMessages = Array.isArray(payload.messages) ? payload.messages : [];
      if (connectionIds.length < 1 || connectionIds.length > 5 || rawMessages.length < 1 || rawMessages.length > 40) {
        throw new Error('AI_TASK_REQUIRES_ONE_TO_FIVE_CONNECTIONS_AND_MESSAGES');
      }
      const messages = rawMessages.map((item) => {
        if (!item || typeof item !== 'object') throw new Error('INVALID_AI_MESSAGE');
        const m = item as Record<string, unknown>;
        if (!['system','user','assistant'].includes(String(m.role)) || typeof m.content !== 'string' || !m.content.length || m.content.length > 30000) throw new Error('INVALID_AI_MESSAGE');
        return { role: m.role, content: m.content } as AIMessage;
      });
      await pool.query('UPDATE tasks SET progress=10,heartbeat_at=NOW(),updated_at=NOW() WHERE id=$1',[taskId]);
      await writeTaskLog(taskId,'info',`AI ${mode} akışı başlatıldı; ${connectionIds.length} ajan seçildi.`);
      const checkpoint=(claim.rows[0].checkpoint&&typeof claim.rows[0].checkpoint==='object'?claim.rows[0].checkpoint:{}) as Record<string,unknown>;
      output = await executeAIWorkflow(connectionIds, task.rows[0].owner_id, messages, mode, checkpoint, async(key,value)=>{
        await pool.query(
          "UPDATE tasks SET checkpoint=COALESCE(checkpoint,'{}'::jsonb)||jsonb_build_object($2::text,$3::jsonb),progress=LEAST(95,GREATEST(progress+5,10)),heartbeat_at=NOW(),updated_at=NOW() WHERE id=$1",
          [taskId,key,JSON.stringify(value)],
        );
        await writeTaskLog(taskId,'info','AI checkpoint kaydedildi: '+key);
      });
      await pool.query("UPDATE tasks SET status='completed',result=$1,error=NULL,progress=100,heartbeat_at=NOW(),finished_at=NOW(),updated_at=NOW() WHERE id=$2", [JSON.stringify(output), taskId]);
      const conversationText=JSON.stringify(output,null,2);
      try{
        await appendConversationMessage(pool,{
          projectId,
          taskId,
          role:'assistant',
          content:conversationText.slice(0,30_000),
          connectionId:connectionIds[0]??null,
        });
        await writeTaskLog(taskId,'info','AI orkestrasyonu tamamlandı; sonuç görev ve proje sohbet geçmişine yazıldı.');
      }catch(conversationError){
        const detail=conversationError instanceof Error?conversationError.message:'UNKNOWN_CONVERSATION_STORAGE_ERROR';
        await writeTaskLog(taskId,'warn','AI görevi tamamlandı ancak sohbet geçmişine yazılamadı: '+detail).catch(()=>undefined);
        console.error('AI task result could not be appended to project conversation:',taskId,conversationError);
      }

      return output;
    }

    if (task.rows[0].kind === 'unity') {
      if (payload.operation !== 'validate_scene') throw new Error('UNITY_OPERATION_UNSUPPORTED');
      const root = typeof payload.root === 'string' ? payload.root : '';
      if (!/^unity\/[a-z0-9_-]{1,48}$/.test(root)) throw new Error('INVALID_UNITY_PROJECT_ROOT');
      const prefix = root + '/';
      await pool.query('UPDATE tasks SET progress=15,heartbeat_at=NOW(),updated_at=NOW() WHERE id=$1',[taskId]);
      await writeTaskLog(taskId,'info','Unity sahne manifesti, GameObject türleri, transform sınırları ve Editor importer dosyaları denetleniyor.');
      const workspace = await pool.query(
        'SELECT path,content FROM project_files WHERE project_id=$1 AND left(path,char_length($2))=$2 ORDER BY path LIMIT 200',
        [projectId,prefix],
      );
      const report = validateUnitySceneFiles(workspace.rows,root);
      await pool.query(
        'UPDATE tasks SET status=$1,result=$2,error=$3,progress=100,heartbeat_at=NOW(),finished_at=NOW(),updated_at=NOW() WHERE id=$4',
        [report.valid?'completed':'failed',JSON.stringify(report),report.valid?null:'UNITY_SCENE_VALIDATION_FAILED',taskId],
      );
      await writeTaskLog(taskId,report.valid?'info':'error',report.valid
        ? 'Unity sahne paketi geçerli: '+report.objectCount+' GameObject ve '+report.checkedFiles+' proje dosyası doğrulandı.'
        : 'Unity sahne paketi '+report.errors.length+' hata ile tamamlandı.');
      for(const warning of report.warnings) await writeTaskLog(taskId,'warn',warning);
      return report;
    }

    if (task.rows[0].kind === 'minecraft') {
      if (payload.operation === 'validate_datapack' && typeof payload.packRoot === 'string') {
        const packRoot = payload.packRoot;
        await pool.query('UPDATE tasks SET progress=15,heartbeat_at=NOW(),updated_at=NOW() WHERE id=$1',[taskId]);
        await writeTaskLog(taskId,'info','Minecraft datapack dosyaları ve metadata denetleniyor.');
        const workspace = await pool.query('SELECT path,content FROM project_files WHERE project_id=$1 ORDER BY path LIMIT 300',[projectId]);
        const report = validateMinecraftDatapack(workspace.rows, packRoot);
        const status = report.valid ? 'completed' : 'failed';
        await pool.query('UPDATE tasks SET status=$1,result=$2,error=$3,progress=100,heartbeat_at=NOW(),finished_at=NOW(),updated_at=NOW() WHERE id=$4',
          [status,JSON.stringify(report),report.valid?null:'MINECRAFT_DATAPACK_VALIDATION_FAILED',taskId]);
        await writeTaskLog(taskId,report.valid?'info':'error',report.valid
          ? 'Datapack doğrulaması başarılı; '+report.checkedFiles+' dosya denetlendi.'
          : 'Datapack doğrulaması '+report.errors.length+' hata ile tamamlandı.');
        for(const warning of report.warnings)await writeTaskLog(taskId,'warn',warning);
        return report;
      }

      if (payload.operation === 'validate_map' && typeof payload.packRoot === 'string') {
        const packRoot = payload.packRoot;
        const prefix = packRoot + '/';
        await pool.query('UPDATE tasks SET progress=15,heartbeat_at=NOW(),updated_at=NOW() WHERE id=$1',[taskId]);
        await writeTaskLog(taskId,'info','Minecraft harita katmanları, sınırlar, blok paleti ve güvenli fill komutları denetleniyor.');
        const workspace = await pool.query(
          'SELECT path,content FROM project_files WHERE project_id=$1 AND left(path,char_length($2))=$2 ORDER BY path LIMIT 300',
          [projectId,prefix],
        );
        const report = validateMinecraftMap(workspace.rows, packRoot);
        const status = report.valid ? 'completed' : 'failed';
        await pool.query(
          'UPDATE tasks SET status=$1,result=$2,error=$3,progress=100,heartbeat_at=NOW(),finished_at=NOW(),updated_at=NOW() WHERE id=$4',
          [status,JSON.stringify(report),report.valid?null:'MINECRAFT_MAP_VALIDATION_FAILED',taskId],
        );
        await writeTaskLog(taskId,report.valid?'info':'error',report.valid
          ? 'Harita planı geçerli; '+report.buildCommands+' yerleştirme ve '+report.clearCommands+' temizleme komutu denetlendi.'
          : 'Harita planı '+report.errors.length+' hata ile tamamlandı.');
        for(const warning of report.warnings)await writeTaskLog(taskId,'warn',warning);
        return report;
      }

      if (payload.operation === 'test_map' && typeof payload.packRoot === 'string') {
        if (payload.eulaAccepted !== true) throw new Error('MINECRAFT_EULA_ACCEPTANCE_REQUIRED');
        const packRoot = payload.packRoot;
        const prefix = packRoot + '/';
        await pool.query('UPDATE tasks SET progress=5,heartbeat_at=NOW(),updated_at=NOW() WHERE id=$1',[taskId]);
        await writeTaskLog(taskId,'info','Harita datapack dosyaları gerçek oyun testi için doğrulanıyor.');
        const workspace = await pool.query(
          'SELECT path,content FROM project_files WHERE project_id=$1 AND left(path,char_length($2))=$2 ORDER BY path LIMIT 300',
          [projectId,prefix],
        );
        const mapReport = validateMinecraftMap(workspace.rows,packRoot);
        if (!mapReport.valid || !mapReport.probe || !mapReport.functionId) {
          const result = {runtime:'minecraft',valid:mapReport.valid,errors:mapReport.errors,warnings:mapReport.warnings};
          await pool.query(
            "UPDATE tasks SET status='failed',result=$1,error='MINECRAFT_MAP_VALIDATION_FAILED',progress=100,heartbeat_at=NOW(),finished_at=NOW(),updated_at=NOW() WHERE id=$2",
            [JSON.stringify(result),taskId],
          );
          await writeTaskLog(taskId,'error','Harita statik doğrulamadan geçmedi; gerçek oyun testi başlatılmadı.');
          return result;
        }
        await pool.query('UPDATE tasks SET progress=25,heartbeat_at=NOW(),updated_at=NOW() WHERE id=$1',[taskId]);
        await writeTaskLog(taskId,'info','İzole Fabric 26.3 dünyası açılıyor; harita test datapack dosyaları dünyaya aktarılacak.');
        const datapackFiles = workspace.rows
          .filter((file:{path:string;content:string})=>file.path.startsWith(prefix))
          .map((file:{path:string;content:string})=>({path:file.path.slice(prefix.length),content:file.content}));
        const testReport = await executeMinecraftServerTest({
          taskId,
          eulaAccepted:true,
          datapack:{
            folder:packRoot.slice('datapacks/'.length),
            functionId:mapReport.functionId,
            files:datapackFiles,
            probe:mapReport.probe,
          },
        });
        const reportBytes = Buffer.from(JSON.stringify(testReport,null,2),'utf8');
        if(reportBytes.length>5*1024*1024)throw new Error('MINECRAFT_MAP_TEST_REPORT_TOO_LARGE');
        const artifactId=randomUUID();
        const reportArtifact={
          id:artifactId,
          fileName:packRoot.slice('datapacks/'.length)+'-minecraft-map-test-report.json',
          sizeBytes:reportBytes.length,
          sha256:createHash('sha256').update(reportBytes).digest('hex'),
        };
        const test={
          passed:testReport.passed,
          serverStarted:testReport.serverStarted,
          clientInstalled:testReport.clientInstalled,
          clientConnected:testReport.clientConnected,
          clientSpawned:testReport.clientSpawned,
          mapBlockVerified:testReport.mapBlockVerified,
          mapBlockName:testReport.mapBlockName,
          mapExpectedBlock:testReport.mapExpectedBlock,
          error:testReport.error,
        };
        const result={
          runtime:'minecraft',
          exitCode:testReport.passed?0:1,
          durationMs:testReport.durationMs,
          minecraftVersion:testReport.minecraftVersion,
          reportArtifact,
          test,
        };
        const client=await pool.connect();
        try{
          await client.query('BEGIN');
          await client.query(
            'INSERT INTO project_artifacts(id,project_id,task_id,file_name,content_type,size_bytes,sha256,content) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
            [artifactId,projectId,taskId,reportArtifact.fileName,'application/json',reportArtifact.sizeBytes,reportArtifact.sha256,reportBytes],
          );
          await client.query(
            'UPDATE tasks SET status=$1,result=$2,error=$3,progress=100,heartbeat_at=NOW(),finished_at=NOW(),updated_at=NOW() WHERE id=$4',
            [testReport.passed?'completed':'failed',JSON.stringify(result),testReport.passed?null:'MINECRAFT_MAP_TEST_FAILED',taskId],
          );
          await client.query('COMMIT');
        }catch(error){
          await client.query('ROLLBACK').catch(()=>undefined);
          throw error;
        }finally{client.release();}
        await writeTaskLog(taskId,testReport.passed?'info':'error',testReport.passed
          ? 'Gerçek Minecraft testi başarılı: harita datapack yüklendi, komut çalıştı ve hedef blok oyun dünyasında doğrulandı.'
          : 'Gerçek Minecraft harita testi başarısız: '+(testReport.error??'MINECRAFT_MAP_TEST_FAILED'));
        await writeTaskLog(taskId,'info','Test sunucusu ve istemci temizlendi; ayrıntılı loglar JSON rapor artifact dosyasına kaydedildi.');
        return result;
      }

      if (payload.operation === 'validate_resource_pack' && typeof payload.packRoot === 'string') {
        const packRoot = payload.packRoot;
        const prefix = packRoot + '/';
        await pool.query('UPDATE tasks SET progress=15,heartbeat_at=NOW(),updated_at=NOW() WHERE id=$1',[taskId]);
        await writeTaskLog(taskId,'info','Minecraft resource pack metadata, item model, language and PNG texture denetleniyor.');
        const workspace = await pool.query(
          'SELECT path,content FROM project_files WHERE project_id=$1 AND left(path,char_length($2))=$2 ORDER BY path LIMIT 300',
          [projectId,prefix],
        );
        const report = validateMinecraftResourcePack(workspace.rows, packRoot);
        const status = report.valid ? 'completed' : 'failed';
        await pool.query(
          'UPDATE tasks SET status=$1,result=$2,error=$3,progress=100,heartbeat_at=NOW(),finished_at=NOW(),updated_at=NOW() WHERE id=$4',
          [status,JSON.stringify(report),report.valid?null:'MINECRAFT_RESOURCE_PACK_VALIDATION_FAILED',taskId],
        );
        await writeTaskLog(taskId,report.valid?'info':'error',report.valid
          ? 'Resource Pack doğrulaması başarılı; '+report.checkedFiles+' dosya denetlendi.'
          : 'Resource Pack doğrulaması '+report.errors.length+' hata ile tamamlandı.');
        for(const warning of report.warnings)await writeTaskLog(taskId,'warn',warning);
        return report;
      }

      if (payload.operation === 'build_fabric' && typeof payload.modRoot === 'string') {
        const modRoot = payload.modRoot;
        const prefix = modRoot + '/';
        await pool.query('UPDATE tasks SET progress=5,heartbeat_at=NOW(),updated_at=NOW() WHERE id=$1',[taskId]);
        await writeTaskLog(taskId,'info','Fabric proje dosyaları ve mod metadata denetleniyor.');
        const workspace = await pool.query(
          'SELECT path,content FROM project_files WHERE project_id=$1 AND left(path,char_length($2))=$2 ORDER BY path LIMIT 300',
          [projectId,prefix],
        );
        if (!workspace.rowCount) throw new Error('FABRIC_PROJECT_NOT_FOUND');
        const prepared = prepareManagedFabricBuild(workspace.rows, modRoot);
        await pool.query('UPDATE tasks SET progress=15,heartbeat_at=NOW(),updated_at=NOW() WHERE id=$1',[taskId]);
        await writeTaskLog(taskId,'info',
          'Fabric '+prepared.metadata.modId+' derlemesi başlatılıyor: Minecraft '+prepared.metadata.modRoot+' · Java 25 · Gradle 9.9.3.');
        await writeTaskLog(taskId,'info',
          'Güvenli managed build: sunucu sabit Gradle scriptleri kullanıyor; proje build.gradle/buildSrc ve annotation processor dosyaları yürütülmüyor.');
        const build = await executeFabricModBuild(prepared.files);
        const resultBase = {
          runtime: 'java',
          exitCode: build.exitCode,
          durationMs: build.durationMs,
          stdout: build.output,
          stderr: '',
          minecraftVersion: '26.3',
          javaVersion: 25,
        };
        if (build.exitCode !== 0 || !build.artifact || !build.fileName || !build.sha256) {
          const failure = { ...resultBase, artifact: null };
          await pool.query(
            "UPDATE tasks SET status='failed',result=$1,error=$2,progress=100,heartbeat_at=NOW(),finished_at=NOW(),updated_at=NOW() WHERE id=$3",
            [JSON.stringify(failure),'FABRIC_GRADLE_BUILD_FAILED',taskId],
          );
          await writeTaskLog(taskId,'error','Fabric Gradle derlemesi başarısız oldu. Derleme çıktısını Error Center / Görev Yöneticisi üzerinden incele.');
          return failure;
        }

        const artifactId = randomUUID();
        const artifactSize = build.artifact.length;
        const artifact = {
          id: artifactId,
          fileName: build.fileName,
          sizeBytes: artifactSize,
          sha256: build.sha256,
        };
        const result = { ...resultBase, artifact };
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          await client.query(
            'INSERT INTO project_artifacts(id,project_id,task_id,file_name,content_type,size_bytes,sha256,content) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
            [artifactId,projectId,taskId,build.fileName,'application/java-archive',artifactSize,build.sha256,build.artifact],
          );
          await client.query(
            "UPDATE tasks SET status='completed',result=$1,error=NULL,progress=100,heartbeat_at=NOW(),finished_at=NOW(),updated_at=NOW() WHERE id=$2",
            [JSON.stringify(result),taskId],
          );
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK').catch(()=>undefined);
          throw error;
        } finally {
          client.release();
        }
        await writeTaskLog(taskId,'info','Fabric derlemesi başarılı; '+build.fileName+' ('+artifactSize+' byte) artifact olarak kaydedildi.');
        return result;
      }
      if (payload.operation === 'test_fabric_server' && typeof payload.modRoot === 'string') {
        if (payload.eulaAccepted !== true) throw new Error('MINECRAFT_EULA_ACCEPTANCE_REQUIRED');
        const modRoot = payload.modRoot;
        const prefix = modRoot + '/';
        await pool.query('UPDATE tasks SET progress=5,heartbeat_at=NOW(),updated_at=NOW() WHERE id=$1',[taskId]);
        await writeTaskLog(taskId,'info','Kullanıcının Minecraft EULA onayı kaydedildi; Fabric test ortamı hazırlanıyor.');
        const workspace = await pool.query(
          'SELECT path,content FROM project_files WHERE project_id=$1 AND left(path,char_length($2))=$2 ORDER BY path LIMIT 300',
          [projectId,prefix],
        );
        if (!workspace.rowCount) throw new Error('FABRIC_PROJECT_NOT_FOUND');
        const prepared = prepareManagedFabricBuild(workspace.rows, modRoot);
        await pool.query('UPDATE tasks SET progress=15,heartbeat_at=NOW(),updated_at=NOW() WHERE id=$1',[taskId]);
        await writeTaskLog(taskId,'info','Test edilecek Fabric modu güvenli managed Gradle ortamında derleniyor.');
        const build = await executeFabricModBuild(prepared.files);
        const buildResult = {
          runtime: 'java',
          exitCode: build.exitCode,
          durationMs: build.durationMs,
          stdout: build.output,
          stderr: '',
          minecraftVersion: '26.3',
          javaVersion: 25,
        };
        if (build.exitCode !== 0 || !build.artifact || !build.fileName || !build.sha256) {
          const failure = { ...buildResult, artifact: null, test: null };
          await pool.query(
            "UPDATE tasks SET status='failed',result=$1,error=$2,progress=100,heartbeat_at=NOW(),finished_at=NOW(),updated_at=NOW() WHERE id=$3",
            [JSON.stringify(failure),'FABRIC_GRADLE_BUILD_FAILED',taskId],
          );
          await writeTaskLog(taskId,'error','Fabric Gradle derlemesi başarısız; Minecraft test sunucusu başlatılmadı.');
          return failure;
        }

        await pool.query('UPDATE tasks SET progress=35,heartbeat_at=NOW(),updated_at=NOW() WHERE id=$1',[taskId]);
        await writeTaskLog(taskId,'info','İzole Fabric 26.3 sunucusu ve uyumlu otomatik test istemcisi hazırlanıyor.');
        const report = await executeMinecraftServerTest({
          taskId,
          modId: prepared.metadata.modId,
          modJar: build.artifact,
          eulaAccepted: payload.eulaAccepted === true,
        });
        const artifactId = randomUUID();
        const reportArtifactId = randomUUID();
        const reportBytes = Buffer.from(JSON.stringify(report,null,2),'utf8');
        if (reportBytes.length > 5 * 1024 * 1024) throw new Error('MINECRAFT_TEST_REPORT_TOO_LARGE');
        const artifact = {
          id: artifactId,
          fileName: prepared.metadata.modId + '-fabric-test.jar',
          sizeBytes: build.artifact.length,
          sha256: build.sha256,
        };
        const reportArtifact = {
          id: reportArtifactId,
          fileName: prepared.metadata.modId + '-minecraft-test-report.json',
          sizeBytes: reportBytes.length,
          sha256: createHash('sha256').update(reportBytes).digest('hex'),
        };
        const test = {
          passed: report.passed,
          serverStarted: report.serverStarted,
          modLoaded: report.modLoaded,
          clientInstalled: report.clientInstalled,
          clientConnected: report.clientConnected,
          clientSpawned: report.clientSpawned,
          customItemRegistered: report.customItemRegistered,
          clientUsername: report.clientUsername,
          error: report.error,
        };
        const result = {
          ...buildResult,
          exitCode: report.passed ? 0 : 1,
          durationMs: build.durationMs + report.durationMs,
          artifact,
          reportArtifact,
          test,
        };
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          await client.query(
            'INSERT INTO project_artifacts(id,project_id,task_id,file_name,content_type,size_bytes,sha256,content) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
            [artifactId,projectId,taskId,artifact.fileName,'application/java-archive',artifact.sizeBytes,build.sha256,build.artifact],
          );
          await client.query(
            'INSERT INTO project_artifacts(id,project_id,task_id,file_name,content_type,size_bytes,sha256,content) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
            [reportArtifactId,projectId,taskId,reportArtifact.fileName,'application/json',reportArtifact.sizeBytes,reportArtifact.sha256,reportBytes],
          );
          await client.query(
            "UPDATE tasks SET status=$1,result=$2,error=$3,progress=100,heartbeat_at=NOW(),finished_at=NOW(),updated_at=NOW() WHERE id=$4",
            [report.passed?'completed':'failed',JSON.stringify(result),report.passed?null:'MINECRAFT_SERVER_TEST_FAILED',taskId],
          );
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK').catch(()=>undefined);
          throw error;
        } finally {
          client.release();
        }
        await writeTaskLog(taskId,report.passed?'info':'error',report.passed
          ? 'Gerçek Fabric sunucu testi başarılı: mod yüklendi, test istemcisi bağlandı ve özel kılıç kaydı doğrulandı.'
          : 'Fabric sunucu testi başarısız: '+(report.error??'MINECRAFT_SERVER_TEST_FAILED'));
        await writeTaskLog(taskId,'info','Sunucu ve istemci logları test raporu artifact dosyasına kaydedildi.');
        return result;
      }
      throw new Error('INVALID_MINECRAFT_TASK_OPERATION');
    }

    if (task.rows[0].kind === 'build' || task.rows[0].kind === 'test') {
      const runtime = payload.runtime;
      const entrypoint = typeof payload.entrypoint === 'string'
        ? payload.entrypoint
        : runtime === 'python' ? 'main.py' : 'main.js';
      if (runtime !== 'node' && runtime !== 'python') {
        throw new Error('CODE_TASK_REQUIRES_NODE_OR_PYTHON_RUNTIME');
      }
      await pool.query('UPDATE tasks SET progress=5,heartbeat_at=NOW(),updated_at=NOW() WHERE id=$1',[taskId]);
      await writeTaskLog(taskId,'info',`Proje çalışma alanı ${runtime} yürütücüsü için hazırlanıyor.`);
      const workspace = await pool.query(
        'SELECT path,content FROM project_files WHERE project_id=$1 ORDER BY path LIMIT 300',
        [projectId],
      );
      if (!workspace.rowCount) throw new Error('PROJECT_WORKSPACE_EMPTY');
      await pool.query('UPDATE tasks SET progress=20,heartbeat_at=NOW(),updated_at=NOW() WHERE id=$1',[taskId]);
      await writeTaskLog(taskId,'info',`İzole sandbox başlatılıyor: ${entrypoint}.`);
      output = await executeSandbox(runtime, workspace.rows, entrypoint);
      const result = output as { exitCode: number };
      const succeeded = result.exitCode === 0;
      await pool.query(
        'UPDATE tasks SET status=$1,result=$2,error=$3,progress=100,heartbeat_at=NOW(),finished_at=NOW(),updated_at=NOW() WHERE id=$4',
        [succeeded ? 'completed' : 'failed', JSON.stringify(output), succeeded ? null : 'PROCESS_EXIT_' + result.exitCode, taskId],
      );
      await writeTaskLog(taskId,succeeded?'info':'error',`Sandbox tamamlandı: exitCode=${result.exitCode}.`);
      return output;
    }

    throw new Error('UNREACHABLE_EXECUTOR_BRANCH');
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown worker error';
    const terminal = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    await pool.query(
      'UPDATE tasks SET status=$1,error=$2,heartbeat_at=NOW(),finished_at=CASE WHEN $4::boolean THEN NOW() ELSE NULL END,updated_at=NOW() WHERE id=$3',
      [terminal ? 'failed' : 'queued', message.slice(0, 2000), taskId, terminal],
    );
    await writeTaskLog(taskId,terminal?'error':'warn',`Worker hatası: ${message.slice(0,1700)}`);
    throw error;
  } finally {
    clearInterval(heartbeatTimer);
  }
}, { connection, concurrency: 2, stalledInterval: 30_000, maxStalledCount: 2 });

worker.on('completed', (job) => console.log('Task processed:', job.id));
worker.on('failed', async (job, error) => {
  console.error('Task failed:', job?.id, error.message);
  if (!job) return;
  const stalledOut = error.message.toLowerCase().includes('stalled more than allowable limit');
  const attemptsExhausted = job.attemptsMade >= (job.opts.attempts ?? 1);
  if (stalledOut || attemptsExhausted) {
    await pool.query(
      "UPDATE tasks SET status='failed',error=COALESCE(error,$2),finished_at=NOW(),heartbeat_at=NOW(),updated_at=NOW() WHERE id=$1 AND status IN ('queued','running')",
      [job.data.taskId, ('WORKER_TERMINATED:' + error.message).slice(0, 2000)],
    ).catch((dbError) => console.error('Could not finalize failed task:', dbError));
    await writeTaskLog(job.data.taskId,'error','Worker görevi tamamlayamadı; stalled/retry sınırına ulaşıldı.').catch((dbError)=>console.error('Could not store final task log:',dbError));
  }
});
worker.on('error', (error) => console.error('Worker error:', error));
async function shutdown() { await worker.close(); await connection.quit(); process.exit(0); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
