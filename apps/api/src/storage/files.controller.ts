import { Controller, Get, NotFoundException, Param, Req, Res } from '@nestjs/common';
import type { StoredFile } from '@prisma/client';
import { JwtService } from '@nestjs/jwt';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { can, Permission } from '../rbac/permissions';
import { StorageService } from './storage.service';

/**
 * Private files that are not personal documents: nobody "owns" them, and the permission that
 * lets staff read them is the one for the records they belong to.
 */
const STAFF_ONLY_PURPOSES: Record<string, Permission> = { vehicledoc: 'vehicles.view' };

@ApiTags('files')
@Controller('files')
export class FilesController {
  constructor(
    private readonly storage: StorageService,
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  /**
   * Public files (vehicle photos, logos) are open. Private files (identity documents) are
   * served only to their owner or to staff who review verification; vehicle paperwork only to
   * staff who may see vehicles. "Not found" is the answer to everyone else so that ids cannot
   * be probed.
   */
  @Get(':id')
  @Public()
  async get(@Param('id') id: string, @Req() req: Request, @Res() res: Response): Promise<void> {
    const { file, data } = await this.storage.read(id);
    if (file.visibility === 'PRIVATE' && !(await this.mayRead(req, file))) throw new NotFoundException('File not found');
    res
      .setHeader('Content-Type', file.mime)
      .setHeader('X-Content-Type-Options', 'nosniff')
      .setHeader('Content-Security-Policy', "default-src 'none'; sandbox")
      // PDFs are downloaded, never rendered on our origin.
      .setHeader('Content-Disposition', file.mime === 'application/pdf' ? `attachment; filename="${file.id}.pdf"` : 'inline')
      .setHeader('Cache-Control', file.visibility === 'PUBLIC' ? 'public, max-age=86400, immutable' : 'private, no-store')
      .send(data);
  }

  private async mayRead(req: Request, file: Pick<StoredFile, 'ownerUserId' | 'purpose'>): Promise<boolean> {
    const header = req.headers.authorization;
    if (typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
    try {
      const claims = await this.jwt.verifyAsync<{ sub: string; sid: string }>(header.slice(7));
      const session = await this.prisma.session.findUnique({ where: { id: claims.sid }, include: { user: true } });
      if (!session || session.userId !== claims.sub || session.revokedAt || session.expiresAt <= new Date() || session.user.status !== 'ACTIVE') return false;
      const staffOnly = STAFF_ONLY_PURPOSES[file.purpose];
      // Having uploaded such a file gives no lasting right to it: only the current role counts.
      if (staffOnly) return session.mfaVerified && can(session.user.role, staffOnly);
      if (session.userId === file.ownerUserId) return true;
      return session.mfaVerified && can(session.user.role, 'verification.review');
    } catch {
      return false;
    }
  }
}
