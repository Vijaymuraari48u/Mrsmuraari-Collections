import { Global, MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { StoresController } from './stores.controller';
import { StoreResolverMiddleware, StoresService } from './stores.service';

@Global()
@Module({ controllers: [StoresController], providers: [StoresService], exports: [StoresService] })
export class StoresModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void { consumer.apply(StoreResolverMiddleware).forRoutes('{*splat}'); }
}
