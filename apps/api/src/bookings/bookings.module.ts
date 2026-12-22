import { Global, Module } from '@nestjs/common';
import { PromotionsService } from '../promotions/promotions.service';
import { BookingsController } from './bookings.controller';
import { BookingsService } from './bookings.service';

@Global()
@Module({
  controllers: [BookingsController],
  providers: [BookingsService, PromotionsService],
  exports: [BookingsService, PromotionsService],
})
export class BookingsModule {}
