import { Controller, Get, Header, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { Admin } from '../../common/auth/auth.guard';
import { SeoService } from './seo.service';

/** XML endpoints are mounted outside /api (see main.ts exclude list) so the legacy URLs keep working. */
@Controller()
export class SeoFeedsController {
  constructor(private readonly seo: SeoService) {}

  @Get('sitemap.xml') @Header('Content-Type', 'application/xml; charset=UTF-8') @Header('Cache-Control', 'public, max-age=3600')
  sitemap() { return this.seo.sitemap(); }

  @Get('google-feed.xml') @Header('Content-Type', 'application/xml; charset=UTF-8') @Header('Cache-Control', 'public, max-age=3600')
  google() { return this.seo.googleFeed(); }

  @Get('pinterest-rss.xml') @Header('Content-Type', 'application/rss+xml; charset=UTF-8') @Header('Cache-Control', 'public, max-age=3600')
  pinterest() { return this.seo.pinterestRss(); }
}

@Controller('seo')
export class SeoApiController {
  constructor(private readonly seo: SeoService) {}

  @Get('redirect')
  redirect(@Query('path') path: string) { return this.seo.resolveRedirect(String(path ?? '')).then((r) => r ?? { to: null }); }

  @Post('admin/products/:id/score') @Admin('seo.read')
  score(@Param('id', ParseIntPipe) id: number) { return this.seo.scoreProduct(id); }

  @Post('admin/products/:id/autofill') @Admin('seo.write')
  autofill(@Param('id', ParseIntPipe) id: number) { return this.seo.autofill(id); }
}
