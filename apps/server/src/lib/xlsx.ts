import ExcelJS from 'exceljs';
import type { FastifyReply } from 'fastify';
import { config } from '../config.ts';
import { localParts } from '../util.ts';

export type Cell = string | number | null;
export interface Sheet { name: string; head: string[]; rows: Cell[][] }
/** Characters XML forbids would make the whole file unreadable; a leading = + - @ is quoted so it can never act as a formula (phone numbers stay as they are). */
const cell = (c: Cell) => { if (typeof c !== 'string') return c; const s = ((c as any).toWellFormed() as string).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, ''); return /^[=+\-@]/.test(s) && !/^\+?[\d\s-]+$/.test(s) ? `'${s}` : s; };
export async function xlsx(reply: FastifyReply, name: string, sheets: Sheet[]) {
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) { const ws = wb.addWorksheet(s.name, { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] }); ws.addRow(s.head).font = { bold: true }; s.rows.forEach((r) => ws.addRow(r.map(cell))); ws.columns.forEach((c) => { c.width = 20; }); }
  return reply.header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').header('content-disposition', `attachment; filename="${name}.xlsx"`).send(Buffer.from(await wb.xlsx.writeBuffer()));
}
const two = (n: number) => String(n).padStart(2, '0');
/** Local time of the platform, the same clock the screens show. */
export const when = (t: number | null) => { if (!t) return ''; const p = localParts(t, config.timezone); return `${p.date} ${two(Math.floor(p.minutes / 60))}:${two(p.minutes % 60)}:${two(Math.floor(t / 1000) % 60)}`; };
export const STATUS_AR: Record<string, string> = { pending_admin: 'بانتظار الموافقة', new: 'جديد', accepted: 'مقبول', preparing: 'قيد التجهيز', ready: 'جاهز', out_for_delivery: 'في الطريق', completed: 'مكتمل', rejected: 'مرفوض', cancelled: 'ملغي' };
