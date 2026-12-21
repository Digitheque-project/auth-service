import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';

import { ApiBearerAuth, ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { AdminGuard } from 'src/common/guards/admin.guard';
import { Public } from 'src/common/decorators/public.decorator';
import { UserClientService } from 'src/user-client/user-client.service';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly userClient: UserClientService,
  ) {}

  // Nombre réel d'utilisateurs actifs, affiché sur la page de connexion (20/12/2026) à la
  // place d'un « +200 » écrit en dur. Public (page sans connexion) ; seul le nombre sort,
  // gardé 10 minutes pour ne pas interroger user-services à chaque affichage.
  private compteCache: { valeur: number; le: number } | null = null;

  @Get('statistiques')
  @Public()
  @ApiOperation({ summary: "Nombre d'utilisateurs actifs (page de connexion)" })
  async statistiques() {
    const maintenant = Date.now();
    if (!this.compteCache || maintenant - this.compteCache.le > 10 * 60 * 1000) {
      try {
        this.compteCache = { valeur: await this.userClient.compterUtilisateursActifs(), le: maintenant };
      } catch {
        if (!this.compteCache) return { utilisateurs: null };
      }
    }
    return { utilisateurs: this.compteCache.valeur };
  }

  @Post('register')
  @ApiBearerAuth()
  @UseGuards(AdminGuard)
  @ApiOperation({
    summary: 'Créer un utilisateur',
  })
  @ApiBody({
    type: RegisterDto,
  })
  @ApiResponse({
    status: 201,
    description: 'Utilisateur créé avec succès',
  })
  async register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('login')
  @Public()
  @ApiOperation({
    summary: 'Connexion utilisateur',
  })
  @ApiBody({
    type: LoginDto,
  })
  @ApiResponse({
    status: 200,
    description: 'Connexion réussie',
  })
  async login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Post('logout')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Déconnexion' })
  @ApiResponse({ status: 200, description: 'Déconnecté' })
  logout() {
    return { message: 'Déconnexion réussie' };
  }
}
