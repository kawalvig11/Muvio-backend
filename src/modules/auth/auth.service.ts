import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../../database/prisma.module';

@Injectable()
export class AuthService {
 constructor(private db: PrismaService, private jwt: JwtService) {}
 private hash(token: string) { return createHash('sha256').update(token).digest('hex'); }
 private async issue(user: any) {
  const accessToken = await this.jwt.signAsync({ sub:user.id, email:user.email, role:user.role }, { secret:process.env.JWT_ACCESS_SECRET, expiresIn:process.env.JWT_ACCESS_EXPIRES_IN || '15m' });
  const raw = randomBytes(48).toString('base64url'); const days = Number(process.env.JWT_REFRESH_EXPIRES_DAYS || 30);
  await this.db.refreshToken.create({ data:{ userId:user.id, tokenHash:this.hash(raw), expiresAt:new Date(Date.now()+days*86400000) } });
  return { accessToken, refreshToken:raw, tokenType:'Bearer', expiresIn:process.env.JWT_ACCESS_EXPIRES_IN || '15m' };
 }
 async register(input: {email:string;password:string;displayName?:string}) {
  const email=input.email.toLowerCase().trim();
  if (await this.db.user.findUnique({where:{email}})) throw new ConflictException('Email is already registered');
  const passwordHash=await bcrypt.hash(input.password,12);
  const user=await this.db.user.create({data:{email,passwordHash,displayName:input.displayName,profiles:{create:{name:input.displayName || 'Main'}}},select:{id:true,email:true,displayName:true,role:true}});
  return { user, ...await this.issue(user) };
 }
 async login(emailInput:string,password:string) {
  const user=await this.db.user.findUnique({where:{email:emailInput.toLowerCase().trim()}});
  if (!user || user.status!=='ACTIVE' || !(await bcrypt.compare(password,user.passwordHash))) throw new UnauthorizedException('Invalid email or password');
  const {passwordHash,...safe}=user; return {user:safe,...await this.issue(user)};
 }
 async refresh(raw:string) {
  const token=await this.db.refreshToken.findUnique({where:{tokenHash:this.hash(raw)},include:{user:true}});
  if (!token || token.revokedAt || token.expiresAt < new Date() || token.user.status!=='ACTIVE') throw new UnauthorizedException('Refresh token is invalid or expired');
  const rotated=await this.db.refreshToken.updateMany({where:{id:token.id,revokedAt:null},data:{revokedAt:new Date()}});
  if(rotated.count!==1)throw new UnauthorizedException('Refresh token has already been used');
  const {passwordHash,...safe}=token.user; return {user:safe,...await this.issue(token.user)};
 }
 async logout(raw:string) { await this.db.refreshToken.updateMany({where:{tokenHash:this.hash(raw),revokedAt:null},data:{revokedAt:new Date()}}); return {success:true}; }
}
