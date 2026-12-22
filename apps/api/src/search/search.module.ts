import { Global, Module } from '@nestjs/common';
import { CatalogController } from '../catalog/catalog.controller';
import { CatalogService } from '../catalog/catalog.service';
import { QuoteService } from './quote.service';
import { SearchController } from './search.controller';
import { SearchService } from './search.service';

@Global()
@Module({
  controllers: [CatalogController, SearchController],
  providers: [CatalogService, QuoteService, SearchService],
  exports: [CatalogService, QuoteService, SearchService],
})
export class SearchModule {}
