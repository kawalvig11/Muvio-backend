import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { PrismaModule } from './database/prisma.module';
import { AuthModule } from './modules/auth/auth.module';
import { StorageModule } from './storage/storage.module';
import { UploadModule } from './modules/uploads/upload.module';
import { StreamingModule } from './modules/streaming/streaming.module';
@Module({ imports: [ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }), BullModule.forRoot({ connection: { host: process.env.REDIS_HOST || 'localhost', port: Number(process.env.REDIS_PORT || 6379), password: process.env.REDIS_PASSWORD || undefined } }), PrismaModule, AuthModule, StorageModule, UploadModule, StreamingModule] })
export class AppModule {}
