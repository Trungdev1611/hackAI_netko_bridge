import { Module } from '@nestjs/common';
import { TeamsChannelModule } from '../teams-channel/teams-channel.module';
import { BridgeProjectController } from './bridge-project.controller';
import { BridgeProjectService } from './bridge-project.service';

@Module({
  imports: [TeamsChannelModule],
  controllers: [BridgeProjectController],
  providers: [BridgeProjectService],
  exports: [BridgeProjectService],
})
export class BridgeProjectModule {}
