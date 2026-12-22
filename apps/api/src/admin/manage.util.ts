import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { IsIn, IsOptional, Matches } from 'class-validator';
import type { Response } from 'express';
import type { AuthUser } from '../common/decorators';
import { DAY, fromKtm } from '../common/time';
import { can, Permission } from '../rbac/permissions';

export const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
export const trimLower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
export const trimUpper = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);
/** Query strings arrive as text; only the two literal spellings become booleans. */
export const toBool = ({ value }: { value: unknown }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : value);

/** Rs. 10 crore: far above any real fare, low enough to catch typos. */
export const MAX_PAISA = 100_000_000_00;

export const slugify = (s: string): string =>
  s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'item';

/** For routes where only some fields need a further permission (a price inside a structural record). */
export function requirePermission(user: AuthUser, permission: Permission): void {
  if (!can(user.role, permission)) throw new ForbiddenException();
}

// ───────────── CSV ─────────────

export type CsvValue = string | number | boolean | Date | null | undefined;

/**
 * One CSV cell. Text that a spreadsheet would run as a formula (leading = + - @, tab or
 * carriage return) is prefixed with a single quote, then the cell is quoted when it needs it.
 * Numbers produced by the server are written as they are so they stay numeric.
 */
export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  let s = value instanceof Date ? value.toISOString() : value;
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const toCsv = (header: string[], rows: CsvValue[][]): string =>
  [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

/** Sends a CSV download. The file name is built by the server from a fixed stem, never from request text. */
export function sendCsv(res: Response, stem: string, header: string[], rows: CsvValue[][]): string {
  const name = stem.replace(/[^a-z0-9_-]/gi, '');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}.csv"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return toCsv(header, rows);
}

export class FormatQuery {
  @IsOptional() @IsIn(['json', 'csv']) format?: 'json' | 'csv';
}

// ───────────── date ranges ─────────────

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A range of Kathmandu calendar days, both ends included. */
export class DayRangeQuery extends FormatQuery {
  @Matches(DAY_RE, { message: 'from must be a date, YYYY-MM-DD' }) from: string;
  @Matches(DAY_RE, { message: 'to must be a date, YYYY-MM-DD' }) to: string;
}

export interface Period {
  from: string;
  to: string;
  /** First instant of the first day, UTC. */
  start: Date;
  /** First instant after the last day, UTC. */
  end: Date;
}

export const MAX_REPORT_DAYS = 366;

function parseDay(text: string): [number, number, number] {
  const [y, m, d] = text.split('-').map(Number);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) throw new BadRequestException(`${text} is not a real date`);
  return [y, m, d];
}

export function toPeriod(q: { from: string; to: string }): Period {
  const [fy, fm, fd] = parseDay(q.from);
  const [ty, tm, td] = parseDay(q.to);
  const start = fromKtm(fy, fm, fd);
  const end = fromKtm(ty, tm, td + 1);
  if (end <= start) throw new BadRequestException('The range must end on or after the day it starts');
  if ((end.getTime() - start.getTime()) / DAY > MAX_REPORT_DAYS) throw new BadRequestException(`The range can cover at most ${MAX_REPORT_DAYS} days`);
  return { from: q.from, to: q.to, start, end };
}

/**
 * A UTC instant as text for a `timestamp` (no zone) parameter: use as `${sqlTs(d)}::timestamp`.
 * Passing it as text keeps the comparison independent of the database session's time zone.
 */
export const sqlTs = (d: Date): string => d.toISOString().replace('T', ' ').replace('Z', '');

/** A plain copy of a validated DTO without the keys the caller did not send. */
export const defined = <T extends object>(dto: T): T => Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)) as T;
