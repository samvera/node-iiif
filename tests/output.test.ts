/// <reference types="jest" />
'use strict';

import { describe, it, beforeEach, afterEach, expect } from '@jest/globals';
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
