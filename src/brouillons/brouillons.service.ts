import { Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';

interface RequiredDocument {
  code: string;
  nom: string;
  description: string;
  obligatoire: boolean;
  generable_ia?: boolean;
  categories_hub?: string[];
}

interface IaAnalyserResponse {
  success: boolean;
  data: RequiredDocument[];
}

@Injectable()
export class BrouillonsService {
  private readonly logger = new Logger(BrouillonsService.name);
  private readonly iaEngineUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {
    this.iaEngineUrl = this.config.get<string>('IA_ENGINE_URL', 'http://localhost:3000');
  }

  async create(utilisateurId: string, opportuniteId: string) {
    const existing = await this.prisma.candidature.findUnique({
      where: { utilisateurId_opportuniteId: { utilisateurId, opportuniteId } },
    });
    if (existing) return existing;

    return this.prisma.candidature.create({
      data: {
        utilisateurId,
        opportuniteId,
        statut: 'BROUILLON',
        brouillonDemarre: true, // 👈 On le marque comme démarré
      },
    });
  }

  async findOne(id: string, utilisateurId: string) {
    const brouillon = await this.prisma.candidature.findUnique({
      where: { id },
      include: { opportunite: true, utilisateur: true },
    });

    if (!brouillon) throw new NotFoundException('Brouillon introuvable');
    if (brouillon.utilisateurId !== utilisateurId) throw new BadRequestException('Non autorisé');

    let documents: string[] = [];
    if (brouillon.documentsAdditionnels) {
      try {
        documents = JSON.parse(brouillon.documentsAdditionnels) as string[];
      } catch {
        this.logger.warn(`Impossible de parser les documents pour le brouillon ${id}`);
      }
    }

    return { ...brouillon, documents };
  }

  async genererIA(id: string, utilisateurId: string, typeDocument: string = 'plan_affaires') {
    const brouillon = await this.findOne(id, utilisateurId);

    try {
      this.logger.debug(`Appel IA pour le brouillon ${id} (Type: ${typeDocument})`);

      const response = await fetch(`${this.iaEngineUrl}/api/candidature/${id}/generer-document`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type_document: typeDocument, langue: 'fr' }),
      });

      if (!response.ok) {
        throw new Error(`Erreur HTTP: ${response.status}`);
      }

      const data = (await response.json()) as {
        success: boolean;
        data: { contenu: string };
      };

      const contenuGenere = data.data.contenu;
      let documentId: string | null = null;

      if (typeDocument === 'lettre_motivation') {
        await this.prisma.candidature.update({
          where: { id },
          data: { lettreMotivation: contenuGenere, lettreMotivationGeneree: true },
        });
      } else {
        const nouveauDoc = await this.prisma.documentUtilisateur.create({
          data: {
            utilisateurId: brouillon.utilisateurId,
            type: 'AUTRE',
            libelle: `Brouillon IA - ${typeDocument}`,
            nomFichier: `brouillon_ia_${Date.now()}.md`,
            mimeType: 'text/markdown',
            tailleOctets: contenuGenere.length,
            publicId: `temp_${Date.now()}`,
            resourceType: 'raw',
          },
        });
        documentId = nouveauDoc.id;

        const docsActuels = brouillon.documents || [];
        const nouveauxRefs = [...docsActuels, nouveauDoc.id];

        await this.prisma.candidature.update({
          where: { id },
          data: {
            documentsAdditionnels: JSON.stringify(nouveauxRefs),
            scoreCompletude: Math.min(100, (brouillon.scoreCompletude || 0) + 30),
          },
        });
      }

      return {
        success: true,
        message: 'Document généré et sauvegardé',
        contenu: contenuGenere,
        documentId,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Erreur inconnue';
      this.logger.error(`Erreur lors de la génération IA: ${message}`);
      throw new BadRequestException(`Erreur IA: ${message}`);
    }
  }

  async analyserDossier(id: string, utilisateurId: string) {
    const brouillon = await this.findOne(id, utilisateurId);
    const opp = brouillon.opportunite;

    let docsRequisDef: RequiredDocument[] = [];
    try {
      const res = await fetch(`${this.iaEngineUrl}/api/candidature/analyser-docs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ opportunity: opp }),
      });

      if (res.ok) {
        const data = (await res.json()) as IaAnalyserResponse;
        docsRequisDef = data.data || [];
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Erreur inconnue';
      this.logger.error(`Erreur lors de l'analyse des documents requis: ${message}`);
    }

    // Si l'IA ne trouve rien, on force les documents par défaut
    if (!docsRequisDef || docsRequisDef.length === 0) {
      docsRequisDef = [
        {
          code: 'lettre_motivation',
          nom: 'Lettre de motivation',
          description: 'Lettre personnalisée pour expliquer votre intérêt et vos motivations.',
          obligatoire: true,
          generable_ia: true,
          categories_hub: ['LETTRES_MOTIVATION'],
        },
        {
          code: 'plan_affaires',
          nom: 'Business Plan / Note de projet',
          description: 'Présentation de votre projet, modèle économique et impact.',
          obligatoire: false,
          generable_ia: true,
          categories_hub: ['PLAN_AFFAIRES'],
        },
      ];
    }

    const userDocs = await this.prisma.documentUtilisateur.findMany({
      where: { utilisateurId },
    });

    const checklist = docsRequisDef.map((req) => {
      let possede = userDocs.find((ud) => {
        const typeMatch = (req.categories_hub || []).includes(ud.type);
        const nameMatch = (ud.libelle || '').toLowerCase() === req.code.toLowerCase();
        return typeMatch || nameMatch;
      });

      // ✨ LA CORRECTION EST ICI ✨
      // On vérifie si la lettre de motivation est directement dans la candidature
      if (req.code === 'lettre_motivation' && !possede && brouillon.lettreMotivation) {
        possede = {
          id: 'candidature_lettre',
          type: 'LETTRES_MOTIVATION',
          libelle: 'Lettre de motivation',
        } as any; // On force le type pour satisfaire TypeScript
      }

      return {
        code: req.code,
        nom: req.nom,
        description: req.description,
        obligatoire: req.obligatoire,
        generable_ia: req.generable_ia || false,
        statut: possede ? 'fourni' : 'manquant',
        document_utilisateur: possede || null,
      };
    });

    return checklist;
  }

  // ✨ NOUVELLE MÉTHODE POUR SAUVEGARDER
  async sauvegarderDocument(id: string, utilisateurId: string, code: string, contenu: string) {
    const brouillon = await this.findOne(id, utilisateurId);

    if (code === 'lettre_motivation') {
      // Mise à jour de la lettre dans la candidature
      await this.prisma.candidature.update({
        where: { id },
        data: {
          lettreMotivation: contenu,
          lettreMotivationGeneree: false, // false = modifiée par l'utilisateur (pas l'IA pure)
        },
      });
    } else {
      // Pour les autres documents, on cherche si un document correspondant existe déjà
      const existingDoc = await this.prisma.documentUtilisateur.findFirst({
        where: {
          utilisateurId,
          libelle: `Brouillon IA - ${code}`,
        },
      });

      if (existingDoc) {
        // On met à jour la taille (on ne stocke pas le texte brut ici)
        await this.prisma.documentUtilisateur.update({
          where: { id: existingDoc.id },
          data: { tailleOctets: contenu.length },
        });
      }
    }

    return { success: true, message: 'Document enregistré avec succès' };
  }

  async demarrerBrouillon(id: string, utilisateurId: string) {
    await this.findOne(id, utilisateurId); // Vérifie les droits
    return this.prisma.candidature.update({
      where: { id },
      data: { statut: 'BROUILLON' }, // Le statut est déjà BROUILLON, mais on pourrait ajouter un booléen
    });
  }
}
