import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const user = context.switchToHttp().getRequest().user;
    if (!user || !['ADMIN', 'SUPER_ADMIN'].includes(user.role)) throw new ForbiddenException('Administrator access required');
    return true;
  }
}
