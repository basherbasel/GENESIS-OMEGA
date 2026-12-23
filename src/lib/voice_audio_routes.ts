/**
 * Cached voice audio surface — GET /api/voice/audio/:filename.
 *
 * Serves Piper's SHA-256-addressed WAV cache with immutable caching headers.
 * The filename is resolved through `resolveVoiceCacheFile`, which refuses
 * anything that escapes the cache directory, so this route can never be used
 * for arbitrary file reads; an unknown or unsafe name is a plain 404.
 */

import fs from 'node:fs';

import type { Express, Request, Response } from 'express';

import { resolveVoiceCacheFile } from './piper_tts';

export interface VoiceAudioRouteDeps {
  getCacheDir: () => string;
}

export function registerVoiceAudioRoutes(app: Express, deps: VoiceAudioRouteDeps): void {
  app.get('/api/voice/audio/:filename', (req: Request, res: Response) => {
    const wavFile = resolveVoiceCacheFile(deps.getCacheDir(), req.params.filename);
    if (!wavFile) {
      res.status(404).json({ error: 'audio_not_found' });
      return;
    }
    let stat: fs.Stats;
    try {
      stat = fs.statSync(wavFile);
    } catch {
      res.status(404).json({ error: 'audio_not_found' });
      return;
    }
    if (!stat.isFile()) {
      res.status(404).json({ error: 'audio_not_found' });
      return;
    }
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    fs.createReadStream(wavFile).pipe(res);
  });
}
