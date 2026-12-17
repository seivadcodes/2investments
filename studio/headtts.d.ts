declare module '@met4citizen/headtts' {
  export interface HeadTTSOptions {
    endpoints?: string[]
    languages?: string[]
    voices?: string[]
    audioCtx?: AudioContext
    workerModule?: string
    dictionaryURL?: string
    defaultVoice?: string
    defaultLanguage?: string
    defaultSpeed?: number
    defaultAudioEncoding?: 'wav' | 'pcm'
    trace?: number
  }

  export interface HeadTTSSetupOptions {
    voice?: string
    language?: string
    speed?: number
    audioEncoding?: 'wav' | 'pcm'
  }

  export interface HeadTTSAudioData {
    audio: AudioBuffer | ArrayBuffer
    audioEncoding?: 'wav' | 'pcm'
    words?: string[]
    wtimes?: number[]
    wdurations?: number[]
    visemes?: string[]
    vtimes?: number[]
    vdurations?: number[]
  }

  export interface HeadTTSMessage {
    type: 'audio' | 'error' | 'custom' | string
    data: HeadTTSAudioData | Record<string, unknown>
    userData?: unknown
  }

  export class HeadTTS {
    constructor(options?: HeadTTSOptions)
    connect(
      options?: Record<string, unknown>,
      onprogress?: (ev: ProgressEvent) => void
    ): Promise<void>
    setup(options: HeadTTSSetupOptions): void
    synthesize(
      data: { input: string | unknown[] },
      onmessage?: ((msg: HeadTTSMessage) => void) | null,
      onerror?: ((err: unknown) => void) | null
    ): Promise<HeadTTSMessage[]>
    clear(): void
  }
}