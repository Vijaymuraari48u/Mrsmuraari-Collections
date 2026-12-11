import { Global, Module } from '@nestjs/common';
import { AdminCatalogController, PublicCatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { CategoryMapperService } from './category-mapper.service';
import { ImageFetcherService } from './image-fetcher.service';
import { ImportService } from './import.service';
import { InventoryService } from './inventory.service';
import { LegacyBackupService } from './legacy-backup.service';

@Global()
@Module({
  controllers: [PublicCatalogController, AdminCatalogController],
  providers: [CatalogService, InventoryService, CategoryMapperService, ImageFetcherService, ImportService, LegacyBackupService],
  exports: [CatalogService, InventoryService, CategoryMapperService, ImageFetcherService, ImportService, LegacyBackupService],
})
export class CatalogModule {}
