import { Injectable, NotFoundException } from '@nestjs/common';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createReadStream } from 'fs';
import { StorageProvider,StorageObjectInfo } from './storage.interface';
@Injectable()
export class S3StorageProvider implements StorageProvider {
 readonly name='S3' as const; private client=new S3Client({region:process.env.AWS_REGION||'ap-south-1'}); private bucket=process.env.AWS_S3_BUCKET||'';
 private ready(){if(!this.bucket)throw new Error('AWS_S3_BUCKET is required for S3 storage');}
 async putFile(key:string,path:string,contentType='application/octet-stream'):Promise<StorageObjectInfo>{this.ready();const {stat}=await import('fs/promises');const s=await stat(path);await this.client.send(new PutObjectCommand({Bucket:this.bucket,Key:key,Body:createReadStream(path),ContentLength:s.size,ContentType:contentType}));return {provider:'S3',key,bucket:this.bucket,sizeBytes:s.size};}
 async getFile(key:string){this.ready();try{const r=await this.client.send(new GetObjectCommand({Bucket:this.bucket,Key:key}));return Buffer.from(await r.Body!.transformToByteArray());}catch{throw new NotFoundException('S3 object not found');}}
 async delete(key:string){this.ready();await this.client.send(new DeleteObjectCommand({Bucket:this.bucket,Key:key}));}
 async exists(key:string){this.ready();try{await this.client.send(new HeadObjectCommand({Bucket:this.bucket,Key:key}));return true;}catch{return false;}}
 async signedUrl(key:string,expiresSeconds:number){this.ready();return getSignedUrl(this.client,new GetObjectCommand({Bucket:this.bucket,Key:key}),{expiresIn:expiresSeconds});}
 async list(prefix:string){this.ready();const r=await this.client.send(new ListObjectsV2Command({Bucket:this.bucket,Prefix:prefix}));return (r.Contents||[]).map(o=>({key:o.Key||'',size:o.Size||0}));}
}
