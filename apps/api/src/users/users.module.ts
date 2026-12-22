import { Global, Module } from '@nestjs/common';
import { FilesController } from '../storage/files.controller';
import { StorageService } from '../storage/storage.service';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Global()
@Module({
  controllers: [UsersController, FilesController],
  providers: [UsersService, StorageService],
  exports: [UsersService, StorageService],
})
export class UsersModule {}
