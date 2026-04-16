import { Module } from '@nestjs/common';
import { GraphModule } from '../graph/graph.module';
import { TeamsChannelService } from './teams-channel.service';
import { TeamsChannelController } from './teams-channel.controller';

@Module({
  imports: [GraphModule],
  controllers: [TeamsChannelController],
  providers: [TeamsChannelService],
  exports: [TeamsChannelService],
})
export class TeamsChannelModule {}
