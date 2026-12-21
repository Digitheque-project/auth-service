import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * Création, modification et suppression des rôles et des permissions.
 * Réservé aux développeurs : leurs scripts signent un jeton de service avec le
 * secret de la plateforme. Aucun compte n'y a droit, pas même l'administrateur
 * (décision du 22/12/2026) : une erreur ici bloque des services entiers.
 */
@Injectable()
export class DeveloppeurGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const agent = context.switchToHttp().getRequest().user;
    const id = String(agent?.userId ?? agent?.sub ?? '');
    if (agent?.role === 'SERVICE' || (!!id && !UUID.test(id))) return true;
    throw new ForbiddenException('Réservé aux développeurs de la plateforme');
  }
}
