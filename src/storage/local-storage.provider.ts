import { Injectable, NotFoundException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { createReadStream, promises as fs } from 'fs';
import { join, resolve, dirname } from 'path';
import { StorageProvider, StorageObjectInfo } from './storage.interface';
@Injectable()
export class LocalStorageProvider implements StorageProvider {
 readonly name='LOCAL' as const; private root=resolve(process.env.LOCAL_STORAGE_ROOT || './storage');
 private path(key:string) { const p=resolve(this.root,key); if (!p.startsWith(this.root+require('path').sep)) throw new Error('Invalid storage key'); return p; }
 async putFile(key:string,source:string):Promise<StorageObjectInfo>{const p=this.path(key);await fs.mkdir(dirname(p),{recursive:true});await fs.copyFile(source,p);const s=await fs.stat(p);return {provider:'LOCAL',key,sizeBytes:s.size};}
 async getFile(key:string){try{return await fs.readFile(this.path(key));}catch{throw new NotFoundException('Media object not found');}}
 async openReadStream(key:string){const p=this.path(key);await fs.access(p);return createReadStream(p);}
 async delete(key:string){await fs.rm(this.path(key),{force:true});}
 async exists(key:string){try{await fs.access(this.path(key));return true;}catch{return false;}}
 async signedUrl(key:string,expiresSeconds:number){const exp=Math.floor(Date.now()/1000)+expiresSeconds;const secret=process.env.LOCAL_SIGNING_SECRET;if(!secret)throw new Error('LOCAL_SIGNING_SECRET is required');const sig=createHmac('sha256',secret).update(`${key}:${exp}`).digest('hex');return `${(process.env.LOCAL_PUBLIC_BASE_URL||'http://localhost:4000/api/v1/stream/local').replace(/\/$/,'')}/${key.split('/').map(encodeURIComponent).join('/')}?expires=${exp}&signature=${sig}`;}
 verify(key:string,exp:number,sig:string){if(exp<Math.floor(Date.now()/1000))return false;const expected=createHmac('sha256',process.env.LOCAL_SIGNING_SECRET||'').update(`${key}:${exp}`).digest();try{return timingSafeEqual(expected,Buffer.from(sig,'hex'));}catch{return false;}}
 async list(prefix:string){const base=this.path(prefix);const out:Array<{key:string;size:number}>=[];async function walk(p:string,rel:string){let entries;try{entries=await fs.readdir(p,{withFileTypes:true});}catch{return;}for(const e of entries){const full=join(p,e.name),r=rel?`${rel}/${e.name}`:e.name;if(e.isDirectory())await walk(full,r);else{const st=await fs.stat(full);out.push({key:r,size:st.size});}}}await walk(base,prefix);return out;}
}
