import { Global, Module } from '@nestjs/common';
import { GraphAuthController } from './graph-auth.controller';
import { GraphService } from './graph.service';

@Global()
@Module({
  controllers: [GraphAuthController],
  providers: [GraphService],
  exports: [GraphService],
})
export class GraphModule {}
