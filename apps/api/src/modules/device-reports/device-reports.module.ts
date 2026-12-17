import { Module } from '@nestjs/common';
import { MeasurementsModule } from '../measurements/measurements.module';
import { DeviceReportsController } from './device-reports.controller';
import { DeviceReportsService } from './device-reports.service';

@Module({
  imports: [MeasurementsModule],
  controllers: [DeviceReportsController],
  providers: [DeviceReportsService],
  exports: [DeviceReportsService],
})
export class DeviceReportsModule {}
