export type ProviderName = 'LOCAL' | 'S3';
export interface StorageObjectInfo { provider:ProviderName; key:string; bucket?:string; sizeBytes:number; }
export interface StorageProvider {
 readonly name:ProviderName;
 putFile(key:string, localPath:string, contentType?:string):Promise<StorageObjectInfo>;
 getFile(key:string):Promise<Buffer>;
 delete(key:string):Promise<void>;
 exists(key:string):Promise<boolean>;
 signedUrl(key:string,expiresSeconds:number):Promise<string>;
 list(prefix:string):Promise<Array<{key:string;size:number}>>;
}
