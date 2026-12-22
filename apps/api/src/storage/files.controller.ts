import { Controller, Get, NotFoundException, Param, Req, Res } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { can } from '../rbac/permissions';
import { StorageService } from './storage.service';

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
   * served only to their owner or to staff who review verification, and "not found" is the
   * answer to everyone else so that ids cannot be probed.
   */
  @Get(':id')
  @Public()
  async get(@Param('id') id: string, @Req() req: Request, @Res() res: Response): Promise<void> {
    const { file, data } = await this.storage.read(id);
    if (file.visibility === 'PRIVATE' && !(await this.mayRead(req, file.ownerUserId))) throw new NotFoundException('File not found');
    res
      .setHeader('Content-Type', file.mime)
      .setHeader('X-Content-Type-Options', 'nosniff')
      .setHeader('Content-Security-Policy', "default-src 'none'; sandbox")
      // PDFs are downloaded, never rendered on our origin.
      .setHeader('Content-Disposition', file.mime === 'application/pdf' ? `attachment; filename="${file.id}.pdf"` : 'inline')
      .setHeader('Cache-Control', file.visibility === 'PUBLIC' ? 'public, max-age=86400, immutable' : 'private, no-store')
      .send(data);
  }

  private async mayRead(req: Request, ownerUserId: string | null): Promise<boolean> {
    const header = req.headers.authorization;
    if (typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
    try {
      const claims = await this.jwt.verifyAsync<{ sub: string; sid: string }>(header.slice(7));
      const session = await this.prisma.session.findUnique({ where: { id: claims.sid }, include: { user: true } });
      if (!session || session.userId !== claims.sub || session.revokedAt || session.expiresAt <= new Date() || session.user.status !== 'ACTIVE') return false;
      if (session.userId === ownerUserId) return true;
      return session.mfaVerified && can(session.user.role, 'verification.review');
    } catch {
      return false;
    }
  }
}
