import { Controller,Get,Param,Query,Res,UnauthorizedException,NotFoundException,UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { posix } from 'path';
import { LocalStorageProvider } from '../../storage/local-storage.provider';
import { StorageService } from '../../storage/storage.service';
import { PrismaService } from '../../database/prisma.module';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
@Controller('stream') export class StreamingController {
 constructor(private local:LocalStorageProvider,private storage:StorageService,private db:PrismaService){}
 @Get('local/:path(.*)') async localFile(@Param('path') path:string,@Query('expires') expires:string,@Query('signature') signature:string,@Res() res:Response){
  const key=Array.isArray(path)?path.join('/'):path;const exp=Number(expires);if(!this.local.verify(key,exp,signature||''))throw new UnauthorizedException('Invalid or expired media URL');
  if(!(await this.local.exists(key)))throw new NotFoundException('Media object not found');const data=await this.local.getFile(key);const ext=key.split('.').pop()?.toLowerCase();
  const types:any={m3u8:'application/vnd.apple.mpegurl',ts:'video/mp2t',m4s:'video/iso.segment',vtt:'text/vtt',jpg:'image/jpeg',webp:'image/webp'};
  if(ext==='m3u8'){
    const text=data.toString('utf8');const base=posix.dirname(key);const rewrittenLines=await Promise.all(text.split(/\r?\n/).map(async line=>{
      if(!line || line.startsWith('#') && !line.includes('URI=')) return line;
      if(line.startsWith('#') && line.includes('URI=')) { const match=line.match(/URI="([^"]+)"/); if(!match)return line; const child=posix.normalize(posix.join(base,match[1])); const u=await this.local.signedUrl(child,Math.max(1,exp-Math.floor(Date.now()/1000))); return line.replace(match[1],u); }
      if(/^https?:\/\//i.test(line))return line;
      const child=posix.normalize(posix.join(base,line));return await this.local.signedUrl(child,Math.max(1,exp-Math.floor(Date.now()/1000)));
    }));const rewritten=rewrittenLines.join('\n');
    res.setHeader('Content-Type',types[ext]);res.setHeader('Cache-Control','private, no-store');res.send(rewritten);return;
  }
  const contentType=ext?types[ext]:undefined;res.setHeader('Content-Type',contentType||'application/octet-stream');res.setHeader('Cache-Control','private, max-age=60');res.send(data);
 }
 @UseGuards(JwtAuthGuard)
 @Get('assets/:id/urls') async urls(@Param('id') id:string){const asset=await this.db.mediaAsset.findUnique({where:{id}});if(!asset||asset.processingStatus!=='READY'||!asset.masterPlaylistKey)throw new NotFoundException('Playable media not found');return {mediaAssetId:id,playbackUrls:{LOCAL:await this.local.signedUrl(asset.masterPlaylistKey,300)},expiresInSeconds:300};}
}
