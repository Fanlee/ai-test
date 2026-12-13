import { forwardRef, Module } from '@nestjs/common';
import { JobService } from './job.service.js';
import { ToolModule } from '../tool/tool.module.js';
import { JobAgentService } from '../ai/job-agent.service.js';

@Module({
  imports: [forwardRef(() => ToolModule)],
  providers: [JobService, JobAgentService],
  exports: [JobService],
})
export class JobModule { }
