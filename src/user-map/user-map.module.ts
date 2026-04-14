import { Module } from '@nestjs/common';
import { UserMapController } from './user-map.controller';
import { UserMapService } from './user-map.service';

@Module({
  controllers: [UserMapController],
  providers: [UserMapService],
  exports: [UserMapService],
})
export class UserMapModule {}
