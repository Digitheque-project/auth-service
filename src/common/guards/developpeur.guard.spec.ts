import { GUARDS_METADATA } from '@nestjs/common/constants';
import { DeveloppeurGuard } from './developpeur.guard';
import { RoleController } from '../../role/role.controller';
import { PermissionController } from '../../permission/permission.controller';

const passe = (user: unknown) => {
  try {
    return new DeveloppeurGuard().canActivate({ switchToHttp: () => ({ getRequest: () => ({ user }) }) } as any);
  } catch {
    return false;
  }
};
const agent = (roleName: string) => ({ userId: '8ef60862-2708-4a89-89cb-b213d1902398', services: [{ roleName }] });

describe('DeveloppeurGuard', () => {
  it('refuse tous les comptes, même Admin, et laisse passer les scripts', () => {
    expect([passe(agent('Admin')), passe(agent('Major')), passe({})]).toEqual([false, false, false]);
    expect([passe({ userId: 'initialisation-deploiement', role: 'SERVICE' }), passe(undefined)]).toEqual([true, false]);
  });

  it('protège les écritures, pas la lecture', () => {
    const garde = (c: any, m: string) => (Reflect.getMetadata(GUARDS_METADATA, c.prototype[m]) ?? []).includes(DeveloppeurGuard);
    expect(['create', 'update', 'remove', 'findAll', 'findOne'].map((m) => garde(RoleController, m))).toEqual([true, true, true, false, false]);
    expect(['create', 'update', 'remove', 'findAll', 'findOne'].map((m) => garde(PermissionController, m))).toEqual([true, true, true, false, false]);
  });
});
