import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { UserClientService } from '../user-client/user-client.service';
import { RoleService } from '../role/role.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly userClient: UserClientService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly roleService: RoleService,
  ) {}

  // Les bases Postgres gratuites (Render) coupent parfois une connexion
  // inactive sans prévenir le pool TypeORM : la 1ère requête sur cette
  // connexion échoue avec "Connection terminated unexpectedly", la suivante
  // réussit sur une connexion fraîche. On retente une fois avant d'abandonner,
  // uniquement sur ce message précis, pour ne jamais masquer une vraie panne.
  private async withStaleConnectionRetry<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      const message = (error as Error)?.message ?? '';
      if (message.includes('Connection terminated unexpectedly')) {
        return fn();
      }
      throw error;
    }
  }

  private async fetchServices(): Promise<any[]> {
    // Passe par la gateway (registre central des URLs de services) au lieu
    // d'appeler service-service en direct : en cas de coupure/migration du
    // service, seule la variable d'env de la gateway change, pas celle-ci.
    const url = this.configService.get<string>('GATEWAY_URL');
    const apiKey = this.configService.get<string>('INTERNAL_API_KEY');
    console.log(`Fetching services from ${url}/services`);
    const res = await fetch(`${url}/services`, {
      signal: AbortSignal.timeout(15000),
      headers: { 'x-api-key': apiKey ?? '' },
    });
    if (!res.ok) {
      console.error(`Service-service returned ${res.status}`);
      throw new Error(`Service-service unavailable (${res.status})`);
    }
    const data = await res.json();
    return Array.isArray(data) ? data : (data.services ?? []);
  }

  private async fetchChus(): Promise<any[]> {
    // Idem fetchServices() ci-dessus : via la gateway plutôt qu'en direct.
    const url = this.configService.get<string>('GATEWAY_URL');
    const apiKey = this.configService.get<string>('INTERNAL_API_KEY');
    console.log(`Fetching CHUs from ${url}/chu`);
    const res = await fetch(`${url}/chu`, {
      signal: AbortSignal.timeout(15000),
      headers: { 'x-api-key': apiKey ?? '' },
    });
    if (!res.ok) {
      console.error(`Chu-service returned ${res.status}`);
      throw new Error(`Chu-service unavailable (${res.status})`);
    }
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }

  async register(dto: RegisterDto) {
    try {
      const hashedPassword = await bcrypt.hash(dto.password, 10);

      const user = await this.userClient.create({
        name: dto.name,
        firstname: dto.firstname,
        job: dto.job,
        matricule: dto.matricule,
        registration_number_professional_order:
          dto.registration_number_professional_order,
        professional_order: dto.professional_order,
        email: dto.email,
        phone: dto.phone,
        password: hashedPassword,
        isActive: dto.isActive ?? true,
      });

      return {
        message: 'Utilisateur créé avec succès',
        user,
      };
    } catch (error) {
      console.error(error);

      const status = error.response?.status;
      const data = error.response?.data;

      if (status === 409) {
        throw new ConflictException(
          data?.message || 'Utilisateur déjà existant',
        );
      }

      if (status === 400) {
        throw new BadRequestException(data?.message || 'Données invalides');
      }

      if (error.code === 'ECONNREFUSED' || error.code === 'ECONNRESET') {
        throw new InternalServerErrorException(
          'Service utilisateur indisponible',
        );
      }

      throw new InternalServerErrorException(
        data?.message || 'Erreur lors de la création de l\'utilisateur',
      );
    }
  }

  async login(dto: LoginDto) {
    try {
      const userData = await this.userClient.findByEmail(dto.email);

      if (!userData) {
        throw new UnauthorizedException('Identifiants incorrects');
      }

      const valid = await bcrypt.compare(dto.password, userData.password);

      if (!valid) {
        throw new UnauthorizedException('Identifiants incorrects');
      }

      // Compte désactivé par l'administrateur : on le garde (son nom reste
      // sur les dossiers qu'il a remplis) mais il ne peut plus se connecter.
      if (userData.isActive === false) {
        throw new UnauthorizedException("Compte désactivé : adressez-vous à l'administrateur");
      }

      const rawServices = (userData.serviceRoles ?? []).map((sr: any) => ({
        serviceId: sr.serviceId,
        roleId: sr.roleId,
      }));

      const [allRoles, allServices, allChus] = await Promise.all([
        this.withStaleConnectionRetry(() => this.roleService.findAll()),
        this.fetchServices(),
        this.fetchChus(),
      ]);

      const rolePermissionsMap = new Map<string, string[]>();
      for (const r of allRoles) {
        rolePermissionsMap.set(r.id, (r.permissions ?? []).map((p: any) => p.name));
      }

      const roleNameMap = new Map<string, string>();
      for (const r of allRoles) roleNameMap.set(r.id, r.name);

      const serviceMap = new Map<string, any>();
      for (const s of allServices) serviceMap.set(s.id, s);

      const chuMap = new Map<string, any>();
      for (const c of allChus) chuMap.set(c.id, c);

      const services = rawServices.map(s => {
        const svc = serviceMap.get(s.serviceId);
        const fiche = svc?.chuId ? chuMap.get(svc.chuId) ?? null : null;
        // Jeton allégé : la fiche CHU est répétée pour chaque service, et un
        // compte à ~10 services dépassait la taille d'en-tête admise par nginx
        // (400 « Request Header Or Cookie Too Large »). On ne garde que ce que
        // les fronts lisent dans le jeton ; adresse, téléphone, e-mail et
        // responsable restent disponibles dans le registre des CHU (GET /chu).
        const chu = fiche
          ? { id: fiche.id, name: fiche.name ?? null, logoUrl: fiche.logoUrl ?? null }
          : null;
        return {
          serviceId: s.serviceId,
          serviceName: svc?.name ?? null,
          baseUrl: svc?.baseUrl ?? null,
          roleId: s.roleId,
          roleName: roleNameMap.get(s.roleId) ?? null,
          permissions: rolePermissionsMap.get(s.roleId) ?? [],
          chu,
        };
      });

      const payload = {
        userId: userData.id,
        name: userData.name,
        firstname: userData.firstname,
        email: userData.email,
        services,
      };

      const accessToken = this.jwtService.sign(payload);

      return { accessToken };
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }

      console.log('[login error]', (error as Error).message);

      if (error.code === 'ECONNREFUSED' || error.code === 'ECONNRESET') {
        throw new InternalServerErrorException(
          'Service utilisateur indisponible',
        );
      }

      throw new InternalServerErrorException(
        (error as Error).message || 'Erreur lors de la connexion',
      );
    }
  }
}
