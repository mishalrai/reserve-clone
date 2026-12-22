import { Module } from '@nestjs/common';
import { FleetController } from './fleet.controller';
import { FleetService } from './fleet.service';
import { OperationsController } from './operations.controller';
import { OperationsService } from './operations.service';

@Module({
  controllers: [FleetController, OperationsController],
  providers: [FleetService, OperationsService],
  exports: [FleetService, OperationsService],
})
export class AdminModule {}
