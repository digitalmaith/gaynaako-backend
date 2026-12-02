import { Controller, Post, Get, Body, Param, UseGuards, Put } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { BrouillonsService } from './brouillons.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { JwtPayload } from '../auth/strategies/jwt.strategy';
import { CreateBrouillonDto } from './dto/create-brouillon.dto';
import { GenererDocumentDto } from './dto/generer-document.dto';

@ApiTags('brouillons')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('brouillons')
export class BrouillonsController {
  constructor(private readonly brouillonsService: BrouillonsService) {}

  @Post()
  @ApiOperation({ summary: 'Créer un brouillon de candidature' })
  create(@Body() dto: CreateBrouillonDto, @CurrentUser() user: JwtPayload) {
    return this.brouillonsService.create(user.sub, dto.opportuniteId);
  }

  @Get(':id')
  @ApiOperation({ summary: "Récupérer les détails d'un brouillon" })
  findOne(@Param('id') id: string, @CurrentUser() user: JwtPayload) {
    return this.brouillonsService.findOne(id, user.sub);
  }

  @Get(':id/analyser')
  @ApiOperation({ summary: 'Analyser les pièces du dossier de candidature' })
  analyser(@Param('id') id: string, @CurrentUser() user: JwtPayload) {
    return this.brouillonsService.analyserDossier(id, user.sub);
  }

  @Post(':id/ia/generer')
  @ApiOperation({ summary: "Générer un document avec l'IA pour ce brouillon" })
  generer(
    @Param('id') id: string,
    @Body() dto: GenererDocumentDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.brouillonsService.genererIA(id, user.sub, dto.type_document);
  }

  // ✨ NOUVELLE ROUTE POUR LA SAUVEGARDE
  @Put(':id/document/:code')
  @ApiOperation({ summary: "Sauvegarder les modifications d'un document" })
  sauvegarderDocument(
    @Param('id') id: string,
    @Param('code') code: string,
    @Body('contenu') contenu: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.brouillonsService.sauvegarderDocument(id, user.sub, code, contenu);
  }
}
