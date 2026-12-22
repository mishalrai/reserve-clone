import { Module } from '@nestjs/common';
import { ContentAdminController, ContentController } from './content.controller';
import { ContentService } from './content.service';

/** Editable pages, FAQs and the newsletter list. */
@Module({
  controllers: [ContentController, ContentAdminController],
  providers: [ContentService],
})
export class ContentModule {}
