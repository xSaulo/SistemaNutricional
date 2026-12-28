import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res, StreamableFile } from '@nestjs/common';
import {
  ClientConsentState,
  ClientDocument,
  Condition,
  ConditionInput,
  conditionInputSchema,
  ConditionUpdate,
  conditionUpdateSchema,
  ConsentDecisionInput,
  consentDecisionSchema,
  ConsentDocument,
  ConsentDocumentInput,
  consentDocumentInputSchema,
  ConsentDocumentUpdate,
  consentDocumentUpdateSchema,
  Consultation,
  ConsultationInput,
  consultationInputSchema,
  ConsultationLink,
  ConsultationLinksQuery,
  consultationLinksQuerySchema,
  ConsultationRecord,
  ConsultationListQuery,
  consultationListQuerySchema,
  ConsultationUpdate,
  consultationUpdateSchema,
  DocumentUploadQuery,
  documentUploadQuerySchema,
  Intake,
  IntakeInput,
  intakeInputSchema,
  Medication,
  MedicationInput,
  medicationInputSchema,
  MedicationUpdate,
  medicationUpdateSchema,
  Page,
} from '@sn/shared';
import type { Request, Response } from 'express';
import { CurrentActor, RequirePermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { ConsentsService } from './consents.service';
import { ConsultationsService } from './consultations.service';
import { DocumentsService, RequestMeta } from './documents.service';
import { RecordsService } from './records.service';

const uuid = new ParseUUIDPipe();
const metaOf = (req: Request): RequestMeta => ({ ip: req.ip, userAgent: req.get('user-agent') ?? undefined, requestId: req.requestId });

/** Expediente clínico del cliente. Todas las rutas verifican que el actor atiende al cliente. */
@Controller('clients/:clientId')
export class RecordsController {
  constructor(
    private readonly records: RecordsService,
    private readonly consultations: ConsultationsService,
    private readonly documents: DocumentsService,
    private readonly consents: ConsentsService,
  ) {}

  // Objetivos y hábitos --------------------------------------------------------

  @RequirePermission('records.read')
  @Get('intake')
  getIntake(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string): Promise<Intake> {
    return this.records.getIntake(actor, clientId);
  }

  @RequirePermission('records.write')
  @Put('intake')
  saveIntake(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Body(new ZodBody(intakeInputSchema)) body: IntakeInput): Promise<Intake> {
    return this.records.saveIntake(actor, clientId, body);
  }

  // Condiciones ----------------------------------------------------------------

  @RequirePermission('records.read')
  @Get('conditions')
  listConditions(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string): Promise<Condition[]> {
    return this.records.listConditions(actor, clientId);
  }

  @RequirePermission('records.write')
  @Post('conditions')
  createCondition(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Body(new ZodBody(conditionInputSchema)) body: ConditionInput): Promise<Condition> {
    return this.records.createCondition(actor, clientId, body);
  }

  @RequirePermission('records.write')
  @Patch('conditions/:id')
  updateCondition(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Param('id', uuid) id: string,
    @Body(new ZodBody(conditionUpdateSchema)) body: ConditionUpdate,
  ): Promise<Condition> {
    return this.records.updateCondition(actor, clientId, id, body);
  }

  // Medicamentos y suplementos -------------------------------------------------

  @RequirePermission('records.read')
  @Get('medications')
  listMedications(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string): Promise<Medication[]> {
    return this.records.listMedications(actor, clientId);
  }

  @RequirePermission('records.write')
  @Post('medications')
  createMedication(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Body(new ZodBody(medicationInputSchema)) body: MedicationInput): Promise<Medication> {
    return this.records.createMedication(actor, clientId, body);
  }

  @RequirePermission('records.write')
  @Patch('medications/:id')
  updateMedication(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Param('id', uuid) id: string,
    @Body(new ZodBody(medicationUpdateSchema)) body: MedicationUpdate,
  ): Promise<Medication> {
    return this.records.updateMedication(actor, clientId, id, body);
  }

  // Consultas ------------------------------------------------------------------

  @RequirePermission('records.read')
  @Get('consultations')
  listConsultations(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Query(new ZodBody(consultationListQuerySchema)) query: ConsultationListQuery,
  ): Promise<Page<Consultation>> {
    return this.consultations.list(actor, clientId, query);
  }

  @RequirePermission('records.read')
  @Get('consultations/:id')
  getConsultation(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Param('id', uuid) id: string): Promise<Consultation> {
    return this.consultations.get(actor, clientId, id);
  }

  @RequirePermission('records.read')
  @Get('consultations/:id/record')
  consultationRecord(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Param('id', uuid) id: string): Promise<ConsultationRecord> {
    return this.consultations.record(actor, clientId, id);
  }

  @RequirePermission('records.write')
  @Post('consultations')
  createConsultation(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Body(new ZodBody(consultationInputSchema)) body: ConsultationInput,
  ): Promise<Consultation> {
    return this.consultations.create(actor, clientId, body);
  }

  @RequirePermission('records.write')
  @Patch('consultations/:id')
  updateConsultation(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Param('id', uuid) id: string,
    @Body(new ZodBody(consultationUpdateSchema)) body: ConsultationUpdate,
  ): Promise<Consultation> {
    return this.consultations.update(actor, clientId, id, body);
  }

  @RequirePermission('records.write')
  @Post('consultations/:id/close')
  closeConsultation(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Param('id', uuid) id: string): Promise<Consultation> {
    return this.consultations.close(actor, clientId, id);
  }

  // Documentos -----------------------------------------------------------------

  @RequirePermission('records.read')
  @Get('documents')
  listDocuments(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string): Promise<ClientDocument[]> {
    return this.documents.list(actor, clientId);
  }

  /** El cuerpo es el archivo tal cual (PDF o imagen); los datos van en la dirección. */
  @RequirePermission('files.upload')
  @Post('documents')
  uploadDocument(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Query(new ZodBody(documentUploadQuerySchema)) query: DocumentUploadQuery,
    @Req() req: Request,
  ): Promise<ClientDocument> {
    return this.documents.upload(actor, clientId, query, req.body);
  }

  @RequirePermission('records.read')
  @Get('documents/:id/file')
  async downloadDocument(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Param('id', uuid) id: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.documents.download(actor, clientId, id, metaOf(req));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const inline = req.query.inline === 'true';
    return new StreamableFile(file.body, {
      type: file.mimeType,
      length: file.body.length,
      disposition: `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
    });
  }

  @RequirePermission('records.write')
  @Delete('documents/:id')
  @HttpCode(204)
  async retireDocument(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Param('id', uuid) id: string): Promise<void> {
    await this.documents.retire(actor, clientId, id);
  }

  // Consentimientos del cliente ------------------------------------------------

  @RequirePermission('clients.read')
  @Get('consents')
  consentState(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string): Promise<ClientConsentState> {
    return this.consents.clientState(actor, clientId);
  }

  @RequirePermission('consents.manage')
  @Post('consents')
  recordConsent(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Body(new ZodBody(consentDecisionSchema)) body: ConsentDecisionInput,
    @Req() req: Request,
  ): Promise<ClientConsentState> {
    return this.consents.recordDecision(actor, clientId, body, metaOf(req));
  }
}

/** Textos de consentimiento de la organización. */
@Controller('consent-documents')
export class ConsentDocumentsController {
  constructor(private readonly consents: ConsentsService) {}

  @RequirePermission('consents.manage')
  @Get()
  list(@CurrentActor() actor: Actor): Promise<ConsentDocument[]> {
    return this.consents.listDocuments(actor);
  }

  @RequirePermission('organization.manage')
  @Post()
  create(@CurrentActor() actor: Actor, @Body(new ZodBody(consentDocumentInputSchema)) body: ConsentDocumentInput): Promise<ConsentDocument> {
    return this.consents.createDocument(actor, body);
  }

  @RequirePermission('organization.manage')
  @Patch(':id')
  update(@CurrentActor() actor: Actor, @Param('id', uuid) id: string, @Body(new ZodBody(consentDocumentUpdateSchema)) body: ConsentDocumentUpdate): Promise<ConsentDocument> {
    return this.consents.updateDocument(actor, id, body);
  }

  @RequirePermission('organization.manage')
  @Post(':id/publish')
  publish(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<ConsentDocument> {
    return this.consents.publishDocument(actor, id);
  }
}

/** Consultas ligadas a citas (D157): la agenda y la ficha saben si toca iniciar o continuar. */
@Controller('consultations')
export class ConsultationLinksController {
  constructor(private readonly consultations: ConsultationsService) {}

  @RequirePermission('records.read')
  @Get('by-appointment')
  links(@CurrentActor() actor: Actor, @Query(new ZodBody(consultationLinksQuerySchema)) query: ConsultationLinksQuery): Promise<ConsultationLink[]> {
    return this.consultations.links(actor, query.appointmentIds);
  }
}
