import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from '../../database/prisma.module';
import { createWriteStream, promises as fs } from 'fs';
import { join } from 'path';
import { pipeline } from 'stream/promises';
import { randomUUID } from 'crypto';
@Injectable()
export class UploadService {
 private temp=process.env.TMP_DIR||'/app/tmp';
 constructor(private db:PrismaService,@InjectQueue('transcoding') private queue:Queue){}
 async create(b:{titleId?:string;episodeId?:string;filename:string;sizeBytes:number;mimeType?:string;qualities?:string[]}){
  if((!b.titleId&&!b.episodeId)||(b.titleId&&b.episodeId))throw new BadRequestException('Exactly one of titleId or episodeId is required');
  if(!b.filename||b.filename.includes('/')||b.filename.includes(String.fromCharCode(92)))throw new BadRequestException('Invalid filename');
  const max=Number(process.env.UPLOAD_MAX_SIZE_BYTES||53687091200);if(!Number.isSafeInteger(b.sizeBytes)||b.sizeBytes<1||b.sizeBytes>max)throw new BadRequestException('Invalid upload size');
  if(b.titleId&&!await this.db.title.findUnique({where:{id:b.titleId}}))throw new NotFoundException('Title not found');
  if(b.episodeId&&!await this.db.episode.findUnique({where:{id:b.episodeId}}))throw new NotFoundException('Episode not found');
  const chunk=Number(process.env.UPLOAD_CHUNK_SIZE_BYTES||8388608),total=Math.ceil(b.sizeBytes/chunk),expires=new Date(Date.now()+Number(process.env.UPLOAD_SESSION_TTL_HOURS||24)*3600000);
  const asset=await this.db.mediaAsset.create({data:{titleId:b.titleId,episodeId:b.episodeId,originalFilename:b.filename,originalMimeType:b.mimeType||'application/octet-stream',originalSizeBytes:BigInt(b.sizeBytes),processingStatus:'PENDING'}});
  const session=await this.db.uploadSession.create({data:{mediaAssetId:asset.id,uploadId:randomUUID(),originalFilename:b.filename,totalSizeBytes:BigInt(b.sizeBytes),chunkSizeBytes:BigInt(chunk),totalChunks:total,expiresAt:expires}});
  await fs.mkdir(join(this.temp,session.id),{recursive:true});return {sessionId:session.id,mediaAssetId:asset.id,chunkSizeBytes:chunk,totalChunks:total,expiresAt:expires};
 }
 async addChunk(id:string,index:number,file:Express.Multer.File){
  if(!file)throw new BadRequestException('Multipart field "chunk" is required');const s=await this.db.uploadSession.findUnique({where:{id}});
  if(!s||s.status!=='ACTIVE'||s.expiresAt<new Date())throw new NotFoundException('Upload session not active');
  if(!Number.isInteger(index)||index<0||index>=s.totalChunks)throw new BadRequestException('Chunk index out of range');
  const expected=index===s.totalChunks-1?Number(s.totalSizeBytes)-index*Number(s.chunkSizeBytes):Number(s.chunkSizeBytes);
  if(file.size!==expected)throw new BadRequestException(`Chunk must be exactly ${expected} bytes`);
  const dir=join(this.temp,id);await fs.mkdir(dir,{recursive:true});const path=join(dir,`${index}.part`);await fs.writeFile(path,file.buffer);
  const received=(s.receivedChunks as number[]).filter(x=>x!==index).concat(index).sort((a,b)=>a-b);
  const uploaded=received.reduce((n,i)=>n+(i===s.totalChunks-1?Number(s.totalSizeBytes)-i*Number(s.chunkSizeBytes):Number(s.chunkSizeBytes)),0);
  await this.db.uploadSession.update({where:{id},data:{receivedChunks:received,uploadedSizeBytes:BigInt(uploaded)}});
  return {sessionId:id,receivedChunks:received,totalChunks:s.totalChunks,uploadedBytes:uploaded};
 }
 async complete(id:string){
  const s=await this.db.uploadSession.findUnique({where:{id},include:{mediaAsset:true}});if(!s||s.status!=='ACTIVE')throw new NotFoundException('Upload session not active');
  const got=(s.receivedChunks as number[]);if(got.length!==s.totalChunks)throw new BadRequestException(`Missing chunks: ${s.totalChunks-got.length}`);
  const dir=join(this.temp,id),output=join(this.temp,`${id}-source.bin`),out=createWriteStream(output,{flags:'w'});
  try{for(let i=0;i<s.totalChunks;i++)await pipeline((await import('fs')).createReadStream(join(dir,`${i}.part`)),out,{end:false});out.end();await new Promise<void>((resolve,reject)=>{out.once('finish',resolve);out.once('error',reject);});}catch(e){out.destroy();throw e;}
  const stat=await fs.stat(output);if(BigInt(stat.size)!==s.totalSizeBytes)throw new BadRequestException('Assembled upload size mismatch');
  const asset=await this.db.mediaAsset.update({where:{id:s.mediaAssetId},data:{processingStatus:'QUEUED'}});
  const job=await this.db.transcodeJob.create({data:{mediaAssetId:asset.id,status:'QUEUED',targetStorage:(process.env.STORAGE_MODE||'LOCAL'),requestedQualities:['360p','480p','720p','1080p','2160p']}});
  await this.queue.add('transcode',{jobId:job.id,mediaAssetId:asset.id,inputPath:output},{jobId:job.id,attempts:3,backoff:{type:'exponential',delay:5000},removeOnComplete:100,removeOnFail:500});
  await this.db.uploadSession.update({where:{id},data:{status:'COMPLETED'}});return {mediaAssetId:asset.id,transcodeJobId:job.id,status:'QUEUED'};
 }
 async status(id:string){const s=await this.db.uploadSession.findUnique({where:{id},include:{mediaAsset:true}});if(!s)throw new NotFoundException('Upload session not found');return {id:s.id,status:s.status,totalChunks:s.totalChunks,receivedChunks:s.receivedChunks,uploadedBytes:s.uploadedSizeBytes.toString(),totalBytes:s.totalSizeBytes.toString(),mediaStatus:s.mediaAsset.processingStatus};}
}
