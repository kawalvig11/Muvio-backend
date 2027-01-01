import 'reflect-metadata';
import { Worker, Job } from 'bullmq';
import { PrismaClient } from '@prisma/client';
import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import { join,basename } from 'path';
import { LocalStorageProvider } from '../storage/local-storage.provider';
import { S3StorageProvider } from '../storage/s3-storage.provider';

const prisma=new PrismaClient();const local=new LocalStorageProvider();const s3=new S3StorageProvider();
const redis={host:process.env.REDIS_HOST||'localhost',port:Number(process.env.REDIS_PORT||6379),password:process.env.REDIS_PASSWORD||undefined};
function run(bin:string,args:string[],onProgress?:(s:string)=>void){return new Promise<void>((resolve,reject)=>{const p=spawn(bin,args,{stdio:['ignore','ignore','pipe']});let err='';p.stderr.on('data',d=>{const s=d.toString();err+=s;if(err.length>12000)err=err.slice(-12000);onProgress?.(s);});p.on('error',reject);p.on('close',code=>code===0?resolve():reject(new Error(`FFmpeg exited ${code}: ${err.slice(-3000)}`)));});}
async function probe(input:string):Promise<{duration:number;width:number;height:number}>{return new Promise((resolve,reject)=>{const p=spawn(process.env.FFPROBE_PATH||'ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=width,height:format=duration','-of','json',input]);let out='';p.stdout.on('data',d=>out+=d);p.on('close',c=>{if(c!==0)return reject(new Error('ffprobe failed'));try{const j=JSON.parse(out);resolve({duration:Math.floor(Number(j.format?.duration)||0),width:Number(j.streams?.[0]?.width)||0,height:Number(j.streams?.[0]?.height)||0});}catch(e){reject(e);}});});}
async function transcode(job:Job){const {jobId,mediaAssetId,inputPath}=job.data;const work=join('/app/tmp',`transcode-${mediaAssetId}`);await fs.rm(work,{recursive:true,force:true});await fs.mkdir(work,{recursive:true});
 await prisma.transcodeJob.update({where:{id:jobId},data:{status:'PROCESSING',startedAt:new Date()}});await prisma.mediaAsset.update({where:{id:mediaAssetId},data:{processingStatus:'PROCESSING'}});
 try{
  const source=await probe(inputPath);const duration=source.duration;if(!source.width||!source.height)throw new Error('Input has no supported video stream');const asset=await prisma.mediaAsset.findUniqueOrThrow({where:{id:mediaAssetId}});const originalName=basename(asset.originalFilename||'source-video.bin').replace(/[^a-zA-Z0-9._-]/g,'_');const qualities=(process.env.VIDEO_QUALITIES||'360p,480p,720p,1080p,2160p').split(',').map(x=>x.trim()).filter(x=>/^\d+p$/.test(x));const variants:Array<{name:string;width:number;height:number;bandwidth:number;path:string}>=[];
  for(const q of qualities){const requestedHeight=Number(q.slice(0,-1));if(![360,480,720,1080,2160].includes(requestedHeight)||requestedHeight>source.height)continue;const h=requestedHeight;const width=Math.round((source.width*h/source.height)/2)*2;const dir=join(work,q);await fs.mkdir(dir,{recursive:true});const playlist=join(dir,'index.m3u8');
   // Scale down only; FFmpeg's force_original_aspect_ratio prevents stretching. A source below the target is not upscaled.
   const vf=`scale=${width}:${h}:force_original_aspect_ratio=decrease`; 
   await run(process.env.FFMPEG_PATH||'ffmpeg',['-y','-i',inputPath,'-map','0:v:0','-map','0:a:0?','-vf',vf,'-c:v','libx264','-preset','veryfast','-crf','22','-c:a','aac','-b:a','128k','-hls_time','6','-hls_playlist_type','vod','-hls_segment_filename',join(dir,'segment_%05d.ts'),playlist]);
   variants.push({name:q,width,height:h,bandwidth:h>=2160?12000000:h>=1080?5000000:h>=720?2800000:h>=480?1400000:800000,path:`${q}/index.m3u8`});
   await prisma.transcodeJob.update({where:{id:jobId},data:{progress:Math.round(variants.length/qualities.length*75)}});
  }
  if(!variants.length)throw new Error('No supported video quality could be generated');
  const thumbPath=join(work,'thumbnail.jpg');await run(process.env.FFMPEG_PATH||'ffmpeg',['-y','-ss',String(Math.min(5,Math.max(0,duration/4))),'-i',inputPath,'-frames:v','1','-q:v','2',thumbPath]);
  const master=['#EXTM3U','#EXT-X-VERSION:3',...variants.map(v=>`#EXT-X-STREAM-INF:BANDWIDTH=${v.bandwidth},RESOLUTION=${v.width}x${v.height}\n${v.path}`)].join('\n')+'\n';await fs.writeFile(join(work,'master.m3u8'),master);
  const mode=(process.env.STORAGE_MODE||'LOCAL').toUpperCase();const providers=mode==='BOTH'?[local,s3]:mode==='S3'?[s3]:[local];const rawKey=`raw/${mediaAssetId}/${originalName}`;for(const p of providers)await p.putFile(rawKey,inputPath,asset.originalMimeType||'application/octet-stream');const allFiles:Array<{full:string;key:string}>=[];async function walk(dir:string,rel=''){for(const e of await fs.readdir(dir,{withFileTypes:true})){const full=join(dir,e.name),r=rel?`${rel}/${e.name}`:e.name;if(e.isDirectory())await walk(full,r);else allFiles.push({full,key:`${mediaAssetId}/${r}`});}}await walk(work);
  for(const p of providers){for(const f of allFiles){const type=f.key.endsWith('.m3u8')?'application/vnd.apple.mpegurl':f.key.endsWith('.jpg')?'image/jpeg':'video/mp2t';await p.putFile(f.key,f.full,type);}}
  const masterKey=`${mediaAssetId}/master.m3u8`;await prisma.storageObject.createMany({data:providers.flatMap(p=>allFiles.map(f=>({mediaAssetId,provider:p.name,bucketName:p.name==='S3'?process.env.AWS_S3_BUCKET:null,objectKey:f.key,objectType:f.key.endsWith('.m3u8')?'PLAYLIST':f.key.endsWith('.jpg')?'THUMBNAIL':'SEGMENT'}))),skipDuplicates:true});
  await prisma.storageObject.createMany({data:providers.map(p=>({mediaAssetId,provider:p.name,bucketName:p.name==='S3'?process.env.AWS_S3_BUCKET:null,objectKey:rawKey,objectType:'RAW_SOURCE'})),skipDuplicates:true});await prisma.mediaAsset.update({where:{id:mediaAssetId},data:{processingStatus:'READY',durationSeconds:duration,masterPlaylistKey:masterKey,thumbnailKey:`${mediaAssetId}/thumbnail.jpg`}});await prisma.transcodeJob.update({where:{id:jobId},data:{status:'COMPLETED',progress:100,completedAt:new Date()}});
 }catch(e){await prisma.mediaAsset.update({where:{id:mediaAssetId},data:{processingStatus:'FAILED'}});await prisma.transcodeJob.update({where:{id:jobId},data:{status:'FAILED',errorMessage:(e as Error).message.slice(0,4000)}});throw e;}finally{await fs.rm(work,{recursive:true,force:true});await fs.rm(inputPath,{force:true});}
}
const worker=new Worker('transcoding',transcode,{connection:redis,concurrency:Number(process.env.TRANSCODE_CONCURRENCY||1)});
worker.on('completed',j=>console.log(`Transcode ${j.id} completed`));worker.on('failed',(j,e)=>console.error(`Transcode ${j?.id} failed`,e));
process.on('SIGTERM',async()=>{await worker.close();await prisma.$disconnect();process.exit(0);});
