import { Module } from '@nestjs/common';
import { GraphModule } from '../graph/graph.module';
import { ExcelTeamsService } from './excel-teams.service';
import { ExcelTeamsController } from './excel-teams.controller';

@Module({
  imports: [GraphModule],
  controllers: [ExcelTeamsController],
  providers: [ExcelTeamsService],
  exports: [ExcelTeamsService],
})
export class ExcelTeamsModule {}
