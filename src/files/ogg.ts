// Writes loops as Opus in an ogg file, with the browser's own encoder. Players leave out the start and end that the file
// says to skip, so the loop is encoded with its own end before it and its own start after it: then the encoder never hears a seam.

/** Opus counts in this, whatever goes in. */
export const OPUS_RATE = 48000
/** What the encoder adds at the start, where it doesn't say. */
const LOOKAHEAD = 312
/** Encoded before the loop, for the decoder to settle in. 80 ms, as RFC 7845 advises. */
const RUN_IN = 3840
/** 20 ms. */
const PACKET_FRAMES = 960
const PACKETS_PER_PAGE = 50
const BITS_PER_SECOND = 160_000

const FIRST = 2
const LAST = 4

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n << 24
  for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1
  return c
})

/** Not the one of zip files: ogg takes the bits the other way round. */
function crc(bytes: Uint8Array): number {
  let sum = 0
  for (const byte of bytes) sum = (sum << 8) ^ (CRC_TABLE[((sum >>> 24) ^ byte) & 0xff] as number)
  return sum >>> 0
}

function page(packets: readonly Uint8Array[], number: number, frames: number, flags: number): Uint8Array<ArrayBuffer> {
  // A packet's length is written as 255s and a rest, which is there even when it is 0.
  const lengths = packets.flatMap(({ length }) => [...Array<number>(Math.floor(length / 255)).fill(255), length % 255])
  if (lengths.length > 255) throw new Error('Too much for one ogg page')
  const head = 27 + lengths.length
  const bytes = new Uint8Array(head + packets.reduce((sum, { length }) => sum + length, 0))
  const view = new DataView(bytes.buffer)
  bytes.set(new TextEncoder().encode('OggS'))
  bytes[5] = flags
  view.setBigUint64(6, BigInt(frames), true)
  view.setUint32(14, 1, true)
  view.setUint32(18, number, true)
  bytes[26] = lengths.length
  bytes.set(lengths, 27)
  let at = head
  for (const packet of packets) {
    bytes.set(packet, at)
    at += packet.length
  }
  view.setUint32(22, crc(bytes), true)
  return bytes
}

function idHeader(channels: number, skip: number): Uint8Array {
  const bytes = new Uint8Array(19)
  const view = new DataView(bytes.buffer)
  bytes.set(new TextEncoder().encode('OpusHead'))
  bytes[8] = 1
  bytes[9] = channels
  view.setUint16(10, skip, true)
  view.setUint32(12, OPUS_RATE, true)
  return bytes
}

/** Where the loop is goes in as many game engines read it. */
function tagsHeader(loop: number): Uint8Array {
  const text = (value: string) => new TextEncoder().encode(value)
  const count = (value: number) => {
    const bytes = new Uint8Array(4)
    new DataView(bytes.buffer).setUint32(0, value, true)
    return bytes
  }
  const counted = (value: string) => [count(text(value).length), text(value)]
  const parts = [text('OpusTags'), ...counted('undersong'), count(2), ...counted('LOOPSTART=0'), ...counted(`LOOPLENGTH=${loop}`)]
  return Uint8Array.from(parts.flatMap((part) => [...part]))
}

/** An ogg file of Opus packets of 20 ms. It plays `frames` samples, after the first `skip`. The first `loop` of them are its loop. */
export function oggOpus(packets: readonly Uint8Array[], channels: number, skip: number, frames: number, loop = frames): Blob {
  const needed = Math.ceil((skip + frames) / PACKET_FRAMES)
  if (packets.length < needed) throw new Error('The encoder gave too little audio')
  const pages = [page([idHeader(channels, skip)], 0, 0, FIRST), page([tagsHeader(loop)], 1, 0, 0)]
  for (let from = 0; from < needed; from += PACKETS_PER_PAGE) {
    const to = Math.min(needed, from + PACKETS_PER_PAGE)
    const isLast = to === needed
    pages.push(page(packets.slice(from, to), pages.length, isLast ? skip + frames : to * PACKET_FRAMES, isLast ? LAST : 0))
  }
  return new Blob(pages, { type: 'audio/ogg' })
}

const config = (channels: number): AudioEncoderConfig => ({
  codec: 'opus', sampleRate: OPUS_RATE, numberOfChannels: channels, bitrate: BITS_PER_SECOND,
})

/** Whether this browser can. It also takes a page from https or localhost. */
export async function canEncodeOgg(channels = 2): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined') return false
  try {
    return (await AudioEncoder.isConfigSupported(config(channels))).supported === true
  } catch {
    return false
  }
}

/**
 * Encodes a loop, one array per channel, at OPUS_RATE. The file repeats without a seam. With fewer `loopFrames` than it
 * has, the rest is the tail of the loop, and the file says so.
 */
export async function encodeLoop(channels: readonly Float32Array[], loopFrames = channels[0]?.length ?? 0): Promise<Blob> {
  const frames = channels[0]?.length ?? 0
  if (frames === 0 || channels.length > 2 || channels.some(({ length }) => length !== frames)) {
    throw new Error('A loop needs one or two channels of the same length')
  }
  const packets: Uint8Array[] = []
  const failed: { error?: Error } = {}
  const encoder = new AudioEncoder({
    output(chunk) {
      const bytes = new Uint8Array(chunk.byteLength)
      chunk.copyTo(bytes)
      packets.push(bytes)
    },
    error(error) {
      failed.error = error
    },
  })
  try {
    encoder.configure(config(channels.length))
    const total = Math.ceil((RUN_IN + LOOKAHEAD + frames) / PACKET_FRAMES + 1) * PACKET_FRAMES
    for (let from = 0; from < total; from += OPUS_RATE) {
      const count = Math.min(OPUS_RATE, total - from)
      const data = new Float32Array(count * channels.length)
      channels.forEach((channel, c) => {
        for (let i = 0; i < count; i++) {
          const at = from + i - RUN_IN
          data[c * count + i] = (loopFrames >= frames ? channel[((at % frames) + frames) % frames] : channel[at]) ?? 0
        }
      })
      const audio = new AudioData({
        format: 'f32-planar', sampleRate: OPUS_RATE, numberOfFrames: count, numberOfChannels: channels.length,
        timestamp: Math.round((from / OPUS_RATE) * 1e6), data,
      })
      encoder.encode(audio)
      audio.close()
    }
    await encoder.flush()
  } catch (error) {
    throw failed.error ?? error
  } finally {
    if (encoder.state !== 'closed') encoder.close()
  }
  return oggOpus(packets, channels.length, RUN_IN + LOOKAHEAD, frames, Math.min(loopFrames, frames))
}
