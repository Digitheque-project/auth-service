import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom, timeout, catchError, throwError } from 'rxjs';
import { AxiosError } from 'axios';
import { buildInternalAuthHeader } from './internal-auth.util';

@Injectable()
export class UserClientService {
  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) {}

  private authHeaders(): Record<string, string> {
    return buildInternalAuthHeader(this.configService.get<string>('JWT_SECRET'));
  }

  private async request<T>(call: () => Promise<{ data: T }>): Promise<T> {
    try {
      const result = await call();
      return result.data;
    } catch (error) {
      const axiosError = error as AxiosError;

      console.log('================');
      console.log('CODE:', axiosError.code);
      console.log('MESSAGE:', axiosError.message);
      console.log('STATUS:', axiosError.response?.status);
      console.log('DATA:', axiosError.response?.data);
      console.log('URL:', axiosError.config?.url);
      console.log('BASE URL:', axiosError.config?.baseURL);
      console.log(
        'FULL URL:',
        `${axiosError.config?.baseURL}${axiosError.config?.url}`,
      );
      console.log('================');

      if (
        axiosError.code === 'ECONNREFUSED' ||
        axiosError.code === 'ECONNRESET'
      ) {
        throw new InternalServerErrorException(
          'Service utilisateur indisponible',
        );
      }

      if (axiosError.response) {
        throw {
          response: {
            status: axiosError.response.status,
            data: axiosError.response.data,
          },
        };
      }

      throw new InternalServerErrorException(
        'Erreur de communication avec le service utilisateur',
      );
    }
  }

  async create(data: Record<string, any>) {
    return this.request(() =>
      firstValueFrom(
        this.httpService
          .post('/users', data, { headers: this.authHeaders() })
          .pipe(
            timeout(10000),
            catchError((err) => throwError(() => err)),
          ),
      ),
    );
  }

  async findByEmail(email: string) {
    return this.request(() =>
      firstValueFrom(
        this.httpService
          .get(`/users/by-email/${encodeURIComponent(email)}`, {
            headers: this.authHeaders(),
          })
          .pipe(
            timeout(10000),
            catchError((err) => throwError(() => err)),
          ),
      ),
    );
  }

  async findOne(id: string) {
    return this.request(() =>
      firstValueFrom(
        this.httpService.get(`/users/${id}`, { headers: this.authHeaders() }).pipe(
          timeout(10000),
          catchError((err) => throwError(() => err)),
        ),
      ),
    );
  }

  /** Nombre d'utilisateurs actifs (page de connexion, 20/12/2026). */
  async compterUtilisateursActifs(): Promise<number> {
    const data = await this.request<{ users?: unknown[]; total?: number }>(() =>
      firstValueFrom(
        this.httpService.get('/users?isActive=true', { headers: this.authHeaders() }).pipe(
          timeout(10000),
          catchError((err) => throwError(() => err)),
        ),
      ),
    );
    return typeof data?.total === 'number' ? data.total : Array.isArray(data?.users) ? data.users.length : 0;
  }
}
