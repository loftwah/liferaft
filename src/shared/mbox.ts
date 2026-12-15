import { Transform } from 'node:stream'

export function isMboxSeparatorLine(line: Buffer): boolean {
  return (
    line.length >= 5 &&
    line[0] === 0x46 &&
    line.subarray(0, 5).toString('utf8') === 'From '
  )
}

export function unescapeMboxRdLine(line: Buffer): Buffer {
  let index = 0
  while (index < line.length && line[index] === 0x3e) {
    index += 1
  }

  if (
    index > 0 &&
    line.subarray(index, index + 5).toString('utf8') === 'From '
  ) {
    return line.subarray(1)
  }

  return line
}

export class MboxLineBuffer {
  private parts: Buffer[] = []
  private size = 0

  get length(): number {
    return this.size
  }

  append(part: Buffer): void {
    if (!part.length) return
    this.parts.push(part)
    this.size += part.length
  }

  take(last: Buffer = Buffer.alloc(0)): Buffer {
    if (!this.size) return last
    this.append(last)
    const line = Buffer.concat(this.parts, this.size)
    this.parts = []
    this.size = 0
    return line
  }
}

export class MboxRdUnescapeTransform extends Transform {
  private readonly buffered = new MboxLineBuffer()

  override _transform(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void
  ): void {
    let lineStart = 0

    for (
      let index = chunk.indexOf(0x0a);
      index !== -1;
      index = chunk.indexOf(0x0a, lineStart)
    ) {
      const line = this.buffered.take(chunk.subarray(lineStart, index + 1))
      this.push(unescapeMboxRdLine(line))
      lineStart = index + 1
    }

    this.buffered.append(chunk.subarray(lineStart))
    callback()
  }

  override _flush(callback: (error?: Error | null) => void): void {
    if (this.buffered.length > 0) {
      this.push(unescapeMboxRdLine(this.buffered.take()))
    }

    callback()
  }
}
