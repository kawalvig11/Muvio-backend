import { Injectable } from '@nestjs/common';
import { LocalStorageProvider } from './local-storage.provider';
import { S3StorageProvider } from './s3-storage.provider';
import { ProviderName,StorageProvider,StorageObjectInfo } from './storage.interface';
@Injectable()
export class StorageService {
 private mode=(process.env.STORAGE_MODE||'LOCAL').toUpperCase();
 constructor(public readonly local:LocalStorageProvider,public readonly s3:S3StorageProvider){}
 providers():StorageProvider[]{if(this.mode==='LOCAL')return [this.local];if(this.mode==='S3')return [this.s3];if(this.mode==='BOTH')return [this.local,this.s3];throw new Error('STORAGE_MODE must be LOCAL, S3 or BOTH');}
 async putFile(key:string,path:string,contentType?:string){const results:StorageObjectInfo[]=[];const errors:string[]=[];for(const p of this.providers()){try{results.push(await p.putFile(key,path,contentType));}catch(e){errors.push(`${p.name}: ${(e as Error).message}`);}}if(results.length!==this.providers().length)throw new Error(`Storage replication incomplete. Success=${results.map(x=>x.provider).join(',')}; errors=${errors.join('; ')}`);return results;}
 async signedUrls(key:string,ttl=300){const out:Record<string,string>={};for(const p of this.providers())out[p.name]=await p.signedUrl(key,ttl);return out;}
 async delete(key:string){await Promise.all(this.providers().map(p=>p.delete(key)));}
 async getFrom(provider:ProviderName,key:string){return (provider==='LOCAL'?this.local:this.s3).getFile(key);}
}
