import { createParamDecorator, ExecutionContext } from '@nestjs/common';

/**
 * Resolves the current store id. The Next.js frontend forwards the visitor's
 * hostname in `x-store-host`; StoreResolverMiddleware maps it to a store id.
 */
export const StoreContext = createParamDecorator((_d: unknown, ctx: ExecutionContext): number | null =>
  ctx.switchToHttp().getRequest<{ storeId?: number | null }>().storeId ?? null);
