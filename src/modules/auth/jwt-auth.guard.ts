import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
@Injectable()
export class JwtAuthGuard implements CanActivate {
 constructor(private jwt: JwtService) {}
 async canActivate(ctx: ExecutionContext) {
  const req = ctx.switchToHttp().getRequest(); const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) throw new UnauthorizedException('Bearer token required');
  try { const p = await this.jwt.verifyAsync(header.slice(7), { secret: process.env.JWT_ACCESS_SECRET }); req.user = { sub: p.sub, email: p.email, role: p.role }; return true; }
  catch { throw new UnauthorizedException('Invalid or expired access token'); }
 }
}
