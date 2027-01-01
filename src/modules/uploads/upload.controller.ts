import { Body,Controller,Post,Param,Put,UseGuards,UploadedFile,UseInterceptors,Get } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AdminGuard } from '../auth/admin.guard';
import { UploadService } from './upload.service';
@ApiTags('Uploads') @ApiBearerAuth() @UseGuards(JwtAuthGuard,AdminGuard) @Controller('uploads')
export class UploadController {
 constructor(private uploads:UploadService){}
 @Post('sessions') create(@Body() b:{titleId?:string;episodeId?:string;filename:string;sizeBytes:number;mimeType?:string;qualities?:string[]}){return this.uploads.create(b);}
 @Put('sessions/:id/chunks/:index') @UseInterceptors(FileInterceptor('chunk',{limits:{fileSize:Number(process.env.UPLOAD_CHUNK_SIZE_BYTES||8388608)}})) chunk(@Param('id') id:string,@Param('index') index:string,@UploadedFile() file:Express.Multer.File){return this.uploads.addChunk(id,Number(index),file);}
 @Post('sessions/:id/complete') complete(@Param('id') id:string){return this.uploads.complete(id);}
 @Get('sessions/:id') status(@Param('id') id:string){return this.uploads.status(id);}
}
