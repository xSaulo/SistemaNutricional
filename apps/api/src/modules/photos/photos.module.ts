import { Module } from '@nestjs/common';
import { RecordsModule } from '../records/records.module';
import { ClientPhotosController, PortalPhotosController } from './photos.controller';
import { PhotosService } from './photos.service';

/** Fotos de progreso (con consentimiento del cliente). */
@Module({
  imports: [RecordsModule],
  controllers: [ClientPhotosController, PortalPhotosController],
  providers: [PhotosService],
  exports: [PhotosService],
})
export class PhotosModule {}
