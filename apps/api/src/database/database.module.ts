import { Global, Module } from '@nestjs/common';
import { DatabaseService } from './database.service';
import { PartitionsService } from './partitions.service';

@Global()
@Module({
  providers: [DatabaseService, PartitionsService],
  exports: [DatabaseService],
})
export class DatabaseModule {}
