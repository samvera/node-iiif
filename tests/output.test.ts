/// <reference types="jest" />
'use strict';

import { describe, it, beforeEach, afterEach, expect, jest } from '@jest/globals';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PassThrough, Writable } from 'stream';
import Sharp from 'sharp';
import { IIIFError } from '../src/error';
import { Processor } from '../src/processor';

const fixture = './tests/fixtures/samvera_256.tif';
const streamResolver = async () => fs.createReadStream(fixture);
const v3base = 'https://example.org/iiif/3/ab/cd/ef/gh/i';
const v2base = 'https://example.org/iiif/2/ab/cd/ef/gh/i';
const pathPrefix = '/iiif/{{version}}/ab/cd/ef/gh/';

const processor = (url: string, opts = {}) =>
  new Processor(url, streamResolver, { pathPrefix, ...opts });

const collect = (stream: PassThrough) => {
  const chunks: Buffer[] = [];
  stream.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
  return () => Buffer.concat(chunks);
};

let tmpDir: string;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iiif-output-'));
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('execute() without an output option', () => {
  it('returns the body as a buffer', async () => {
    const result = await processor(`${v3base}/full/max/0/default.png`).execute();
    expect(result.type).toBe('content');
    expect(Buffer.isBuffer((result as any).body)).toBe(true);
    expect((result as any).location).toBeUndefined();
  });

  it('accepts an empty options object', async () => {
    const result = await processor(`${v3base}/full/max/0/default.png`).execute(
      {}
    );
    expect(Buffer.isBuffer((result as any).body)).toBe(true);
  });
});

describe('execute() with a filename output', () => {
  it('writes an image to the file', async () => {
    const filename = path.join(tmpDir, 'out.png');
    const result = await processor(
      `${v3base}/full/100,/0/default.png`
    ).execute({ output: filename });

    expect(result.type).toBe('content');
    if (result.type !== 'content') return;
    expect(result.location).toBe(filename);
    expect('body' in result).toBe(false);
    expect(result.contentType).toBe('image/png');
    expect(result.canonicalLink).toBe(
      'https://example.org/iiif/3/ab/cd/ef/gh/i/full/100,52/0/default.png'
    );
    expect(result.profileLink).toBe('https://iiif.io/api/image/3/level2.json');

    const meta = await Sharp(filename).metadata();
    expect(meta.format).toBe('png');
    expect(meta.width).toBe(100);
  });

  it('honors the requested format regardless of file extension', async () => {
    const filename = path.join(tmpDir, 'out.bin');
    await processor(`${v3base}/full/100,/0/default.webp`).execute({
      output: filename
    });
    const meta = await Sharp(filename).metadata();
    expect(meta.format).toBe('webp');
  });

  it('writes the same bytes that would be returned as a body', async () => {
    const url = `${v3base}/full/100,/0/default.jpg`;
    const filename = path.join(tmpDir, 'out.jpg');
    const buffered = await processor(url).execute();
    await processor(url).execute({ output: filename });
    expect(fs.readFileSync(filename).equals((buffered as any).body)).toBe(true);
  });

  it('writes info.json to the file', async () => {
    const filename = path.join(tmpDir, 'info.json');
    const result = await processor(`${v3base}/info.json`).execute({
      output: filename
    });

    expect(result.type).toBe('content');
    if (result.type !== 'content') return;
    expect(result.location).toBe(filename);
    expect('body' in result).toBe(false);
    expect(result.contentType).toBe('application/ld+json');

    const info = JSON.parse(fs.readFileSync(filename, 'utf8'));
    expect(info.id).toBe(v3base);
    expect(info.width).toBe(621);
    expect(info.height).toBe(327);
  });

  it('works with IIIF v2', async () => {
    const filename = path.join(tmpDir, 'out.jpg');
    const result = await processor(`${v2base}/full/full/0/default.jpg`).execute(
      { output: filename }
    );
    expect(result.type).toBe('content');
    expect((result as any).location).toBe(filename);
    const meta = await Sharp(filename).metadata();
    expect(meta.format).toBe('jpeg');
    expect(meta.width).toBe(621);
  });

  it('writes debug-bordered output', async () => {
    const filename = path.join(tmpDir, 'out.png');
    await processor(`${v3base}/full/100,/0/default.png`, {
      debugBorder: true
    }).execute({ output: filename });
    const { data, info } = await Sharp(filename)
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(info.width).toBe(100);
    // top-left pixel is part of the red border
    expect([data[0], data[1], data[2]]).toEqual([255, 0, 0]);
  });

  it('rejects when the file cannot be written', async () => {
    const filename = path.join(tmpDir, 'missing', 'dir', 'out.png');
    await expect(
      processor(`${v3base}/full/100,/0/default.png`).execute({
        output: filename
      })
    ).rejects.toThrow(/ENOENT/);
  });
});

describe('execute() with a writable stream output', () => {
  it('writes an image to the stream', async () => {
    const output = new PassThrough();
    const contents = collect(output);
    const result = await processor(
      `${v3base}/full/100,/0/default.png`
    ).execute({ output });

    expect(result.type).toBe('content');
    if (result.type !== 'content') return;
    expect(result.location).toBe(output);
    expect('body' in result).toBe(false);
    expect(result.contentType).toBe('image/png');
    expect(output.writableEnded).toBe(true);

    const meta = await Sharp(contents()).metadata();
    expect(meta.format).toBe('png');
    expect(meta.width).toBe(100);
  });

  it('writes info.json to the stream', async () => {
    const output = new PassThrough();
    const contents = collect(output);
    const result = await processor(`${v3base}/info.json`).execute({ output });

    expect(result.type).toBe('content');
    expect((result as any).location).toBe(output);
    const info = JSON.parse(contents().toString('utf8'));
    expect(info.id).toBe(v3base);
  });

  it('works with a callback-style stream resolver', async () => {
    const resolver = async (_input, callback) =>
      await callback(fs.createReadStream(fixture));
    const output = new PassThrough();
    const contents = collect(output);
    const result = await new Processor(
      `${v3base}/full/50,/0/default.jpg`,
      resolver,
      { pathPrefix }
    ).execute({ output });
    expect((result as any).location).toBe(output);
    const meta = await Sharp(contents()).metadata();
    expect(meta.width).toBe(50);
  });

  it('rejects when the stream errors', async () => {
    const output = new Writable({
      write(_chunk, _encoding, callback) {
        callback(new Error('disk full'));
      }
    });
    await expect(
      processor(`${v3base}/full/100,/0/default.png`).execute({ output })
    ).rejects.toThrow('disk full');
  });
});

describe('execute() output with non-content results', () => {
  it('returns a redirect without writing anything', async () => {
    const filename = path.join(tmpDir, 'out');
    const result = await processor(v3base).execute({ output: filename });
    expect(result).toEqual({
      type: 'redirect',
      location: `${v3base}/info.json`
    });
    expect(fs.existsSync(filename)).toBe(false);
  });

  it('returns an error result without writing anything', async () => {
    const filename = path.join(tmpDir, 'out.png');
    const result = await processor(
      `${v3base}/700,0,627,540/max/0/default.png`
    ).execute({ output: filename });
    expect(result.type).toBe('error');
    expect(fs.existsSync(filename)).toBe(false);
  });
});

describe('execute() with an invalid output option', () => {
  it.each([[''], [42], [{}], [{ write: 'nope' }]])(
    'throws an IIIFError for %p',
    async (output) => {
      await expect(
        processor(`${v3base}/full/max/0/default.png`).execute({
          output: output as any
        })
      ).rejects.toThrow(IIIFError);
    }
  );
});

// A stream that records whether it was written to, ended or destroyed, so we
// can assert that a caller-supplied stream is left alone when nothing is sent.
const trackedStream = () => {
  const stream = new PassThrough();
  const contents = collect(stream);
  const events: string[] = [];
  stream.on('data', () => events.includes('data') || events.push('data'));
  stream.on('finish', () => events.push('finish'));
  stream.on('close', () => events.push('close'));
  return { stream, contents, events };
};

const untouched = (stream: PassThrough, events: string[]) => {
  expect(events).toEqual([]);
  expect(stream.writableEnded).toBe(false);
  expect(stream.destroyed).toBe(false);
};

describe('execute() onContent hook', () => {
  it('fires with the content metadata before the first byte is written', async () => {
    const { stream, events } = trackedStream();
    const seen: unknown[] = [];
    const result = await processor(`${v3base}/full/100,/0/default.png`).execute({
      output: stream,
      onContent: (meta) => {
        events.push('onContent');
        seen.push(meta);
      }
    });

    expect(events.slice(0, 2)).toEqual(['onContent', 'data']);
    expect(seen).toEqual([
      {
        type: 'content',
        contentType: 'image/png',
        canonicalLink:
          'https://example.org/iiif/3/ab/cd/ef/gh/i/full/100,52/0/default.png',
        profileLink: 'https://iiif.io/api/image/3/level2.json'
      }
    ]);
    const { location: _location, ...resultMeta } = result as any;
    expect(resultMeta).toEqual(seen[0]);
  });

  it('fires before info.json is written', async () => {
    const { stream, events } = trackedStream();
    const seen: unknown[] = [];
    await processor(`${v3base}/info.json`).execute({
      output: stream,
      onContent: (meta) => {
        events.push('onContent');
        seen.push(meta);
      }
    });
    expect(events.slice(0, 2)).toEqual(['onContent', 'data']);
    expect(seen).toEqual([
      { type: 'content', contentType: 'application/ld+json' }
    ]);
  });

  it('waits for an async hook before writing', async () => {
    const { stream, events } = trackedStream();
    await processor(`${v3base}/full/100,/0/default.png`).execute({
      output: stream,
      onContent: async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        events.push('onContent');
      }
    });
    expect(events.slice(0, 2)).toEqual(['onContent', 'data']);
  });

  it('fires once before returning a buffered body', async () => {
    const calls: unknown[] = [];
    const result = await processor(`${v3base}/full/100,/0/default.png`).execute({
      onContent: (meta) => {
        calls.push(meta);
      }
    });
    expect(Buffer.isBuffer((result as any).body)).toBe(true);
    expect(calls).toHaveLength(1);
    expect((calls[0] as any).contentType).toBe('image/png');
  });

  it('does not open the output if the hook throws', async () => {
    const { stream, events } = trackedStream();
    await expect(
      processor(`${v3base}/full/100,/0/default.png`).execute({
        output: stream,
        onContent: () => {
          throw new Error('nope');
        }
      })
    ).rejects.toThrow('nope');
    untouched(stream, events);

    const filename = path.join(tmpDir, 'out.png');
    await expect(
      processor(`${v3base}/full/100,/0/default.png`).execute({
        output: filename,
        onContent: () => {
          throw new Error('nope');
        }
      })
    ).rejects.toThrow('nope');
    expect(fs.existsSync(filename)).toBe(false);
  });

  it('throws an IIIFError for a non-function hook', async () => {
    await expect(
      processor(`${v3base}/full/max/0/default.png`).execute({
        onContent: 'nope' as any
      })
    ).rejects.toThrow(IIIFError);
  });
});

describe('execute() output stream on non-content results', () => {
  const onContent = () => {
    throw new Error('onContent should not be called');
  };

  it('leaves the stream untouched for a redirect', async () => {
    const { stream, events } = trackedStream();
    const result = await processor(v3base).execute({ output: stream, onContent });
    expect(result.type).toBe('redirect');
    untouched(stream, events);
  });

  it('leaves the stream untouched for an invalid request', async () => {
    const { stream, events } = trackedStream();
    const result = await processor(
      `${v3base}/700,0,627,540/max/0/default.png`
    ).execute({ output: stream, onContent });
    expect(result.type).toBe('error');
    untouched(stream, events);
  });

  it('leaves the stream untouched when the resolver reports not found', async () => {
    const { stream, events } = trackedStream();
    const notFound = async () => {
      throw new IIIFError('Not Found', { statusCode: 404 });
    };
    const result = await new Processor(
      `${v3base}/full/max/0/default.png`,
      notFound,
      { pathPrefix }
    ).execute({ output: stream, onContent });
    expect(result).toEqual({
      type: 'error',
      message: 'Not Found',
      statusCode: 404
    });
    untouched(stream, events);
  });

  it('leaves the stream untouched when processing fails before output', async () => {
    // Geometry comes from the geometry function, so the bad input is only
    // discovered once sharp tries to decode it for the transform.
    const garbage = async () =>
      new PassThrough().end(Buffer.from('this is not an image'));
    const geometryFunction = async () => ({
      width: 621,
      height: 327,
      pages: 1,
      sizes: [{ width: 621, height: 327 }],
      tileWidth: 256,
      tileHeight: 256
    });
    const { stream, events } = trackedStream();
    const filename = path.join(tmpDir, 'out.png');
    for (const output of [stream, filename]) {
      await expect(
        new Processor(`${v3base}/full/100,/0/default.png`, garbage, {
          pathPrefix,
          geometryFunction
        }).execute({ output, onContent })
      ).rejects.toThrow();
    }
    untouched(stream, events);
    expect(fs.existsSync(filename)).toBe(false);
  });

  it('destroys the stream when writing fails after output has started', async () => {
    const output = new Writable({
      write(_chunk, _encoding, callback) {
        callback(new Error('connection reset'));
      }
    });
    output.on('error', () => {});
    const started: unknown[] = [];
    await expect(
      processor(`${v3base}/full/max/0/default.png`).execute({
        output,
        onContent: (meta) => {
          started.push(meta);
        }
      })
    ).rejects.toThrow('connection reset');
    expect(started).toHaveLength(1);
    expect(output.destroyed).toBe(true);
  });
});

describe('execute() filename output failing after output has started', () => {
  afterEach(() => jest.restoreAllMocks());

  it('removes the partially written file', async () => {
    const filename = path.join(tmpDir, 'out.png');
    jest.spyOn(fs, 'createWriteStream').mockImplementation(((file: string) => {
      fs.writeFileSync(file, 'partial');
      return new Writable({
        write(_chunk, _encoding, callback) {
          callback(new Error('disk full'));
        }
      }).on('error', () => {});
    }) as any);

    await expect(
      processor(`${v3base}/full/100,/0/default.png`).execute({
        output: filename
      })
    ).rejects.toThrow('disk full');
    expect(fs.existsSync(filename)).toBe(false);
  });
});

describe('execute() output stream closed by the consumer', () => {
  // e.g., an HTTP client disconnecting: the response emits 'close' but no 'error'
  it('rejects without calling onContent if the stream is already closed', async () => {
    const output = new PassThrough();
    output.destroy();
    const onContent = jest.fn<() => void>();
    await expect(
      processor(`${v3base}/full/100,/0/default.png`).execute({
        output,
        onContent
      })
    ).rejects.toMatchObject({ code: 'ERR_STREAM_PREMATURE_CLOSE' });
    expect(onContent).not.toHaveBeenCalled();
  });

  it('rejects instead of hanging if the stream closes mid-write', async () => {
    const output = new Writable({
      highWaterMark: 1,
      write() {
        // never calls back; the consumer goes away instead
        setImmediate(() => output.destroy());
      }
    });
    await expect(
      processor(`${v3base}/full/max/0/default.png`).execute({ output })
    ).rejects.toMatchObject({ code: 'ERR_STREAM_PREMATURE_CLOSE' });
  });
});
