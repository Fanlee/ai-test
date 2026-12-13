import { Module, OnApplicationBootstrap } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AiModule } from './ai/ai.module.js';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MailerModule } from '@nestjs-modules/mailer';
import { ServeStaticModule } from '@nestjs/serve-static';
import { join } from 'node:path';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from './users/entities/user.entity.js';
import { UsersModule } from './users/users.module.js';
import { CronExpression, ScheduleModule, SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import { JobModule } from './job/job.module.js';
import { Job } from './job/entities/job.entity.js';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    TypeOrmModule.forRoot({
      type: 'mysql',
      host: 'localhost',
      port: 3306,
      username: 'root',
      password: '123456yy',
      database: 'hello',
      synchronize: true,
      logging: true,
      entities: [User, Job],
      // MySQL 8 默认使用 caching_sha2_password 认证，本地明文连接需允许获取 RSA 公钥
      extra: {
        allowPublicKeyRetrieval: true,
      },
    }),
    ServeStaticModule.forRoot({
      rootPath: join(import.meta.dirname, '..', 'public')
    }),
    AiModule,
    UsersModule,
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),
    MailerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        transport: {
          host: configService.get<string>('MAIL_HOST'),
          port: Number(configService.get<string>('MAIL_PORT')),
          secure: configService.get<string>('MAIL_SECURE') === 'true',
          auth: {
            user: configService.get<string>('MAIL_USER'),
            pass: configService.get<string>('MAIL_PASS'),
          },
          defaults: {
            from: configService.get<string>('MAIL_FROM'),
          }
        }
      }),
    }),
    JobModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {
  // constructor(private readonly schedulerRegistry: SchedulerRegistry) {}

  // async onApplicationBootstrap() {
  //   const job = new CronJob(CronExpression.EVERY_SECOND, () => {
  //     console.log('The job has started');
  //   });

  //   this.schedulerRegistry.addCronJob('job1', job);
  //   job.start();

  //   setTimeout(() => {
  //     this.schedulerRegistry.deleteCronJob('job1');
  //   }, 5000)

  //   const intervalRef = setInterval(() => {
  //     console.log('The interval job has started');
  //   }, 1000);

  //   this.schedulerRegistry.addInterval('interval1', intervalRef);

  //   setTimeout(() => {
  //     this.schedulerRegistry.deleteInterval('interval1');
  //   }, 5000)

  //   const timeoutRef = setTimeout(() => {
  //     console.log('run timeout job');
  //   }, 3000);

  //   this.schedulerRegistry.addTimeout('timeout1', timeoutRef);

  //   setTimeout(() => {
  //     this.schedulerRegistry.deleteTimeout('timeout1');
  //   }, 5000)
  // }
}
