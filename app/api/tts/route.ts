import { NextResponse } from 'next/server'
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

interface TtsRequestBody {
  text?: string
  voice?: string
  rate?: number
  pitchHz?: number
}

export interface WordTiming {
  text: string
  start: number
  end: number
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function parseMetadataChunks(rawText: string): WordTiming[] {
  const words: WordTiming[] = []
  const trimmed = rawText.trim()
  if (!trimmed) return words

  const candidates: string[] = []
  let depth = 0
  let startIdx = -1

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]
    if (ch === '{') {
      if (depth === 0) startIdx = i
      depth += 1
    } else if (ch === '}') {
      depth -= 1
      if (depth === 0 && startIdx !== -1) {
        candidates.push(trimmed.slice(startIdx, i + 1))
        startIdx = -1
      }
    }
  }

  for (const jsonStr of candidates) {
    try {
      const parsed = JSON.parse(jsonStr) as {
        Metadata?: Array<{
          Type?: string
          Data?: {
            Offset?: number
            Duration?: number
            text?: { Text?: string }
          }
        }>
      }

      const items = parsed.Metadata ?? []
      for (const item of items) {
        if (item.Type !== 'WordBoundary' || !item.Data) continue
        const offsetTicks = item.Data.Offset ?? 0
        const durTicks = item.Data.Duration ?? 0
        const wordText = item.Data.text?.Text ?? ''
        if (!wordText) continue

        words.push({
          text: wordText,
          start: offsetTicks / 1e7,
          end: (offsetTicks + durTicks) / 1e7,
        })
      }
    } catch {
      // Ignore partial frames
    }
  }

  return words
}

async function synthesizeOnce(
  text: string,
  voice: string,
  rate: number,
  pitchHz: number
): Promise<{ audioBuffer: Buffer; words: WordTiming[] }> {
  const tts = new MsEdgeTTS()
  let timeoutId: ReturnType<typeof setTimeout> | null = null
  let metaGraceId: ReturnType<typeof setTimeout> | null = null

  try {
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3, {
      wordBoundaryEnabled: true,
    })

    const prosody: { rate?: number; pitch?: string } = {}
    if (Number.isFinite(rate) && rate !== 1.0) {
      prosody.rate = Math.max(0.5, Math.min(2.0, rate))
    }
    if (Number.isFinite(pitchHz) && pitchHz !== 0) {
      const clampedHz = Math.max(-50, Math.min(50, Math.round(pitchHz)))
      prosody.pitch = `${clampedHz >= 0 ? '+' : ''}${clampedHz}Hz`
    }

    const { audioStream, metadataStream } = tts.toStream(escapeXml(text), prosody)

    const audioChunks: Buffer[] = []
    const metaChunks: Buffer[] = []

    const audioDone = new Promise<void>((resolve, reject) => {
      audioStream.on('data', (chunk: Buffer) => {
        audioChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      })
      audioStream.on('end', () => resolve())
      audioStream.on('close', () => resolve())
      audioStream.on('error', (err: Error) => reject(err))
    })

    let metaResolved = false
    let resolveMeta!: () => void
    const metaDone = new Promise<void>((resolve) => {
      resolveMeta = () => {
        if (!metaResolved) {
          metaResolved = true
          resolve()
        }
      }
      if (!metadataStream) {
        resolveMeta()
        return
      }
      metadataStream.on('data', (chunk: Buffer) => {
        metaChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      })
      metadataStream.on('end', resolveMeta)
      metadataStream.on('close', resolveMeta)
      metadataStream.on('error', resolveMeta)
    })

    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => reject(new Error('Edge TTS timed out')), 8000)
    })

    await Promise.race([
      audioDone.then(() => {
        metaGraceId = setTimeout(resolveMeta, 120)
        return metaDone
      }),
      timeoutPromise,
    ])

    const audioBuffer = Buffer.concat(audioChunks)
    if (audioBuffer.length === 0) {
      throw new Error('Edge TTS returned empty audio')
    }

    const words = parseMetadataChunks(Buffer.concat(metaChunks).toString('utf8'))
    return { audioBuffer, words }
  } finally {
    if (timeoutId) clearTimeout(timeoutId)
    if (metaGraceId) clearTimeout(metaGraceId)
    tts.close()
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as TtsRequestBody
    const text = (body.text ?? '').trim()
    const voice = (body.voice ?? 'en-US-BrianMultilingualNeural').trim()
    const rate = typeof body.rate === 'number' ? body.rate : 1.0
    const pitchHz = typeof body.pitchHz === 'number' ? body.pitchHz : 0

    if (!text) {
      return NextResponse.json({ error: 'Text is required' }, { status: 400 })
    }

    let lastErr: unknown = null
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const { audioBuffer, words } = await synthesizeOnce(text, voice, rate, pitchHz)
        return NextResponse.json({
          audioBase64: audioBuffer.toString('base64'),
          mimeType: 'audio/mpeg',
          words,
        })
      } catch (err) {
        lastErr = err
        await new Promise((r) => setTimeout(r, 250))
      }
    }

    const message = lastErr instanceof Error ? lastErr.message : 'TTS synthesis failed'
    return NextResponse.json({ error: message }, { status: 500 })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid request'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}