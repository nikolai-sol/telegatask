import express from 'express';
import crypto from 'crypto';
import { runAgent } from '../services/ai.service';

const router = express.Router();

// ============================================================
// Middleware: верификация Telegram initData
// ============================================================

function verifyTelegramAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const initData = req.headers['x-telegram-init-data'] as string | undefined;

  if (!initData || process.env.NODE_ENV === 'development') {
    next();
    return;
  }

  const urlParams = new URLSearchParams(initData);
  const hash = urlParams.get('hash');
  if (!hash) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  urlParams.delete('hash');

  const dataCheckString = Array.from(urlParams.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');

  const secretKey = crypto
    .createHmac('sha256', 'WebAppData')
    .update(process.env.TELEGRAM_BOT_TOKEN!)
    .digest();

  const calculatedHash = crypto
    .createHmac('sha256', secretKey)
    .update(dataCheckString)
    .digest('hex');

  if (calculatedHash !== hash) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  next();
}

router.use(verifyTelegramAuth);

// ============================================================
// AI Agent
// ============================================================

// POST /agency/ai/message — отправка сообщения AI агенту
// POST /agency/ai/analyze — алиас (совместимость с CLAUDE_CODE_SPEC v1.0)
// Тело: { mode, companyId, message, companyContext? }
//       или { mode, context, prompt } (формат v1.0)
async function handleAIRequest(req: express.Request, res: express.Response): Promise<void> {
  try {
    const body = req.body as Record<string, unknown>;

    // Поддержка обоих форматов:
    // v2.0: { mode, companyId, message }
    // v1.0: { mode, context: { companyId, ... }, prompt }
    const mode = (body.mode as string) as 'tender' | 'campaign' | 'ops';
    const companyId = (body.companyId as string)
      || ((body.context as Record<string, unknown>)?.companyId as string)
      || 'ops';
    const message = (body.message as string) || (body.prompt as string) || '';
    const companyContext = (body.companyContext as Record<string, unknown>)
      || (body.context as Record<string, unknown>);

    if (!mode || !message) {
      res.status(400).json({ error: 'mode and message (or prompt) are required' });
      return;
    }

    const response = await runAgent({
      mode,
      companyId,
      userMessage: message,
      companyContext: companyContext as any,
    });

    res.json({ response });
  } catch (err) {
    console.error('[agency/ai]', err);
    res.status(500).json({ error: 'Internal error' });
  }
}

router.post('/ai/message', handleAIRequest);
router.post('/ai/analyze', handleAIRequest);

export default router;
