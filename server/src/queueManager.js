import {runDoubao,cancelDoubao} from './doubao.js'
import {runChatImage,cancelChatImage} from './chatImage.js'
import {callConfiguredLLM} from './scriptEngine.js';
import { resolveChainInputs } from './chainInputs.js';
import {measurePeak,retryTransient} from './queueV2.js'
import fs from 'node:fs';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { extractLastFrame, probeMedia } from './ffmpegService.js';

function formatElapsedZh(totalSec) {
  const sec = Math.max(1, Math.round(Number(totalSec || 0)));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}小时${m}分${String(s).padStart(2, '0')}秒`;
  if (m > 0) return `${m}分${String(s).padStart(2, '0')}秒`;
  return `${s}秒`;
}

function calcElapsedSec(startedAt) {
  if (!startedAt) return null;
  const startMs = Date.parse(startedAt);
  if (!Number.isFinite(startMs)) return null;
  return Math.max(1, Math.round((Date.now() - startMs) / 1000));
}

// Only completed history is bounded. All pending work must survive a restart.
function visibleJobs(jobs) {
  const pending = j => ['queued','running','paused_recovery'].includes(j.status);
  const history = new Set(jobs.filter(j=>!pending(j)).slice(-40));
  return jobs.filter(j=>pending(j)||history.has(j));
}

export class QueueManager {
  constructor({ comfyBridge, assetStore, skillManager, customWorkflowStore, broadcast }) {
    this.comfyBridge = comfyBridge;
    this.assetStore = assetStore;
    this.skillManager = skillManager;
    this.customWorkflowStore = customWorkflowStore;
    this.broadcast = broadcast;
    this.persistPath = path.join(assetStore.dataDir, 'queue_state.json');
    this.jobs = [];
    this.running = false;
    this.interrupting = null;
    this.activeJob = null;
    this.chainOutputs = new Map(); // chainId:nodeId -> { url, lastFrameUrl, kind }
    this.loadState();

    // Mirror real-time ComfyUI WebSocket progress directly into job records
    this.comfyBridge.onStageUpdate = (promptId, patch) => {
      const target = this.jobs.find((j) => j.promptId === promptId && j.status === 'running');
      if (!target || target.status !== 'running') return;
      if (typeof patch.progress === 'number') {
        target.progress = Math.max(target.progress || 12, Math.min(98, patch.progress));
      }
      if (patch.message) target.message = patch.message;
      this.broadcastQueue('queue_update', { activeJob: target });
    };
  }

  loadState() {
    try {
      if (!fs.existsSync(this.persistPath)) return;
      const raw = JSON.parse(fs.readFileSync(this.persistPath, 'utf8'));
      this.paused=!!raw.paused;this.resumeAt=raw.resumeAt;
      if (Array.isArray(raw.jobs)) {
        this.jobs = visibleJobs(raw.jobs).map((j) =>
          j.status === 'running' || j.status === 'queued'
            ? {
                ...j,
                uncertain:j.status==='running'&&!j.promptId,
                status: 'paused_recovery',
                progress: 0,
                message: '上次服务重启中断，点击队列顶部「恢复中断任务」继续渲染',
              }
            : j
        );
      }
      if (raw.chainOutputs && typeof raw.chainOutputs === 'object') {
        Object.entries(raw.chainOutputs).forEach(([k, v]) => this.chainOutputs.set(k, v));
        // Older snapshots keyed outputs by node only. Only reuse results with a proven chain match.
        for (const job of this.jobs) {
          if (job.chainId && job.status === 'completed' && job.result?.url) {
            this.chainOutputs.set(job.chainId + ':' + job.nodeId, {url:job.result.url,lastFrameUrl:job.result.lastFrameUrl,kind:job.kind});
          }
        }
      }
    } catch {
      // ignore corrupted queue file
    }
  }

  serializeJob(j) {
    if (!j) return null;
    const res = j.result
      ? {
          outputs:j.result.outputs,
          url: j.result.url || null,
          lastFrameUrl: j.result.lastFrameUrl || null,
          sourceMediaUrl: j.result.sourceMediaUrl || null,
          mediaMeta: j.result.mediaMeta
            ? {
                width: j.result.mediaMeta.width,
                height: j.result.mediaMeta.height,
                duration: j.result.mediaMeta.duration,
              }
            : null,
          meta: j.result.meta
            ? {
                width: j.result.meta.width,
                height: j.result.meta.height,
                durationSec: j.result.meta.durationSec,
                engine: j.result.meta.engine,
              }
            : null,
        }
      : null;
    return {
      workload:j.spec ? JSON.stringify([j.spec.resolution,j.spec.aspect,j.spec.steps,j.spec.duration,
        j.spec.batchSize,j.spec.upscaleScale,j.spec.latentUpscale,j.spec.nativeAudio]) : j.workload,
      peakMB:j.peakMB,attempts:j.attempts,retryable:Boolean(j.spec),modelPreset:j.spec?.modelPreset||j.modelPreset,renderMode:j.spec?.mode||j.renderMode,
      ...(j.doubaoTiming?{doubaoTiming:j.doubaoTiming}:{}),
      id: j.id,
      chainId: j.chainId,
      chainIndex: j.chainIndex,
      chainTotal: j.chainTotal,
      nodeId: j.nodeId,
      kind: j.kind,
      title: j.title,
      status: j.status,
      progress: j.progress,
      message: j.message,
      createdAt: j.createdAt,
      startedAt: j.startedAt || null,
      finishedAt: j.finishedAt || null,
      elapsedSec: typeof j.elapsedSec === 'number' ? j.elapsedSec : null,
      estimatedSec: typeof j.estimatedSec === 'number' ? j.estimatedSec : null,
      etaErrorSec: typeof j.etaErrorSec === 'number' ? j.etaErrorSec : null,
      promptId: j.promptId,
      error: j.error || null,
      result: res,
    };
  }

  broadcastQueue(type, extra = {}) {
    const payload = { type, jobs: this.list(), ...extra };
    if (extra.activeJob) payload.activeJob = this.serializeJob(extra.activeJob);
    if (extra.job) payload.job = this.serializeJob(extra.job);
    this.broadcast(payload);
  }

  saveState() {
    try {
      const activeChains = new Set(this.jobs.filter(j=>j.chainId && ['running','queued','paused_recovery'].includes(j.status)).map(j=>j.chainId));
      for (const key of this.chainOutputs.keys()) {
        if (!activeChains.has(key.split(':')[0])) this.chainOutputs.delete(key);
      }
      const snapshot = {
        paused:!!this.paused,resumeAt:this.resumeAt,
        savedAt: new Date().toISOString(),
        jobs: visibleJobs(this.jobs).map((j) => {
          if (j.status === 'failed'||j.status === 'queued' || j.status === 'running' || j.status === 'paused_recovery') {
            // Persist resumable spec without any huge compiled ComfyUI graph blobs
            const slimSpec = j.spec ? { ...j.spec } : null;
            if (slimSpec) {
              delete slimSpec.compiledPrompt;
              delete slimSpec.promptGraph;
            }
            return {
              ...this.serializeJob(j),endpoint:j.endpoint,uncertain:j.uncertain,
              spec: slimSpec,
            };
          }
          return this.serializeJob(j);
        }),
        chainOutputs: Object.fromEntries(this.chainOutputs.entries()),
      };
      const tmp = `${this.persistPath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(snapshot, null, 2), 'utf8');
      fs.renameSync(tmp, this.persistPath);
    } catch {
      // non-fatal
    }
  }

  getRenderTargetLabel() {
    const rawName = this.comfyBridge?.remoteGpu?.name || '';
    const shortGpu = rawName && !/unknown|remote gpu/i.test(rawName)
      ? rawName.replace(/^NVIDIA\s+(GeForce\s+)?/i, '').trim()
      : '';
    if (this.comfyBridge?.mode === 'cloud') {
      const profileName = this.comfyBridge.getActiveProfile?.()?.name || '云端算力';
      return shortGpu ? `云端 ${shortGpu}` : `云端 (${profileName})`;
    }
    return shortGpu ? `本地 ${shortGpu}` : '本地 GPU';
  }

  resumeRecovered() {
    let count = 0;
    const targetLabel = this.getRenderTargetLabel();
    for (const j of this.jobs) {
      if (j.status === 'paused_recovery') {
        j.status = 'queued';
        j.progress = 0;
        j.message = `已恢复排队，等待${targetLabel}渲染…`;
        count += 1;
      }
    }
    this.saveState();
    this.broadcastQueue('queue_update', { activeJob: this.activeJob });
    if (count > 0) this.pump();
    return { resumed: count, jobs: this.list() };
  }

  clearFinished() {
    const before = this.jobs.length;
    this.jobs = this.jobs.filter((j) => j.status === 'running' || j.status === 'queued' || j.status === 'paused_recovery');
    this.saveState();
    this.broadcastQueue('queue_update', { activeJob: this.activeJob });
    return { removed: before - this.jobs.length, jobs: this.list() };
  }

  list() {
    return visibleJobs(this.jobs).map((j) => this.serializeJob(j));
  }

  enqueue(jobSpec) {
    this.disarm?.()
    const job = {
      id: `job-${uuidv4().slice(0, 8)}`,
      nodeId: jobSpec.nodeId,
      kind: jobSpec.kind || 'video',
      title: jobSpec.title || '未命名任务',
      status: 'queued',
      progress: 0,
      message: jobSpec.imageProvider==='doubao'?'等待豆包网页…':jobSpec.imageProvider==='chatgpt'?'等待 ChatGPT 生成…':`排队等待${this.getRenderTargetLabel()}渲染…`,
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
      elapsedSec: null,
      promptId: null,
      spec: {...jobSpec,projectId:this.assetStore.currentProjectId?.()},
      result: null,
      error: null,
    };
    this.jobs.push(job);
    this.saveState();
    this.broadcastQueue('queue_update', { activeJob: job });
    this.pump();
    return this.serializeJob(job);
  }

  enqueueChain(steps = []) {
    this.disarm?.()
    const chainId = `chain-${uuidv4().slice(0, 8)}`;
    const created = [];
    steps.forEach((step, idx) => {
      const job = {
        id: `job-${uuidv4().slice(0, 8)}`,
        chainId,
        chainIndex: idx + 1,
        chainTotal: steps.length,
        nodeId: step.nodeId,
        kind: step.kind || 'video',
        title: step.title || `串行镜头 ${idx + 1}`,
        status: 'queued',
        progress: 0,
        message: `串行链路 ${idx + 1}/${steps.length} · 排队等待…`,
        createdAt: new Date().toISOString(),
        startedAt: null,
        finishedAt: null,
        elapsedSec: null,
        promptId: null,
        spec: {...step,projectId:this.assetStore.currentProjectId?.()},
        result: null,
        error: null,
      };
      this.jobs.push(job);
      created.push(job);
    });
    this.saveState();
    this.broadcastQueue('queue_update', { activeJob: this.activeJob || created[0] });
    this.pump();
    return { chainId, jobs: created.map((j) => this.serializeJob(j)) };
  }

  async cancel({ jobId, nodeId, cancelAll } = {}) {
    if(!cancelAll&&!jobId&&!nodeId)throw Error('请指定任务');
    let interruptedRunning = false;
    const stopped=[];
    for (const j of this.jobs) {
      if (!cancelAll) {
        if (jobId && j.id !== jobId) continue;
        if (!jobId && nodeId && j.nodeId !== nodeId) continue;
      }
      if(j.status==='running'){cancelChatImage(j.id);cancelDoubao(j.id)}
      if(j.promptId&&['queued','running','paused_recovery'].includes(j.status))stopped.push(j);
      if (j.status === 'queued' || j.status === 'paused_recovery') {
        j.status = 'cancelled';
        j.progress = 0;
        j.message = '已取消排队';
        this.broadcastQueue('job_cancelled', { job: j });
      } else if (j.status === 'running') {
        j.status = 'cancelled';
        j.progress = 0;
        j.finishedAt = new Date().toISOString();
        j.elapsedSec = calcElapsedSec(j.startedAt);
        j.message = j.elapsedSec ? `已手动停止渲染 · 已运行 ${formatElapsedZh(j.elapsedSec)}` : '已手动停止渲染';
        interruptedRunning = true;
        if (this.activeJob && this.activeJob.id === j.id) {
          this.activeJob = null;
        }
        this.broadcastQueue('job_cancelled', { job: j });
      }
    }
    this.saveState();
    this.broadcastQueue('queue_update', { activeJob: this.activeJob });
    for(const job of stopped)await this.stopEngine(job);
    return { ok: true, interruptedRunning, jobs: this.list() };
  }

  stopEngine(job) {
    if(!job?.promptId)return;
    const stop = Promise.resolve(this.interrupting)
      .then(() => this.comfyBridge.interrupt(job.promptId,job.endpoint))
      .catch(() => false)
      .finally(() => {
        if (this.interrupting !== stop) return;
        this.interrupting = null;
        this.pump();
      });
    this.interrupting = stop;
    return stop;
  }

  async pump() {
    if (this.waitingRetry || this.paused || this.running || this.interrupting) return;
    const next = this.jobs.find((j) => j.status === 'queued' && !(j.chainId && this.jobs.some(x=>x.chainId===j.chainId&&x.chainIndex<j.chainIndex&&['queued','paused_recovery'].includes(x.status))));
    if (!next) return;

    this.running = true;
    this.activeJob = next;
    let submitted=false;const endPeak=measurePeak(next,this.comfyBridge)
    next.status = 'running';
    next.startedAt = new Date().toISOString();
    next.finishedAt = null;
    next.elapsedSec = null;
    next.etaErrorSec = null;
    {
      const jobKey = (j) => {
        const wl = j.spec
          ? JSON.stringify([j.spec.resolution, j.spec.aspect, j.spec.steps, j.spec.duration, j.spec.batchSize, j.spec.upscaleScale, j.spec.latentUpscale, j.spec.nativeAudio])
          : j.workload;
        return JSON.stringify([j.kind, j.spec?.modelPreset || j.modelPreset, j.spec?.mode || j.renderMode, wl]);
      };
      const k = jobKey(next);
      const samples = this.jobs
        .filter((j) => j.status === 'completed' && typeof j.elapsedSec === 'number' && j.elapsedSec > 0 && jobKey(j) === k)
        .map((j) => j.elapsedSec)
        .sort((a, b) => a - b);
      if (samples.length) {
        const half = Math.floor(samples.length / 2);
        next.estimatedSec = Number(((samples[half] + samples[Math.floor((samples.length - 1) / 2)]) / 2).toFixed(1));
      } else {
        next.estimatedSec = null;
      }
    }
    next.progress = 5;
    const chat=next.kind==='image'&&next.spec.imageProvider==='chatgpt';
    const doubao=next.kind==='image'&&next.spec.imageProvider==='doubao'
    next.message = doubao?'正在准备豆包任务…':chat?'正在准备 ChatGPT 任务…':'正在准备 Higgsfield 任务…';
    this.saveState();
    this.broadcastQueue('queue_update', { activeJob: next });

    try {
      if (next.status === "cancelled") return;
      const {recipePath}=await import('./studioState.js')
      const recipe=recipePath(this.assetStore,path.basename(next.id),!next.promptId)
      fs.mkdirSync(path.dirname(recipe),{recursive:true})
      let compiled,skillCompileInfo=null;
      const spec = { ...next.spec };
      if(next.uncertain){next.uncertain=false;throw Error('上次提交没有任务编号，请核对原引擎队列后手动重试')}
      if(next.promptId){
        if(!next.endpoint){next.promptId=null;throw Error('旧任务未记录引擎地址，请核对原队列后手动重试')}
        if(next.endpoint!==this.comfyBridge.baseUrl)throw Error('原任务端点未知或已切换，未重复提交。确认后可重试');
        const archived=JSON.parse(fs.readFileSync(recipe,'utf8'));
        compiled=archived.compiled;
        Object.assign(spec,archived.spec);
      }else{

      // Dynamic Chain Dependency Resolution: inject newly rendered upstream Image or Video Last-Frame automatically!
      if (next.chainId && Array.isArray(spec.chainInputs)) {
        resolveChainInputs(spec,id => this.chainOutputs.get(next.chainId + ':' + id));
      } else if (Array.isArray(spec.dependsOnNodeIds) && spec.dependsOnNodeIds.length > 0) {
        const refs = [...(spec.refImageUrls || [])];
        for (const depId of spec.dependsOnNodeIds) {
          const out = this.chainOutputs.get(next.chainId ? next.chainId + ':' + depId : depId);
          if (!out) throw Error('上游任务未成功生成，已停止本节点，请检查上游并重新提交');
          if (spec.mode === 'upscale_seedvr2' || spec.mode === 'upscale_kandinsky' || spec.mode === 'upscale_relayvsr') {
            if (out.url && out.kind === next.kind) spec.sourceMediaUrl = out.url;
          } else if (out.kind === 'image' && out.url) {
            if (!spec.firstFrameUrl) spec.firstFrameUrl = out.url;
            if (!refs.includes(out.url)) refs.push(out.url);
          } else if (out.kind === 'video') {
            if(!spec.refVideoUrl)spec.refVideoUrl=out.url;
            if(!out.lastFrameUrl)continue;
            if (!spec.firstFrameUrl) spec.firstFrameUrl = out.lastFrameUrl;
            if (!refs.includes(out.lastFrameUrl)) refs.push(out.lastFrameUrl);
            if (spec.mode === 't2v') spec.mode = 'i2v';
          }
        }
        spec.refImageUrls = refs;
      }

        // Chain outputs may only become available after enqueue.
        if(next.kind==='image'&&['edit','t2i',undefined].includes(spec.mode)){
          const hasImage=spec.firstFrameUrl||spec.lastFrameUrl||spec.refImageUrls?.some(Boolean)
          next.spec.mode=spec.mode=hasImage?'edit':'t2i'
        }
        if(spec.skillRefs?.length && this.skillManager){
          const skill=await this.skillManager.compileForGeneration({
            basePrompt:spec.prompt,negativePrompt:spec.negativePrompt||'',kind:next.kind,mode:spec.mode,
            duration:Number(spec.duration||5),refImageCount:spec.refImageUrls?.length||0,
            skillRefs:spec.skillRefs,llmConfig:this.assetStore.getLlmConfig(),callLLM:callConfiguredLLM
          });
          spec.prompt=skill.prompt;
        }
        compiled=doubao?{meta:{engine:'豆包网页版'}}:chat?{meta:{engine:'ChatGPT'}}:this.comfyBridge.compile(spec);
        fs.writeFileSync(recipe+'.tmp',JSON.stringify({spec,compiled}));
        fs.renameSync(recipe+'.tmp',recipe);
        this.assetStore.vault?.indexRecipe(next.id,{spec,compiled})
      }
      next.progress=12;
      next.message=doubao?'豆包 · 准备发送…':chat?'ChatGPT · 正在生成':'Higgsfield · '+compiled.meta.engine+' · 正在生成';
      this.broadcastQueue('queue_update',{activeJob:next});
      if(next.status==='cancelled') return;
      submitted=true;
      const execRes = doubao ? await runDoubao(next.id,spec,this.comfyBridge,this.assetStore,(progress,message,timings)=>{
        if(next.status!=='running')return
        if(timings)next.doubaoTiming=timings
        Object.assign(next,{progress,message})
        this.broadcastQueue('queue_update',{activeJob:next})
      }) : chat ? await runChatImage(next.id,spec,this.comfyBridge,this.assetStore) : await this.comfyBridge.queueAndWait(compiled.prompt, {
        timeoutMs: 0,resumeId:next.promptId,
        onDownload:(preview)=>{
          if(next.status!=='running')return;
          next.progress=90;
          next.message=preview?'已出图 · 正在保存原图':'生成完成 · 正在下载';
          this.broadcastQueue('queue_update',{activeJob:next});
        },
        onPromptId: (pid) => {
          next.promptId = pid;
          next.endpoint=this.comfyBridge.baseUrl;
          this.broadcastQueue("queue_update",{activeJob:next});
          this.saveState();
          if (next.status === 'cancelled') {
            // The engine accepted the submission after cancellation was requested.
            this.stopEngine(next);
            throw Error('已取消提交');
          }
        },
      });
      if (next.status === 'cancelled') return;

      if(doubao&&execRes.previewOnly)compiled.meta.engine='豆包网页版 · 预览图'
      const outputs=execRes.files.filter(f=>f.itemType==='output');
      const files=outputs.length?outputs:execRes.files;
      const primary = files.find(f=>f.nodeId===(spec.workflowControls?.values?.$output||spec.outputNode))||files.find(f=>f.mediaType===next.kind)||files[0];
      if (!primary) throw new Error('Higgsfield 已完成执行但未返回可读取的输出文件');

      let mediaMeta = null;
      let lastFrameUrl = null;
      if (primary.mediaType === 'video') {
        try {
          mediaMeta = await probeMedia(primary.fullPath);
          const lf = await extractLastFrame(primary.fullPath, this.assetStore.mediaDir);
          if(this.assetStore.vault)await this.assetStore.vault.adopt(lf.fullPath)
          lastFrameUrl = `/media/${lf.filename}`;
        } catch {
          // non-fatal
        }
      } else if (primary.mediaType === 'image' && primary.width > 0 && primary.height > 0) {
        mediaMeta = { width: primary.width, height: primary.height };
      }

      const resLabel = mediaMeta?.width
        ? `${mediaMeta.width}×${mediaMeta.height}`
        : `${compiled.meta.width}×${compiled.meta.height}`;

      const {collect}=await import('./filmReturn.js')
      let intakeError
      for(const f of files)try{
        const receipt=await collect(this.assetStore,spec.projectId,f,{...spec,nodeId:next.nodeId,engine:compiled.meta.engine,
          job:next.promptId||next.id,resolution:f===primary?resLabel:undefined,duration:f===primary?mediaMeta?.duration:undefined})
        if(receipt?.error)intakeError=receipt.error
      }catch(e){intakeError=e.message}
      for(const f of files.filter(f=>f!==primary)){
        this.assetStore.addAsset({projectId:spec.projectId,recipeId:next.id,outputNode:f.nodeId,projectName:spec.projectName,name:next.title+' · #'+f.nodeId+' '+f.originalFilename,type:f.mediaType,url:f.url,source:compiled.meta.engine,prompt:spec.prompt});
      }
      const savedAsset = this.assetStore.addAsset({
        ...(doubao&&execRes.doubaoImageUrl?{doubaoImageUrl:execRes.doubaoImageUrl}:{}),
        projectId:spec.projectId,recipeId:next.id,outputNode:primary.nodeId,
        hfJobId:next.promptId,
        projectName: spec.projectName,
        name: `${next.title} · ${resLabel}`,
        type: primary.mediaType,
        url: primary.url,
        lastFrameUrl,
        source: compiled.meta.engine || 'comfy-h3',
        modelPreset:spec.modelPreset,
        prompt: spec.prompt,
        resolution: resLabel,
        duration: mediaMeta?.duration || compiled.meta.durationSec || 0,
        hasAudio: Boolean(mediaMeta?.hasAudio ?? spec.nativeAudio),
      });

      if (next.status === 'cancelled') return;
      next.status = 'completed';
      next.progress = 100;
      next.finishedAt = new Date().toISOString();
      next.elapsedSec = calcElapsedSec(next.startedAt);
      next.etaErrorSec =
        typeof next.estimatedSec === 'number' && typeof next.elapsedSec === 'number'
          ? Number((next.elapsedSec - next.estimatedSec).toFixed(1))
          : null;
      const cacheSuffix = doubao&&execRes.previewOnly?' · 已保存预览图':'';
      next.message = next.elapsedSec
        ? `生成完成 · 耗时 ${formatElapsedZh(next.elapsedSec)}${cacheSuffix}`
        : `生成完成${cacheSuffix}`;
      if(intakeError)next.message+=' · 项目收件待重试 '+intakeError
      next.result = {
        outputs:files.map(({url,nodeId,mediaType})=>({url,nodeId,mediaType})),
        url: primary.url,
        lastFrameUrl,
        sourceMediaUrl: spec.sourceMediaUrl || spec.firstFrameUrl || null,
        asset: savedAsset,
        meta: compiled.meta,
        mediaMeta,
        compiledPrompt: compiled.prompt,
      };
      if (next.nodeId && next.chainId) {
        this.chainOutputs.set(next.chainId + ':' + next.nodeId, { url: primary.url, lastFrameUrl, kind: next.kind });
      }
      this.saveState();
      this.broadcastQueue('job_completed', { job: next });
    } catch (err) {
      if (next.status === 'cancelled') {
        this.saveState();
        this.broadcastQueue('job_cancelled', { job: next });
      } else {
        if(retryTransient(this,next,err,submitted))return
        next.status = 'failed';
        next.finishedAt = new Date().toISOString();
        next.elapsedSec = calcElapsedSec(next.startedAt);
        next.error = err.message || String(err);
        next.message = next.error;
        this.saveState();
        this.broadcastQueue('job_failed', { job: next });
      }
    } finally {
      endPeak()
      this.running = false;
      this.activeJob = null;
      this.pump();
    }
  }
}
