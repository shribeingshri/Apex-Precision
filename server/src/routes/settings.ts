import { Router, Request, Response } from 'express';
import { prisma } from '../utils/db';
import { authenticateToken, requirePermission } from '../middleware/auth';
import { z } from 'zod';
import { logActivity } from '../utils/audit';

export const settingsRouter = Router();

const SettingEntryValueSchema = z.union([z.string().max(1000), z.number(), z.boolean()]);

settingsRouter.get('/', authenticateToken, requirePermission('VIEW_SETTINGS'), async (_req: Request, res: Response): Promise<void> => {
  try {
    const settings = await prisma.systemSetting.findMany({
      orderBy: { key: 'asc' },
    });
    const configMap: Record<string, any> = {};
    for (const s of settings) {
      configMap[s.key] = s.value === 'true' ? true : s.value === 'false' ? false : !isNaN(Number(s.value)) && s.value.trim() !== '' ? Number(s.value) : s.value;
    }
    res.json(configMap);
  } catch (err: any) {
    res.status(500).json({ error: 'SETTINGS_ERROR', message: err.message });
  }
});

settingsRouter.post('/', authenticateToken, requirePermission('MANAGE_SETTINGS'), async (req: Request, res: Response): Promise<void> => {
  try {
    const bodySchema = z.record(z.string().min(1).max(100), SettingEntryValueSchema);
    const parsed = bodySchema.parse(req.body || {});
    const entries = Object.entries(parsed);
    for (const [key, value] of entries) {
      if (value === undefined || value === null) continue;
      await prisma.systemSetting.upsert({
        where: { key },
        update: { value: String(value) },
        create: { key, value: String(value) },
      });
    }

    await logActivity({
      userId: req.user!.id,
      userName: req.user!.fullName,
      action: 'UPDATE_SETTINGS',
      entity: 'SystemSetting',
      entityId: 'GLOBAL',
      details: `Updated ${entries.length} system configuration settings`,
      ipAddress: req.ip,
    });

    res.json({ success: true, updated: entries.length });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'VALIDATION_ERROR', details: err.errors });
      return;
    }
    res.status(500).json({ error: 'SETTING_UPDATE_ERROR', message: err.message });
  }
});

settingsRouter.put('/:key', authenticateToken, requirePermission('MANAGE_SETTINGS'), async (req: Request, res: Response): Promise<void> => {
  try {
    const { value, description } = req.body;
    const rawKey = req.params.key;
    const key = Array.isArray(rawKey) ? rawKey[0] : rawKey;

    const setting = await prisma.systemSetting.upsert({
      where: { key },
      update: { value, description },
      create: { key, value, description },
    });

    await logActivity({
      userId: req.user!.id,
      userName: req.user!.fullName,
      action: 'UPDATE_SETTING',
      entity: 'SystemSetting',
      entityId: key,
      details: `Updated system setting ${key} to ${value}`,
      ipAddress: req.ip,
    });

    res.json(setting);
  } catch (err: any) {
    res.status(500).json({ error: 'SETTING_UPDATE_ERROR', message: err.message });
  }
});
