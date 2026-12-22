import { Global, Module } from '@nestjs/common';
import { PaymentsController, SimulatorController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { PaymentSimulator } from './simulator.service';

@Global()
@Module({
  controllers: [PaymentsController, SimulatorController],
  providers: [PaymentsService, PaymentSimulator],
  exports: [PaymentsService, PaymentSimulator],
})
export class PaymentsModule {}
