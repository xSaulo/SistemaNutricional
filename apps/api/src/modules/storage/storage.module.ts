import { Global, Module } from '@nestjs/common';
import { FilesService } from './files.service';
import { StorageService } from './storage.service';

@Global()
@Module({ providers: [StorageService, FilesService], exports: [StorageService, FilesService] })
export class StorageModule {}
