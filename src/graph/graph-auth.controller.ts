import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { GraphService } from './graph.service';

@Controller('graph')
export class GraphAuthController {
  constructor(private readonly graph: GraphService) {}

  @Get('auth-status')
  @HttpCode(200)
  authStatus() {
    this.graph.ensureDeviceCodeLoginStarted();
    return this.graph.getAuthStatus();
  }

  @Get('login')
  async login(@Res() res: Response) {
    const url = await this.graph.buildAuthCodeUrl();
    return res.redirect(url);
  }

  @Get('callback')
  async callback(
    @Query('code') code: string | undefined,
    @Query('error') err: string | undefined,
    @Query('error_description') errDesc: string | undefined,
    @Res() res: Response,
  ) {
    const front = this.graph.getFrontendUrl();
    if (err) {
      const msg = encodeURIComponent(errDesc ?? err);
      return res.redirect(`${front}/?msLogin=error&message=${msg}`);
    }
    if (!code?.trim()) {
      throw new BadRequestException('Thiếu query code');
    }
    try {
      await this.graph.handleAuthCode(code.trim());
      return res.redirect(`${front}/?msLogin=ok`);
    } catch (e: unknown) {
      const msg = encodeURIComponent(
        e instanceof Error ? e.message : String(e),
      );
      return res.redirect(`${front}/?msLogin=error&message=${msg}`);
    }
  }
}
